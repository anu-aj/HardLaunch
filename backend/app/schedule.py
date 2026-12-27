"""When introductions arrive and when they fade.

Drops happen at the same local time in every city (Sunday 7pm by default), so
everyone in a city gets their week's introductions together. The cities are the
fixed list in hardlaunch/catalog.py.
"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from hardlaunch.catalog import CITIES

CITY_ZONES = {
    "Sydney": "Australia/Sydney", "Melbourne": "Australia/Melbourne", "Brisbane": "Australia/Brisbane",
    "Canberra": "Australia/Sydney", "Perth": "Australia/Perth", "Adelaide": "Australia/Adelaide",
    "Hobart": "Australia/Hobart", "Darwin": "Australia/Darwin",
}
assert set(CITY_ZONES) == set(CITIES), "Every city needs a time zone."
REMIND_BEFORE = timedelta(hours=24)


def utc(value):
    """Datetimes from SQLite come back without a zone; they are stored in UTC."""
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _local_drop(day, settings, zone):
    """The drop time on the week containing `day` (a local date)."""
    start = day - timedelta(days=(day.weekday() - settings.drop_weekday) % 7)
    return datetime(start.year, start.month, start.day, settings.drop_hour, tzinfo=zone)


def latest_drop(city, now, settings):
    """The most recent drop time at or before `now`, in UTC."""
    zone = ZoneInfo(CITY_ZONES[city])
    local = now.astimezone(zone)
    drop = _local_drop(local.date(), settings, zone)
    if drop > local:
        drop = _local_drop(local.date() - timedelta(days=7), settings, zone)
    return drop.astimezone(timezone.utc)


def next_drop(city, now, settings):
    zone = ZoneInfo(CITY_ZONES[city])
    previous = latest_drop(city, now, settings).astimezone(zone)
    nxt = _local_drop(previous.date() + timedelta(days=7), settings, zone)
    return nxt.astimezone(timezone.utc)


def expiry(timeline, settings):
    """(when it fades, why) for one active introduction, or (None, None) if it doesn't.

    'pending': not mutual yet. 'hello': mutual, but nobody has written. A match where
    people are talking never fades; either person can still unmatch.
    """
    if timeline["first_message_at"] is not None:
        return None, None
    if timeline["mutual_at"] is not None:
        return timeline["mutual_at"] + timedelta(days=settings.hello_days), "hello"
    return timeline["created_at"] + timedelta(days=settings.pending_days), "pending"
