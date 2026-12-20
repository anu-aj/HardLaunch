"""Private photo storage with short-lived signed links.

Photos are never public: each response carries a link that expires
(HL_PHOTO_URL_SECONDS), so a copied link stops working and deleted photos vanish.
"""

import hashlib
import hmac
import time
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote, urlencode

from app.config import get_settings


class LocalStorage:
    """Development and tests: files on disk, served by GET /v1/media/{key}."""

    def __init__(self, root, secret, seconds):
        self.root = Path(root).resolve()
        self.secret = secret.encode()
        self.seconds = seconds

    def _path(self, key):
        path = (self.root / key).resolve()
        if not path.is_relative_to(self.root):
            raise ValueError("Invalid key.")
        return path

    def put(self, key, data, content_type):
        path = self._path(key)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)

    def delete(self, key):
        self._path(key).unlink(missing_ok=True)

    def _signature(self, key, expires):
        return hmac.new(self.secret, f"{key}:{expires}".encode(), hashlib.sha256).hexdigest()

    def url(self, key):
        expires = int(time.time()) + self.seconds
        return f"/v1/media/{quote(key)}?" + urlencode({"expires": expires, "sig": self._signature(key, expires)})

    def read_signed(self, key, expires, signature):
        """The file's bytes if the link is genuine and unexpired, else None."""
        if expires < time.time() or not hmac.compare_digest(self._signature(key, expires), signature):
            return None
        try:
            path = self._path(key)
        except ValueError:
            return None
        return path.read_bytes() if path.is_file() else None


class S3Storage:
    """Supabase Storage (S3 protocol), Cloudflare R2 or AWS S3."""

    def __init__(self, settings):
        import boto3
        from botocore.config import Config

        self.bucket = settings.s3_bucket
        self.seconds = settings.photo_url_seconds
        self.client = boto3.client(
            "s3", endpoint_url=settings.s3_endpoint_url, region_name=settings.s3_region,
            aws_access_key_id=settings.s3_access_key_id, aws_secret_access_key=settings.s3_secret_access_key,
            config=Config(signature_version="s3v4", s3={"addressing_style": "path"}))

    def put(self, key, data, content_type):
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type,
                               CacheControl="private, max-age=3600")

    def delete(self, key):
        self.client.delete_object(Bucket=self.bucket, Key=key)

    def url(self, key):
        return self.client.generate_presigned_url("get_object", Params={"Bucket": self.bucket, "Key": key},
                                                  ExpiresIn=self.seconds)


@lru_cache
def get_storage():
    settings = get_settings()
    if settings.storage_backend == "s3":
        return S3Storage(settings)
    if settings.storage_backend == "local":
        if settings.environment == "production":
            raise RuntimeError("Use HL_STORAGE_BACKEND=s3 in production.")
        return LocalStorage(settings.local_storage_dir, settings.jwt_secret, settings.photo_url_seconds)
    raise RuntimeError(f"Unknown HL_STORAGE_BACKEND {settings.storage_backend!r}.")


def photo_url(key):
    return get_storage().url(key) if key else ""
