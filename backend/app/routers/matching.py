from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app import services
from app.db import get_db
from app.deps import my_complete_profile
from app.schemas import BlockRequest, SendMessage, StartConversation, UnmatchRequest

router = APIRouter(prefix="/v1")


@router.get("/matches")
def matches(row=Depends(my_complete_profile), session: Session = Depends(get_db)):
    """Up to three saved matches, plus the unmatch allowance."""
    return services.matches(session, row)


@router.post("/matches/{other_id}/meet")
def meet(other_id: str, row=Depends(my_complete_profile), session: Session = Depends(get_db)):
    """Say "I'd like to meet". Chat opens when both people have said it."""
    return services.meet(session, row, other_id)


@router.post("/matches/{other_id}/unmatch")
def unmatch(other_id: str, body: UnmatchRequest, row=Depends(my_complete_profile),
            session: Session = Depends(get_db)):
    if not body.confirm:
        raise HTTPException(422, "Confirm that you want to end this connection first.")
    result = services.unmatch_tracked(session, row, other_id, body.reason)
    return {**result, "unmatched_id": other_id}


@router.post("/matches/{other_id}/block")
def block(other_id: str, body: BlockRequest, row=Depends(my_complete_profile),
          session: Session = Depends(get_db)):
    """Block, and optionally report. Always free."""
    if not body.confirm:
        raise HTTPException(422, "Confirm that you want to block this person first.")
    result = services.block(session, row, other_id, body.report, body.reason, body.details)
    return {**result, "blocked_id": other_id, "reported": body.report}


@router.get("/conversations")
def conversations(row=Depends(my_complete_profile), session: Session = Depends(get_db)):
    return services.list_conversations(session, row)


@router.post("/conversations")
def start_conversation(body: StartConversation, row=Depends(my_complete_profile),
                       session: Session = Depends(get_db)):
    """Start or reopen a chat with a mutual match."""
    return services.start_conversation(session, row, body.other_id)


@router.get("/conversations/{conversation_id}")
def conversation(conversation_id: str, row=Depends(my_complete_profile), session: Session = Depends(get_db)):
    return services.get_conversation(session, row, conversation_id)


@router.post("/conversations/{conversation_id}/messages")
def send(conversation_id: str, body: SendMessage, row=Depends(my_complete_profile),
         session: Session = Depends(get_db)):
    """The sender is always the signed-in account."""
    return services.send_message(session, row, conversation_id, body.text)
