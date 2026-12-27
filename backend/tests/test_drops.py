"""Weekly introduction drops, introductions that fade, and the reminder before they do."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import update

from app import schedule, services
from app.config import get_settings
from app.db import get_db
from app.tables import ConnectionPair, MeetRequest
from tests.test_api import pair, person, sign_in

SYDNEY_SUNDAY_7PM = datetime(2027, 1, 10, 8, 0, tzinfo=timezone.utc)  # 19:00 AEDT


def next_sydney_drop():
    return schedule.next_drop("Sydney", datetime.now(timezone.utc), get_settings())


def run(function, *args):
    """Call a service in its own committed transaction, like the scheduled job."""
    db = get_db()
    session = next(db)
    result = function(session, *args)
    next(db, None)
    return result


def age_pairs(days, mutual_days=None):
    """Pretend every introduction was made `days` ago (and became mutual `mutual_days` ago)."""
    def change(session):
        past = datetime.now(timezone.utc) - timedelta(days=days)
        session.execute(update(ConnectionPair).values(created_at=past))
        if mutual_days is not None:
            session.execute(update(MeetRequest).values(created_at=datetime.now(timezone.utc) - timedelta(days=mutual_days)))
    run(change)


def active(client, headers):
    return [m["profile"]["name"] for m in client.get("/v1/matches", headers=headers).json()["matches"]]


# ---- the schedule ----

@pytest.mark.parametrize("now, city, expected", [
    (datetime(2027, 1, 10, 8, 0, tzinfo=timezone.utc), "Sydney", datetime(2027, 1, 10, 8, 0, tzinfo=timezone.utc)),
    (datetime(2027, 1, 10, 7, 59, tzinfo=timezone.utc), "Sydney", datetime(2027, 1, 3, 8, 0, tzinfo=timezone.utc)),
    (datetime(2027, 1, 13, 0, 0, tzinfo=timezone.utc), "Perth", datetime(2027, 1, 10, 11, 0, tzinfo=timezone.utc)),
    (datetime(2027, 1, 13, 0, 0, tzinfo=timezone.utc), "Adelaide", datetime(2027, 1, 10, 8, 30, tzinfo=timezone.utc)),
    # Winter: Sydney is UTC+10, Brisbane never changes.
    (datetime(2027, 7, 1, 0, 0, tzinfo=timezone.utc), "Sydney", datetime(2027, 6, 27, 9, 0, tzinfo=timezone.utc)),
    (datetime(2027, 1, 13, 0, 0, tzinfo=timezone.utc), "Brisbane", datetime(2027, 1, 10, 9, 0, tzinfo=timezone.utc)),
])
def test_drops_happen_at_7pm_sunday_local_time(now, city, expected):
    settings = get_settings()
    assert schedule.latest_drop(city, now, settings) == expected
    assert schedule.next_drop(city, now, settings) == expected + timedelta(days=7) or city == "Sydney" and now.month == 7


# ---- drops ----

def test_new_profiles_get_their_first_introductions_straight_away(client):
    a, a_id, b, b_id = pair(client)
    assert active(client, a) == ["Ben"]


def test_freed_places_refill_at_the_next_drop_not_before(client):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    for i in range(5):
        person(client, f"man{i}", name=f"Man{i}", gender="man", likes=["woman"])
    first = client.get("/v1/matches", headers=a).json()
    assert first["active_match_count"] == 3
    assert first["next_drop_at"] is not None
    gone = first["matches"][0]["profile"]["id"]
    client.post(f"/v1/matches/{gone}/unmatch", headers=a, json={"confirm": True})
    assert len(active(client, a)) == 2
    report = run(services.tick, next_sydney_drop())
    assert report["drops"]["Sydney"] == 1
    after = active(client, a)
    assert len(after) == 3 and gone not in after


def test_each_drop_runs_once(client):
    drop = next_sydney_drop()
    assert "Sydney" in run(services.tick, drop)["drops"]
    assert run(services.tick, drop + timedelta(minutes=5))["drops"] == {}
    assert "Sydney" in run(services.tick, drop + timedelta(days=7))["drops"]


def test_a_drop_only_introduces_people_in_that_city(client):
    a, _ = person(client, "alex", name="Alex", gender="woman", likes=["man"])
    person(client, "max", name="Max", gender="man", likes=["woman"], city="Perth")
    assert active(client, a) == []


# ---- fading ----

def test_introductions_nobody_acts_on_fade_after_five_days(client):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)  # Only one yes.
    card = client.get("/v1/matches", headers=a).json()["matches"][0]
    assert card["expires_reason"] == "pending" and card["expires_at"]
    age_pairs(days=5, mutual_days=5)
    assert active(client, a) == [] and active(client, b) == []
    # Fading uses nobody's unmatch allowance, and the pair is never introduced again.
    assert client.get("/v1/matches", headers=a).json()["unmatch_policy"]["remaining"] == 2
    run(services.tick, SYDNEY_SUNDAY_7PM)
    assert active(client, a) == []


def test_mutual_matches_fade_if_nobody_says_hello(client):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    card = client.get("/v1/matches", headers=a).json()["matches"][0]
    assert card["expires_reason"] == "hello"
    age_pairs(days=10, mutual_days=3)
    assert active(client, a) == ["Ben"]  # Mutual three days ago: still within four days.
    age_pairs(days=10, mutual_days=4)
    assert active(client, a) == []


def test_matches_where_people_are_talking_never_fade(client):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    client.post(f"/v1/matches/{a_id}/meet", headers=b)
    chat = client.post("/v1/conversations", headers=a, json={"other_id": b_id}).json()
    client.post(f"/v1/conversations/{chat['id']}/messages", headers=a, json={"text": "Hello!"})
    card = client.get("/v1/matches", headers=a).json()["matches"][0]
    assert card["expires_at"] is None
    age_pairs(days=60, mutual_days=60)
    assert active(client, a) == ["Ben"]


def test_scheduled_job_fades_introductions_even_if_nobody_opens_the_app(client):
    pair(client)
    age_pairs(days=6)
    assert run(services.tick)["expired"] == 1


# ---- reminders ----

@pytest.fixture
def pushes(client, monkeypatch):
    from app import push
    monkeypatch.setenv("HL_PUSH_ENABLED", "true")
    get_settings.cache_clear()
    sent = []
    monkeypatch.setattr(push, "_run", lambda function, ids, title, body, url: sent.append((tuple(ids), title)))
    yield sent
    get_settings.cache_clear()


def test_one_reminder_a_day_before_fading_to_whoever_has_not_said_yes(client, pushes):
    a, a_id, b, b_id = pair(client)
    client.post(f"/v1/matches/{b_id}/meet", headers=a)
    pushes.clear()
    age_pairs(days=3)
    assert run(services.send_reminders) == 0  # Two days left: too early.
    age_pairs(days=4, mutual_days=4)
    assert run(services.send_reminders) == 1
    assert pushes == [((b_id,), "An introduction is waiting")]  # Alex already said yes.
    assert run(services.send_reminders) == 0  # Only once.
