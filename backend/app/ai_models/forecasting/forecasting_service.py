"""Household financial forecasting service powered by Amazon Chronos-Bolt."""

from __future__ import annotations

import logging
import math
from collections import defaultdict
from datetime import date
from typing import Any, Dict, List, Optional, Tuple

from app.ai_models.forecasting.chronos_model import ChronosBoltModel
from app.ai_models.schemas import (
    FiveYearProjectionResult,
    FiveYearYearPoint,
    ForecastPoint,
    ForecastRequest,
    ForecastResponse,
    MetricForecast,
)
from app.config import Settings
from app.services.finance_calc import calculate_goal_commitments_summary, calculate_household_cashflow
from app.services.repository import SpendWiseRepository

logger = logging.getLogger(__name__)

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover
    genai = None  # type: ignore[assignment]
    types = None  # type: ignore[assignment]


MAX_CHRONOS_HORIZON_MONTHS = 24


def _next_month_labels(last_ym: str, count: int) -> List[str]:
    """Generate consecutive YYYY-MM labels following last_ym."""
    year_s, month_s = last_ym.split("-")
    year, month = int(year_s), int(month_s)
    labels: List[str] = []
    for _ in range(count):
        month += 1
        if month > 12:
            month = 1
            year += 1
        labels.append(f"{year:04d}-{month:02d}")
    return labels


def _enumerate_month_range(start_ym: str, end_ym: str) -> List[str]:
    """Return inclusive consecutive YYYY-MM labels from start_ym to end_ym."""
    sy, sm = (int(x) for x in start_ym.split("-"))
    ey, em = (int(x) for x in end_ym.split("-"))
    labels: List[str] = []
    y, m = sy, sm
    while (y, m) <= (ey, em):
        labels.append(f"{y:04d}-{m:02d}")
        m += 1
        if m > 12:
            m = 1
            y += 1
    return labels


def aggregate_monthly_series_with_metadata(
    transactions: List[Dict[str, Any]],
    members_by_id: Dict[str, Dict[str, Any]],
    fill_missing_months: bool = True,
) -> Tuple[List[str], Dict[str, List[float]], int, int]:
    """Aggregate shared household transactions into chronological monthly series.

    Respects member privacy consent (`is_private` and `share_with_household`).
    Fills intermediate calendar gaps with 0.0 when `fill_missing_months=True` so
    time-series steps remain evenly spaced; never fabricates months before the
    first entry or when no shared transactions exist.
    """
    buckets: Dict[str, Dict[str, float]] = defaultdict(lambda: {"income": 0.0, "expenses": 0.0})
    excluded_private = 0

    for tx in transactions:
        mid = tx.get("member_id")
        member_shares = True
        if mid and mid in members_by_id:
            member_shares = bool(members_by_id[mid].get("share_with_household", True))

        if tx.get("is_private") or not member_shares:
            excluded_private += 1
            continue

        ym = str(tx.get("transaction_date", ""))[:7]
        if len(ym) != 7 or ym[4] != "-":
            continue
        try:
            year_num = int(ym[:4])
            month_num = int(ym[5:7])
            if not (1900 <= year_num <= 2100 and 1 <= month_num <= 12):
                continue
        except ValueError:
            continue

        amt = float(tx.get("amount", 0.0))
        if tx.get("type") == "income":
            buckets[ym]["income"] += amt
        elif tx.get("type") == "expense":
            buckets[ym]["expenses"] += amt

    if not buckets:
        return [], {"income": [], "expenses": [], "savings": [], "cashflow": []}, excluded_private, 0

    recorded_months = sorted(buckets.keys())
    if fill_missing_months and len(recorded_months) > 1:
        months = _enumerate_month_range(recorded_months[0], recorded_months[-1])
        missing_months_filled = len(months) - len(recorded_months)
    else:
        months = recorded_months
        missing_months_filled = 0

    series: Dict[str, List[float]] = {
        "income": [],
        "expenses": [],
        "savings": [],
        "cashflow": [],
    }
    for ym in months:
        inc = round(buckets[ym]["income"], 2) if ym in buckets else 0.0
        exp = round(buckets[ym]["expenses"], 2) if ym in buckets else 0.0
        cf = round(inc - exp, 2)
        sav = round(max(0.0, cf), 2)
        series["income"].append(inc)
        series["expenses"].append(exp)
        series["cashflow"].append(cf)
        series["savings"].append(sav)

    return months, series, excluded_private, missing_months_filled


