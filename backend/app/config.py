"""Settings come from environment variables (or backend/.env), never from code."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="HL_", env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://hardlaunch:hardlaunch@localhost:5432/hardlaunch"
    # Tokens are HS256 JWTs. In production this is the Supabase project's JWT secret,
    # so tokens issued by Supabase Auth are accepted unchanged.
    jwt_secret: str = "change-me-in-development-only-32-bytes-minimum"
    jwt_audience: str = "authenticated"
    jwt_issuer: str | None = None
    # Issues test tokens at POST /v1/auth/dev-token. Must be false in production.
    dev_auth: bool = False
    cors_origins: list[str] = ["http://localhost:8081", "http://localhost:19006"]
    environment: str = "development"


@lru_cache
def get_settings():
    return Settings()
