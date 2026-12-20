"""Supabase-style tokens: asymmetric (JWKS) and legacy HS256."""

import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec

from app import auth

SUPABASE = "https://example-project.supabase.co"
ISSUER = SUPABASE + "/auth/v1"
SECRET = "test-secret-that-is-at-least-32-bytes-long"


@pytest.fixture
def supabase(client, monkeypatch):
    """Configure a Supabase project whose JWKS holds one EC key."""
    from app.config import get_settings
    monkeypatch.setenv("HL_SUPABASE_URL", SUPABASE)
    get_settings.cache_clear()
    private = ec.generate_private_key(ec.SECP256R1())

    class FakeJWKS:
        def get_signing_key_from_jwt(self, token):
            if jwt.get_unverified_header(token).get("kid") != "key-1":
                raise jwt.PyJWKClientError("Unknown kid")
            return jwt.PyJWK.from_dict({**jwt.algorithms.ECAlgorithm.to_jwk(private.public_key(), as_dict=True),
                                        "kid": "key-1", "alg": "ES256"})

    monkeypatch.setattr(auth, "jwks_client", lambda url: FakeJWKS())
    yield private
    get_settings.cache_clear()


def claims(**extra):
    now = int(time.time())
    return {"sub": "user-123", "aud": "authenticated", "iss": ISSUER, "iat": now, "exp": now + 600,
            "role": "authenticated", **extra}


def get_me(client, token):
    return client.get("/v1/me", headers={"Authorization": f"Bearer {token}"})


def test_accepts_a_supabase_es256_token(client, supabase):
    token = jwt.encode(claims(), supabase, algorithm="ES256", headers={"kid": "key-1"})
    assert get_me(client, token).status_code == 404  # Signed in; no profile yet.
    assert client.post("/v1/me", headers={"Authorization": f"Bearer {token}"}).status_code == 201


def test_accepts_a_legacy_hs256_supabase_token(client, supabase):
    assert get_me(client, jwt.encode(claims(), SECRET, algorithm="HS256")).status_code == 404


@pytest.mark.parametrize("change", [
    {"iss": "https://someone-else.supabase.co/auth/v1"},
    {"aud": "anon"},
    {"exp": int(time.time()) - 10},
])
def test_rejects_wrong_issuer_audience_or_expired(client, supabase, change):
    token = jwt.encode(claims(**change), supabase, algorithm="ES256", headers={"kid": "key-1"})
    assert get_me(client, token).status_code == 401


def test_rejects_a_key_not_in_the_jwks(client, supabase):
    other = ec.generate_private_key(ec.SECP256R1())
    assert get_me(client, jwt.encode(claims(), other, algorithm="ES256", headers={"kid": "key-1"})).status_code == 401
    assert get_me(client, jwt.encode(claims(), supabase, algorithm="ES256", headers={"kid": "nope"})).status_code == 401


def test_rejects_unsigned_tokens(client, supabase):
    assert get_me(client, jwt.encode(claims(), None, algorithm="none")).status_code == 401


def test_rejects_anonymous_supabase_users(client, supabase):
    token = jwt.encode(claims(is_anonymous=True), supabase, algorithm="ES256", headers={"kid": "key-1"})
    assert get_me(client, token).status_code == 403


def test_asymmetric_tokens_need_a_configured_project(client):
    key = ec.generate_private_key(ec.SECP256R1())
    payload = claims()
    del payload["iss"]
    token = jwt.encode(payload, key, algorithm="ES256", headers={"kid": "key-1"})
    assert get_me(client, token).status_code == 401


def test_deleting_a_profile_deletes_the_supabase_account(client, supabase, monkeypatch):
    from app.config import get_settings
    monkeypatch.setenv("HL_SUPABASE_SERVICE_ROLE_KEY", "service-role-test")
    get_settings.cache_clear()
    calls = []

    class Response:
        status_code = 200

    monkeypatch.setattr("app.supabase_admin.httpx.delete",
                        lambda url, headers, timeout: calls.append((url, headers)) or Response())
    headers = {"Authorization": "Bearer " + jwt.encode(claims(), supabase, algorithm="ES256", headers={"kid": "key-1"})}
    client.post("/v1/me", headers=headers)
    assert client.post("/v1/me/delete", headers=headers, json={"confirm": True}).status_code == 200
    assert calls == [(ISSUER + "/admin/users/user-123",
                      {"apikey": "service-role-test", "Authorization": "Bearer service-role-test"})]


def test_production_never_accepts_the_default_secret(client, supabase, monkeypatch):
    from app.config import get_settings
    monkeypatch.setenv("HL_ENVIRONMENT", "production")
    monkeypatch.setenv("HL_JWT_SECRET", "change-me-in-development-only-32-bytes-minimum")
    get_settings.cache_clear()
    forged = jwt.encode(claims(), "change-me-in-development-only-32-bytes-minimum", algorithm="HS256")
    assert get_me(client, forged).status_code == 401
    real = jwt.encode(claims(), supabase, algorithm="ES256", headers={"kid": "key-1"})
    assert get_me(client, real).status_code == 404


def test_production_settings_are_checked_at_startup(monkeypatch):
    from app.config import get_settings
    from app.main import create_app
    monkeypatch.setenv("HL_ENVIRONMENT", "production")
    monkeypatch.setenv("HL_SUPABASE_URL", SUPABASE)
    for name, value, ok in (("HL_STORAGE_BACKEND", "local", False), ("HL_STORAGE_BACKEND", "s3", True)):
        monkeypatch.setenv(name, value)
        get_settings.cache_clear()
        try:
            create_app()
            assert ok
        except RuntimeError:
            assert not ok
    get_settings.cache_clear()
