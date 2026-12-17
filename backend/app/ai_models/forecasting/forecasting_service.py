"""Household financial forecasting service powered by Amazon Chronos-Bolt."""

from __future__ import annotations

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
from app.services.repository import SpendWiseRepository

try:
    from google import genai
    from google.genai import types
except ImportError:  # pragma: no cover
    genai = None  # type: ignore[assignment]
    types = None  # type: ignore[assignment]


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


def aggregate_monthly_series(
    transactions: List[Dict[str, Any]],
    members_by_id: Dict[str, Dict[str, Any]],
) -> Tuple[List[str], Dict[str, List[float]], int]:
    """Aggregate shared household transactions into chronological monthly series.

    Respects member privacy consent (`is_private` and `share_with_household`).
    Never fabricates missing historical months.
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
        if len(ym) != 7 or "-" not in ym:
            continue

        amt = float(tx.get("amount", 0.0))
        if tx.get("type") == "income":
            buckets[ym]["income"] += amt
        elif tx.get("type") == "expense":
            buckets[ym]["expenses"] += amt

    months = sorted(buckets.keys())
    series: Dict[str, List[float]] = {
        "income": [],
        "expenses": [],
        "savings": [],
        "cashflow": [],
    }
    for ym in months:
        inc = round(buckets[ym]["income"], 2)
        exp = round(buckets[ym]["expenses"], 2)
        cf = round(inc - exp, 2)
        sav = round(max(0.0, cf), 2)
        series["income"].append(inc)
        series["expenses"].append(exp)
        series["cashflow"].append(cf)
        series["savings"].append(sav)

    return months, series, excluded_private


def _build_five_year_projection(
    initial_savings: float,
    monthly_savings_baseline: float,
    annual_return_pct: float,
    annual_inflation_pct: float,
    annual_step_up_pct: float,
) -> FiveYearProjectionResult:
    """Compute transparent 5-year compounding scenario using Chronos-Bolt baseline."""
    monthly_r = (annual_return_pct / 100.0) / 12.0
    inflation_r = annual_inflation_pct / 100.0
    step_up_r = annual_step_up_pct / 100.0

    balance = float(initial_savings)
    contributed = float(initial_savings)
    monthly_add = max(0.0, float(monthly_savings_baseline))

    yearly: List[FiveYearYearPoint] = []
    for yr in range(1, 6):
        for _ in range(12):
            balance = balance * (1.0 + monthly_r) + monthly_add
            contributed += monthly_add
        real_val = balance / math.pow(1.0 + inflation_r, yr)
        yearly.append(
            FiveYearYearPoint(
                year=yr,
                total_contributed=round(contributed, 2),
                estimated_nominal_value=round(balance, 2),
                estimated_real_value=round(real_val, 2),
            )
        )
        monthly_add = monthly_add * (1.0 + step_up_r)

    return FiveYearProjectionResult(
        starting_monthly_savings_baseline=round(monthly_savings_baseline, 2),
        assumptions=[
            f"Starting savings from active goals: INR {initial_savings:,.2f}",
            f"Monthly savings baseline from Chronos-Bolt 12-month median forecast: INR {monthly_savings_baseline:,.2f}",
            f"Assumed nominal annual return: {annual_return_pct}% (illustrative only; not guaranteed)",
            f"Assumed annual inflation: {annual_inflation_pct}%",
            f"Annual savings step-up: {annual_step_up_pct}%",
        ],
        formula="balance_t = balance_{t-1} * (1 + r/12) + monthly_savings_t; real_year = nominal_year / (1 + inflation)^year",
        yearly_series=yearly,
    )


def _explain_forecast_with_gemini(settings: Settings, forecast: ForecastResponse) -> Optional[str]:
    if not settings.is_gemini_configured or genai is None or types is None:
        return None
    try:
        client = genai.Client(api_key=settings.gemini_api_key)
        compact = {
            "model_id": forecast.model_id,
            "historical_months_count": forecast.historical_months_count,
            "horizon_months": forecast.horizon_months,
            "income_12m_median": forecast.income_forecast.twelve_month_total_median if forecast.income_forecast else None,
            "expense_12m_median": forecast.expense_forecast.twelve_month_total_median if forecast.expense_forecast else None,
            "savings_12m_median": forecast.savings_forecast.twelve_month_total_median if forecast.savings_forecast else None,
            "cashflow_12m_median": forecast.cashflow_forecast.twelve_month_total_median if forecast.cashflow_forecast else None,
            "warnings": forecast.data_warnings,
        }
        prompt = (
            "Explain these Amazon Chronos-Bolt household forecast figures clearly in plain English for an Indian family. "
            "Do NOT recalculate, alter, or invent any numbers. Mention uncertainty intervals and data-length caveats.\n\n"
            f"Verified Forecast Data: {compact}"
        )
        resp = client.models.generate_content(
            model=settings.gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(temperature=0.2),
        )
        return (getattr(resp, "text", None) or "").strip() or None
    except Exception:
        return None


class ForecastingService:
    """Orchestrates authorized transaction aggregation and Chronos-Bolt forecasting."""

    def __init__(self, chronos: ChronosBoltModel, repo: SpendWiseRepository, settings: Settings):
        self.chronos = chronos
        self.repo = repo
        self.settings = settings

    def forecast_household(self, req: ForecastRequest) -> ForecastResponse:
        members = self.repo.list_items("household_members", req.household_id)
        members_by_id = {m["id"]: m for m in members}
        transactions = self.repo.list_items("transactions", req.household_id)
        goals = self.repo.list_items("goals", req.household_id)

        months, series, excluded_private = aggregate_monthly_series(transactions, members_by_id)
        warnings: List[str] = []
        if excluded_private > 0:
            warnings.append(
                f"{excluded_private} private or unshared member transaction(s) were excluded from household forecasts."
            )

        if not months:
            return ForecastResponse(
                status="insufficient_data",
                household_id=req.household_id,
                model_id=self.chronos.model_id,
                device=self.chronos._device,
                historical_months_count=0,
                horizon_months=req.horizon_months,
                trend_summary=(
                    "No shared historical transactions were found for this household. "
                    "Add shared income and expense entries in Money before generating a Chronos-Bolt forecast."
                ),
                data_warnings=warnings + ["Historical transaction series is empty (0 months)."],
                disclaimer="Chronos-Bolt requires real historical entries; no synthetic history was fabricated.",
            )

        if len(months) < 6:
            warnings.append(
                f"Only {len(months)} month(s) of recorded shared history exist. Short series carry wider uncertainty intervals."
            )

        try:
            future_months = _next_month_labels(months[-1] if months else date.today().strftime("%Y-%m"), req.horizon_months)
            inc_preds = self.chronos.forecast_series(series["income"], req.horizon_months, clamp_non_negative=True)
            exp_preds = self.chronos.forecast_series(series["expenses"], req.horizon_months, clamp_non_negative=True)
            sav_preds = self.chronos.forecast_series(series["savings"], req.horizon_months, clamp_non_negative=True)
            cf_preds = self.chronos.forecast_series(series["cashflow"], req.horizon_months, clamp_non_negative=False)
        except Exception as exc:
            return ForecastResponse(
                status="model_unavailable",
                household_id=req.household_id,
                model_id=self.chronos.model_id,
                device=self.chronos._device,
                historical_months_count=len(months),
                horizon_months=req.horizon_months,
                trend_summary=f"Chronos-Bolt inference unavailable: {exc}",
                data_warnings=warnings,
                disclaimer="Model inference failed or model weights are unavailable.",
            )

        def _pack(metric_name: str, preds: List[Dict[str, float]]) -> MetricForecast:
            hist = [{"month": ym, "value": val} for ym, val in zip(months, series[metric_name])]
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

        inc_fc = _pack("income", inc_preds)
        exp_fc = _pack("expenses", exp_preds)
        sav_fc = _pack("savings", sav_preds)
        cf_fc = _pack("cashflow", cf_preds)

        avg_monthly_sav = (
            sav_fc.twelve_month_total_median / min(12, len(sav_fc.forecast))
            if sav_fc.forecast
            else 0.0
        )

        five_year = None
        if req.include_five_year_projection:
            current_goal_savings = sum(float(g.get("current_amount", 0.0)) for g in goals)
            five_year = _build_five_year_projection(
                initial_savings=current_goal_savings,
                monthly_savings_baseline=avg_monthly_sav,
                annual_return_pct=req.assumed_annual_return_pct,
                annual_inflation_pct=req.assumed_inflation_pct,
                annual_step_up_pct=req.annual_step_up_pct,
            )

        trend_summary = (
            f"Chronos-Bolt ({self.chronos.model_id}) projected {req.horizon_months} month(s) from {len(months)} "
            f"recorded month(s). 12-month median totals: Income INR {inc_fc.twelve_month_total_median:,.0f}, "
            f"Expenses INR {exp_fc.twelve_month_total_median:,.0f}, Net Cash Flow INR {cf_fc.twelve_month_total_median:,.0f}."
        )

        response = ForecastResponse(
            status="ok",
            household_id=req.household_id,
            model_id=self.chronos.model_id,
            device=self.chronos._device,
            historical_months_count=len(months),
            horizon_months=req.horizon_months,
            income_forecast=inc_fc,
            expense_forecast=exp_fc,
            savings_forecast=sav_fc,
            cashflow_forecast=cf_fc,
            trend_summary=trend_summary,
            five_year_projection=five_year,
            data_warnings=warnings,
            disclaimer=(
                "Chronos-Bolt outputs are statistical time-series estimates with p10-p90 uncertainty bands, "
                "and 5-year projections depend on user assumptions. Neither is a financial guarantee."
            ),
        )

        if req.explain_with_gemini:
            response.gemini_explanation = _explain_forecast_with_gemini(self.settings, response)

        return response
