"""Translate between PostgreSQL rows and the shapes the `hardlaunch` rules use.

The domain modules (scoring, connections, conversations, validation) are reused
unchanged: they work on `User` objects, a connection-state dict and conversation
dicts. This module loads those from the database and writes back only what changed.
"""

import secrets

from sqlalchemy import delete, func, or_, select, update

from app.storage import photo_url
from app.schedule import utc
from app.tables import (AppSetting, ConnectionEvent, ConnectionPair, Conversation, DropRun, MeetRequest,
                        Message, Profile, PushToken, TypeChange)
from hardlaunch.models import User

USER_FIELDS = [name for name in User.__dataclass_fields__]
# The photo is stored as an object key, never as profile data sent by a client.
PROFILE_FIELDS = [name for name in USER_FIELDS if name not in ("id", "photo")]


# ---- profiles -------------------------------------------------------------

def to_user(row):
    """A domain `User` for the rules. Its `photo` stays empty: the rules would
    treat a link as an invalid photo. Links are added to responses by `with_photos`."""
    data = {name: getattr(row, name) for name in PROFILE_FIELDS}
    data.update(id=row.id, photo="")
    return User.from_dict(data)


def verified_ids(session, ids):
    ids = set(ids)
    if not ids:
        return set()
    return set(session.scalars(select(Profile.id).where(Profile.id.in_(ids), Profile.verified_at.is_not(None))))


def messages_between(session, a, b):
    """The conversation between two people, for a moderator reviewing a report."""
    first, second = sorted([a, b])
    row = session.scalar(select(Conversation).where(Conversation.participant_a == first,
                                                    Conversation.participant_b == second))
    return _conversation_dict(session, row)["messages"] if row else []


def photo_links(session, ids):
    """{profile_id: signed link} for the given profiles that have a photo."""
    ids = set(ids)
    if not ids:
        return {}
    rows = session.execute(select(Profile.id, Profile.photo_key).where(Profile.id.in_(ids), Profile.photo_key != ""))
    return {pid: photo_url(key) for pid, key in rows}


def profile_for_subject(session, subject):
    return session.scalar(select(Profile).where(Profile.auth_subject == subject))


def write_user(session, row, user):
    """Copy every profile field from a validated `User` onto its row."""
    data = user.to_dict()
    for name in PROFILE_FIELDS:
        setattr(row, name, data[name])
    session.flush()


def matching_pool(session, *extra):
    """Everyone the rules may introduce: completed profiles, plus the people given.

    `extra` lets the caller substitute an edited, not-yet-saved version of someone.
    """
    from app.moderation import matchable_clause  # Suspended and banned people are never matched.
    users = {row.id: to_user(row) for row in session.scalars(
        select(Profile).where(Profile.status == "complete", matchable_clause()))}
    for user in extra:
        users[user.id] = user
    return list(users.values())


# ---- connection state -----------------------------------------------------

def load_state(session):
    seed = session.get(AppSetting, "tie_seed")
    if seed is None:
        seed = AppSetting(key="tie_seed", value=secrets.token_hex(32))
        session.add(seed)
        session.flush()
    return {
        "tie_seed": seed.value,
        "pairs": [[p.user_a, p.user_b] for p in session.scalars(select(ConnectionPair))],
        "meet_requests": [[m.from_id, m.to_id] for m in session.scalars(select(MeetRequest))],
        "unmatches": [{"participants": [e.participant_a, e.participant_b], "actor_id": e.actor_id,
                       "at": e.at, "reason": e.reason}
                      for e in session.scalars(select(ConnectionEvent).order_by(ConnectionEvent.id))],
        "type_changes": [{"profile_id": t.profile_id, "at": t.at}
                         for t in session.scalars(select(TypeChange).order_by(TypeChange.id))],
    }


def _event_key(event):
    a, b = sorted(event["participants"])
    return (a, b, event["actor_id"], event["at"], event["reason"])


def save_state(session, state):
    """Write the difference between the stored state and `state`.

    Returns the change, so callers can tell people about it:
    {"added": new pairs, "removed": ended pairs, "mutual": pairs that just became mutual}.
    """
    before = load_state(session)

    old_pairs = {tuple(sorted(p)) for p in before["pairs"]}
    new_pairs = {tuple(sorted(p)) for p in state["pairs"]}
    for a, b in old_pairs - new_pairs:
        session.execute(delete(ConnectionPair).where(ConnectionPair.user_a == a, ConnectionPair.user_b == b))
    session.add_all(ConnectionPair(user_a=a, user_b=b) for a, b in new_pairs - old_pairs)

    old_requests = {tuple(r) for r in before["meet_requests"]}
    new_requests = {tuple(r) for r in state["meet_requests"]}
    for a, b in old_requests - new_requests:
        session.execute(delete(MeetRequest).where(MeetRequest.from_id == a, MeetRequest.to_id == b))
    session.add_all(MeetRequest(from_id=a, to_id=b) for a, b in new_requests - old_requests)

    # Events are append-only, except remove_profile() rewriting a deleted person's ID.
    old_events = {_event_key(e) for e in before["unmatches"]}
    new_events = {_event_key(e) for e in state["unmatches"]}
    for a, b, actor, at, reason in old_events - new_events:
        session.execute(delete(ConnectionEvent).where(
            ConnectionEvent.participant_a == a, ConnectionEvent.participant_b == b,
            ConnectionEvent.actor_id == actor, ConnectionEvent.at == at, ConnectionEvent.reason == reason))
    session.add_all(ConnectionEvent(participant_a=a, participant_b=b, actor_id=actor, at=at, reason=reason)
                    for a, b, actor, at, reason in sorted(new_events - old_events, key=lambda e: e[3]))

    old_changes = {(t["profile_id"], t["at"]) for t in before["type_changes"]}
    new_changes = {(t["profile_id"], t["at"]) for t in state["type_changes"]}
    for pid, at in old_changes - new_changes:
        session.execute(delete(TypeChange).where(TypeChange.profile_id == pid, TypeChange.at == at))
    session.add_all(TypeChange(profile_id=pid, at=at) for pid, at in sorted(new_changes - old_changes, key=lambda c: c[1]))
    session.flush()

    def mutual(requests):
        return {tuple(sorted((a, b))) for a, b in requests if (b, a) in requests}
    return {"added": sorted(new_pairs - old_pairs), "removed": sorted(old_pairs - new_pairs),
            "mutual": sorted(mutual(new_requests) - mutual(old_requests)),
            "requested": sorted(new_requests - old_requests)}


