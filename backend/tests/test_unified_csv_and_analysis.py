"""Comprehensive tests for Unified Financial Analysis, CSV Upload, Preprocessing Gate, Stability, Session Isolation, and Ask AI."""

from __future__ import annotations

import hashlib
from pathlib import Path
from types import SimpleNamespace
from typing import Dict

from fastapi.testclient import TestClient

from app.ai_models.model_manager import AIModelManager
from app.config import Settings, get_settings
from app.main import app
from app.models.schemas import UserContext
from app.services.auth import get_current_user
from app.services.chat_service import ChatService
from app.services.csv_pipeline_adapter import sanitize_csv_export_cell, suggest_column_mappings
from app.services.financial_stability import compute_financial_stability
from app.services.repository import DEMO_HOUSEHOLD_ID, DEMO_USER_ID, SpendWiseRepository, get_repository


class _FakeChronosModel:
    model_id = "amazon/chronos-bolt-small"
    _device = "cpu"

    def forecast_series(self, history, horizon_months, clamp_non_negative=True):
        last_val = float(history[-1]) if history else 0.0
        out = []
        for _ in range(horizon_months):
            med = max(0.0, last_val) if clamp_non_negative else last_val
            out.append({"lower_p10": round(med * 0.9, 2), "median": round(med, 2), "upper_p90": round(med * 1.1, 2)})
        return out


class _FakeModelManager(AIModelManager):
    def get_chronos_model(self):
        return _FakeChronosModel()


def _make_auth_client(repo: SpendWiseRepository, user_ref: Dict[str, UserContext]) -> TestClient:
    app.dependency_overrides[get_settings] = lambda: repo.settings
    app.dependency_overrides[get_repository] = lambda: repo
    app.dependency_overrides[get_current_user] = lambda: user_ref["user"]
    return TestClient(app)


def _clear_overrides() -> None:
    app.dependency_overrides.clear()


def test_csv_upload_validation_rejects_bad_files_and_flags_ambiguity() -> None:
    settings = Settings(demo_mode=True)
    repo = SpendWiseRepository(settings, use_memory=True)
    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    client = _make_auth_client(repo, {"user": user})
    try:
        # 1. Wrong extension
        r_ext = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/upload",
            files={"file": ("notes.txt", b"month,income\n2025-01,1000\n", "text/plain")},
        )
        assert r_ext.status_code == 400
        assert r_ext.json()["code"] == "INVALID_FILE_TYPE"

        # 2. Empty file
        r_empty = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/upload",
            files={"file": ("empty.csv", b"", "text/csv")},
        )
        assert r_empty.status_code == 400
        assert r_empty.json()["code"] == "EMPTY_FILE"

        # 3. Header-only (no rows)
        r_hdr = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/upload",
            files={"file": ("hdr.csv", b"month,income,expenses\n", "text/csv")},
        )
        assert r_hdr.status_code == 400
        assert r_hdr.json()["code"] == "NO_DATA_ROWS"

        # 4. Duplicate header
        r_dup = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/upload",
            files={"file": ("dup.csv", b"month,income,income\n2025-01,100,200\n", "text/csv")},
        )
        assert r_dup.status_code == 400
        assert r_dup.json()["code"] == "DUPLICATE_HEADER"

        # 5. Ambiguous column suggestion detection (two income synonyms)
        suggestions, ambig = suggest_column_mappings(["month", "income", "salary_income", "expenses"])
        assert "income" in ambig and "salary_income" in ambig
        assert any(s["csv_column"] == "expenses" and s["suggested_target"] == "monthly_expenses_inr" for s in suggestions)

        # 6. Formula injection neutralization on export helper
        assert sanitize_csv_export_cell("=CMD|'/C calc'!A0") == "'=CMD|'/C calc'!A0"
        assert sanitize_csv_export_cell("-1500.50") == "-1500.50"
    finally:
        _clear_overrides()


