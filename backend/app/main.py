import logging
from pathlib import Path
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.config import get_settings
from app.models import AgentResponse, HealthResponse, QuestionRequest, TranscriptionResponse
from app.services.llm_service import answer_question
from app.services.transcription_service import transcribe_audio

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")
settings = get_settings()
MAX_AUDIO_BYTES = 10 * 1024 * 1024
ALLOWED_AUDIO_TYPES = {"audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg", "audio/x-m4a"}

app = FastAPI(title="VoiceDeck API", version="1.0.0")
app.add_middleware(CORSMiddleware, allow_origins=settings.origins, allow_credentials=False, allow_methods=["GET", "POST"], allow_headers=["Content-Type"])


@app.get("/api/health", response_model=HealthResponse)
async def health() -> HealthResponse:
    return HealthResponse(status="ok", llm_configured=bool(settings.openai_api_key))


@app.post("/api/question", response_model=AgentResponse)
async def question(payload: QuestionRequest) -> AgentResponse:
    logging.info("Question received: transcript=%r current_slide=%s history_turns=%s", payload.question, payload.current_slide, len(payload.history))
    return await answer_question(payload, settings)


@app.post("/api/transcribe", response_model=TranscriptionResponse)
async def transcribe(audio: UploadFile = File(...)) -> TranscriptionResponse:
    if not settings.openai_api_key:
        raise HTTPException(status_code=503, detail="Voice transcription requires OPENAI_API_KEY on the server.")
    content_type = (audio.content_type or "").split(";", 1)[0].lower()
    if content_type not in ALLOWED_AUDIO_TYPES:
        raise HTTPException(status_code=415, detail="Unsupported audio format.")
    content = await audio.read(MAX_AUDIO_BYTES + 1)
    if not content:
        raise HTTPException(status_code=422, detail="The recording was empty.")
    if len(content) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="The recording is too large.")
    try:
        text = await transcribe_audio(content, audio.filename or "question.webm", content_type, settings)
    except Exception:
        logging.exception("Audio transcription failed")
        raise HTTPException(status_code=502, detail="Transcription failed. Please try again.") from None
    if not text:
        raise HTTPException(status_code=422, detail="No speech was detected. Please try again.")
    return TranscriptionResponse(text=text)


frontend_dist = Path(__file__).resolve().parents[2] / "dist"
if frontend_dist.exists():
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
