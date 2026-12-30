"""Reports and moderation, photo verification, and analytics."""

import os

from tests.test_api import pair, person, sign_in
from tests.test_photos import jpeg_with_gps, upload


def mutual_chat(client, a, a_id, b, b_id, text="Hi!"):
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    client.post(f"/v1/conversations/{chat['id']}/messages", headers=b, json={"text": text})
    return chat["id"]


def report(client, headers, other_id, reason="harassment", details=""):
    response = client.post(f"/v1/matches/{other_id}/block", headers=headers,
                           json={"confirm": True, "report": True, "reason": reason, "details": details})
    assert response.status_code == 200, response.json()
    return response


# ---- access ----

def test_moderation_api_is_hidden_from_everyone_else(client):
    a, *_ = pair(client)
    assert client.get("/v1/admin/reports", headers=a).status_code == 404
    assert client.get("/v1/admin/metrics", headers=sign_in(client, "mod")).status_code == 200
    page = client.get("/admin")
    assert page.status_code == 200 and "frame-ancestors 'none'" in page.headers["content-security-policy"]
    assert page.headers["cache-control"] == "no-store"


# ---- reports ----

def test_a_report_reaches_moderators_with_the_shared_chat(client):
    a, a_id, b, b_id = pair(client)
    mutual_chat(client, a, a_id, b, b_id, text="You'd better reply.")
    report(client, a, b_id, details="Pushy messages.")
    mod = sign_in(client, "mod")
    queue = client.get("/v1/admin/reports", headers=mod).json()["reports"]
    assert len(queue) == 1 and queue[0]["reported"]["name"] == "Ben" and queue[0]["details"] == "Pushy messages."
    detail = client.get(f"/v1/admin/reports/{queue[0]['id']}", headers=mod).json()
    assert [m["text"] for m in detail["messages"]] == ["You'd better reply."]


def test_unknown_report_reasons_are_rejected(client):
    a, a_id, b, b_id = pair(client)
    response = client.post(f"/v1/matches/{b_id}/block", headers=a, json={"confirm": True, "report": True, "reason": "meh"})
    assert response.status_code == 422


def test_suspension_removes_someone_from_matching_until_it_ends(client):
    a, a_id, b, b_id = pair(client)
    c, c_id = person(client, "cara", name="Cara", gender="woman", likes=["man"])
    assert [m["profile"]["name"] for m in client.get("/v1/matches", headers=c).json()["matches"]] == ["Ben"]
    report(client, a, b_id)
    mod = sign_in(client, "mod")
    report_id = client.get("/v1/admin/reports", headers=mod).json()["reports"][0]["id"]
    resolved = client.post(f"/v1/admin/reports/{report_id}/resolve", headers=mod,
                           json={"action": "suspend", "days": 7, "note": "Threatening.", "notice": "Be kind."}).json()
    assert resolved["status"] == "actioned" and resolved["history"][-1]["note"] == "Threatening."
    assert client.get("/v1/matches", headers=c).json()["matches"] == []  # Cara's introduction to Ben ended.
    blocked = client.get("/v1/matches", headers=b)
    assert blocked.status_code == 403 and "suspended until" in blocked.json()["detail"]
    me = client.get("/v1/me", headers=b).json()  # He can still see why, and delete his account.
    assert me["standing"] == "suspended" and me["notice"] == "Be kind." and me["restricted"]


def test_bans_close_every_report_and_block_the_live_connection(client):
    a, a_id, b, b_id = pair(client)
    report(client, a, b_id)
    mod = sign_in(client, "mod")
    report_id = client.get("/v1/admin/reports", headers=mod).json()["reports"][0]["id"]
    client.post(f"/v1/admin/reports/{report_id}/resolve", headers=mod, json={"action": "ban"})
    assert client.get("/v1/admin/reports", headers=mod).json()["reports"] == []
    assert client.get("/v1/matches", headers=b).status_code == 403
    token = b["Authorization"].split()[1]
    with client.websocket_connect("/v1/ws") as socket:
        socket.send_json({"type": "auth", "token": token})
        try:
            socket.receive_json()
            raise AssertionError("A banned account got a live connection.")
        except Exception as closed:  # noqa: BLE001
            assert getattr(closed, "code", 4401) == 4401


def test_warnings_keep_people_matched_and_show_a_notice(client):
    a, a_id, b, b_id = pair(client)
    report(client, a, b_id)
    mod = sign_in(client, "mod")
    report_id = client.get("/v1/admin/reports", headers=mod).json()["reports"][0]["id"]
    client.post(f"/v1/admin/reports/{report_id}/resolve", headers=mod, json={"action": "warn"})
    me = client.get("/v1/me", headers=b).json()
    assert me["standing"] == "warned" and "community guidelines" in me["notice"] and me["restricted"] is None
    assert client.get("/v1/matches", headers=b).status_code == 200