def aggregate_monthly_series(
    transactions: List[Dict[str, Any]],
    members_by_id: Dict[str, Dict[str, Any]],
) -> Tuple[List[str], Dict[str, List[float]], int]:
    """Aggregate shared household transactions into chronological monthly series."""
    months, series, excluded_private, _missing = aggregate_monthly_series_with_metadata(
        transactions,
        members_by_id,
        fill_missing_months=True,
    )
    return months, series, excluded_private


def _monthly_commitments_at_offset(
    loans: List[Dict[str, Any]],
    recurring_bills_monthly: float,
    month_offset: int,
) -> Tuple[float, int]:
    """Calculate total monthly commitments at month_offset (1-based) as finite loans pay off."""
    active_emis = 0.0
    active_loan_count = 0
    for loan in loans:
        if loan.get("status", "active") != "active":
            continue
        rem = loan.get("remaining_months")
        if rem is not None and int(rem) < month_offset:
            continue
        active_emis += float(loan.get("emi_amount", 0.0))
        active_loan_count += 1
    return round(active_emis + recurring_bills_monthly, 2), active_loan_count


def _build_five_year_projection(
    initial_savings: float,
    forecasted_gross_cashflow_monthly: float,
    loans: List[Dict[str, Any]],
    recurring_bills_monthly: float,
    cashflow: Dict[str, Any],
    goals_summary: Dict[str, Any],
    annual_return_pct: float,
    annual_inflation_pct: float,
    annual_step_up_pct: float,
) -> FiveYearProjectionResult:
    """Compute transparent 60-month (5-year) projection combining Chronos-Bolt baseline,
    verified commitments (EMIs with remaining_months, unpaid bills), and active savings goals.
    """
    monthly_r = (annual_return_pct / 100.0) / 12.0
    inflation_r = annual_inflation_pct / 100.0
    step_up_r = annual_step_up_pct / 100.0

    verified_avail_after_commitments = float(cashflow.get("available_balance", 0.0))
    commitments_month_1, _ = _monthly_commitments_at_offset(loans, recurring_bills_monthly, 1)
    baseline_after_commitments = max(0.0, round(forecasted_gross_cashflow_monthly - commitments_month_1, 2))

    balance = float(initial_savings)
    contributed = float(initial_savings)
    gross_surplus_multiplier = 1.0

    goal_plans = goals_summary.get("goal_plans", [])
    yearly: List[FiveYearYearPoint] = []
    preview_months: List[Dict[str, Any]] = []
    preview_offsets = {1, 6, 12, 16, 24, 36, 48, 60}

    for yr in range(1, 6):
        yr_commitments = 0.0
        yr_unallocated_surplus = 0.0
        yr_loans_remaining = 0

        for m_in_yr in range(1, 13):
            m_offset = (yr - 1) * 12 + m_in_yr
            commitments_m, loans_count_m = _monthly_commitments_at_offset(
                loans, recurring_bills_monthly, m_offset
            )
            gross_cf_m = forecasted_gross_cashflow_monthly * gross_surplus_multiplier
            net_available_m = gross_cf_m - commitments_m

            # Active goals still open in month m_offset
            goal_req_m = sum(
                float(gp["estimated_monthly_saving_needed"])
                for gp in goal_plans
                if int(gp.get("months_remaining", 0)) >= m_offset
            )
            monthly_add_m = max(0.0, net_available_m)
            unallocated_m = round(net_available_m - goal_req_m, 2)

            balance = balance * (1.0 + monthly_r) + monthly_add_m
            contributed += monthly_add_m
            yr_commitments += commitments_m
            yr_unallocated_surplus += unallocated_m
            yr_loans_remaining = loans_count_m

            if m_offset in preview_offsets:
                preview_months.append(
                    {
                        "month_index": m_offset,
                        "monthly_commitments": round(commitments_m, 2),
                        "active_loans_count": loans_count_m,
                        "estimated_net_savings_capacity": round(monthly_add_m, 2),
                        "active_goal_monthly_requirement": round(goal_req_m, 2),
                        "estimated_unallocated_surplus": unallocated_m,
                        "estimated_cumulative_savings_nominal": round(balance, 2),
                    }
                )

        real_val = balance / math.pow(1.0 + inflation_r, yr)
        yearly.append(
            FiveYearYearPoint(
                year=yr,
                total_contributed=round(contributed, 2),
                estimated_nominal_value=round(balance, 2),
                estimated_real_value=round(real_val, 2),
                projected_annual_commitments=round(yr_commitments, 2),
                projected_unallocated_surplus=round(yr_unallocated_surplus, 2),
                active_loans_remaining_count=yr_loans_remaining,
            )
        )
        gross_surplus_multiplier = gross_surplus_multiplier * (1.0 + step_up_r)

    verified_baseline = {
        "confirmed_monthly_income": cashflow.get("confirmed_income", 0.0),
        "recorded_monthly_expenses": cashflow.get("recorded_expenses", 0.0),
        "income_minus_recorded_expenses": cashflow.get("available_after_expenses", 0.0),
        "monthly_loan_emis": cashflow.get("monthly_loan_emis", 0.0),
        "upcoming_bill_commitments": cashflow.get("upcoming_bill_commitments", 0.0),
        "total_monthly_commitments": cashflow.get("total_commitments", 0.0),
        "available_after_commitments": verified_avail_after_commitments,
        "active_goals_count": goals_summary.get("active_goals_count", 0),
        "existing_goal_savings": goals_summary.get("total_existing_goal_savings", 0.0),
        "monthly_goal_requirements": goals_summary.get("monthly_goal_requirements", 0.0),
        "remaining_cash_after_goals": goals_summary.get("remaining_cash_after_goals", 0.0),
        "goal_plans": goal_plans,
        "double_counting_note": cashflow.get("double_counting_note"),
    }

    return FiveYearProjectionResult(
        starting_monthly_savings_baseline=baseline_after_commitments,
        verified_baseline=verified_baseline,
        monthly_projection_preview=preview_months,
        assumptions=[
            f"Starting existing goal savings: INR {initial_savings:,.2f} across {goals_summary.get('active_goals_count', 0)} active goal(s)",
            (
                f"Month-1 Chronos-Bolt gross cash flow baseline (INR {forecasted_gross_cashflow_monthly:,.2f}) "
                f"minus active EMI & bill commitments (INR {commitments_month_1:,.2f}) = "
                f"INR {baseline_after_commitments:,.2f}/month net savings capacity"
            ),
            f"Active savings goal monthly requirements: INR {goals_summary.get('monthly_goal_requirements', 0.0):,.2f}/month",
            "Active loan EMIs drop off automatically once each loan's listed remaining_months finishes",
            f"Assumed nominal annual return: {annual_return_pct}% (illustrative estimate only; not guaranteed)",
            f"Assumed annual inflation: {annual_inflation_pct}%",
            f"Annual surplus step-up: {annual_step_up_pct}%",
        ],
        formula=(
            "net_savings_t = max(0, gross_cashflow_t - (active_emis_t + monthly_bills)); "
            "balance_t = balance_{t-1} * (1 + r/12) + net_savings_t; "
            "real_year = nominal_year / (1 + inflation)^year"
        ),
        yearly_series=yearly,
    )


