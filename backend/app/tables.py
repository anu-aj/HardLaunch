"""PostgreSQL tables. Profile fields mirror `hardlaunch.models.User`."""

from datetime import datetime, timezone

from sqlalchemy import JSON, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


def utc_now():
    return datetime.now(timezone.utc)


class Profile(Base):
    __tablename__ = "profiles"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    # The account that owns this profile: the `sub` claim of its auth token.
    auth_subject: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(40), default="")
    age: Mapped[int] = mapped_column(Integer, default=0)
    city: Mapped[str] = mapped_column(String(40), default="", index=True)
    building_toward: Mapped[str] = mapped_column(String(240), default="")
    role: Mapped[str] = mapped_column(String(80), default="")
    company: Mapped[str] = mapped_column(String(80), default="")
    answers: Mapped[dict] = mapped_column(JSON, default=dict)
    gender: Mapped[str] = mapped_column(String(20), default="")
    identity_text: Mapped[str] = mapped_column(String(60), default="")
    pronouns: Mapped[str] = mapped_column(String(40), default="")
    preferred_genders: Mapped[list] = mapped_column(JSON, default=list)
    age_min: Mapped[int] = mapped_column(Integer, default=18)
    age_max: Mapped[int] = mapped_column(Integer, default=99)
    intention: Mapped[str] = mapped_column(String(40), default="")
    avatar: Mapped[str] = mapped_column(String(20), default="sun")
    # Object key in private storage (see app/storage.py). Responses carry a signed link instead.
    photo_key: Mapped[str] = mapped_column(String(200), default="")
    interests: Mapped[list] = mapped_column(JSON, default=list)
    prompt: Mapped[str] = mapped_column(String(20), default="building")
    status: Mapped[str] = mapped_column(String(10), default="draft", index=True)
    # Moderation: "active", "warned", "suspended" (until suspended_until, or until
    # reviewed if that is empty) or "banned". Only active and warned people are matched.
    standing: Mapped[str] = mapped_column(String(10), default="active", server_default="active", index=True)
    suspended_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    notice: Mapped[str] = mapped_column(String(500), default="", server_default="")  # Shown to the person.
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    saved_step: Mapped[str] = mapped_column(String(20), default="about")
    saved_question_index: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class ConnectionPair(Base):
    """An active match. user_a < user_b."""
    __tablename__ = "connection_pairs"

    user_a: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_b: Mapped[str] = mapped_column(String(64), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    # When the "fades tomorrow" reminder went out, so it is sent once.
    reminded_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class MeetRequest(Base):
    """`from_id` said "I'd like to meet" to `to_id`."""
    __tablename__ = "meet_requests"

    from_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    to_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class ConnectionEvent(Base):
    """An ended connection: unmatched, blocked or reported. Never reopened."""
    __tablename__ = "connection_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    participant_a: Mapped[str] = mapped_column(String(64), index=True)
    participant_b: Mapped[str] = mapped_column(String(64), index=True)
    actor_id: Mapped[str] = mapped_column(String(64), index=True)
    reason: Mapped[str] = mapped_column(String(20), index=True)
    at: Mapped[str] = mapped_column(String(40))  # ISO-8601 UTC, as the domain rules expect.


class TypeChange(Base):
    __tablename__ = "type_changes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[str] = mapped_column(String(64), index=True)
    at: Mapped[str] = mapped_column(String(40))


class AppSetting(Base):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class Conversation(Base):
    __tablename__ = "conversations"
    __table_args__ = (UniqueConstraint("participant_a", "participant_b"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    participant_a: Mapped[str] = mapped_column(String(64), index=True)
    participant_b: Mapped[str] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (Index("ix_messages_conversation_sent", "conversation_id", "sent_at"),)

    id: Mapped[str] = mapped_column(String(32), primary_key=True)
    conversation_id: Mapped[str] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"))
    sender_id: Mapped[str] = mapped_column(String(64))
    text: Mapped[str] = mapped_column(String(1000))
    sent_at: Mapped[str] = mapped_column(String(40))


class PushToken(Base):
    """An Expo push token for one device. A device belongs to one profile at a time."""
    __tablename__ = "push_tokens"

    token: Mapped[str] = mapped_column(String(200), primary_key=True)
    profile_id: Mapped[str] = mapped_column(String(64), index=True)
    platform: Mapped[str] = mapped_column(String(10), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class DropRun(Base):
    """A weekly introduction drop that has run for a city. Makes each drop happen once."""
    __tablename__ = "drop_runs"
    __table_args__ = (UniqueConstraint("city", "drop_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    city: Mapped[str] = mapped_column(String(40))
    drop_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ran_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    introductions: Mapped[int] = mapped_column(Integer, default=0)


class Report(Base):
    """One person reporting another. The reporter agreed to share their chat with moderators."""
    __tablename__ = "reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    reporter_id: Mapped[str] = mapped_column(String(64), index=True)
    reported_id: Mapped[str] = mapped_column(String(64), index=True)
    reason: Mapped[str] = mapped_column(String(30))
    details: Mapped[str] = mapped_column(String(1000), default="")
    status: Mapped[str] = mapped_column(String(10), default="open", index=True)  # open, actioned, dismissed
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ModerationAction(Base):
    """An audit trail of every moderation decision, automatic or by a moderator."""
    __tablename__ = "moderation_actions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[str] = mapped_column(String(64), index=True)
    action: Mapped[str] = mapped_column(String(20))
    moderator: Mapped[str] = mapped_column(String(128))  # An auth subject, or "system".
    note: Mapped[str] = mapped_column(String(1000), default="")
    report_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class Verification(Base):
    """A selfie copying a random pose, compared with the profile photo by a moderator.
    The selfie is deleted once it has been reviewed; only the decision is kept."""
    __tablename__ = "verifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    profile_id: Mapped[str] = mapped_column(String(64), index=True)
    pose: Mapped[str] = mapped_column(String(40))
    selfie_key: Mapped[str] = mapped_column(String(200), default="")
    status: Mapped[str] = mapped_column(String(10), default="started", index=True)  # started, pending, approved, rejected
    reason: Mapped[str] = mapped_column(String(300), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AnalyticsEvent(Base):
    """First-party product analytics. Never holds message text or profile details.
    profile_id is cleared when the account is deleted, keeping only the count."""
    __tablename__ = "analytics_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(40), index=True)
    profile_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    props: Mapped[dict] = mapped_column(JSON, default=dict)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, index=True)
