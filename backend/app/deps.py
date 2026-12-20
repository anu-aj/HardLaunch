from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from app import repository as repo
from app.auth import current_subject
from app.db import get_db


def my_profile(subject: str = Depends(current_subject), session: Session = Depends(get_db)):
    row = repo.profile_for_subject(session, subject)
    if row is None:
        raise HTTPException(404, "Create your profile first.")
    return row


def my_complete_profile(row=Depends(my_profile)):
    if row.status != "complete":
        raise HTTPException(422, "Complete your profile first.")
    return row
