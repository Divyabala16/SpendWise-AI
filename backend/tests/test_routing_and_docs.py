"""Tests verifying FastAPI router registration, Swagger/OpenAPI docs, and root/health routes."""

from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app
from app.models.schemas import UserContext
from app.routers import ai_models, analysis_sessions, auth, chat, goals, households, insights, money
from app.services.auth import get_current_user
from app.services.repository import DEMO_HOUSEHOLD_ID, DEMO_USER_ID, SpendWiseRepository, get_repository


def _collect_all_registered_paths() -> list[str]:
    """Inspect app.routes cleanly, unwrapping FastAPI _IncludedRouter entries."""
    paths: list[str] = []
    for route in app.routes:
        if hasattr(route, "path"):
            paths.append(route.path)
        elif hasattr(route, "original_router") and hasattr(route, "include_context"):
            prefix = route.include_context.prefix or ""
            for sub in route.original_router.routes:
                if hasattr(sub, "path"):
                    paths.append(f"{prefix}{sub.path}")
    return paths


def test_all_routers_registered_once_under_api_v1() -> None:
    included = [r for r in app.routes if hasattr(r, "original_router")]
    expected_routers = [
        auth.router,
        households.router,
        money.router,
        goals.router,
        insights.router,
        chat.router,
        ai_models.router,
        analysis_sessions.router,
    ]
    assert len(included) == len(expected_routers)
    included_originals = [r.original_router for r in included]
    for router in expected_routers:
        assert included_originals.count(router) == 1
    for r in included:
        assert r.include_context.prefix == "/api/v1"

    paths = _collect_all_registered_paths()
    assert "/api/v1/status" in paths
    assert "/api/v1/auth/me" in paths
    assert "/api/v1/households" in paths
    assert "/api/v1/households/{household_id}/transactions" in paths
    assert "/api/v1/households/{household_id}/goals" in paths
    assert "/api/v1/households/{household_id}/summary" in paths
    assert "/api/v1/households/{household_id}/chat/messages" in paths
    assert "/api/v1/ai-models/status" in paths
    assert "/api/v1/ai-models/forecast" in paths
    assert "/api/v1/ai-models/sentiment" in paths
    assert "/api/v1/households/{household_id}/csv/upload" in paths
    assert "/api/v1/households/{household_id}/analysis-sessions" in paths
    assert "/api/v1/ai-models/financial-analysis" in paths


def test_root_health_docs_and_openapi_endpoints() -> None:
    client = TestClient(app)

    root = client.get("/")
    assert root.status_code == 200
    root_data = root.json()
    assert root_data["name"] == "SpendWise AI API"
    assert root_data["status"] == "ok"
    assert root_data["docs_url"] == "/api/v1/docs"
    assert root_data["openapi_url"] == "/api/v1/openapi.json"
    assert root_data["health_url"] == "/health"

    health = client.get("/health")
    assert health.status_code == 200
    assert health.json() == {"status": "ok"}

    docs_alias = client.get("/docs")
    assert docs_alias.status_code == 200
    assert "/api/v1/openapi.json" in docs_alias.text

    docs_v1 = client.get("/api/v1/docs")
    assert docs_v1.status_code == 200
    assert "/api/v1/openapi.json" in docs_v1.text

    redoc_v1 = client.get("/api/v1/redoc")
    assert redoc_v1.status_code == 200

    openapi = client.get("/api/v1/openapi.json")
    assert openapi.status_code == 200
    spec_paths = openapi.json()["paths"]
    assert "/" in spec_paths
    assert "/health" in spec_paths
    assert "/api/v1/status" in spec_paths
    assert "/api/v1/auth/me" in spec_paths
    assert "/api/v1/households" in spec_paths
    assert "/api/v1/households/{household_id}/transactions" in spec_paths
    assert "/api/v1/households/{household_id}/goals" in spec_paths
    assert "/api/v1/households/{household_id}/summary" in spec_paths
    assert "/api/v1/households/{household_id}/chat/messages" in spec_paths
    assert "/api/v1/ai-models/status" in spec_paths
    assert "/api/v1/ai-models/forecast" in spec_paths
    assert "/api/v1/ai-models/sentiment" in spec_paths
    assert "/api/v1/ai-models/financial-analysis" in spec_paths


def test_ai_models_status_and_router_endpoints_accessible_when_authenticated() -> None:
    settings = Settings(demo_mode=True)
    repo = SpendWiseRepository(settings, use_memory=True)

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_repository] = lambda: repo
    app.dependency_overrides[get_current_user] = lambda: UserContext(
        user_id=DEMO_USER_ID, email="demo@test.local", display_name="Demo", is_demo_user=True
    )

    client = TestClient(app)
    try:
        assert client.get("/api/v1/status").status_code == 200
        assert client.get("/api/v1/auth/me").status_code == 200
        assert client.get("/api/v1/households").status_code == 200
        assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/transactions").status_code == 200
        assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/goals").status_code == 200
        assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/summary").status_code == 200
        assert client.get(f"/api/v1/households/{DEMO_HOUSEHOLD_ID}/chat/sessions").status_code == 200
        ai_status = client.get("/api/v1/ai-models/status")
        assert ai_status.status_code == 200
        assert len(ai_status.json()["models"]) == 3
    finally:
        app.dependency_overrides.clear()
