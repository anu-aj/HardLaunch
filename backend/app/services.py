"""Use cases: the prototype server's logic, now on a database transaction.

Each function is called inside one request transaction. Anything that reads or
changes matches first calls lock_matching(), the multi-process replacement for
the prototype's RLock.
"""

import uuid

from sqlalchemy.orm import object_session
from datetime import datetime, timezone

from app import events, moderation, push, repository as repo, schedule
from app.config import get_settings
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
    view = {"profile": profile, "step": row.saved_step, "question_index": row.saved_question_index,
            **moderation.standing_view(row)}
    session = object_session(row)
    latest = moderation.latest_verification(session, row.id) if session is not None and not row.verified_at else None
    if latest is not None and latest.status in ("pending", "rejected"):
        view["verification"] = {"status": latest.status, "reason": latest.reason}
    return view


def with_photos(session, cards):
    """Put a signed photo link on each public profile card (in place) and return them."""
    links = repo.photo_links(session, [card["id"] for card in cards])
    verified = repo.verified_ids(session, [card["id"] for card in cards])
    for card in cards:
        card["photo"] = links.get(card["id"], "")
        card["verified"] = card["id"] in verified
    return cards


def create_profile(session, subject):
    row = Profile(id=f"p-{uuid.uuid4().hex}", auth_subject=subject)
    session.add(row)
    session.flush()
    moderation.track(session, "signed_up", row.id)
    return row


NO_FILL = frozenset()  # Keep and remove introductions, but make none: they arrive in drops.
WELCOME = ("Your first introductions are here", "People on your wavelength are waiting. Take a look.")
WEEKLY = ("Your introductions are here", "This week's introductions have arrived. Take a look.")
INTRODUCTION = ("A new introduction", "Someone new is on your wavelength. Take a look.")


def now_utc():
    return datetime.now(timezone.utc)


def reconciled_state(session, users, fill_ids=NO_FILL, intro=INTRODUCTION):
    """Load matches, drop ones that no longer fit, optionally fill free places, and save.

    New introductions are made only in weekly drops (run_drop) and when someone first
    finishes their profile (fill_ids={their id}), never on ordinary requests.
    """
    state = repo.load_state(session)
    connections.reconcile(state, users, fill_ids)
    save_and_announce(session, state, intro=intro)
    return state


def save_and_announce(session, state, actor_id=None, intro=INTRODUCTION):
    """Save the connection state, then tell the people whose matches changed.

    One person's "I'd like to meet" stays private: only they are told, until it is mutual.
    """
    change = repo.save_state(session, state)
    touched = {pid for pair in change["added"] + change["removed"] + change["mutual"] for pid in pair}
    if actor_id and change["requested"]:
        touched.add(actor_id)
    events.publish(session, {"type": "matches", "to": sorted(touched)})
    for a, b in change["added"]:
        moderation.track(session, "introduced", a)
        moderation.track(session, "introduced", b)
    for a, b in change["mutual"]:
        moderation.track(session, "mutual", a)
        moderation.track(session, "mutual", b)
    if actor_id and change["requested"]:
        moderation.track(session, "said_yes", actor_id)
    if change["added"]:
        push.notify(session, [pid for pair in change["added"] for pid in pair], *intro, "/introductions")
    if change["mutual"]:
        people = repo.names(session, [pid for pair in change["mutual"] for pid in pair])
        for a, b in change["mutual"]:
            for me, other in ((a, b), (b, a)):
                push.notify(session, [me], "It's mutual",
                            f"You and {people.get(other, 'your match')} both want to meet. Say hello.", f"/match/{other}")
    return change


