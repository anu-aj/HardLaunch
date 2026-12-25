"""Use cases: the prototype server's logic, now on a database transaction.

Each function is called inside one request transaction. Anything that reads or
changes matches first calls lock_matching(), the multi-process replacement for
the prototype's RLock.
"""

import uuid

from app import events, push, repository as repo
from app.db import lock_matching
from app.tables import Profile
from hardlaunch import catalog, connections, conversations
from hardlaunch.conversations import ConversationError
from hardlaunch.scoring import (eligible, match_details, rank_by_alignment, rank_by_shared_interests,
                                wavelength_summary)
from hardlaunch.validation import validate_profile


def session_view(row):
    profile = repo.to_user(row).to_dict()
    profile["photo"] = repo.photo_url(row.photo_key)
    return {"profile": profile, "step": row.saved_step, "question_index": row.saved_question_index}


def with_photos(session, cards):
    """Put a signed photo link on each public profile card (in place) and return them."""
    links = repo.photo_links(session, [card["id"] for card in cards])
    for card in cards:
        card["photo"] = links.get(card["id"], "")
    return cards


def create_profile(session, subject):
    row = Profile(id=f"p-{uuid.uuid4().hex}", auth_subject=subject)
    session.add(row)
    session.flush()
    return row


def reconciled_state(session, users):
    """Load matches, keep eligible ones, fill free places, and save any change."""
    state = repo.load_state(session)
    connections.reconcile(state, users)
    save_and_announce(session, state)
    return state


def save_and_announce(session, state, actor_id=None):
    """Save the connection state, then tell the people whose matches changed.

    One person's "I'd like to meet" stays private: only they are told, until it is mutual.
    """
    change = repo.save_state(session, state)
    touched = {pid for pair in change["added"] + change["removed"] + change["mutual"] for pid in pair}
    if actor_id and change["requested"]:
        touched.add(actor_id)
    events.publish(session, {"type": "matches", "to": sorted(touched)})
    if change["added"]:
        push.notify(session, [pid for pair in change["added"] for pid in pair], "A new introduction",
                    "Someone new is on your wavelength. Take a look.", "/introductions")
    if change["mutual"]:
        people = repo.names(session, [pid for pair in change["mutual"] for pid in pair])
        for a, b in change["mutual"]:
            for me, other in ((a, b), (b, a)):
                push.notify(session, [me], "It's mutual",
                            f"You and {people.get(other, 'your match')} both want to meet. Say hello.", f"/match/{other}")
    return change


def matches(session, me):
    lock_matching(session)
    users = repo.matching_pool(session)
    state = reconciled_state(session, users)
    user = repo.to_user(me)
    people = [other for other in users if connections.active_pair(state, user.id, other.id)]
    rank = rank_by_alignment if catalog.requires_quiz(user.intention) else rank_by_shared_interests
    result = []
    for other in rank(user, people):
        details = match_details(user, other)
        status = connections.meet_status(state, user.id, other.id)
        details.update(can_chat=status == "mutual", can_unmatch=True, meet_status=status)
        result.append(details)
    with_photos(session, [details["profile"] for details in result])
    return {"matches": result, "unmatch_policy": connections.quota(state, user.id),
            "active_match_count": len(people), "wavelength": wavelength_summary(user)}


