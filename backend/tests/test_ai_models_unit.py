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


def test_forecast_horizons_gaps_zero_loans_goals_and_calculations(tmp_path) -> None:
    import math
    import torch
    from app.ai_models.forecasting.forecasting_service import (
        ForecastingService,
        aggregate_monthly_series_with_metadata,
    )
    from app.ai_models.schemas import ForecastRequest
    from app.services.finance_calc import calculate_goal_commitments_summary, calculate_household_cashflow

    settings = Settings(demo_mode=True, ai_model_cache_dir=str(tmp_path))
    repo = SpendWiseRepository(settings, use_memory=True)

    # Verify exact Section 7 financial calculations on demo household
    members = {m["id"]: m for m in repo.list_items("household_members", DEMO_HOUSEHOLD_ID)}
    txs = repo.list_items("transactions", DEMO_HOUSEHOLD_ID)
    bills = repo.list_items("bills", DEMO_HOUSEHOLD_ID)
    loans = repo.list_items("loans", DEMO_HOUSEHOLD_ID)
    goals = repo.list_items("goals", DEMO_HOUSEHOLD_ID)
    cf = calculate_household_cashflow(txs, bills, loans, members)
    assert cf["confirmed_income"] == 160000.0
    assert cf["recorded_expenses"] == 73150.0
    assert cf["total_commitments"] == 42396.67
    assert cf["available_after_expenses"] == 86850.0
    assert cf["available_balance"] == 44453.33

    goal_sum = calculate_goal_commitments_summary(goals, cf)
    assert goal_sum["active_goals_count"] == 3
    assert goal_sum["total_existing_goal_savings"] == 600000.0
    assert abs(goal_sum["monthly_goal_requirements"] - 37263.89) <= 1.0
    assert abs(goal_sum["remaining_cash_after_goals"] - (44453.33 - goal_sum["monthly_goal_requirements"])) <= 0.01

    chronos = ChronosBoltModel(cache_dir=resolve_cache_dir(str(tmp_path)))

    class EchoGrossPipeline:
        def predict_quantiles(self, inputs, prediction_length, quantile_levels):
            _ = quantile_levels
            last_val = float(inputs[-1].item())
            data = [[[round(last_val * 0.9, 2), last_val, round(last_val * 1.1, 2)] for _ in range(prediction_length)]]
            return torch.tensor(data), torch.tensor([[last_val] * prediction_length])

    chronos._torch = torch
    chronos._pipeline = EchoGrossPipeline()
    chronos._loaded = True

    svc = ForecastingService(chronos=chronos, repo=repo, settings=settings)

    # 1, 6, 12 month horizons + commitment subtraction + 5-year loan payoff awareness
    for h in (1, 6, 12):
        res = svc.forecast_household(ForecastRequest(household_id=DEMO_HOUSEHOLD_ID, horizon_months=h))
        assert res.status == "ok"
        assert res.horizon_months == h
        assert len(res.cashflow_forecast.forecast) == h
        # Month 1 net cashflow = 86,850 gross - 42,396.67 commitments = 44,453.33
        assert res.cashflow_forecast.forecast[0].median == 44453.33

    # 5-year outlook (60 requested months -> Chronos capped at 24m + explicit warning + 5y yearly breakdown)
    res_5y = svc.forecast_household(
        ForecastRequest(household_id=DEMO_HOUSEHOLD_ID, horizon_months=60, include_five_year_projection=True)
    )
    assert res_5y.status == "ok"
    assert res_5y.horizon_months == 24
    assert any("24 months" in w for w in res_5y.data_warnings)
    assert res_5y.five_year_projection is not None
    assert len(res_5y.five_year_projection.yearly_series) == 5
    # Year 1 has 2 active loans; Year 2 drops EV loan (remaining_months=15 -> 1 active loan left)
    assert res_5y.five_year_projection.yearly_series[0].active_loans_remaining_count == 2
    assert res_5y.five_year_projection.yearly_series[1].active_loans_remaining_count == 1
    assert res_5y.five_year_projection.verified_baseline["available_after_commitments"] == 44453.33

    # Incomplete calendar months gap filling + negative cashflow handling
    gap_txs = [
        {"member_id": None, "type": "income", "amount": 50000, "transaction_date": "2026-09-05", "is_private": False},
        {"member_id": None, "type": "expense", "amount": 60000, "transaction_date": "2026-09-10", "is_private": False},
        {"member_id": None, "type": "income", "amount": 55000, "transaction_date": "2026-12-05", "is_private": False},
    ]
    g_months, g_series, _excl, g_filled = aggregate_monthly_series_with_metadata(gap_txs, {})
    assert g_months == ["2026-09", "2026-10", "2026-11", "2026-12"]
    assert g_filled == 2
    assert g_series["cashflow"][0] == -10000.0

    # Zero-loan household
    zero_loan_house = repo.create_household(DEMO_USER_ID, "Ananya", {"name": "Zero Loan Household"})
    repo.insert_item(
        "transactions",
        {
            "household_id": zero_loan_house["id"],
            "member_id": None,
            "type": "income",
            "category": "Salary",
            "amount": 80000.0,
            "transaction_date": "2026-12-01",
            "is_private": False,
        },
    )
    zl_res = svc.forecast_household(ForecastRequest(household_id=zero_loan_house["id"], horizon_months=6))
    assert zl_res.status == "ok"
    assert zl_res.five_year_projection.verified_baseline["monthly_loan_emis"] == 0.0
    assert zl_res.cashflow_forecast.forecast[0].median == 80000.0

    # Invalid series inputs rejected explicitly
    with pytest.raises(ValueError):
        chronos.forecast_series([100.0, float("nan")], prediction_length=6)
    with pytest.raises(ValueError):
        chronos.forecast_series([100.0], prediction_length=0)
    with pytest.raises(ValueError):
        chronos.forecast_series([100.0], prediction_length=61)


