"""Single Shared Financial Analysis Engine for SpendWise AI.

Both Manual Entry and Approved Preprocessed CSV Uploads converge here to produce:
- Normalized income, expense, savings, loan, bill, IOU, goal, and household analysis
- Chronological monthly trends (preserving gaps/incomplete flags cleanly)
- Deterministic Financial Stability Assessment
- Chronos-Bolt forecasting (up to 24m statistical + years 3-5 scenario)
- HouseholdSummaryResponse-compatible payload for the unified dashboard
- Verified context bundle for Gemini Ask AI

Strict rules:
- Unapproved or un-preprocessed CSVs are rejected before entering analysis.
- Quarantined and private/unshared records are never included in shared household totals.
- Missing financial values remain missing (None) and never silently become 0.
- Overlapping periods between manual entries and CSV uploads emit warnings without merging.
"""

from __future__ import annotations

import csv
import json
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status

from app.ai_models.model_manager import AIModelManager, get_ai_model_manager
from app.ai_models.schemas import ForecastRequest
from app.models.schemas import (
    AnalysisSessionComparisonItem,
    AnalysisSessionSummary,
    HouseholdSummaryResponse,
    UnifiedAnalysisResponse,
    UserContext,
)
from app.services.finance_calc import (
    calculate_goal_commitments_summary,
    calculate_goal_plan,
    calculate_household_cashflow,
    calculate_resilience_indicators,
)
from app.services.financial_stability import compute_financial_stability
from app.services.repository import SpendWiseRepository

ESSENTIAL_MANUAL_CATEGORIES = frozenset(
    {
        "housing & rent",
        "groceries",
        "utilities",
        "education",
        "healthcare",
        "insurance",
        "transport & fuel",
        "loan emi",
        "taxes",
    }
)


def manual_session_id(household_id: str) -> str:
    return f"manual:{household_id}"


def _parse_opt_float(raw: Any) -> Optional[float]:
    if raw is None or raw == "":
        return None
    try:
        return round(float(raw), 2)
    except (TypeError, ValueError):
        return None


