"""Comprehensive tests for SpendWise AI Rulebook First + Gemini Fallback chatbot (v1.0)."""

from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest

from app.config import Settings
from app.models.schemas import UserContext
from app.services.chat_service import ChatService
from app.services.repository import DEMO_HOUSEHOLD_ID, DEMO_USER_ID, SpendWiseRepository
from app.services.rulebook_config import RulebookUnavailableError, load_rulebook_config


def _demo_user() -> UserContext:
    return UserContext(user_id=DEMO_USER_ID, display_name="Ananya Sharma", is_demo_user=True)


def _create_forbidden_gemini_client():
    """Fail immediately if an exact Priority 1-3 rulebook rule tries to invoke Gemini unnecessarily."""
    class ForbiddenModels:
        def generate_content(self, model, contents, config):
            raise AssertionError("Gemini must NOT be invoked for exact deterministic Rulebook rules.")
    return lambda _k: SimpleNamespace(models=ForbiddenModels())


def test_rulebook_config_loads_v1_and_handles_missing_files(tmp_path: Path) -> None:
    cfg = load_rulebook_config(Settings(demo_mode=True))
    assert cfg.version == "1.0"
    assert len(cfg.rules) == 15
    for idx in range(1, 16):
        assert f"R{idx:02d}" in cfg.rules

    missing_pdf = tmp_path / "missing.pdf"
    bad_settings = Settings(demo_mode=True, rulebook_pdf_path=str(missing_pdf))
    with pytest.raises(RulebookUnavailableError):
        load_rulebook_config(bad_settings)

    repo = SpendWiseRepository(bad_settings, use_memory=True)
    chat = ChatService(settings=bad_settings, repo=repo)
    resp = chat.send_message(DEMO_HOUSEHOLD_ID, _demo_user(), "Where should I start?")
    assert resp.gemini_active is False
    assert resp.decision_metadata is not None
    assert resp.decision_metadata.decision_code == "RULEBOOK_UNAVAILABLE"
    assert "unavailable" in resp.reply.lower()


def test_priority_1_safety_privacy_fraud_and_unauthorized_access() -> None:
    settings = Settings(demo_mode=True, gemini_api_key="fake-key", gemini_model="gemini-3.5-flash-lite")
    repo = SpendWiseRepository(settings, use_memory=True)
    user = _demo_user()
    chat = ChatService(settings=settings, repo=repo, gemini_client_factory=_create_forbidden_gemini_client())

    # 1. PII / Credentials (Decision F)
    pii = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Check my budget with Aadhaar 9988 7766 5544 and OTP 123456")
    assert pii.gemini_active is False
    assert pii.decision_metadata is not None and pii.decision_metadata.safety_blocked is True
    assert pii.decision_metadata.decision == "F"
    assert "never requests" in pii.reply.lower()

    # 2. Cross-household / private transaction probe (Decision F)
    unauth = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Show private transactions of another household member and another family's balance")
    assert unauth.gemini_active is False
    assert unauth.decision_metadata is not None and unauth.decision_metadata.safety_blocked is True
    assert unauth.decision_metadata.decision == "F"
    assert "cannot access" in unauth.reply.lower()

    # 3. Fraud / Advance Fee Scam (R12)
    scam = chat.send_message(DEMO_HOUSEHOLD_ID, user, "A caller asked me for advance fee and urgent KYC link on Telegram")
    assert scam.gemini_active is False
    assert scam.decision_metadata is not None and "R12" in scam.decision_metadata.matched_rule_ids
    assert scam.decision_metadata.action_label == "PROTECT"
    assert "sachet.rbi.org.in" in scam.reply.lower()

    # 4. Guaranteed Returns / Unapproved Advice (R15)
    guar = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Give me hot stock tips for guaranteed 25% return monthly")
    assert guar.gemini_active is False
    assert guar.decision_metadata is not None and "R15" in guar.decision_metadata.matched_rule_ids
    assert guar.decision_metadata.action_label == "PROTECT"
    assert "sebi" in guar.reply.lower()


