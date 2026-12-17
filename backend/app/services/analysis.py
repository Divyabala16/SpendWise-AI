"""Transparent recommendation, analysis, and educational comparison models.

Rules enforced here:
- No black-box "best investment" score.
- No fabricated current rates, yields, ratings, or eligibility approvals.
- Explicit "source not connected" state when live market/rate feeds are absent.
- Explicit factors & weights for any non-security savings comparison.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from app.models.schemas import BenefitCheckInput, InvestmentFilterParams, SchemeMatchItem
from app.services.rag import get_source_by_slug


def build_expense_review_flags(
    transactions: List[Dict[str, Any]],
    bills: List[Dict[str, Any]],
    cashflow: Dict[str, Any],
    is_demo: bool = False,
) -> List[Dict[str, Any]]:
    """Identify recurring commitments and notable spending categories purely as review prompts."""
    flags: List[Dict[str, Any]] = []
    category_totals: Dict[str, float] = cashflow.get("category_totals", {})
    total_expenses = float(cashflow.get("recorded_expenses", 0.0))

    recurring_txs = [
        tx for tx in transactions if tx.get("type") == "expense" and tx.get("is_recurring") and not tx.get("is_private")
    ]
    if recurring_txs:
        recurring_sum = round(sum(float(tx.get("amount", 0.0)) for tx in recurring_txs), 2)
        flags.append(
            {
                "id": "review-recurring",
                "title": "Review recurring expenses & subscriptions",
                "why_relevant": (
                    f"You have {len(recurring_txs)} recurring expense entries totaling INR {recurring_sum:,.2f} "
                    "in shared household logs."
                ),
                "possible_benefit_or_cost": "Reviewing unused subscriptions or overlapping plans may free monthly cash flow; canceling contracts may have notice terms.",
                "missing_details": ["Whether all recurring services are actively used by family members."],
                "official_source_url": "https://www.myscheme.gov.in/",
                "last_checked_at": "2026-12-16",
                "is_sample": is_demo,
                "notice": "This flag is only a prompt to review, not proof of waste.",
            }
        )

    # Highlight largest non-housing discretionary category if it exceeds 12% of expenses
    for cat, amt in category_totals.items():
        if total_expenses <= 0:
            break
        share_pct = round((amt / total_expenses) * 100.0, 1)
        if cat.lower() in {"dining & subscriptions", "shopping", "entertainment", "travel"} or share_pct >= 25.0:
            flags.append(
                {
                    "id": f"review-cat-{cat.lower().replace(' ', '-')}",
                    "title": f"Notable spend in {cat} ({share_pct}% of recorded expenses)",
                    "why_relevant": f"Shared household spending in '{cat}' is INR {amt:,.2f} ({share_pct}% of recorded expenses).",
                    "possible_benefit_or_cost": "Setting a soft monthly check-in for this category can help verify whether it aligns with household priorities.",
                    "missing_details": ["Prior 3-month baseline for this category if not yet logged."],
                    "official_source_url": "https://investor.sebi.gov.in/investment-thingsbeforeinv.html",
                    "last_checked_at": "2026-12-16",
                    "is_sample": is_demo,
                    "notice": "This flag is only a prompt to review, not proof of waste.",
                }
            )
            if len(flags) >= 3:
                break

    non_autopay_bills = [b for b in bills if b.get("status") != "paid" and not b.get("is_autopay")]
    if non_autopay_bills:
        total_manual = round(sum(float(b.get("amount", 0.0)) for b in non_autopay_bills), 2)
        flags.append(
            {
                "id": "review-manual-bills",
                "title": f"{len(non_autopay_bills)} upcoming bill(s) without autopay",
                "why_relevant": f"Unpaid manual bills total INR {total_manual:,.2f}. Late utility or insurance payments can incur late fees or policy lapse.",
                "possible_benefit_or_cost": "Paying before due dates avoids late-payment charges.",
                "missing_details": ["Whether you prefer manual UPI review before paying variable bills."],
                "official_source_url": "https://www.dicgc.org.in/",
                "last_checked_at": "2026-12-16",
                "is_sample": is_demo,
                "notice": "This flag is only a prompt to review, not proof of waste.",
            }
        )

    if not flags:
        flags.append(
            {
                "id": "review-empty",
                "title": "Add transactions to unlock category review prompts",
                "why_relevant": "No shared household expenses have been logged yet.",
                "possible_benefit_or_cost": "Logging 2-4 weeks of household expenses highlights recurring commitments and category shares.",
                "missing_details": ["Monthly income, expenses, and recurring bills."],
                "official_source_url": "https://investor.sebi.gov.in/investment-thingsbeforeinv.html",
                "last_checked_at": "2026-12-16",
                "is_sample": is_demo,
                "notice": "This flag is only a prompt to review, not proof of waste.",
            }
        )
    return flags


def get_general_savings_strategies_and_products(goals: List[Dict[str, Any]], cashflow: Dict[str, Any]) -> Dict[str, Any]:
    """Educational non-security savings strategies & container comparison with transparent factor weights."""
    dicgc = get_source_by_slug("dicgc-deposit-insurance")
    indiapost = get_source_by_slug("india-post-small-savings")

    has_emergency_goal = any("emergency" in str(g.get("category", "")).lower() for g in goals)
    surplus = float(cashflow.get("available_balance", 0.0))

    strategies = [
        {
            "id": "strat-emergency-buffer",
            "title": "Separate emergency buffer from daily spending",
            "why_relevant": (
                "Your household already tracks an Emergency Fund goal — keeping it in a separate liquid account avoids accidental spending."
                if has_emergency_goal
                else "Building a dedicated 3-6 month emergency reserve helps handle medical or income disruptions without high-cost borrowing."
            ),
            "possible_benefit_or_cost": "Reduces reliance on credit cards or personal loans during emergencies; liquid accounts typically earn lower interest than locked deposits.",
            "official_source_url": dicgc.url,
            "last_checked_at": dicgc.last_checked_at,
        },
        {
            "id": "strat-pay-yourself-first",
            "title": "Automate goal transfers right after salary credit",
            "why_relevant": (
                f"Your current monthly surplus after listed commitments is INR {surplus:,.2f}."
                if surplus > 0
                else "Setting aside even a small fixed amount after income credit helps build consistency."
            ),
            "possible_benefit_or_cost": "Improves savings consistency; ensure recurring bills and EMIs are covered first to avoid overdrafts.",
            "official_source_url": indiapost.url,
            "last_checked_at": indiapost.last_checked_at,
        },
    ]

    # Non-security saving container comparison with explicit weights (never securities advice)
    weights = {
        "liquidity_access": 0.40,
        "horizon_alignment": 0.35,
        "principal_stability_context": 0.25,
    }
    products = [
        {
            "name": "Scheduled Bank Savings / Sweep-in Account",
            "typical_use": "Emergency fund & 0-6 month cash buffer",
            "liquidity": "High (instant withdrawal via UPI/NEFT; sweep-in FDs may take minutes)",
            "rate_status": "Live rate source not connected — check your scheduled commercial bank's current tariff.",
            "risk_and_safeguard": f"Insured up to Rs 5 lakh per depositor per bank under DICGC rules.",
            "factor_scores": {"liquidity_access": 9.5, "horizon_alignment": 8.0, "principal_stability_context": 9.0},
            "weighted_fit_score": round(9.5 * 0.40 + 8.0 * 0.35 + 9.0 * 0.25, 2),
            "official_source_url": dicgc.url,
            "last_checked_at": dicgc.last_checked_at,
        },
        {
            "name": "Bank or Post Office Recurring Deposit (RD)",
            "typical_use": "Planned expenses 6-36 months away (school fees, appliances)",
            "liquidity": "Medium (premature closure allowed with bank/Post Office penalty rules)",
            "rate_status": "Live rate source not connected — verify quarterly India Post or bank RD schedule.",
            "risk_and_safeguard": "Bank RDs covered by DICGC up to Rs 5 lakh limit; Post Office RDs backed by Government of India.",
            "factor_scores": {"liquidity_access": 6.5, "horizon_alignment": 8.5, "principal_stability_context": 9.5},
            "weighted_fit_score": round(6.5 * 0.40 + 8.5 * 0.35 + 9.5 * 0.25, 2),
            "official_source_url": indiapost.url,
            "last_checked_at": indiapost.last_checked_at,
        },
        {
            "name": "Public Provident Fund (PPF)",
            "typical_use": "Long-term tax-exempt household corpus (15-year statutory tenure)",
            "liquidity": "Low (15-year lock-in; partial withdrawals/loans subject to statutory rules after specified years)",
            "rate_status": "Live rate source not connected — Ministry of Finance notifies PPF rate quarterly.",
            "risk_and_safeguard": "Sovereign-backed small savings scheme; unsuitable for short-term emergencies due to lock-in.",
            "factor_scores": {"liquidity_access": 2.5, "horizon_alignment": 7.0, "principal_stability_context": 10.0},
            "weighted_fit_score": round(2.5 * 0.40 + 7.0 * 0.35 + 10.0 * 0.25, 2),
            "official_source_url": indiapost.url,
            "last_checked_at": indiapost.last_checked_at,
        },
    ]

    return {
        "strategies": strategies,
        "products": products,
        "ranking_transparency": {
            "scope": "Applies only to general non-security savings containers (not stocks, bonds, or mutual funds).",
            "weights": weights,
            "formula": "Weighted Fit = 0.40*(Liquidity) + 0.35*(Horizon Fit) + 0.25*(Principal Stability Context)",
            "note": "Scores reflect structural liquidity and lock-in characteristics, not live interest rates or personal suitability.",
        },
    }


def match_official_schemes(
    details: BenefitCheckInput,
    members: List[Dict[str, Any]],
    household_state: Optional[str],
    is_demo: bool = False,
) -> List[SchemeMatchItem]:
    """Compare user-approved household details with official Indian scheme criteria."""
    myscheme = get_source_by_slug("myscheme-portal")
    indiapost = get_source_by_slug("india-post-small-savings")
    pmjay = get_source_by_slug("pmjay-ayushman-bharat")

    has_senior_in_household = details.has_senior_citizen_60_plus
    if has_senior_in_household is None and members:
        has_senior_in_household = any(m.get("age_group") == "senior" for m in members)

    has_child_in_household = any(m.get("age_group") == "child" for m in members)
    effective_state = details.state_name or household_state

    results: List[SchemeMatchItem] = []

    # 1. Senior Citizen Savings Scheme (SCSS)
    if has_senior_in_household is True:
        scss_status = "may_qualify"
        scss_missing = ["Exact age verification (60+ years, or 55+ under specific retirement rules) and KYC at post office/bank."]
    elif has_senior_in_household is False:
        scss_status = "likely_does_not_match"
        scss_missing = []
    else:
        scss_status = "needs_more_details"
        scss_missing = ["Confirm whether any household member is 60+ years old."]

    results.append(
        SchemeMatchItem(
            id="scheme-scss",
            title="Senior Citizen Savings Scheme (SCSS)",
            authority="Ministry of Finance / India Post",
            match_status=scss_status,
            why_relevant="Designed for resident senior citizens seeking regular quarterly interest payouts.",
            possible_benefit_or_cost="Government-backed small savings scheme with 5-year maturity; premature closure rules and interest taxation apply.",
            missing_eligibility_details=scss_missing,
            official_source_url=indiapost.url,
            last_checked_at=indiapost.last_checked_at,
            is_sample=is_demo,
            disclaimer="Indicative screening only. Confirm current rules and rates on India Post before applying.",
        )
    )

    # 2. Sukanya Samriddhi Yojana (SSY)
    if details.has_girl_child_under_10 is True:
        ssy_status = "may_qualify"
        ssy_missing = ["Birth certificate confirming girl child is under 10 years of age; max 2 girl children per family (with standard exceptions)."]
    elif details.has_girl_child_under_10 is False:
        ssy_status = "likely_does_not_match"
        ssy_missing = []
    else:
        ssy_status = "needs_more_details"
        ssy_missing = [
            "Confirm whether the household has a girl child under age 10."
            + (" (A child member is listed, but gender/exact age is not stored.)" if has_child_in_household else "")
        ]

    results.append(
        SchemeMatchItem(
            id="scheme-ssy",
            title="Sukanya Samriddhi Yojana (SSY)",
            authority="Ministry of Finance / India Post",
            match_status=ssy_status,
            why_relevant="Long-term savings scheme for a girl child's higher education and future milestones.",
            possible_benefit_or_cost="EEE tax status under applicable Income Tax rules; locked until age 21 (partial withdrawal at 18 for education).",
            missing_eligibility_details=ssy_missing,
            official_source_url=indiapost.url,
            last_checked_at=indiapost.last_checked_at,
            is_sample=is_demo,
            disclaimer="Indicative screening only. Confirm current limits and quarterly rates via India Post.",
        )
    )

    # 3. Ayushman Bharat PM-JAY
    pmjay_missing: List[str] = []
    if has_senior_in_household is True:
        pmjay_status = "may_qualify"
        pmjay_missing.append("Check SECC/ration card/senior-citizen 70+ enrollment status directly on NHA portal.")
    elif details.has_ration_or_bpl_card is True:
        pmjay_status = "may_qualify"
        pmjay_missing.append("Verify family ID on the official NHA Beneficiary Portal.")
    elif details.has_ration_or_bpl_card is False and has_senior_in_household is False:
        pmjay_status = "needs_more_details"
        pmjay_missing.append("Check state-specific co-branded health schemes on myScheme or NHA.")
    else:
        pmjay_status = "needs_more_details"
        pmjay_missing.append("Requires verification of SECC/ration card status, senior citizen 70+ status, or state-specific eligibility.")

    results.append(
        SchemeMatchItem(
            id="scheme-pmjay",
            title="Ayushman Bharat PM-JAY & State Health Schemes",
            authority="National Health Authority (NHA)",
            match_status=pmjay_status,
            why_relevant="Secondary and tertiary hospitalization coverage for eligible families and senior citizens.",
            possible_benefit_or_cost="Up to Rs 5 lakh annual hospitalization cover per eligible family at empaneled hospitals (subject to NHA rules).",
            missing_eligibility_details=pmjay_missing,
            official_source_url=pmjay.url,
            last_checked_at=pmjay.last_checked_at,
            is_sample=is_demo,
            disclaimer="Official eligibility is determined solely by NHA / state health authority portals.",
        )
    )

    # 4. State & Central Benefits Finder via myScheme
    myscheme_missing = [
        "Occupation, social category, state residence duration, and exact income certificate details (checked directly on myScheme)."
    ]
    if effective_state:
        why_state = f"Includes schemes applicable in {effective_state} alongside central government benefits."
    else:
        why_state = "Add your state in Family Profile to narrow down state-level scholarships, utility subsidies, and pension schemes."
        myscheme_missing.insert(0, "Household state/UT not yet specified.")

    results.append(
        SchemeMatchItem(
            id="scheme-myscheme",
            title="Central & State Welfare Schemes (myScheme Finder)",
            authority="Government of India (MeitY)",
            match_status="needs_more_details",
            why_relevant=why_state,
            possible_benefit_or_cost="Covers education scholarships, state electricity/LPG subsidies, housing, and pension schemes.",
            missing_eligibility_details=myscheme_missing,
            official_source_url=myscheme.url,
            last_checked_at=myscheme.last_checked_at,
            is_sample=is_demo,
            disclaimer="Never use unofficial application links or pay agents promising guaranteed scheme approval.",
        )
    )

    return results


def get_investment_comparisons(filters: InvestmentFilterParams) -> Dict[str, Any]:
    """Educational comparisons across Indian asset categories with strict SEBI compliance."""
    sebi_before = get_source_by_slug("sebi-things-before-investing")
    sebi_ia = get_source_by_slug("sebi-investment-adviser")
    rbi_rd = get_source_by_slug("rbi-retail-direct")
    amfi = get_source_by_slug("amfi-mutual-funds")
    dicgc = get_source_by_slug("dicgc-deposit-insurance")
    gold_src = get_source_by_slug("sebi-gold-etf-sovereign")

    categories = [
        {
            "id": "cat-fd-rd",
            "category": "Fixed Deposits (FD) & Recurring Deposits (RD)",
            "typical_goals": "Emergency buffers, planned short-to-medium goals (6 months to 5 years)",
            "horizon_tag": "short",
            "time_horizon": "7 days to 10 years (commonly 6 months - 5 years)",
            "liquidity": "High to Medium (premature withdrawal usually possible with penalty; sweep-in FDs offer faster access)",
            "liquidity_tag": "high",
            "risk_level": "Low (Bank credit/default risk mitigated up to Rs 5 lakh per depositor per bank via DICGC)",
            "risk_tag": "low",
            "costs": "Premature closure penalty on interest; interest is taxable as per individual income slab (TDS applies above statutory threshold).",
            "live_rate_status": "source_not_connected",
            "live_rate_note": "Live bank/NBFC FD & Post Office RD rates are not connected. Check your bank or India Post directly.",
            "trade_offs": "Predictable nominal payout, but post-tax returns may lag inflation over long horizons.",
            "source_title": dicgc.title,
            "source_url": dicgc.url,
            "last_checked_at": dicgc.last_checked_at,
        },
        {
            "id": "cat-gsec-bonds",
            "category": "Government Securities (G-Secs), T-Bills & RBI Bonds",
            "typical_goals": "Capital preservation, predictable coupon cash flows, medium-to-long horizons",
            "horizon_tag": "medium",
            "time_horizon": "91 days (T-Bills) up to 40 years (Dated G-Secs); RBI Floating Rate Savings Bonds have a 7-year tenure",
            "liquidity": "Medium to Low (secondary market on RBI Retail Direct can have thin volumes; FRSB has lock-in except senior citizen exemptions)",
            "liquidity_tag": "medium",
            "risk_level": "Low sovereign credit risk for G-Secs; carries interest-rate/price risk if sold before maturity and liquidity risk.",
            "risk_tag": "low",
            "costs": "Zero account opening fee on RBI Retail Direct; secondary market bid-ask spreads; interest/gains taxed per applicable Income Tax rules.",
            "live_rate_status": "source_not_connected",
            "live_rate_note": "Live RBI G-Sec auction yields and secondary bond quotes are not connected. Check RBI Retail Direct directly.",
            "trade_offs": "High sovereign credit quality for central G-Secs, but selling before maturity exposes you to bond price changes when interest rates move. Corporate bonds additionally carry credit/default risk.",
            "source_title": rbi_rd.title,
            "source_url": rbi_rd.url,
            "last_checked_at": rbi_rd.last_checked_at,
        },
        {
            "id": "cat-mutual-funds",
            "category": "Mutual Fund Categories (Liquid, Debt, Hybrid, Equity/Index)",
            "typical_goals": "Varies by category: Liquid/Ultra-short for <1 yr; Debt/Hybrid for 2-5 yrs; Equity/Index for 5+ yrs",
            "horizon_tag": "long",
            "time_horizon": "Liquid: days-months; Debt/Hybrid: 2-5 years; Equity/Index: 5+ years",
            "liquidity": "High for open-ended funds (T+1 to T+3 business days); ELSS has a statutory 3-year lock-in",
            "liquidity_tag": "high",
            "risk_level": "Varies from Low-to-Moderate (Liquid/Overnight) to Very High (Equity) per SEBI Riskometer; returns are market-linked and not guaranteed.",
            "risk_tag": "moderate",
            "costs": "Total Expense Ratio (TER), applicable exit loads, stamp duty (0.005%), and capital gains taxes.",
            "live_rate_status": "source_not_connected",
            "live_rate_note": "Live AMFI NAVs and scheme expense ratios are not connected. Review official Scheme Information Documents (SID) on AMFI.",
            "trade_offs": "Offers diversification and professional management, but subject to market volatility, credit/duration risk (debt funds), and no guaranteed returns.",
            "source_title": amfi.title,
            "source_url": amfi.url,
            "last_checked_at": amfi.last_checked_at,
        },
        {
            "id": "cat-gold",
            "category": "Gold Options (Gold ETFs, Gold Mutual Funds, Physical Gold)",
            "typical_goals": "Long-term inflation hedge / cultural household milestones (5+ years)",
            "horizon_tag": "long",
            "time_horizon": "5+ years recommended due to price cycles",
            "liquidity": "High for Gold ETFs (exchange hours, depends on market volume) & Gold Mutual Funds (T+2/T+3); Physical gold incurs resale deductions",
            "liquidity_tag": "medium",
            "risk_level": "Moderate to High (commodity price volatility; currency/import duty sensitivity; physical storage/purity risk)",
            "risk_tag": "high",
            "costs": "Gold ETFs/Funds: Expense ratio + brokerage/demat charges; Physical gold: GST + making charges (often 8-20%).",
            "live_rate_status": "source_not_connected",
            "live_rate_note": "Live bullion prices, ETF NAVs, and secondary Sovereign Gold Bond quotes are not connected.",
            "trade_offs": "Does not produce regular cash flows/interest (except legacy SGB tranches held under RBI terms); prices can remain flat or fall for multi-year periods.",
            "source_title": gold_src.title,
            "source_url": gold_src.url,
            "last_checked_at": gold_src.last_checked_at,
        },
    ]

    matched = []
    alternatives = []
    for item in categories:
        horizon_ok = filters.goal_horizon == "all" or item["horizon_tag"] == filters.goal_horizon
        risk_ok = filters.risk_tolerance == "all" or item["risk_tag"] == filters.risk_tolerance
        liquidity_ok = filters.liquidity_need == "all" or item["liquidity_tag"] == filters.liquidity_need

        reasons = []
        if filters.goal_horizon != "all":
            reasons.append(f"horizon filter '{filters.goal_horizon}' {'matches' if horizon_ok else 'differs from'} its typical horizon ({item['horizon_tag']})")
        if filters.risk_tolerance != "all":
            reasons.append(f"risk filter '{filters.risk_tolerance}' {'matches' if risk_ok else 'differs from'} its general profile ({item['risk_tag']})")
        if filters.liquidity_need != "all":
            reasons.append(f"liquidity filter '{filters.liquidity_need}' {'matches' if liquidity_ok else 'differs from'} its access level ({item['liquidity_tag']})")

        enriched = {
            **item,
            "matches_filters": horizon_ok and risk_ok and liquidity_ok,
            "match_explanation": "; ".join(reasons) if reasons else "Showing all general Indian household categories for educational comparison.",
        }
        if enriched["matches_filters"]:
            matched.append(enriched)
        else:
            alternatives.append(enriched)

    return {
        "live_market_data_status": "source_not_connected",
        "live_market_data_banner": (
            "Live interest rates, bond yields, NAVs, and product ratings are not connected in this environment. "
            "No invented rates or returns are shown. Use the official links below to check current published figures."
        ),
        "filters_applied": filters.model_dump(),
        "matched_options": matched,
        "alternative_options_and_tradeoffs": alternatives,
        "bond_risk_disclosure": (
            "Bonds and Government Securities carry price risk, interest-rate risk (bond prices generally fall when yields rise), "
            "liquidity risk in secondary markets, and credit/default risk for non-sovereign issuers."
        ),
        "sebi_guidance": {
            "summary": (
                "SEBI explains that investment choices depend on factors such as goals, time horizon, and risk appetite, "
                "and that returns are not guaranteed. SpendWise AI does not label any security 'best' or give buy/sell advice. "
                "For personalized advice about securities, consult a SEBI-registered Investment Adviser."
            ),
            "links": [
                {"label": "SEBI: Things to Consider Before Investing", "url": sebi_before.url, "last_checked_at": sebi_before.last_checked_at},
                {"label": "SEBI: Registered Investment Advisers", "url": sebi_ia.url, "last_checked_at": sebi_ia.last_checked_at},
            ],
        },
    }
