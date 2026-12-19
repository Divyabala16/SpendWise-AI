"""Tests verifying SQL migrations, RLS coverage, and Gemini tool-calling flow."""

from pathlib import Path
from types import SimpleNamespace

from app.config import BACKEND_ENV_FILE, Settings
from app.models.schemas import UserContext
from app.services.chat_service import (
    ChatService,
    classify_gemini_error,
    clear_unavailable_gemini_models_cache,
    verify_gemini_configuration,
)
from app.services.repository import DEMO_HOUSEHOLD_ID, DEMO_USER_ID, SpendWiseRepository

ROOT = Path(__file__).resolve().parents[2]


def test_supabase_migrations_include_required_tables_and_rls() -> None:
    schema_sql = (ROOT / "supabase" / "migrations" / "0001_initial_schema.sql").read_text(encoding="utf-8")
    rls_sql = (ROOT / "supabase" / "migrations" / "0002_rls_policies.sql").read_text(encoding="utf-8")

    required_tables = [
        "profiles",
        "households",
        "household_members",
        "transactions",
        "bills",
        "loans",
        "ious",
        "goals",
        "goal_contributions",
        "recommendations",
        "sources",
        "chat_sessions",
        "chat_messages",
    ]
    for tbl in required_tables:
        assert f"CREATE TABLE IF NOT EXISTS public.{tbl}" in schema_sql, f"Missing table {tbl}"
        assert f"ALTER TABLE public.{tbl} ENABLE ROW LEVEL SECURITY" in rls_sql, f"Missing RLS on {tbl}"

    # Verify helper functions are hardened and repeatable
    for fn in (
        "is_household_member",
        "is_household_writer",
        "is_household_organizer",
        "is_household_unclaimed_creator",
    ):
        assert f"CREATE OR REPLACE FUNCTION public.{fn}" in rls_sql
        assert f"REVOKE ALL ON FUNCTION public.{fn}(UUID) FROM PUBLIC" in rls_sql
        assert f"GRANT EXECUTE ON FUNCTION public.{fn}(UUID) TO authenticated, service_role" in rls_sql

    assert "role IN ('organizer', 'member')" in rls_sql

    # Verify immutability triggers run as SECURITY INVOKER (never SECURITY DEFINER)
    # and never contain the unsafe current_user bypass under SECURITY DEFINER
    assert "IF auth.role() = 'service_role' OR current_user IN" not in rls_sql
    for trig_fn in (
        "enforce_household_members_update_rules",
        "enforce_transactions_update_rules",
        "enforce_immutable_household_id",
    ):
        fn_block_start = rls_sql.index(f"CREATE OR REPLACE FUNCTION public.{trig_fn}()")
        fn_block_end = rls_sql.index("$$;", fn_block_start)
        fn_block = rls_sql[fn_block_start:fn_block_end]
        assert "SECURITY INVOKER" in fn_block, f"{trig_fn} must be SECURITY INVOKER"
        assert "SECURITY DEFINER" not in fn_block, f"{trig_fn} must not be SECURITY DEFINER"
        assert "SET search_path = public" in fn_block
        assert "(current_user = 'service_role' AND auth.role() = 'service_role')" in fn_block
        assert "session_user IN ('postgres', 'supabase_admin')" in fn_block
        assert "IF auth.uid() IS NULL THEN" in fn_block

    # Verify exactly the 4 boolean RLS helper functions use SECURITY DEFINER (ignoring SQL comments)
    non_comment_sql = "\n".join(line for line in rls_sql.splitlines() if not line.lstrip().startswith("--"))
    assert non_comment_sql.count("SECURITY DEFINER") == 4

    # Verify immutability triggers for household_members and transactions
    assert "DROP TRIGGER IF EXISTS trg_household_members_enforce_update ON public.household_members;" in rls_sql
    assert "IF NEW.household_id IS DISTINCT FROM OLD.household_id" in rls_sql
    assert "IF NEW.role IS DISTINCT FROM OLD.role" in rls_sql
    assert "IF NEW.status IS DISTINCT FROM OLD.status" in rls_sql
    assert "CREATE POLICY \"members_update_organizer_or_self\"" not in rls_sql
    assert "CREATE POLICY \"members_update_organizer\"" in rls_sql
    assert "CREATE POLICY \"members_update_self\"" in rls_sql

    # Verify transactions require created_by = auth.uid() and enforce ownership/privacy trigger
    assert "AND created_by = auth.uid()" in rls_sql
    assert "DROP TRIGGER IF EXISTS trg_transactions_enforce_update ON public.transactions;" in rls_sql
    assert "IF NEW.created_by IS DISTINCT FROM OLD.created_by" in rls_sql
    assert "IF NEW.is_private IS DISTINCT FROM OLD.is_private" in rls_sql

    # Verify goal_contributions cross-household goal_id check
    assert "g.id = goal_contributions.goal_id" in rls_sql
    assert "g.household_id = goal_contributions.household_id" in rls_sql

    # Verify immutable household_id triggers exist on all 8 remaining household-scoped tables
    assert "CREATE OR REPLACE FUNCTION public.enforce_immutable_household_id()" in rls_sql
    assert "REVOKE ALL ON FUNCTION public.enforce_immutable_household_id() FROM PUBLIC" in rls_sql
    for imm_tbl in (
        "bills",
        "loans",
        "ious",
        "goals",
        "goal_contributions",
        "recommendations",
        "chat_sessions",
        "chat_messages",
    ):
        assert f"'{imm_tbl}'" in rls_sql
    assert "DROP TRIGGER IF EXISTS trg_%I_immutable_household_id ON public.%I;" in rls_sql

    # Verify repeatability: every CREATE POLICY has a matching DROP POLICY IF EXISTS
    import re
    created_policies = re.findall(r'CREATE POLICY "([^"]+)" ON (public\.\w+)', rls_sql)
    assert len(created_policies) >= 30
    for policy_name, table_name in created_policies:
        assert f'DROP POLICY IF EXISTS "{policy_name}" ON {table_name};' in rls_sql, (
            f"Missing DROP POLICY IF EXISTS for {policy_name} on {table_name}"
        )


