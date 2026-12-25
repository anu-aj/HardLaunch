"""Realtime events for connected apps.

An event is a small dict with a "type" and the profile IDs it is for ("to").
`publish()` is called inside the request transaction:

* PostgreSQL: it runs NOTIFY, which Postgres delivers only if the transaction
  commits, to every API process listening. Each process forwards the event to its
  own WebSocket connections. No extra service is needed, and it works with many
  workers and servers.
* SQLite (tests, quick local runs): it is delivered in-process after commit.

Events say what changed; apps refetch anything else they need. Missed events (an
app offline or reconnecting) are covered by apps refetching when they reconnect.
"""

import asyncio
import json
import logging

from sqlalchemy import func, select
from sqlalchemy.engine import make_url

from app.db import on_commit

CHANNEL = "hl_events"
MAX_CONNECTIONS_PER_PROFILE = 5
log = logging.getLogger("hardlaunch.events")


class Hub:
    """The WebSocket connections of this API process, by profile ID."""

    def __init__(self):
        self.connections: dict[str, set] = {}
        self.loop: asyncio.AbstractEventLoop | None = None

    def add(self, profile_id, websocket):
        sockets = self.connections.setdefault(profile_id, set())
        if len(sockets) >= MAX_CONNECTIONS_PER_PROFILE:
            return False
        sockets.add(websocket)
        return True

    def remove(self, profile_id, websocket):
        sockets = self.connections.get(profile_id)
        if sockets:
            sockets.discard(websocket)
            if not sockets:
                del self.connections[profile_id]

    async def deliver(self, event):
        payload = {key: value for key, value in event.items() if key != "to"}
        for profile_id in set(event.get("to", [])):
            for websocket in list(self.connections.get(profile_id, ())):
                try:
                    await websocket.send_json(payload)
                except Exception:
                    self.remove(profile_id, websocket)

    def deliver_soon(self, event):
        """From a request thread: hand the event to the event loop."""
        if self.loop is not None and not self.loop.is_closed():
            asyncio.run_coroutine_threadsafe(self.deliver(event), self.loop)


hub = Hub()


def publish(session, event):
    if not event.get("to"):
        return
    if session.bind.dialect.name == "postgresql":
        # Postgres limits a notification to 8000 bytes; messages are at most 1,000 characters.
        session.execute(select(func.pg_notify(CHANNEL, json.dumps(event, ensure_ascii=False))))
    else:
        on_commit(session, lambda: hub.deliver_soon(event))


def plain_dsn(database_url):
    """psycopg's own connection string from the SQLAlchemy URL."""
    return make_url(database_url).set(drivername="postgresql").render_as_string(hide_password=False)


async def listen(database_url, ready: asyncio.Event | None = None):
    """Forward this process's share of Postgres notifications. Reconnects on failure."""
    import psycopg

    while True:
        try:
            async with await psycopg.AsyncConnection.connect(plain_dsn(database_url), autocommit=True) as connection:
                await connection.execute(f"LISTEN {CHANNEL}")
                if ready is not None:
                    ready.set()
                async for notification in connection.notifies():
                    try:
                        await hub.deliver(json.loads(notification.payload))
                    except ValueError:
                        log.warning("Ignored a malformed event")
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Event listener lost its connection; reconnecting")
            await asyncio.sleep(2)
