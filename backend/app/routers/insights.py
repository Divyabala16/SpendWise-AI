"""Summary, Insights, Save & Benefits, Investments, and Sources endpoints."""

from collections import defaultdict
from datetime import date
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query

from app.models.schemas import (
    BenefitCheckInput,
    HouseholdSummaryResponse,
    InvestmentFilterParams,
    ProjectionRequest,
    ProjectionResponse,
    SaveAndBenefitsResponse,
    SourceCitation,
    UserContext,
)
from app.services.analysis import (
    build_expense_review_flags,
    get_general_savings_strategies_and_products,
    get_investment_comparisons,
    match_official_schemes,
)
from app.services.auth import assert_household_access, get_current_user
from app.services.finance_calc import (
    calculate_goal_plan,
    calculate_household_cashflow,
    calculate_projection_scenarios,
    calculate_resilience_indicators,
)
from app.services.rag import search_approved_sources
from app.services.repository import SpendWiseRepository, get_repository

router = APIRouter(tags=["Summary, Insights & Educational Data"])


def _build_monthly_series(transactions: List[Dict[str, Any]], monthly_loan_emis: float) -> List[Dict[str, Any]]:
    buckets: Dict[str, Dict[str, float]] = defaultdict(lambda: {"income": 0.0, "expenses": 0.0})
    for tx in transactions:
        if tx.get("is_private"):
            continue
        ym = str(tx.get("transaction_date", ""))[:7]
        if not ym:
            continue
        if tx.get("type") == "income":
            buckets[ym]["income"] += float(tx.get("amount", 0.0))
        elif tx.get("type") == "expense":
            buckets[ym]["expenses"] += float(tx.get("amount", 0.0))

    if not buckets:
        ym = date.today().strftime("%Y-%m")
        return [{"month": ym, "income": 0.0, "expenses": 0.0, "repayments": round(monthly_loan_emis, 2)}]

    return [
        {
            "month": ym,
            "income": round(vals["income"], 2),
            "expenses": round(vals["expenses"], 2),
            "repayments": round(monthly_loan_emis, 2),
        }
        for ym, vals in sorted(buckets.items())
    ]


@router.get("/households/{household_id}/summary", response_model=HouseholdSummaryResponse)
def get_household_summary(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> HouseholdSummaryResponse:
    assert_household_access(household_id, user, repo)
    household = repo.get_household(household_id)
    if not household:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})

    members = repo.list_items("household_members", household_id)
    members_by_id = {m["id"]: m for m in members}
    transactions = repo.list_items("transactions", household_id)
    bills = repo.list_items("bills", household_id)
    loans = repo.list_items("loans", household_id)
    goals = repo.list_items("goals", household_id)

    cashflow = calculate_household_cashflow(transactions, bills, loans, members_by_id)
    resilience = calculate_resilience_indicators(cashflow, goals)

    category_spending = [
        {"category": cat, "amount": amt}
        for cat, amt in cashflow["category_totals"].items()
    ]
    monthly_series = _build_monthly_series(transactions, cashflow["monthly_loan_emis"])

    upcoming_commitments: List[Dict[str, Any]] = []
    for b in bills:
        if b.get("status") != "paid":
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
    for l in loans:
        if l.get("status") == "active":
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

    total_goal_target = sum(float(g["target_amount"]) for g in goals)
    total_goal_saved = sum(float(g["current_amount"]) for g in goals)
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

    if cashflow["confirmed_income"] == 0 and cashflow["recorded_expenses"] == 0:
        narrative = (
            "No shared income or expenses are recorded yet. Add your first income or expense in Money "
            "to see your household cash flow, category breakdown, and resilience indicators."
        )
    else:
        narrative = (
            f"Shared confirmed income is INR {cashflow['confirmed_income']:,.0f}, shared recorded expenses are "
            f"INR {cashflow['recorded_expenses']:,.0f}, and monthly loan/bill commitments total INR {cashflow['total_commitments']:,.0f}, "
            f"leaving INR {cashflow['available_balance']:,.0f} available."
        )

    return HouseholdSummaryResponse(
        household_id=household_id,
        household_name=household["name"],
        is_demo=bool(household.get("is_demo", False)),
        period_label="Current Household Ledger",
        cashflow=cashflow,
        category_spending=category_spending,
        monthly_series=monthly_series,
        upcoming_commitments=upcoming_commitments,
        goals_overview={
            "total_goals": len(goals),
            "total_target": round(total_goal_target, 2),
            "total_saved": round(total_goal_saved, 2),
            "overall_progress_percent": round((total_goal_saved / total_goal_target) * 100.0, 2) if total_goal_target > 0 else 0.0,
            "items": goal_items,
        },
        resilience_indicators=resilience,
        private_entries_excluded_count=cashflow["private_entries_excluded_count"],
        overall_narrative=narrative,
        value_labels_note="User-provided: transactions, bills, loans, goal targets. Calculated: cash flow, ratios, monthly goal need. Estimated: scenario projections.",
    )


