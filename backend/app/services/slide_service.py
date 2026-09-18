import re
from app.models import AgentResponse, QuestionRequest
from app.slides import SLIDES


TOPIC_ANSWERS = [
    (("training and inference", "training vs inference", "difference between training"), 4, [3], "Training is the learning phase: examples produce a loss, backpropagation computes gradients, and optimization changes model parameters. Inference comes afterward: those parameters stay fixed while the model processes a prompt and predicts output tokens. Training is usually far more compute-intensive; inference is repeated for every user request."),
    (("training affect inference", "training to generating", "training to generate"), 4, [3], "Training determines the parameters and patterns available during inference. Data quality, objectives, and tuning shape what the model can generate; inference then applies those fixed parameters to the current context. Weak or biased training data can therefore surface as gaps, bias, or hallucinations in generated answers."),
    (("query", "key", "value"), 2, [], "In attention, a query represents what the current token is looking for, keys describe what other tokens can match, and values carry the information to retrieve. Query–key similarity becomes attention weights; those weights blend the values into a context-aware representation."),
    (("backprop",), 3, [], "Backpropagation applies the chain rule from the loss backward through the network. It calculates how much each parameter contributed to the error. An optimizer then uses those gradients to adjust parameters slightly, so later predictions should reduce the loss."),
    (("temperature",), 4, [], "Temperature changes the sharpness of next-token probabilities during decoding. Lower values concentrate probability on likely tokens, producing more consistent output. Higher values flatten the distribution, allowing more variety but also more risk. It changes sampling, not what the model learned."),
    (("encoder", "decoder"), 2, [], "Encoder transformers read input bidirectionally to build contextual representations. Decoder transformers use causal attention so each position sees only earlier tokens and can generate the next one. Encoder–decoder systems encode an input sequence, then decode a related output, as in translation."),
    (("transformer", "multimodal"), 5, [2], "Multimodal systems turn images, audio, or video into token-like embeddings, then transformers use attention to connect them with language tokens. Specialized encoders preserve useful structure in each modality, while shared representations let the transformer reason across them."),
    (("foundation model",), 1, [], "A foundation model is trained broadly on large, diverse data and can be adapted to many downstream tasks. Prompting, retrieval, or fine-tuning specializes the same underlying model instead of training a new system from scratch for every task."),
    (("hallucinat",), 4, [1, 3, 6], "Hallucinations do not have one cause. A model predicts plausible continuations rather than checking truth; gaps or bias in training data, ambiguous prompts, missing context, and sampling can all contribute. Grounding with retrieved sources, evaluation, and human verification reduce—not eliminate—the risk."),
    (("rag", "retrieval-augmented"), 6, [4], "Retrieval-augmented generation, or RAG, searches a trusted knowledge source and adds relevant passages to the model’s context before generation. It can improve freshness and traceability, but retrieval quality matters and cited sources still need verification."),
    (("agent", "external tool", "tool use"), 6, [4], "An AI agent combines a model with a loop for planning, observing results, and choosing actions. Tools can provide search, calculators, databases, or software APIs. Access controls, validation, logging, and human approval are essential because generated plans can be wrong."),
    (("healthcare", "scientist", "scientific"), 6, [], "In healthcare research and science, generative AI can summarize literature, propose hypotheses, help analyze data, and draft code or study materials. It should support—not replace—qualified experts, because privacy, bias, provenance, and factual errors carry high stakes."),
    (("verif", "reliable"), 6, [4], "Verify important AI answers against primary sources, inspect citations, test calculations or code, and have a qualified person review high-stakes conclusions. RAG can ground answers in approved documents, while evaluations, monitoring, and access controls help detect failures."),
    (("risk", "limitation", "replace human"), 6, [1, 4], "Key risks include hallucinations, bias, privacy leakage, security failures, copyright and provenance concerns, and over-automation. AI can accelerate expert work, but accountable people should define goals, verify evidence, and approve consequential decisions."),
    (("training", "trained"), 3, [], "Training prepares and tokenizes data, runs predictions in a forward pass, measures error with a loss function, and uses backpropagation plus an optimizer to update model parameters. Repeating that loop teaches broad patterns; validation checks whether they generalize beyond the training examples."),
    (("transformer",), 2, [], "Transformers turn tokens into embeddings, add positional information, and repeatedly apply attention and feed-forward processing. Attention lets each token weigh relevant context, while stacked blocks build representations useful for understanding or generation."),
    (("models trained", "model trained"), 3, [], "Training prepares data, runs predictions, measures loss, backpropagates gradients, and updates parameters. Pretraining learns broad patterns; fine-tuning and instruction tuning specialize behavior. Validation checks whether the model generalizes beyond its training examples."),
    (("where", "used"), 6, [], "Generative AI is used in education, software development, healthcare research, scientific discovery, creative work, customer support, robotics, and personal productivity. The safest deployments ground outputs in trusted information and retain human oversight."),
]

