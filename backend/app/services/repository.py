"""Data repository layer for SpendWise AI.

Supports:
1. Supabase PostgreSQL (via PostgREST using service role key on backend only,
   with strict Python-level membership verification on every household query).
2. Local Demo Store (fictional Indian household data, isolated per user/household)
   when Supabase credentials are not configured in Demo Mode.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
import shutil
import tempfile
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import httpx
from fastapi import HTTPException, status

from app.config import Settings, get_settings


DEMO_USER_ID = "00000000-0000-0000-0000-000000000999"
DEMO_HOUSEHOLD_ID = "d0000000-0000-0000-0000-000000000001"


def _iso_days_ago(days: int) -> str:
    return (date.today() - timedelta(days=days)).isoformat()


def _iso_days_ahead(days: int) -> str:
    return (date.today() + timedelta(days=days)).isoformat()


def _iso_months_ahead(months: int) -> str:
    return (date.today() + timedelta(days=months * 30)).isoformat()


def _build_demo_seed_state() -> Dict[str, Any]:
    """Create a fresh copy of fictional Indian household demo data."""
    now_iso = datetime.now(timezone.utc).isoformat()
    return {
        "profiles": {
            DEMO_USER_ID: {
                "id": DEMO_USER_ID,
                "display_name": "Ananya Sharma (Demo)",
                "preferred_currency": "INR",
                "consent_financial_storage": True,
                "consent_updated_at": now_iso,
            }
        },
        "households": {
            DEMO_HOUSEHOLD_ID: {
                "id": DEMO_HOUSEHOLD_ID,
                "name": "Sharma Family Household (Demo)",
                "city": "Bengaluru",
                "state": "Karnataka",
                "currency": "INR",
                "monthly_budget_target": 95000.0,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            }
        },
        "household_members": [
            {
                "id": "d1000000-0000-0000-0000-000000000001",
                "household_id": DEMO_HOUSEHOLD_ID,
                "user_id": DEMO_USER_ID,
                "name": "Ananya Sharma",
                "relationship": "Household Organizer",
                "role": "organizer",
                "age_group": "adult",
                "is_earner": True,
                "share_with_household": True,
                "status": "active",
            },
            {
                "id": "d1000000-0000-0000-0000-000000000002",
                "household_id": DEMO_HOUSEHOLD_ID,
                "user_id": None,
                "name": "Rohan Sharma",
                "relationship": "Spouse",
                "role": "member",
                "age_group": "adult",
                "is_earner": True,
                "share_with_household": True,
                "status": "active",
            },
            {
                "id": "d1000000-0000-0000-0000-000000000003",
                "household_id": DEMO_HOUSEHOLD_ID,
                "user_id": None,
                "name": "Meera Sharma",
                "relationship": "Mother (Senior)",
                "role": "member",
                "age_group": "senior",
                "is_earner": False,
                "share_with_household": True,
                "status": "active",
            },
            {
                "id": "d1000000-0000-0000-0000-000000000004",
                "household_id": DEMO_HOUSEHOLD_ID,
                "user_id": None,
                "name": "Aarav Sharma",
                "relationship": "Child",
                "role": "viewer",
                "age_group": "child",
                "is_earner": False,
                "share_with_household": True,
                "status": "active",
            },
        ],
        "transactions": [
            {
                "id": "d2000000-0000-0000-0000-000000000001",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "type": "income",
                "category": "Salary",
                "amount": 92000.0,
                "transaction_date": _iso_days_ago(14),
                "description": "Monthly net salary (Sample)",
                "payment_mode": "Bank Transfer",
                "is_recurring": True,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000002",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000002",
                "type": "income",
                "category": "Salary",
                "amount": 68000.0,
                "transaction_date": _iso_days_ago(13),
                "description": "Monthly net salary (Sample)",
                "payment_mode": "Bank Transfer",
                "is_recurring": True,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000003",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "type": "expense",
                "category": "Housing & Rent",
                "amount": 26000.0,
                "transaction_date": _iso_days_ago(11),
                "description": "Apartment maintenance & society dues (Sample)",
                "payment_mode": "UPI",
                "is_recurring": True,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000004",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "type": "expense",
                "category": "Groceries",
                "amount": 14200.0,
                "transaction_date": _iso_days_ago(9),
                "description": "Monthly ration, vegetables & dairy (Sample)",
                "payment_mode": "UPI",
                "is_recurring": False,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000005",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000004",
                "type": "expense",
                "category": "Education",
                "amount": 11500.0,
                "transaction_date": _iso_days_ago(8),
                "description": "School tuition & bus fee (Sample)",
                "payment_mode": "Auto-Debit",
                "is_recurring": True,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000006",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000003",
                "type": "expense",
                "category": "Healthcare",
                "amount": 4800.0,
                "transaction_date": _iso_days_ago(6),
                "description": "Senior health checkup & pharmacy (Sample)",
                "payment_mode": "Debit Card",
                "is_recurring": False,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000007",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000002",
                "type": "expense",
                "category": "Transport & Fuel",
                "amount": 6400.0,
                "transaction_date": _iso_days_ago(5),
                "description": "Metro card & petrol (Sample)",
                "payment_mode": "UPI",
                "is_recurring": False,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000008",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000002",
                "type": "expense",
                "category": "Dining & Subscriptions",
                "amount": 5900.0,
                "transaction_date": _iso_days_ago(3),
                "description": "Streaming bundles & weekend dining (Sample)",
                "payment_mode": "Credit Card",
                "is_recurring": True,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
            {
                "id": "d2000000-0000-0000-0000-000000000009",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "type": "expense",
                "category": "Utilities",
                "amount": 4350.0,
                "transaction_date": _iso_days_ago(2),
                "description": "BESCOM electricity & broadband (Sample)",
                "payment_mode": "UPI",
                "is_recurring": True,
                "is_private": False,
                "is_demo": True,
                "created_by": DEMO_USER_ID,
            },
        ],
        "bills": [
            {
                "id": "d3000000-0000-0000-0000-000000000001",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "title": "Electricity Bill (BESCOM)",
                "category": "Utilities",
                "amount": 3200.0,
                "due_day": 20,
                "next_due_date": _iso_days_ahead(4),
                "frequency": "monthly",
                "is_autopay": False,
                "status": "upcoming",
                "is_demo": True,
            },
            {
                "id": "d3000000-0000-0000-0000-000000000002",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000002",
                "title": "Fiber Broadband & Mobile Family Plan",
                "category": "Utilities",
                "amount": 1850.0,
                "due_day": 24,
                "next_due_date": _iso_days_ahead(8),
                "frequency": "monthly",
                "is_autopay": True,
                "status": "upcoming",
                "is_demo": True,
            },
            {
                "id": "d3000000-0000-0000-0000-000000000003",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000003",
                "title": "Senior Health Insurance Premium (Quarterly)",
                "category": "Insurance",
                "amount": 6500.0,
                "due_day": 28,
                "next_due_date": _iso_days_ahead(12),
                "frequency": "quarterly",
                "is_autopay": False,
                "status": "upcoming",
                "is_demo": True,
            },
        ],
        "loans": [
            {
                "id": "d4000000-0000-0000-0000-000000000001",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "lender_name": "Sample Bank Home Loan",
                "loan_type": "Home Loan",
                "principal_amount": 3500000.0,
                "outstanding_principal": 2480000.0,
                "annual_interest_rate": 8.65,
                "emi_amount": 30700.0,
                "tenure_months": 240,
                "remaining_months": 132,
                "next_emi_date": _iso_days_ahead(6),
                "status": "active",
                "is_demo": True,
            },
            {
                "id": "d4000000-0000-0000-0000-000000000002",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000002",
                "lender_name": "Sample Two-Wheeler / EV Loan",
                "loan_type": "Vehicle Loan",
                "principal_amount": 140000.0,
                "outstanding_principal": 62000.0,
                "annual_interest_rate": 9.5,
                "emi_amount": 4480.0,
                "tenure_months": 36,
                "remaining_months": 15,
                "next_emi_date": _iso_days_ahead(10),
                "status": "active",
                "is_demo": True,
            },
        ],
        "ious": [
            {
                "id": "d5000000-0000-0000-0000-000000000001",
                "household_id": DEMO_HOUSEHOLD_ID,
                "from_member_id": "d1000000-0000-0000-0000-000000000001",
                "to_member_id": None,
                "counterparty_name": "Uncle Rajesh (Sample)",
                "direction": "lent",
                "amount": 15000.0,
                "due_date": _iso_days_ahead(25),
                "notes": "Festival travel advance (Sample)",
                "is_settled": False,
                "is_demo": True,
            },
            {
                "id": "d5000000-0000-0000-0000-000000000002",
                "household_id": DEMO_HOUSEHOLD_ID,
                "from_member_id": "d1000000-0000-0000-0000-000000000002",
                "to_member_id": None,
                "counterparty_name": "Cousin Kavya (Sample)",
                "direction": "borrowed",
                "amount": 8000.0,
                "due_date": _iso_days_ahead(15),
                "notes": "Shared appliance delivery split (Sample)",
                "is_settled": False,
                "is_demo": True,
            },
        ],
        "goals": [
            {
                "id": "d6000000-0000-0000-0000-000000000001",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "title": "6-Month Household Emergency Fund",
                "category": "Emergency Fund",
                "target_amount": 450000.0,
                "current_amount": 285000.0,
                "target_date": _iso_months_ahead(10),
                "priority": "essential",
                "status": "active",
                "is_demo": True,
            },
            {
                "id": "d6000000-0000-0000-0000-000000000002",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000004",
                "title": "Aarav High School & College Corpus",
                "category": "Education",
                "target_amount": 600000.0,
                "current_amount": 190000.0,
                "target_date": _iso_months_ahead(36),
                "priority": "important",
                "status": "active",
                "is_demo": True,
            },
            {
                "id": "d6000000-0000-0000-0000-000000000003",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000003",
                "title": "Parents Medical Reserve",
                "category": "Healthcare",
                "target_amount": 200000.0,
                "current_amount": 125000.0,
                "target_date": _iso_months_ahead(8),
                "priority": "essential",
                "status": "active",
                "is_demo": True,
            },
        ],
        "goal_contributions": [
            {
                "id": "d7000000-0000-0000-0000-000000000001",
                "goal_id": "d6000000-0000-0000-0000-000000000001",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000001",
                "amount": 15000.0,
                "contribution_date": _iso_days_ago(10),
                "note": "Monthly emergency transfer (Sample)",
                "is_demo": True,
            },
            {
                "id": "d7000000-0000-0000-0000-000000000002",
                "goal_id": "d6000000-0000-0000-0000-000000000002",
                "household_id": DEMO_HOUSEHOLD_ID,
                "member_id": "d1000000-0000-0000-0000-000000000002",
                "amount": 10000.0,
                "contribution_date": _iso_days_ago(10),
                "note": "Education goal allocation (Sample)",
                "is_demo": True,
            },
        ],
        "chat_sessions": [],
        "chat_messages": [],
        "analysis_sessions": [],
    }


class SpendWiseRepository:
    """Data access layer supporting Supabase PostgREST and local Demo Mode store."""

    def __init__(self, settings: Settings, use_memory: Optional[bool] = None):
        self.settings = settings
        self.use_memory = (
            (settings.is_local_demo_active or not settings.is_supabase_configured)
            if use_memory is None
            else use_memory
        )
        self._store: Dict[str, Any] = _build_demo_seed_state() if self.use_memory else {}
        # Store runtime uploaded/preprocessed session files outside backend/ source tree so `uvicorn --reload` never aborts active requests on upload
        self._runtime_session_dir = Path(tempfile.gettempdir()) / "spendwise_ai_runtime_sessions"
        self._local_analysis_sessions: Dict[str, Dict[str, Any]] = {}

    def reset_demo_state(self) -> None:
        if self.use_memory:
            self._store = _build_demo_seed_state()
        self._local_analysis_sessions.clear()

    # ------------------------------------------------------------------
    # Supabase PostgREST Helpers
    # ------------------------------------------------------------------

    def _sb_headers(self) -> Dict[str, str]:
        key = self.settings.supabase_service_role_key.strip()
        headers: Dict[str, str] = {
            "apikey": key,
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        }
        # Legacy service_role keys are JWTs and must also be sent in Authorization: Bearer.
        # New Supabase Secret keys (sb_secret_...) are opaque non-JWT API keys and must
        # only be sent in the apikey header.
        if key and not key.startswith("sb_"):
            headers["Authorization"] = f"Bearer {key}"
        return headers

    def _sb_request(
        self,
        method: str,
        table: str,
        params: Optional[Dict[str, str]] = None,
        json_body: Optional[Any] = None,
    ) -> Any:
        url = f"{self.settings.supabase_url.rstrip('/')}/rest/v1/{table}"
        try:
            with httpx.Client(timeout=15.0) as client:
                resp = client.request(method, url, headers=self._sb_headers(), params=params, json=json_body)
        except httpx.HTTPError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={"code": "DATABASE_UNREACHABLE", "message": f"Supabase request failed: {exc}"},
            ) from exc

        if resp.status_code >= 400:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail={"code": "DATABASE_ERROR", "message": f"Supabase error ({resp.status_code}): {resp.text}"},
            )
        if not resp.text:
            return []
        return resp.json()

    # ------------------------------------------------------------------
    # Profiles & Membership
    # ------------------------------------------------------------------

    def get_or_create_profile(self, user_id: str, display_name: str) -> Dict[str, Any]:
        if self.use_memory:
            prof = self._store["profiles"].get(user_id)
            if not prof:
                prof = {
                    "id": user_id,
                    "display_name": display_name,
                    "preferred_currency": "INR",
                    "consent_financial_storage": False,
                    "consent_updated_at": None,
                }
                self._store["profiles"][user_id] = prof
            return copy.deepcopy(prof)

        rows = self._sb_request("GET", "profiles", params={"id": f"eq.{user_id}", "select": "*"})
        if rows:
            return rows[0]
        created = self._sb_request(
            "POST",
            "profiles",
            json_body={
                "id": user_id,
                "display_name": display_name,
                "preferred_currency": "INR",
                "consent_financial_storage": False,
            },
        )
        return created[0]

    def update_profile(self, user_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        payload = {k: v for k, v in updates.items() if v is not None}
        if "consent_financial_storage" in payload:
            payload["consent_updated_at"] = datetime.now(timezone.utc).isoformat()

        if self.use_memory:
            prof = self.get_or_create_profile(user_id, "Family Organizer")
            prof.update(payload)
            self._store["profiles"][user_id] = prof
            return copy.deepcopy(prof)

        rows = self._sb_request("PATCH", "profiles", params={"id": f"eq.{user_id}"}, json_body=payload)
        if not rows:
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Profile not found."})
        return rows[0]

    def get_user_household_membership(self, household_id: str, user_id: str) -> Optional[Dict[str, Any]]:
        """Return the active household_members record for user_id in household_id, or None."""
        if self.use_memory:
            for m in self._store["household_members"]:
                if m["household_id"] == household_id and m.get("user_id") == user_id and m.get("status") == "active":
                    return copy.deepcopy(m)
            return None
        rows = self._sb_request(
            "GET",
            "household_members",
            params={
                "household_id": f"eq.{household_id}",
                "user_id": f"eq.{user_id}",
                "status": "eq.active",
                "select": "*",
            },
        )
        return rows[0] if rows else None

    def is_user_household_member(self, household_id: str, user_id: str) -> bool:
        return self.get_user_household_membership(household_id, user_id) is not None

    def list_user_households(self, user_id: str) -> List[Dict[str, Any]]:
        if self.use_memory:
            member_hids = {
                m["household_id"]
                for m in self._store["household_members"]
                if m.get("user_id") == user_id and m.get("status") == "active"
            }
            return [copy.deepcopy(h) for hid, h in self._store["households"].items() if hid in member_hids]

        member_rows = self._sb_request(
            "GET",
            "household_members",
            params={"user_id": f"eq.{user_id}", "status": "eq.active", "select": "household_id"},
        )
        hids = [m["household_id"] for m in member_rows]
        if not hids:
            return []
        in_clause = f"({','.join(hids)})"
        return self._sb_request("GET", "households", params={"id": f"in.{in_clause}", "select": "*"})

    def get_household(self, household_id: str) -> Optional[Dict[str, Any]]:
        if self.use_memory:
            h = self._store["households"].get(household_id)
            return copy.deepcopy(h) if h else None
        rows = self._sb_request("GET", "households", params={"id": f"eq.{household_id}", "select": "*"})
        return rows[0] if rows else None

    def create_household(self, user_id: str, display_name: str, data: Dict[str, Any]) -> Dict[str, Any]:
        hid = str(uuid.uuid4())
        household = {
            "id": hid,
            "name": data["name"],
            "city": data.get("city"),
            "state": data.get("state"),
            "currency": "INR",
            "monthly_budget_target": data.get("monthly_budget_target"),
            "is_demo": False,
            "created_by": user_id,
        }
        member = {
            "id": str(uuid.uuid4()),
            "household_id": hid,
            "user_id": user_id,
            "name": display_name,
            "relationship": "Household Organizer",
            "role": "organizer",
            "age_group": "adult",
            "is_earner": True,
            "share_with_household": True,
            "status": "active",
        }
        if self.use_memory:
            self._store["households"][hid] = household
            self._store["household_members"].append(member)
            return copy.deepcopy(household)

        created_h = self._sb_request("POST", "households", json_body=household)[0]
        self._sb_request("POST", "household_members", json_body=member)
        return created_h

    def update_household(self, household_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        payload = {k: v for k, v in updates.items() if v is not None}
        if self.use_memory:
            h = self._store["households"].get(household_id)
            if not h:
                raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})
            h.update(payload)
            return copy.deepcopy(h)
        rows = self._sb_request("PATCH", "households", params={"id": f"eq.{household_id}"}, json_body=payload)
        if not rows:
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Household not found."})
        return rows[0]

    # ------------------------------------------------------------------
    # Generic Household-Scoped Collection Helpers
    # ------------------------------------------------------------------

    def list_items(self, table: str, household_id: str, order_by: Optional[str] = None) -> List[Dict[str, Any]]:
        if self.use_memory:
            rows = [copy.deepcopy(r) for r in self._store[table] if r["household_id"] == household_id]
            if table == "transactions":
                rows.sort(key=lambda r: str(r.get("transaction_date", "")), reverse=True)
            elif table == "bills":
                rows.sort(key=lambda r: str(r.get("next_due_date", "")))
            elif table == "goal_contributions":
                rows.sort(key=lambda r: str(r.get("contribution_date", "")), reverse=True)
            return rows

        params: Dict[str, str] = {"household_id": f"eq.{household_id}", "select": "*"}
        if order_by:
            params["order"] = order_by
        return self._sb_request("GET", table, params=params)

    def get_item(self, table: str, household_id: str, item_id: str) -> Optional[Dict[str, Any]]:
        if self.use_memory:
            for row in self._store[table]:
                if row["id"] == item_id and row["household_id"] == household_id:
                    return copy.deepcopy(row)
            return None
        rows = self._sb_request(
            "GET",
            table,
            params={"id": f"eq.{item_id}", "household_id": f"eq.{household_id}", "select": "*"},
        )
        return rows[0] if rows else None

    def insert_item(self, table: str, payload: Dict[str, Any]) -> Dict[str, Any]:
        row = {"id": str(uuid.uuid4()), **payload}
        if self.use_memory:
            self._store[table].append(copy.deepcopy(row))
            return row
        # Convert date objects to iso strings
        serializable = {k: (v.isoformat() if isinstance(v, (date, datetime)) else v) for k, v in row.items()}
        return self._sb_request("POST", table, json_body=serializable)[0]

    def update_item(self, table: str, household_id: str, item_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        clean = {
            k: (v.isoformat() if isinstance(v, (date, datetime)) else v)
            for k, v in updates.items()
            if v is not None
        }
        if self.use_memory:
            for row in self._store[table]:
                if row["id"] == item_id and row["household_id"] == household_id:
                    row.update(clean)
                    return copy.deepcopy(row)
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": f"Item not found in {table}."})

        rows = self._sb_request(
            "PATCH",
            table,
            params={"id": f"eq.{item_id}", "household_id": f"eq.{household_id}"},
            json_body=clean,
        )
        if not rows:
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": f"Item not found in {table}."})
        return rows[0]

    def delete_item(self, table: str, household_id: str, item_id: str) -> None:
        if self.use_memory:
            before = len(self._store[table])
            self._store[table] = [
                row for row in self._store[table] if not (row["id"] == item_id and row["household_id"] == household_id)
            ]
            if len(self._store[table]) == before:
                raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": f"Item not found in {table}."})
            return

        rows = self._sb_request(
            "DELETE",
            table,
            params={"id": f"eq.{item_id}", "household_id": f"eq.{household_id}"},
        )
        if not rows:
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": f"Item not found in {table}."})

    def delete_all_household_user_data(self, household_id: str) -> None:
        """Allow users to wipe their financial entries inside a household (data deletion control)."""
        tables = ["goal_contributions", "goals", "ious", "loans", "bills", "transactions", "chat_messages", "chat_sessions"]
        if self.use_memory:
            for tbl in tables:
                self._store[tbl] = [r for r in self._store[tbl] if r["household_id"] != household_id]
            self._store["analysis_sessions"] = [
                r for r in self._store.get("analysis_sessions", []) if r["household_id"] != household_id
            ]
        else:
            for tbl in tables:
                self._sb_request("DELETE", tbl, params={"household_id": f"eq.{household_id}"})
            self._try_sb_delete_all_analysis_sessions(household_id)

        # Remove private uploaded session artifacts for this household
        hh_dir = (self._runtime_session_dir / self._safe_segment(household_id)).resolve()
        if hh_dir.is_relative_to(self._runtime_session_dir.resolve()) and hh_dir.exists():
            shutil.rmtree(hh_dir, ignore_errors=True)

    # ------------------------------------------------------------------
    # Analysis Sessions & Private Storage Helpers
    # ------------------------------------------------------------------

    @staticmethod
    def _safe_segment(raw: str) -> str:
        cleaned = "".join(ch for ch in raw if ch.isalnum() or ch in ("-", "_"))
        if not cleaned:
            raise HTTPException(status_code=400, detail={"code": "INVALID_ID", "message": "Invalid identifier."})
        return cleaned

    def get_session_storage_dir(self, household_id: str, session_id: str, create: bool = True) -> Path:
        base = self._runtime_session_dir.resolve()
        target = (base / self._safe_segment(household_id) / self._safe_segment(session_id)).resolve()
        if not target.is_relative_to(base):
            raise HTTPException(status_code=400, detail={"code": "INVALID_PATH", "message": "Invalid session path."})
        if create:
            target.mkdir(parents=True, exist_ok=True)
        return target

    def _is_missing_analysis_table_error(self, exc: HTTPException) -> bool:
        msg = str(exc.detail)
        return exc.status_code == status.HTTP_502_BAD_GATEWAY and (
            "PGRST205" in msg or "analysis_sessions" in msg or "does not exist" in msg.lower()
        )

    def _try_sb_delete_all_analysis_sessions(self, household_id: str) -> None:
        try:
            self._sb_request("DELETE", "analysis_sessions", params={"household_id": f"eq.{household_id}"})
        except HTTPException as exc:
            if not self._is_missing_analysis_table_error(exc):
                raise
        self._local_analysis_sessions = {
            k: v for k, v in self._local_analysis_sessions.items() if v.get("household_id") != household_id
        }

    def _write_session_meta_snapshot(self, record: Dict[str, Any]) -> None:
        """Persist non-secret session metadata JSON alongside session artifacts for reload resilience."""
        try:
            sess_dir = self.get_session_storage_dir(record["household_id"], record["id"], create=True)
            (sess_dir / "session_meta.json").write_text(json.dumps(record, default=str), encoding="utf-8")
        except Exception:
            pass

    def _load_disk_analysis_sessions(self, household_id: str) -> List[Dict[str, Any]]:
        hh_dir = (self._runtime_session_dir / self._safe_segment(household_id)).resolve()
        if not hh_dir.is_relative_to(self._runtime_session_dir.resolve()) or not hh_dir.exists():
            return []
        loaded: List[Dict[str, Any]] = []
        for meta_file in hh_dir.glob("*/session_meta.json"):
            try:
                loaded.append(json.loads(meta_file.read_text(encoding="utf-8")))
            except Exception:
                continue
        return loaded

    def list_analysis_sessions(self, household_id: str) -> List[Dict[str, Any]]:
        if self.use_memory:
            in_mem = {
                r["id"]: copy.deepcopy(r)
                for r in self._store.get("analysis_sessions", [])
                if r.get("household_id") == household_id
            }
            for disk_rec in self._load_disk_analysis_sessions(household_id):
                if disk_rec.get("id") and disk_rec["id"] not in in_mem:
                    in_mem[disk_rec["id"]] = disk_rec
                    self._store.setdefault("analysis_sessions", []).append(copy.deepcopy(disk_rec))
            rows = list(in_mem.values())
            rows.sort(key=lambda r: str(r.get("created_at", "")), reverse=True)
            return rows
        try:
            return self._sb_request(
                "GET",
                "analysis_sessions",
                params={"household_id": f"eq.{household_id}", "order": "created_at.desc", "select": "*"},
            )
        except HTTPException as exc:
            if not self._is_missing_analysis_table_error(exc):
                raise
            in_mem = {
                k: copy.deepcopy(v)
                for k, v in self._local_analysis_sessions.items()
                if v.get("household_id") == household_id
            }
            for disk_rec in self._load_disk_analysis_sessions(household_id):
                if disk_rec.get("id") and disk_rec["id"] not in in_mem:
                    in_mem[disk_rec["id"]] = disk_rec
                    self._local_analysis_sessions[disk_rec["id"]] = copy.deepcopy(disk_rec)
            rows = list(in_mem.values())
            rows.sort(key=lambda r: str(r.get("created_at", "")), reverse=True)
            return rows

    def get_analysis_session(self, household_id: str, session_id: str) -> Optional[Dict[str, Any]]:
        if self.use_memory:
            for r in self._store.get("analysis_sessions", []):
                if r.get("id") == session_id and r.get("household_id") == household_id:
                    return copy.deepcopy(r)
            for disk_rec in self._load_disk_analysis_sessions(household_id):
                if disk_rec.get("id") == session_id:
                    self._store.setdefault("analysis_sessions", []).append(copy.deepcopy(disk_rec))
                    return disk_rec
            return None
        try:
            rows = self._sb_request(
                "GET",
                "analysis_sessions",
                params={"id": f"eq.{session_id}", "household_id": f"eq.{household_id}", "select": "*"},
            )
            return rows[0] if rows else None
        except HTTPException as exc:
            if not self._is_missing_analysis_table_error(exc):
                raise
            rec = self._local_analysis_sessions.get(session_id)
            if rec and rec.get("household_id") == household_id:
                return copy.deepcopy(rec)
            for disk_rec in self._load_disk_analysis_sessions(household_id):
                if disk_rec.get("id") == session_id:
                    self._local_analysis_sessions[session_id] = copy.deepcopy(disk_rec)
                    return disk_rec
            return None

    def create_analysis_session(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        now_iso = datetime.now(timezone.utc).isoformat()
        row = {
            "id": payload.get("id") or str(uuid.uuid4()),
            "created_at": now_iso,
            "updated_at": now_iso,
            **payload,
        }
        if self.use_memory:
            self._store.setdefault("analysis_sessions", []).append(copy.deepcopy(row))
            self._write_session_meta_snapshot(row)
            return copy.deepcopy(row)
        try:
            return self._sb_request("POST", "analysis_sessions", json_body=row)[0]
        except HTTPException as exc:
            if not self._is_missing_analysis_table_error(exc):
                raise
            self._local_analysis_sessions[row["id"]] = copy.deepcopy(row)
            self._write_session_meta_snapshot(row)
            return copy.deepcopy(row)

    def update_analysis_session(self, household_id: str, session_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        clean = {k: v for k, v in updates.items() if k not in ("id", "household_id", "owner_user_id")}
        clean["updated_at"] = datetime.now(timezone.utc).isoformat()
        if self.use_memory:
            existing = self.get_analysis_session(household_id, session_id)
            if existing:
                for r in self._store.get("analysis_sessions", []):
                    if r.get("id") == session_id and r.get("household_id") == household_id:
                        r.update(copy.deepcopy(clean))
                        self._write_session_meta_snapshot(r)
                        return copy.deepcopy(r)
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
        try:
            rows = self._sb_request(
                "PATCH",
                "analysis_sessions",
                params={"id": f"eq.{session_id}", "household_id": f"eq.{household_id}"},
                json_body=clean,
            )
            if not rows:
                raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
            return rows[0]
        except HTTPException as exc:
            if not self._is_missing_analysis_table_error(exc):
                raise
            rec = self.get_analysis_session(household_id, session_id)
            if not rec or rec.get("household_id") != household_id:
                raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
            self._local_analysis_sessions[session_id] = copy.deepcopy(rec)
            self._local_analysis_sessions[session_id].update(copy.deepcopy(clean))
            self._write_session_meta_snapshot(self._local_analysis_sessions[session_id])
            return copy.deepcopy(self._local_analysis_sessions[session_id])

    def set_active_analysis_session(self, household_id: str, session_id: Optional[str]) -> None:
        """Mark only `session_id` active (or deactivate all CSV sessions when `session_id` is manual)."""
        sessions = self.list_analysis_sessions(household_id)
        for s in sessions:
            should_be_active = (session_id is not None and s["id"] == session_id)
            if bool(s.get("is_active")) != should_be_active:
                self.update_analysis_session(household_id, s["id"], {"is_active": should_be_active})

    def delete_analysis_session(self, household_id: str, session_id: str) -> None:
        if self.use_memory:
            sessions = self._store.get("analysis_sessions", [])
            before = len(sessions)
            self._store["analysis_sessions"] = [
                r for r in sessions if not (r.get("id") == session_id and r.get("household_id") == household_id)
            ]
            if len(self._store["analysis_sessions"]) == before:
                raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
        else:
            try:
                rows = self._sb_request(
                    "DELETE",
                    "analysis_sessions",
                    params={"id": f"eq.{session_id}", "household_id": f"eq.{household_id}"},
                )
                if not rows:
                    raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
            except HTTPException as exc:
                if not self._is_missing_analysis_table_error(exc):
                    raise
                rec = self._local_analysis_sessions.get(session_id)
                if not rec or rec.get("household_id") != household_id:
                    raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
                del self._local_analysis_sessions[session_id]

        sess_dir = self.get_session_storage_dir(household_id, session_id, create=False)
        if sess_dir.exists():
            shutil.rmtree(sess_dir, ignore_errors=True)


_repo_singleton: Optional[SpendWiseRepository] = None


def get_repository() -> SpendWiseRepository:
    global _repo_singleton
    if _repo_singleton is None:
        _repo_singleton = SpendWiseRepository(get_settings())
    return _repo_singleton
