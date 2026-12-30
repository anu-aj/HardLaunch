"""Tests run against PostgreSQL when HL_TEST_DATABASE_URL is set, otherwise SQLite."""

import os

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def client(tmp_path, monkeypatch):
    url = os.environ.get("HL_TEST_DATABASE_URL", f"sqlite:///{tmp_path / 'test.db'}")
    monkeypatch.setenv("HL_DATABASE_URL", url)
    monkeypatch.setenv("HL_DEV_AUTH", "true")
    monkeypatch.setenv("HL_MODERATOR_SUBJECTS", "mod")
    monkeypatch.setenv("HL_JWT_SECRET", "test-secret-that-is-at-least-32-bytes-long")
    monkeypatch.setenv("HL_STORAGE_BACKEND", "local")
    monkeypatch.setenv("HL_LOCAL_STORAGE_DIR", str(tmp_path / "media"))
    from app.config import get_settings
    from app.storage import get_storage
    get_storage.cache_clear()
    from app.db import Base, get_engine, reset_engine
    from app import tables  # noqa: F401
    get_settings.cache_clear()
    reset_engine()
    engine = get_engine()
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    from app.main import create_app
    with TestClient(create_app()) as test_client:
        yield test_client
    Base.metadata.drop_all(engine)
    reset_engine()
    get_settings.cache_clear()
    get_storage.cache_clear()
