from fastapi.testclient import TestClient
import pytest
from pydantic import ValidationError
from app.main import app
import app.main as main_module
from app.models import AgentResponse

client = TestClient(app)


def test_health() -> None:
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_transformer_question_navigates_to_slide_two() -> None:
    response = client.post("/api/question", json={"question": "Explain attention in transformers", "current_slide": 1, "history": []})
    assert response.status_code == 200
    body = response.json()
    assert body["target_slide"] == 2
    assert body["should_navigate"] is True


def test_follow_up_preserves_current_slide() -> None:
    response = client.post("/api/question", json={"question": "Can you explain that more simply?", "current_slide": 3, "history": [{"role": "assistant", "content": "Training adjusts parameters."}]})
    assert response.status_code == 200
    assert response.json()["target_slide"] == 3
    assert response.json()["should_navigate"] is False


def test_summary_does_not_force_navigation() -> None:
    response = client.post("/api/question", json={"question": "Summarize the entire presentation", "current_slide": 4, "history": []})
    assert response.status_code == 200
    assert response.json()["should_navigate"] is False


def test_invalid_slide_is_rejected() -> None:
    response = client.post("/api/question", json={"question": "What is AI?", "current_slide": 9, "history": []})
    assert response.status_code == 422


def test_blank_question_is_rejected() -> None:
    response = client.post("/api/question", json={"question": "   ", "current_slide": 1, "history": []})
    assert response.status_code == 422


@pytest.mark.parametrize("question", ["[BLANK_AUDIO]", "(birds chirping)", "(crowd talking)", "[silence]", "!!!"])
def test_non_speech_transcript_is_rejected(question: str) -> None:
    response = client.post("/api/question", json={"question": question, "current_slide": 1, "history": []})
    assert response.status_code == 422


@pytest.mark.parametrize(("question", "target_slide"), [
    ("What is generative AI?", 1),
    ("Explain how transformers work.", 2),
    ("How are AI models trained?", 3),
    ("I'm asking about training.", 3),
    ("What happens during inference?", 4),
    ("How does multimodal AI work?", 5),
    ("Where is generative AI used?", 6),
])
def test_required_questions_select_the_expected_slide(question: str, target_slide: int) -> None:
    response = client.post("/api/question", json={"question": question, "current_slide": 1, "history": []})
    assert response.status_code == 200
    body = response.json()
    assert body["target_slide"] == target_slide
    assert body["should_navigate"] is (target_slide != 1)
    assert body["response"]
    assert body["reason"]


def test_invalid_agent_slide_is_rejected_by_response_contract() -> None:
    with pytest.raises(ValidationError):
        AgentResponse(target_slide=99, should_navigate=True, response="Invalid", reason="Invalid slide")


def test_transcription_requires_a_server_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main_module.settings, "openai_api_key", None)
    response = client.post("/api/transcribe", files={"audio": ("question.webm", b"audio", "audio/webm")})
    assert response.status_code == 503
    assert "OPENAI_API_KEY" in response.json()["detail"]


def test_transcription_returns_server_generated_text(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main_module.settings, "openai_api_key", "test-key")

    async def fake_transcribe(content: bytes, filename: str, content_type: str, settings: object) -> str:
        assert content == b"recorded-audio"
        assert filename == "question.webm"
        assert content_type == "audio/webm"
        return "Explain how transformers work"

    monkeypatch.setattr(main_module, "transcribe_audio", fake_transcribe)
    response = client.post("/api/transcribe", files={"audio": ("question.webm", b"recorded-audio", "audio/webm")})
    assert response.status_code == 200
    assert response.json() == {"text": "Explain how transformers work"}


def test_transcription_rejects_unsupported_audio(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(main_module.settings, "openai_api_key", "test-key")
    response = client.post("/api/transcribe", files={"audio": ("question.txt", b"audio", "text/plain")})
    assert response.status_code == 415


@pytest.mark.parametrize(("question", "target", "related"), [
    ("What is a foundation model?", 1, []),
    ("Explain query, key, and value in attention.", 2, []),
    ("How does backpropagation work?", 3, []),
    ("What is temperature in language models?", 4, []),
    ("What is the difference between training and inference?", 4, [3]),
    ("How are encoder and decoder transformers different?", 2, []),
    ("How does training affect inference?", 4, [3]),
    ("How are transformers used in multimodal AI?", 5, [2]),
    ("How does a model go from training to generating an answer?", 4, [3]),
    ("How can generative AI help in healthcare research?", 6, []),
    ("What is RAG?", 6, [4]),
    ("How can AI agents use external tools?", 6, [4]),
    ("Why does AI hallucinate?", 4, [1, 3, 6]),
    ("What are the risks of generative AI?", 6, [1, 4]),
    ("How can AI-generated answers be verified?", 6, [4]),
])
def test_expanded_questions_route_with_context(question: str, target: int, related: list[int]) -> None:
    response = client.post("/api/question", json={"question": question, "current_slide": 1, "history": []})
    assert response.status_code == 200
    body = response.json()
    assert body["target_slide"] == target
    assert body["related_slides"] == related
    assert len(body["response"]) > 50
