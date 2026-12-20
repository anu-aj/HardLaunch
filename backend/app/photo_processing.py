"""Make an uploaded photo safe to store and show.

Every upload is decoded and re-encoded as JPEG. This:
  * proves it is a real image (not just a file with the right name or signature),
  * strips all metadata, including GPS location, camera serial and timestamps,
  * applies the phone's rotation, then limits size, so photos load fast.
"""

import io

from PIL import Image, ImageOps, UnidentifiedImageError

from hardlaunch.photos import MAX_PHOTO_BYTES

MAX_UPLOAD_BYTES = 10 * 1024 * 1024    # Phone photos are large before resizing.
MAX_SOURCE_PIXELS = 40_000_000          # Refuse decompression bombs early.
MAX_SIDE = 1600
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP", "MPO"}  # MPO: some phones' JPEGs.


class PhotoError(ValueError):
    pass


def process_photo(raw: bytes) -> bytes:
    if not raw:
        raise PhotoError("Choose a photo to upload.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise PhotoError("Choose a photo no larger than 10 MB.")
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            if probe.format not in ALLOWED_FORMATS:
                raise PhotoError("Choose a JPEG, PNG or WebP photo.")
            if probe.width * probe.height > MAX_SOURCE_PIXELS:
                raise PhotoError("That photo is too large. Choose a smaller one.")
            probe.verify()
        with Image.open(io.BytesIO(raw)) as image:
            image.seek(0)  # First frame only: no animations.
            image = ImageOps.exif_transpose(image)
            if image.mode in ("RGBA", "LA", "P"):
                image = image.convert("RGBA")
                background = Image.new("RGB", image.size, (255, 255, 255))
                background.paste(image, mask=image.getchannel("A"))
                image = background
            else:
                image = image.convert("RGB")
            image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            output = io.BytesIO()
            # No exif= / icc_profile= arguments: nothing from the original is carried over.
            image.save(output, "JPEG", quality=85, optimize=True, progressive=True)
    except PhotoError:
        raise
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise PhotoError("That photo could not be read. Please choose another.") from None
    result = output.getvalue()
    if len(result) > MAX_PHOTO_BYTES:
        raise PhotoError("That photo could not be made small enough. Please choose another.")
    return result
