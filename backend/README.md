# HardLaunch API (FastAPI + PostgreSQL)

Step 1 of the move to a commercial stack. The tested rules in `../hardlaunch/`
(scoring, matching, consent, limits, validation) are reused **unchanged**. This
backend replaces the prototype's local server, JSON files and "active profile"
switching with:

| Prototype | API |
|---|---|
| `http.server` on localhost | FastAPI + Uvicorn, OpenAPI docs at `/docs` |
| JSON files in `data/` | PostgreSQL via SQLAlchemy 2, schema managed by Alembic |
| In-process `RLock` | Postgres advisory lock per transaction (safe with many workers/servers) |
| Pick any profile, no login | Bearer JWT: one profile per account (`sub` claim). Supabase-compatible |
| `profile_id` sent by the browser | The signed-in account decides who you are |
| Fictional sample previews mixed into matches | Removed. Demo profiles only via `python -m app.seed` in dev |

## Run locally

With Docker:

```bash
docker compose up --build
```

Without Docker (needs Python 3.10+ and a Postgres database):

```bash
pip install -r requirements-dev.txt
```

```bash
cp .env.example .env
```

```bash
alembic upgrade head && python -m app.seed
```

```bash
uvicorn app.main:app --reload --port 8080
```

Open http://localhost:8080/docs. To try it as demo Zara, get a token with
`POST /v1/auth/dev-token {"subject": "demo-zara"}`, then **Authorize** with it.

## Tests

```bash
python -B -m pytest -q
```

That uses SQLite. To run against Postgres too, including the concurrency test:

```bash
HL_TEST_DATABASE_URL=postgresql+psycopg://hardlaunch:hardlaunch@localhost:5432/hardlaunch_test python -B -m pytest -q
```

CI (`.github/workflows/tests.yml`) runs the prototype tests, these tests on
Postgres, and checks that migrations match the models.

## Endpoints (all under `/v1`, all need `Authorization: Bearer <token>` except config)

| Method | Path | Behaviour |
|---|---|---|
| GET | `/config` | Choices and quiz questions |
| POST | `/auth/dev-token` | Development only (`HL_DEV_AUTH=true`): token for `{subject}` |
| POST | `/me` | Create your draft profile (one per account) |
| GET | `/me` | Your profile and saved step |
| PUT | `/me/draft` | Save progress `{profile, step, question_index, confirm_type_change}` |
| POST | `/me/complete` | Validate and submit `{profile, confirm_type_change}` |
| POST | `/me/delete` | `{confirm: true}`: delete profile, matches and conversations |
| GET | `/matches` | Up to three matches and the unmatch allowance |
| POST | `/matches/{id}/meet` | "I'd like to meet" |
| POST | `/matches/{id}/unmatch` | `{confirm: true}`: two per rolling seven hours (429 after) |
| POST | `/matches/{id}/block` | `{confirm: true, report}`: always free |
| GET/POST | `/conversations` | List, or start with a mutual match `{other_id}` |
| GET | `/conversations/{id}` | One conversation (404 if it isn't yours) |
| POST | `/conversations/{id}/messages` | `{text}`: the sender is always you |
| GET | `/health` | Checks the database connection |

Errors use FastAPI's shape: `{"detail": "...", "fields": {...}}`. Statuses match
the prototype: 422 invalid, 409 conflict, 429 no unmatches left.

## Configuration (environment variables)

| Variable | Purpose |
|---|---|
| `HL_DATABASE_URL` | SQLAlchemy URL, e.g. Supabase's Postgres connection string with `postgresql+psycopg://` |
| `HL_JWT_SECRET` | HS256 secret. In step 2, set to the Supabase project's JWT secret |
| `HL_JWT_ISSUER` | Optional `iss` check (Supabase: `https://<project>.supabase.co/auth/v1`) |
| `HL_DEV_AUTH` | `true` enables dev tokens. Never in production |
| `HL_ENVIRONMENT` | `production` hides `/docs`, blocks dev tokens and seeding, and refuses a weak secret |
| `HL_CORS_ORIGINS` | JSON list of allowed app origins |

## Known limits, for later steps

- **Scale:** each matching request loads all completed profiles and the connection
  state, which mirrors the prototype's whole-pool `reconcile()`. That is fine for a
  city beta (thousands of users). Before going wider, move matching to a scheduled
  job per city and intention (which also enables weekly introduction drops) and
  query only the affected people.
- **Photos** are still data URLs in the `profiles` table. Step 2 moves them to storage.
- **Auth:** step 2 connects Supabase Auth. Newer Supabase projects can sign with
  asymmetric keys (JWKS): if so, switch `app/auth.py` to verify against the JWKS URL.
- **Chat** is request/response. Realtime and push notifications come in step 4.
- The old web interface (`../web`) still talks to the prototype server, not this API.
