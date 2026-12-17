"""FinBERT pretrained financial sentiment classification adapter (ProsusAI/finbert)."""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict

from app.ai_models.base_model import BaseAIModel, detect_hardware_profile
from app.ai_models.schemas import SentimentResponse, SentimentScores


class FinBERTModel(BaseAIModel):
    """Adapter for ProsusAI/finbert (BERT-base financial sentiment classifier)."""

    model_name = "finbert"
    task_type = "financial_sentiment_classification"
    license_name = "CC-BY-NC-SA-4.0"
    min_ram_gb = 0.6

    def __init__(self, model_id: str = "ProsusAI/finbert", cache_dir: Path | None = None):
        super().__init__(cache_dir=cache_dir)
        self.model_id = model_id
        self._tokenizer: Any = None
        self._model: Any = None

    def check_requirements(self) -> Dict[str, Any]:
        hw = detect_hardware_profile()
        try:
            import torch  # noqa: F401
            import transformers  # noqa: F401
        except ImportError as exc:
            return {
                "can_run": False,
                "recommended_device": "cpu",
                "reason": f"Missing required package for FinBERT: {exc}",
            }

        avail_ram = hw.get("available_ram_gb")
        if not hw["cuda_available"] and avail_ram is not None and avail_ram < 0.3:
            return {
                "can_run": False,
                "recommended_device": "cpu",
                "reason": f"Insufficient available RAM ({avail_ram} GB) to load FinBERT (~0.6 GB required).",
            }

        return {
            "can_run": True,
            "recommended_device": hw["device"],
            "reason": None,
        }

    def _load_model_impl(self) -> None:
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        hw = detect_hardware_profile()
        self._device = hw["device"]
        cache = str(self.cache_dir)
        self._tokenizer = AutoTokenizer.from_pretrained(self.model_id, cache_dir=cache)
        self._model = AutoModelForSequenceClassification.from_pretrained(self.model_id, cache_dir=cache)
        self._model.to(self._device)
        self._model.eval()
        # Keep reference for inference
        self._torch = torch

    def predict_sentiment(self, text: str) -> SentimentResponse:
        """Classify financial text into positive, negative, and neutral probabilities."""
        clean = text.strip()
        if not clean:
            raise ValueError("Input text must not be empty.")

        try:
            self.ensure_loaded()
        except Exception as exc:
            return SentimentResponse(
                status="model_unavailable",
                model_id=self.model_id,
                device=self._device,
                classification_summary="FinBERT model could not be loaded.",
                error_detail=str(exc),
                disclaimer="FinBERT sentiment reflects financial text tone only; it does not forecast prices or returns.",
            )

        encoded = self._tokenizer(
            clean,
            return_tensors="pt",
            truncation=True,
            max_length=512,
        )
        encoded = {k: v.to(self._device) for k, v in encoded.items()}

        with self._torch.no_grad():
            outputs = self._model(**encoded)
            probs = self._torch.softmax(outputs.logits, dim=-1)[0].detach().cpu().tolist()

        id2label = getattr(self._model.config, "id2label", {0: "positive", 1: "negative", 2: "neutral"})
        score_map: Dict[str, float] = {"positive": 0.0, "negative": 0.0, "neutral": 0.0}
        for idx, prob in enumerate(probs):
            lbl = str(id2label.get(idx, idx)).lower()
            if lbl in score_map:
                score_map[lbl] = round(float(prob), 4)

        top_label = max(score_map, key=lambda k: score_map[k])
        confidence = score_map[top_label]

        return SentimentResponse(
            status="ok",
            model_id=self.model_id,
            device=self._device,
            label=top_label,  # type: ignore[arg-type]
            confidence=confidence,
            scores=SentimentScores(**score_map),
            classification_summary=(
                f"FinBERT classified the financial text as {top_label.upper()} "
                f"(confidence {confidence:.1%}; pos {score_map['positive']:.1%}, "
                f"neg {score_map['negative']:.1%}, neutral {score_map['neutral']:.1%})."
            ),
            disclaimer=(
                "FinBERT classifies financial text sentiment only and must not be used for numerical forecasting "
                "or personalized buy/sell decisions."
            ),
        )
