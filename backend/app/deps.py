from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from app import repository as repo
from app.auth import current_subject
from app.config import Settings, get_settings
from app.db import get_db
from app.moderation import restriction


def my_profile(subject: str = Depends(current_subject), session: Session = Depends(get_db)):
    row = repo.profile_for_subject(session, subject)
    if row is None:
        raise HTTPException(404, "Create your profile first.")
    return row


def my_complete_profile(row=Depends(my_profile)):
    if row.status != "complete":
        raise HTTPException(422, "Complete your profile first.")
    why = restriction(row)
    if why:
        raise HTTPException(403, why)
    return row


def moderator(subject: str = Depends(current_subject), settings: Settings = Depends(get_settings)):
    """Only accounts listed in HL_MODERATOR_SUBJECTS. Others get 404: the API doesn't say it exists."""
    if subject not in settings.moderators:
        raise HTTPException(404, "Not found.")
    return subject
