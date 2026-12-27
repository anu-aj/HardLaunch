"""End-to-end API tests: real HTTP requests through FastAPI into the database."""

from hardlaunch.questions import QUESTIONS

ANSWERS = {str(q["id"]): 3 for q in QUESTIONS}


def sign_in(client, subject):
    token = client.post("/v1/auth/dev-token", json={"subject": subject}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def profile(name, gender, likes, intention="Casual dating", **extra):
    data = {"name": name, "age": 28, "city": "Sydney", "gender": gender, "preferred_genders": likes,
            "age_min": 20, "age_max": 40, "intention": intention, "interests": ["Coffee", "Films"]}
    if intention == "Long-term relationship":
        data["answers"] = ANSWERS
    data.update(extra)
    return data


def person(client, subject, **kwargs):
    headers = sign_in(client, subject)
    assert client.post("/v1/me", headers=headers).status_code == 201
    response = client.post("/v1/me/complete", headers=headers, json={"profile": profile(**kwargs)})
    assert response.status_code == 200, response.json()
    return headers, response.json()["profile"]["id"]


def pair(client, intention="Casual dating"):
    a, a_id = person(client, "alex", name="Alex", gender="woman", likes=["man"], intention=intention)
    b, b_id = person(client, "ben", name="Ben", gender="man", likes=["woman"], intention=intention)
    return a, a_id, b, b_id


def test_health_and_config(client):
    assert client.get("/health").json() == {"status": "ok"}
    assert len(client.get("/v1/config").json()["questions"]) == 15


def test_requires_a_valid_token(client):
    assert client.get("/v1/me").status_code == 401
    assert client.get("/v1/me", headers={"Authorization": "Bearer forged"}).status_code == 401


def test_dev_tokens_are_off_unless_enabled(client, monkeypatch):
    from app.config import get_settings
    monkeypatch.setenv("HL_DEV_AUTH", "false")
    get_settings.cache_clear()
    assert client.post("/v1/auth/dev-token", json={"subject": "x"}).status_code == 404


def test_one_profile_per_account_and_draft_progress(client):
    headers = sign_in(client, "sam")
    assert client.get("/v1/me", headers=headers).status_code == 404
    assert client.post("/v1/me", headers=headers).status_code == 201
    assert client.post("/v1/me", headers=headers).status_code == 409
    saved = client.put("/v1/me/draft", headers=headers,
                       json={"profile": {"name": "Sam", "id": "someone-else"}, "step": "preferences"}).json()
    assert saved["step"] == "preferences" and saved["profile"]["name"] == "Sam"
    assert saved["profile"]["id"] != "someone-else"  # The body can never choose whose profile it is.


def test_invalid_fields_return_422_with_field_names(client):
    headers = sign_in(client, "sam")
    client.post("/v1/me", headers=headers)
    response = client.post("/v1/me/complete", headers=headers, json={"profile": {"name": "Sam", "age": 12}})
    assert response.status_code == 422 and "age" in response.json()["fields"]


def test_long_term_needs_the_quiz(client):
    headers = sign_in(client, "sam")
    client.post("/v1/me", headers=headers)
    data = profile("Sam", "woman", ["man"], intention="Long-term relationship")
    del data["answers"]
    assert client.post("/v1/me/complete", headers=headers, json={"profile": data}).status_code == 422


def test_eligible_people_are_matched_both_ways(client):
    a, a_id, b, b_id = pair(client, "Long-term relationship")
    mine = client.get("/v1/matches", headers=a).json()
    assert [m["profile"]["id"] for m in mine["matches"]] == [b_id]
    assert mine["matches"][0]["meet_status"] == "not_yet"
    assert [m["profile"]["id"] for m in client.get("/v1/matches", headers=b).json()["matches"]] == [a_id]


def test_no_match_across_intentions(client):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"], intention="Casual dating")
    person(client, "ben", name="Ben", gender="man", likes=["woman"], intention="Exploring connections")
    assert client.get("/v1/matches", headers=a).json()["matches"] == []


def test_at_most_three_matches(client):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    for i in range(5):
        person(client, f"man{i}", name=f"Man{i}", gender="man", likes=["woman"])
    assert client.get("/v1/matches", headers=a).json()["active_match_count"] == 3


def test_chat_opens_only_after_both_say_yes(client):
    a, a_id, b, b_id = pair(client)
    assert client.post("/v1/conversations", headers=a, json={"other_id": b_id}).status_code == 422
    waiting = client.post(f"/v1/matches/{b_id}/meet", headers=a).json()
    assert waiting["matches"][0]["meet_status"] == "waiting"
    # One person's yes stays private.
    assert client.get("/v1/matches", headers=b).json()["matches"][0]["meet_status"] == "not_yet"
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    assert chat["can_send"] is True
    sent = client.post(f"/v1/conversations/{chat['id']}/messages", headers=a, json={"text": "Hi Ben!"}).json()
    assert sent["messages"][0]["sender_id"] == a_id
    reply = client.post(f"/v1/conversations/{chat['id']}/messages", headers=b, json={"text": "Hi Alex"}).json()
    assert [m["text"] for m in reply["messages"]] == ["Hi Ben!", "Hi Alex"]
    assert len(client.get("/v1/conversations", headers=b).json()) == 1


def test_outsiders_cannot_read_a_conversation(client):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    outsider, _ = person(client, "eve", name="Eve", gender="woman", likes=["woman"])
    assert client.get(f"/v1/conversations/{chat['id']}", headers=outsider).status_code == 404  # Not revealed to outsiders.


def test_two_unmatches_per_seven_hours(client):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    for i in range(6):
        person(client, f"man{i}", name=f"Man{i}", gender="man", likes=["woman"])
    for expected, active in ((1, 2), (0, 1)):
        other = client.get("/v1/matches", headers=a).json()["matches"][0]["profile"]["id"]
        result = client.post(f"/v1/matches/{other}/unmatch", headers=a, json={"confirm": True}).json()
        assert result["unmatch_policy"]["remaining"] == expected
        assert result["active_match_count"] == active  # Refilled at the next weekly drop.
    other = client.get("/v1/matches", headers=a).json()["matches"][0]["profile"]["id"]
    refused = client.post(f"/v1/matches/{other}/unmatch", headers=a, json={"confirm": True})
    assert refused.status_code == 429


def test_block_is_free_and_permanent(client):
    a, a_id, b, b_id = pair(client)
    result = client.post(f"/v1/matches/{b_id}/block", headers=a, json={"confirm": True, "report": True}).json()
    assert result["reported"] is True and result["matches"] == []
    assert result["unmatch_policy"]["remaining"] == 2
    assert client.get("/v1/matches", headers=b).json()["matches"] == []


def test_edit_that_would_end_a_match_is_refused(client):
    a, a_id, b, b_id = pair(client)
    edited = profile("Alex", "woman", ["man"], age_max=25)  # Ben is 28.
    response = client.post("/v1/me/complete", headers=a, json={"profile": edited})
    assert response.status_code == 409 and "Ben" in response.json()["detail"]


def test_relationship_type_changes_once_a_month(client):
    a, a_id, b, b_id = pair(client)
    changed = profile("Alex", "woman", ["man"], intention="Exploring connections")
    assert client.post("/v1/me/complete", headers=a, json={"profile": changed}).status_code == 409
    ok = client.post("/v1/me/complete", headers=a, json={"profile": changed, "confirm_type_change": True}).json()
    assert ok["matches_refreshed"] == 1
    again = profile("Alex", "woman", ["man"])
    assert client.post("/v1/me/complete", headers=a,
                       json={"profile": again, "confirm_type_change": True}).status_code == 409


def test_delete_removes_profile_and_conversations(client):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    client.post("/v1/conversations", headers=a, json={"other_id": b_id})
    assert client.post("/v1/me/delete", headers=a, json={"confirm": False}).status_code == 422
    deleted = client.post("/v1/me/delete", headers=a, json={"confirm": True}).json()
    assert deleted["deleted_conversations"] == 1
    assert client.get("/v1/me", headers=a).status_code == 404
    assert client.get("/v1/conversations", headers=b).json() == []
    assert client.get("/v1/matches", headers=b).json()["matches"] == []


def test_simultaneous_unmatches_cannot_beat_the_limit(client):
    """The Postgres advisory lock serialises quota checks across requests."""
    import os
    from concurrent.futures import ThreadPoolExecutor

    import pytest
    if "postgresql" not in os.environ.get("HL_TEST_DATABASE_URL", ""):
        pytest.skip("Needs PostgreSQL (set HL_TEST_DATABASE_URL).")
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    for i in range(8):
        person(client, f"man{i}", name=f"Man{i}", gender="man", likes=["woman"])
    targets = [m["profile"]["id"] for m in client.get("/v1/matches", headers=a).json()["matches"]]
    with ThreadPoolExecutor(3) as pool:
        codes = list(pool.map(lambda other: client.post(f"/v1/matches/{other}/unmatch", headers=a,
                                                        json={"confirm": True}).status_code, targets))
    assert sorted(codes) == [200, 200, 429]


def test_messages_sent_within_a_second_stay_in_order(client):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    texts = [f"message {i}" for i in range(12)]
    for i, text in enumerate(texts):
        client.post(f"/v1/conversations/{chat['id']}/messages", headers=a if i % 2 else b, json={"text": text})
    for headers in (a, b):
        shown = client.get(f"/v1/conversations/{chat['id']}", headers=headers).json()["messages"]
        assert [m["text"] for m in shown] == texts