def test_mandatory_preprocessing_gate_blocks_unapproved_csv_and_enforces_audit_rules() -> None:
    settings = Settings(demo_mode=True)
    repo = SpendWiseRepository(settings, use_memory=True)
    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    client = _make_auth_client(repo, {"user": user})
    try:
        csv_text = (
            "period,income,expenses,essential_expenses,discretionary_expenses,savings\n"
            "2025-01,100000,40000,30000,10000,250000\n"
            "2025-02,102000,42000,31000,11000,\n"
            "2025-03,105000,-5000,32000,10000,275000\n"
        )
        up = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/upload",
            files={"file": ("family_budget.csv", csv_text.encode("utf-8"), "text/csv")},
        )
        assert up.status_code == 201
        sid = up.json()["session_id"]

        # Unapproved CSV cannot enter unified analysis OR forecast OR Ask AI
        r_blocked = client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/analysis-sessions/{sid}/analysis")
        assert r_blocked.status_code == 409
        assert r_blocked.json()["code"] == "PREPROCESSING_APPROVAL_REQUIRED"

        r_chat_blocked = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/chat/messages",
            json={"analysis_session_id": sid, "message": "What is my income?"},
        )
        assert r_chat_blocked.status_code == 409

        # Preprocess via model_evaluation
        mapping = {
            "period": "month",
            "income": "monthly_income_inr",
            "expenses": "monthly_expenses_inr",
            "essential_expenses": "essential_expenses_inr",
            "discretionary_expenses": "discretionary_expenses_inr",
            "savings": "savings_balance_inr",
        }
        prep = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/{sid}/preprocess",
            json={"column_mapping": mapping, "analysis_type": "comprehensive", "assume_shared_if_unmapped": True},
        )
        assert prep.status_code == 200
        prep_json = prep.json()
        assert prep_json["row_reconciliation"]["input_rows"] == 3
        assert prep_json["row_reconciliation"]["retained_rows"] == 3
        assert prep_json["row_reconciliation"]["needs_review_rows"] == 1  # negative expense row -5000
        assert prep_json["validation_errors"]["negative_amount"] == 1
        assert prep_json["missing_values_by_column"]["savings_balance_inr"] == 1
        assert prep_json["forecasting_supported"] is True

        # Raw uploaded CSV must remain byte-for-byte unchanged
        raw_path = Path(prep_json["source_metadata"]["raw_csv_path"])
        assert hashlib.sha256(raw_path.read_bytes()).hexdigest() == up.json()["sha256"]

        # Even after preprocessing, analysis remains blocked until user explicitly approves!
        r_still_blocked = client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/analysis-sessions/{sid}/analysis")
        assert r_still_blocked.status_code == 409

        # Approve & trigger unified analysis + Chronos-Bolt (fake manager)
        from app.ai_models.model_manager import get_ai_model_manager
        app.dependency_overrides[get_ai_model_manager] = lambda: _FakeModelManager(settings)
        app_res = client.post(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/analysis-sessions/{sid}/approve?activate=true&include_forecast=true")
        assert app_res.status_code == 200
        data = app_res.json()
        assert data["session"]["processing_status"] == "approved_and_analyzed"
        assert data["session"]["is_active"] is True
        assert data["stability_assessment"]["overall_score"] is not None
        assert data["forecast"]["status"] == "ok"
        assert len(data["forecast"]["income_forecast"]["forecast"]) == 12
    finally:
        if "sid" in locals():
            try:
                repo.delete_analysis_session(DEMO_HOUSEHOLD_ID, sid)
            except Exception:
                pass
        _clear_overrides()


def test_unified_engine_manual_vs_csv_parity_overlap_warning_and_chat_isolation() -> None:
    settings = Settings(demo_mode=True)
    repo = SpendWiseRepository(settings, use_memory=True)
    # Create two clean households under one owner to test exact parity between Manual and CSV
    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    client = _make_auth_client(repo, {"user": user})
    try:
        # 1. Create empty household for identical manual vs CSV inputs
        h_res = client.post("/api/v1/households", json={"name": "Parity Test Family", "currency": "INR"})
        assert h_res.status_code == 201
        hid = h_res.json()["id"]

        # Manual entries: 2025-11 & 2025-12 identical latest month values (income=100000, expenses=40000, goal=250000/500000)
        client.post(
            f"/api/v1/households/{hid}/transactions",
            json={"type": "income", "category": "Salary", "amount": 100000, "transaction_date": "2025-12-05", "description": "Salary"},
        )
        client.post(
            f"/api/v1/households/{hid}/transactions",
            json={"type": "expense", "category": "Groceries", "amount": 30000, "transaction_date": "2025-12-10", "description": "Food"},
        )
        client.post(
            f"/api/v1/households/{hid}/transactions",
            json={"type": "expense", "category": "Dining & Subscriptions", "amount": 10000, "transaction_date": "2025-12-12", "description": "Dining"},
        )
        client.post(
            f"/api/v1/households/{hid}/goals",
            json={"title": "Reserve", "category": "Emergency Fund", "target_amount": 500000, "current_amount": 250000, "target_date": "2028-12-31"},
        )

        manual_analysis = client.get(f"/api/v1/households/{hid}/analysis-sessions/manual:{hid}/analysis").json()

        # Equivalent CSV single-month upload overlapping 2025-12 (including explicit 0 loan EMI & 0 bills to match empty loans/bills)
        csv_text = (
            "month,monthly_income_inr,monthly_expenses_inr,essential_expenses_inr,discretionary_expenses_inr,savings_balance_inr,has_loan,monthly_emi_inr,recurring_bills_inr,goal_target_inr,goal_current_inr,overdue_bills_inr\n"
            "2025-12,100000,40000,30000,10000,250000,false,0,0,500000,250000,0\n"
        )
        up = client.post(
            f"/api/v1/households/{hid}/csv/upload",
            files={"file": ("dec_2025.csv", csv_text.encode("utf-8"), "text/csv")},
        )
        sid = up.json()["session_id"]
        client.post(
            f"/api/v1/households/{hid}/csv/{sid}/preprocess",
            json={
                "column_mapping": {c: c for c in csv_text.splitlines()[0].split(",")},
                "analysis_type": "cashflow_and_stability",
                "assume_shared_if_unmapped": True,
            },
        )
        csv_analysis = client.post(
            f"/api/v1/households/{hid}/analysis-sessions/{sid}/approve?activate=true&include_forecast=false"
        ).json()

        assert manual_analysis["stability_assessment"]["overall_score"] == csv_analysis["stability_assessment"]["overall_score"]
        assert manual_analysis["income_analysis"]["total_confirmed_income"] == csv_analysis["income_analysis"]["total_confirmed_income"] == 100000.0
        assert manual_analysis["expense_analysis"]["total_recorded_expenses"] == csv_analysis["expense_analysis"]["total_recorded_expenses"] == 40000.0
        # Overlapping month warning must appear WITHOUT double-counting or altering manual entries
        assert csv_analysis["session"]["overlapping_period_warning"] is not None
        assert len(client.get(f"/api/v1/households/{hid}/transactions").json()) == 3

        # Ask AI must answer using the newly activated CSV session and cite dec_2025.csv
        chat_res = client.post(
            f"/api/v1/households/{hid}/chat/messages",
            json={"message": "What is my total monthly income and financial stability score?"},
        )
        assert chat_res.status_code == 200
        assert "dec_2025.csv" in chat_res.json()["reply"]
        assert "100,000" in chat_res.json()["reply"]

        # Compare both sessions side-by-side
        cmp_res = client.get(f"/api/v1/households/{hid}/analysis-sessions/compare?session_ids=manual:{hid},{sid}")
        assert cmp_res.status_code == 200
        assert len(cmp_res.json()["compared_sessions"]) == 2

        # Deleting CSV session removes files & reverts active view back to manual without touching manual ledger
        del_res = client.delete(f"/api/v1/households/{hid}/analysis-sessions/{sid}")
        assert del_res.status_code == 204
        assert len(client.get(f"/api/v1/households/{hid}/transactions").json()) == 3
        sessions_after = client.get(f"/api/v1/households/{hid}/analysis-sessions").json()
        assert len(sessions_after) == 1 and sessions_after[0]["data_source"] == "manual"
    finally:
        _clear_overrides()


def test_financial_stability_handles_insufficient_and_risky_data_without_div_zero() -> None:
    empty_stab = compute_financial_stability(
        monthly_income=None,
        monthly_expenses=None,
        essential_expenses=None,
        monthly_emi=None,
        monthly_bills_commitments=None,
        monthly_surplus=None,
        savings_balance=None,
        overdue_bills_amount=None,
    )
    assert empty_stab.overall_score is None
    assert empty_stab.status == "insufficient_data"

    risky_stab = compute_financial_stability(
        monthly_income=0.0,
        monthly_expenses=30000.0,
        essential_expenses=28000.0,
        monthly_emi=10000.0,
        monthly_bills_commitments=5000.0,
        monthly_surplus=-30000.0,
        savings_balance=5000.0,
        overdue_bills_amount=4000.0,
        overdue_bills_count=1,
    )
    assert risky_stab.status == "needs_attention"
    assert risky_stab.overall_score is not None and risky_stab.overall_score < 50.0
    assert any(i.key == "savings_rate" and i.status == "insufficient_data" for i in risky_stab.indicators)


def test_security_viewer_and_non_owner_blocked_on_csv_and_analysis_sessions() -> None:
    settings = Settings(demo_mode=False, app_env="development")
    repo = SpendWiseRepository(settings, use_memory=True)
    org_user = UserContext(user_id="11111111-1111-1111-1111-111111111111", display_name="Organizer", is_demo_user=False)
    viewer_user = UserContext(user_id="22222222-2222-2222-2222-222222222222", display_name="Viewer", is_demo_user=False)
    outsider_user = UserContext(user_id="33333333-3333-3333-3333-333333333333", display_name="Outsider", is_demo_user=False)

    hh = repo.create_household(org_user.user_id, "Secure Household", {"name": "Secure Household"})
    hid = hh["id"]
    repo.insert_item(
        "household_members",
        {
            "household_id": hid,
            "user_id": viewer_user.user_id,
            "name": "Child Viewer",
            "relationship": "Child",
            "role": "viewer",
            "age_group": "child",
            "is_earner": False,
            "share_with_household": True,
            "status": "active",
        },
    )

    user_ref = {"user": org_user}
    client = _make_auth_client(repo, user_ref)
    try:
        csv_text = "month,income,expenses\n2025-01,80000,30000\n2025-02,82000,31000\n"
        up = client.post(
            f"/api/v1/households/{hid}/csv/upload",
            files={"file": ("org_only.csv", csv_text.encode("utf-8"), "text/csv")},
        )
        assert up.status_code == 201
        sid = up.json()["session_id"]

        # Switch to read-only viewer: uploads & deletions MUST fail with 403
        user_ref["user"] = viewer_user
        r_view_up = client.post(
            f"/api/v1/households/{hid}/csv/upload",
            files={"file": ("v.csv", csv_text.encode("utf-8"), "text/csv")},
        )
        assert r_view_up.status_code == 403
        r_view_del = client.delete(f"/api/v1/households/{hid}/analysis-sessions/{sid}")
        assert r_view_del.status_code == 403

        # Switch to outsider: completely blocked from listing or viewing sessions
        user_ref["user"] = outsider_user
        r_out_list = client.get(f"/api/v1/households/{hid}/analysis-sessions")
        assert r_out_list.status_code == 403
        r_out_analysis = client.get(f"/api/v1/households/{hid}/analysis-sessions/manual:{hid}/analysis")
        assert r_out_analysis.status_code == 403
    finally:
        if "sid" in locals():
            try:
                repo.delete_analysis_session(hid, sid)
            except Exception:
                pass
        _clear_overrides()


def test_gemini_active_session_tools_grounded_end_to_end() -> None:
    captured = {}

    class _FakeModels:
        def generate_content(self, model, contents, config):
            summary_fn = next(t for t in config.tools if t.__name__ == "get_household_financial_summary")
            stab_fn = next(t for t in config.tools if t.__name__ == "get_financial_stability_assessment")
            sum_out = summary_fn()
            stab_out = stab_fn()
            captured["sum"] = sum_out
            captured["stab"] = stab_out
            return SimpleNamespace(
                text=f"Confirmed income is INR {sum_out['cashflow']['confirmed_income']:,.0f} and stability score is {stab_out['overall_score']}/100."
            )

    settings = Settings(demo_mode=True, gemini_api_key="fake-gemini-key", gemini_model="gemini-3.5-flash-lite")
    repo = SpendWiseRepository(settings, use_memory=True)
    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    svc = ChatService(settings=settings, repo=repo, gemini_client_factory=lambda _k: SimpleNamespace(models=_FakeModels()))

    reply = svc.send_message(
        DEMO_HOUSEHOLD_ID,
        user,
        "Why is my financial stability assessment where it is and what SEBI advice applies?",
    )
    assert reply.gemini_active is True
    assert "get_household_financial_summary" in reply.tool_calls_used
    assert "get_financial_stability_assessment" in reply.tool_calls_used
    assert captured["sum"]["cashflow"]["confirmed_income"] == 160000.0
    assert captured["stab"]["overall_score"] is not None


def test_monthly_expense_history_tool_and_runtime_dir_outside_backend_reload_watch() -> None:
    settings = Settings(demo_mode=True)
    repo = SpendWiseRepository(settings, use_memory=True)
    backend_root = Path(__file__).resolve().parents[1]
    assert not repo._runtime_session_dir.resolve().is_relative_to(backend_root.resolve())

    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    client = _make_auth_client(repo, {"user": user})
    sid = None
    try:
        csv_text = (
            "month,monthly_income_inr,monthly_expenses_inr,essential_expenses_inr,discretionary_expenses_inr\n"
            "2025-07,90000,68000,50000,18000\n"
            "2025-08,91000,70000,52000,18000\n"
            "2025-09,92000,71500,53000,18500\n"
            "2025-10,93000,75000,54000,21000\n"
            "2025-11,94000,71000,52000,19000\n"
            "2025-12,95000,72000,52500,19500\n"
        )
        up = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/upload",
            files={"file": ("six_months.csv", csv_text.encode("utf-8"), "text/csv")},
        )
        assert up.status_code == 201
        sid = up.json()["session_id"]
        cols = up.json()["detected_columns"]
        client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/{sid}/preprocess",
            json={"column_mapping": {c: c for c in cols}, "analysis_type": "comprehensive", "assume_shared_if_unmapped": True},
        )
        client.post(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/analysis-sessions/{sid}/approve?activate=true&include_forecast=false")

        svc = ChatService(settings=settings, repo=repo)
        tools = {t.__name__: t for t in svc._build_tools_for_household(DEMO_HOUSEHOLD_ID, [], [], user=user, analysis_session_id=sid)}
        hist = tools["get_monthly_expense_history"](5)
        assert hist["available"] is True
        assert hist["returned_months_count"] == 5
        assert [m["month"] for m in hist["months"]] == ["2025-08", "2025-09", "2025-10", "2025-11", "2025-12"]
        assert hist["summary"]["highest_expense_month"] == {"month": "2025-10", "expenses": 75000.0}
        assert hist["summary"]["lowest_expense_month"] == {"month": "2025-08", "expenses": 70000.0}
        assert hist["summary"]["change_first_to_last_month"] == 2000.0
    finally:
        if sid:
            try:
                repo.delete_analysis_session(DEMO_HOUSEHOLD_ID, sid)
            except Exception:
                pass
        _clear_overrides()


def test_ask_ai_phase7_scenarios_with_5month_history_context_switch_and_auth() -> None:
    """Controlled in-memory tests covering Phase 7 scenarios (mocked Gemini client; zero remote DB access)."""
    from app.services.auth import get_current_user

    # Test 6: Unauthenticated request rejected cleanly when demo_mode=False
    import pytest
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc_info:
        get_current_user(authorization=None, settings=Settings(demo_mode=False, app_env="development"))
    assert exc_info.value.status_code == 401

    class _ControlledGeminiModels:
        def generate_content(self, model, contents, config):
            prompt_l = contents.lower()
            tools_map = {t.__name__: t for t in config.tools}
            if "hello" in prompt_l:
                return SimpleNamespace(text="Hello! I can analyze your active household ledger or uploaded CSV dataset, track 5-month trends, and review your financial stability.")
            if "5 months" in prompt_l:
                hist = tools_map["get_monthly_expense_history"](5)
                summ = tools_map["get_household_financial_summary"]()
                months_desc = ", ".join(f"{m['month']}: INR {m['expenses']:,.0f}" for m in hist["months"])
                return SimpleNamespace(
                    text=(
                        f"Active dataset {summ['session_name']} ({hist['period_range']}): {months_desc}. "
                        f"Highest: {hist['summary']['highest_expense_month']['month']}, Lowest: {hist['summary']['lowest_expense_month']['month']}, "
                        f"Trend: {hist['summary']['trend_direction']}."
                    )
                )
            if "fd interest rate" in prompt_l or "live" in prompt_l:
                src = tools_map["search_official_indian_sources"]("FD rate")
                return SimpleNamespace(text=f"Live rates are not connected; check official portals ({src['sources'][0]['url']}).")
            summ = tools_map["get_household_financial_summary"]()
            return SimpleNamespace(
                text=f"From {summ['session_name']}: income is INR {summ['cashflow']['confirmed_income']:,.0f}, expenses are INR {summ['cashflow']['recorded_expenses']:,.0f}."
            )

    settings = Settings(demo_mode=True, gemini_api_key="test-controlled-key", gemini_model="gemini-3.5-flash-lite")
    repo = SpendWiseRepository(settings, use_memory=True)
    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    client = _make_auth_client(repo, {"user": user})
    sid = None
    try:
        csv_text = (
            "month,monthly_income_inr,monthly_expenses_inr,essential_expenses_inr,discretionary_expenses_inr,savings_balance_inr\n"
            "2025-07,90000,68000,50000,18000,200000\n"
            "2025-08,91000,70734.67,52000,18734.67,205000\n"
            "2025-09,92000,71426.67,53000,18426.67,210000\n"
            "2025-10,93000,73512.00,54000,19512.00,212000\n"
            "2025-11,94000,70810.67,52500,18310.67,218000\n"
            "2025-12,91305.33,71912.67,53100,18812.67,225000\n"
        )
        up = client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/upload",
            files={"file": ("spendwise_ai_synthetic_5400.csv", csv_text.encode("utf-8"), "text/csv")},
        )
        sid = up.json()["session_id"]
        cols = up.json()["detected_columns"]
        client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/csv/{sid}/preprocess",
            json={"column_mapping": {c: c for c in cols}, "analysis_type": "comprehensive", "assume_shared_if_unmapped": True},
        )
        client.post(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/analysis-sessions/{sid}/approve?activate=true&include_forecast=false")

        svc = ChatService(
            settings=settings,
            repo=repo,
            gemini_client_factory=lambda _k: SimpleNamespace(models=_ControlledGeminiModels()),
        )

        # Test 1: Greeting / Beginner starter matches Rulebook R01 deterministically; outside topic uses Gemini Fallback R13
        r1 = svc.send_message(DEMO_HOUSEHOLD_ID, user, "Hello, what can you help me with?", analysis_session_id=sid)
        assert r1.gemini_active is False
        assert r1.decision_metadata is not None and "R01" in r1.decision_metadata.matched_rule_ids

        r1_gemini = svc.send_message(DEMO_HOUSEHOLD_ID, user, "Explain Indian municipal bonds", analysis_session_id=sid)
        assert r1_gemini.gemini_active is True
        assert r1_gemini.decision_metadata is not None and r1_gemini.decision_metadata.decision == "C"

        # Test 2: Monthly expense question (deterministic Rulebook R02)
        r2 = svc.send_message(DEMO_HOUSEHOLD_ID, user, "What is my total monthly expense?", analysis_session_id=sid)
        assert "71,913" in r2.reply and "spendwise_ai_synthetic_5400.csv" in r2.reply

        # Test 3: 5-month analysis (deterministic Rulebook R03)
        r3 = svc.send_message(DEMO_HOUSEHOLD_ID, user, "Tell me about my expenses for the last 5 months.", analysis_session_id=sid)
        assert "get_monthly_expense_history" in r3.tool_calls_used
        assert "2025-08" in r3.reply and "2025-12" in r3.reply and "Highest: 2025-10" in r3.reply

        # Test 4: Switch back to Manual Ledger & check context changed
        r4 = svc.send_message(DEMO_HOUSEHOLD_ID, user, "What is my total income?", analysis_session_id=f"manual:{DEMO_HOUSEHOLD_ID}")
        assert "160,000" in r4.reply and "Manual Household Ledger" in r4.reply

        # Test 5: Missing live data refused honestly (Decision E)
        r5 = svc.send_message(DEMO_HOUSEHOLD_ID, user, "What is the current live SBI FD interest rate?", analysis_session_id=sid)
        assert "not connected" in r5.reply.lower()
        assert r5.decision_metadata is not None and r5.decision_metadata.decision == "E"
    finally:
        if sid:
            try:
                repo.delete_analysis_session(DEMO_HOUSEHOLD_ID, sid)
            except Exception:
                pass
        _clear_overrides()
