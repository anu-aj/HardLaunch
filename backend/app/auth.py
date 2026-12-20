"""Bearer-token authentication.

Tokens are HS256 JWTs whose `sub` claim identifies the account. This matches what
Supabase Auth issues, so step 2 only needs HL_JWT_SECRET set to the project's secret.
For local development and tests, HL_DEV_AUTH=true enables POST /v1/auth/dev-token.
"""

from datetime import datetime, timedelta, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import Settings, get_settings

bearer = HTTPBearer(auto_error=False)


def issue_token(subject, settings: Settings, hours=12):
    now = datetime.now(timezone.utc)
    claims = {"sub": subject, "aud": settings.jwt_audience, "iat": now, "exp": now + timedelta(hours=hours)}
    if settings.jwt_issuer:
        claims["iss"] = settings.jwt_issuer
    return jwt.encode(claims, settings.jwt_secret, algorithm="HS256")


def current_subject(credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
                    settings: Settings = Depends(get_settings)) -> str:
    unauthorised = HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in to continue.",
                                 headers={"WWW-Authenticate": "Bearer"})
    if credentials is None:
        raise unauthorised
    try:
        claims = jwt.decode(credentials.credentials, settings.jwt_secret, algorithms=["HS256"],
                            audience=settings.jwt_audience, issuer=settings.jwt_issuer,
                            options={"require": ["sub", "exp"]})
    except jwt.PyJWTError:
        raise unauthorised
    subject = claims["sub"]
    if not isinstance(subject, str) or not subject or len(subject) > 128:
        raise unauthorised
    return subject