# ---- conversations --------------------------------------------------------

def _conversation_dict(session, row):
    messages = session.scalars(select(Message).where(Message.conversation_id == row.id).order_by(Message.sent_at, Message.id))
    return {"id": row.id, "participants": [row.participant_a, row.participant_b],
            "messages": [{"id": m.id, "sender_id": m.sender_id, "text": m.text, "sent_at": m.sent_at} for m in messages]}


def conversations_for(session, person_id):
    rows = session.scalars(select(Conversation).where(
        or_(Conversation.participant_a == person_id, Conversation.participant_b == person_id))
        .order_by(Conversation.created_at))
    return [_conversation_dict(session, row) for row in rows]


def save_conversation(session, item):
    """Insert the conversation if new, and any messages not yet stored."""
    if session.get(Conversation, item["id"]) is None:
        a, b = item["participants"]
        session.add(Conversation(id=item["id"], participant_a=a, participant_b=b))
        session.flush()
    stored = set(session.scalars(select(Message.id).where(Message.conversation_id == item["id"])))
    session.add_all(Message(conversation_id=item["id"], **m) for m in item["messages"] if m["id"] not in stored)
    session.flush()


def delete_profile_data(session, profile_id):
    ids = list(session.scalars(select(Conversation.id).where(
        or_(Conversation.participant_a == profile_id, Conversation.participant_b == profile_id))))
    if ids:
        session.execute(delete(Message).where(Message.conversation_id.in_(ids)))
        session.execute(delete(Conversation).where(Conversation.id.in_(ids)))
    session.execute(delete(PushToken).where(PushToken.profile_id == profile_id))
    session.execute(delete(Profile).where(Profile.id == profile_id))
    session.flush()
    return len(ids)


def save_push_token(session, profile_id, token, platform):
    """Register a device. A device signed in to a new account moves to that account."""
    row = session.get(PushToken, token)
    if row is None:
        session.add(PushToken(token=token, profile_id=profile_id, platform=platform))
    else:
        row.profile_id, row.platform = profile_id, platform
    session.flush()


def remove_push_token(session, profile_id, token):
    session.execute(delete(PushToken).where(PushToken.token == token, PushToken.profile_id == profile_id))
    session.flush()


def names(session, ids):
    return dict(session.execute(select(Profile.id, Profile.name).where(Profile.id.in_(set(ids)))).all())


# ---- drops and expiry ------------------------------------------------------

def pair_timelines(session, profile_id=None):
    """For each active introduction (optionally one person's): when it was made,
    when it became mutual, and when the first message was sent."""
    query = select(ConnectionPair)
    if profile_id:
        query = query.where(or_(ConnectionPair.user_a == profile_id, ConnectionPair.user_b == profile_id))
    pairs = list(session.scalars(query))
    if not pairs:
        return []
    ids = {pid for p in pairs for pid in (p.user_a, p.user_b)}
    said_yes = {(m.from_id, m.to_id): utc(m.created_at) for m in session.scalars(
        select(MeetRequest).where(MeetRequest.from_id.in_(ids)))}
    first_messages = {(a, b): at for a, b, at in session.execute(
        select(Conversation.participant_a, Conversation.participant_b, func.min(Message.sent_at))
        .join(Message, Message.conversation_id == Conversation.id)
        .where(Conversation.participant_a.in_(ids))
        .group_by(Conversation.participant_a, Conversation.participant_b))}
    timelines = []
    for p in pairs:
        a_yes, b_yes = said_yes.get((p.user_a, p.user_b)), said_yes.get((p.user_b, p.user_a))
        first = first_messages.get((p.user_a, p.user_b))
        timelines.append({
            "a": p.user_a, "b": p.user_b, "created_at": utc(p.created_at),
            "mutual_at": max(a_yes, b_yes) if a_yes and b_yes else None,
            "said_yes": {pid for pid, yes in ((p.user_a, a_yes), (p.user_b, b_yes)) if yes},
            "first_message_at": utc(first) if first else None,
            "reminded_at": utc(p.reminded_at),
        })
    return timelines


def mark_reminded(session, a, b, at):
    session.execute(update(ConnectionPair).where(ConnectionPair.user_a == a, ConnectionPair.user_b == b)
                    .values(reminded_at=at))


def drop_has_run(session, city, drop_at):
    return session.scalar(select(DropRun.id).where(DropRun.city == city, DropRun.drop_at == drop_at)) is not None


def record_drop(session, city, drop_at, introductions):
    session.add(DropRun(city=city, drop_at=drop_at, introductions=introductions))
    session.flush()


def complete_ids_in(session, city):
    return set(session.scalars(select(Profile.id).where(Profile.city == city, Profile.status == "complete")))