def test_reports_from_three_people_pause_someone_until_reviewed(client):
    target, target_id = person(client, "max", name="Max", gender="man", likes=["woman"])
    reporters = [person(client, f"w{i}", name=f"W{i}", gender="woman", likes=["man"])[0] for i in range(3)]
    for i, headers in enumerate(reporters):
        report(client, headers, target_id, reason="scam")
        standing = client.get("/v1/me", headers=target).json()["standing"]
        assert standing == ("suspended" if i == 2 else "active")
    assert "paused while our team" in client.get("/v1/matches", headers=target).json()["detail"]
    mod = sign_in(client, "mod")
    assert client.post(f"/v1/admin/profiles/{target_id}/action", headers=mod, json={"action": "restore"}).json()["standing"] == "active"


def test_an_underage_report_pauses_at_once_and_is_reviewed_first(client):
    a, a_id, b, b_id = pair(client)
    c, c_id = person(client, "cara", name="Cara", gender="woman", likes=["man"])
    report(client, c, b_id, reason="harassment")
    report(client, a, b_id, reason="underage")
    assert client.get("/v1/me", headers=b).json()["standing"] == "suspended"
    queue = client.get("/v1/admin/reports", headers=sign_in(client, "mod")).json()["reports"]
    assert [r["reason"] for r in queue] == ["underage", "harassment"] and queue[0]["urgent"]


# ---- verification ----

def test_verification_flow_and_badge(client):
    a, a_id, b, b_id = pair(client)
    assert client.post("/v1/me/verification", headers=b).status_code == 409  # Needs a profile photo first.
    upload(client, b, jpeg_with_gps())
    started = client.post("/v1/me/verification", headers=b).json()
    assert started["pose"]
    me = client.put(f"/v1/me/verification/{started['id']}", headers=b,
                    files={"file": ("selfie.jpg", jpeg_with_gps(), "image/jpeg")}).json()
    assert me["verification"]["status"] == "pending"
    assert client.post("/v1/me/verification", headers=b).status_code == 409  # Already waiting.

    mod = sign_in(client, "mod")
    [item] = client.get("/v1/admin/verifications", headers=mod).json()["verifications"]
    assert item["pose"] == started["pose"] and item["selfie"] and item["person"]["photo"]
    selfies = os.path.join(os.environ["HL_LOCAL_STORAGE_DIR"], "verifications")
    assert os.listdir(os.path.join(selfies, b_id))
    client.post(f"/v1/admin/verifications/{item['id']}", headers=mod, json={"approve": True})
    assert os.listdir(os.path.join(selfies, b_id)) == []  # The selfie is deleted after review.

    assert client.get("/v1/me", headers=b).json()["verified"] is True
    card = client.get("/v1/matches", headers=a).json()["matches"][0]["profile"]
    assert card["verified"] is True
    upload(client, b, jpeg_with_gps())  # A new photo needs verifying again.
    assert client.get("/v1/me", headers=b).json()["verified"] is False


def test_rejected_verification_says_why(client):
    a, a_id, b, b_id = pair(client)
    upload(client, b, jpeg_with_gps())
    started = client.post("/v1/me/verification", headers=b).json()
    client.put(f"/v1/me/verification/{started['id']}", headers=b, files={"file": ("s.jpg", jpeg_with_gps(), "image/jpeg")})
    mod = sign_in(client, "mod")
    item = client.get("/v1/admin/verifications", headers=mod).json()["verifications"][0]
    client.post(f"/v1/admin/verifications/{item['id']}", headers=mod, json={"approve": False, "reason": "Face not visible."})
    me = client.get("/v1/me", headers=b).json()
    assert me["verified"] is False and me["verification"] == {"status": "rejected", "reason": "Face not visible."}
    assert client.post("/v1/me/verification", headers=b).status_code == 200  # They can try again.


def test_someone_cannot_submit_another_persons_verification(client):
    a, a_id, b, b_id = pair(client)
    upload(client, b, jpeg_with_gps())
    started = client.post("/v1/me/verification", headers=b).json()
    response = client.put(f"/v1/me/verification/{started['id']}", headers=a,
                          files={"file": ("s.jpg", jpeg_with_gps(), "image/jpeg")})
    assert response.status_code == 409


# ---- analytics ----

def test_funnel_metrics(client):
    a, a_id, b, b_id = pair(client)
    client.post("/v1/me", headers=sign_in(client, "drafter"))  # Signs up, never finishes.
    mutual_chat(client, a, a_id, b, b_id)
    m = client.get("/v1/admin/metrics", headers=sign_in(client, "mod")).json()
    assert m["people"]["signed_up"] == 3 and m["people"]["profile_completed"] == 2
    assert m["events"]["introduced"] == 2 and m["events"]["mutual"] == 2 and m["events"]["first_message"] == 1
    assert m["rates"] == {"completion": 0.667, "mutual_per_introduction": 1.0, "hello_per_mutual": 1.0,
                          "faded_per_introduction": 0.0, "reports_per_introduction": 0.0}


def test_deleting_an_account_keeps_counts_but_not_the_person(client):
    a, a_id, b, b_id = pair(client)
    client.post("/v1/me/delete", headers=a, json={"confirm": True})
    m = client.get("/v1/admin/metrics", headers=sign_in(client, "mod")).json()
    assert m["events"]["signed_up"] == 2
    from app.db import get_db
    from app.tables import AnalyticsEvent
    from sqlalchemy import select
    db = get_db()
    session = next(db)
    assert a_id not in set(session.scalars(select(AnalyticsEvent.profile_id)))
    next(db, None)
