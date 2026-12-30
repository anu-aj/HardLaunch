"""Moderation and metrics, for accounts listed in HL_MODERATOR_SUBJECTS.

Responses are never cached: they hold reports, private messages shared by the
reporter, and selfies awaiting review.
"""

from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app import moderation
from app.config import Settings, get_settings
from app.db import get_db
from app.deps import moderator
from app.schemas import ModerationDecision, VerificationDecision
from app.storage import get_storage

router = APIRouter(prefix="/v1/admin", tags=["moderation"])
page = APIRouter(include_in_schema=False)
ADMIN_PAGE = Path(__file__).resolve().parent.parent / "admin" / "index.html"


def no_store(response: Response):
    response.headers["Cache-Control"] = "no-store"


@router.get("/metrics")
def metrics(days: int = Query(28, ge=1, le=365), who=Depends(moderator), session: Session = Depends(get_db),
            _=Depends(no_store)):
    return moderation.metrics(session, days)


@router.get("/reports")
def reports(status: str = Query("open", pattern="^(open|actioned|dismissed)$"), who=Depends(moderator),
            session: Session = Depends(get_db), _=Depends(no_store)):
    return {"reports": moderation.report_queue(session, status)}


@router.get("/reports/{report_id}")
def report(report_id: int, who=Depends(moderator), session: Session = Depends(get_db), _=Depends(no_store)):
    detail = moderation.report_detail(session, report_id)
    if detail is None:
        raise HTTPException(404, "Report not found.")
    return detail


@router.post("/reports/{report_id}/resolve")
def resolve(report_id: int, body: ModerationDecision, who=Depends(moderator), session: Session = Depends(get_db)):
    try:
        moderation.resolve_report(session, report_id, body.action, who, body.note, body.days, body.notice)
    except LookupError as error:
        raise HTTPException(404, str(error))
    return moderation.report_detail(session, report_id)


@router.post("/profiles/{profile_id}/action")
def act(profile_id: str, body: ModerationDecision, who=Depends(moderator), session: Session = Depends(get_db)):
    """A decision without a report, e.g. restoring someone after an automatic pause."""
    if body.action == "dismiss":
        raise HTTPException(422, "Dismiss applies to reports.")
    try:
        row = moderation.apply(session, profile_id, body.action, who, body.note, body.days, body.notice)
    except LookupError as error:
        raise HTTPException(404, str(error))
    return {"id": row.id, "standing": row.standing}


@router.get("/verifications")
def verifications(who=Depends(moderator), session: Session = Depends(get_db), _=Depends(no_store)):
    return {"verifications": moderation.verification_queue(session)}


@router.post("/verifications/{verification_id}")
def review(verification_id: int, body: VerificationDecision, tasks: BackgroundTasks, who=Depends(moderator),
           session: Session = Depends(get_db)):
    try:
        selfie = moderation.review_verification(session, verification_id, body.approve, who, body.reason)
    except LookupError as error:
        raise HTTPException(404, str(error))
    if selfie:
        tasks.add_task(get_storage().delete, selfie)
    return {"id": verification_id, "status": "approved" if body.approve else "rejected"}


@router.get("/sign-in")
def sign_in_options(settings: Settings = Depends(get_settings)):
    """Public: how the moderation page signs in. The anon key is public by design."""
    return {"dev": settings.dev_auth and settings.environment != "production",
            "supabase_url": settings.supabase_url if settings.supabase_anon_key else None,
            "supabase_anon_key": settings.supabase_anon_key}


@page.get("/admin")
def admin_page():
    """The moderation page. It holds no data itself: it calls the API with the moderator's token."""
    return HTMLResponse(ADMIN_PAGE.read_text(), headers={
        "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; "
                                   "script-src 'self' 'unsafe-inline'; connect-src 'self' https:; frame-ancestors 'none'"})
