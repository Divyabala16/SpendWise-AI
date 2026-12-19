"""Gemini AI chatbot & source-grounded retrieval service using Google's official `google-genai` SDK.

Safety and correctness guarantees:
- Enforces household membership BEFORE loading any context.
- Never asks the model to perform arithmetic (uses Python tool calls).
- Never lets the model directly mutate the database.
- Blocks/warns on Aadhaar, PAN, OTP, UPI PIN, card numbers, passwords, and guaranteed-return/scam signals.
- Attaches official source citations with publication/update dates and last-checked dates.
- Falls back cleanly to deterministic tool-grounded summaries when GEMINI_API_KEY is not configured.
"""

import hashlib
import logging
import re
from datetime import date
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

from app.ai_models.model_manager import AIModelManager, get_ai_model_manager
from app.ai_models.schemas import ForecastRequest
from app.config import Settings
from app.models.schemas import (
    AffordabilityRequest,
    ChatMessageResponse,
    EmiRequest,
    ProactiveSuggestion,
    RulebookDecisionMetadata,
    SourceCitation,
    UserContext,
)
from app.services.finance_calc import (
    calculate_emi_estimate,
    calculate_goal_commitments_summary,
    calculate_goal_plan,
    calculate_household_cashflow,
    evaluate_purchase_affordability,
)
from app.services.rag import search_approved_sources
from app.services.repository import SpendWiseRepository
from app.services.rulebook_config import RulebookUnavailableError
from app.services.rulebook_service import (
    GUARANTEED_RETURN_PATTERN,
    RulebookDecisionService,
)
from app.services.unified_analysis import manual_session_id, resolve_active_session_id, run_unified_session_analysis

logger = logging.getLogger(__name__)

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover
    genai = None  # type: ignore[assignment]
    types = None  # type: ignore[assignment]


SENSITIVE_INPUT_PATTERN = re.compile(
    r"\b(aadhaar|aadhar|pan card|pan number|upi pin|mpin|atm pin|cvv|otp|password|netbanking password)\b",
    re.IGNORECASE,
)

SCAM_SIGNAL_PATTERN = re.compile(
    r"(guaranteed\s+(high\s+)?return|double\s+money|risk[\s-]free\s+\d+%|advance\s+fee|urgent\s+kyc\s+link|unofficial\s+link)",
    re.IGNORECASE,
)

SYSTEM_INSTRUCTION = """You are SpendWise AI, a careful, plain-language family finance assistant for Indian households.

STRICT RULES:
1. NEVER perform arithmetic in your head. ALWAYS call the provided backend tools to read household numbers, goal plans, EMI estimates, affordability checks, or official sources.
2. NEVER ask the user for Aadhaar, PAN, passwords, OTPs, UPI PINs, full card numbers, or online banking credentials.
3. NEVER invent interest rates, bond yields, NAVs, tax rules, dates, or scheme eligibility approvals. If live rates or details are unavailable, state clearly that you cannot verify them or that the live source is not connected.
4. NEVER promise "high", "safe", or "assured" returns. Flag claims of guaranteed high returns, urgency, advance fees, or unofficial links as fraud warning signs (refer to RBI Sachet: https://sachet.rbi.org.in/).
5. NEVER recommend buying or selling specific stocks, bonds, or mutual funds. For personalized securities advice, direct the user to a SEBI-registered Investment Adviser (https://investor.sebi.gov.in/investment_advisor.html).
6. Keep responses concise, structured, and ask at most one small clarifying question at a time if missing data is required.
7. Explain how every calculation was reached (citing the formula or inputs from the tool output) and distinguish user-entered data from estimates.
8. When referencing schemes or investment education, include the official source URL, publication/update date, and last-checked date returned by the tool.
9. Whenever the user asks about historical monthly expenses, income, or spending trends across recent months (e.g., "last 5 months" or monthly comparison), call `get_monthly_expense_history` alongside `get_household_financial_summary`. Whenever the user asks for a **future** financial forecast, prediction, or projection (1-month, 6-month, 12-month, 24-month, or 5-year outlook), ALWAYS call `run_chronos_household_forecast` alongside `get_household_financial_summary` and `list_household_goals`. Whenever the user asks about financial stability, score, risks, or health, call `get_financial_stability_assessment` alongside `get_household_financial_summary`. Only call `analyze_financial_text_sentiment` when analyzing financial news or text sentiment.
10. Never ask the user to re-enter household transactions, bills, loans, EMIs, or goals already present in the database, and never ask about unrelated purchases (such as a car loan) unless the user specifically asked about buying one.
11. Only report a forecasting error if `run_chronos_household_forecast` returns `status != "ok"`. In forecasts and summaries, clearly separate: (A) Confirmed income minus recorded expenses (before EMIs/bills), (B) Available cash flow after active loan EMIs and unpaid bills, (C) Remaining cash after active savings goal monthly allocations, (D) Model-generated Chronos-Bolt estimates with uncertainty intervals (`lower_p10` to `upper_p90`), and (E) Estimated 5-year scenario values with assumptions and caveats (never guaranteed returns).
"""