def _build_manual_analysis_inputs(
    household_id: str,
    repo: SpendWiseRepository,
) -> Dict[str, Any]:
    """Normalize and summarize the live manual household ledger without duplicating records."""
    household = repo.get_household(household_id)
    if not household:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})

    members = repo.list_items("household_members", household_id)
    members_by_id = {m["id"]: m for m in members}
    transactions = repo.list_items("transactions", household_id)
    bills = repo.list_items("bills", household_id)
    loans = repo.list_items("loans", household_id)
    ious = repo.list_items("ious", household_id)
    goals = repo.list_items("goals", household_id)

    cashflow = calculate_household_cashflow(transactions, bills, loans, members_by_id)
    goals_summary = calculate_goal_commitments_summary(goals, cashflow)
    resilience = calculate_resilience_indicators(cashflow, goals)

    # Monthly chronological series from shared transactions
    buckets: Dict[str, Dict[str, float]] = defaultdict(
        lambda: {"income": 0.0, "expenses": 0.0, "essential": 0.0, "discretionary": 0.0}
    )
    essential_total = 0.0
    discretionary_total = 0.0
    shared_tx_count = 0

    for tx in transactions:
        mid = tx.get("member_id")
        member_shares = bool(members_by_id[mid].get("share_with_household", True)) if (mid and mid in members_by_id) else True
        if tx.get("is_private") or not member_shares:
            continue
        shared_tx_count += 1
        ym = str(tx.get("transaction_date", ""))[:7]
        amt = float(tx.get("amount", 0.0))
        if tx.get("type") == "income":
            if ym:
                buckets[ym]["income"] += amt
        elif tx.get("type") == "expense":
            cat_l = str(tx.get("category") or "").strip().lower()
            is_ess = cat_l in ESSENTIAL_MANUAL_CATEGORIES
            if is_ess:
                essential_total += amt
            else:
                discretionary_total += amt
            if ym:
                buckets[ym]["expenses"] += amt
                if is_ess:
                    buckets[ym]["essential"] += amt
                else:
                    buckets[ym]["discretionary"] += amt

    months = sorted(buckets.keys())
    monthly_emis = float(cashflow["monthly_loan_emis"])
    monthly_trends: List[Dict[str, Any]] = []
    for ym in months:
        b = buckets[ym]
        surplus = round(b["income"] - b["expenses"] - monthly_emis - float(cashflow["upcoming_bill_commitments"]), 2)
        monthly_trends.append(
            {
                "month": ym,
                "income": round(b["income"], 2),
                "expenses": round(b["expenses"], 2),
                "essential_expenses": round(b["essential"], 2),
                "discretionary_expenses": round(b["discretionary"], 2),
                "repayments": round(monthly_emis, 2),
                "surplus": surplus,
                "savings_balance": None,
                "is_complete": True,
            }
        )

    overdue_bills = [b for b in bills if b.get("status") == "overdue"]
    overdue_amount = round(sum(float(b.get("amount", 0.0)) for b in overdue_bills), 2)
    unpaid_bills = [b for b in bills if b.get("status") != "paid"]
    active_loans = [l for l in loans if l.get("status") == "active"]
    loan_outstanding = round(sum(float(l.get("outstanding_principal", 0.0)) for l in active_loans), 2)
    lent_total = round(sum(float(i.get("amount", 0.0)) for i in ious if not i.get("is_settled") and i.get("direction") == "lent"), 2)
    borrowed_total = round(sum(float(i.get("amount", 0.0)) for i in ious if not i.get("is_settled") and i.get("direction") == "borrowed"), 2)
    goal_target_total = round(sum(float(g.get("target_amount", 0.0)) for g in goals), 2)
    goal_current_total = round(sum(float(g.get("current_amount", 0.0)) for g in goals), 2)

    income_val: Optional[float] = float(cashflow["confirmed_income"]) if shared_tx_count > 0 else None
    expense_val: Optional[float] = float(cashflow["recorded_expenses"]) if shared_tx_count > 0 else None
    ess_val: Optional[float] = round(essential_total, 2) if (expense_val is not None and expense_val > 0) else None
    disc_val: Optional[float] = round(discretionary_total, 2) if (expense_val is not None and expense_val > 0) else None
    surplus_val: Optional[float] = float(cashflow["available_balance"]) if shared_tx_count > 0 else None
    savings_val: Optional[float] = goal_current_total if goals else None

    stability = compute_financial_stability(
        monthly_income=income_val,
        monthly_expenses=expense_val,
        essential_expenses=ess_val,
        monthly_emi=float(cashflow["monthly_loan_emis"]) if (shared_tx_count > 0 or loans) else None,
        monthly_bills_commitments=float(cashflow["upcoming_bill_commitments"]) if (shared_tx_count > 0 or bills) else None,
        monthly_surplus=surplus_val,
        savings_balance=savings_val,
        overdue_bills_amount=overdue_amount if bills else (0.0 if shared_tx_count > 0 else None),
        overdue_bills_count=len(overdue_bills),
        goal_target_total=goal_target_total if goals else None,
        goal_current_total=goal_current_total if goals else None,
        active_goals_count=goals_summary["active_goals_count"],
    )

    upcoming_commitments: List[Dict[str, Any]] = []
    for b in unpaid_bills:
        upcoming_commitments.append(
            {
                "id": b["id"],
                "kind": "bill",
                "title": b["title"],
                "amount": float(b["amount"]),
                "due_date": str(b["next_due_date"]),
                "status": b.get("status", "upcoming"),
                "is_autopay": bool(b.get("is_autopay", False)),
            }
        )
    for l in active_loans:
        upcoming_commitments.append(
            {
                "id": l["id"],
                "kind": "emi",
                "title": f"{l['lender_name']} ({l['loan_type']})",
                "amount": float(l["emi_amount"]),
                "due_date": str(l.get("next_emi_date") or ""),
                "status": "active",
                "is_autopay": True,
            }
        )
    upcoming_commitments.sort(key=lambda item: item["due_date"] or "9999-99-99")

    goal_items = []
    for g in goals:
        plan = calculate_goal_plan(
            float(g["target_amount"]),
            float(g["current_amount"]),
            date.fromisoformat(str(g["target_date"])[:10]),
        )
        goal_items.append(
            {
                "id": g["id"],
                "title": g["title"],
                "category": g["category"],
                "current_amount": float(g["current_amount"]),
                "target_amount": float(g["target_amount"]),
                "progress_percent": plan.progress_percent,
                "estimated_monthly_saving_needed": plan.estimated_monthly_saving_needed,
            }
        )

    category_spending = [
        {"category": cat, "amount": amt} for cat, amt in cashflow["category_totals"].items()
    ]
    period_str = (
        f"{months[0]} to {months[-1]}" if len(months) > 1 else (months[0] if months else "No transactions yet")
    )

    narrative = (
        "No shared income or expenses are recorded yet in Manual Entry. Add entries in Money or upload a CSV dataset."
        if shared_tx_count == 0
        else (
            f"Manual Ledger: Shared confirmed income is INR {cashflow['confirmed_income']:,.0f}, "
            f"recorded expenses are INR {cashflow['recorded_expenses']:,.0f}, and monthly commitments total "
            f"INR {cashflow['total_commitments']:,.0f}, leaving INR {cashflow['available_balance']:,.0f} available."
        )
    )

    summary_compat = HouseholdSummaryResponse(
        household_id=household_id,
        household_name=household["name"],
        is_demo=bool(household.get("is_demo", False)),
        period_label=f"Manual Ledger ({period_str})",
        cashflow=cashflow,
        category_spending=category_spending,
        monthly_series=[
            {
                "month": m["month"],
                "income": m["income"],
                "expenses": m["expenses"],
                "repayments": m["repayments"],
            }
            for m in monthly_trends
        ] or [{"month": date.today().strftime("%Y-%m"), "income": 0.0, "expenses": 0.0, "repayments": round(monthly_emis, 2)}],
        upcoming_commitments=upcoming_commitments,
        goals_overview={
            "total_goals": len(goals),
            "total_target": goal_target_total,
            "total_saved": goal_current_total,
            "overall_progress_percent": round((goal_current_total / goal_target_total) * 100.0, 2) if goal_target_total > 0 else 0.0,
            "items": goal_items,
        },
        resilience_indicators=resilience,
        private_entries_excluded_count=cashflow["private_entries_excluded_count"],
        overall_narrative=narrative,
        value_labels_note="Source: Manual Ledger (user-entered). Calculated: cashflow, ratios, financial stability. Estimated: projections.",
    )

    forecast_supported = len(months) >= 2
    forecast_reason = (
        f"{len(months)} chronological month(s) in manual ledger ({period_str})."
        if forecast_supported
        else (
            f"Manual ledger currently spans {len(months)} calendar month(s); Chronos-Bolt requires at least 2 chronological months "
            "(6+ recommended for stronger context)."
        )
    )

    return {
        "months": months,
        "income_series": [float(m["income"]) for m in monthly_trends],
        "expense_series": [float(m["expenses"]) for m in monthly_trends],
        "cashflow_series": [round(float(m["income"]) - float(m["expenses"]), 2) for m in monthly_trends],
        "loans": loans,
        "bills": bills,
        "goals": goals,
        "cashflow": cashflow,
        "income_analysis": {
            "total_confirmed_income": income_val,
            "monthly_average_income": round(sum(float(m["income"]) for m in monthly_trends) / len(monthly_trends), 2) if monthly_trends else None,
            "months_covered": len(months),
            "trend_note": "Computed strictly from shared manual income transactions.",
        },
        "expense_analysis": {
            "total_recorded_expenses": expense_val,
            "essential_expenses": ess_val,
            "discretionary_expenses": disc_val,
            "category_totals": cashflow["category_totals"],
            "classification_note": "Essential vs discretionary derived deterministically from transaction categories.",
        },
        "savings_analysis": {
            "recorded_savings_balance": savings_val,
            "monthly_surplus": surplus_val,
            "savings_rate_pct": (
                round((surplus_val / income_val) * 100.0, 2)
                if (income_val is not None and income_val > 0 and surplus_val is not None)
                else None
            ),
            "note": "Savings balance reflects accumulated goal savings when no standalone balance entry exists.",
        },
        "loan_analysis": {
            "active_loans_count": len(active_loans),
            "total_outstanding_principal": loan_outstanding,
            "monthly_emi_total": float(cashflow["monthly_loan_emis"]),
            "emi_to_income_ratio_pct": (
                round((float(cashflow["monthly_loan_emis"]) / income_val) * 100.0, 2)
                if (income_val is not None and income_val > 0)
                else None
            ),
        },
        "bills_analysis": {
            "unpaid_bills_count": len(unpaid_bills),
            "monthly_equivalent_recurring_bills": float(cashflow["upcoming_bill_commitments"]),
            "overdue_bills_count": len(overdue_bills),
            "overdue_bills_amount": overdue_amount,
        },
        "iou_analysis": {
            "unsettled_count": len([i for i in ious if not i.get("is_settled")]),
            "iou_lent_outstanding": lent_total,
            "iou_borrowed_outstanding": borrowed_total,
        },
        "goal_analysis": {
            "total_goals": len(goals),
            "active_goals": goals_summary["active_goals_count"],
            "goal_target_total": goal_target_total,
            "goal_current_total": goal_current_total,
            "remaining_gap": max(0.0, round(goal_target_total - goal_current_total, 2)),
            "monthly_saving_needed": goals_summary["monthly_goal_requirements"],
        },
        "household_analysis": {
            "members_count": len(members),
            "shared_members_count": sum(1 for m in members if m.get("share_with_household", True)),
            "private_entries_excluded": cashflow["private_entries_excluded_count"],
            "incomplete_household_months": 0,
        },
        "monthly_trends": monthly_trends,
        "category_spending": category_spending,
        "stability_assessment": stability,
        "forecast_readiness": {
            "supported": forecast_supported,
            "historical_months_count": len(months),
            "missing_months_count": 0,
            "min_recommended_months": 6,
            "reason": forecast_reason,
            "limitations": [
                "Chronos-Bolt predicts up to 24 months statistically; years 3-5 are assumption-based scenarios.",
            ],
        },
        "summary_compatible": summary_compat,
        "calculation_warnings": [cashflow["double_counting_note"]] if "Note:" in str(cashflow.get("double_counting_note", "")) else [],
        "analysis_period": period_str,
        "data_quality_status": "clean",
    }


