"""Add the ten fictional demo profiles to a development database.

    python -m app.seed

Each gets the auth subject "demo-<name>", so a dev token for that subject signs in as them.
Refuses to run when HL_ENVIRONMENT=production.
"""

from app import repository as repo, services
from app.config import get_settings
from app.db import get_db
from app.tables import Profile
from hardlaunch.demo_profiles import build_demo_profiles


def main():
    if get_settings().environment == "production":
        raise SystemExit("Refusing to add fictional profiles to production.")
    db = get_db()
    session = next(db)
    added = 0
    for user in build_demo_profiles():
        subject = f"demo-{user.name.lower()}"
        if repo.profile_for_subject(session, subject) is None:
            row = Profile(id=user.id, auth_subject=subject)
            session.add(row)
            repo.write_user(session, row, user)
            added += 1
    # Introductions come in weekly drops, so give the demo people theirs now.
    services.reconciled_state(session, repo.matching_pool(session), fill_ids=None)
    next(db, None)  # Commits.
    print(f"Added {added} demo profiles, with introductions. Sign in with a dev token for e.g. 'demo-zara'.")


if __name__ == "__main__":
    main()
