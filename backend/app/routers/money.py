"""Money tab CRUD endpoints: transactions, bills, loans, and family IOUs."""

from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from app.models.schemas import (
    BillCreate,
    BillResponse,
    BillUpdate,
    IouCreate,
    IouResponse,
    IouUpdate,
    LoanCreate,
    LoanResponse,
    LoanUpdate,
    TransactionCreate,
    TransactionResponse,
    TransactionUpdate,
    UserContext,
)
from app.services.auth import assert_household_access, assert_household_writer, get_current_user
from app.services.repository import SpendWiseRepository, get_repository

router = APIRouter(prefix="/households/{household_id}", tags=["Money (Transactions, Bills, Loans, IOUs)"])


def _is_private_to_another_user(
    tx: Dict[str, Any],
    members: Dict[str, Dict[str, Any]],
    user: UserContext,
) -> bool:
    if not tx.get("is_private"):
        return False
    if tx.get("created_by") == user.user_id:
        return False
    mid = tx.get("member_id")
    if mid and mid in members and members[mid].get("user_id") == user.user_id:
        return False
    if user.is_demo_user and not tx.get("created_by"):
        return False
    return True


# ---------------------------------------------------------------------------
# Transactions
# ---------------------------------------------------------------------------

@router.get("/transactions", response_model=List[TransactionResponse])
def list_transactions(
    household_id: str,
    type: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    member_id: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[TransactionResponse]:
    assert_household_access(household_id, user, repo)
    members = {m["id"]: m for m in repo.list_items("household_members", household_id)}
    rows = repo.list_items("transactions", household_id, order_by="transaction_date.desc")

    results: List[TransactionResponse] = []
    for tx in rows:
        # Enforce private transaction visibility: only show if not private OR belongs to requesting user
        if _is_private_to_another_user(tx, members, user):
            continue
        if type and tx.get("type") != type:
            continue
        if category and tx.get("category", "").lower() != category.lower():
            continue
        if member_id and tx.get("member_id") != member_id:
            continue
        if search:
            q = search.lower()
            if q not in tx.get("description", "").lower() and q not in tx.get("category", "").lower():
                continue

        mid = tx.get("member_id")
        member = members.get(mid) if mid else None
        included = (not tx.get("is_private", False)) and (member.get("share_with_household", True) if member else True)
        results.append(
            TransactionResponse(
                **tx,
                member_name=member["name"] if member else "Household Shared",
                included_in_household_totals=included,
            )
        )

    return results[offset : offset + limit]


@router.post("/transactions", response_model=TransactionResponse, status_code=status.HTTP_201_CREATED)
def create_transaction(
    household_id: str,
    payload: TransactionCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> TransactionResponse:
    assert_household_writer(household_id, user, repo)
    members = {m["id"]: m for m in repo.list_items("household_members", household_id)}
    if payload.member_id and payload.member_id not in members:
        raise HTTPException(status_code=400, detail={"code": "INVALID_MEMBER", "message": "Member does not belong to this household."})

    row = repo.insert_item(
        "transactions",
        {
            "household_id": household_id,
            "created_by": user.user_id,
            "is_demo": False,
            **payload.model_dump(),
        },
    )
    member = members.get(row.get("member_id")) if row.get("member_id") else None
    included = (not row.get("is_private", False)) and (member.get("share_with_household", True) if member else True)
    return TransactionResponse(
        **row,
        member_name=member["name"] if member else "Household Shared",
        included_in_household_totals=included,
    )


@router.patch("/transactions/{transaction_id}", response_model=TransactionResponse)
def update_transaction(
    household_id: str,
    transaction_id: str,
    payload: TransactionUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> TransactionResponse:
    assert_household_writer(household_id, user, repo)
    members = {m["id"]: m for m in repo.list_items("household_members", household_id)}
    existing = repo.get_item("transactions", household_id, transaction_id)
    if not existing:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})
    if _is_private_to_another_user(existing, members, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "PRIVATE_TRANSACTION_FORBIDDEN", "message": "You cannot modify another member's private transaction."},
        )
    if payload.is_private is not None and payload.is_private != existing.get("is_private"):
        if existing.get("created_by") != user.user_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail={"code": "INSUFFICIENT_ROLE", "message": "Only the transaction creator can change privacy settings."},
            )
    if payload.member_id and payload.member_id not in members:
        raise HTTPException(status_code=400, detail={"code": "INVALID_MEMBER", "message": "Member does not belong to this household."})

    updated = repo.update_item("transactions", household_id, transaction_id, payload.model_dump(exclude_unset=True))
    member = members.get(updated.get("member_id")) if updated.get("member_id") else None
    included = (not updated.get("is_private", False)) and (member.get("share_with_household", True) if member else True)
    return TransactionResponse(
        **updated,
        member_name=member["name"] if member else "Household Shared",
        included_in_household_totals=included,
    )


