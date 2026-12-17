"""Approved official sources and retrieval service for SpendWise AI.

Only official Indian regulatory, government, and public financial literacy
sources are included. Never fabricates live interest rates, yields, or NAVs.
"""

from __future__ import annotations

from typing import Any, Dict, List

from app.models.schemas import SourceCitation


APPROVED_SOURCES: List[Dict[str, Any]] = [
    {
        "id": "a1000000-0000-0000-0000-000000000001",
        "slug": "sebi-things-before-investing",
        "title": "SEBI: Things to Consider Before Investing",
        "authority": "Securities and Exchange Board of India (SEBI)",
        "topic": "investments",
        "url": "https://investor.sebi.gov.in/investment-thingsbeforeinv.html",
        "summary": (
            "SEBI explains that investment choices depend on factors such as goals, time horizon, "
            "and risk appetite, and that returns are not guaranteed."
        ),
        "published_or_updated_at": "2025-01-15",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["sebi", "invest", "risk", "horizon", "goal", "guaranteed", "returns"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000002",
        "slug": "sebi-investment-adviser",
        "title": "SEBI: Registered Investment Advisers",
        "authority": "Securities and Exchange Board of India (SEBI)",
        "topic": "advisory",
        "url": "https://investor.sebi.gov.in/investment_advisor.html",
        "summary": (
            "Guidance on engaging a SEBI-registered Investment Adviser for personalized advice "
            "about securities, stocks, bonds, or mutual funds."
        ),
        "published_or_updated_at": "2025-01-15",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["advisor", "adviser", "sebi", "personalized", "stocks", "mutual fund", "bonds"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000003",
        "slug": "myscheme-portal",
        "title": "myScheme National Portal for Government Schemes",
        "authority": "Government of India (MeitY / NeGD)",
        "topic": "schemes",
        "url": "https://www.myscheme.gov.in/",
        "summary": (
            "Official Government of India portal to discover and verify eligibility for central "
            "and state welfare, education, health, and pension schemes."
        ),
        "published_or_updated_at": "2026-01-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["scheme", "benefit", "subsidy", "government", "eligibility", "welfare", "myscheme"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000004",
        "slug": "india-post-small-savings",
        "title": "India Post Small Savings Schemes (PPF, SSY, SCSS, RD, NSC)",
        "authority": "Department of Posts, Ministry of Communications",
        "topic": "savings",
        "url": "https://www.indiapost.gov.in/Financial/pages/content/post-office-saving-schemes.aspx",
        "summary": (
            "Official information on Public Provident Fund (PPF), Sukanya Samriddhi Yojana (SSY), "
            "Senior Citizen Savings Scheme (SCSS), Post Office Recurring Deposit (RD), and National Savings Certificate (NSC). "
            "Interest rates are notified quarterly by the Ministry of Finance."
        ),
        "published_or_updated_at": "2026-10-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["ppf", "ssy", "sukanya", "scss", "senior citizen", "rd", "recurring deposit", "post office", "small savings"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000005",
        "slug": "rbi-retail-direct",
        "title": "RBI Retail Direct Portal (G-Secs, T-Bills, SDL, FRB)",
        "authority": "Reserve Bank of India (RBI)",
        "topic": "bonds",
        "url": "https://rbiretaildirect.org.in/",
        "summary": (
            "Official RBI portal allowing retail individuals to hold Government of India dated securities, "
            "Treasury Bills, State Development Loans, and Floating Rate Savings Bonds directly. "
            "Market prices fluctuate with interest rates before maturity."
        ),
        "published_or_updated_at": "2026-01-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["rbi", "g-sec", "bond", "treasury", "t-bill", "government security", "retail direct", "yield"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000006",
        "slug": "amfi-mutual-funds",
        "title": "AMFI Mutual Fund Knowledge Center & Riskometer",
        "authority": "Association of Mutual Funds in India (AMFI)",
        "topic": "mutual_funds",
        "url": "https://www.amfiindia.com/investor-corner/knowledge-center/what-are-mutual-funds-new.html",
        "summary": (
            "Educational guide on SEBI-categorized mutual funds (liquid, debt, hybrid, equity, index), "
            "expense ratios, exit loads, and mandatory Riskometer labels. Mutual fund investments are subject to market risks."
        ),
        "published_or_updated_at": "2025-11-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["mutual fund", "sip", "liquid fund", "debt fund", "equity", "index", "amfi", "riskometer"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000007",
        "slug": "rbi-sachet-fraud",
        "title": "RBI Sachet & Financial Fraud Prevention",
        "authority": "Reserve Bank of India (RBI)",
        "topic": "safety",
        "url": "https://sachet.rbi.org.in/",
        "summary": (
            "Official RBI portal to check authorized entities and report fraudulent or unregistered schemes "
            "promising guaranteed high returns, urgency, or advance-fee deposits."
        ),
        "published_or_updated_at": "2025-10-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["fraud", "scam", "guaranteed", "sachet", "rbi", "safety", "advance fee"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000008",
        "slug": "pmjay-ayushman-bharat",
        "title": "Ayushman Bharat PM-JAY Official Eligibility Portal",
        "authority": "National Health Authority (NHA), Government of India",
        "topic": "schemes",
        "url": "https://beneficiary.nha.gov.in/",
        "summary": (
            "Official portal for checking Ayushman Bharat Pradhan Mantri Jan Arogya Yojana (PM-JAY) "
            "health cover eligibility, including senior citizen coverage rules notified by NHA."
        ),
        "published_or_updated_at": "2026-01-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["health", "insurance", "pmjay", "ayushman", "senior", "medical", "hospital"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000009",
        "slug": "dicgc-deposit-insurance",
        "title": "DICGC Bank Deposit Insurance Information",
        "authority": "Deposit Insurance and Credit Guarantee Corporation (RBI Subsidiary)",
        "topic": "savings",
        "url": "https://www.dicgc.org.in/",
        "summary": (
            "Explains statutory deposit insurance coverage up to Rs 5 lakh per depositor per insured bank "
            "for principal and interest across eligible savings, FD, and RD accounts."
        ),
        "published_or_updated_at": "2025-09-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["fd", "fixed deposit", "rd", "bank", "dicgc", "insurance", "deposit"],
    },
    {
        "id": "a1000000-0000-0000-0000-000000000010",
        "slug": "sebi-gold-etf-sovereign",
        "title": "SEBI & RBI Information on Gold Instruments (Gold ETFs, Digital/SGB Context)",
        "authority": "SEBI / Reserve Bank of India",
        "topic": "gold",
        "url": "https://www.rbi.org.in/commonman/English/Scripts/FAQs.aspx?Id=1658",
        "summary": (
            "Official RBI FAQ on Sovereign Gold Bonds (secondary market / redemption rules) alongside SEBI-regulated "
            "Gold ETFs and Gold Mutual Funds. Gold prices fluctuate and carry market risk."
        ),
        "published_or_updated_at": "2025-08-01",
        "last_checked_at": "2026-12-16",
        "is_official": True,
        "keywords": ["gold", "sgb", "gold etf", "sovereign gold bond", "bullion"],
    },
]


def search_approved_sources(query: str, limit: int = 5) -> List[SourceCitation]:
    """Retrieve official sources matching a user query or topic via keyword overlap."""
    q_tokens = {tok.strip().lower() for tok in query.replace(",", " ").split() if len(tok.strip()) >= 2}
    scored = []
    for src in APPROVED_SOURCES:
        haystack = " ".join(
            [
                src["title"],
                src["topic"],
                src["authority"],
                src["summary"],
                " ".join(src.get("keywords", [])),
            ]
        ).lower()
        score = sum(2 if tok in src.get("keywords", []) else (1 if tok in haystack else 0) for tok in q_tokens)
        if score > 0 or not q_tokens:
            scored.append((score, src))

    scored.sort(key=lambda pair: -pair[0])
    top = [item[1] for item in scored[:limit]] if scored else APPROVED_SOURCES[:limit]
    return [
        SourceCitation(
            id=s["id"],
            slug=s["slug"],
            title=s["title"],
            authority=s["authority"],
            topic=s["topic"],
            url=s["url"],
            summary=s["summary"],
            published_or_updated_at=s.get("published_or_updated_at"),
            last_checked_at=s["last_checked_at"],
            is_official=s["is_official"],
        )
        for s in top
    ]


def get_source_by_slug(slug: str) -> SourceCitation:
    for s in APPROVED_SOURCES:
        if s["slug"] == slug:
            return SourceCitation(
                id=s["id"],
                slug=s["slug"],
                title=s["title"],
                authority=s["authority"],
                topic=s["topic"],
                url=s["url"],
                summary=s["summary"],
                published_or_updated_at=s.get("published_or_updated_at"),
                last_checked_at=s["last_checked_at"],
                is_official=s["is_official"],
            )
    raise KeyError(f"Unknown source slug: {slug}")
