"""Request bodies. Field-level profile rules stay in hardlaunch.validation."""

from typing import Literal

from pydantic import BaseModel, Field

Step = Literal["about", "preferences", "personality", "quiz", "review", "matches"]


class DevTokenRequest(BaseModel):
    subject: str = Field(min_length=1, max_length=128)


class DraftRequest(BaseModel):
    profile: dict
    step: Step = "about"
    question_index: int = Field(0, ge=0, le=14)
    confirm_type_change: bool = False


class CompleteRequest(BaseModel):
    profile: dict
    confirm_type_change: bool = False


class Confirm(BaseModel):
    confirm: bool = False


class UnmatchRequest(Confirm):
    reason: str = "did_not_vibe"


class BlockRequest(Confirm):
    report: bool = False
    reason: Literal["fake", "harassment", "sexual", "scam", "underage", "offline", "other"] = "other"
    details: str = Field(default="", max_length=1000)


class VerificationSelfie(BaseModel):
    verification_id: int


class ModerationDecision(BaseModel):
    action: Literal["dismiss", "warn", "suspend", "ban", "restore"]
    note: str = Field(default="", max_length=1000)        # Internal, for the audit trail.
    notice: str = Field(default="", max_length=500)       # Shown to the person.
    days: int | None = Field(default=None, ge=1, le=365)  # Suspension length; empty means until reviewed.


class VerificationDecision(BaseModel):
    approve: bool
    reason: str = Field(default="", max_length=300)


class StartConversation(BaseModel):
    other_id: str = Field(min_length=1, max_length=64)


class SendMessage(BaseModel):
    text: str = Field(max_length=4000)  # The 1,000-character rule is checked by the domain.


class PushTokenRequest(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    platform: Literal["ios", "android"] = "ios"


class PushTokenRemove(BaseModel):
    token: str = Field(min_length=1, max_length=200)
