"""Unit & API security tests for the AI Model Layer (mocked model inference)."""

from datetime import date
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app.ai_models.base_model import resolve_cache_dir
from app.ai_models.financial_nlp.finbert_model import FinBERTModel
from app.ai_models.financial_nlp.fingpt_model import FinGPTModel, build_fingpt_prompt
from app.ai_models.forecasting.chronos_model import ChronosBoltModel
from app.ai_models.forecasting.forecasting_service import aggregate_monthly_series
from app.ai_models.model_manager import AIModelManager, get_ai_model_manager
from app.config import Settings, get_settings
from app.main import app
from app.models.schemas import UserContext
from app.services.auth import get_current_user
from app.services.repository import DEMO_HOUSEHOLD_ID, DEMO_USER_ID, SpendWiseRepository, get_repository


def test_model_manager_lazy_loading_and_status(tmp_path) -> None:
    settings = Settings(ai_model_cache_dir=str(tmp_path), enable_fingpt_local=False)
    manager = AIModelManager(settings)
    status_res = manager.get_status()

    names = {m.name: m for m in status_res.models}
    assert set(names.keys()) == {"chronos_bolt", "finbert", "fingpt"}
    # Models are NOT loaded eagerly on manager creation
    assert all(m.loaded is False for m in status_res.models)
    assert names["chronos_bolt"].status == "ready_lazy"
    assert names["finbert"].status == "ready_lazy"
    # FinGPT is gated by hardware/token/enable flag
    assert names["fingpt"].available is False
    assert names["fingpt"].status == "unavailable"


def test_aggregate_monthly_series_excludes_private_and_preserves_chronology() -> None:
    members = {
        "m1": {"id": "m1", "share_with_household": True},
        "m2": {"id": "m2", "share_with_household": False},
    }
    txs = [
        {"member_id": "m1", "type": "income", "amount": 90000, "transaction_date": "2026-10-05", "is_private": False},
        {"member_id": "m1", "type": "expense", "amount": 40000, "transaction_date": "2026-10-12", "is_private": False},
        {"member_id": "m1", "type": "expense", "amount": 10000, "transaction_date": "2026-10-15", "is_private": True},
        {"member_id": "m2", "type": "income", "amount": 30000, "transaction_date": "2026-11-01", "is_private": False},
        {"member_id": "m1", "type": "income", "amount": 95000, "transaction_date": "2026-11-05", "is_private": False},
        {"member_id": "m1", "type": "expense", "amount": 45000, "transaction_date": "2026-11-20", "is_private": False},
    ]

    months, series, excluded = aggregate_monthly_series(txs, members)
    assert months == ["2026-10", "2026-11"]
    assert series["income"] == [90000.0, 95000.0]
    assert series["expenses"] == [40000.0, 45000.0]
    assert series["cashflow"] == [50000.0, 50000.0]
    assert excluded == 2


def test_chronos_adapter_with_mocked_pipeline(tmp_path) -> None:
    import torch

    model = ChronosBoltModel(cache_dir=resolve_cache_dir(str(tmp_path)))

    class FakePipeline:
        def predict_quantiles(self, inputs, prediction_length, quantile_levels):
            _ = inputs, quantile_levels
            # Shape (1, prediction_length, 3)
            data = [[[80000.0, 90000.0, 100000.0] for _ in range(prediction_length)]]
            return torch.tensor(data), torch.tensor([[90000.0] * prediction_length])

    model._pipeline = FakePipeline()
    model._torch = torch
    model._loaded = True

    preds = model.forecast_series([85000.0, 90000.0], prediction_length=12, clamp_non_negative=True)
    assert len(preds) == 12
    assert preds[0] == {"lower_p10": 80000.0, "median": 90000.0, "upper_p90": 100000.0}

    with pytest.raises(ValueError):
        model.forecast_series([], prediction_length=12)


def test_finbert_adapter_with_mocked_model_and_validation(tmp_path) -> None:
    import torch

    model = FinBERTModel(cache_dir=resolve_cache_dir(str(tmp_path)))

    class FakeTokenizer:
        def __call__(self, text, return_tensors, truncation, max_length):
            _ = text, return_tensors, truncation, max_length
            return {"input_ids": torch.tensor([[101, 2023, 102]])}

    class FakeModel:
        config = SimpleNamespace(id2label={0: "positive", 1: "negative", 2: "neutral"})

        def __call__(self, **kwargs):
            _ = kwargs
            return SimpleNamespace(logits=torch.tensor([[3.0, 0.2, 0.5]]))

    model._tokenizer = FakeTokenizer()
    model._model = FakeModel()
    model._torch = torch
    model._loaded = True

    res = model.predict_sentiment("Household savings rate increased steadily this quarter.")
    assert res.status == "ok"
    assert res.label == "positive"
    assert res.scores is not None
    assert res.scores.positive > res.scores.negative

    with pytest.raises(ValueError):
        model.predict_sentiment("   ")


