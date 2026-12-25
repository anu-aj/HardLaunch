"""Translate between PostgreSQL rows and the shapes the `hardlaunch` rules use.

The domain modules (scoring, connections, conversations, validation) are reused
unchanged: they work on `User` objects, a connection-state dict and conversation
dicts. This module loads those from the database and writes back only what changed.
"""

import secrets

from sqlalchemy import delete, or_, select

from app.storage import photo_url
from app.tables import (AppSetting, ConnectionEvent, ConnectionPair, Conversation, MeetRequest,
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
    users = {row.id: to_user(row) for row in session.scalars(select(Profile).where(Profile.status == "complete"))}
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
