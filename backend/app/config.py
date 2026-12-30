"""Settings come from environment variables (or backend/.env), never from code."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="HL_", env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://hardlaunch:hardlaunch@localhost:5432/hardlaunch"
    # Tokens are HS256 JWTs. In production this is the Supabase project's JWT secret,
    # so tokens issued by Supabase Auth are accepted unchanged.
    # Supabase project URL, e.g. https://abcd.supabase.co. When set, tokens signed with the
    # project's asymmetric keys are verified against its published JWKS, and the issuer is checked.
    supabase_url: str | None = None
    # Only for account deletion through the Supabase Admin API. Server-side secret: never ship to apps.
    supabase_service_role_key: str | None = None
    # The public anon key, so moderators can sign in to /admin with an emailed code.
    supabase_anon_key: str | None = None
    # HS256 secret: the legacy Supabase JWT secret, or the dev-token signing key.
    jwt_secret: str = "change-me-in-development-only-32-bytes-minimum"
    jwt_audience: str = "authenticated"
    jwt_issuer: str | None = None
    # Issues test tokens at POST /v1/auth/dev-token. Must be false in production.
    dev_auth: bool = False
    cors_origins: list[str] = ["http://localhost:8081", "http://localhost:19006"]
    environment: str = "development"

    # Photo storage. "local" keeps files on disk (development); "s3" works with Supabase
    # Storage's S3 endpoint, Cloudflare R2 or AWS S3. The bucket must be private.
    storage_backend: str = "local"
    local_storage_dir: str = "media"
    s3_bucket: str = "profile-photos"
    s3_endpoint_url: str | None = None   # Supabase: https://<project>.supabase.co/storage/v1/s3
    s3_region: str = "ap-southeast-2"
    s3_access_key_id: str | None = None
    s3_secret_access_key: str | None = None
    photo_url_seconds: int = 3600        # How long a signed photo link works.

    # Weekly introduction drops: the day (Monday 0 ... Sunday 6) and local hour in each city.
    drop_weekday: int = 6
    drop_hour: int = 19
    # An introduction fades if it isn't mutual within pending_days, or if nobody says
    # hello within hello_days of it becoming mutual.
    pending_days: int = 5
    hello_days: int = 4
    # Run drops, expiry and reminders inside the API process every jobs_interval_seconds.
    # Alternatively run `python -m app.jobs` from an external scheduler.
    run_jobs: bool = False
    jobs_interval_seconds: int = 300

    # Auth subjects (comma-separated) allowed to use the moderation API and /admin.
    moderator_subjects: str = ""
    # Reports from this many different people suspend someone until a moderator looks.
    auto_suspend_reports: int = 3

    # Push notifications through Expo. Off by default so development never sends real pushes.
    push_enabled: bool = False
    # Optional: with "enhanced push security" on in the Expo project, pushes need this token.
    expo_access_token: str | None = None

    @property
    def moderators(self):
        return {s.strip() for s in self.moderator_subjects.split(",") if s.strip()}

    @property
    def hs256_enabled(self):
        """HS256 tokens are accepted only with a real secret, so the default can never sign in."""
        return len(self.jwt_secret) >= 32 and not self.jwt_secret.startswith("change-me")


@lru_cache
def get_settings():
    return Settings()
