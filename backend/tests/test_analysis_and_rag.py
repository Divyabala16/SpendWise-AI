"""Unit tests for transparent analysis models and source-grounded RAG."""

from app.models.schemas import BenefitCheckInput, InvestmentFilterParams
from app.services.analysis import (
    build_expense_review_flags,
    get_investment_comparisons,
    match_official_schemes,
)
from app.services.rag import search_approved_sources


def test_expense_review_flags_include_non_judgmental_notice() -> None:
    txs = [
        {"type": "expense", "category": "Dining & Subscriptions", "amount": 6000, "is_recurring": True, "is_private": False}
    ]
    cf = {"recorded_expenses": 6000.0, "category_totals": {"Dining & Subscriptions": 6000.0}}
    flags = build_expense_review_flags(txs, [], cf, is_demo=True)
    assert len(flags) >= 1
    assert all("prompt to review, not proof of waste" in f["notice"].lower() for f in flags)
    assert all(f["is_sample"] is True for f in flags)


def test_investment_comparisons_explicit_source_not_connected_and_sebi_links() -> None:
    res = get_investment_comparisons(InvestmentFilterParams(goal_horizon="short", risk_tolerance="low", liquidity_need="high"))
    assert res["live_market_data_status"] == "source_not_connected"
    assert len(res["matched_options"]) >= 1
    assert any("Fixed Deposits" in opt["category"] for opt in res["matched_options"])
    assert len(res["alternative_options_and_tradeoffs"]) >= 1
    sebi_urls = [l["url"] for l in res["sebi_guidance"]["links"]]
    assert "https://investor.sebi.gov.in/investment-thingsbeforeinv.html" in sebi_urls
    assert "https://investor.sebi.gov.in/investment_advisor.html" in sebi_urls


def test_scheme_matching_handles_missing_and_present_details() -> None:
    unknown_schemes = match_official_schemes(BenefitCheckInput(), members=[], household_state=None, is_demo=False)
    assert any(s.match_status == "needs_more_details" for s in unknown_schemes)
    assert all(s.official_source_url.startswith("https://") for s in unknown_schemes)

    senior_schemes = match_official_schemes(
        BenefitCheckInput(has_senior_citizen_60_plus=True, has_girl_child_under_10=False, state_name="Karnataka"),
        members=[],
        household_state="Karnataka",
    )
    scss = next(s for s in senior_schemes if s.id == "scheme-scss")
    ssy = next(s for s in senior_schemes if s.id == "scheme-ssy")
    assert scss.match_status == "may_qualify"
    assert ssy.match_status == "likely_does_not_match"


def test_rag_source_search_returns_official_citations_with_dates() -> None:
    hits = search_approved_sources("government bond rbi retail direct", limit=3)
    assert len(hits) >= 1
    assert hits[0].slug == "rbi-retail-direct"
    assert hits[0].last_checked_at == "2026-12-16"
    assert hits[0].is_official is True
