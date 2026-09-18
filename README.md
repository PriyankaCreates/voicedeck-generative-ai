# VoiceDeck

VoiceDeck is a lightweight, interruptible AI presentation companion. The six-slide deck explains **How Generative AI Works**. A user can ask a spoken or typed question; the backend selects the relevant slide, returns a concise explanation, and the browser reads it aloud.

The project is intentionally small: React + TypeScript + Vite in the browser, FastAPI + Pydantic on the server, `MediaRecorder` for microphone capture, OpenAI transcription on the server, and browser speech synthesis for spoken answers.

## Quick start

Requirements: Node.js 20+, Python 3.11+, and a browser with `MediaRecorder`/microphone support.

```powershell
# From the repository root
npm install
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

Verified on September 18, 2026:

- Production TypeScript/Vite build: passed.
- Frontend tests: 16 passed, including recorder capture/upload, all six routes, malformed responses, API failure, reset, microphone errors, and audio cancellation/recovery.
- Backend tests: 16 passed, including transcription authentication/validation, all six required questions, and invalid output validation.
- Browser flow: every required question reached the live FastAPI backend and visibly selected its expected slide.
- Microphone capture: the live in-app browser granted access, entered recording, produced a non-empty audio blob, received the expected server 503 because no `OPENAI_API_KEY` is configured, loaded local Whisper, transcribed the captured ambient audio, submitted the transcript, and rendered the answer. The provider path is contract-tested with a mocked transcription response.
- Interruption: a live transformer response was interrupted, the interrupted state was shown, a new inference question navigated to slide 4, and the new response entered speaking normally. A unit-level browser API test additionally verifies that `speechSynthesis.cancel()` is called and that a second utterance plays.
- Console check: no errors or warnings after the tested flow.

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
| Tested | Build + 9 automated tests + interactive browser pass. | See details above |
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

## Skills demonstrated

- Full-stack TypeScript and Python development with React, Vite, FastAPI, and Pydantic.
- Browser audio capture, speech-to-text integration, speech synthesis, and interruptible playback.
- Structured AI output with schema validation and deterministic fallback behavior.
- Race-condition prevention using request cancellation and stale-response guards.
- Context-aware slide routing with bounded conversation history.
- Responsive interface design, accessibility, error handling, and automated testing.
- Secure configuration that keeps provider credentials on the server.