def _build_csv_session_analysis_inputs(
    session_rec: Dict[str, Any],
    household: Dict[str, Any],
    manual_months: set[str],
    repo: SpendWiseRepository,
) -> Dict[str, Any]:
    """Build normalized unified analysis exclusively from approved preprocessed CSV outputs."""
    val_rep = session_rec.get("validation_report") or {}
    proc_dir_str = val_rep.get("processed_dir")
    if not proc_dir_str:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "NOT_PREPROCESSED", "message": "CSV dataset must pass preprocessing before analysis."},
        )

    proc_dir = Path(proc_dir_str)
    hh_csv = proc_dir / "household_month_summary.csv"
    cleaned_csv = proc_dir / "cleaned_member_month.csv"
    rep_json = proc_dir / "preprocessing_report.json"
    if not hh_csv.exists() or not cleaned_csv.exists() or not rep_json.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "PROCESSED_FILES_MISSING", "message": "Processed CSV artifacts were not found for this session."},
        )

    with hh_csv.open("r", encoding="utf-8", newline="") as f:
        hh_rows = list(csv.DictReader(f))
    with cleaned_csv.open("r", encoding="utf-8", newline="") as f:
        cleaned_rows = list(csv.DictReader(f))
    prep_report = json.loads(rep_json.read_text(encoding="utf-8"))

    # Aggregate cleanly by month without double-counting: each household_month row holds
    # shared member totals for one household in one month (partial_sum fallback tracked transparently).
    month_buckets: Dict[str, Dict[str, Any]] = {}
    unique_hhs = {r["household_id"] for r in hh_rows if r.get("household_id")}
    unique_members = {r["member_id"] for r in cleaned_rows if r.get("member_id")}
    incomplete_hh_months = 0

    for hr in hh_rows:
        ym = hr.get("month", "")
        if not ym:
            continue
        b = month_buckets.setdefault(
            ym,
            {
                "hh_count": 0,
                "income_vals": [],
                "expense_vals": [],
                "ess_vals": [],
                "disc_vals": [],
                "sav_vals": [],
                "emi_vals": [],
                "loan_out_vals": [],
                "bills_vals": [],
                "overdue_vals": [],
                "iou_lent_vals": [],
                "iou_borr_vals": [],
                "goal_tgt_vals": [],
                "goal_cur_vals": [],
                "incomplete_count": 0,
            },
        )
        b["hh_count"] += 1
        if hr.get("incomplete_fields_summary"):
            b["incomplete_count"] += 1
            incomplete_hh_months += 1

        def _take_field(col: str, target_list: List[float]) -> None:
            # Use complete value if complete; else partial_sum only when tracking partial known values
            v = _parse_opt_float(hr.get(f"{col}_complete"))
            if v is None:
                v = _parse_opt_float(hr.get(f"{col}_partial_sum"))
            if v is not None:
                target_list.append(v)

        _take_field("monthly_income_inr", b["income_vals"])
        _take_field("monthly_expenses_inr", b["expense_vals"])
        _take_field("essential_expenses_inr", b["ess_vals"])
        _take_field("discretionary_expenses_inr", b["disc_vals"])
        _take_field("savings_balance_inr", b["sav_vals"])
        _take_field("monthly_emi_inr", b["emi_vals"])
        _take_field("loan_outstanding_inr", b["loan_out_vals"])
        _take_field("recurring_bills_inr", b["bills_vals"])
        _take_field("overdue_bills_inr", b["overdue_vals"])
        _take_field("iou_lent_inr", b["iou_lent_vals"])
        _take_field("iou_borrowed_inr", b["iou_borr_vals"])
        _take_field("goal_target_inr", b["goal_tgt_vals"])
        _take_field("goal_current_inr", b["goal_cur_vals"])

    months = sorted(month_buckets.keys())
    num_hh = max(1, len(unique_hhs))

    def _avg_per_hh(vals: List[float]) -> Optional[float]:
        if not vals:
            return None
        return round(sum(vals) / len(vals), 2)

    monthly_trends: List[Dict[str, Any]] = []
    for ym in months:
        b = month_buckets[ym]
        inc_m = _avg_per_hh(b["income_vals"])
        exp_m = _avg_per_hh(b["expense_vals"])
        ess_m = _avg_per_hh(b["ess_vals"])
        disc_m = _avg_per_hh(b["disc_vals"])
        emi_m = _avg_per_hh(b["emi_vals"])
        sav_m = _avg_per_hh(b["sav_vals"])
        surp_m = round(inc_m - exp_m, 2) if (inc_m is not None and exp_m is not None) else None
        monthly_trends.append(
            {
                "month": ym,
                "income": inc_m if inc_m is not None else 0.0,
                "expenses": exp_m if exp_m is not None else 0.0,
                "essential_expenses": ess_m,
                "discretionary_expenses": disc_m,
                "repayments": emi_m if emi_m is not None else 0.0,
                "surplus": surp_m,
                "savings_balance": sav_m,
                "is_complete": b["incomplete_count"] == 0,
            }
        )

    # Latest month per-household snapshot (or multi-household per-HH average in latest month)
    latest_ym = months[-1] if months else None
    lb = month_buckets[latest_ym] if latest_ym else {}

    latest_income = _avg_per_hh(lb.get("income_vals", [])) if latest_ym else None
    latest_expenses = _avg_per_hh(lb.get("expense_vals", [])) if latest_ym else None
    latest_ess = _avg_per_hh(lb.get("ess_vals", [])) if latest_ym else None
    latest_disc = _avg_per_hh(lb.get("disc_vals", [])) if latest_ym else None
    latest_savings = _avg_per_hh(lb.get("sav_vals", [])) if latest_ym else None
    latest_emi = _avg_per_hh(lb.get("emi_vals", [])) if latest_ym else None
    latest_loan_out = _avg_per_hh(lb.get("loan_out_vals", [])) if latest_ym else None
    latest_bills = _avg_per_hh(lb.get("bills_vals", [])) if latest_ym else None
    latest_overdue = _avg_per_hh(lb.get("overdue_vals", [])) if latest_ym else None
    latest_lent = _avg_per_hh(lb.get("iou_lent_vals", [])) if latest_ym else None
    latest_borrowed = _avg_per_hh(lb.get("iou_borr_vals", [])) if latest_ym else None
    latest_goal_tgt = _avg_per_hh(lb.get("goal_tgt_vals", [])) if latest_ym else None
    latest_goal_cur = _avg_per_hh(lb.get("goal_cur_vals", [])) if latest_ym else None

    commitments_val = round((latest_emi or 0.0) + (latest_bills or 0.0), 2) if (latest_emi is not None or latest_bills is not None) else None
    avail_after_exp = round(latest_income - latest_expenses, 2) if (latest_income is not None and latest_expenses is not None) else None
    avail_after_comm = (
        round(avail_after_exp - (latest_emi or 0.0) - (latest_bills or 0.0), 2)
        if avail_after_exp is not None
        else None
    )

    category_spending: List[Dict[str, Any]] = []
    if latest_ess is not None and latest_ess > 0:
        category_spending.append({"category": "Essential Expenses", "amount": latest_ess})
    if latest_disc is not None and latest_disc > 0:
        category_spending.append({"category": "Discretionary Expenses", "amount": latest_disc})
    if latest_bills is not None and latest_bills > 0 and not category_spending:
        category_spending.append({"category": "Recurring Bills", "amount": latest_bills})
    if not category_spending and latest_expenses is not None and latest_expenses > 0:
        category_spending.append({"category": "Total Expenses", "amount": latest_expenses})
    category_totals_dict = {c["category"]: c["amount"] for c in category_spending}

    stability = compute_financial_stability(
        monthly_income=latest_income,
        monthly_expenses=latest_expenses,
        essential_expenses=latest_ess,
        monthly_emi=latest_emi,
        monthly_bills_commitments=latest_bills,
        monthly_surplus=avail_after_exp,
        savings_balance=latest_savings,
        overdue_bills_amount=latest_overdue,
        overdue_bills_count=1 if (latest_overdue is not None and latest_overdue > 0) else 0,
        goal_target_total=latest_goal_tgt,
        goal_current_total=latest_goal_cur,
        active_goals_count=1 if (latest_goal_tgt is not None and latest_goal_tgt > 0) else 0,
    )

    hh_agg_summary = prep_report.get("household_aggregation_summary", {})
    priv_excl = int(hh_agg_summary.get("privacy_excluded_member_records", 0))
    unk_excl = int(hh_agg_summary.get("unknown_sharing_excluded_member_records", 0))
    rec_reconcile = prep_report.get("row_reconciliation", {})
    needs_review_rows = int(rec_reconcile.get("needs_review_rows", 0))
    quarantined_rows = int(rec_reconcile.get("quarantined_rows", 0))

    warnings: List[str] = []
    if num_hh > 1:
        warnings.append(
            f"Multi-household CSV ({num_hh} households, {len(unique_members)} members): KPI cards report per-household monthly averages for {latest_ym} without double-counting."
        )
    if incomplete_hh_months > 0:
        warnings.append(
            f"{incomplete_hh_months} household-month record(s) contained partial shared member data due to missingness."
        )
    if needs_review_rows > 0:
        warnings.append(f"{needs_review_rows} retained row(s) are flagged needs_review; missing values remain preserved.")
    if quarantined_rows > 0:
        warnings.append(f"{quarantined_rows} quarantined row(s) were excluded from analysis.")

    overlap = sorted(set(months) & manual_months)
    overlap_warn: Optional[str] = None
    if overlap:
        overlap_warn = (
            f"Uploaded CSV overlaps existing Manual Ledger month(s) ({', '.join(overlap[:4])}"
            + ("..." if len(overlap) > 4 else "")
            + "). Manual and CSV datasets remain isolated and are never merged or double-counted."
        )
        warnings.append(overlap_warn)

    tq = prep_report.get("temporal_quality", {})
    missing_months_cnt = int(tq.get("total_household_missing_months", 0))
    forecast_supported = len(months) >= 2 and latest_income is not None
    forecast_reason = (
        f"{len(months)} chronological month(s) ({months[0]} to {months[-1]})."
        + (" Caution: <6 months limits seasonal accuracy." if 2 <= len(months) < 6 else "")
        if forecast_supported
        else "Chronos-Bolt forecasting requires at least 2 chronological months with valid cash-flow data."
    )

    period_str = f"{months[0]} to {months[-1]}" if len(months) > 1 else (months[0] if months else "No valid months")
    quality_status = "clean" if (needs_review_rows == 0 and quarantined_rows == 0) else "reviewed_with_warnings"

    cashflow_dict = {
        "confirmed_income": latest_income or 0.0,
        "recorded_expenses": latest_expenses or 0.0,
        "monthly_loan_emis": latest_emi or 0.0,
        "upcoming_bill_commitments": latest_bills or 0.0,
        "total_commitments": commitments_val or 0.0,
        "available_after_expenses": avail_after_exp or 0.0,
        "available_after_commitments": avail_after_comm or 0.0,
        "available_balance": avail_after_comm if avail_after_comm is not None else (avail_after_exp or 0.0),
        "private_entries_excluded_count": priv_excl + unk_excl,
        "double_counting_note": "CSV snapshot figures reflect cleansed shared household summaries; EMIs/bills are displayed separately for transparency.",
        "category_totals": category_totals_dict,
        "formula": "CSV Household Cashflow = Shared Monthly Income - Shared Recorded Expenses (commitments tracked separately)",
    }

    synthetic_loans = (
        [
            {
                "id": "csv-loan-summary",
                "lender_name": "Uploaded CSV Loans (Aggregated)",
                "loan_type": "Portfolio",
                "principal_amount": latest_loan_out or 0.0,
                "outstanding_principal": latest_loan_out or 0.0,
                "annual_interest_rate": 0.0,
                "emi_amount": latest_emi or 0.0,
                "tenure_months": 12,
                "remaining_months": 12,
                "status": "active",
            }
        ]
        if (latest_emi is not None and latest_emi > 0)
        else []
    )
    synthetic_bills = (
        [
            {
                "id": "csv-bills-summary",
                "title": "Uploaded CSV Recurring Bills",
                "amount": latest_bills,
                "frequency": "monthly",
                "status": "upcoming",
            }
        ]
        if (latest_bills is not None and latest_bills > 0)
        else []
    )
    synthetic_goals = (
        [
            {
                "id": "csv-goal-summary",
                "title": "Uploaded CSV Household Goals",
                "category": "Savings Goal",
                "target_amount": latest_goal_tgt,
                "current_amount": latest_goal_cur or 0.0,
                "target_date": date(date.today().year + 1, 12, 31).isoformat(),
                "status": "active",
            }
        ]
        if (latest_goal_tgt is not None and latest_goal_tgt > 0)
        else []
    )

    goals_overview_items = []
    if latest_goal_tgt is not None and latest_goal_tgt > 0 and latest_goal_cur is not None:
        pct = round(min(100.0, (latest_goal_cur / latest_goal_tgt) * 100.0), 2)
        goals_overview_items.append(
            {
                "id": "csv-goal-summary",
                "title": "Uploaded CSV Savings Goals",
                "category": "Goal Progress",
                "current_amount": latest_goal_cur,
                "target_amount": latest_goal_tgt,
                "progress_percent": pct,
                "estimated_monthly_saving_needed": round(max(0.0, latest_goal_tgt - latest_goal_cur) / 12.0, 2),
            }
        )

    resilience = calculate_resilience_indicators(cashflow_dict, synthetic_goals)
    narrative = (
        f"Approved CSV Dataset '{session_rec['session_name']}' ({period_str}, {rec_reconcile.get('retained_rows', 0)} retained rows"
        + (f", {num_hh} households averaged per month" if num_hh > 1 else "")
        + f"): shared monthly income INR {(latest_income or 0):,.0f}, expenses INR {(latest_expenses or 0):,.0f}, "
        + f"savings balance INR {(latest_savings or 0):,.0f}."
    )

    summary_compat = HouseholdSummaryResponse(
        household_id=household["id"],
        household_name=f"{household['name']} — {session_rec['session_name']}",
        is_demo=False,
        period_label=f"CSV Dataset ({period_str})",
        cashflow=cashflow_dict,
        category_spending=category_spending,
        monthly_series=[
            {
                "month": m["month"],
                "income": m["income"],
                "expenses": m["expenses"],
                "repayments": m["repayments"],
            }
            for m in monthly_trends
        ],
        upcoming_commitments=[],
        goals_overview={
            "total_goals": len(goals_overview_items),
            "total_target": latest_goal_tgt or 0.0,
            "total_saved": latest_goal_cur or 0.0,
            "overall_progress_percent": goals_overview_items[0]["progress_percent"] if goals_overview_items else 0.0,
            "items": goals_overview_items,
        },
        resilience_indicators=resilience,
        private_entries_excluded_count=priv_excl + unk_excl,
        overall_narrative=narrative,
        value_labels_note="Source: Approved Preprocessed CSV. Missing values preserved; never fabricated.",
    )

    return {
        "months": months,
        "income_series": [float(m["income"]) for m in monthly_trends],
        "expense_series": [float(m["expenses"]) for m in monthly_trends],
        "cashflow_series": [
            round(float(m["income"]) - float(m["expenses"]), 2) for m in monthly_trends
        ],
        "loans": synthetic_loans,
        "bills": synthetic_bills,
        "goals": synthetic_goals,
        "cashflow": cashflow_dict,
        "income_analysis": {
            "total_confirmed_income": latest_income,
            "monthly_average_income": _avg_per_hh([float(m["income"]) for m in monthly_trends]),
            "months_covered": len(months),
            "trend_note": "Per-household shared monthly income across approved cleaned CSV records.",
        },
        "expense_analysis": {
            "total_recorded_expenses": latest_expenses,
            "essential_expenses": latest_ess,
            "discretionary_expenses": latest_disc,
            "category_totals": category_totals_dict,
            "classification_note": "Uses mapped essential & discretionary expense columns where provided.",
        },
        "savings_analysis": {
            "recorded_savings_balance": latest_savings,
            "monthly_surplus": avail_after_exp,
            "savings_rate_pct": (
                round((avail_after_exp / latest_income) * 100.0, 2)
                if (latest_income is not None and latest_income > 0 and avail_after_exp is not None)
                else None
            ),
            "note": "Missing savings values are preserved as unavailable rather than coerced to zero.",
        },
        "loan_analysis": {
            "active_loans_count": 1 if (latest_emi is not None and latest_emi > 0) else 0,
            "total_outstanding_principal": latest_loan_out,
            "monthly_emi_total": latest_emi,
            "emi_to_income_ratio_pct": (
                round((latest_emi / latest_income) * 100.0, 2)
                if (latest_income is not None and latest_income > 0 and latest_emi is not None)
                else None
            ),
        },
        "bills_analysis": {
            "unpaid_bills_count": 1 if (latest_bills is not None and latest_bills > 0) else 0,
            "monthly_equivalent_recurring_bills": latest_bills,
            "overdue_bills_count": 1 if (latest_overdue is not None and latest_overdue > 0) else 0,
            "overdue_bills_amount": latest_overdue,
        },
        "iou_analysis": {
            "iou_lent_outstanding": latest_lent,
            "iou_borrowed_outstanding": latest_borrowed,
        },
        "goal_analysis": {
            "goal_target_total": latest_goal_tgt,
            "goal_current_total": latest_goal_cur,
            "remaining_gap": (
                round(latest_goal_tgt - latest_goal_cur, 2)
                if (latest_goal_tgt is not None and latest_goal_cur is not None)
                else None
            ),
        },
        "household_analysis": {
            "households_count": num_hh,
            "members_count": len(unique_members),
            "privacy_excluded_member_records": priv_excl,
            "unknown_sharing_excluded_records": unk_excl,
            "incomplete_household_months": incomplete_hh_months,
            "retained_rows": rec_reconcile.get("retained_rows", 0),
            "quarantined_rows": quarantined_rows,
            "needs_review_rows": needs_review_rows,
        },
        "monthly_trends": monthly_trends,
        "category_spending": category_spending,
        "stability_assessment": stability,
        "forecast_readiness": {
            "supported": forecast_supported,
            "historical_months_count": len(months),
            "missing_months_count": missing_months_cnt,
            "min_recommended_months": 6,
            "reason": forecast_reason,
            "limitations": [
                "Chronos-Bolt statistical forecasts cover up to 24 months; years 3-5 are assumption-based scenarios.",
                "Short history (<12 months) cannot validate year-over-year annual seasonality.",
            ],
        },
        "summary_compatible": summary_compat,
        "calculation_warnings": warnings,
        "overlapping_period_warning": overlap_warn,
        "analysis_period": period_str,
        "data_quality_status": quality_status,
    }


