"""Push notifications through Expo's push service (which relays to Apple and Google).

Notifications are queued inside the request and sent after the transaction commits,
on a background thread, so a slow push service never slows the app down.

Privacy: lock screens are visible to anyone nearby, so notifications never contain
message text or say who you were newly introduced to.
"""

import logging
import re
from concurrent.futures import ThreadPoolExecutor

import httpx
from sqlalchemy import delete, select

from app.config import get_settings
from app.db import on_commit
from app.tables import PushToken

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
TOKEN_PATTERN = re.compile(r"^Expo(nent)?PushToken\[[A-Za-z0-9_\-]{10,180}\]$")
BATCH = 100  # Expo accepts up to 100 notifications per request.
log = logging.getLogger("hardlaunch.push")
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="push")


def valid_token(token):
    return isinstance(token, str) and bool(TOKEN_PATTERN.match(token))


def notify(session, profile_ids, title, body, url):
    """Queue a notification to every device of these profiles, sent after commit."""
    ids = sorted(set(profile_ids))
    if ids and get_settings().push_enabled:
        on_commit(session, lambda: _run(send, ids, title, body, url))


def _run(function, *args):
    _executor.submit(function, *args)


def send(profile_ids, title, body, url):
    from app.db import get_engine  # Imported here: this runs on a worker thread.
    from sqlalchemy.orm import Session

    settings = get_settings()
    with Session(get_engine()) as session:
        tokens = list(session.scalars(select(PushToken.token).where(PushToken.profile_id.in_(profile_ids))))
        if not tokens:
            return
        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        if settings.expo_access_token:
            headers["Authorization"] = f"Bearer {settings.expo_access_token}"
        dead = []
        for start in range(0, len(tokens), BATCH):
            chunk = tokens[start:start + BATCH]
            messages = [{"to": token, "title": title, "body": body, "data": {"url": url}, "sound": "default",
                         "priority": "high", "channelId": "default"} for token in chunk]
            try:
                response = httpx.post(EXPO_PUSH_URL, json=messages, headers=headers, timeout=10)
                response.raise_for_status()
                tickets = response.json().get("data", [])
            except (httpx.HTTPError, ValueError) as error:
                log.warning("Push request failed: %s", type(error).__name__)
                continue
            for token, ticket in zip(chunk, tickets):
                if ticket.get("status") == "error" and ticket.get("details", {}).get("error") == "DeviceNotRegistered":
                    dead.append(token)  # The app was uninstalled or notifications were turned off.
        if dead:
            session.execute(delete(PushToken).where(PushToken.token.in_(dead)))
            session.commit()
