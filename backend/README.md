# HardLaunch API (FastAPI + PostgreSQL + Supabase)

Steps 1, 2, 4, 5 and 6 of the move to a commercial stack. The tested rules in `../hardlaunch/`
(scoring, matching, consent, limits, validation) are reused **unchanged**. This
backend replaces the prototype's local server, JSON files and "active profile"
switching with:

| Prototype | API |
|---|---|
| `http.server` on localhost | FastAPI + Uvicorn, OpenAPI docs at `/docs` |
| JSON files in `data/` | PostgreSQL via SQLAlchemy 2, schema managed by Alembic |
| In-process `RLock` | Postgres advisory lock per transaction (safe with many workers/servers) |
| Pick any profile, no login | Supabase Auth tokens (JWKS or legacy secret): one profile per account |
| Photos as data URLs inside the JSON | Uploaded, re-encoded without metadata (no GPS), private bucket, expiring links |
| Refresh to see new messages | Live updates over a WebSocket, fanned out through Postgres LISTEN/NOTIFY; push notifications through Expo |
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
| POST | `/me/delete` | `{confirm: true}`: delete profile, photo, matches, conversations and the Supabase account |
| PUT | `/me/photo` | Multipart `file`: JPEG, PNG or WebP up to 10 MB. Returns your profile with a signed `photo` link |
| DELETE | `/me/photo` | Remove your photo (the avatar shows instead) |
| POST | `/me/push-tokens` | Register this device: `{token, platform}` (an Expo push token) |
| POST | `/me/push-tokens/remove` | Stop notifications on this device: `{token}` |
| WS | `/ws` | Live updates (see below) |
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
| `HL_SUPABASE_URL` | `https://<project>.supabase.co`. Enables JWKS verification and the issuer check |
| `HL_SUPABASE_SERVICE_ROLE_KEY` | Lets account deletion remove the Supabase sign-in too. Server only |
| `HL_JWT_SECRET` | HS256 secret: the legacy Supabase JWT secret (if your project still uses it), or the dev-token key |
| `HL_JWT_ISSUER` | Overrides the expected `iss` (defaults to `HL_SUPABASE_URL/auth/v1`) |
| `HL_STORAGE_BACKEND` | `local` (development) or `s3` (required in production) |
| `HL_S3_ENDPOINT_URL`, `HL_S3_REGION`, `HL_S3_BUCKET` | Supabase: `https://<project>.supabase.co/storage/v1/s3`, your project region, `profile-photos` |
| `HL_S3_ACCESS_KEY_ID`, `HL_S3_SECRET_ACCESS_KEY` | Storage S3 access keys (Supabase: Storage settings) |
| `HL_PHOTO_URL_SECONDS` | How long a photo link works (default 3600) |
| `HL_PUSH_ENABLED` | `true` sends push notifications through Expo. Off by default, so development never sends real pushes |
| `HL_EXPO_ACCESS_TOKEN` | Needed only if "enhanced push security" is on in the Expo project. Server only |
| `HL_DEV_AUTH` | `true` enables dev tokens. Never in production |
| `HL_ENVIRONMENT` | `production` hides `/docs`, blocks dev tokens and seeding, and refuses a weak secret |
| `HL_CORS_ORIGINS` | JSON list of allowed app origins |

## Connecting Supabase (step 2)

The apps sign people in with Supabase (phone or email one-time codes, Apple and
Google), then send the Supabase access token to this API. The API never sees passwords.

1. **Create a project** at supabase.com in the **Sydney (ap-southeast-2)** region,
   so Australian users' data stays onshore.
2. **Auth → Providers:** turn on Phone (needs an SMS provider such as Twilio) and/or
   Email OTP. Add Apple and Google later for the app stores. Leave **anonymous
   sign-ins off**: the API refuses anonymous users anyway.
3. **Database:** copy the **direct or session-mode** connection string (Settings →
   Database, port 5432) into `HL_DATABASE_URL`, changing `postgresql://` to
   `postgresql+psycopg://`. Don't use the transaction-mode pooler (port 6543): live
   updates need `LISTEN`, which it doesn't support. Then run `alembic upgrade head`.
4. **Storage:** create a **private** bucket named `profile-photos`. Under Storage →
   Settings, enable the S3 protocol and create an access key. Set `HL_STORAGE_BACKEND=s3`
   and the `HL_S3_*` variables.
