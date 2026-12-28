# VoiceDeck

VoiceDeck is a lightweight, interruptible AI presentation companion. The six-slide deck explains **How Generative AI Works**. A user can ask a spoken or typed question; the backend selects the relevant slide, returns a concise explanation, and the browser reads it aloud.

The project is intentionally small: React + TypeScript + Vite in the browser, FastAPI + Pydantic on the server, `MediaRecorder` for microphone capture, OpenAI transcription on the server, and browser speech synthesis for spoken answers.

## Quick start

Requirements: **Node.js 22.22 or newer** (Node 24.15+ also works), Python 3.11+, and a browser with `MediaRecorder`/microphone support.

> Node 20 and older Node 22 releases do not work: Vite 8, Vitest 5 and jsdom 30 need a newer Node, and `npm run dev`, `npm run build` or `npm test` stop with errors such as `does not provide an export named 'styleText'`. Check with `node --version`; the repository's `.nvmrc` pins Node 22 for `nvm use` / `fnm use`. Install dependencies with `npm ci` so you get the exact tested versions from `package-lock.json`.

```powershell
# From the repository root
node --version   # must be v22.22+ (or v24.15+)
npm ci
python -m venv .venv
.\.venv\Scripts\python -m pip install -r backend\requirements.txt
Copy-Item .env.example .env
```

Start the API in one terminal:

```powershell
cd backend
..\.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

Start the UI in another terminal:

```powershell
npm run dev
```

Open `http://localhost:5173`. Typed questions work immediately in deterministic demo mode. Voice questions use server-side transcription when `OPENAI_API_KEY` is configured and automatically fall back to an in-browser Whisper model when it is not. The first local transcription downloads and caches the model, so it takes longer than later turns.

macOS/Linux equivalents use `source .venv/bin/activate` and `.venv/bin/python`.

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `OPENAI_API_KEY` | No | Enables server-side speech transcription and LLM routing. Without it, voice transcription falls back to local Whisper and question routing remains deterministic. |
| `OPENAI_MODEL` | No | Structured-output capable model; defaults to `gpt-4o-mini`. |
| `OPENAI_TRANSCRIPTION_MODEL` | No | Speech-to-text model; defaults to `gpt-4o-mini-transcribe`. |
| `ALLOWED_ORIGINS` | No | Comma-separated frontend origins; defaults to the two local Vite URLs. |

No key is sent to or stored by the frontend.

## Architecture

```text
Browser
├── React presentation and conversation state
├── getUserMedia + MediaRecorder (microphone → WebM/MP4)
├── POST /api/transcribe + AbortController (audio → transcript)
├── fetch + AbortController (question → API)
└── SpeechSynthesis (answer → speech)
          │
          ▼
FastAPI /api/question
├── Pydantic request validation
├── slide metadata + recent conversation context
├── OpenAI JSON-schema response (when configured)
├── Pydantic response validation
└── deterministic fallback on missing key or provider failure
```

The frontend sends the current slide and the last eight conversation turns with each question. The LLM explicitly returns `target_slide`, `should_navigate`, `response`, and `reason`. Pydantic restricts the slide to 1–6 and bounds all strings. The prompt tells the model not to force navigation for follow-ups, ambiguous questions, summaries, or off-topic requests.

Demo mode is deliberately less capable than the LLM path. It uses scored presentation concepts plus explicit follow-up, summary, ambiguity, and off-topic handling. It lets anyone explore the complete interaction without credentials while keeping the LLM integration available as the primary intelligence layer.

## Voice and interruption

1. `getUserMedia` requests microphone permission and `MediaRecorder` captures a bounded WebM, MP4, or Ogg recording.
2. FastAPI validates the multipart upload and sends it to `gpt-4o-mini-transcribe`; the API key never reaches the browser. When available, Chrome or Edge speech recognition provides a fast transcript while the recording remains the fallback. If neither browser recognition nor server transcription is available, the browser decodes the recording locally with `whisper-small.en`. Silence, very short recordings, and non-speech captions are rejected before question processing.
3. The returned transcript enters the same question path as typed input.
4. FastAPI returns a validated navigation decision and answer.
5. React changes slides only when `should_navigate` is true, then `SpeechSynthesisUtterance` speaks the visible answer.

Interruption is functional, not cosmetic. The interrupt action:

- immediately calls `speechSynthesis.cancel()`;
- aborts the active HTTP request with `AbortController`;
- increments a request sequence so a late response cannot change the slide or conversation;
- marks the current answer as interrupted;
- starts a fresh recognition session;
- leaves the typed input available as a fallback.

This is push-to-interrupt, not continuous full-duplex voice activity detection. Browser recognition support varies; Chrome and Edge provide the strongest demo experience.

