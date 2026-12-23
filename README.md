# Gizmo

A web AI companion: real-time voice (Gemini Live), a reactive Three.js orb, on-device
face filters and hand gestures, and tools for search, pages, weather, currency,
dates, timers, reminders, tasks and notes.

**Status:** it type-checks, lints, builds and passes its unit tests. It has **not**
yet been run in a browser or against any live external service. Work through the
[manual test plan](#manual-test-plan) before relying on it.

## Creator

**Ayush Srivastava** is the creator and developer of Gizmo, a voice, camera and gesture AI companion.

[Website](https://ayushsrivastava-kappa.vercel.app/)

## Install and run

Needs Node 20.9 or newer.

```bash
npm install
cp -n .env.example .env.local   # -n: never overwrites an existing file
npm run dev                     # http://localhost:3000
```

`dev` and `build` first run `setup:assets`, which copies the MediaPipe WASM files and
downloads the face and hand models into `public/`. If the download fails, the browser
loads the models from Google's servers instead.

Camera and microphone only work on `localhost` or HTTPS.

## Configuration

| Variable | Needed for | Notes |
|---|---|---|
| `GEMINI_API_KEY` | Voice, text chat, and search without Tavily | From [AI Studio](https://aistudio.google.com/apikey). Stays on the server; the browser gets a single-use token. |
| `GEMINI_LIVE_MODEL` | Optional | Default `gemini-4-live`. |
| `GEMINI_TEXT_MODEL` | Optional | Default `gemini-3.8-flash`, used for Google Search grounding. |
| `WEB_SEARCH_API_KEY` | Optional | [Tavily](https://tavily.com). Without it, search uses Google Search grounding. |
| `PICOVOICE_ACCESS_KEY` | Optional wake word | See below. |
| `GIZMO_ACCESS_CODE` | **Set this on any public deployment** | Without it, anyone with the URL can spend your quota. Enter it in Settings → Privacy. |

Weather ([Open-Meteo](https://open-meteo.com), free for non-commercial use) and currency
([Frankfurter](https://frankfurter.dev), daily reference rates) need no key. There is
therefore no `WEATHER_API_KEY`.

Without `GEMINI_API_KEY` the app says so on screen. Camera, filters, gestures, tasks
and notes do not need it.

## "Hey Gizmo" wake word

Off by default. Turn it on in Settings → Voice.

### Porcupine (on-device)

Picovoice disabled free AccessKeys on 30 June 2026
([statement](https://github.com/Picovoice/porcupine/issues/1574)), so this needs a paid key.
"Hey Gizmo" is a custom phrase and is not built in:

1. In [Picovoice Console](https://console.picovoice.ai/), train the keyword "Hey Gizmo" for **Web (WASM)**.
2. Save the file as `public/models/porcupine/hey_gizmo_wasm.ppn`.
3. Set `PICOVOICE_ACCESS_KEY`.

`porcupine_params.pv` (English, v4.0) is included. The `.ppn` is git-ignored; if you deploy
from git, remove that line from `.gitignore` or add the file in your build.

Porcupine runs in the browser, so the AccessKey is sent to anyone who can use your
deployment. The server only returns it to same-origin requests that pass the access code.

### Browser speech (no Picovoice key)

A second engine uses the browser's speech recognition. It is opt-in and **not private**:
audio goes to the browser vendor's service while it listens. Firefox does not support it.

The microphone button always works without either engine.

## Gestures

Turn on the camera, then Settings → Gestures. Defaults:

| Gesture | Action |
|---|---|
| Open palm (held) | Start listening |
| Peace sign (held) | Pause or resume |
| Thumbs up / down | Confirm / cancel |
| Pinch | Select the highlighted suggestion |
| Swipe left / right | Previous / next filter (camera expanded) or suggestion |
| Closed fist | Stop speech |

Each can be remapped. Deleting and opening links always require a click or tap.

## Privacy and security

- Camera frames are processed in the browser. They are never uploaded, recorded or sent to Gemini.
- Microphone audio and typed text go to Google while a conversation is active.
- Settings, history and tasks are in `localStorage`; notes are in IndexedDB.
- Page reading accepts public `http(s)` addresses on ports 80/443, checks the resolved IP at
  connect time and on every redirect, caps size and time, and obeys `robots.txt`.
- Rate limits are per server instance, so they are soft on serverless hosts.

## Deploy to Vercel

1. Push this folder to a Git repository and import it in Vercel (framework: Next.js).
2. Add the environment variables above, including `GIZMO_ACCESS_CODE`.
3. Deploy. `npm run build` fetches the models during the build.
4. Run the manual test plan on the deployed HTTPS URL.

## Checks

```bash
npm run check   # typecheck, lint, unit tests, production build
```

Unit tests cover gesture classification and timing (synthetic hand landmarks), orb state
precedence, date maths, camera cropping, URL and SSRF blocking, `robots.txt`, article
extraction, rate limiting, API route guards, missing-key errors, and tool confirmation rules.

**Not tested:** anything needing a browser, camera, microphone or real service. That includes
the orb's appearance, layout, audio capture and playback, the Gemini Live connection, face and
hand detection, filters, the wake word, search, weather, live currency rates and deployment.

## Manual test plan

Use desktop Chrome first, with the developer console open.

1. **Interface:** orb renders and breathes; no console errors; check a 375 px wide window.
2. **Text:** send "Hello". Orb: thinking → speaking → idle; you hear the reply and see it.
3. **Voice:** press the mic, ask a question, then a follow-up. Talk over a reply; it should stop.
4. **Camera:** turn on; face appears in the orb. Click the orb to expand and again to shrink. Turn off; the camera light goes out.
5. **Filters:** try all seven while moving your head; outlines should stay on your face.
6. **Gestures:** hold each pose; check the on-screen label and action. Wave normally; nothing should fire.
7. **Tools:** "What's the weather in Pune?", "Convert 100 dollars to rupees", "Search for today's science news", "Summarise <a URL>", "Open example.com", "Set a one minute timer", "Save a note", then "Delete that note" and decline.
8. **Persistence:** reload; tasks, notes and settings remain.
9. **Failures:** block the mic or camera; go offline mid-conversation; use a wrong API key.
10. **Wake word:** say "Hey Gizmo", wait for the orb to show listening, then speak.
11. Repeat 1–5 in Edge, Firefox and Safari.

## Limitations

- Wake word, timers and reminders work only while the tab is open and not suspended.
- After the wake word there is a short connection delay; words spoken during it are lost.
- The camera and filters need WebGL.
- Headphones give the most reliable interruption; if Gizmo hears itself, turn off "Interrupt by speaking".
- Some sites block automated reading or need JavaScript; Gizmo reports this and does not work around it.

## Layout

```
src/app/            page, layout, API routes (session, search, scrape, weather, currency, status, wakeword)
src/components/     orb, interface, chat, settings
src/lib/            gemini, voice, audio, wakeword, camera, computer-vision, gestures, tools, security, storage
src/stores/         zustand stores (assistant, settings, chat, tasks, notes)
public/worklets/    16 kHz microphone capture
tests/              unit tests
```
