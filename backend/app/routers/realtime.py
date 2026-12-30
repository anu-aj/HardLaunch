"""WebSocket for live updates: new messages and changed matches.

Browsers cannot set headers on a WebSocket, and tokens in URLs end up in logs, so
the app sends its token as the first message: {"type": "auth", "token": "..."}.
The server replies {"type": "ready"}, then sends events as they happen and a
{"type": "ping"} every 25 seconds. When the token expires the socket closes with
code 4401, and the app reconnects with a fresh token.
"""

import asyncio
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from app import repository as repo
from app.moderation import restriction
from app.auth import AuthError, account_claims
from app.config import get_settings
from app.db import get_db
from app.events import hub

router = APIRouter()
AUTH_SECONDS = 10
PING_SECONDS = 25
UNAUTHORISED, TOO_MANY = 4401, 4429


def _profile_id(subject):
    db = get_db()
    session = next(db)
    try:
        row = repo.profile_for_subject(session, subject)
        if row is not None and restriction(row):
            return None
        return row.id if row is not None else None
    finally:
        db.close()


@router.websocket("/v1/ws")
async def live(websocket: WebSocket):
    await websocket.accept()
    try:
        first = await asyncio.wait_for(websocket.receive_json(), AUTH_SECONDS)
        if not isinstance(first, dict) or first.get("type") != "auth" or not isinstance(first.get("token"), str):
            raise AuthError(401, "Send your token first.")
        claims = account_claims(first["token"], get_settings())
        profile_id = await run_in_threadpool(_profile_id, claims["sub"])
        if profile_id is None:
            raise AuthError(401, "Create your profile first.")
    except (AuthError, asyncio.TimeoutError, ValueError, KeyError, WebSocketDisconnect):
        await _close(websocket, UNAUTHORISED)
        return

    if not hub.add(profile_id, websocket):
        await _close(websocket, TOO_MANY)
        return
    try:
        await websocket.send_json({"type": "ready"})
        expires = float(claims["exp"])
        while True:
            try:
                await asyncio.wait_for(websocket.receive_text(), PING_SECONDS)  # The app may send pings; ignored.
            except asyncio.TimeoutError:
                if time.time() >= expires:
                    await _close(websocket, UNAUTHORISED)
                    return
                await websocket.send_json({"type": "ping"})
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        hub.remove(profile_id, websocket)


async def _close(websocket, code):
    try:
        await websocket.close(code)
    except RuntimeError:
        pass
