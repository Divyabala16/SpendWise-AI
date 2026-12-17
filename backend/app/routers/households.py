"""Household profile, members, consent, and downloadable report endpoints."""

from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.models.schemas import (
    HouseholdCreate,
    HouseholdMemberCreate,
    HouseholdMemberResponse,
    HouseholdMemberUpdate,
    HouseholdResponse,
    HouseholdUpdate,
    UserContext,
)
from app.services.auth import assert_household_access, assert_household_organizer, get_current_user
from app.services.finance_calc import (
    calculate_goal_plan,
    calculate_household_cashflow,
    calculate_resilience_indicators,
)
from app.services.repository import SpendWiseRepository, get_repository

router = APIRouter(prefix="/households", tags=["Households & Members"])


def _enrich_household(h: Dict[str, Any], repo: SpendWiseRepository) -> HouseholdResponse:
    members = repo.list_items("household_members", h["id"])
    return HouseholdResponse(
        **h,
        members=[HouseholdMemberResponse(**m) for m in members],
    )


@router.get("", response_model=List[HouseholdResponse])
def list_households(
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[HouseholdResponse]:
    households = repo.list_user_households(user.user_id)
    return [_enrich_household(h, repo) for h in households]


@router.post("", response_model=HouseholdResponse, status_code=status.HTTP_201_CREATED)
def create_household(
    payload: HouseholdCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> HouseholdResponse:
    created = repo.create_household(user.user_id, user.display_name, payload.model_dump())
    return _enrich_household(created, repo)


@router.get("/{household_id}", response_model=HouseholdResponse)
def get_household(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> HouseholdResponse:
    assert_household_access(household_id, user, repo)
    h = repo.get_household(household_id)
    if not h:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})
    return _enrich_household(h, repo)


@router.patch("/{household_id}", response_model=HouseholdResponse)
def update_household(
    household_id: str,
    payload: HouseholdUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> HouseholdResponse:
    assert_household_organizer(household_id, user, repo)
    updated = repo.update_household(household_id, payload.model_dump(exclude_unset=True))
    return _enrich_household(updated, repo)


@router.post("/{household_id}/members", response_model=HouseholdMemberResponse, status_code=status.HTTP_201_CREATED)
def add_member(
    household_id: str,
    payload: HouseholdMemberCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> HouseholdMemberResponse:
    assert_household_organizer(household_id, user, repo)
    row = repo.insert_item(
        "household_members",
        {
            "household_id": household_id,
            "user_id": None,
            "status": "active",
            **payload.model_dump(),
        },
    )
    return HouseholdMemberResponse(**row)


@router.patch("/{household_id}/members/{member_id}", response_model=HouseholdMemberResponse)
def update_member(
    household_id: str,
    member_id: str,
    payload: HouseholdMemberUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> HouseholdMemberResponse:
    caller_membership = assert_household_access(household_id, user, repo)
    target_member = repo.get_item("household_members", household_id, member_id)
    if not target_member:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Member not found."})

    if caller_membership.get("role") != "organizer":
        if target_member.get("user_id") != user.user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "INSUFFICIENT_ROLE", "message": "Only household organizers can update other members."},
            )
        if payload.role is not None and payload.role != target_member.get("role"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "INSUFFICIENT_ROLE", "message": "Only household organizers can change member roles."},
            )

    updated = repo.update_item("household_members", household_id, member_id, payload.model_dump(exclude_unset=True))
    return HouseholdMemberResponse(**updated)


@router.delete("/{household_id}/members/{member_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_member(
    household_id: str,
    member_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    assert_household_organizer(household_id, user, repo)
    repo.delete_item("household_members", household_id, member_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete("/{household_id}/data", status_code=status.HTTP_204_NO_CONTENT)
def delete_household_financial_entries(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    """Allow a household organizer to delete all financial entries in their household."""
    assert_household_organizer(household_id, user, repo)
    repo.delete_all_household_user_data(household_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/{household_id}/report")
def download_household_report(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    """Generate a downloadable plain-text/Markdown household financial report."""
    assert_household_access(household_id, user, repo)
    h = repo.get_household(household_id)
    if not h:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})

    members = repo.list_items("household_members", household_id)
    members_by_id = {m["id"]: m for m in members}
    transactions = repo.list_items("transactions", household_id)
    bills = repo.list_items("bills", household_id)
    loans = repo.list_items("loans", household_id)
    goals = repo.list_items("goals", household_id)

    cashflow = calculate_household_cashflow(transactions, bills, loans, members_by_id)
    resilience = calculate_resilience_indicators(cashflow, goals)

    lines = [
        f"# SpendWise AI Household Report: {h['name']}",
        f"Data Label: {'SAMPLE / DEMO DATA' if h.get('is_demo') else 'USER-ENTERED HOUSEHOLD DATA'}",
        f"Currency: {h.get('currency', 'INR')}",
        "",
        "## 1. Cash Flow Summary (Calculated from Shared Entries)",
        f"- Confirmed Shared Income: INR {cashflow['confirmed_income']:,.2f}",
        f"- Shared Recorded Expenses: INR {cashflow['recorded_expenses']:,.2f}",
        f"- Monthly Loan EMIs: INR {cashflow['monthly_loan_emis']:,.2f}",
        f"- Monthly-Equivalent Unpaid Bills: INR {cashflow['upcoming_bill_commitments']:,.2f}",
        f"- Available Balance After Commitments: INR {cashflow['available_balance']:,.2f}",
        f"- Private Entries Excluded: {cashflow['private_entries_excluded_count']}",
        f"- Formula: {cashflow['formula']}",
        "",
        "## 2. Resilience Indicators (Calculated with Caveats)",
    ]
    for ind in resilience:
        lines.append(f"- {ind.name}: {ind.value_display} | Formula: {ind.formula} | Caveat: {ind.caveat}")

    lines.extend(["", "## 3. Savings Goals (User-Entered Targets & Calculated Monthly Need)"])
    if not goals:
        lines.append("- No savings goals recorded yet.")
    else:
        from datetime import date

        for g in goals:
            td = g["target_date"]
            parsed_td = date.fromisoformat(str(td)[:10])
            plan = calculate_goal_plan(float(g["target_amount"]), float(g["current_amount"]), parsed_td)
            lines.append(
                f"- {g['title']} ({g['category']}): INR {float(g['current_amount']):,.0f} / INR {float(g['target_amount']):,.0f} "
                f"({plan.progress_percent}%) | Est. monthly needed: INR {plan.estimated_monthly_saving_needed:,.0f}"
            )

    lines.extend(
        [
            "",
            "---",
            "Note: Values above reflect user-entered data and deterministic backend formulas. "
            "SpendWise AI does not provide personalized investment advice; consult a SEBI-registered Investment Adviser for securities decisions.",
        ]
    )

    content = "\n".join(lines)
    return Response(
        content=content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="spendwise-report-{household_id[:8]}.md"'},
    )
