"""Financial NLP orchestration combining FinBERT, FinGPT, and optional Gemini explanation."""

from __future__ import annotations

from typing import Optional

from app.ai_models.financial_nlp.finbert_model import FinBERTModel
from app.ai_models.financial_nlp.fingpt_model import FinGPTModel
from app.ai_models.schemas import (
    FinancialAnalysisRequest,
    FinancialAnalysisResponse,
    FinGPTResult,
    SentimentResponse,
)
from app.config import Settings

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover
    genai = None  # type: ignore[assignment]
    types = None  # type: ignore[assignment]


def _explain_nlp_with_gemini(
    settings: Settings,
    input_text: str,
    finbert_res: Optional[SentimentResponse],
    fingpt_res: FinGPTResult,
) -> Optional[str]:
    if not settings.is_gemini_configured or genai is None or types is None:
        return None
    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        facts = {
            "finbert": finbert_res.model_dump() if finbert_res else None,
            "fingpt": fingpt_res.model_dump(),
        }
        prompt = (
            "Explain these verified NLP model outputs in plain language for an Indian household finance user. "
            "Do NOT invent any numbers, sentiment scores, or FinGPT outputs if FinGPT status is model_unavailable.\n\n"
            f"User Text: {input_text[:600]}\nModel Outputs: {facts}"
        )
        resp = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(temperature=0.2),
        )
        return (getattr(resp, "text", None) or "").strip() or None
    except Exception:
        return None


class FinancialNLPService:
    """Coordinates FinBERT sentiment and FinGPT understanding cleanly without faking outputs."""

    def __init__(self, finbert: FinBERTModel, fingpt: FinGPTModel, settings: Settings):
        self.finbert = finbert
        self.fingpt = fingpt
        self.settings = settings

    def analyze_sentiment(self, text: str) -> SentimentResponse:
        return self.finbert.predict_sentiment(text)

    def analyze_financial_text(self, req: FinancialAnalysisRequest) -> FinancialAnalysisResponse:
        finbert_res: Optional[SentimentResponse] = None
        if req.include_finbert:
            finbert_res = self.finbert.predict_sentiment(req.text)

        fingpt_res = self.fingpt.analyze(req.text, task=req.task)

        if fingpt_res.status == "ok" and (not req.include_finbert or (finbert_res and finbert_res.status == "ok")):
            overall_status = "ok"
        elif (finbert_res and finbert_res.status == "ok") or fingpt_res.status == "ok":
            overall_status = "partial"
        else:
            overall_status = "unavailable"

        explanation = None
        if req.explain_with_gemini:
            explanation = _explain_nlp_with_gemini(self.settings, req.text, finbert_res, fingpt_res)

        return FinancialAnalysisResponse(
            status=overall_status,  # type: ignore[arg-type]
            finbert_result=finbert_res,
            fingpt_result=fingpt_res,
            gemini_explanation=explanation,
            disclaimer=(
                "Financial NLP outputs summarize text sentiment and extracted context only. "
                "For personalized securities advice, consult a SEBI-registered Investment Adviser."
            ),
        )
