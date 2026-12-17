"""Real pretrained-model CPU inference tests (Amazon Chronos-Bolt & ProsusAI FinBERT).

Downloads pretrained Hugging Face weights into backend/.model_cache (on D:) and runs
actual CPU inference. FinGPT is verified honestly against real hardware constraints.
"""

from pathlib import Path

from app.ai_models.financial_nlp.finbert_model import FinBERTModel
from app.ai_models.financial_nlp.fingpt_model import FinGPTModel
from app.ai_models.forecasting.chronos_model import ChronosBoltModel

CACHE_DIR = Path(__file__).resolve().parents[1] / ".model_cache"


def test_real_chronos_bolt_cpu_inference() -> None:
    model = ChronosBoltModel(model_id="amazon/chronos-bolt-small", cache_dir=CACHE_DIR)
    history = [145000.0, 148000.0, 150000.0, 152000.0, 155000.0, 160000.0]

    preds = model.forecast_series(history, prediction_length=12, clamp_non_negative=True)

    assert model._loaded is True
    assert len(preds) == 12
    for step in preds:
        assert step["lower_p10"] <= step["median"] <= step["upper_p90"]
        assert step["median"] > 0.0


def test_real_finbert_cpu_inference() -> None:
    model = FinBERTModel(model_id="ProsusAI/finbert", cache_dir=CACHE_DIR)

    pos = model.predict_sentiment(
        "Household savings grew strongly this year as bonus income exceeded budget targets."
    )
    neg = model.predict_sentiment(
        "Rising loan interest rates and unexpected medical bills strained monthly household cash flow."
    )

    assert model._loaded is True
    assert pos.status == "ok" and pos.label == "positive"
    assert neg.status == "ok" and neg.label == "negative"
    assert pos.confidence is not None and pos.confidence > 0.5
    assert neg.confidence is not None and neg.confidence > 0.5


def test_real_fingpt_hardware_gate_reports_honest_availability() -> None:
    model = FinGPTModel(enable_local_load=False, cache_dir=CACHE_DIR)
    reqs = model.check_requirements()
    res = model.analyze("RBI kept policy repo rate unchanged at 6.5%.", task="financial_understanding")

    # On CPU-only / <14 GB free RAM / no HF_TOKEN, FinGPT reports unavailable rather than faking output
    assert reqs["can_run"] is False
    assert res.status == "model_unavailable"
    assert res.raw_output is None
    assert res.hardware_or_access_limitation