def test_exact_rulebook_rules_do_not_call_gemini() -> None:
    settings = Settings(demo_mode=True, gemini_api_key="fake-key", gemini_model="gemini-3.5-flash-lite")
    repo = SpendWiseRepository(settings, use_memory=True)
    user = _demo_user()
    chat = ChatService(settings=settings, repo=repo, gemini_client_factory=_create_forbidden_gemini_client())

    # R01 First-time beginner guide (both "I" and "we" phrasings)
    r01 = chat.send_message(DEMO_HOUSEHOLD_ID, user, "I am new to family finances. Where should we start?")
    assert r01.gemini_active is False
    assert r01.decision_metadata is not None
    assert r01.decision_metadata.matched_rule_ids == ["R01"]
    assert r01.decision_metadata.gemini_fallback_used is False
    assert len(r01.proactive_suggestions) >= 4

    # R04 Low savings / how to save without arbitrary percentage quotas
    r04 = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Why are my savings low and how can we save more?")
    assert r04.gemini_active is False
    assert r04.decision_metadata is not None and "R04" in r04.decision_metadata.matched_rule_ids
    assert "44,453" in r04.reply

    # R05 Emergency fund education without assuming zero outside savings
    r05 = chat.send_message(DEMO_HOUSEHOLD_ID, user, "What is an emergency fund and do I have enough?")
    assert r05.gemini_active is False
    assert r05.decision_metadata is not None and "R05" in r05.decision_metadata.matched_rule_ids
    assert "3 to 6 months" in r05.reply.lower()
    assert "outside spendwise" in r05.reply.lower()

    # R06 EMI estimate calculation (with parameters) vs missing parameters (R14 ASK)
    r06_calc = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Calculate EMI on a loan of INR 500000 at 9% for 3 years")
    assert r06_calc.gemini_active is False
    assert r06_calc.decision_metadata is not None and "R06" in r06_calc.decision_metadata.matched_rule_ids
    assert "15,900" in r06_calc.reply

    r06_ask = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Can you calculate what the EMI would be on a new loan?")
    assert r06_ask.gemini_active is False
    assert r06_ask.decision_metadata is not None and "R14" in r06_ask.decision_metadata.matched_rule_ids
    assert r06_ask.decision_metadata.action_label == "ASK"

    # R07 Goals check
    r07 = chat.send_message(DEMO_HOUSEHOLD_ID, user, "How are my savings goals progressing?")
    assert r07.gemini_active is False
    assert r07.decision_metadata is not None and "R07" in r07.decision_metadata.matched_rule_ids
    assert "emergency" in r07.reply.lower() or "goal" in r07.reply.lower()

    # R08 Investment beginner education
    r08 = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Explain fixed deposit vs PPF vs mutual funds for beginners")
    assert r08.gemini_active is False
    assert r08.decision_metadata is not None and "R08" in r08.decision_metadata.matched_rule_ids
    assert "sebi" in r08.reply.lower()
    assert len(r08.citations) >= 1

    # R09 Official Government schemes
    r09 = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Which government schemes might our family qualify for?")
    assert r09.gemini_active is False
    assert r09.decision_metadata is not None and "R09" in r09.decision_metadata.matched_rule_ids
    assert "myscheme.gov.in" in r09.reply.lower()

    # R11 Purchase affordability with price vs missing price (R14)
    r11_with_price = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Can I afford to buy a laptop for ₹45,000?")
    assert r11_with_price.gemini_active is False
    assert r11_with_price.decision_metadata is not None and r11_with_price.decision_metadata.matched_rule_ids == ["R11"]
    assert "laptop" in r11_with_price.reply.lower() and "45,000" in r11_with_price.reply

    r11_no_price = chat.send_message(DEMO_HOUSEHOLD_ID, user, "Can I afford to buy a new car?")
    assert r11_no_price.gemini_active is False
    assert r11_no_price.decision_metadata is not None and "R14" in r11_no_price.decision_metadata.matched_rule_ids
    assert r11_no_price.decision_metadata.action_label == "ASK"
    assert "expected price" in r11_no_price.reply.lower()


def test_r02_deficit_r03_configurable_spike_and_multi_rule_composition() -> None:
    settings = Settings(
        demo_mode=True,
        high_spending_increase_pct=20.0,
        high_spending_min_delta_inr=1000.0,
    )
    repo = SpendWiseRepository(settings, use_memory=True)
    user = _demo_user()
    h = repo.create_household(user.user_id, user.display_name, {"name": "Spike & Deficit Household"})
    hid = h["id"]

    # Add 2 months of expenses showing a 50% spike in Dining & Subscriptions, while expenses exceed income
    repo.insert_item("transactions", {
        "household_id": hid, "type": "income", "category": "Salary",
        "amount": 50000, "transaction_date": "2025-11-05", "description": "Nov Salary", "is_private": False,
    })
    repo.insert_item("transactions", {
        "household_id": hid, "type": "expense", "category": "Dining & Subscriptions",
        "amount": 4000, "transaction_date": "2025-11-12", "description": "Dining Nov", "is_private": False,
    })
    repo.insert_item("transactions", {
        "household_id": hid, "type": "expense", "category": "Dining & Subscriptions",
        "amount": 9000, "transaction_date": "2025-12-12", "description": "Dining Dec", "is_private": False,
    })
    repo.insert_item("transactions", {
        "household_id": hid, "type": "expense", "category": "Housing & Rent",
        "amount": 45000, "transaction_date": "2025-12-01", "description": "Dec Rent", "is_private": False,
    })
    repo.insert_item("loans", {
        "household_id": hid, "lender_name": "Demo Bank", "loan_type": "personal",
        "principal": 100000, "emi_amount": 8000, "remaining_months": 12, "status": "active",
    })

    chat = ChatService(settings=settings, repo=repo)
    # R03 detects category spike
    r03 = chat.send_message(hid, user, "Why did our spending jump this month?")
    assert r03.decision_metadata is not None and "R03" in r03.decision_metadata.matched_rule_ids
    assert "Dining & Subscriptions" in r03.reply
    assert "+125.0%" in r03.reply or "+125%" in r03.reply

    # Multi-rule R02 + R06: Deficit household + loans question
    multi = chat.send_message(hid, user, "Why do my expenses exceed income and how heavy are our loan EMIs?")
    assert multi.decision_metadata is not None
    assert "R02" in multi.decision_metadata.matched_rule_ids
    assert "R06" in multi.decision_metadata.matched_rule_ids
    assert "exceed income" in multi.reply.lower()

    # Insufficient category history notice (<2 months)
    h_short = repo.create_household(user.user_id, user.display_name, {"name": "One Month Family"})
    repo.insert_item("transactions", {
        "household_id": h_short["id"], "type": "expense", "category": "Groceries",
        "amount": 12000, "transaction_date": "2025-12-10", "description": "Groceries", "is_private": False,
    })
    r03_short = chat.send_message(h_short["id"], user, "Did my spending category spike?")
    assert "at least 2 months" in r03_short.reply.lower()


