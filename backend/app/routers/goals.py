"""Goals CRUD, custom contributions, purchase affordability, and EMI calculators."""

from datetime import date
from typing import Any, Dict, List
from fastapi import APIRouter, Depends, HTTPException, Response, status

from app.models.schemas import (
    AffordabilityRequest,
    AffordabilityResponse,
    EmiRequest,
    EmiResponse,
    GoalContributionCreate,
    GoalContributionResponse,
    GoalCreate,
    GoalResponse,
    GoalUpdate,
    UserContext,
)
from app.services.auth import assert_household_access, assert_household_writer, get_current_user
from app.services.finance_calc import (
    apply_goal_contribution,
    calculate_emi_estimate,
    calculate_goal_plan,
    calculate_household_cashflow,
    evaluate_purchase_affordability,
)
from app.services.repository import SpendWiseRepository, get_repository

router = APIRouter(prefix="/households/{household_id}", tags=["Goals & Calculators"])


def _build_goal_response(goal_row: Dict[str, Any], all_contributions: List[Dict[str, Any]]) -> GoalResponse:
    parsed_date = date.fromisoformat(str(goal_row["target_date"])[:10])
    plan = calculate_goal_plan(
        target_amount=float(goal_row["target_amount"]),
        current_amount=float(goal_row["current_amount"]),
        target_date=parsed_date,
    )
    contribs = [
        GoalContributionResponse(**c)
        for c in all_contributions
        if c["goal_id"] == goal_row["id"]
    ][:10]
    return GoalResponse(**goal_row, plan=plan, recent_contributions=contribs)


@router.get("/goals", response_model=List[GoalResponse])
def list_goals(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[GoalResponse]:
    assert_household_access(household_id, user, repo)
    goals = repo.list_items("goals", household_id)
    contributions = repo.list_items("goal_contributions", household_id, order_by="contribution_date.desc")
    return [_build_goal_response(g, contributions) for g in goals]


@router.post("/goals", response_model=GoalResponse, status_code=status.HTTP_201_CREATED)
def create_goal(
    household_id: str,
    payload: GoalCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> GoalResponse:
    assert_household_writer(household_id, user, repo)
    goal_status = "completed" if payload.current_amount >= payload.target_amount else "active"
    row = repo.insert_item(
        "goals",
        {"household_id": household_id, "status": goal_status, "is_demo": False, **payload.model_dump()},
    )
    return _build_goal_response(row, [])


@router.patch("/goals/{goal_id}", response_model=GoalResponse)
def update_goal(
    household_id: str,
    goal_id: str,
    payload: GoalUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> GoalResponse:
    assert_household_writer(household_id, user, repo)
    updated = repo.update_item("goals", household_id, goal_id, payload.model_dump(exclude_unset=True))
    contributions = repo.list_items("goal_contributions", household_id, order_by="contribution_date.desc")
    return _build_goal_response(updated, contributions)


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(
    household_id: str,
    goal_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    assert_household_writer(household_id, user, repo)
    repo.delete_item("goals", household_id, goal_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/goals/{goal_id}/contributions", response_model=GoalResponse, status_code=status.HTTP_201_CREATED)
def add_goal_contribution(
    household_id: str,
    goal_id: str,
    payload: GoalContributionCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> GoalResponse:
    """Persist a user-entered custom contribution amount and recalculate goal progress."""
    assert_household_writer(household_id, user, repo)
    goal = repo.get_item("goals", household_id, goal_id)
    if not goal:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Goal not found."})

    parsed_date = date.fromisoformat(str(goal["target_date"])[:10])
    new_amount, new_status, _plan = apply_goal_contribution(
        current_amount=float(goal["current_amount"]),
        target_amount=float(goal["target_amount"]),
        contribution_amount=payload.amount,
        target_date=parsed_date,
    )

    repo.insert_item(
        "goal_contributions",
        {
            "goal_id": goal_id,
            "household_id": household_id,
            "member_id": payload.member_id,
            "amount": payload.amount,
            "contribution_date": (payload.contribution_date or date.today()).isoformat(),
            "note": payload.note,
            "is_demo": False,
        },
    )
    updated_goal = repo.update_item(
        "goals",
        household_id,
        goal_id,
        {"current_amount": new_amount, "status": new_status},
    )
    contributions = repo.list_items("goal_contributions", household_id, order_by="contribution_date.desc")
    return _build_goal_response(updated_goal, contributions)


@router.post("/calculators/affordability", response_model=AffordabilityResponse)
def calculate_affordability(
    household_id: str,
    payload: AffordabilityRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> AffordabilityResponse:
    assert_household_access(household_id, user, repo)
    members = {m["id"]: m for m in repo.list_items("household_members", household_id)}
    transactions = repo.list_items("transactions", household_id)
    bills = repo.list_items("bills", household_id)
    loans = repo.list_items("loans", household_id)
    cashflow = calculate_household_cashflow(transactions, bills, loans, members)
    return evaluate_purchase_affordability(payload, cashflow)


@router.post("/calculators/emi", response_model=EmiResponse)
def calculate_emi(
    household_id: str,
    payload: EmiRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> EmiResponse:
    assert_household_access(household_id, user, repo)
    return calculate_emi_estimate(payload)
