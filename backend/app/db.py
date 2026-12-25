"""Database engine and a session per request.

Every write that touches matching runs inside one transaction holding a Postgres
advisory lock: the database replaces the prototype's in-process RLock, so the
rules stay correct with several API workers or servers.
"""

import logging

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import get_settings

MATCHING_LOCK_KEY = 7_401_001  # Any fixed number shared by every API process.


class Base(DeclarativeBase):
    pass


_engine = None
_SessionLocal = None


def get_engine():
    global _engine, _SessionLocal
    if _engine is None:
        _engine = create_engine(get_settings().database_url, pool_pre_ping=True)
        _SessionLocal = sessionmaker(bind=_engine, expire_on_commit=False)
    return _engine


def reset_engine():
    """Used by tests after changing settings."""
    global _engine, _SessionLocal
    if _engine is not None:
        _engine.dispose()
    _engine = _SessionLocal = None


def get_db():
    get_engine()
    session = _SessionLocal()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()


def lock_matching(session):
    """Serialise matching, quota checks and their writes until the transaction ends."""
    if session.bind.dialect.name == "postgresql":
        session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": MATCHING_LOCK_KEY})


# ---- work that must wait until the transaction has committed ---------------
# Realtime events (on SQLite) and push notifications must never announce a change
# that was rolled back, so they are queued on the session and run after commit.

_log = logging.getLogger("hardlaunch.db")


def on_commit(session, callback):
    session.info.setdefault("after_commit", []).append(callback)


@event.listens_for(Session, "after_commit")
def _run_after_commit(session):
    for callback in session.info.pop("after_commit", []):
        try:
            callback()
        except Exception:  # A failed notification must never fail the request.
            _log.exception("After-commit task failed")


@event.listens_for(Session, "after_rollback")
def _drop_after_commit(session):
    session.info.pop("after_commit", None)