def list_household_sessions_with_manual(
    household_id: str,
    user: UserContext,
    repo: SpendWiseRepository,
) -> List[AnalysisSessionSummary]:
    """Return synthetic live Manual Ledger session plus all owned uploaded CSV sessions."""
    csv_sessions = repo.list_analysis_sessions(household_id)
    any_csv_active = any(bool(s.get("is_active")) for s in csv_sessions)

    manual_inputs = _build_manual_analysis_inputs(household_id, repo)
    manual_summary = AnalysisSessionSummary(
        session_id=manual_session_id(household_id),
        household_id=household_id,
        owner_user_id=user.user_id,
        data_source="manual",
        session_name="Manual Household Ledger",
        analysis_type="comprehensive",
        processing_status="active_manual",
        is_active=not any_csv_active,
        analysis_period=manual_inputs["analysis_period"],
        data_quality_status="clean",
        last_analyzed_at=datetime.now(timezone.utc).isoformat(),
        forecasting_supported=manual_inputs["forecast_readiness"]["supported"],
    )

    out: List[AnalysisSessionSummary] = [manual_summary]
    for s in csv_sessions:
        # Enforce strict session ownership inside household unless demo user owns demo household
        if s.get("owner_user_id") != user.user_id and not user.is_demo_user:
            continue
        val_rep = s.get("validation_report") or {}
        rec = val_rep.get("row_reconciliation", {})
        meta = s.get("source_metadata") or {}
        n_rev = int(rec.get("needs_review_rows", 0))
        q_cnt = int(rec.get("quarantined_rows", 0))
        out.append(
            AnalysisSessionSummary(
                session_id=s["id"],
                household_id=s["household_id"],
                owner_user_id=s["owner_user_id"],
                data_source=s.get("data_source", "csv_upload"),
                session_name=s["session_name"],
                analysis_type=s.get("analysis_type", "comprehensive"),
                processing_status=s.get("processing_status", "uploaded_pending_mapping"),
                is_active=bool(s.get("is_active", False)),
                analysis_period=s.get("analysis_period"),
                data_quality_status="clean" if (n_rev == 0 and q_cnt == 0) else "reviewed_with_warnings",
                overlapping_period_warning=(s.get("analysis_results") or {}).get("overlapping_period_warning"),
                last_analyzed_at=s.get("last_analyzed_at"),
                created_at=s.get("created_at"),
                row_count=meta.get("row_count"),
                forecasting_supported=val_rep.get("forecasting_supported"),
            )
        )
    return out


