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


class StartConversation(BaseModel):
    other_id: str = Field(min_length=1, max_length=64)


class SendMessage(BaseModel):
    text: str = Field(max_length=4000)  # The 1,000-character rule is checked by the domain.


class PushTokenRequest(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    platform: Literal["ios", "android"] = "ios"


class PushTokenRemove(BaseModel):
    token: str = Field(min_length=1, max_length=200)
