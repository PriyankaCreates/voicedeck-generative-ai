import re
from typing import Literal
from pydantic import BaseModel, Field, field_validator

NON_SPEECH_TRANSCRIPTS = {"[blank_audio]", "blank audio", "[silence]", "silence", "(silence)", "[music]", "(music)", "[noise]", "(noise)", "(birds chirping)", "[inaudible]", "(inaudible)"}


class ConversationTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1200)


class QuestionRequest(BaseModel):
    question: str = Field(min_length=1, max_length=500)
    current_slide: int = Field(ge=1, le=6)
    history: list[ConversationTurn] = Field(default_factory=list, max_length=12)

    @field_validator("question")
    @classmethod
    def question_is_meaningful(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Question cannot be blank")
        if value.lower().strip(" .,!?") in NON_SPEECH_TRANSCRIPTS:
            raise ValueError("Question must contain recognized speech")
        if re.fullmatch(r"\s*[\[(][a-z][a-z\s_-]{1,48}[\])]\s*[.!?]?\s*", value, re.IGNORECASE):
            raise ValueError("Question must contain recognized speech")
        if not any(character.isalnum() for character in value):
            raise ValueError("Question must contain recognized speech")
        return value


class AgentResponse(BaseModel):
    target_slide: int = Field(ge=1, le=6)
    should_navigate: bool
    related_slides: list[int] = Field(default_factory=list, max_length=5)
    response: str = Field(min_length=1, max_length=700)
    reason: str = Field(min_length=1, max_length=180)

    @field_validator("related_slides")
    @classmethod
    def related_slides_are_valid(cls, value: list[int]) -> list[int]:
        if any(slide < 1 or slide > 6 for slide in value):
            raise ValueError("Related slides must be between 1 and 6")
        return list(dict.fromkeys(value))


class HealthResponse(BaseModel):
    status: Literal["ok"]
    llm_configured: bool


class TranscriptionResponse(BaseModel):
    text: str = Field(min_length=1, max_length=500)
