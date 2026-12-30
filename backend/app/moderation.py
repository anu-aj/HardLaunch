"""Safety and trust: reports, moderation decisions, photo verification and analytics."""

import random
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, func, select, update

from app import push, repository as repo
from app.config import get_settings
from app.schedule import utc
from app.tables import AnalyticsEvent, ModerationAction, Profile, Report, Verification

REPORT_REASONS = {
    "fake": "Fake profile or catfishing",
    "harassment": "Harassment or hate",
    "sexual": "Unwanted sexual content",
    "scam": "Scam, spam or selling",
    "underage": "May be under 18",
    "offline": "Something happened when we met",
    "other": "Something else",
}
URGENT_REASONS = {"underage", "offline"}  # Reviewed first; underage suspends at once.
ACTIONS = {"dismiss", "warn", "suspend", "ban", "restore"}
POSES = [
    "Hold up two fingers next to your face", "Touch your nose with one finger", "Give a thumbs up",
    "Cover one eye with your hand", "Hold your palm open beside your face", "Point at your ear",
]
MATCHABLE = ("active", "warned")


def now_utc():
    return datetime.now(timezone.utc)


# ---- analytics ---------------------------------------------------------------

FUNNEL = ["signed_up", "profile_completed", "introduced", "said_yes", "mutual", "first_message"]


def track(session, name, profile_id=None, **props):
    """Record a product event. Only names, ids and small facts, never content."""
    session.add(AnalyticsEvent(name=name, profile_id=profile_id, props=props))


def metrics(session, days=28):
    since = now_utc() - timedelta(days=days)
    counts = dict(session.execute(select(AnalyticsEvent.name, func.count()).where(AnalyticsEvent.at >= since)
                                  .group_by(AnalyticsEvent.name)).all())
    people = dict(session.execute(select(AnalyticsEvent.name, func.count(func.distinct(AnalyticsEvent.profile_id)))
                                  .where(AnalyticsEvent.at >= since).group_by(AnalyticsEvent.name)).all())

    def rate(top, bottom):
        return round(counts.get(top, 0) / counts[bottom], 3) if counts.get(bottom) else None

    return {
        "days": days,
        "events": counts,
        "people": people,
        "rates": {
            # Introductions are counted once per person, so mutual (counted per person too) divides cleanly.
            "completion": round(people.get("profile_completed", 0) / people["signed_up"], 3) if people.get("signed_up") else None,
            "mutual_per_introduction": rate("mutual", "introduced"),
            "hello_per_mutual": round(counts.get("first_message", 0) * 2 / counts["mutual"], 3) if counts.get("mutual") else None,
            "faded_per_introduction": rate("faded", "introduced"),
            "reports_per_introduction": rate("reported", "introduced"),
        },
        "profiles": dict(session.execute(select(Profile.standing, func.count()).where(Profile.status == "complete")
                                         .group_by(Profile.standing)).all()),
        "verified": session.scalar(select(func.count()).where(Profile.verified_at.is_not(None))),
        "open_reports": session.scalar(select(func.count()).where(Report.status == "open")),
        "pending_verifications": session.scalar(select(func.count()).where(Verification.status == "pending")),
    }


# ---- standing ------------------------------------------------------------------

def matchable_clause(now=None):
    """SQL condition for people who may be introduced and may chat."""
    now = now or now_utc()
    return Profile.standing.in_(MATCHABLE) | (
        (Profile.standing == "suspended") & Profile.suspended_until.is_not(None) & (Profile.suspended_until <= now))


def restriction(row, now=None):
    """Why this person can't use matching or chat right now, or None."""
    if row.standing == "banned":
        return "This account has been banned for breaking HardLaunch's community guidelines."
    if row.standing == "suspended":
        until = utc(row.suspended_until)
        if until is None:
            return "This account is paused while our team looks into a report. We'll be in touch soon."
        if until > (now or now_utc()):
            return f"This account is suspended until {until.strftime('%d %B %Y')}."
    return None


def standing_view(row):
    return {"standing": row.standing, "notice": row.notice, "restricted": restriction(row),
            "verified": row.verified_at is not None, "verification": verification_status(row)}


def _log(session, profile_id, action, moderator, note="", report_id=None):
    session.add(ModerationAction(profile_id=profile_id, action=action, moderator=moderator, note=note, report_id=report_id))


