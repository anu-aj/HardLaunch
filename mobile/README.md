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
| Introductions (step 5) | New introductions arrive each week; the screen shows when, and each introduction shows when it fades |
| Report (step 6) | Pick what happened and add details; reporting blocks too, and shows support numbers for safety reports |
| You (step 6) | Photo verification with a selfie copying a random pose; notices from the HardLaunch team |
| Chats / Chat | Conversations with mutual matches. Messages arrive live, with an unread badge on the Chats tab |
| You | Profile card, add or change a photo (metadata stripped by the API), your wavelength, edit profile, sign out, delete profile |

**Live updates (step 4).** The app keeps one WebSocket open to the API while it is in the
foreground (`src/lib/realtime.tsx`). Messages, new introductions, mutual matches and
ended chats appear on screen without refreshing. It reconnects with backoff, and refetches
everything after each reconnection.

**Push notifications (step 4).** iOS and Android only (`src/lib/notifications.ts`). The
app asks for permission from a card on the Introductions screen ("Know when it's mutual"),
not on first launch. Tapping a notification opens the chat or introduction it is about.
While a chat is open, its notifications are not shown as banners.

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

## Setting up push notifications

1. Create the Expo project once: `npx eas-cli@latest init`. This adds the EAS project ID
   to `app.json`, which the app needs to get a push token.
2. **iOS:** `npx eas-cli@latest credentials` creates the Apple push key (needs an Apple
   Developer account). **Android:** create a Firebase project, add the Android app
   (`app.hardlaunch.mobile`), download `google-services.json`, set
   `"googleServicesFile": "./google-services.json"` under `android` in `app.json`, and
   upload the FCM V1 service-account key to EAS.
3. On the API, set `HL_PUSH_ENABLED=true`.
4. Build a development client and try it on a real phone. Simulators and the web build
   cannot receive pushes.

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

Screenshots go to `e2e-output/shots/`. A second test signs two people in at once and
checks that a mutual yes, messages, the unread badge and a block all appear on the other
screen within 3 seconds, with nothing polling:

```bash
node e2e/realtime-flow.cjs e2e-output
```

Run it against a fresh database too. A third test covers reporting, a moderator suspending
someone on `/admin`, and photo verification (start the API with
`HL_MODERATOR_SUBJECTS=moderator`):

```bash
node e2e/safety-flow.cjs e2e-output
``` One 404 in the console log is expected: it is
the API answering "no profile yet" for the new account.

## Known limits, for later steps

- **Store release:** EAS project setup (`eas init`), signing, store listings, privacy
  labels and the Terms and Privacy Policy pages the sign-in screen mentions.
- **Sign in with Apple and Google** are not added yet. Apple requires Sign in with
  Apple once another social login is offered.
- **Sessions** are stored with AsyncStorage. Moving them to the device keychain
  (expo-secure-store with encryption for the larger Supabase session) is a hardening step.
- Push notifications have not been tried on a real phone yet: that needs the EAS project
  and Apple and Google credentials above.
- Lint flagged no issues, but there are no unit tests for the app yet. The browser
  test above covers the main flow.
