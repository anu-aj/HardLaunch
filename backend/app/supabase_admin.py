"""Server-side calls to the Supabase Admin API (needs the service-role key)."""

import logging

import httpx

log = logging.getLogger("hardlaunch.supabase")


def delete_auth_user(settings, subject):
    """Remove the sign-in account after its profile is deleted. Returns True on success.

    Without a configured service-role key this does nothing (development).
    A failure is logged for follow-up: the profile and its data are already gone.
    """
    if not (settings.supabase_url and settings.supabase_service_role_key):
        return False
    key = settings.supabase_service_role_key
    try:
        response = httpx.delete(f"{settings.supabase_url.rstrip('/')}/auth/v1/admin/users/{subject}",
                                headers={"apikey": key, "Authorization": f"Bearer {key}"}, timeout=10)
    except httpx.HTTPError as error:
        log.error("Supabase account deletion failed for a deleted profile: %s", type(error).__name__)
        return False
    if response.status_code not in (200, 204, 404):
        log.error("Supabase account deletion returned %s for a deleted profile", response.status_code)
        return False
    return True