FALLBACK_GEMINI_MODEL = "gemini-3.5-flash-lite"
PREFERRED_GEMINI_MODELS: Tuple[str, ...] = ("gemini-3.5-flash-lite", "gemini-3.5-flash")
_UNAVAILABLE_GEMINI_MODELS: Set[Tuple[str, str]] = set()


def _key_fingerprint(api_key: str) -> str:
    return hashlib.sha256(api_key.encode("utf-8")).hexdigest()[:12]


def clear_unavailable_gemini_models_cache() -> None:
    """Clear process cache of unavailable Gemini models (used by tests)."""
    _UNAVAILABLE_GEMINI_MODELS.clear()


def _mark_model_unavailable(api_key: str, model: str) -> None:
    _UNAVAILABLE_GEMINI_MODELS.add((_key_fingerprint(api_key), model))


def _candidate_gemini_models(api_key: str, primary_model: str) -> List[str]:
    """Return ordered Gemini models, skipping models already known unavailable for this key."""
    fp = _key_fingerprint(api_key)
    ordered: List[str] = []
    for candidate in (primary_model, *PREFERRED_GEMINI_MODELS):
        if candidate and candidate not in ordered:
            ordered.append(candidate)

    available = [m for m in ordered if (fp, m) not in _UNAVAILABLE_GEMINI_MODELS]
    return available or [m for m in PREFERRED_GEMINI_MODELS if (fp, m) not in _UNAVAILABLE_GEMINI_MODELS] or list(PREFERRED_GEMINI_MODELS)


def _sanitize_for_prompt(text: str) -> str:
    """Strip suspicious control characters while keeping user intent clear."""
    return text.replace("\x00", "").strip()[:2000]


def classify_gemini_error(exc: Exception) -> Tuple[str, str]:
    """Classify a Gemini SDK/HTTP exception without exposing secrets."""
    status_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
    msg = str(exc)
    lowered = msg.lower()

    if (
        status_code in (401, 403)
        or "api_key_invalid" in lowered
        or "api key not valid" in lowered
        or "permission_denied" in lowered
        or "unauthenticated" in lowered
    ):
        return (
            "invalid_credentials",
            "Gemini API credentials were rejected by the provider.",
        )

    if status_code == 404 or "not_found" in lowered or "is no longer available" in lowered:
        return (
            "model_unavailable",
            "Configured Gemini model is unavailable for this API key.",
        )

    if status_code in (429, 503) or "unavailable" in lowered or "resource_exhausted" in lowered:
        return (
            "service_unavailable",
            "Gemini API is temporarily overloaded or rate-limited.",
        )

    if isinstance(exc, (OSError, TimeoutError)) or any(
        token in lowered for token in ("connect", "timeout", "dns", "network", "name resolution", "ssl")
    ):
        return (
            "network_error",
            "Network error while contacting Gemini API.",
        )

    return ("api_error", "Gemini API request failed.")


def verify_gemini_configuration(
    settings: Settings,
    gemini_client_factory: Optional[Callable[[str], Any]] = None,
) -> Dict[str, Any]:
    """Verify Gemini configuration, client initialization, and safe live connectivity."""
    configured_model = settings.normalized_gemini_model
    if not settings.is_gemini_configured:
        return {
            "configured": False,
            "client_initialized": False,
            "status": "missing_credentials",
            "configured_model": configured_model,
            "working_model": None,
            "message": "GEMINI_API_KEY is missing or still set to a placeholder.",
        }

    if genai is None and gemini_client_factory is None:
        return {
            "configured": True,
            "client_initialized": False,
            "status": "sdk_unavailable",
            "configured_model": configured_model,
            "working_model": None,
            "message": "google-genai SDK is not installed.",
        }

    try:
        api_key = settings.normalized_gemini_api_key
        client = gemini_client_factory(api_key) if gemini_client_factory else genai.Client(api_key=api_key)
    except Exception as exc:
        err_kind, err_msg = classify_gemini_error(exc)
        return {
            "configured": True,
            "client_initialized": False,
            "status": err_kind,
            "configured_model": configured_model,
            "working_model": None,
            "message": err_msg,
        }

    candidates = _candidate_gemini_models(api_key, configured_model)
    last_kind = "api_error"
    last_msg = "Gemini API request failed."
    for idx, model_name in enumerate(candidates):
        try:
            resp = client.models.generate_content(model=model_name, contents="Reply with OK")
            text = (getattr(resp, "text", None) or "").strip()
            if text:
                if model_name == configured_model and idx == 0:
                    return {
                        "configured": True,
                        "client_initialized": True,
                        "status": "success",
                        "configured_model": configured_model,
                        "working_model": model_name,
                        "message": "Gemini API request succeeded.",
                    }
                return {
                    "configured": True,
                    "client_initialized": True,
                    "status": "fallback_model_success",
                    "configured_model": configured_model,
                    "working_model": model_name,
                    "message": (
                        f"Configured model '{configured_model}' is unavailable for this key; "
                        f"verified live request with '{model_name}'."
                    ),
                }
            last_kind = "empty_response"
            last_msg = "Gemini API returned an empty response."
        except Exception as exc:
            err_kind, err_msg = classify_gemini_error(exc)
            last_kind, last_msg = err_kind, err_msg
            if err_kind == "model_unavailable":
                _mark_model_unavailable(api_key, model_name)
                continue
            if err_kind == "service_unavailable":
                continue
            break

    return {
        "configured": True,
        "client_initialized": True,
        "status": last_kind,
        "configured_model": configured_model,
        "working_model": None,
        "message": last_msg,
    }


