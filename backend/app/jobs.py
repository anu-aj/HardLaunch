"""Scheduled work: introduction drops, expiry and reminders.

Run it every few minutes from any scheduler (Render or Railway cron, GitHub Actions,
Kubernetes CronJob, plain cron):

    python -m app.jobs

or set HL_RUN_JOBS=true to run it inside the API process. Running it more often, or
from several places at once, is safe: it takes the matching lock, and each drop is
recorded so it happens once.
"""

import asyncio
import json
import logging

from starlette.concurrency import run_in_threadpool

from app import services
from app.config import get_settings
from app.db import get_db

log = logging.getLogger("hardlaunch.jobs")


def run_once(now=None):
    db = get_db()
    session = next(db)
    try:
        report = services.tick(session, now)
    except Exception as error:
        db.throw(error)  # Rolls back and re-raises.
    next(db, None)  # Commits, then runs after-commit events and pushes.
    return report


async def loop():
    """The in-process scheduler (HL_RUN_JOBS=true)."""
    interval = get_settings().jobs_interval_seconds
    while True:
        try:
            report = await run_in_threadpool(run_once)
            if report["expired"] or report["reminded"] or report["drops"]:
                log.info("Scheduled job: %s", report)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Scheduled job failed")
        await asyncio.sleep(interval)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    print(json.dumps(run_once()))
