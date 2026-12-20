"""Photo uploads: re-encoded, metadata removed, private, signed links."""

import io
from pathlib import Path
from urllib.parse import urlsplit

from PIL import Image

from tests.test_api import pair, sign_in


def jpeg_with_gps(size=(2400, 1200)):
    image = Image.new("RGB", size, (200, 80, 120))
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"                    # Camera make
    exif[0x0112] = 6                               # Orientation: rotate 90°
    exif.get_ifd(0x8825)[2] = (33.0, 52.0, 0.0)    # GPS latitude
    output = io.BytesIO()
    image.save(output, "JPEG", exif=exif)
    return output.getvalue()


def upload(client, headers, data, name="me.jpg", kind="image/jpeg"):
    return client.put("/v1/me/photo", headers=headers, files={"file": (name, data, kind)})


def fetch(client, url):
    return client.get(url)


def test_upload_strips_metadata_rotates_and_resizes(client):
    a, *_ = pair(client)
    response = upload(client, a, jpeg_with_gps())
    assert response.status_code == 200
    url = response.json()["profile"]["photo"]
    stored = fetch(client, url)
    assert stored.status_code == 200 and stored.headers["content-type"] == "image/jpeg"
    with Image.open(io.BytesIO(stored.content)) as image:
        assert image.format == "JPEG"
        assert not image.getexif()            # No camera, no GPS, nothing.
        assert image.size == (800, 1600)      # Rotated upright, longest side 1600.


def test_links_expire_and_cannot_be_forged(client):
    a, *_ = pair(client)
    url = upload(client, a, jpeg_with_gps()).json()["profile"]["photo"]
    path = urlsplit(url).path
    assert fetch(client, url.replace("sig=", "sig=0")).status_code == 404
    assert fetch(client, f"{path}?expires=1&sig=abc").status_code == 404
    assert fetch(client, "/v1/media/../../etc/passwd?expires=9999999999&sig=x").status_code == 404


def test_rejects_files_that_are_not_photos(client):
    a, *_ = pair(client)
    assert upload(client, a, b"\xff\xd8\xff not really a jpeg").status_code == 422
    assert upload(client, a, b"GIF89a" + b"\x00" * 100, "a.gif", "image/gif").status_code == 422
    assert upload(client, a, b"").status_code == 422


def test_matches_see_the_photo_and_profile_bodies_cannot_set_one(client):
    a, a_id, b, b_id = pair(client)
    upload(client, a, jpeg_with_gps())
    seen = client.get("/v1/matches", headers=b).json()["matches"][0]["profile"]["photo"]
    assert seen.startswith("/v1/media/profiles/") and fetch(client, seen).status_code == 200
    # Old clients sending a data URL in the profile cannot bypass processing.
    me = client.get("/v1/me", headers=b).json()["profile"]
    me["photo"] = "data:image/png;base64,iVBORw0KGgo="
    saved = client.post("/v1/me/complete", headers=b, json={"profile": me}).json()
    assert saved["profile"]["photo"] == ""


def test_replacing_and_deleting_photos_removes_the_old_files(client, tmp_path):
    a, *_ = pair(client)
    media = Path(tmp_path / "media")
    upload(client, a, jpeg_with_gps())
    upload(client, a, jpeg_with_gps((300, 300)))
    assert len(list(media.rglob("*.jpg"))) == 1
    assert client.delete("/v1/me/photo", headers=a).json()["profile"]["photo"] == ""
    assert list(media.rglob("*.jpg")) == []
    upload(client, a, jpeg_with_gps())
    client.post("/v1/me/delete", headers=a, json={"confirm": True})
    assert list(media.rglob("*.jpg")) == []


def test_s3_storage_uses_a_private_bucket_and_presigned_links(monkeypatch):
    import boto3
    from moto import mock_aws

    from app.config import Settings
    from app.storage import S3Storage
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "test")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "test")
    with mock_aws():
        boto3.client("s3", region_name="ap-southeast-2").create_bucket(
            Bucket="profile-photos", CreateBucketConfiguration={"LocationConstraint": "ap-southeast-2"})
        storage = S3Storage(Settings(storage_backend="s3", photo_url_seconds=60))
        storage.put("profiles/p1/a.jpg", b"jpeg-bytes", "image/jpeg")
        url = storage.url("profiles/p1/a.jpg")
        assert "X-Amz-Signature=" in url and "X-Amz-Expires=60" in url
        assert storage.client.get_object(Bucket="profile-photos", Key="profiles/p1/a.jpg")["Body"].read() == b"jpeg-bytes"
        storage.delete("profiles/p1/a.jpg")
        assert storage.client.list_objects_v2(Bucket="profile-photos").get("KeyCount") == 0


def test_signed_in_without_profile_cannot_upload(client):
    headers = sign_in(client, "nobody")
    assert upload(client, headers, jpeg_with_gps()).status_code == 404
