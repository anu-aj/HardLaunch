"""Live updates over the WebSocket: delivered to the right people only, after commit."""

import contextlib
import threading
import time

import jwt
import pytest
from starlette.websockets import WebSocketDisconnect

from app.routers import realtime
from tests.test_api import pair, person, sign_in


def receive(ws, timeout=5):
    """ws.receive_json with a timeout, so a missing event fails instead of hanging."""
    box = {}

    def run():
        try:
            box["value"] = ws.receive_json()
        except Exception as error:  # noqa: BLE001
            box["error"] = error
    thread = threading.Thread(target=run, daemon=True)
    thread.start()
    thread.join(timeout)
    if thread.is_alive():
        raise AssertionError("No event arrived in time")
    if "error" in box:
        raise box["error"]
    return box["value"]


def next_event(ws):
    """The next event that is not a keep-alive ping."""
    while True:
        event = receive(ws)
        if event != {"type": "ping"}:
            return event


@pytest.fixture
def sockets():
    """Opened sockets are closed properly at the end of each test."""
    with contextlib.ExitStack() as stack:
        yield stack


def connect(client, headers, stack):
    ws = stack.enter_context(client.websocket_connect("/v1/ws"))
    ws.send_json({"type": "auth", "token": headers["Authorization"].split()[1]})
    assert receive(ws) == {"type": "ready"}
    return ws


@pytest.fixture
def fast_pings(monkeypatch):
    monkeypatch.setattr(realtime, "PING_SECONDS", 0.4)


def mutual(client):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    return a, a_id, b, b_id, chat


def test_rejects_connections_without_a_valid_token(client):
    with client.websocket_connect("/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": "forged"})
        with pytest.raises(WebSocketDisconnect) as closed:
            receive(ws)
        assert closed.value.code == 4401


def test_rejects_accounts_without_a_profile(client):
    with client.websocket_connect("/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": sign_in(client, "nobody")["Authorization"].split()[1]})
        with pytest.raises(WebSocketDisconnect):
            receive(ws)


def test_messages_arrive_live_for_both_people_only(client, fast_pings, sockets):
    a, a_id, b, b_id, chat = mutual(client)
    outsider, _ = person(client, "eve", name="Eve", gender="woman", likes=["woman"])
    to_a, to_b, to_eve = connect(client, a, sockets), connect(client, b, sockets), connect(client, outsider, sockets)
    client.post(f"/v1/conversations/{chat['id']}/messages", headers=b, json={"text": "Hello Alex"})
    for ws in (to_a, to_b):
        event = next_event(ws)
        assert event["type"] == "message" and event["conversation_id"] == chat["id"]
        assert event["message"]["text"] == "Hello Alex" and event["message"]["sender_id"] == b_id
        assert "to" not in event  # Recipients are never revealed.
    assert receive(to_eve) == {"type": "ping"}


def test_one_persons_yes_stays_private_until_mutual(client, fast_pings, sockets):
    a, a_id, b, b_id = pair(client)
    client.get("/v1/matches", headers=a)  # The introduction itself is announced to both; make it first.
    to_a, to_b = connect(client, a, sockets), connect(client, b, sockets)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    assert next_event(to_a) == {"type": "matches"}   # Alex's other devices update.
    assert receive(to_b) == {"type": "ping"}      # Ben learns nothing.
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    assert next_event(to_a) == {"type": "matches"}
    assert next_event(to_b) == {"type": "matches"}


def test_new_introductions_are_announced(client, sockets):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    to_a = connect(client, a, sockets)
    person(client, "ben", name="Ben", gender="man", likes=["woman"])
    client.get("/v1/matches", headers=sign_in(client, "ben"))
    assert next_event(to_a) == {"type": "matches"}


def test_failed_requests_announce_nothing(client, fast_pings, sockets):
    a, a_id, b, b_id, chat = mutual(client)
    to_b = connect(client, b, sockets)
    too_long = client.post(f"/v1/conversations/{chat['id']}/messages", headers=a, json={"text": "x" * 1001})
    assert too_long.status_code == 422
    assert receive(to_b) == {"type": "ping"}


def test_socket_closes_when_the_token_expires(client, fast_pings):
    from app.config import get_settings
    person(client, "alex", name="Alex", gender="woman", likes=["man"])
    settings = get_settings()
    token = jwt.encode({"sub": "alex", "aud": settings.jwt_audience, "exp": int(time.time()) + 1},
                       settings.jwt_secret, algorithm="HS256")
    with client.websocket_connect("/v1/ws") as ws:
        ws.send_json({"type": "auth", "token": token})
        assert receive(ws) == {"type": "ready"}
        with pytest.raises(WebSocketDisconnect) as closed:
            while True:
                receive(ws, timeout=5)
        assert closed.value.code == 4401


def test_limits_connections_per_person(client, sockets):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    opened = [connect(client, a, sockets) for _ in range(5)]
    with client.websocket_connect("/v1/ws") as extra:
        extra.send_json({"type": "auth", "token": a["Authorization"].split()[1]})
        with pytest.raises(WebSocketDisconnect) as closed:
            receive(extra)
        assert closed.value.code == 4429
    assert len(opened) == 5
