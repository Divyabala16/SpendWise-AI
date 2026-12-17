"""Integration tests for FastAPI endpoints, household isolation, CRUD, and chatbot safety."""

from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app
from app.models.schemas import UserContext
from app.services.auth import get_current_user
from app.services.chat_service import ChatService
from app.services.repository import DEMO_HOUSEHOLD_ID, DEMO_USER_ID, SpendWiseRepository, get_repository


def _make_test_client(user_id: str = DEMO_USER_ID, is_demo: bool = True, repo: SpendWiseRepository | None = None):
    settings = Settings(demo_mode=True, supabase_url="", supabase_service_role_key="", gemini_api_key="")
    shared_repo = repo or SpendWiseRepository(settings, use_memory=True)

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_repository] = lambda: shared_repo
    app.dependency_overrides[get_current_user] = lambda: UserContext(
        user_id=user_id,
        email=f"{user_id}@test.local",
        display_name="Test Organizer",
        is_demo_user=is_demo,
    )
    return TestClient(app), shared_repo


def test_transaction_create_edit_delete_refreshes_summary() -> None:
    client, _repo = _make_test_client()

    before = client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/summary").json()
    before_expenses = before["cashflow"]["recorded_expenses"]
    before_avail = before["cashflow"]["available_balance"]

    # Create transaction
    create_resp = client.post(
        f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/transactions",
        json={
            "type": "expense",
            "category": "Groceries",
            "amount": 2500.0,
            "transaction_date": date.today().isoformat(),
            "description": "Extra weekend market run",
            "payment_mode": "UPI",
            "is_recurring": False,
            "is_private": False,
        },
    )
    assert create_resp.status_code == 201
    tx_id = create_resp.json()["id"]

    after_create = client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/summary").json()
    assert after_create["cashflow"]["recorded_expenses"] == before_expenses + 2500.0
    assert after_create["cashflow"]["available_balance"] == before_avail - 2500.0

    # Edit transaction
    patch_resp = client.patch(
        f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/transactions/{tx_id}",
        json={"amount": 1500.0, "description": "Updated market run"},
    )
    assert patch_resp.status_code == 200
    assert patch_resp.json()["amount"] == 1500.0

    # Delete transaction and verify summary returns to original totals
    del_resp = client.delete(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/transactions/{tx_id}")
    assert del_resp.status_code == 204

    after_delete = client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/summary").json()
    assert after_delete["cashflow"]["recorded_expenses"] == before_expenses
    assert after_delete["cashflow"]["available_balance"] == before_avail
    app.dependency_overrides.clear()


def test_custom_goal_contribution_persists_and_recalculates_progress() -> None:
    client, _repo = _make_test_client()

    goal_resp = client.post(
        f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/goals",
        json={
            "title": "Laptop Upgrade",
            "category": "Education",
            "target_amount": 80000.0,
            "current_amount": 20000.0,
            "target_date": (date.today() + timedelta(days=180)).isoformat(),
            "priority": "important",
        },
    )
    assert goal_resp.status_code == 201
    goal_id = goal_resp.json()["id"]

    # Custom user-entered amount (e.g. 7350)
    contrib_resp = client.post(
        f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/goals/{goal_id}/contributions",
        json={"amount": 7350.0, "note": "Bonus allocation"},
    )
    assert contrib_resp.status_code == 201
    updated = contrib_resp.json()
    assert updated["current_amount"] == 27350.0
    assert updated["plan"]["amount_remaining"] == 52650.0
    assert updated["recent_contributions"][0]["amount"] == 7350.0
    app.dependency_overrides.clear()


def test_cross_household_access_is_denied_with_403() -> None:
    # User A sets up repository with demo household; User B is a completely different user
    client_b, _repo = _make_test_client(user_id="user-b-9999", is_demo=False)

    # Create User B's own household
    b_house = client_b.post("/api/v1/households", json={"name": "User B Household"}).json()
    assert b_house["name"] == "User B Household"

    # Attempt to read User A's / Demo household endpoints -> MUST return 403 Forbidden
    assert client_b.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}").status_code == 403
    assert client_b.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/summary").status_code == 403
    assert client_b.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/transactions").status_code == 403
    assert (
        client_b.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/transactions",
            json={"type": "expense", "category": "Food", "amount": 100, "transaction_date": date.today().isoformat()},
        ).status_code
        == 403
    )
    assert client_b.post(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/chat/messages", json={"message": "Show summary"}).status_code == 403
    app.dependency_overrides.clear()


def test_private_transactions_hidden_from_other_household_members_and_shared_totals() -> None:
    settings = Settings(demo_mode=True, supabase_url="", supabase_service_role_key="", gemini_api_key="")
    repo = SpendWiseRepository(settings, use_memory=True)

    # Create household owned by Member A and add Member B
    h = repo.create_household("user-a", "Member A", {"name": "Shared Family"})
    hid = h["id"]
    repo.insert_item(
        "household_members",
        {
            "household_id": hid,
            "user_id": "user-b",
            "name": "Member B",
            "relationship": "Spouse",
            "role": "member",
            "age_group": "adult",
            "is_earner": True,
            "share_with_household": True,
            "status": "active",
        },
    )

    # Member A records 1 shared income and 1 private expense
    client_a, _ = _make_test_client(user_id="user-a", is_demo=False, repo=repo)
    assert (
        client_a.post(
            f"/api/v1/households/{hid}/transactions",
            json={"type": "income", "category": "Salary", "amount": 50000, "transaction_date": date.today().isoformat(), "is_private": False},
        ).status_code
        == 201
    )
    assert (
        client_a.post(
            f"/api/v1/households/{hid}/transactions",
            json={"type": "expense", "category": "Personal", "amount": 12000, "transaction_date": date.today().isoformat(), "description": "Private gift", "is_private": True},
        ).status_code
        == 201
    )
    a_txs = client_a.get(f"/api/v1/households/{hid}/transactions").json()
    assert len(a_txs) == 2

    # Member B in the same household should ONLY see the shared transaction, and summary excludes the private expense
    client_b, _ = _make_test_client(user_id="user-b", is_demo=False, repo=repo)
    b_txs = client_b.get(f"/api/v1/households/{hid}/transactions").json()
    assert len(b_txs) == 1
    assert b_txs[0]["is_private"] is False

    summary = client_b.get(f"/api/v1/households/{hid}/summary").json()
    assert summary["cashflow"]["confirmed_income"] == 50000.0
    assert summary["cashflow"]["recorded_expenses"] == 0.0
    assert summary["private_entries_excluded_count"] == 1
    app.dependency_overrides.clear()


def _setup_multi_role_household():
    settings = Settings(demo_mode=True, supabase_url="", supabase_service_role_key="", gemini_api_key="")
    repo = SpendWiseRepository(settings, use_memory=True)
    h = repo.create_household("org-user", "Organizer", {"name": "Role Test Family"})
    hid = h["id"]
    member_rec = repo.insert_item(
        "household_members",
        {
            "household_id": hid,
            "user_id": "member-user",
            "name": "Regular Member",
            "relationship": "Spouse",
            "role": "member",
            "age_group": "adult",
            "is_earner": True,
            "share_with_household": True,
            "status": "active",
        },
    )
    viewer_rec = repo.insert_item(
        "household_members",
        {
            "household_id": hid,
            "user_id": "viewer-user",
            "name": "Child Viewer",
            "relationship": "Child",
            "role": "viewer",
            "age_group": "child",
            "is_earner": False,
            "share_with_household": True,
            "status": "active",
        },
    )
    bill = repo.insert_item(
        "bills",
        {
            "household_id": hid,
            "member_id": None,
            "title": "Water Bill",
            "category": "Utilities",
            "amount": 900.0,
            "due_day": 10,
            "next_due_date": date.today().isoformat(),
            "frequency": "monthly",
            "is_autopay": False,
            "status": "upcoming",
            "is_demo": False,
        },
    )
    goal = repo.insert_item(
        "goals",
        {
            "household_id": hid,
            "member_id": None,
            "title": "Emergency Reserve",
            "category": "Emergency Fund",
            "target_amount": 100000.0,
            "current_amount": 10000.0,
            "target_date": (date.today() + timedelta(days=180)).isoformat(),
            "priority": "essential",
            "status": "active",
            "is_demo": False,
        },
    )
    return repo, hid, member_rec, viewer_rec, bill, goal


def test_viewer_is_read_only_across_financial_endpoints() -> None:
    repo, hid, _m, _v, bill, goal = _setup_multi_role_household()
    viewer_client, _ = _make_test_client(user_id="viewer-user", is_demo=False, repo=repo)

    # Viewer CAN read permitted household data
    assert viewer_client.get(f"/api/v1/households/{hid}/summary").status_code == 200
    assert viewer_client.get(f"/api/v1/households/{hid}/transactions").status_code == 200
    assert viewer_client.get(f"/api/v1/households/{hid}/bills").status_code == 200
    assert viewer_client.get(f"/api/v1/households/{hid}/goals").status_code == 200

    # Viewer CANNOT create a transaction, edit a goal, or delete a bill
    assert (
        viewer_client.post(
            f"/api/v1/households/{hid}/transactions",
            json={"type": "expense", "category": "Snacks", "amount": 250, "transaction_date": date.today().isoformat()},
        ).status_code
        == 403
    )
    assert (
        viewer_client.patch(
            f"/api/v1/households/{hid}/goals/{goal['id']}",
            json={"title": "Hacked Goal"},
        ).status_code
        == 403
    )
    assert viewer_client.delete(f"/api/v1/households/{hid}/bills/{bill['id']}").status_code == 403
    assert viewer_client.post(f"/api/v1/households/{hid}/goals/{goal['id']}/contributions", json={"amount": 500}).status_code == 403
    assert viewer_client.post(f"/api/v1/households/{hid}/chat/messages", json={"message": "Hi"}).status_code == 403
    app.dependency_overrides.clear()


def test_member_and_organizer_permissions_and_cross_household_move_blocked() -> None:
    repo, hid, member_rec, viewer_rec, bill, goal = _setup_multi_role_household()
    other_h = repo.create_household("member-user", "Member Own House", {"name": "Other Household"})
    other_hid = other_h["id"]

    # 1. Legitimate member operations succeed in their household
    member_client, _ = _make_test_client(user_id="member-user", is_demo=False, repo=repo)
    tx_resp = member_client.post(
        f"/api/v1/households/{hid}/transactions",
        json={"type": "expense", "category": "Groceries", "amount": 1200, "transaction_date": date.today().isoformat()},
    )
    assert tx_resp.status_code == 201
    assert member_client.patch(f"/api/v1/households/{hid}/bills/{bill['id']}", json={"status": "paid"}).status_code == 200
    assert member_client.post(f"/api/v1/households/{hid}/goals/{goal['id']}/contributions", json={"amount": 2000}).status_code == 201

    # Member can update their own sharing preference
    self_upd = member_client.patch(
        f"/api/v1/households/{hid}/members/{member_rec['id']}",
        json={"share_with_household": False},
    )
    assert self_upd.status_code == 200
    assert self_upd.json()["share_with_household"] is False

    # 2. Member CANNOT self-promote role, edit other members, change household settings, or wipe household data
    assert (
        member_client.patch(
            f"/api/v1/households/{hid}/members/{member_rec['id']}",
            json={"role": "organizer"},
        ).status_code
        == 403
    )
    assert (
        member_client.patch(
            f"/api/v1/households/{hid}/members/{viewer_rec['id']}",
            json={"name": "Renamed"},
        ).status_code
        == 403
    )
    assert member_client.patch(f"/api/v1/households/{hid}", json={"name": "Hijacked"}).status_code == 403
    assert member_client.delete(f"/api/v1/households/{hid}/data").status_code == 403

    # 3. Attempting to modify a record from household A under household B (even when user belongs to both) fails
    assert member_client.patch(f"/api/v1/households/{other_hid}/bills/{bill['id']}", json={"amount": 1}).status_code == 404
    assert member_client.patch(f"/api/v1/households/{other_hid}/goals/{goal['id']}", json={"title": "Moved"}).status_code == 404

    # 4. Organizer CAN update household metadata, add/edit/remove members, and update member roles
    org_client, _ = _make_test_client(user_id="org-user", is_demo=False, repo=repo)
    assert org_client.patch(f"/api/v1/households/{hid}", json={"city": "Pune"}).status_code == 200
    added = org_client.post(
        f"/api/v1/households/{hid}/members",
        json={"name": "Grandparent", "relationship": "Parent", "role": "viewer", "age_group": "senior"},
    )
    assert added.status_code == 201
    assert org_client.patch(f"/api/v1/households/{hid}/members/{viewer_rec['id']}", json={"role": "member"}).status_code == 200
    assert org_client.delete(f"/api/v1/households/{hid}/members/{added.json()['id']}").status_code == 204
    app.dependency_overrides.clear()


def test_private_transaction_cannot_be_modified_or_deleted_by_other_member() -> None:
    repo, hid, _m, _v, _bill, _goal = _setup_multi_role_household()
    org_client, _ = _make_test_client(user_id="org-user", is_demo=False, repo=repo)
    priv_tx = org_client.post(
        f"/api/v1/households/{hid}/transactions",
        json={"type": "expense", "category": "Personal", "amount": 3500, "transaction_date": date.today().isoformat(), "is_private": True},
    ).json()
    shared_tx = org_client.post(
        f"/api/v1/households/{hid}/transactions",
        json={"type": "expense", "category": "Utilities", "amount": 1500, "transaction_date": date.today().isoformat(), "is_private": False},
    ).json()

    member_client, _ = _make_test_client(user_id="member-user", is_demo=False, repo=repo)
    # Other member cannot modify or delete organizer's private transaction
    assert member_client.patch(f"/api/v1/households/{hid}/transactions/{priv_tx['id']}", json={"amount": 1}).status_code == 403
    assert member_client.delete(f"/api/v1/households/{hid}/transactions/{priv_tx['id']}").status_code == 403
    # Other member cannot flip is_private on a shared transaction created by organizer
    assert member_client.patch(f"/api/v1/households/{hid}/transactions/{shared_tx['id']}", json={"is_private": True}).status_code == 403
    app.dependency_overrides.clear()


def test_all_dashboard_endpoints_and_status_return_200() -> None:
    client, _repo = _make_test_client()
    assert client.get("/health").status_code == 200
    status_resp = client.get("/api/v1/status")
    assert status_resp.status_code == 200
    status_json = status_resp.json()
    assert "gemini_configured" in status_json
    assert "supabase_configured" in status_json

    assert client.get("/api/v1/auth/me").status_code == 200
    assert client.get("/api/v1/profile").status_code == 200
    assert client.get("/api/v1/households").status_code == 200
    assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/summary").status_code == 200
    assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/transactions").status_code == 200
    assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/bills").status_code == 200
    assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/loans").status_code == 200
    assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/ious").status_code == 200
    assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/goals").status_code == 200
    assert client.post(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/save-and-benefits", json={}).status_code == 200
    assert client.get("/api/v1/investments/comparisons?goal_horizon=all&risk_tolerance=all&liquidity_need=all").status_code == 200
    assert (
        client.post(
            f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/insights/projections",
            json={"initial_savings": 100000, "monthly_contribution": 10000},
        ).status_code
        == 200
    )
    assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/report").status_code == 200
    app.dependency_overrides.clear()


def test_chatbot_handles_empty_household_and_blocks_pii_and_scams() -> None:
    settings = Settings(demo_mode=True, gemini_api_key="")
    repo = SpendWiseRepository(settings, use_memory=True)
    user = UserContext(user_id="new-user-1", display_name="Priya", is_demo_user=False)
    empty_house = repo.create_household(user.user_id, user.display_name, {"name": "Empty Household"})

    chat = ChatService(settings=settings, repo=repo)

    # 1. Missing household data -> explains clearly cannot compute without numbers
    empty_resp = chat.send_message(empty_house["id"], user, "What is my monthly surplus?")
    assert "no recorded transactions" in empty_resp.reply.lower()
    assert empty_resp.gemini_active is False

    # 2. Sensitive Aadhaar/OTP request -> blocked and redacted
    pii_resp = chat.send_message(empty_house["id"], user, "My Aadhaar is 1234-5678-9012 and OTP is 445566")
    assert "never requests" in pii_resp.reply.lower()
    assert len(pii_resp.safety_notices) >= 1

    # 3. Guaranteed high return scam signal -> warning attached
    scam_resp = chat.send_message(empty_house["id"], user, "Someone offered guaranteed high return 25% monthly with advance fee")
    assert any("fraud warning" in n.lower() for n in scam_resp.safety_notices)