def matches(session, me):
    lock_matching(session)
    expire_overdue(session)
    users = repo.matching_pool(session)
    state = reconciled_state(session, users)
    user = repo.to_user(me)
    settings = get_settings()
    deadlines = {}
    for timeline in repo.pair_timelines(session, me.id):
        other = timeline["b"] if timeline["a"] == me.id else timeline["a"]
        deadlines[other] = schedule.expiry(timeline, settings)
    people = [other for other in users if connections.active_pair(state, user.id, other.id)]
    rank = rank_by_alignment if catalog.requires_quiz(user.intention) else rank_by_shared_interests
    result = []
    for other in rank(user, people):
        details = match_details(user, other)
        status = connections.meet_status(state, user.id, other.id)
        fades_at, fades_because = deadlines.get(other.id, (None, None))
        details.update(can_chat=status == "mutual", can_unmatch=True, meet_status=status,
                       expires_at=fades_at.isoformat() if fades_at else None, expires_reason=fades_because)
        result.append(details)
    with_photos(session, [details["profile"] for details in result])
    next_drop = schedule.next_drop(me.city, now_utc(), settings) if me.city in schedule.CITY_ZONES else None
    return {"matches": result, "next_drop_at": next_drop.isoformat() if next_drop else None,
            "unmatch_policy": connections.quota(state, user.id),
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
    first_time = complete and row.status != "complete"
    edited, refreshed = _check_edit(session, row, data, edited, confirm_type_change)
    edited.saved_step, edited.saved_question_index = step, question_index
    repo.write_user(session, row, edited)
    if first_time:
        moderation.track(session, "profile_completed", row.id, intention=edited.intention, city=edited.city)
    if first_time or refreshed:
        # Nobody should wait days for their first introductions: new profiles (and
        # people starting again with a new relationship type) get theirs straight away.
        reconciled_state(session, repo.matching_pool(session), fill_ids={row.id}, intro=WELCOME)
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
    return _act(session, me, lambda state, users: connections.unmatch(state, users, me.id, other_id, reason, fill_ids=NO_FILL))


def unmatch_tracked(session, me, other_id, reason):
    result = unmatch(session, me, other_id, reason)
    moderation.track(session, "unmatched", me.id, reason=reason)
    return result


def block(session, me, other_id, report, reason="other", details=""):
    result = _act(session, me, lambda state, users: connections.block(state, users, me.id, other_id, report, fill_ids=NO_FILL))
    moderation.track(session, "blocked", me.id)
    if report:
        moderation.file_report(session, me.id, other_id, reason, details)
    return result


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
    first = not item["messages"]
    message = conversations.add_message(item, person, users, text, state)
    if first:
        moderation.track(session, "first_message", me.id)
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
    selfie_keys = moderation.forget_profile(session, profile_id)
    deleted_conversations = repo.delete_profile_data(session, profile_id)
    connections.reconcile(state, repo.matching_pool(session), NO_FILL)
    save_and_announce(session, state)
    return {"deleted_id": profile_id, "deleted_name": name, "deleted_conversations": deleted_conversations,
            "_selfie_keys": selfie_keys}


def _details(session, item, person, users, state):
    details = conversations.conversation_details(item, person, users, state)
    with_photos(session, [details["other"]])
    return details


# ---- weekly drops, expiry and reminders --------------------------------------

def expire_overdue(session, now=None):
    """End introductions nobody acted on in time. Call with the matching lock held."""
    now = now or now_utc()
    settings = get_settings()
    overdue = []
    for timeline in repo.pair_timelines(session):
        fades_at, _ = schedule.expiry(timeline, settings)
        if fades_at is not None and fades_at <= now:
            overdue.append((timeline["a"], timeline["b"]))
    if not overdue:
        return 0
    users = repo.matching_pool(session)
    state = repo.load_state(session)
    for a, b in overdue:
        connections.expire(state, users, a, b, now, fill_ids=NO_FILL)
        moderation.track(session, "faded", a)
        moderation.track(session, "faded", b)
    save_and_announce(session, state)
    return len(overdue)


def send_reminders(session, now=None):
    """One gentle nudge, a day before an introduction fades, to whoever needs to act."""
    now = now or now_utc()
    settings = get_settings()
    sent = 0
    for timeline in repo.pair_timelines(session):
        fades_at, why = schedule.expiry(timeline, settings)
        if fades_at is None or timeline["reminded_at"] is not None or not now < fades_at <= now + schedule.REMIND_BEFORE:
            continue
        pair = {timeline["a"], timeline["b"]}
        if why == "pending":
            push.notify(session, pair - timeline["said_yes"], "An introduction is waiting",
                        "It fades tomorrow unless you both say you'd like to meet.", "/introductions")
        else:
            push.notify(session, pair, "Say hello", "You both said yes. Your chat fades tomorrow if nobody writes.",
                        "/chats")
        repo.mark_reminded(session, timeline["a"], timeline["b"], now)
        sent += 1
    return sent


def run_drop(session, city, drop_at):
    """Introduce people in one city, filling everyone's free places. Runs once per drop."""
    if repo.drop_has_run(session, city, drop_at):
        return None
    before = {tuple(sorted(p)) for p in repo.load_state(session)["pairs"]}
    state = reconciled_state(session, repo.matching_pool(session), fill_ids=repo.complete_ids_in(session, city),
                             intro=WEEKLY)
    added = len({tuple(sorted(p)) for p in state["pairs"]} - before)
    repo.record_drop(session, city, drop_at, added)
    return added


def tick(session, now=None):
    """The scheduled job: expire, remind, then run any drop that is due. Safe to repeat."""
    now = now or now_utc()
    settings = get_settings()
    lock_matching(session)
    report = {"expired": expire_overdue(session, now), "reminded": send_reminders(session, now), "drops": {}}
    for city in schedule.CITY_ZONES:
        added = run_drop(session, city, schedule.latest_drop(city, now, settings))
        if added is not None:
            report["drops"][city] = added
    return report