@router.delete("/transactions/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_transaction(
    household_id: str,
    transaction_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    assert_household_writer(household_id, user, repo)
    members = {m["id"]: m for m in repo.list_items("household_members", household_id)}
    existing = repo.get_item("transactions", household_id, transaction_id)
    if not existing:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})
    if _is_private_to_another_user(existing, members, user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "PRIVATE_TRANSACTION_FORBIDDEN", "message": "You cannot delete another member's private transaction."},
        )
    repo.delete_item("transactions", household_id, transaction_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Bills
# ---------------------------------------------------------------------------

@router.get("/bills", response_model=List[BillResponse])
def list_bills(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[BillResponse]:
    assert_household_access(household_id, user, repo)
    rows = repo.list_items("bills", household_id, order_by="next_due_date.asc")
    return [BillResponse(**b) for b in rows]


@router.post("/bills", response_model=BillResponse, status_code=status.HTTP_201_CREATED)
def create_bill(
    household_id: str,
    payload: BillCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> BillResponse:
    assert_household_writer(household_id, user, repo)
    row = repo.insert_item("bills", {"household_id": household_id, "is_demo": False, **payload.model_dump()})
    return BillResponse(**row)


@router.patch("/bills/{bill_id}", response_model=BillResponse)
def update_bill(
    household_id: str,
    bill_id: str,
    payload: BillUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> BillResponse:
    assert_household_writer(household_id, user, repo)
    row = repo.update_item("bills", household_id, bill_id, payload.model_dump(exclude_unset=True))
    return BillResponse(**row)


@router.delete("/bills/{bill_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_bill(
    household_id: str,
    bill_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    assert_household_writer(household_id, user, repo)
    repo.delete_item("bills", household_id, bill_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Loans
# ---------------------------------------------------------------------------

@router.get("/loans", response_model=List[LoanResponse])
def list_loans(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[LoanResponse]:
    assert_household_access(household_id, user, repo)
    rows = repo.list_items("loans", household_id)
    return [LoanResponse(**l) for l in rows]


@router.post("/loans", response_model=LoanResponse, status_code=status.HTTP_201_CREATED)
def create_loan(
    household_id: str,
    payload: LoanCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> LoanResponse:
    assert_household_writer(household_id, user, repo)
    row = repo.insert_item("loans", {"household_id": household_id, "is_demo": False, **payload.model_dump()})
    return LoanResponse(**row)


@router.patch("/loans/{loan_id}", response_model=LoanResponse)
def update_loan(
    household_id: str,
    loan_id: str,
    payload: LoanUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> LoanResponse:
    assert_household_writer(household_id, user, repo)
    row = repo.update_item("loans", household_id, loan_id, payload.model_dump(exclude_unset=True))
    return LoanResponse(**row)


@router.delete("/loans/{loan_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_loan(
    household_id: str,
    loan_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    assert_household_writer(household_id, user, repo)
    repo.delete_item("loans", household_id, loan_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------------------------------------------------------------------------
# Family IOUs
# ---------------------------------------------------------------------------

@router.get("/ious", response_model=List[IouResponse])
def list_ious(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[IouResponse]:
    assert_household_access(household_id, user, repo)
    rows = repo.list_items("ious", household_id)
    return [IouResponse(**i) for i in rows]


@router.post("/ious", response_model=IouResponse, status_code=status.HTTP_201_CREATED)
def create_iou(
    household_id: str,
    payload: IouCreate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> IouResponse:
    assert_household_writer(household_id, user, repo)
    row = repo.insert_item(
        "ious",
        {"household_id": household_id, "is_settled": False, "is_demo": False, **payload.model_dump()},
    )
    return IouResponse(**row)


@router.patch("/ious/{iou_id}", response_model=IouResponse)
def update_iou(
    household_id: str,
    iou_id: str,
    payload: IouUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> IouResponse:
    assert_household_writer(household_id, user, repo)
    row = repo.update_item("ious", household_id, iou_id, payload.model_dump(exclude_unset=True))
    return IouResponse(**row)


@router.delete("/ious/{iou_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_iou(
    household_id: str,
    iou_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    assert_household_writer(household_id, user, repo)
    repo.delete_item("ious", household_id, iou_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
