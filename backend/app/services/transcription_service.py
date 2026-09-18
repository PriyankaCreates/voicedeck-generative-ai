from io import BytesIO
from openai import AsyncOpenAI
from app.config import Settings


async def transcribe_audio(content: bytes, filename: str, content_type: str, settings: Settings) -> str:
    client = AsyncOpenAI(api_key=settings.openai_api_key)
    audio = BytesIO(content)
    audio.name = filename
    transcript = await client.audio.transcriptions.create(
        model=settings.openai_transcription_model,
        file=(filename, audio.read(), content_type),
        language="en",
        response_format="json",
    )
    return transcript.text.strip()
