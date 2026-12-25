"""Bearer-token authentication, compatible with Supabase Auth.

Supabase issues a JWT per signed-in user; its `sub` claim is the account ID. Two
ways of checking the signature are supported, chosen per token by its header:

* Asymmetric keys (ES256/RS256), the default for current Supabase projects:
  verified against the project's public JWKS, at HL_SUPABASE_URL/auth/v1/.well-known/jwks.json.
* HS256 with HL_JWT_SECRET: the legacy Supabase JWT secret, and the dev tokens.

The algorithm lists are fixed per path, so a token cannot pick a weaker check.
"""

from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings, get_settings

bearer = HTTPBearer(auto_error=False)
ASYMMETRIC = ["ES256", "RS256"]
_jwks_clients = {}


def jwks_client(supabase_url):
    """One cached client per project: keys are fetched once and refreshed when a new `kid` appears."""
    url = supabase_url.rstrip("/") + "/auth/v1/.well-known/jwks.json"
    if url not in _jwks_clients:
        _jwks_clients[url] = jwt.PyJWKClient(url, cache_keys=True, lifespan=600)
    return _jwks_clients[url]


def expected_issuer(settings):
    if settings.jwt_issuer:
        return settings.jwt_issuer
    if settings.supabase_url:
        return settings.supabase_url.rstrip("/") + "/auth/v1"
    return None


def issue_token(subject, settings: Settings, hours=12):
    now = datetime.now(timezone.utc)
    claims = {"sub": subject, "aud": settings.jwt_audience, "iat": now, "exp": now + timedelta(hours=hours)}
    issuer = expected_issuer(settings)
    if issuer:
        claims["iss"] = issuer
    return jwt.encode(claims, settings.jwt_secret, algorithm="HS256")


def verify(token, settings):
    """Return the token's claims, or raise jwt.PyJWTError."""
    algorithm = jwt.get_unverified_header(token).get("alg")
    options = {"require": ["sub", "exp"]}
    common = {"audience": settings.jwt_audience, "issuer": expected_issuer(settings), "options": options}
    if algorithm in ASYMMETRIC:
        if not settings.supabase_url:
            raise jwt.InvalidTokenError("Asymmetric tokens need HL_SUPABASE_URL.")
        key = jwks_client(settings.supabase_url).get_signing_key_from_jwt(token)
        return jwt.decode(token, key.key, algorithms=ASYMMETRIC, **common)
    if algorithm == "HS256" and (settings.hs256_enabled or settings.environment != "production"):
        return jwt.decode(token, settings.jwt_secret, algorithms=["HS256"], **common)
    raise jwt.InvalidAlgorithmError(f"Unsupported algorithm {algorithm!r}.")


class AuthError(Exception):
    def __init__(self, status_code, message):
        super().__init__(message)
        self.status_code = status_code


def account_claims(token, settings):
    """Verified claims of a token that may use HardLaunch, or AuthError."""
    try:
        claims = verify(token, settings)
    except (jwt.PyJWTError, ValueError):
        raise AuthError(401, "Sign in to continue.")
    subject = claims["sub"]
    if not isinstance(subject, str) or not subject or len(subject) > 128:
        raise AuthError(401, "Sign in to continue.")
    # Supabase "anonymous sign-ins" are not accountable people: they cannot use a dating service.
    if claims.get("is_anonymous") is True:
        raise AuthError(403, "Sign in with your phone or email to continue.")
    return claims


def current_subject(credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
                    settings: Settings = Depends(get_settings)) -> str:
    if credentials is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})
    try:
        return account_claims(credentials.credentials, settings)["sub"]
    except AuthError as error:
        headers = {"WWW-Authenticate": "Bearer"} if error.status_code == 401 else None
        raise HTTPException(error.status_code, str(error), headers=headers)