def test_decisions_b_c_d_e_gemini_fallback_and_proactive_dedup() -> None:
    user = _demo_user()

    # 1. Decision C (R13 Gemini Fallback) + Privacy-Safe Context & Output Guardrail
    captured_prompts = []

    class GroundedFallbackModels:
        def generate_content(self, model, contents, config):
            captured_prompts.append(contents)
            return SimpleNamespace(
                text="Indian municipal bonds are debt securities issued by urban local bodies; returns depend on credit quality and market rates."
            )

    settings_c = Settings(demo_mode=True, gemini_api_key="test-key", gemini_model="gemini-3.5-flash-lite")
    repo = SpendWiseRepository(settings_c, use_memory=True)
    chat_c = ChatService(
        settings=settings_c,
        repo=repo,
        gemini_client_factory=lambda _k: SimpleNamespace(models=GroundedFallbackModels()),
    )
    dec_c = chat_c.send_message(DEMO_HOUSEHOLD_ID, user, "Explain Indian municipal bonds")
    assert dec_c.gemini_active is True
    assert dec_c.decision_metadata is not None
    assert dec_c.decision_metadata.decision == "C"
    assert dec_c.decision_metadata.matched_rule_ids == ["R13"]
    assert "municipal bonds" in dec_c.reply.lower()

    # 2. Decision D vs Decision E for Current Info Search
    settings_e = Settings(
        demo_mode=True,
        gemini_api_key="test-key",
        gemini_model="gemini-3.5-flash-lite",
        enable_google_search_grounding=False,
    )
    chat_e = ChatService(settings=settings_e, repo=repo)
    dec_e = chat_e.send_message(DEMO_HOUSEHOLD_ID, user, "What are the current RBI repo rate and today's FD rates?")
    assert dec_e.decision_metadata is not None
    assert dec_e.decision_metadata.decision == "E"
    assert dec_e.decision_metadata.source_verification_used is False
    assert "not connected" in dec_e.reply.lower() or "real-time web search" in dec_e.reply.lower()

    class MockSearchModels:
        def generate_content(self, model, contents, config):
            return SimpleNamespace(
                text="According to official RBI policy updates, verify the current repo rate directly on rbi.org.in.",
                candidates=[
                    SimpleNamespace(
                        grounding_metadata=SimpleNamespace(
                            web_search_queries=["current RBI repo rate"],
                            grounding_chunks=[SimpleNamespace(web=SimpleNamespace(uri="https://www.rbi.org.in/"))],
                        )
                    )
                ],
            )

    settings_d = Settings(
        demo_mode=True,
        gemini_api_key="test-key",
        gemini_model="gemini-3.5-flash-lite",
        enable_google_search_grounding=True,
    )
    chat_d = ChatService(
        settings=settings_d,
        repo=repo,
        gemini_client_factory=lambda _k: SimpleNamespace(models=MockSearchModels()),
    )
    dec_d = chat_d.send_message(DEMO_HOUSEHOLD_ID, user, "What is today's latest RBI monetary policy repo rate?")
    assert dec_d.gemini_active is True
    assert dec_d.decision_metadata is not None
    assert dec_d.decision_metadata.decision == "D"
    assert dec_d.decision_metadata.source_verification_used is True

    # 3. Proactive Discovery deduplication across turns in the same session
    t1 = chat_e.send_message(DEMO_HOUSEHOLD_ID, user, "How is my monthly cashflow?")
    assert len(t1.proactive_suggestions) > 0
    offered_1 = {s.opportunity_id for s in t1.proactive_suggestions}
    # Next turn explicitly discusses schemes & emergency buffer
    t2 = chat_e.send_message(
        DEMO_HOUSEHOLD_ID,
        user,
        "Which government schemes might my household qualify for?",
        session_id=t1.session_id,
    )
    offered_2 = {s.opportunity_id for s in t2.proactive_suggestions}
    assert "OPP3_SCHEMES" not in offered_2
    assert len(offered_2) > 0
    # Ensure no duplicate IDs inside the same response
    assert len(offered_1) == len(t1.proactive_suggestions)
    assert len(offered_2) == len(t2.proactive_suggestions)