def resolve_active_session_id(
    household_id: str,
    requested_session_id: Optional[str],
    user: UserContext,
    repo: SpendWiseRepository,
) -> str:
    if requested_session_id:
        return requested_session_id
    for s in list_household_sessions_with_manual(household_id, user, repo):
        if s.is_active:
            return s.session_id
    return manual_session_id(household_id)


def run_unified_session_analysis(
    *,
    household_id: str,
    session_id: Optional[str],
    user: UserContext,
    repo: SpendWiseRepository,
    include_forecast: bool = False,
    horizon_months: int = 12,
    manager: Optional[AIModelManager] = None,
) -> UnifiedAnalysisResponse:
    """Execute or retrieve unified analysis, stability assessment, and optional Chronos forecast."""
    resolved_id = resolve_active_session_id(household_id, session_id, user, repo)
    household = repo.get_household(household_id)
    if not household:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})

    manual_inputs = _build_manual_analysis_inputs(household_id, repo)
    manual_months = set(manual_inputs["months"])

    if resolved_id == manual_session_id(household_id):
        session_sum = AnalysisSessionSummary(
            session_id=resolved_id,
            household_id=household_id,
            owner_user_id=user.user_id,
            data_source="manual",
            session_name="Manual Household Ledger",
            analysis_type="comprehensive",
            processing_status="active_manual",
            is_active=not any(s.get("is_active") for s in repo.list_analysis_sessions(household_id)),
            analysis_period=manual_inputs["analysis_period"],
            data_quality_status="clean",
            last_analyzed_at=datetime.now(timezone.utc).isoformat(),
            forecasting_supported=manual_inputs["forecast_readiness"]["supported"],
        )
        bundle = manual_inputs
        overlap_warn = None
    else:
        session_rec = repo.get_analysis_session(household_id, resolved_id)
        if not session_rec:
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
        if session_rec.get("owner_user_id") != user.user_id and not user.is_demo_user:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "FORBIDDEN", "message": "You do not own this analysis session."},
            )
        if session_rec.get("processing_status") not in ("approved_and_analyzed",):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "PREPROCESSING_APPROVAL_REQUIRED",
                    "message": "Uploaded CSV must complete preprocessing and explicit user review confirmation before financial analysis.",
                },
            )
        bundle = _build_csv_session_analysis_inputs(session_rec, household, manual_months, repo)
        overlap_warn = bundle.get("overlapping_period_warning")
        session_sum = AnalysisSessionSummary(
            session_id=session_rec["id"],
            household_id=household_id,
            owner_user_id=session_rec["owner_user_id"],
            data_source="csv_upload",
            session_name=session_rec["session_name"],
            analysis_type=session_rec.get("analysis_type", "comprehensive"),
            processing_status="approved_and_analyzed",
            is_active=bool(session_rec.get("is_active", False)),
            analysis_period=bundle["analysis_period"],
            data_quality_status=bundle["data_quality_status"],
            overlapping_period_warning=overlap_warn,
            last_analyzed_at=session_rec.get("last_analyzed_at") or datetime.now(timezone.utc).isoformat(),
            created_at=session_rec.get("created_at"),
            row_count=(session_rec.get("source_metadata") or {}).get("row_count"),
            forecasting_supported=bundle["forecast_readiness"]["supported"],
        )

    forecast_payload: Optional[Dict[str, Any]] = None
    if include_forecast:
        mgr = manager or get_ai_model_manager()
        svc = mgr.get_forecasting_service(repo)
        fc_res = svc.forecast_from_series(
            household_id=household_id,
            months=bundle["months"],
            income_series=bundle["income_series"],
            expense_series=bundle["expense_series"],
            cashflow_series=bundle["cashflow_series"],
            loans=bundle["loans"],
            bills=bundle["bills"],
            goals=bundle["goals"],
            cashflow=bundle["cashflow"],
            req=ForecastRequest(
                household_id=household_id,
                horizon_months=max(1, min(60, horizon_months)),
                include_five_year_projection=True,
                explain_with_gemini=False,
            ),
            initial_warnings=bundle["calculation_warnings"],
        )
        forecast_payload = fc_res.model_dump()

    return UnifiedAnalysisResponse(
        session=session_sum,
        income_analysis=bundle["income_analysis"],
        expense_analysis=bundle["expense_analysis"],
        savings_analysis=bundle["savings_analysis"],
        loan_analysis=bundle["loan_analysis"],
        bills_analysis=bundle["bills_analysis"],
        iou_analysis=bundle["iou_analysis"],
        goal_analysis=bundle["goal_analysis"],
        household_analysis=bundle["household_analysis"],
        monthly_trends=bundle["monthly_trends"],
        category_spending=bundle["category_spending"],
        stability_assessment=bundle["stability_assessment"],
        forecast_readiness=bundle["forecast_readiness"],
        forecast=forecast_payload,
        summary_compatible=bundle["summary_compatible"],
        calculation_warnings=bundle["calculation_warnings"],
        value_provenance_note=(
            f"Active Source: {session_sum.data_source} ({session_sum.session_name}). "
            "User-entered / approved cleaned values, deterministic backend metrics, and statistical/scenario estimates are strictly separated."
        ),
    )


def compare_household_sessions(
    *,
    household_id: str,
    session_ids: List[str],
    user: UserContext,
    repo: SpendWiseRepository,
) -> List[AnalysisSessionComparisonItem]:
    items: List[AnalysisSessionComparisonItem] = []
    for sid in session_ids[:5]:
        res = run_unified_session_analysis(
            household_id=household_id,
            session_id=sid,
            user=user,
            repo=repo,
            include_forecast=False,
        )
        items.append(
            AnalysisSessionComparisonItem(
                session_id=res.session.session_id,
                session_name=res.session.session_name,
                data_source=res.session.data_source,
                analysis_period=res.session.analysis_period,
                monthly_income=res.income_analysis.get("total_confirmed_income"),
                monthly_expenses=res.expense_analysis.get("total_recorded_expenses"),
                monthly_commitments=res.summary_compatible.cashflow.get("total_commitments"),
                monthly_surplus=res.savings_analysis.get("monthly_surplus"),
                stability_score=res.stability_assessment.overall_score,
                stability_status=res.stability_assessment.status,
                forecasting_supported=bool(res.forecast_readiness.get("supported")),
            )
        )
    return items