@router.post("/households/{household_id}/insights/projections", response_model=ProjectionResponse)
def compute_insights_projections(
    household_id: str,
    payload: ProjectionRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> ProjectionResponse:
    assert_household_access(household_id, user, repo)
    return calculate_projection_scenarios(payload)


@router.post("/households/{household_id}/save-and-benefits", response_model=SaveAndBenefitsResponse)
def get_save_and_benefits(
    household_id: str,
    details: Optional[BenefitCheckInput] = None,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> SaveAndBenefitsResponse:
    assert_household_access(household_id, user, repo)
    household = repo.get_household(household_id)
    if not household:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})

    members = repo.list_items("household_members", household_id)
    members_by_id = {m["id"]: m for m in members}
    transactions = repo.list_items("transactions", household_id)
    bills = repo.list_items("bills", household_id)
    loans = repo.list_items("loans", household_id)
    goals = repo.list_items("goals", household_id)

    cashflow = calculate_household_cashflow(transactions, bills, loans, members_by_id)
    is_demo = bool(household.get("is_demo", False))

    flags = build_expense_review_flags(transactions, bills, cashflow, is_demo=is_demo)
    savings_bundle = get_general_savings_strategies_and_products(goals, cashflow)
    schemes = match_official_schemes(
        details or BenefitCheckInput(),
        members=members,
        household_state=household.get("state"),
        is_demo=is_demo,
    )

    return SaveAndBenefitsResponse(
        household_monthly_savings_summary={
            "confirmed_income": cashflow["confirmed_income"],
            "recorded_expenses": cashflow["recorded_expenses"],
            "total_commitments": cashflow["total_commitments"],
            "estimated_monthly_surplus": cashflow["available_balance"],
            "is_sample": is_demo,
        },
        spending_review_flags=flags,
        general_savings_strategies=savings_bundle["strategies"],
        savings_products_comparison=savings_bundle["products"],
        ranking_transparency=savings_bundle["ranking_transparency"],
        schemes=schemes,
    )


@router.get("/investments/comparisons")
def get_investments_page_data(
    goal_horizon: str = Query(default="all", pattern="^(all|short|medium|long)$"),
    risk_tolerance: str = Query(default="all", pattern="^(all|low|moderate|high)$"),
    liquidity_need: str = Query(default="all", pattern="^(all|high|medium|low)$"),
    user: UserContext = Depends(get_current_user),
) -> Dict[str, Any]:
    """Return educational savings & investment comparisons with SEBI disclosures."""
    _ = user
    params = InvestmentFilterParams(
        goal_horizon=goal_horizon,  # type: ignore[arg-type]
        risk_tolerance=risk_tolerance,  # type: ignore[arg-type]
        liquidity_need=liquidity_need,  # type: ignore[arg-type]
    )
    return get_investment_comparisons(params)


@router.get("/sources/search", response_model=List[SourceCitation])
def search_sources(
    q: str = Query(default=""),
    limit: int = Query(default=5, ge=1, le=10),
    user: UserContext = Depends(get_current_user),
) -> List[SourceCitation]:
    _ = user
    return search_approved_sources(q, limit=limit)