def _explain_forecast_with_gemini(settings: Settings, forecast: ForecastResponse) -> Optional[str]:
    if not settings.is_gemini_configured or genai is None or types is None:
        return None
    try:
        api_key = settings.normalized_gemini_api_key
        client = genai.Client(api_key=api_key)
        compact = {
            "model_id": forecast.model_id,
            "historical_months_count": forecast.historical_months_count,
            "horizon_months": forecast.horizon_months,
            "income_12m_median": forecast.income_forecast.twelve_month_total_median if forecast.income_forecast else None,
            "expense_12m_median": forecast.expense_forecast.twelve_month_total_median if forecast.expense_forecast else None,
            "savings_12m_median": forecast.savings_forecast.twelve_month_total_median if forecast.savings_forecast else None,
            "cashflow_12m_median": forecast.cashflow_forecast.twelve_month_total_median if forecast.cashflow_forecast else None,
            "five_year_baseline": forecast.five_year_projection.verified_baseline if forecast.five_year_projection else None,
            "warnings": forecast.data_warnings,
        }
        prompt = (
            "Explain these Amazon Chronos-Bolt household forecast figures clearly in plain English for an Indian family. "
            "Do NOT recalculate, alter, or invent any numbers. Mention uncertainty intervals and data-length caveats.\n\n"
            f"Verified Forecast Data: {compact}"
        )
        candidates = []
        for m in (settings.normalized_gemini_model, "gemini-3.5-flash-lite", "gemini-3.5-flash"):
            if m and m not in candidates:
                candidates.append(m)
        for model_name in candidates:
            try:
                resp = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(temperature=0.2),
                )
                txt = (getattr(resp, "text", None) or "").strip()
                if txt:
                    return txt
            except Exception as model_exc:
                err_txt = str(model_exc).lower()
                if "not_found" in err_txt or "is no longer available" in err_txt or "unavailable" in err_txt:
                    continue
                raise
        return None
    except Exception:
        logger.exception("Failed to generate Gemini explanation for Chronos-Bolt forecast")
        return None