def test_gemini_client_uses_backend_tools_without_model_arithmetic() -> None:
    captured = {}

    class FakeModels:
        def generate_content(self, model, contents, config):
            captured["model"] = model
            captured["contents"] = contents
            captured["tools"] = config.tools
            # Invoke backend tools directly as Gemini function calling would
            summary_tool = next(t for t in config.tools if t.__name__ == "get_household_financial_summary")
            sources_tool = next(t for t in config.tools if t.__name__ == "search_official_indian_sources")
            summary = summary_tool()
            sources_tool("SEBI investment")
            avail = summary["cashflow"]["available_balance"]
            return SimpleNamespace(
                text=f"From backend tool output, your shared available balance is INR {avail:,.0f}."
            )

    class FakeGenaiClient:
        def __init__(self, api_key: str):
            captured["api_key"] = api_key
            self.models = FakeModels()

    settings = Settings(demo_mode=True, gemini_api_key="test-key-123", gemini_model="gemini-2.5-flash")
    repo = SpendWiseRepository(settings, use_memory=True)
    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    service = ChatService(settings=settings, repo=repo, gemini_client_factory=lambda key: FakeGenaiClient(key))

    resp = service.send_message(DEMO_HOUSEHOLD_ID, user, "What is our available balance and SEBI advice?")
    assert resp.gemini_active is True
    assert "get_household_financial_summary" in resp.tool_calls_used
    assert "search_official_indian_sources" in resp.tool_calls_used
    assert len(resp.citations) >= 1
    assert "available balance is INR" in resp.reply


def test_gemini_config_placeholder_and_normalization() -> None:
    assert BACKEND_ENV_FILE.name == ".env"
    assert BACKEND_ENV_FILE.parent.name == "backend"

    assert Settings(gemini_api_key="").is_gemini_configured is False
    assert Settings(gemini_api_key="   ").is_gemini_configured is False
    assert Settings(gemini_api_key="your-gemini-api-key").is_gemini_configured is False
    assert Settings(gemini_api_key="YOUR-GEMINI-KEY").is_gemini_configured is False

    trimmed = Settings(gemini_api_key='  "test-key-with-spaces"  ', gemini_model=" gemini-2.5-flash ")
    assert trimmed.is_gemini_configured is True
    assert trimmed.normalized_gemini_api_key == "test-key-with-spaces"
    assert trimmed.normalized_gemini_model == "gemini-2.5-flash"


def test_verify_gemini_configuration_distinguishes_outcomes() -> None:
    clear_unavailable_gemini_models_cache()
    # 1. Missing credentials
    missing = verify_gemini_configuration(Settings(gemini_api_key="your-gemini-api-key"))
    assert missing["configured"] is False
    assert missing["status"] == "missing_credentials"

    # 2. Invalid credentials
    class BadKeyClient:
        class models:
            @staticmethod
            def generate_content(model, contents):
                err = RuntimeError("400 INVALID_ARGUMENT: API key not valid.")
                err.code = 400
                raise err

    invalid = verify_gemini_configuration(
        Settings(gemini_api_key="bad-key-123", gemini_model="gemini-2.5-flash"),
        gemini_client_factory=lambda _k: BadKeyClient(),
    )
    assert invalid["configured"] is True
    assert invalid["client_initialized"] is True
    assert invalid["status"] == "invalid_credentials"

    # 3. Network error
    class NetErrorClient:
        class models:
            @staticmethod
            def generate_content(model, contents):
                raise OSError("Network connection timed out")

    net_err = verify_gemini_configuration(
        Settings(gemini_api_key="key-123", gemini_model="gemini-2.5-flash"),
        gemini_client_factory=lambda _k: NetErrorClient(),
    )
    assert net_err["status"] == "network_error"

    # 4. Primary model 404 fallback to gemini-3.5-flash-lite
    class FallbackClient:
        class models:
            @staticmethod
            def generate_content(model, contents):
                if model == "gemini-2.5-flash":
                    err = RuntimeError("404 NOT_FOUND: models/gemini-2.5-flash is no longer available")
                    err.code = 404
                    raise err
                return SimpleNamespace(text="OK")

    fb = verify_gemini_configuration(
        Settings(gemini_api_key="key-123", gemini_model="gemini-2.5-flash"),
        gemini_client_factory=lambda _k: FallbackClient(),
    )
    assert fb["status"] == "fallback_model_success"
    assert fb["configured_model"] == "gemini-2.5-flash"
    assert fb["working_model"] == "gemini-3.5-flash-lite"

    # 5. Direct success (after clearing unavailable-model cache)
    clear_unavailable_gemini_models_cache()
    class OkClient:
        class models:
            @staticmethod
            def generate_content(model, contents):
                return SimpleNamespace(text="OK")

    ok = verify_gemini_configuration(
        Settings(gemini_api_key="key-123", gemini_model="gemini-2.5-flash"),
        gemini_client_factory=lambda _k: OkClient(),
    )
    assert ok["status"] == "success"
    assert ok["working_model"] == "gemini-2.5-flash"