SLIDE_ANSWERS = {
    1: "Generative AI learns statistical patterns from data and uses them to create new text, images, audio, video, or code. Unlike a classifier that selects a label, a generative model constructs an output step by step. Because generation is probabilistic, fluent output can still be incorrect.",
    2: "Transformers turn tokens into embeddings, add positional information, and repeatedly apply attention and feed-forward processing. Attention lets each token weigh relevant context, while stacked blocks build increasingly useful representations for understanding or generation.",
    3: "Training prepares data, runs predictions, measures loss, backpropagates gradients, and updates parameters. Pretraining learns broad patterns; fine-tuning and instruction tuning specialize behavior. Validation checks generalization, while data quality strongly affects bias and reliability.",
    4: "During inference, fixed model parameters turn the prompt into logits and token probabilities. A decoding method chooses the next token, appends it to context, and repeats. Sampling settings, context, model size, and hardware affect variation and latency.",
    5: "Multimodal AI uses specialized encoders for text, images, audio, or video and maps their outputs into compatible representations. Attention can then relate evidence across modalities—for example, connecting objects in an image to a written question.",
    6: "Generative AI supports education, software, research, creative work, support, and robotics. RAG can ground answers in retrieved documents, while agents can use external tools. Safe use requires privacy controls, evaluation, verification, and human oversight.",
}


def _scores(question: str) -> list[tuple[int, int]]:
    def stem(word: str) -> str:
        for suffix in ("ing", "ed", "ers", "er", "s"):
            if word.endswith(suffix) and len(word) > len(suffix) + 3:
                return word[:-len(suffix)]
        return word

    stop = {"ai", "how", "what", "where", "is", "are", "do", "does", "the", "a", "an"}
    words = {stem(word) for word in re.findall(r"[a-z]+", question.lower()) if word not in stop}
    scored = []
    for slide in SLIDES:
        score = 0
        for concept in slide["concepts"]:
            concept_words = {stem(word) for word in re.findall(r"[a-z]+", concept.lower()) if word not in stop}
            if concept.lower() in question.lower():
                score += 5
            score += len(words & concept_words)
        scored.append((slide["id"], score))
    return sorted(scored, key=lambda item: item[1], reverse=True)


def fallback_response(request: QuestionRequest) -> AgentResponse:
    question = request.question.lower()
    if any(term in question for term in ("weather", "sports score", "recipe", "capital of")):
        return AgentResponse(target_slide=request.current_slide, should_navigate=False, related_slides=[], response="That sits outside this presentation. I can help with generative models, transformers, training, inference, multimodal AI, applications, or limitations.", reason="The question is outside the deck’s scope.")
    if any(term in question for term in ("summarize", "overview", "whole presentation", "entire presentation")):
        return AgentResponse(target_slide=request.current_slide, should_navigate=False, related_slides=[slide for slide in range(1, 7) if slide != request.current_slide], response="Generative AI learns patterns during training, transformers organize context, and inference generates outputs token by token. Multimodal models extend that process across media. Applications become more reliable when grounded in trusted information, evaluated, and supervised by people.", reason="This is a presentation-wide question.")

    for terms, target, related, answer in TOPIC_ANSWERS:
        require_all = terms in (("query", "key", "value"), ("encoder", "decoder"), ("transformer", "multimodal"))
        if (all(term in question for term in terms) if require_all else any(term in question for term in terms)):
            return AgentResponse(target_slide=target, should_navigate=target != request.current_slide, related_slides=related, response=answer, reason=f"The question is primarily covered by slide {target} with supporting context from {related or 'no additional slides'}.")

    is_follow_up = bool(re.search(r"\b(that|again)\b|more simply|give (me )?an example|why does that|previous slide", question))
    if is_follow_up and request.history:
        return AgentResponse(target_slide=request.current_slide, should_navigate=False, related_slides=[], response=SLIDE_ANSWERS[request.current_slide], reason="The question is a follow-up, so the current slide and conversation context are preserved.")

    scores = _scores(question)
    target, best = scores[0]
    if best == 0:
        return AgentResponse(target_slide=request.current_slide, should_navigate=False, related_slides=[], response="I’m not fully sure which concept you mean. Are you asking about transformers, training, inference, multimodal systems, or practical risks?", reason="The question is ambiguous.")
    related = [slide for slide, score in scores[1:] if score > 0 and slide != target][:2]
    return AgentResponse(target_slide=target, should_navigate=target != request.current_slide, related_slides=related, response=SLIDE_ANSWERS[target], reason=f"Slide {target} has the strongest conceptual match.")