class ChatService:
    def __init__(
        self,
        settings: Settings,
        repo: SpendWiseRepository,
        gemini_client_factory: Optional[Callable[[str], Any]] = None,
    ):
        self.settings = settings
        self.repo = repo
        self._gemini_client_factory = gemini_client_factory

    def _build_tools_for_household(
        self,
        household_id: str,
        citations_collector: List[SourceCitation],
        tools_used: List[str],
        user: Optional[UserContext] = None,
        analysis_session_id: Optional[str] = None,
    ) -> List[Callable[..., Dict[str, Any]]]:
        """Build read-only & deterministic calculator Python tools bound to an authorized household and active session."""
        effective_user = user or UserContext(user_id="tool-context", display_name="Household User", is_demo_user=True)
        resolved_analysis_id = resolve_active_session_id(household_id, analysis_session_id, effective_user, self.repo)

        def _get_active_unified() -> Any:
            return run_unified_session_analysis(
                household_id=household_id,
                session_id=resolved_analysis_id,
                user=effective_user,
                repo=self.repo,
                include_forecast=False,
            )

        def get_household_financial_summary() -> Dict[str, Any]:
            """Get the active session's verified monthly income, expenses, loan EMIs, bills, savings goals, category breakdown, and cash flow."""
            tools_used.append("get_household_financial_summary")
            unified = _get_active_unified()
            if unified.session.data_source == "csv_upload":
                cf = unified.summary_compatible.cashflow
                return {
                    "data_source": "csv_upload",
                    "session_id": unified.session.session_id,
                    "session_name": unified.session.session_name,
                    "analysis_period": unified.session.analysis_period,
                    "data_quality_status": unified.session.data_quality_status,
                    "has_transactions": True,
                    "cashflow": cf,
                    "income_analysis": unified.income_analysis,
                    "expense_analysis": unified.expense_analysis,
                    "savings_analysis": unified.savings_analysis,
                    "loan_analysis": unified.loan_analysis,
                    "bills_analysis": unified.bills_analysis,
                    "iou_analysis": unified.iou_analysis,
                    "goal_analysis": unified.goal_analysis,
                    "goals_summary": {
                        "active_goals": unified.goal_analysis,
                    },
                    "monthly_trends_available": unified.monthly_trends,
                    "stability_summary": {
                        "overall_score": unified.stability_assessment.overall_score,
                        "status": unified.stability_assessment.status,
                    },
                    "verified_breakdown": {
                        "A_income_minus_recorded_expenses": cf.get("available_after_expenses"),
                        "B_available_after_commitments": cf.get("available_balance"),
                    },
                    "calculation_warnings": unified.calculation_warnings,
                    "note": "Values come strictly from the approved preprocessed CSV dataset (quarantined and private rows excluded).",
                }

            members = self.repo.list_items("household_members", household_id)
            members_by_id = {m["id"]: m for m in members}
            transactions = self.repo.list_items("transactions", household_id)
            bills = self.repo.list_items("bills", household_id)
            loans = self.repo.list_items("loans", household_id)
            ious = self.repo.list_items("ious", household_id)
            goals = self.repo.list_items("goals", household_id)
            cashflow = calculate_household_cashflow(transactions, bills, loans, members_by_id)
            goals_summary = calculate_goal_commitments_summary(goals, cashflow)
            active_loans = [
                {
                    "lender_name": l.get("lender_name"),
                    "loan_type": l.get("loan_type"),
                    "emi_amount": float(l.get("emi_amount", 0.0)),
                    "remaining_months": l.get("remaining_months"),
                }
                for l in loans
                if l.get("status", "active") == "active"
            ]
            return {
                "data_source": "manual",
                "session_id": unified.session.session_id,
                "session_name": unified.session.session_name,
                "has_transactions": len(transactions) > 0,
                "transaction_count": len(transactions),
                "active_loans_count": len(active_loans),
                "active_loans": active_loans,
                "unpaid_bills_count": len([b for b in bills if b.get("status") != "paid"]),
                "unsettled_ious_count": len([i for i in ious if not i.get("is_settled")]),
                "cashflow": cashflow,
                "goals_summary": goals_summary,
                "monthly_trends_available": unified.monthly_trends,
                "stability_summary": {
                    "overall_score": unified.stability_assessment.overall_score,
                    "status": unified.stability_assessment.status,
                },
                "verified_breakdown": {
                    "A_income_minus_recorded_expenses": cashflow["available_after_expenses"],
                    "B_available_after_commitments": cashflow["available_balance"],
                    "C_remaining_cash_after_goals": goals_summary["remaining_cash_after_goals"],
                },
                "note": "Private member entries are excluded automatically from shared household totals.",
            }

        def get_financial_stability_assessment() -> Dict[str, Any]:
            """Get the deterministic backend financial stability score, status, indicator formulas, risks, and positive observations for the active dataset."""
            tools_used.append("get_financial_stability_assessment")
            unified = _get_active_unified()
            return {
                "session_name": unified.session.session_name,
                "data_source": unified.session.data_source,
                **unified.stability_assessment.model_dump(),
            }

        def get_monthly_expense_history(months_count: int = 5) -> Dict[str, Any]:
            """Get the latest chronological monthly expenses, essential/discretionary split, income, surplus, highest/lowest months, and trend from the active dataset."""
            tools_used.append("get_monthly_expense_history")
            unified = _get_active_unified()
            trends = list(unified.monthly_trends or [])
            requested = max(1, min(24, int(months_count or 5)))
            window = trends[-requested:] if trends else []
            if not window:
                return {
                    "session_name": unified.session.session_name,
                    "data_source": unified.session.data_source,
                    "available": False,
                    "message": "No monthly financial periods are recorded in the active session.",
                    "months": [],
                }

            exp_values = [float(item.get("expenses") or 0.0) for item in window]
            total_exp = round(sum(exp_values), 2)
            avg_exp = round(total_exp / len(window), 2)
            highest = max(window, key=lambda item: float(item.get("expenses") or 0.0))
            lowest = min(window, key=lambda item: float(item.get("expenses") or 0.0))
            first_exp = float(window[0].get("expenses") or 0.0)
            last_exp = float(window[-1].get("expenses") or 0.0)
            delta = round(last_exp - first_exp, 2)
            trend_direction = "increased" if delta > 0 else ("decreased" if delta < 0 else "unchanged")

            return {
                "session_name": unified.session.session_name,
                "data_source": unified.session.data_source,
                "available": True,
                "requested_months": requested,
                "returned_months_count": len(window),
                "total_available_months_in_dataset": len(trends),
                "period_range": f"{window[0]['month']} to {window[-1]['month']}" if len(window) > 1 else window[0]["month"],
                "months": window,
                "summary": {
                    "total_expenses": total_exp,
                    "average_monthly_expenses": avg_exp,
                    "highest_expense_month": {"month": highest["month"], "expenses": highest["expenses"]},
                    "lowest_expense_month": {"month": lowest["month"], "expenses": lowest["expenses"]},
                    "change_first_to_last_month": delta,
                    "trend_direction": trend_direction,
                },
                "note": "Calculated strictly in Python using actual monthly dates present in the active approved dataset.",
            }

        def list_household_goals() -> Dict[str, Any]:
            """List savings goals and goal progress for the active session."""
            tools_used.append("list_household_goals")
            unified = _get_active_unified()
            if unified.session.data_source == "csv_upload":
                return {
                    "data_source": "csv_upload",
                    "goal_analysis": unified.goal_analysis,
                    "goals": unified.summary_compatible.goals_overview.get("items", []),
                    "count": unified.summary_compatible.goals_overview.get("total_goals", 0),
                }
            goals = self.repo.list_items("goals", household_id)
            items = []
            for g in goals:
                plan = calculate_goal_plan(
                    float(g["target_amount"]),
                    float(g["current_amount"]),
                    date.fromisoformat(str(g["target_date"])[:10]),
                )
                items.append(
                    {
                        "title": g["title"],
                        "category": g["category"],
                        "current_amount": float(g["current_amount"]),
                        "target_amount": float(g["target_amount"]),
                        "target_date": str(g["target_date"]),
                        "progress_percent": plan.progress_percent,
                        "amount_remaining": plan.amount_remaining,
                        "estimated_monthly_saving_needed": plan.estimated_monthly_saving_needed,
                    }
                )
            return {"goals": items, "count": len(items)}

        def run_emi_estimate(
            principal_inr: float,
            annual_interest_rate_pct: float,
            tenure_months: int,
            monthly_saving_capacity_inr: Optional[float] = None,
        ) -> Dict[str, Any]:
            """Calculate deterministic reducing-balance EMI, total interest, and optional save-first comparison."""
            tools_used.append("run_emi_estimate")
            res = calculate_emi_estimate(
                EmiRequest(
                    principal=max(1.0, principal_inr),
                    annual_interest_rate=max(0.0, min(60.0, annual_interest_rate_pct)),
                    tenure_months=max(1, min(600, tenure_months)),
                    monthly_saving_capacity=monthly_saving_capacity_inr if monthly_saving_capacity_inr and monthly_saving_capacity_inr > 0 else None,
                )
            )
            return res.model_dump()

        def check_purchase_affordability(
            item_name: str,
            purchase_price_inr: float,
            upfront_cash_available_inr: float,
            safety_buffer_months: float = 1.0,
            planned_monthly_goal_contribution_inr: float = 0.0,
        ) -> Dict[str, Any]:
            """Evaluate whether a planned purchase fits the household's cash and surplus after commitments."""
            tools_used.append("check_purchase_affordability")
            members = {m["id"]: m for m in self.repo.list_items("household_members", household_id)}
            cashflow = calculate_household_cashflow(
                self.repo.list_items("transactions", household_id),
                self.repo.list_items("bills", household_id),
                self.repo.list_items("loans", household_id),
                members,
            )
            res = evaluate_purchase_affordability(
                AffordabilityRequest(
                    item_name=item_name,
                    purchase_price=max(1.0, purchase_price_inr),
                    upfront_cash_available=max(0.0, upfront_cash_available_inr),
                    safety_buffer_months=max(0.0, min(24.0, safety_buffer_months)),
                    planned_monthly_goal_contribution=max(0.0, planned_monthly_goal_contribution_inr),
                ),
                cashflow,
            )
            return res.model_dump()

        def search_official_indian_sources(query: str) -> Dict[str, Any]:
            """Retrieve verified official Indian sources (SEBI, RBI, myScheme, India Post, AMFI, NHA, DICGC) with URLs and check dates."""
            tools_used.append("search_official_indian_sources")
            sources = search_approved_sources(query, limit=4)
            seen = {c.slug for c in citations_collector}
            for s in sources:
                if s.slug not in seen:
                    citations_collector.append(s)
                    seen.add(s.slug)
            return {
                "sources": [s.model_dump() for s in sources],
                "live_rate_status": "Live rates/yields/NAVs are not connected; refer directly to the official URLs above.",
            }

        def run_chronos_household_forecast(
            horizon_months: int = 12,
            include_five_year_projection: bool = True,
        ) -> Dict[str, Any]:
            """Run Amazon Chronos-Bolt multi-month forecast (1-24m) and 5-year outlook on the active dataset/session."""
            tools_used.append("run_chronos_household_forecast")
            try:
                safe_horizon = max(1, min(60, int(horizon_months or 12)))
                unified_fc = run_unified_session_analysis(
                    household_id=household_id,
                    session_id=resolved_analysis_id,
                    user=effective_user,
                    repo=self.repo,
                    include_forecast=True,
                    horizon_months=safe_horizon,
                )
                payload = unified_fc.forecast or {"status": "insufficient_data"}
                payload["session_name"] = unified_fc.session.session_name
                payload["data_source"] = unified_fc.session.data_source
                payload["summary_highlights"] = {
                    "status": payload.get("status"),
                    "requested_horizon_months": safe_horizon,
                    "chronos_horizon_months": payload.get("horizon_months"),
                    "historical_months_count": payload.get("historical_months_count"),
                }
                return payload
            except Exception as exc:
                logger.exception("run_chronos_household_forecast tool failed for household %s", household_id)
                return {
                    "status": "error",
                    "error": f"Forecasting tool failed: {exc}",
                    "note": "Explain the limitation calmly using verified backend summary figures instead of guessing.",
                }

        def analyze_financial_text_sentiment(text: str) -> Dict[str, Any]:
            """Analyze financial text sentiment using pretrained FinBERT without forecasting prices."""
            tools_used.append("analyze_financial_text_sentiment")
            manager: AIModelManager = get_ai_model_manager()
            return manager.get_nlp_service().analyze_sentiment(text).model_dump()

        return [
            get_household_financial_summary,
            get_monthly_expense_history,
            get_financial_stability_assessment,
            list_household_goals,
            run_emi_estimate,
            check_purchase_affordability,
            search_official_indian_sources,
            run_chronos_household_forecast,
            analyze_financial_text_sentiment,
        ]

    def _deterministic_fallback_reply(
        self,
        household_id: str,
        user: UserContext,
        analysis_session_id: Optional[str],
        message: str,
        citations: List[SourceCitation],
        tools_used: List[str],
        key_configured: bool = False,
    ) -> str:
        """Provide an accurate, transparent deterministic fallback summary bound to the active analysis session."""
        unified = run_unified_session_analysis(
            household_id=household_id,
            session_id=analysis_session_id,
            user=user,
            repo=self.repo,
            include_forecast=False,
        )
        cashflow = unified.summary_compatible.cashflow
        tools_used.append("get_household_financial_summary")
        tools_used.append("get_financial_stability_assessment")

        found_sources = search_approved_sources(message, limit=3)
        citations.extend(found_sources)
        tools_used.append("search_official_indian_sources")

        mode_note = (
            "This fallback summary was generated deterministically from your active verified analysis session and official references."
            if key_configured
            else "Gemini AI key is not configured on the backend, so I am answering using deterministic backend summaries and official references."
        )

        if unified.session.data_source == "manual":
            transactions = self.repo.list_items("transactions", household_id)
            bills = self.repo.list_items("bills", household_id)
            loans = self.repo.list_items("loans", household_id)
            goals = self.repo.list_items("goals", household_id)
            if not transactions and not goals and not loans and not bills:
                return (
                    "Your household currently has no recorded transactions, bills, loans, or savings goals yet, so I cannot "
                    "calculate your cash flow or affordability without your numbers.\n\n"
                    "To get started, add your monthly income and regular expenses in the **Money** tab (or upload a CSV dataset). "
                    f"Note: {mode_note}"
                )

        stab = unified.stability_assessment
        stab_str = (
            f"Financial stability score: **{stab.overall_score}/100 ({stab.status})**."
            if stab.overall_score is not None
            else "Financial stability status: **insufficient data**."
        )
        parts: List[str] = [
            f"Active Session: **{unified.session.session_name}** (`{unified.session.data_source}`, period: {unified.session.analysis_period or 'N/A'}).\n\n"
            f"Confirmed monthly income is **INR {cashflow['confirmed_income']:,.0f}**, recorded expenses are "
            f"**INR {cashflow['recorded_expenses']:,.0f}**, and monthly commitments are **INR {cashflow['total_commitments']:,.0f}**, "
            f"leaving **INR {cashflow['available_balance']:,.0f}** available. {stab_str}",
            f"Calculation formula: `{cashflow['formula']}`.",
        ]

        q_lower = message.lower()
        if "goal" in q_lower or "save" in q_lower or "saving" in q_lower:
            goal_items = unified.summary_compatible.goals_overview.get("items", [])
            if goal_items:
                g0 = goal_items[0]
                parts.append(
                    f"Your tracked goal **{g0['title']}** is at **{g0['progress_percent']}%** "
                    f"(INR {float(g0['current_amount']):,.0f} of INR {float(g0['target_amount']):,.0f})."
                )
            else:
                parts.append("No active savings goals are recorded in this dataset/session.")

        if any(word in q_lower for word in ["invest", "bond", "mutual", "fd", "gold", "rate", "yield", "stock"]):
            parts.append(
                "Note on rates & investments: Live interest rates, bond yields, and NAVs are not connected, so I cannot verify "
                "current market rates. Under SEBI guidance, investment choices depend on goals, time horizon, and risk appetite, "
                "and returns are not guaranteed. For personalized securities advice, please consult a SEBI-registered Investment Adviser."
            )

        if any(word in q_lower for word in ["scheme", "benefit", "subsidy", "ayushman", "sukanya", "senior"]):
            parts.append(
                "Official scheme eligibility depends on verified criteria (such as age, state rules, and official household documentation). "
                "Please review the official sources attached below and verify eligibility directly on the government portal."
            )

        if key_configured:
            parts.append(
                "_(This deterministic fallback summary was generated from your verified session data and official sources because Gemini AI could not complete the reply.)_"
            )
        else:
            parts.append(
                "_(Gemini AI key is not configured on the backend; this reply was generated deterministically from your verified session data and official sources.)_"
            )
        return "\n\n".join(parts)

    def send_message(
        self,
        household_id: str,
        user: UserContext,
        message: str,
        session_id: Optional[str] = None,
        analysis_session_id: Optional[str] = None,
    ) -> ChatMessageResponse:
        """Process a user chat message safely bound to the active analysis session."""
        resolved_analysis_id = resolve_active_session_id(household_id, analysis_session_id, user, self.repo)
        # Verify up front that an unapproved CSV session cannot enter Ask AI context
        run_unified_session_analysis(
            household_id=household_id,
            session_id=resolved_analysis_id,
            user=user,
            repo=self.repo,
            include_forecast=False,
        )
        clean_message = _sanitize_for_prompt(message)
        safety_notices: List[str] = []

        if SENSITIVE_INPUT_PATTERN.search(clean_message):
            safety_notices.append(
                "Security reminder: Never share Aadhaar, PAN, OTPs, UPI PINs, card CVVs, or banking passwords in SpendWise AI."
            )
            # Redact possible numeric sequences if user pasted sensitive IDs
            clean_for_storage = "[Sensitive credential/ID reference redacted for your safety]"
        else:
            clean_for_storage = clean_message

        if SCAM_SIGNAL_PATTERN.search(clean_message):
            safety_notices.append(
                "Fraud warning sign detected: Claims of guaranteed high returns, urgent KYC links, or advance fees are common warning signs. Verify entities on RBI Sachet (https://sachet.rbi.org.in/)."
            )

        # Resolve or create chat session
        if not session_id:
            session_row = self.repo.insert_item(
                "chat_sessions",
                {
                    "household_id": household_id,
                    "user_id": user.user_id,
                    "title": clean_for_storage[:60] or "Household Finance Assistant",
                },
            )
            session_id = session_row["id"]

        user_msg_row = self.repo.insert_item(
            "chat_messages",
            {
                "session_id": session_id,
                "household_id": household_id,
                "role": "user",
                "content": clean_for_storage,
                "tool_calls": [],
                "citations": [],
            },
        )

        citations: List[SourceCitation] = []
        tools_used: List[str] = []
        gemini_active = False
        model_used: Optional[str] = None
        proactive_suggestions: List[ProactiveSuggestion] = []
        decision_meta: Optional[RulebookDecisionMetadata] = None

        try:
            rulebook_engine = RulebookDecisionService(self.settings, self.repo)
            rb_result = rulebook_engine.evaluate(
                household_id=household_id,
                user=user,
                message=clean_message,
                chat_session_id=session_id,
                analysis_session_id=resolved_analysis_id,
            )
        except RulebookUnavailableError as rb_exc:
            logger.warning("SpendWise chatbot rulebook unavailable: %s", rb_exc)
            safety_notices.append(
                "Rulebook verification could not run because the configured SpendWise rulebook file is missing or unreadable."
            )
            decision_meta = RulebookDecisionMetadata(
                rulebook_version="unavailable",
                matched_rule_ids=[],
                decision="E",
                decision_code="RULEBOOK_UNAVAILABLE",
                action_label="SAFE_FAILURE",
                gemini_fallback_used=False,
                source_verification_used=False,
                safety_blocked=False,
            )
            reply_text = (
                "I cannot complete a verified financial rulebook check right now because the chatbot rulebook configuration "
                "is unavailable on the server. Please verify that `SpendWise_AI_Financial_Chatbot_Rulebook.pdf` and `rulebook_v1.json` are present."
            )
            rb_result = None

        if rb_result is not None:
            for notice in rb_result.safety_notices:
                if notice not in safety_notices:
                    safety_notices.append(notice)
            citations.extend(rb_result.citations)
            tools_used.extend(rb_result.tool_calls_used)
            proactive_suggestions = list(rb_result.proactive_suggestions)
            decision_meta = rb_result.decision_metadata

            if rb_result.handled:
                reply_text = rb_result.reply
            elif self.settings.is_gemini_configured and (genai is not None or self._gemini_client_factory is not None):
                api_key = self.settings.normalized_gemini_api_key
                primary_model = self.settings.normalized_gemini_model
                reply_text = ""
                last_error_kind: Optional[str] = None
                try:
                    client = (
                        self._gemini_client_factory(api_key)
                        if self._gemini_client_factory
                        else genai.Client(api_key=api_key)
                    )
                    if rb_result.use_google_search_grounding and types is not None and hasattr(types, "GoogleSearch"):
                        tools = [types.Tool(google_search=types.GoogleSearch())]
                        gemini_prompt = (
                            "Answer this general public Indian financial question accurately in simple language without "
                            "assuming any personal data or promising returns. Cite official portals:\n\n"
                            f"{clean_message}"
                        )
                    else:
                        tools = self._build_tools_for_household(
                            household_id,
                            citations,
                            tools_used,
                            user=user,
                            analysis_session_id=resolved_analysis_id,
                        )
                        if rb_result.decision_metadata.decision == "B" and rb_result.partial_rule_summary:
                            gemini_prompt = (
                                f"User question: {clean_message}\n\n"
                                "Verified Rulebook summary already computed (do not contradict or invent numbers; "
                                "use tools only if additional verified details or official sources are needed):\n"
                                f"{rb_result.partial_rule_summary}"
                            )
                        else:
                            gemini_prompt = clean_message

                    config = (
                        types.GenerateContentConfig(
                            system_instruction=SYSTEM_INSTRUCTION,
                            tools=tools,
                            temperature=0.2,
                        )
                        if types is not None
                        else None
                    )
                    for candidate_model in _candidate_gemini_models(api_key, primary_model):
                        try:
                            response = client.models.generate_content(
                                model=candidate_model,
                                contents=gemini_prompt,
                                config=config,
                            )
                            candidate_text = (getattr(response, "text", None) or "").strip()
                            if candidate_text:
                                if GUARANTEED_RETURN_PATTERN.search(candidate_text):
                                    safety_notices.append(
                                        "Caution: Financial returns depend on market conditions and are never guaranteed."
                                    )
                                    candidate_text = (
                                        f"{candidate_text}\n\n"
                                        "*Note: No market-linked investment return is guaranteed. Verify guidance with a SEBI-registered adviser.*"
                                    )
                                if rb_result.use_google_search_grounding:
                                    cands = getattr(response, "candidates", None) or []
                                    gm = getattr(cands[0], "grounding_metadata", None) if cands else None
                                    has_grounded = bool(
                                        gm
                                        and (
                                            getattr(gm, "grounding_chunks", None)
                                            or getattr(gm, "web_search_queries", None)
                                        )
                                    )
                                    if not has_grounded and decision_meta is not None:
                                        decision_meta.decision = "E"
                                        decision_meta.decision_code = "SEARCH_UNAVAILABLE"
                                        decision_meta.source_verification_used = False
                                        candidate_text = (
                                            f"{candidate_text}\n\n"
                                            "*Live search verification could not be confirmed for this reply; verify current rates directly on official portals.*"
                                        )
                                reply_text = candidate_text
                                gemini_active = True
                                model_used = candidate_model
                                last_error_kind = None
                                break
                            last_error_kind = "empty_response"
                        except Exception as model_exc:
                            err_kind, _ = classify_gemini_error(model_exc)
                            last_error_kind = err_kind
                            if err_kind == "model_unavailable":
                                _mark_model_unavailable(api_key, candidate_model)
                                continue
                            if err_kind == "service_unavailable":
                                continue
                            break
                except Exception as client_exc:
                    last_error_kind, _ = classify_gemini_error(client_exc)

                if not gemini_active:
                    if decision_meta is not None:
                        decision_meta.gemini_fallback_used = False
                        decision_meta.source_verification_used = False
                    if rb_result.partial_rule_summary:
                        extra_sources = search_approved_sources(clean_message, limit=3)
                        seen_c = {c.slug for c in citations}
                        for src in extra_sources:
                            if src.slug not in seen_c:
                                citations.append(src)
                                seen_c.add(src.slug)
                        if "search_official_indian_sources" not in tools_used:
                            tools_used.append("search_official_indian_sources")
                        reply_text = (
                            f"{rb_result.partial_rule_summary}\n\n"
                            "_(Note: External AI phrasing could not complete right now, so verified SpendWise calculations and official source links are shown above.)_"
                        )
                    else:
                        reply_text = self._deterministic_fallback_reply(
                            household_id, user, resolved_analysis_id, clean_message, citations, tools_used, key_configured=True
                        )
                    if last_error_kind == "invalid_credentials":
                        safety_notices.append("Gemini API credentials were rejected; deterministic backend summary shown instead.")
                    elif last_error_kind == "network_error":
                        safety_notices.append("Network error reaching Gemini API; deterministic backend summary shown instead.")
                    elif last_error_kind == "service_unavailable":
                        safety_notices.append("Gemini API is temporarily overloaded or rate-limited; deterministic backend summary shown instead.")
                    else:
                        safety_notices.append("Gemini API could not be reached right now; deterministic backend summary shown instead.")
            else:
                if decision_meta is not None:
                    decision_meta.gemini_fallback_used = False
                    decision_meta.source_verification_used = False
                if rb_result.partial_rule_summary:
                    extra_sources = search_approved_sources(clean_message, limit=3)
                    seen_c = {c.slug for c in citations}
                    for src in extra_sources:
                        if src.slug not in seen_c:
                            citations.append(src)
                            seen_c.add(src.slug)
                    if "search_official_indian_sources" not in tools_used:
                        tools_used.append("search_official_indian_sources")
                    reply_text = (
                        f"{rb_result.partial_rule_summary}\n\n"
                        "_(Gemini AI is not configured on the backend; verified SpendWise rulebook outputs and official references are shown above.)_"
                    )
                else:
                    reply_text = self._deterministic_fallback_reply(
                        household_id, user, resolved_analysis_id, clean_message, citations, tools_used, key_configured=False
                    )

        # Deduplicate citations and tool names cleanly
        dedup_citations: List[SourceCitation] = []
        seen_slugs: Set[str] = set()
        for c in citations:
            if c.slug not in seen_slugs:
                dedup_citations.append(c)
                seen_slugs.add(c.slug)
        citations = dedup_citations
        tools_used = list(dict.fromkeys(tools_used))

        if decision_meta is not None:
            logger.info(
                "SpendWise rulebook decision: version=%s rules=%s decision=%s(%s) gemini_fallback=%s source_verified=%s safety_blocked=%s",
                decision_meta.rulebook_version,
                ",".join(decision_meta.matched_rule_ids) or "none",
                decision_meta.decision,
                decision_meta.decision_code,
                decision_meta.gemini_fallback_used,
                decision_meta.source_verification_used,
                decision_meta.safety_blocked,
            )

        if safety_notices:
            notice_prefix = " ".join(safety_notices)
            if notice_prefix not in reply_text:
                reply_text = f"{notice_prefix}\n\n{reply_text}"

        assistant_msg_row = self.repo.insert_item(
            "chat_messages",
            {
                "session_id": session_id,
                "household_id": household_id,
                "role": "assistant",
                "content": reply_text,
                "tool_calls": tools_used,
                "citations": [c.model_dump() for c in citations],
            },
        )

        return ChatMessageResponse(
            session_id=session_id,
            analysis_session_id=resolved_analysis_id,
            user_message_id=user_msg_row["id"],
            assistant_message_id=assistant_msg_row["id"],
            reply=reply_text,
            citations=citations,
            tool_calls_used=tools_used,
            gemini_active=gemini_active,
            model_used=model_used,
            safety_notices=safety_notices,
            decision_metadata=decision_meta,
            proactive_suggestions=proactive_suggestions,
        )