def test_chat_service_falls_back_on_404_and_flags_bad_key() -> None:
    clear_unavailable_gemini_models_cache()
    models_tried = []

    class FallbackChatModels:
        def generate_content(self, model, contents, config):
            models_tried.append(model)
            if model == "gemini-2.5-flash":
                err = RuntimeError("404 NOT_FOUND: models/gemini-2.5-flash is no longer available")
                err.code = 404
                raise err
            return SimpleNamespace(text="Household surplus explanation via fallback model.")

    settings = Settings(demo_mode=True, gemini_api_key="key-123", gemini_model="gemini-2.5-flash")
    repo = SpendWiseRepository(settings, use_memory=True)
    user = UserContext(user_id=DEMO_USER_ID, display_name="Ananya", is_demo_user=True)
    service = ChatService(
        settings=settings,
        repo=repo,
        gemini_client_factory=lambda _k: SimpleNamespace(models=FallbackChatModels()),
    )
    resp = service.send_message(DEMO_HOUSEHOLD_ID, user, "Explain Indian municipal bonds")
    assert resp.gemini_active is True
    assert resp.model_used == "gemini-3.5-flash-lite"
    assert models_tried == ["gemini-2.5-flash", "gemini-3.5-flash-lite"]

    # Second call with same key must NOT retry already-unavailable gemini-2.5-flash
    models_tried.clear()
    resp2 = service.send_message(DEMO_HOUSEHOLD_ID, user, "How does Sovereign Gold Bond taxation work?")
    assert resp2.gemini_active is True
    assert resp2.model_used == "gemini-3.5-flash-lite"
    assert models_tried == ["gemini-3.5-flash-lite"]

    class InvalidKeyChatModels:
        def generate_content(self, model, contents, config):
            err = RuntimeError("400 API_KEY_INVALID: API key not valid")
            err.code = 400
            raise err

    bad_service = ChatService(
        settings=settings,
        repo=repo,
        gemini_client_factory=lambda _k: SimpleNamespace(models=InvalidKeyChatModels()),
    )
    bad_resp = bad_service.send_message(DEMO_HOUSEHOLD_ID, user, "Explain Indian municipal bonds")
    assert bad_resp.gemini_active is False
    assert bad_resp.model_used is None
    assert any("credentials were rejected" in n.lower() for n in bad_resp.safety_notices)
    assert "not configured" not in bad_resp.reply.lower()
    assert classify_gemini_error(OSError("timeout"))[0] == "network_error"


def test_chat_tools_have_concrete_runtime_annotations_for_genai_afc() -> None:
    """Guard against PEP 563 string annotations breaking google-genai automatic function calling."""
    from google.genai import _extra_utils

    settings = Settings(demo_mode=True)
    repo = SpendWiseRepository(settings, use_memory=True)
    svc = ChatService(settings=settings, repo=repo)
    tools = {t.__name__: t for t in svc._build_tools_for_household(DEMO_HOUSEHOLD_ID, [], [])}

    for name, fn in tools.items():
        for param, ann in fn.__annotations__.items():
            assert not isinstance(ann, str), f"{name}.{param} annotation must not be a string ({ann!r})"

    emi_out = _extra_utils.invoke_function_from_dict_args(
        {"principal_inr": 500000, "annual_interest_rate_pct": 9.0, "tenure_months": 36},
        tools["run_emi_estimate"],
    )
    assert emi_out["estimated_monthly_emi"] > 0

    afford_out = _extra_utils.invoke_function_from_dict_args(
        {"item_name": "Laptop", "purchase_price_inr": 80000, "upfront_cash_available_inr": 120000},
        tools["check_purchase_affordability"],
    )
    assert "can_afford_outright" in afford_out

    src_out = _extra_utils.invoke_function_from_dict_args(
        {"query": "SEBI"},
        tools["search_official_indian_sources"],
    )
    assert len(src_out["sources"]) >= 1
