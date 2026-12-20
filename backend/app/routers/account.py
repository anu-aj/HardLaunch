from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app import repository as repo, services
from app.auth import current_subject, issue_token
from app.config import Settings, get_settings
from app.db import get_db, lock_matching
from app.deps import my_profile
from app.schemas import CompleteRequest, Confirm, DevTokenRequest, DraftRequest
from hardlaunch.server import configuration

router = APIRouter(prefix="/v1")


@router.get("/config")
def config():
    """Choices, quiz questions and which intention needs the quiz."""
    return configuration()


@router.post("/auth/dev-token")
def dev_token(body: DevTokenRequest, settings: Settings = Depends(get_settings)):
    """Development only: a token for any subject. Disabled unless HL_DEV_AUTH=true."""
    if not settings.dev_auth or settings.environment == "production":
        raise HTTPException(404, "Not found.")
    return {"access_token": issue_token(body.subject, settings), "token_type": "bearer"}


@router.get("/me")
def me(row=Depends(my_profile)):
    """The signed-in person's profile and saved progress."""
    return services.session_view(row)


@router.post("/me", status_code=201)
def create_me(subject: str = Depends(current_subject), session: Session = Depends(get_db)):
    """Start a draft profile for this account (one per account)."""
    lock_matching(session)
    if repo.profile_for_subject(session, subject) is not None:
        raise HTTPException(409, "You already have a profile.")
    return services.session_view(services.create_profile(session, subject))


@router.put("/me/draft")
def save_draft(body: DraftRequest, row=Depends(my_profile), session: Session = Depends(get_db)):
    return services.save_profile(session, row, body.profile, body.step, body.question_index,
                                 complete=False, confirm_type_change=body.confirm_type_change)


@router.post("/me/complete")
def complete(body: CompleteRequest, row=Depends(my_profile), session: Session = Depends(get_db)):
    return services.save_profile(session, row, body.profile, "matches", 0,
                                 complete=True, confirm_type_change=body.confirm_type_change)


@router.post("/me/delete")
def delete_me(body: Confirm, row=Depends(my_profile), session: Session = Depends(get_db)):
    """Permanently delete the profile, its matches and every conversation involving it."""
    if not body.confirm:
        raise HTTPException(422, "Confirm deletion of your profile first.")
    return services.delete_profile(session, row)