def test_fingpt_prompt_formatting_and_mocked_inference(tmp_path) -> None:
    import torch

    prompt = build_fingpt_prompt("information_extraction", "Home loan EMI is Rs 30,700 at 8.65%.")
    assert prompt.startswith("Instruction:")
    assert "Input: Home loan EMI is Rs 30,700 at 8.65%." in prompt
    assert prompt.endswith("Answer: ")

    # Without enable_local_load/GPU/HF_TOKEN, reports unavailable cleanly without faking predictions
    unavail = FinGPTModel(enable_local_load=False, cache_dir=resolve_cache_dir(str(tmp_path)))
    unavail_res = unavail.analyze("RBI kept repo rate unchanged.", task="financial_understanding")
    assert unavail_res.status == "model_unavailable"
    assert unavail_res.raw_output is None
    assert unavail_res.hardware_or_access_limitation is not None

    # Mocked inference path
    model = FinGPTModel(cache_dir=resolve_cache_dir(str(tmp_path)))

    class FakeTok:
        eos_token_id = 2

        def __call__(self, text, return_tensors, truncation, max_length):
            _ = text, return_tensors, truncation, max_length
            return {"input_ids": torch.tensor([[1, 2, 3]])}

        def decode(self, ids, skip_special_tokens=True):
            _ = ids, skip_special_tokens
            return "Instruction: ...\nInput: ...\nAnswer: Key obligation: EMI Rs 30,700."

    class FakePeftModel:
        def generate(self, **kwargs):
            _ = kwargs
            return torch.tensor([[1, 2, 3, 4]])

    model._tokenizer = FakeTok()
    model._model = FakePeftModel()
    model._torch = torch
    model._loaded = True

    res = model.analyze("Home loan EMI is Rs 30,700.", task="information_extraction")
    assert res.status == "ok"
    assert res.raw_output == "Key obligation: EMI Rs 30,700."


def test_ai_models_endpoints_auth_isolation_empty_data_and_validation(tmp_path) -> None:
    import torch

    settings = Settings(demo_mode=True, ai_model_cache_dir=str(tmp_path), enable_fingpt_local=False)
    repo = SpendWiseRepository(settings, use_memory=True)
    empty_house = repo.create_household(DEMO_USER_ID, "Ananya", {"name": "Empty Family"})
    other_house = repo.create_household("other-user-99", "Other", {"name": "Other Family"})

    manager = AIModelManager(settings)
    # Attach lightweight mocked Chronos & FinBERT to test FastAPI wiring cleanly
    chronos = manager.get_chronos()
    chronos._torch = torch
    chronos._pipeline = SimpleNamespace(
        predict_quantiles=lambda inputs, prediction_length, quantile_levels: (
            torch.tensor([[[10000.0, 12000.0, 14000.0] for _ in range(prediction_length)]]),
            torch.tensor([[12000.0] * prediction_length]),
        )
    )
    chronos._loaded = True

    finbert = manager.get_finbert()
    finbert._torch = torch
    finbert._tokenizer = lambda text, return_tensors, truncation, max_length: {"input_ids": torch.tensor([[1, 2]])}
    finbert._model = lambda **kw: SimpleNamespace(logits=torch.tensor([[0.2, 2.5, 0.3]]))
    finbert._model.config = SimpleNamespace(id2label={0: "positive", 1: "negative", 2: "neutral"})
    finbert._loaded = True

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_repository] = lambda: repo
    app.dependency_overrides[get_ai_model_manager] = lambda: manager
    app.dependency_overrides[get_current_user] = lambda: UserContext(
        user_id=DEMO_USER_ID, email="ananya@test.local", display_name="Ananya", is_demo_user=True
    )

    client = TestClient(app)

    # 1. Status endpoint
    st = client.get("/api/v1/ai-models/status")
    assert st.status_code == 200
    assert len(st.json()["models"]) == 3

    # 2. Cross-household access denied (403)
    assert client.post("/api/v1/ai-models/forecast", json={"household_id": other_house["id"]}).status_code == 403
    assert (
        client.post(
            "/api/v1/ai-models/sentiment",
            json={"text": "Inflation cooled.", "household_id": other_house["id"]},
        ).status_code
        == 403
    )

    # 3. Missing historical data handled gracefully without fabricating history
    empty_fc = client.post("/api/v1/ai-models/forecast", json={"household_id": empty_house["id"]})
    assert empty_fc.status_code == 200
    assert empty_fc.json()["status"] == "insufficient_data"
    assert empty_fc.json()["historical_months_count"] == 0

    # 4. Valid household forecast returns 12 months + 5-year projection
    ok_fc = client.post("/api/v1/ai-models/forecast", json={"household_id": DEMO_HOUSEHOLD_ID, "horizon_months": 12})
    assert ok_fc.status_code == 200
    body = ok_fc.json()
    assert body["status"] == "ok"
    assert len(body["income_forecast"]["forecast"]) == 12
    assert len(body["five_year_projection"]["yearly_series"]) == 5

    # 5. Sentiment & Financial Analysis endpoints + invalid input rejection
    sent_ok = client.post("/api/v1/ai-models/sentiment", json={"text": "Household debt increased sharply."})
    assert sent_ok.status_code == 200
    assert sent_ok.json()["label"] == "negative"

    assert client.post("/api/v1/ai-models/sentiment", json={"text": "   "}).status_code == 422
    assert client.post("/api/v1/ai-models/financial-analysis", json={"text": ""}).status_code == 422

    fa = client.post(
        "/api/v1/ai-models/financial-analysis",
        json={"text": "Quarterly expenses fell 5%.", "task": "financial_understanding"},
    )
    assert fa.status_code == 200
    assert fa.json()["status"] == "partial"
    assert fa.json()["finbert_result"]["status"] == "ok"
    assert fa.json()["fingpt_result"]["status"] == "model_unavailable"

    app.dependency_overrides.clear()
