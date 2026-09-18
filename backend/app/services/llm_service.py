import json
import logging
from openai import AsyncOpenAI
from app.config import Settings
from app.models import AgentResponse, QuestionRequest
from app.services.slide_service import fallback_response
from app.slides import slide_context

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = f"""You are VoiceDeck, a concise presentation companion for a general audience.
Select a slide only when it materially helps answer the question. Preserve the current slide for follow-ups,
ambiguous questions, presentation-wide summaries, or off-topic questions. Use conversation history to resolve
references such as 'that'. Keep answers conversational, accurate, and below 100 words. If off-topic, briefly
redirect to the presentation. Use only the supplied presentation context for claims about the deck. Include other
materially relevant slides in related_slides, but do not include target_slide there. Never return a slide outside 1–6.

{slide_context()}
"""


async def answer_question(request: QuestionRequest, settings: Settings) -> AgentResponse:
    if not settings.openai_api_key:
        return fallback_response(request)
    client = AsyncOpenAI(api_key=settings.openai_api_key)
    messages = [{"role": "system", "content": SYSTEM_PROMPT}]
    messages.extend(turn.model_dump() for turn in request.history[-8:])
    messages.append({"role": "user", "content": f"Current slide: {request.current_slide}\nQuestion: {request.question}"})
    try:
        completion = await client.chat.completions.create(
            model=settings.openai_model,
            messages=messages,
            temperature=0.35,
            max_tokens=240,
            response_format={
                "type": "json_schema",
                "json_schema": {
                    "name": "voice_deck_response",
                    "strict": True,
                    "schema": {
                        "type": "object",
                        "properties": {
                            "target_slide": {"type": "integer", "minimum": 1, "maximum": 6},
                        "should_navigate": {"type": "boolean"},
                        "related_slides": {"type": "array", "items": {"type": "integer", "minimum": 1, "maximum": 6}, "maxItems": 5},
                            "response": {"type": "string"},
                            "reason": {"type": "string"},
                        },
                        "required": ["target_slide", "should_navigate", "related_slides", "response", "reason"],
                        "additionalProperties": False,
                    },
                },
            },
        )
        content = completion.choices[0].message.content
        if not content:
            raise ValueError("LLM returned an empty response")
        return AgentResponse.model_validate(json.loads(content))
    except Exception as exc:
        logger.warning("LLM request failed; using deterministic fallback: %s", exc)
        return fallback_response(request)
