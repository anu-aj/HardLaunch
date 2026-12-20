# HardLaunch mobile app (Expo)

Step 3 of the commercial stack: one TypeScript codebase for **iOS, Android and the
web**, built with Expo and Expo Router, talking to the API in [`../backend`](../backend/README.md).
It carries over the prototype's brand (Bricolage Grotesque and Instrument Sans, the
logo's indigo and pink, and the six avatars) and its flow.

| Screen | What it does |
|---|---|
| Sign in | Email or phone one-time code through Supabase. Without Supabase settings: the API's development sign-in |
| Onboarding | About you, who you'd like to meet, interests, avatar and prompt, the 15-question quiz for long-term seekers, then a card preview. Each step saves a draft, so people can leave and resume |
| Introductions | Up to three matches, each with its label, reasons and an icebreaker, plus the unmatch allowance. Pull to refresh |
| Introduction detail | Full card, score, why you were introduced, "I'd like to meet", then Message. Unmatch, Block, and Block and report |
| Chats / Chat | Conversations with mutual matches. New messages are fetched every 4 seconds while a chat is open (realtime in step 4) |
| You | Profile card, add or change a photo (metadata stripped by the API), your wavelength, edit profile, sign out, delete profile |

Editing a finished profile reuses onboarding but saves only when submitted, so the
profile never drops out of matching half-way through an edit. Changing relationship
type asks for confirmation, as the API requires.

## Run it

You need Node 20+ and the API running (see `../backend`).

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npx expo start
```

Then press `w` for the web, or scan the QR code with a development build on a phone.
On a phone, `EXPO_PUBLIC_API_URL` must be your computer's network address (for
example `http://192.168.1.20:8080`), not `localhost`. Add that origin to the API's
`HL_CORS_ORIGINS` only for the web; phones don't need CORS.

**Expo Go is not enough.** The app uses native modules (image picker, splash screen),
so build a development client once with EAS:

```bash
npx eas-cli@latest build --profile development --platform ios
```

## Configuration (`.env`)

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_API_URL` | The API, e.g. `https://api.hardlaunch.app` |
| `EXPO_PUBLIC_SUPABASE_URL` | `https://<project>.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | The project's public anon key. Never the service-role key |

`EXPO_PUBLIC_` values are compiled into the app and readable by anyone, so only
public values belong here.

## Checks

```bash
npm run lint && npm run typecheck
```

End-to-end test of the web build in a real browser (Playwright), covering sign-in, a
new long-term profile with the quiz, both people saying yes, a two-way chat, a photo
upload and deleting a profile. With the API running on port 8090 (`HL_DEV_AUTH=true`,
demo profiles seeded with `python -m app.seed`) and a fresh database:

```bash
EXPO_PUBLIC_API_URL=http://localhost:8090 npx expo export --platform web
```

Serve `dist/` on port 8081 with a single-page fallback (for example `npx serve -s dist -l 8081`), then:

```bash
node e2e/web-flow.cjs e2e-output
```

Screenshots go to `e2e-output/shots/`. One 404 in the console log is expected: it is
the API answering "no profile yet" for the new account.

## Known limits, for later steps

- **Store release:** EAS project setup (`eas init`), signing, store listings, privacy
  labels and the Terms and Privacy Policy pages the sign-in screen mentions.
- **Sign in with Apple and Google** are not added yet. Apple requires Sign in with
  Apple once another social login is offered.
- **Sessions** are stored with AsyncStorage. Moving them to the device keychain
  (expo-secure-store with encryption for the larger Supabase session) is a hardening step.
- **Realtime chat and push notifications** are step 4. Weekly introduction drops and
  match expiry are step 5.
- Lint flagged no issues, but there are no unit tests for the app yet. The browser
  test above covers the main flow.