def test_chronos_load_failure_is_logged_and_handled_without_fake_forecast(tmp_path, caplog) -> None:
    import logging
    from app.ai_models.forecasting.forecasting_service import ForecastingService
    from app.ai_models.schemas import ForecastRequest
    from app.services.chat_service import ChatService

    settings = Settings(demo_mode=True, gemini_api_key="key-123", gemini_model="gemini-3.5-flash-lite", ai_model_cache_dir=str(tmp_path))
    repo = SpendWiseRepository(settings, use_memory=True)

    broken_chronos = ChronosBoltModel(cache_dir=resolve_cache_dir(str(tmp_path)))

    def fail_ensure():
        raise RuntimeError("Simulated Chronos weight load failure")

    broken_chronos.ensure_loaded = fail_ensure  # type: ignore[method-assign]
    svc = ForecastingService(chronos=broken_chronos, repo=repo, settings=settings)

    with caplog.at_level(logging.ERROR):
        fc = svc.forecast_household(ForecastRequest(household_id=DEMO_HOUSEHOLD_ID, horizon_months=12))

    assert fc.status == "model_unavailable"
    assert "Simulated Chronos weight load failure" in (fc.error_detail or "")
    assert fc.income_forecast is None
    assert "Chronos-Bolt forecasting failed" in caplog.text

    # ChatService invokes tool and Gemini handles model_unavailable without faking forecast values
    class FakeModels:
        def generate_content(self, model, contents, config):
            fc_tool = next(t for t in config.tools if t.__name__ == "run_chronos_household_forecast")
            tool_out = fc_tool(horizon_months=12)
            assert tool_out["status"] == "model_unavailable"
            return SimpleNamespace(text="Forecasting model is currently unavailable; here are your verified baseline figures.")

    manager = get_ai_model_manager()
    orig_chronos = manager._chronos
    manager._chronos = broken_chronos
    try:
        chat = ChatService(settings=settings, repo=repo, gemini_client_factory=lambda _k: SimpleNamespace(models=FakeModels()))
        user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
        # Rulebook R10 executes deterministically without faking numbers
        resp_rb = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Give me a 12-month forecast.")
        assert resp_rb.gemini_active is False
        assert resp_rb.decision_metadata is not None and "R10" in resp_rb.decision_metadata.matched_rule_ids
        assert "run_chronos_household_forecast" in resp_rb.tool_calls_used
        assert "unavailable" in resp_rb.reply.lower()

        # Hybrid Decision B invokes Gemini with tools and also sees model_unavailable honestly
        resp = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Give me a 12-month forecast and explain Sovereign Gold Bond taxation.")
        assert resp.gemini_active is True
        assert "run_chronos_household_forecast" in resp.tool_calls_used
        assert "unavailable" in resp.reply.lower()
    finally:
        manager._chronos = orig_chronos
