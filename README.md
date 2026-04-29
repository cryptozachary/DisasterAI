# DisasterAI

AI-powered rescue call service. Get a believable phone call (or texts) to bail yourself out of a bad date, pressured meeting, or unsafe situation. A "panic" tier texts your trusted contacts with your location and places a guided call.

**DisasterAI is not a substitute for 911.** In a real emergency, call emergency services first.

## Stack

- Node.js / Express / EJS
- MongoDB (Mongoose)
- Telephony: Twilio **or** Telnyx (Voice + SMS + Verify) — selectable per-install
- OpenAI (gpt-4o-mini) for conversational turns and transcript summarization
- Optional ElevenLabs for runtime TTS / voice cloning
- node-cron for scheduled calls, check-ins, and safety timers

## Features

- **Rescue call** — instant AI-voiced call with a scenario you pick (nosy aunt, urgent boss, etc.)
- **SMS rescue** — multi-message AI thread, continues if you reply
- **Scheduled calls** — fire-and-forget at a future time; pick `voice`, `sms`, or `checkin` channel
- **Silent check-in SMS** — scheduler sends a quiz SMS; reply `SAFE` or the timer escalates (rescue → panic)
- **Scenario wizard** — guided form composes `systemPrompt` + opening lines from structured answers
- **Conversational memory** — each scenario remembers the last call per user, referenced naturally next time
- **Trusted circle** — opted-in contacts can text `STATUS` for an update
- **Panic mode** — texts contacts a Google Maps link and places a guided call
- **Data rights** — `/me/export` returns full user data; `/me/delete` wipes everything including memory

## Setup

1. Copy `.env.example` to `.env` and fill in:
   - `MONGO_URI` — a running MongoDB (local: `mongodb://127.0.0.1:27017/disasterai`)
   - `OPENAI_API_KEY`
   - `SESSION_SECRET` — long random string
   - `PUBLIC_URL` — for local webhooks, run `ngrok http 3000` and set this to the ngrok https URL
   - `TELEPHONY_PROVIDER` — `twilio` or `telnyx`
   - **Twilio path:** `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_VERIFY_SID`
   - **Telnyx path:** `TELNYX_API_KEY`, `TELNYX_PHONE_NUMBER`, `TELNYX_CONNECTION_ID`, `TELNYX_MESSAGING_PROFILE_ID`, `TELNYX_VERIFY_PROFILE_ID`
   - Optional: `ELEVENLABS_*`, `CHECKIN_RESCUE_MIN`, `CHECKIN_PANIC_MIN`

2. Install and seed:
   ```
   npm install
   npm run seed
   ```

3. Run:
   ```
   npm run dev
   ```

4. Open http://localhost:3000.

5. Tests:
   ```
   npm test
   ```

## Telephony webhook URLs

Point your provider's messaging webhook at `${PUBLIC_URL}/sms/inbound`. Voice webhooks are set per-call via the provider REST API, so there's no console config needed for voice. The `/voice/status` callback URL is also set per-call.

## Flow summary

- **Sign up** → verify phone via provider (SMS code).
- **Dashboard → Call me now** → API places a call; provider hits `/voice/incoming`, which streams an opening line and gathers speech. Each turn goes to `/voice/turn`, which sends transcript + scenario prompt + any remembered summary to OpenAI and speaks the reply.
- **Schedule** → row in `ScheduledCall`; cron checks every minute and fires due rows. `checkin` channel spawns a `SafetyTimer` that escalates if the user doesn't reply `SAFE` in time.
- **SMS rescue** → OpenAI generates a thread, continues turn-by-turn on user replies.
- **Panic** → texts trusted contacts with a Google Maps link, then places a guided rescue call.

## Safety rails

- System prompts forbid violence, self-harm, graphic medical content.
- Rate limits: 10 rescues/hour, 5 panics/10 minutes.
- Panic message explicitly says "not a substitute for 911."
- Scenario memory is scoped per-user-per-scenario; never leaks across accounts. Clear via the per-scenario `POST /scenarios/:id/memory/clear` endpoint, or wipe all user data via `POST /me/delete`.

## License

[MIT](LICENSE) © 2026 Zach Lipscomb