def _check_edit(session, row, data, edited, confirmed):
    """Editing must not quietly end matches (see the prototype's check_edit).

    Returns the profile to save and how many matches a type change refreshes.
    """
    stored = repo.to_user(row)
    changing_type = stored.intention != "" and data.get("intention") != stored.intention
    if not changing_type and stored.status != "complete":
        return edited, 0
    users = repo.matching_pool(session)
    state = reconciled_state(session, users)
    partners = [p for p in users if p.id != stored.id and connections.active_pair(state, stored.id, p.id)]
    if changing_type:
        allowed_from = connections.next_type_change_at(state, stored.id)
        if allowed_from is not None:
            seconds_left = (allowed_from - connections.utc_now()).total_seconds()
            days_left = int(seconds_left // 86400) + (1 if seconds_left % 86400 else 0)
            raise ConversationError(
                "You changed your relationship type recently. HardLaunch is for finding a genuine match, "
                "so you can change it once a month. "
                f"Try again in about {days_left} day{'s' if days_left != 1 else ''}.", 409)
        if stored.status == "complete":
            if not confirmed:
                raise ConversationError("Please confirm the change first. Your relationship type will then stay "
                                        "the same for a month.", 409)
            connections.record_type_change(state, stored.id)
            save_and_announce(session, state)
        return edited, len(partners)
    if not partners:
        return edited, 0
    # While matches are active the profile stays complete, so it must pass every check.
    edited = validate_profile(data, complete=True)
    ended = [p.name for p in partners if not eligible(edited, p)]
    if ended:
        raise ConversationError(
            "This change would end your match with " + " and ".join(ended) + ". "
            "If you want to move on, unmatch first. You can unmatch two people every seven hours.", 409)
    return edited, 0


def save_profile(session, row, data, step, question_index, complete, confirm_type_change):
    # The account decides whose profile this is, never the body. Photos change only
    # through the photo endpoints, so any photo in the body is ignored.
    data = {**data, "id": row.id, "photo": ""}
    edited = validate_profile(data, complete=complete)
    if complete:
        step, question_index = "matches", 0
    if step == "quiz" and not catalog.requires_quiz(edited.intention):
        step, question_index = "review", 0
    lock_matching(session)
    edited, refreshed = _check_edit(session, row, data, edited, confirm_type_change)
    edited.saved_step, edited.saved_question_index = step, question_index
    repo.write_user(session, row, edited)
    if refreshed:
        reconciled_state(session, repo.matching_pool(session))
    view = session_view(row)
    if refreshed:
        view["matches_refreshed"] = refreshed
    return view


def _act(session, me, action, *args):
    lock_matching(session)
    users = repo.matching_pool(session, repo.to_user(me))
    state = reconciled_state(session, users)
    action(state, users, *args)
    save_and_announce(session, state, actor_id=me.id)
    return matches(session, me)


def meet(session, me, other_id):
    return _act(session, me, lambda state, users: connections.want_to_meet(state, me.id, other_id))


def unmatch(session, me, other_id, reason):
    return _act(session, me, lambda state, users: connections.unmatch(state, users, me.id, other_id, reason))


def block(session, me, other_id, report):
    return _act(session, me, lambda state, users: connections.block(state, users, me.id, other_id, report))


def list_conversations(session, me):
    lock_matching(session)
    users = repo.matching_pool(session, repo.to_user(me))
    state = reconciled_state(session, users)
    person = repo.to_user(me)
    result = [conversations.conversation_details(item, person, users, state)
              for item in repo.conversations_for(session, me.id)]
    with_photos(session, [details["other"] for details in result])
    return result


def get_conversation(session, me, conversation_id):
    lock_matching(session)
    users = repo.matching_pool(session, repo.to_user(me))
    state = reconciled_state(session, users)
    person = repo.to_user(me)
    item = conversations.find_conversation(repo.conversations_for(session, me.id), conversation_id, person)
    return _details(session, item, person, users, state)


def start_conversation(session, me, other_id):
    lock_matching(session)
    users = repo.matching_pool(session, repo.to_user(me))
    state = reconciled_state(session, users)
    person = repo.to_user(me)
    other = next((u for u in users if u.id == other_id), None)
    item = conversations.start_conversation(repo.conversations_for(session, me.id), person, other, state)
    repo.save_conversation(session, item)
    return _details(session, item, person, users, state)


def send_message(session, me, conversation_id, text):
    lock_matching(session)
    users = repo.matching_pool(session, repo.to_user(me))
    state = reconciled_state(session, users)
    person = repo.to_user(me)
    item = conversations.find_conversation(repo.conversations_for(session, me.id), conversation_id, person)
    message = conversations.add_message(item, person, users, text, state)
    repo.save_conversation(session, item)
    # Both people get the event: the sender's other devices stay in step too.
    events.publish(session, {"type": "message", "conversation_id": item["id"], "message": message,
                             "to": item["participants"]})
    others = [pid for pid in item["participants"] if pid != me.id]
    push.notify(session, others, "New message", f"{me.name} sent you a message.", f"/chat/{item['id']}")
    return _details(session, item, person, users, state)


def delete_profile(session, me):
    lock_matching(session)
    state = repo.load_state(session)
    connections.remove_profile(state, me.id)
    name, profile_id = me.name, me.id
    deleted_conversations = repo.delete_profile_data(session, profile_id)
    connections.reconcile(state, repo.matching_pool(session))
    save_and_announce(session, state)
    return {"deleted_id": profile_id, "deleted_name": name, "deleted_conversations": deleted_conversations}


def _details(session, item, person, users, state):
    details = conversations.conversation_details(item, person, users, state)
    with_photos(session, [details["other"]])
    return details
