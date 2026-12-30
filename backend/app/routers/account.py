import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app import moderation, repository as repo, services
from app.auth import current_subject, issue_token
from app.config import Settings, get_settings
from app.db import get_db, lock_matching
from app.deps import my_complete_profile, my_profile
from app.photo_processing import MAX_UPLOAD_BYTES, PhotoError, process_photo
from app.storage import LocalStorage, get_storage
from app.supabase_admin import delete_auth_user
from app.push import valid_token
from app.schemas import CompleteRequest, Confirm, DevTokenRequest, DraftRequest, PushTokenRemove, PushTokenRequest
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
def delete_me(body: Confirm, tasks: BackgroundTasks, row=Depends(my_profile), session: Session = Depends(get_db),
              settings: Settings = Depends(get_settings)):
    """Permanently delete the profile, its photo, matches, conversations and sign-in account."""
    if not body.confirm:
        raise HTTPException(422, "Confirm deletion of your profile first.")
    subject, photo_key = row.auth_subject, row.photo_key
    result = services.delete_profile(session, row)
    # Background tasks run after the transaction has committed.
    for key in [photo_key, *result.pop("_selfie_keys")]:
        if key:
            tasks.add_task(get_storage().delete, key)
    tasks.add_task(delete_auth_user, settings, subject)
    return result


@router.put("/me/photo")
async def upload_photo(tasks: BackgroundTasks, file: UploadFile = File(...), row=Depends(my_profile),
                       session: Session = Depends(get_db)):
    """Upload or replace your photo. It is re-encoded, with location and other metadata removed."""
    raw = await file.read(MAX_UPLOAD_BYTES + 1)
    try:
        data = process_photo(raw)
    except PhotoError as error:
        raise HTTPException(422, str(error))
    old_key = row.photo_key
    key = f"profiles/{row.id}/{uuid.uuid4().hex}.jpg"
    get_storage().put(key, data, "image/jpeg")
    row.photo_key = key
    row.verified_at = None  # A new photo needs verifying again.
    session.flush()
    if old_key:
        tasks.add_task(get_storage().delete, old_key)
    return services.session_view(row)


@router.delete("/me/photo")
def delete_photo(tasks: BackgroundTasks, row=Depends(my_profile), session: Session = Depends(get_db)):
    """Remove your photo; your avatar is shown instead."""
    old_key = row.photo_key
    row.photo_key = ""
    row.verified_at = None
    session.flush()
    if old_key:
        tasks.add_task(get_storage().delete, old_key)
    return services.session_view(row)


@router.get("/media/{key:path}", include_in_schema=False)
def media(key: str, expires: int = Query(...), sig: str = Query(...)):
    """Serves signed links for local development storage only. In production, links go to the bucket."""
    storage = get_storage()
    data = storage.read_signed(key, expires, sig) if isinstance(storage, LocalStorage) else None
    if data is None:
        raise HTTPException(404, "Not found.")
    return Response(data, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=300"})



@router.post("/me/push-tokens", status_code=204)
def add_push_token(body: PushTokenRequest, row=Depends(my_profile), session: Session = Depends(get_db)):
    """Register this device for notifications (an Expo push token)."""
    if not valid_token(body.token):
        raise HTTPException(422, "That is not an Expo push token.")
    repo.save_push_token(session, row.id, body.token, body.platform)


@router.post("/me/push-tokens/remove", status_code=204)
def remove_push_token(body: PushTokenRemove, row=Depends(my_profile), session: Session = Depends(get_db)):
    """Stop notifications on this device, for example when signing out."""
    repo.remove_push_token(session, row.id, body.token)


@router.post("/me/verification")
def start_verification(row=Depends(my_complete_profile), session: Session = Depends(get_db)):
    """Get a random pose to copy in a selfie."""
    try:
        return moderation.start_verification(session, row)
    except ValueError as error:
        raise HTTPException(409, str(error))


@router.put("/me/verification/{verification_id}")
async def submit_selfie(verification_id: int, file: UploadFile = File(...), row=Depends(my_complete_profile),
                        session: Session = Depends(get_db)):
    """Upload the selfie. Only moderators see it, and it is deleted after review."""
    raw = await file.read(MAX_UPLOAD_BYTES + 1)
    try:
        data = process_photo(raw)
    except PhotoError as error:
        raise HTTPException(422, str(error))
    key = f"verifications/{row.id}/{uuid.uuid4().hex}.jpg"
    try:
        moderation.submit_selfie(session, row, verification_id, key)
    except ValueError as error:
        raise HTTPException(409, str(error))
    get_storage().put(key, data, "image/jpeg")
    return services.session_view(row)