class ForecastingService:
    """Orchestrates authorized transaction aggregation, commitments/goals integration, and Chronos-Bolt forecasting."""

    def __init__(self, chronos: ChronosBoltModel, repo: SpendWiseRepository, settings: Settings):
        self.chronos = chronos
        self.repo = repo
        self.settings = settings

    def forecast_household(self, req: ForecastRequest) -> ForecastResponse:
        members = self.repo.list_items("household_members", req.household_id)
        members_by_id = {m["id"]: m for m in members}
        transactions = self.repo.list_items("transactions", req.household_id)
        bills = self.repo.list_items("bills", req.household_id)
        loans = self.repo.list_items("loans", req.household_id)
        goals = self.repo.list_items("goals", req.household_id)

        months, series, excluded_private, missing_months_filled = aggregate_monthly_series_with_metadata(
            transactions,
            members_by_id,
            fill_missing_months=True,
        )
        cashflow = calculate_household_cashflow(transactions, bills, loans, members_by_id)
        goals_summary = calculate_goal_commitments_summary(goals, cashflow)

        warnings: List[str] = []
        if excluded_private > 0:
            warnings.append(
                f"{excluded_private} private or unshared member transaction(s) were excluded from household forecasts."
            )
        if missing_months_filled > 0:
            warnings.append(
                f"{missing_months_filled} intermediate calendar month(s) with no recorded entries were filled with 0.0 for time-series continuity."
            )
        if "Note:" in str(cashflow.get("double_counting_note", "")):
            warnings.append(str(cashflow["double_counting_note"]))

        return self._run_chronos_on_series(
            household_id=req.household_id,
            months=months,
            series=series,
            loans=loans,
            bills=bills,
            goals=goals,
            cashflow=cashflow,
            goals_summary=goals_summary,
            req=req,
            warnings=warnings,
        )

    def forecast_from_series(
        self,
        *,
        household_id: str,
        months: List[str],
        income_series: List[float],
        expense_series: List[float],
        cashflow_series: List[float],
        loans: List[Dict[str, Any]],
        bills: List[Dict[str, Any]],
        goals: List[Dict[str, Any]],
        cashflow: Dict[str, Any],
        req: ForecastRequest,
        initial_warnings: Optional[List[str]] = None,
    ) -> ForecastResponse:
        """Run Chronos-Bolt directly on already-validated unified monthly time-series (CSV or manual)."""
        goals_summary = calculate_goal_commitments_summary(goals, cashflow)
        series = {
            "income": income_series,
            "expenses": expense_series,
            "cashflow": cashflow_series,
            "savings": [round(max(0.0, cf), 2) for cf in cashflow_series],
        }
        return self._run_chronos_on_series(
            household_id=household_id,
            months=months,
            series=series,
            loans=loans,
            bills=bills,
            goals=goals,
            cashflow=cashflow,
            goals_summary=goals_summary,
            req=req,
            warnings=list(initial_warnings or []),
        )

    def _run_chronos_on_series(
        self,
        *,
        household_id: str,
        months: List[str],
        series: Dict[str, List[float]],
        loans: List[Dict[str, Any]],
        bills: List[Dict[str, Any]],
        goals: List[Dict[str, Any]],
        cashflow: Dict[str, Any],
        goals_summary: Dict[str, Any],
        req: ForecastRequest,
        warnings: List[str],
    ) -> ForecastResponse:
        if not months:
            return ForecastResponse(
                status="insufficient_data",
                household_id=household_id,
                model_id=self.chronos.model_id,
                device=self.chronos._device,
                historical_months_count=0,
                horizon_months=req.horizon_months,
                trend_summary=(
                    "No shared historical transactions were found for this household or dataset. "
                    "Add shared entries or approve a multi-month CSV before generating a Chronos-Bolt forecast."
                ),
                data_warnings=warnings + ["Historical transaction series is empty (0 months)."],
                disclaimer="Chronos-Bolt requires real historical entries; no synthetic history was fabricated.",
            )

        if len(months) < 6:
            warnings.append(
                f"Only {len(months)} month(s) of recorded shared history exist. Short series carry wider uncertainty intervals."
            )

        chronos_horizon = min(req.horizon_months, MAX_CHRONOS_HORIZON_MONTHS)
        if req.horizon_months > MAX_CHRONOS_HORIZON_MONTHS:
            warnings.append(
                f"Chronos-Bolt statistical forecasting covers up to {MAX_CHRONOS_HORIZON_MONTHS} months; "
                f"months {MAX_CHRONOS_HORIZON_MONTHS + 1}-60 use the transparent 5-year assumption-based scenario."
            )

        try:
            future_months = _next_month_labels(
                months[-1] if months else date.today().strftime("%Y-%m"),
                chronos_horizon,
            )
            inc_preds = self.chronos.forecast_series(series["income"], chronos_horizon, clamp_non_negative=True)
            exp_preds = self.chronos.forecast_series(series["expenses"], chronos_horizon, clamp_non_negative=True)
            gross_cf_preds = self.chronos.forecast_series(series["cashflow"], chronos_horizon, clamp_non_negative=False)
        except Exception as exc:
            logger.exception(
                "Chronos-Bolt forecasting failed for household %s (months=%d, horizon=%d)",
                household_id,
                len(months),
                chronos_horizon,
            )
            return ForecastResponse(
                status="model_unavailable",
                household_id=household_id,
                model_id=self.chronos.model_id,
                device=self.chronos._device,
                historical_months_count=len(months),
                horizon_months=chronos_horizon,
                trend_summary=f"Chronos-Bolt inference unavailable: {exc}",
                error_detail=str(exc),
                data_warnings=warnings,
                disclaimer="Model inference failed or model weights are unavailable.",
            )

        recurring_bills_monthly = float(cashflow.get("upcoming_bill_commitments", 0.0))

        net_cf_preds: List[Dict[str, float]] = []
        net_sav_preds: List[Dict[str, float]] = []
        for idx, g_step in enumerate(gross_cf_preds, start=1):
            commitments_m, _ = _monthly_commitments_at_offset(loans, recurring_bills_monthly, idx)
            p10_net = round(float(g_step["lower_p10"]) - commitments_m, 2)
            p50_net = round(float(g_step["median"]) - commitments_m, 2)
            p90_net = round(float(g_step["upper_p90"]) - commitments_m, 2)
            net_cf_preds.append({"lower_p10": p10_net, "median": p50_net, "upper_p90": p90_net})
            net_sav_preds.append(
                {
                    "lower_p10": round(max(0.0, p10_net), 2),
                    "median": round(max(0.0, p50_net), 2),
                    "upper_p90": round(max(0.0, p90_net), 2),
                }
            )

        def _pack(metric_name: str, hist_vals: List[float], preds: List[Dict[str, float]]) -> MetricForecast:
            hist = [{"month": ym, "value": val} for ym, val in zip(months, hist_vals)]
            f_points = [
                ForecastPoint(
                    month=fm,
                    median=p["median"],
                    lower_p10=p["lower_p10"],
                    upper_p90=p["upper_p90"],
                )
                for fm, p in zip(future_months, preds)
            ]
            total_12m = round(sum(pt.median for pt in f_points[:12]), 2)
            return MetricForecast(
                metric=metric_name,  # type: ignore[arg-type]
                historical=hist,
                forecast=f_points,
                twelve_month_total_median=total_12m,
            )

        commitments_m0 = float(cashflow.get("total_commitments", 0.0))
        hist_net_cf = [round(cf - commitments_m0, 2) for cf in series["cashflow"]]
        hist_net_sav = [round(max(0.0, val), 2) for val in hist_net_cf]

        inc_fc = _pack("income", series["income"], inc_preds)
        exp_fc = _pack("expenses", series["expenses"], exp_preds)
        sav_fc = _pack("savings", hist_net_sav, net_sav_preds)
        cf_fc = _pack("cashflow", hist_net_cf, net_cf_preds)

        avg_gross_cf_monthly = (
            round(sum(pt["median"] for pt in gross_cf_preds[:12]) / min(12, len(gross_cf_preds)), 2)
            if gross_cf_preds
            else float(cashflow.get("available_after_expenses", 0.0))
        )

        five_year = None
        if req.include_five_year_projection:
            current_goal_savings = sum(float(g.get("current_amount", 0.0)) for g in goals)
            five_year = _build_five_year_projection(
                initial_savings=current_goal_savings,
                forecasted_gross_cashflow_monthly=avg_gross_cf_monthly,
                loans=loans,
                recurring_bills_monthly=recurring_bills_monthly,
                cashflow=cashflow,
                goals_summary=goals_summary,
                annual_return_pct=req.assumed_annual_return_pct,
                annual_inflation_pct=req.assumed_inflation_pct,
                annual_step_up_pct=req.annual_step_up_pct,
            )

        horizon_window_count = min(12, len(inc_fc.forecast))
        trend_summary = (
            f"Chronos-Bolt ({self.chronos.model_id}) projected {chronos_horizon} month(s) from {len(months)} "
            f"recorded month(s). {horizon_window_count}-month median totals: Income INR {inc_fc.twelve_month_total_median:,.0f}, "
            f"Recorded Expenses INR {exp_fc.twelve_month_total_median:,.0f}, Commitment-Adjusted Net Cash Flow "
            f"INR {cf_fc.twelve_month_total_median:,.0f} (after active loan EMIs and unpaid bills)."
        )

        response = ForecastResponse(
            status="ok",
            household_id=household_id,
            model_id=self.chronos.model_id,
            device=self.chronos._device,
            historical_months_count=len(months),
            horizon_months=chronos_horizon,
            income_forecast=inc_fc,
            expense_forecast=exp_fc,
            savings_forecast=sav_fc,
            cashflow_forecast=cf_fc,
            trend_summary=trend_summary,
            five_year_projection=five_year,
            data_warnings=warnings,
            disclaimer=(
                "Chronos-Bolt outputs are statistical time-series estimates with p10-p90 uncertainty bands, "
                "commitments use verified loan/bill records, and 5-year projections depend on user assumptions. Neither is a financial guarantee."
            ),
        )

        if req.explain_with_gemini:
            response.gemini_explanation = _explain_forecast_with_gemini(self.settings, response)

        return response