## Project map

```text
src/
  App.tsx              orchestration, request cancellation, state machine
  useVoice.ts          recognition, synthesis, and real audio cancellation
  SlideCanvas.tsx      presentation layout
  SlideVisual.tsx      local diagrams for six slide concepts
  slides.ts            typed deck content
  styles.css           design tokens, responsive layout, motion/accessibility
backend/app/
  main.py              FastAPI routes and CORS
  config.py            server-only environment configuration
  models.py            bounded Pydantic request/response contracts
  slides.py            backend slide metadata for the model
  services/
    llm_service.py     structured LLM call and validated fallback
    slide_service.py   credential-free degraded mode
backend/tests/          API and fallback tests
src/App.test.tsx        rendering, navigation, and integration-style UI tests
```

## Tests

```powershell
npm run build
npm test -- --no-file-parallelism
cd backend
..\.venv\Scripts\python -m pytest -q
```

Re-verified on December 28, 2026 (Node 22.24, Python 3.13):

- Production TypeScript/Vite build: passed.
- Frontend tests: 31 passed (recorder capture/upload, all six routes, malformed responses, API failure, reset, microphone errors, audio cancellation/recovery).
- Backend tests: 37 passed (transcription authentication/validation, all six required questions, invalid output validation).
- Deployed demo: a typed question on the Render site moved to the expected slide and returned an answer.

Earlier manual checks (September 18, 2026): every required question reached the live FastAPI backend and selected its expected slide; microphone capture fell back to local Whisper when no `OPENAI_API_KEY` was set; interrupting a spoken answer stopped speech and a new question navigated correctly; no console errors or warnings.

## Requirement checklist

| Requirement | Implementation and verification | Status / limitation |
| --- | --- | --- |
| 5–6 slides | Exactly six typed slides with distinct local diagrams; rendered and navigated in browser. | Fully verified |
| AI voice app | MediaRecorder + server/local STT + browser TTS around a structured answer endpoint. | Live microphone pipeline and automated contracts verified |
| Questions | Voice button and accessible typed fallback. Typed flow tested end-to-end. | Fully verified except real-speech accuracy |
| AI changes slides | Validated `target_slide` + explicit `should_navigate`. Transformer request moved to slide 2. | Fully verified in demo mode |
| Interrupt speech | `speechSynthesis.cancel`, HTTP abort, sequence guard, interrupted marker, fresh listening. | Cancellation path verified in browser |
| Frontend/backend | React/Vite and FastAPI both start and communicate through the dev proxy. | Fully verified |
| Errors | Permission, support, empty audio, recognition, HTTP, validation, and provider fallbacks. | Automated validation/API failures verified |
| Tested | Build + 68 automated tests (31 frontend, 37 backend) + interactive browser pass. | See details above |
| README/env | Setup, architecture, variables, testing, limitations, and technical notes included. | Complete |
| UI polished | Responsive editorial deck, keyboard controls, semantic labels, reduced-motion support. | Desktop browser inspected; mobile encoded/tested structurally |
| No unnecessary features | No database, auth, WebSocket, analytics, or voice server. | Complete |
| No exposed secrets | Key is server-only; `.env` ignored. | Complete |

## Known limitations

- Voice transcription prefers the server when `OPENAI_API_KEY` is configured and otherwise uses a locally cached Whisper model. The first credential-free transcription requires a model download and can take several seconds.
- Microphone recording uses broadly supported `MediaRecorder` formats, but Chrome or Edge provides the most consistent experience.
- The app uses push-to-interrupt rather than always-on voice activity detection, which avoids the assistant hearing its own synthesized voice.
- Speech synthesis voices differ by OS and browser.
- LLM-backed behavior requires a valid provider key and was not exercised without one; provider failure falls back without crashing.
- Conversation context is browser-session state and is intentionally not persisted.
- The hosted demo runs on Render's free plan, which sleeps when idle; the first visit after a quiet period can take up to a minute to load.
- On the hosted demo no `OPENAI_API_KEY` is set, so answers come from deterministic demo mode and voice questions use the in-browser Whisper model, which downloads on first use.

## Skills demonstrated

- Full-stack TypeScript and Python development with React, Vite, FastAPI, and Pydantic.
- Browser audio capture, speech-to-text integration, speech synthesis, and interruptible playback.
- Structured AI output with schema validation and deterministic fallback behavior.
- Race-condition prevention using request cancellation and stale-response guards.
- Context-aware slide routing with bounded conversation history.
- Responsive interface design, accessibility, error handling, and automated testing.
- Secure configuration that keeps provider credentials on the server.
