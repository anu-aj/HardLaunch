"""Push notifications: right devices, no private content, dead tokens cleaned up."""

import pytest

from app import push
from tests.test_api import pair, person, sign_in

TOKEN_A = "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]"
TOKEN_B = "ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]"


@pytest.fixture
def sent(client, monkeypatch):
    """Send pushes synchronously and record what would go to Expo."""
    from app.config import get_settings
    monkeypatch.setenv("HL_PUSH_ENABLED", "true")
    get_settings.cache_clear()
    calls = []
    unregistered = set()

    class Response:
        def __init__(self, messages):
            self.messages = messages

        def raise_for_status(self):
            pass

        def json(self):
            return {"data": [{"status": "error", "details": {"error": "DeviceNotRegistered"}}
                             if m["to"] in unregistered else {"status": "ok", "id": "x"} for m in self.messages]}

    def fake_post(url, json, headers, timeout):
        assert url == push.EXPO_PUSH_URL
        calls.extend(json)
        return Response(json)

    monkeypatch.setattr(push, "_run", lambda function, *args: function(*args))
    monkeypatch.setattr(push.httpx, "post", fake_post)
    yield calls, unregistered
    get_settings.cache_clear()


def register(client, headers, token, status=204):
    response = client.post("/v1/me/push-tokens", headers=headers, json={"token": token, "platform": "ios"})
    assert response.status_code == status
    return response


def test_rejects_tokens_that_are_not_expo_tokens(client):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    register(client, a, "not-a-push-token-at-all", 422)


def test_new_message_notifies_the_other_person_without_its_text(client, sent):
    calls, _ = sent
    a, a_id, b, b_id = pair(client)
    register(client, a, TOKEN_A)
    register(client, b, TOKEN_B)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    calls.clear()
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    client.post(f"/v1/conversations/{chat['id']}/messages", headers=a, json={"text": "My secret plan for Friday"})
    assert calls == [{"to": TOKEN_B, "title": "New message", "body": "Alex sent you a message.",
                      "data": {"url": f"/chat/{chat['id']}"}, "sound": "default", "priority": "high",
                      "channelId": "default"}]


def test_mutual_yes_notifies_both_and_a_single_yes_notifies_nobody(client, sent):
    calls, _ = sent
    a, a_id, b, b_id = pair(client)
    register(client, a, TOKEN_A)
    register(client, b, TOKEN_B)
    client.get("/v1/matches", headers=a)  # Creates the introduction (and its own push).
    calls.clear()
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    assert calls == []
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    assert {(c["to"], c["body"]) for c in calls} == {
        (TOKEN_A, "You and Ben both want to meet. Say hello."),
        (TOKEN_B, "You and Alex both want to meet. Say hello."),
    }


def test_new_introductions_notify_without_naming_anyone(client, sent):
    calls, _ = sent
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    register(client, a, TOKEN_A)
    person(client, "ben", name="Ben", gender="man", likes=["woman"])
    client.get("/v1/matches", headers=sign_in(client, "ben"))
    assert [(c["to"], c["title"], c["body"]) for c in calls] == [
        (TOKEN_A, "Your first introductions are here", "People on your wavelength are waiting. Take a look.")]


def test_uninstalled_apps_lose_their_token(client, sent):
    calls, unregistered = sent
    a, a_id, b, b_id = pair(client)
    register(client, b, TOKEN_B)
    unregistered.add(TOKEN_B)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)  # Push to Ben fails: DeviceNotRegistered.
    calls.clear()
    client.post(f"/v1/matches/{b_id}/unmatch", headers=a, json={"confirm": True})
    person(client, "cal", name="Cal", gender="man", likes=["woman"])
    client.get("/v1/matches", headers=sign_in(client, "cal"))
    assert all(c["to"] != TOKEN_B for c in calls)


def test_signing_out_removes_the_device_and_a_shared_device_moves_accounts(client, sent):
    calls, _ = sent
    a, a_id, b, b_id = pair(client)
    register(client, a, TOKEN_A)
    register(client, b, TOKEN_A)  # Same phone, now signed in as Ben.
    client.get("/v1/matches", headers=a)
    calls.clear()
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    assert [c["body"] for c in calls] == ["You and Alex both want to meet. Say hello."]
    assert client.post("/v1/me/push-tokens/remove", headers=b, json={"token": TOKEN_A}).status_code == 204
    calls.clear()
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    client.post(f"/v1/conversations/{chat['id']}/messages", headers=a, json={"text": "Hi"})
    assert calls == []


def test_push_is_off_unless_enabled(client, monkeypatch):
    called = []
    monkeypatch.setattr(push, "_run", lambda *args: called.append(args))
    a, a_id, b, b_id = pair(client)
    register(client, b, TOKEN_B)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    assert called == []