5. **API keys:** set `HL_SUPABASE_URL`. If the project uses the legacy JWT secret
   (Settings → API → JWT), also set `HL_JWT_SECRET` to it. Set
   `HL_SUPABASE_SERVICE_ROLE_KEY` on the server only, never in an app.
6. Set `HL_ENVIRONMENT=production` and `HL_DEV_AUTH=false` for the live deployment.

The API's tables live in the project's `public` schema. Supabase exposes `public`
through its auto-generated REST API, so either turn on Row Level Security for each
table with no policies (the API connects as the database owner and is unaffected),
or remove `public` from Settings → API → Exposed schemas. Otherwise anyone with the
project's public anon key could read the tables directly.

## Live updates and notifications (step 4)

**WebSocket `/v1/ws`.** The app connects, then sends `{"type": "auth", "token": "..."}`
as its first message (tokens never go in URLs, which end up in logs). The server answers
`{"type": "ready"}`, then sends:

| Event | When | Who gets it |
|---|---|---|
| `{"type": "message", "conversation_id", "message"}` | A message is sent | Both people (the sender's other devices stay in step) |
| `{"type": "matches"}` | An introduction is made or ends, or a match becomes mutual | Everyone whose matches changed |
| `{"type": "matches"}` | You say "I'd like to meet" | Only you, so one person's yes stays private |
| `{"type": "ping"}` | Every 25 seconds | Keeps proxies from closing the connection |

Events say what changed and the app refetches the rest. After any reconnection the app
refetches everything, so events missed while offline don't matter. Sockets close with
code 4401 when the token expires (the app reconnects with a fresh one), and with 4429
beyond five connections per person.

**Across servers.** Events are published with Postgres `NOTIFY` inside the request's
transaction, so they go out only if the change commits, and every API process (each runs
one `LISTEN` connection) forwards them to its own sockets. Any number of workers and
servers work without Redis or sticky sessions. Behind a load balancer, allow WebSocket
upgrades and set the idle timeout above 25 seconds. When using Supabase, point
`HL_DATABASE_URL` at the **direct or session-mode** connection (port 5432): transaction-mode
pooling (port 6543) does not support `LISTEN`.

**Push notifications** go through Expo's push service, which relays to Apple and Google.
They are sent after the transaction commits, on a background thread. A lock screen is
visible to anyone nearby, so notifications never include message text and never name a
new introduction:

| Notification | Text |
|---|---|
| New message | "Zara sent you a message." Opens the chat |
| Mutual yes | "You and Zara both want to meet. Say hello." Opens the introduction |
| New introduction | "Someone new is on your wavelength. Take a look." |

Tokens of uninstalled apps (Expo's `DeviceNotRegistered`) are deleted automatically.
A device signed in to a new account moves to that account, and signing out removes it.

## Weekly introductions and fading matches (step 5)

New introductions arrive together once a week instead of whenever a place frees up:
Sunday 7pm local time in each city by default (`HL_DROP_WEEKDAY`, `HL_DROP_HOUR`; the
time zones are in `app/schedule.py`). It gives people something to look forward to and
stops the app feeling like a slot machine. A new profile gets its first introductions
straight away, so nobody waits a week after signing up; so does someone who starts again
with a new relationship type. Unmatching or blocking frees a place that refills at the
next drop. `GET /v1/matches` returns `next_drop_at`.

Introductions fade, without using anyone's unmatch allowance, and are never made again:

| Introduction | Fades after | Reminder |
|---|---|---|
| Not mutual yet | `HL_PENDING_DAYS` (5) days | A day before, to whoever hasn't said yes |
| Mutual, but nobody has written | `HL_HELLO_DAYS` (4) days after it became mutual | A day before, to both |
| People are talking | Never (either person can still unmatch) | |

Each match in `GET /v1/matches` carries `expires_at` and `expires_reason`
(`pending` or `hello`). Overdue matches also fade whenever anyone loads their matches,
so the rules hold even if the job is late.

**Running the job.** Drops, fading and reminders run in one idempotent job. Either run
it every 5 minutes from any scheduler (Render or Railway cron, GitHub Actions, a
Kubernetes CronJob):

```bash
python -m app.jobs
```

or set `HL_RUN_JOBS=true` to run it inside the API process every
`HL_JOBS_INTERVAL_SECONDS` (300). Running it from several places at once is safe: it
takes the matching lock, and each city's drop is recorded in `drop_runs` so it happens
once. If the job was down at drop time, the next run catches up.

## Safety, verification and analytics (step 6)

**Moderators** are the accounts listed in `HL_MODERATOR_SUBJECTS` (comma-separated
auth subjects; in Supabase, the user's UUID). They use the moderation page at
**`/admin`** on the API, signing in with an emailed code (set `HL_SUPABASE_ANON_KEY`;
the page never creates accounts). Everyone else gets 404 from `/v1/admin/*`. Responses
are never cached, and the page can't be framed.

**Reports.** Reporting always blocks too. The reporter picks a reason (fake, harassment,
sexual, scam, underage, offline, other) and can add details; they are told their chat
with that person is shared with moderators. The queue puts "may be under 18" and
"something happened when we met" first. A moderator can dismiss, warn (the person sees
a notice), suspend for 7 or 30 days or until reviewed, or ban; a ban closes every open
report about the person. Suspended and banned people leave matching at once, their
chats close, and the API answers them with 403 and the reason, while still letting them
see their profile, sign out and delete their account. Two automatic pauses until a
moderator looks: one "may be under 18" report, or reports from
`HL_AUTO_SUSPEND_REPORTS` (3) different people. Every decision is in
`moderation_actions` with who made it and why.

**Photo verification.** The person takes a live selfie copying a random pose; a moderator
compares it with their profile photo. Approved profiles show a badge (`verified` on
cards and on `/v1/me`). The selfie is deleted as soon as it is reviewed. Changing or
removing the profile photo removes the badge, so a verified photo can't be swapped.

**Analytics** are first-party, in `analytics_events`: event names, profile ids and a few
small facts (intention, city, report reason), never message text or answers. Moderators
see a funnel at `/v1/admin/metrics` and on the Metrics tab: sign-ups, completed profiles,
introductions, mutual matches, first messages, fades and reports, with rates. When an
account is deleted its events lose the profile id, so counts stay but the person doesn't.

| Method | Path | |
|---|---|---|
| POST | `/me/verification` | Start: returns a pose |
| PUT | `/me/verification/{id}` | Upload the selfie |
| GET | `/admin/reports?status=open` | The queue |
| GET | `/admin/reports/{id}` | A report, with the shared chat and history |
| POST | `/admin/reports/{id}/resolve` | `{action, note, notice, days}` |
| POST | `/admin/profiles/{id}/action` | E.g. restore someone after an automatic pause |
| GET, POST | `/admin/verifications`, `/admin/verifications/{id}` | Review selfies |
| GET | `/admin/metrics?days=28` | The funnel |

## Known limits, for later steps

- **Scale:** each matching request loads all completed profiles and the connection
  state, which mirrors the prototype's whole-pool `reconcile()`. That is fine for a
  city beta (thousands of users). Before going wider, move matching to a scheduled
  job per city and intention (which also enables weekly introduction drops) and
  query only the affected people.
- **One photo per profile.** Several photos, and checking photos for nudity or
  impersonation, come with verification (step 6).
- **Account deletion** removes the Supabase sign-in in a background task. A failure is
  logged, not retried: add a retry job before launch.
- **Push delivery** is best effort: a failed request to Expo is logged, not retried, and
  Expo's delivery receipts are not checked yet. A small outbox table and a retry job would
  fix both. Quiet hours and per-type notification settings are not built yet.
- **Ban evasion:** someone banned can make a new account with another email or phone.
  Before a wide launch, add phone-number uniqueness and a device check.
- **Verification is manual.** It suits a beta; at scale, use a face-match and liveness
  vendor and keep moderators for the cases it flags.
- **No automatic message screening yet** (e.g. for scam phrases or explicit photos).
- **Reports and moderation records are kept after an account is deleted**, as a safety
  record. Say so in the privacy policy, with a retention period.
- **Drops are global per city.** Everyone in a city gets introductions at once; at large
  scale the drop should be batched so it doesn't hold the matching lock for long. Matching
  is still one pool, fine for thousands of profiles, not millions.
- **Unread counts** live in the app only. They reset if the app restarts; storing
  "last read" per conversation on the server would make them durable and sync across devices.
- **Chat** is request/response. Realtime and push notifications come in step 4.
- The old web interface (`../web`) still talks to the prototype server, not this API.