def _drop_from_matching(session):
    # Pairs with anyone outside the pool are dropped by reconcile, which also closes their chats.
    from app import services
    services.lock_matching(session)
    services.reconciled_state(session, repo.matching_pool(session))


def apply(session, profile_id, action, moderator, note="", days=None, notice="", report_id=None):
    """A moderation decision about one person."""
    row = session.get(Profile, profile_id)
    if row is None:
        raise LookupError("That profile no longer exists.")
    if action == "warn":
        row.standing = "warned" if row.standing == "active" else row.standing
        row.notice = notice or "A report about you was upheld. Please read our community guidelines: repeat reports lead to a ban."
        push.notify(session, [row.id], "A note from HardLaunch", "Please open the app to read it.", "/you")
    elif action == "suspend":
        row.standing = "suspended"
        row.suspended_until = now_utc() + timedelta(days=days) if days else None
        row.notice = notice
    elif action == "ban":
        row.standing, row.suspended_until, row.notice = "banned", None, notice
    elif action == "restore":
        row.standing, row.suspended_until, row.notice = "active", None, ""
    session.flush()
    _log(session, profile_id, action, moderator, note, report_id)
    if action in ("suspend", "ban"):
        _drop_from_matching(session)
    track(session, f"moderation_{action}", profile_id)
    return row


# ---- reports -------------------------------------------------------------------

def file_report(session, reporter_id, reported_id, reason, details=""):
    session.add(Report(reporter_id=reporter_id, reported_id=reported_id, reason=reason, details=details.strip()))
    session.flush()
    track(session, "reported", reporter_id, reason=reason)
    reported = session.get(Profile, reported_id)
    if reported is None or reported.standing in ("suspended", "banned"):
        return
    reporters = session.scalar(select(func.count(func.distinct(Report.reporter_id)))
                               .where(Report.reported_id == reported_id, Report.status == "open"))
    if reason == "underage" or reporters >= get_settings().auto_suspend_reports:
        why = "possible under-18 report" if reason == "underage" else f"reports from {reporters} people"
        apply(session, reported_id, "suspend", "system", note=f"Paused automatically: {why}.")


def report_queue(session, status="open"):
    reports = list(session.scalars(select(Report).where(Report.status == status).order_by(Report.created_at)))
    # Urgent reasons first, then the oldest.
    reports.sort(key=lambda r: (r.reason not in URGENT_REASONS, r.created_at))
    ids = {r.reported_id for r in reports} | {r.reporter_id for r in reports}
    rows = {p.id: p for p in session.scalars(select(Profile).where(Profile.id.in_(ids)))} if ids else {}
    totals = dict(session.execute(select(Report.reported_id, func.count()).where(Report.reported_id.in_(ids))
                                  .group_by(Report.reported_id)).all()) if ids else {}
    return [_report_view(session, r, rows, totals) for r in reports]


def _person(row):
    if row is None:
        return {"id": None, "name": "Deleted account"}
    return {"id": row.id, "name": row.name, "age": row.age, "city": row.city, "standing": row.standing,
            "verified": row.verified_at is not None, "photo": repo.photo_url(row.photo_key),
            "joined": row.created_at.isoformat() if row.created_at else None}


def _report_view(session, report, rows, totals):
    return {"id": report.id, "reason": report.reason, "reason_label": REPORT_REASONS.get(report.reason, report.reason),
            "urgent": report.reason in URGENT_REASONS, "details": report.details, "status": report.status,
            "created_at": utc(report.created_at).isoformat(),
            "reported": {**_person(rows.get(report.reported_id)), "reports_total": totals.get(report.reported_id, 0)},
            "reporter": _person(rows.get(report.reporter_id))}


def report_detail(session, report_id):
    report = session.get(Report, report_id)
    if report is None:
        return None
    rows = {p.id: p for p in session.scalars(select(Profile).where(Profile.id.in_([report.reported_id, report.reporter_id])))}
    view = _report_view(session, report, rows, {report.reported_id: session.scalar(
        select(func.count()).where(Report.reported_id == report.reported_id))})
    # The reporter agreed to share their conversation with the person they reported.
    view["messages"] = repo.messages_between(session, report.reporter_id, report.reported_id)
    view["history"] = [{"action": a.action, "moderator": a.moderator, "note": a.note, "at": utc(a.created_at).isoformat()}
                       for a in session.scalars(select(ModerationAction).where(
                           ModerationAction.profile_id == report.reported_id).order_by(ModerationAction.created_at))]
    reported = rows.get(report.reported_id)
    if reported is not None:
        view["profile"] = {k: getattr(reported, k) for k in ("building_toward", "role", "company", "interests", "intention")}
    return view


def resolve_report(session, report_id, action, moderator, note="", days=None, notice=""):
    report = session.get(Report, report_id)
    if report is None:
        raise LookupError("Report not found.")
    if action != "dismiss":
        apply(session, report.reported_id, action, moderator, note, days, notice, report_id=report.id)
    else:
        _log(session, report.reported_id, "dismiss", moderator, note, report.id)
    report.status = "dismissed" if action in ("dismiss", "restore") else "actioned"
    report.resolved_at = now_utc()
    if action in ("ban",):
        # One decision closes every open report about the same person.
        session.execute(update(Report).where(Report.reported_id == report.reported_id, Report.status == "open")
                        .values(status="actioned", resolved_at=now_utc()))
    session.flush()


# ---- verification ----------------------------------------------------------------

def latest_verification(session, profile_id):
    return session.scalar(select(Verification).where(Verification.profile_id == profile_id)
                          .order_by(Verification.id.desc()).limit(1))


def verification_status(row):
    """Filled in by session_view, which has a session; the plain row knows only if it is verified."""
    return {"status": "approved"} if row.verified_at else None


def start_verification(session, row):
    if not row.photo_key:
        raise ValueError("Add a photo of yourself first, so we can compare it with your selfie.")
    if row.verified_at:
        raise ValueError("You're already verified.")
    pending = latest_verification(session, row.id)
    if pending and pending.status == "pending":
        raise ValueError("Your selfie is already with our team. It usually takes less than a day.")
    item = Verification(profile_id=row.id, pose=random.choice(POSES))
    session.add(item)
    session.flush()
    return {"id": item.id, "pose": item.pose}


def submit_selfie(session, row, verification_id, selfie_key):
    item = session.get(Verification, verification_id)
    if item is None or item.profile_id != row.id or item.status != "started":
        raise ValueError("Start verification again.")
    item.selfie_key, item.status = selfie_key, "pending"
    session.flush()
    track(session, "verification_submitted", row.id)
    return item


def verification_queue(session):
    items = list(session.scalars(select(Verification).where(Verification.status == "pending").order_by(Verification.id)))
    rows = {p.id: p for p in session.scalars(select(Profile).where(Profile.id.in_({i.profile_id for i in items})))} if items else {}
    return [{"id": i.id, "pose": i.pose, "submitted_at": utc(i.created_at).isoformat(),
             "selfie": repo.photo_url(i.selfie_key), "person": _person(rows.get(i.profile_id))} for i in items]


def review_verification(session, verification_id, approve, moderator, reason=""):
    """Approve or reject, then delete the selfie: it is never kept after review."""
    item = session.get(Verification, verification_id)
    if item is None or item.status != "pending":
        raise LookupError("That verification isn't waiting for review.")
    row = session.get(Profile, item.profile_id)
    item.status, item.reason, item.reviewed_at = ("approved" if approve else "rejected"), reason, now_utc()
    old_key, item.selfie_key = item.selfie_key, ""
    if row is not None:
        if approve:
            row.verified_at = now_utc()
            push.notify(session, [row.id], "You're verified", "Your profile now shows a verified badge.", "/you")
        else:
            push.notify(session, [row.id], "Verification needs another try", "Open the app to see why.", "/you")
    _log(session, item.profile_id, "verify" if approve else "reject_verification", moderator, reason)
    track(session, "verified" if approve else "verification_rejected", item.profile_id)
    session.flush()
    return old_key


def forget_profile(session, profile_id):
    """On account deletion: keep anonymous counts and the safety record, drop the rest.
    Returns stored selfie keys to delete."""
    keys = [k for k in session.scalars(select(Verification.selfie_key).where(
        Verification.profile_id == profile_id, Verification.selfie_key != ""))]
    session.execute(delete(Verification).where(Verification.profile_id == profile_id))
    session.execute(update(AnalyticsEvent).where(AnalyticsEvent.profile_id == profile_id).values(profile_id=None))
    return keys
