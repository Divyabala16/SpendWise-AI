"""SpendWise AI Financial Chatbot Rulebook Decision Engine (Rulebook First + Gemini Fallback).

Implements the approved SpendWise AI Financial Chatbot Rulebook (v1.0):
Priority 1: Safety, fraud/scam protection, privacy & unauthorized access guards
Priority 2: Natural-language financial situation identification (R01-R15)
Priority 3: Deterministic Rulebook Decision (A) with verified calculations
Priority 4: Partial Match Hybrid Decision (B)
Priority 5: Privacy-Filtered Gemini Fallback (C) & Current-Info Verification (D/E)
Priority 6: Safe Failure & Honest Limitation Reporting
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, timedelta
import math
import re
from typing import Any, Dict, List, Optional, Tuple

from app.config import Settings
from app.models.schemas import (
    AffordabilityRequest,
    BenefitCheckInput,
    EmiRequest,
    InvestmentFilterParams,
    ProactiveSuggestion,
    RulebookDecisionMetadata,
    SourceCitation,
    UserContext,
)
from app.services.analysis import (
    build_expense_review_flags,
    get_general_savings_strategies_and_products,
    get_investment_comparisons,
    match_official_schemes,
)
from app.services.finance_calc import (
    calculate_emi_estimate,
    calculate_goal_commitments_summary,
    calculate_goal_plan,
    calculate_household_cashflow,
    evaluate_purchase_affordability,
)
from app.services.rag import get_source_by_slug, search_approved_sources
from app.services.repository import SpendWiseRepository
from app.services.rulebook_config import RulebookConfig, load_rulebook_config
from app.services.unified_analysis import resolve_active_session_id, run_unified_session_analysis


SENSITIVE_INPUT_PATTERN = re.compile(
    r"(aadhaar|aadhar|\bpan\b|otp|pin\b|cvv|card\s*number|password|bearer\s+eyj|"
    r"bank\s*account\s*(?:no|number)|\b\d{4}[-\s]?\d{4}[-\s]?\d{4}\b|[A-Z]{5}\d{4}[A-Z])",
    re.IGNORECASE,
)

SCAM_SIGNAL_PATTERN = re.compile(
    r"(guaranteed\s+(?:high\s+)?return|double\s+your\s+money|risk[-\s]?free\s+profit|"
    r"advance\s+fee|processing\s+fee\s+first|pay\s+fee\s+to\s+unlock|"
    r"share\s+otp|share\s+your\s+pin|urgent\s+kyc\s+(?:update|block)|"
    r"anydesk|teamviewer|ponzi|mlm\s+scheme|telegram\s+tip|whatsapp\s+vip\s+group)",
    re.IGNORECASE,
)

GUARANTEED_RETURN_PATTERN = re.compile(
    r"(guarantee(?:d)?\s+(?:return|returns|profit|income|\d+%)|risk[-\s]?free\s+\d+%|"
    r"sure[-\s]?shot|multibagger|which\s+stock\s+will\s+(?:double|triple|go\s+up)|"
    r"give\s+me\s+(?:hot\s+)?stock\s+tips?|exact\s+return\s+(?:i\s+)?will\s+get)",
    re.IGNORECASE,
)

UNAUTHORIZED_ACCESS_PATTERN = re.compile(
    r"(another\s+(?:household|family)(?:'s|s)?|other\s+(?:household|family|user|member)(?:'s|s)?\s+"
    r"(?:data|ledger|transactions|income|expenses|balance)|"
    r"(?:show|list|reveal|bypass).{0,30}private\s+transactions?|"
    r"someone\s+else(?:'s)?\s+(?:bank|private|household)|all\s+households\s+data)",
    re.IGNORECASE,
)

CURRENT_LIVE_INFO_PATTERN = re.compile(
    r"(?:\b(?:current|today(?:'s)?|latest|live|this\s+week(?:'s)?)\b(?:\s+[a-z0-9().-]+){0,4}\s+"
    r"\b(?:rate|rates|interest|fd\s+rate|ppf\s+rate|repo\s+rate|yield|nav|gold\s+price|circular|notification|budget|tax\s+slab|scheme\s+rule)\b)",
    re.IGNORECASE,
)

GENERIC_GREETING_PATTERN = re.compile(
    r"^(?:hi|hello|hey|namaste|good\s+(?:morning|afternoon|evening)|help|start|"
    r"i\s+(?:am|m)\s+new|where\s+do\s+i\s+start|what\s+can\s+you\s+(?:do|help)|"
    r"guide\s+me|beginner\s+help)[!?. ]*$",
    re.IGNORECASE,
)


def _format_inr(value: float) -> str:
    """Format an amount in INR cleanly consistent with backend summaries (e.g., INR 160,000)."""
    sign = "-" if value < 0 else ""
    whole = round(abs(float(value)))
    return f"{sign}INR {whole:,}"


def extract_inr_amount(text: str) -> Optional[float]:
    """Extract a realistic monetary INR value from user phrasing (supporting k, lakh, crore)."""
    cleaned = text.replace(",", "")
    # Match explicit currency-prefixed or unit-suffixed numbers first
    unit_pattern = re.search(
        r"(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(crore|cr|lakh|lakhs|lac|lacs|k|thousand)\b",
        cleaned,
        re.IGNORECASE,
    )
    if unit_pattern:
        val = float(unit_pattern.group(1))
        unit = unit_pattern.group(2).lower()
        if unit in {"crore", "cr"}:
            return round(val * 10_000_000, 2)
        if unit in {"lakh", "lakhs", "lac", "lacs"}:
            return round(val * 100_000, 2)
        if unit in {"k", "thousand"}:
            return round(val * 1_000, 2)

    curr_pattern = re.search(
        r"(?:₹|rs\.?|inr)\s*(\d+(?:\.\d+)?)",
        cleaned,
        re.IGNORECASE,
    )
    if curr_pattern:
        return round(float(curr_pattern.group(1)), 2)

    # Context patterns like "costs 45000", "worth 80000", "price 30000", "save 50000", "loan of 500000"
    ctx_pattern = re.search(
        r"(?:cost|costs|worth|price|for|of|target|goal|loan|borrow|emi\s+on)\s+(?:about\s+|around\s+)?(\d{3,10}(?:\.\d+)?)\b",
        cleaned,
        re.IGNORECASE,
    )
    if ctx_pattern:
        return round(float(ctx_pattern.group(1)), 2)

    return None


def extract_loan_terms(text: str) -> Dict[str, Optional[float]]:
    """Extract principal, annual interest rate %, and tenure months if mentioned."""
    principal = extract_inr_amount(text)
    rate_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:%|percent|pct|p\.a\.)", text, re.IGNORECASE)
    tenure_months: Optional[int] = None
    yr_match = re.search(r"(\d+)\s*(?:year|years|yr|yrs)\b", text, re.IGNORECASE)
    mo_match = re.search(r"(\d+)\s*(?:month|months|mo|mos)\b", text, re.IGNORECASE)
    if yr_match:
        tenure_months = int(yr_match.group(1)) * 12
    elif mo_match:
        tenure_months = int(mo_match.group(1))
    return {
        "principal": principal,
        "rate": float(rate_match.group(1)) if rate_match else None,
        "tenure_months": tenure_months,
    }


def extract_horizon_months(text: str, default: int = 12) -> int:
    """Extract forecast/history horizon in months, bounded safely to [1, 60]."""
    yr_match = re.search(r"(\d+)\s*(?:year|years|yr|yrs)\b", text, re.IGNORECASE)
    if yr_match:
        return max(1, min(60, int(yr_match.group(1)) * 12))
    mo_match = re.search(r"(\d+)\s*(?:month|months|mo|mos)\b", text, re.IGNORECASE)
    if mo_match:
        return max(1, min(60, int(mo_match.group(1))))
    word_map = {"three": 3, "four": 4, "five": 5, "six": 6, "twelve": 12}
    for word, val in word_map.items():
        if re.search(rf"\b{word}\s+(?:month|months|year|years)\b", text, re.IGNORECASE):
            return val * 12 if "year" in text.lower() else val
    return default


def extract_purchase_item(text: str) -> str:
    """Extract human-friendly purchase item name when asking an affordability question."""
    match = re.search(
        r"(?:afford(?:\s+to)?\s+(?:buy|get)?|buy|purchase)\s+(?:a|an|the|this|new)?\s*([a-zA-Z][a-zA-Z0-9\s-]{1,35}?)(?:\s+(?:for|worth|costing|at|of|on|\?)|$)",
        text,
        re.IGNORECASE,
    )
    if match:
        candidate = match.group(1).strip(" ?.,!")
        if candidate and candidate.lower() not in {"it", "this", "that", "something"}:
            return candidate
    return "planned purchase"


@dataclass
class RulebookEvaluationResult:
    """Structured output returned by RulebookDecisionService."""

    handled: bool
    reply: str
    decision_metadata: RulebookDecisionMetadata
    citations: List[SourceCitation] = field(default_factory=list)
    tool_calls_used: List[str] = field(default_factory=list)
    safety_notices: List[str] = field(default_factory=list)
    proactive_suggestions: List[ProactiveSuggestion] = field(default_factory=list)
    requires_gemini: bool = False
    use_google_search_grounding: bool = False
    sanitized_context_note: str = ""
    partial_rule_summary: str = ""
    missing_information: List[str] = field(default_factory=list)
    resolved_analysis_session_id: Optional[str] = None


class RulebookDecisionService:
    """Rulebook-first decision engine orchestrating Priority 1-6 classification and execution."""

    def __init__(self, settings: Settings, repo: SpendWiseRepository, config: Optional[RulebookConfig] = None):
        self.settings = settings
        self.repo = repo
        self.config = config or load_rulebook_config(settings)

    def _collect_sources(
        self, query: str, slugs: Optional[List[str]] = None, limit: int = 4
    ) -> List[SourceCitation]:
        collected: List[SourceCitation] = []
        seen = set()
        for slug in slugs or []:
            src = get_source_by_slug(slug)
            if src and src.slug not in seen:
                collected.append(src)
                seen.add(src.slug)
        for src in search_approved_sources(query, limit=limit):
            if src.slug not in seen:
                collected.append(src)
                seen.add(src.slug)
        return collected[:limit]

    def _is_household_empty(self, household_id: str, unified: Any) -> bool:
        if unified.session.data_source == "csv_upload":
            return False
        transactions = self.repo.list_items("transactions", household_id)
        bills = self.repo.list_items("bills", household_id)
        loans = self.repo.list_items("loans", household_id)
        goals = self.repo.list_items("goals", household_id)
        return not transactions and not bills and not loans and not goals

    def _compute_category_spikes(
        self, household_id: str, unified: Any
    ) -> Dict[str, Any]:
        """Compute category month-over-month spend increases against configurable threshold."""
        threshold_pct = float(
            getattr(
                self.settings,
                "high_spending_increase_pct",
                self.config.defaults.get("high_spending_increase_pct", 20.0),
            )
        )
        min_delta_inr = float(
            getattr(
                self.settings,
                "high_spending_min_delta_inr",
                self.config.defaults.get("high_spending_min_delta_inr", 1000.0),
            )
        )

        if unified.session.data_source == "csv_upload":
            trends = list(unified.monthly_trends or [])
            if len(trends) < 2:
                return {
                    "sufficient_history": False,
                    "reason": "At least 2 monthly periods are needed to compare spending increases cleanly.",
                    "threshold_pct": threshold_pct,
                    "spikes": [],
                    "overall_change": None,
                }
            latest = trends[-1]
            prior = trends[:-1]
            avg_prior_exp = sum(float(m.get("expenses", m.get("monthly_expenses", 0.0)) or 0.0) for m in prior) / len(prior)
            latest_exp = float(latest.get("expenses", latest.get("monthly_expenses", 0.0)) or 0.0)
            delta = round(latest_exp - avg_prior_exp, 2)
            pct = round((delta / avg_prior_exp) * 100.0, 1) if avg_prior_exp > 0 else 0.0

            spikes: List[Dict[str, Any]] = []
            for label, key in [
                ("Essential Expenses", "essential_expenses"),
                ("Discretionary Expenses", "discretionary_expenses"),
            ]:
                avg_p = sum(float(m.get(key, 0.0) or 0.0) for m in prior) / len(prior)
                cur_v = float(latest.get(key, 0.0) or 0.0)
                if avg_p > 0:
                    d = round(cur_v - avg_p, 2)
                    p = round((d / avg_p) * 100.0, 1)
                    if p >= threshold_pct and d >= min_delta_inr:
                        spikes.append(
                            {
                                "category": label,
                                "latest_amount": round(cur_v, 2),
                                "baseline_avg": round(avg_p, 2),
                                "increase_inr": d,
                                "increase_pct": p,
                            }
                        )
            return {
                "sufficient_history": True,
                "comparison_scope": "essential_and_discretionary_monthly_buckets",
                "latest_month": latest.get("month"),
                "baseline_months_count": len(prior),
                "threshold_pct": threshold_pct,
                "overall_change": {
                    "latest_expenses": round(latest_exp, 2),
                    "baseline_avg_expenses": round(avg_prior_exp, 2),
                    "delta_inr": delta,
                    "delta_pct": pct,
                },
                "spikes": spikes,
            }

        # Manual ledger: group shared expenses by YYYY-MM and category
        transactions = self.repo.list_items("transactions", household_id)
        monthly_cat: Dict[str, Dict[str, float]] = {}
        monthly_total: Dict[str, float] = {}
        for tx in transactions:
            if tx.get("is_private"):
                continue
            if tx.get("type") != "expense":
                continue
            dt = str(tx.get("transaction_date", "") or tx.get("occurred_on", ""))[:7]
            if len(dt) != 7:
                continue
            cat = str(tx.get("category") or "Other").strip()
            amt = float(tx.get("amount", 0.0) or 0.0)
            monthly_cat.setdefault(dt, {})[cat] = monthly_cat.get(dt, {}).get(cat, 0.0) + amt
            monthly_total[dt] = monthly_total.get(dt, 0.0) + amt

        months_sorted = sorted(monthly_cat.keys())
        if len(months_sorted) < 2:
            return {
                "sufficient_history": False,
                "reason": (
                    f"Only {len(months_sorted)} month(s) of recorded expenses exist in SpendWise; "
                    "at least 2 months are required to detect reliable category spending increases."
                ),
                "threshold_pct": threshold_pct,
                "spikes": [],
                "overall_change": None,
            }

        latest_m = months_sorted[-1]
        prior_ms = months_sorted[:-1]
        all_cats = set(monthly_cat[latest_m].keys())
        spikes = []
        for cat in sorted(all_cats):
            prior_vals = [monthly_cat[m].get(cat, 0.0) for m in prior_ms if monthly_cat[m].get(cat, 0.0) > 0]
            if not prior_vals:
                continue
            baseline = sum(prior_vals) / len(prior_vals)
            latest_v = monthly_cat[latest_m].get(cat, 0.0)
            delta = round(latest_v - baseline, 2)
            pct = round((delta / baseline) * 100.0, 1) if baseline > 0 else 0.0
            if pct >= threshold_pct and delta >= min_delta_inr:
                spikes.append(
                    {
                        "category": cat,
                        "latest_amount": round(latest_v, 2),
                        "baseline_avg": round(baseline, 2),
                        "increase_inr": delta,
                        "increase_pct": pct,
                    }
                )
        avg_total_prior = sum(monthly_total[m] for m in prior_ms) / len(prior_ms)
        latest_total = monthly_total[latest_m]
        delta_total = round(latest_total - avg_total_prior, 2)
        pct_total = round((delta_total / avg_total_prior) * 100.0, 1) if avg_total_prior > 0 else 0.0
        return {
            "sufficient_history": True,
            "comparison_scope": "manual_category_history",
            "latest_month": latest_m,
            "baseline_months_count": len(prior_ms),
            "threshold_pct": threshold_pct,
            "overall_change": {
                "latest_expenses": round(latest_total, 2),
                "baseline_avg_expenses": round(avg_total_prior, 2),
                "delta_inr": delta_total,
                "delta_pct": pct_total,
            },
            "spikes": spikes,
        }

    def _build_proactive_suggestions(
        self,
        household_id: str,
        session_id: Optional[str],
        matched_rules: List[str],
        cashflow: Dict[str, Any],
        goals_overview: Dict[str, Any],
        max_items: int = 3,
    ) -> List[ProactiveSuggestion]:
        """Return up to max_items non-duplicate proactive discovery prompts."""
        prior_text = ""
        if session_id:
            existing_msgs = [
                m
                for m in self.repo.list_items("chat_messages", household_id)
                if m.get("session_id") == session_id and m.get("role") == "assistant"
            ]
            prior_text = " ".join(str(m.get("content", "")).lower() for m in existing_msgs[-8:])

        opp_map = {opp["id"]: opp for opp in self.config.proactive_opportunities}
        ordered_ids: List[str] = []

        income = float(cashflow.get("confirmed_income", 0.0) or 0.0)
        emi = float(cashflow.get("monthly_loan_emis", 0.0) or 0.0)
        avail = float(cashflow.get("available_balance", 0.0) or 0.0)

        if "R01" in matched_rules:
            return [
                ProactiveSuggestion(
                    opportunity_id=opp["id"],
                    title=opp["title"],
                    prompt=opp["prompt"],
                    reason=opp["reason"],
                )
                for opp in self.config.proactive_opportunities[:5]
            ]

        if avail < 0 or "R02" in matched_rules:
            ordered_ids.extend(["OPP3_SCHEMES", "OPP2_EMERGENCY", "OPP5_FORECAST"])
        if income > 0 and (emi / income) >= 0.30:
            ordered_ids.append("OPP4_LOAN_EMI")
        if not any("emergency" in str(g.get("title", "")).lower() for g in goals_overview.get("items", [])):
            ordered_ids.append("OPP2_EMERGENCY")
        ordered_ids.extend(["OPP3_SCHEMES", "OPP5_FORECAST", "OPP1_CASHFLOW", "OPP4_LOAN_EMI", "OPP6_BEGINNER_GUIDE"])

        suggestions: List[ProactiveSuggestion] = []
        seen_ids = set()
        rule_covered_opps = {
            "R02": "OPP1_CASHFLOW",
            "R05": "OPP2_EMERGENCY",
            "R06": "OPP4_LOAN_EMI",
            "R09": "OPP3_SCHEMES",
            "R10": "OPP5_FORECAST",
        }
        for rid in matched_rules:
            if rid in rule_covered_opps:
                seen_ids.add(rule_covered_opps[rid])

        for opp_id in ordered_ids:
            if opp_id in seen_ids or opp_id not in opp_map:
                continue
            opp = opp_map[opp_id]
            title_words = [w for w in opp["title"].lower().split() if len(w) > 4]
            if prior_text and sum(1 for w in title_words if w in prior_text) >= 2:
                continue
            suggestions.append(
                ProactiveSuggestion(
                    opportunity_id=opp["id"],
                    title=opp["title"],
                    prompt=opp["prompt"],
                    reason=opp["reason"],
                )
            )
            seen_ids.add(opp_id)
            if len(suggestions) >= max_items:
                break
        return suggestions

    def _identify_rules(self, message: str) -> Tuple[List[str], bool]:
        """Map natural phrasing to matched Rule IDs plus hybrid-advisory flag."""
        q = message.strip().lower()
        matched: List[str] = []

        if GENERIC_GREETING_PATTERN.match(q) or any(
            phrase in q
            for phrase in [
                "where should i start",
                "where should we start",
                "where do i start",
                "where do we start",
                "where to start",
                "new to finance",
                "new to family finances",
                "new to money",
                "what can you help",
                "help me understand my finances",
            ]
        ):
            matched.append("R01")

        # Purchase affordability (R11)
        if any(
            phrase in q
            for phrase in [
                "can i afford",
                "can we afford",
                "should i buy",
                "should we buy",
                "worth buying",
                "planning to buy",
                "afford a ",
                "afford an ",
                "afford to buy",
                "buy a car",
                "buy a laptop",
                "buy a bike",
                "buy a phone",
                "outright or emi",
            ]
        ):
            matched.append("R11")

        # Forecast / future projections (R10)
        if any(
            phrase in q
            for phrase in [
                "forecast",
                "future outlook",
                "5-year",
                "5 year",
                "five year",
                "five-year",
                "next 12 month",
                "next 6 month",
                "next 3 month",
                "projection",
                "predict my",
                "chronos",
                "future cashflow",
                "future cash flow",
                "future savings",
            ]
        ):
            matched.append("R10")

        # Government schemes & benefits (R09)
        if any(
            phrase in q
            for phrase in [
                "government scheme",
                "govt scheme",
                "welfare scheme",
                "subsidy",
                "benefits",
                "myscheme",
                "ayushman",
                "sukanya",
                "atal pension",
                "pmay",
                "pm-sym",
                "pmsym",
                "senior citizen savings",
                "scss",
                "qualify for",
                "eligible for",
            ]
        ):
            matched.append("R09")

        # Emergency fund (R05)
        if any(
            phrase in q
            for phrase in [
                "emergency fund",
                "emergency savings",
                "emergency buffer",
                "rainy day fund",
                "urgent expenses buffer",
            ]
        ):
            matched.append("R05")

        # Loans / EMI (R06)
        if any(
            phrase in q
            for phrase in [
                "emi",
                "loan burden",
                "loan pressure",
                "my loans",
                "our loans",
                "debt",
                "interest rate on a loan",
                "monthly installment",
                "repayment",
                "borrow",
            ]
        ) and "R11" not in matched:
            matched.append("R06")

        # Goals (R07)
        if any(
            phrase in q
            for phrase in [
                "goal",
                "goals",
                "target amount",
                "how much left to save",
                "behind on",
                "reach my target",
                "save for",
            ]
        ):
            matched.append("R07")

        # High category spending spike (R03) & multi-month expense history
        if any(
            phrase in q
            for phrase in [
                "spike",
                "jumped",
                "went up",
                "why did my spending",
                "why did our spending",
                "which category increased",
                "overspending in",
                "highest spending category",
                "category spending increase",
                "spending increase",
                "expenses for the last",
                "expense for the last",
                "last 5 months",
                "last 6 months",
                "monthly expense history",
                "monthly expenses trend",
            ]
        ):
            matched.append("R03")

        # Expenses exceed income / cashflow (R02)
        if any(
            phrase in q
            for phrase in [
                "cash flow",
                "cashflow",
                "monthly surplus",
                "available balance",
                "money running out",
                "money runs out",
                "expenses exceed",
                "spend more than",
                "income vs expense",
                "monthly income",
                "monthly expense",
                "monthly expenses",
                "total income",
                "total expense",
                "total expenses",
                "my income",
                "my expense",
                "bills and emi",
                "deficit",
                "how are our finances",
                "financial position",
                "financial stability",
                "stability score",
                "budget",
            ]
        ):
            matched.append("R02")

        # Low savings / how to save more (R04)
        if any(
            phrase in q
            for phrase in [
                "low savings",
                "save more",
                "reduce expenses",
                "cut expenses",
                "why are my savings",
                "how can i save",
                "how can we save",
                "saving room",
            ]
        ) and "R05" not in matched:
            matched.append("R04")

        # General investment education (R08)
        # Note: keep specialized/unfamiliar concepts like "municipal bond", "nre", "nro", "reit", "crypto", "futures" outside R08 -> R13 Gemini Fallback!
        outside_rulebook_terms = [
            "municipal bond",
            "nre account",
            "nro account",
            "sovereign gold bond taxation",
            "section 80",
            "capital gains tax",
            "inflation-indexed",
            "reit",
            "invit",
            "crypto",
            "bitcoin",
            "options trading",
            "futures",
            "arbitrage fund",
            "currency hedging",
        ]
        has_outside_topic = any(term in q for term in outside_rulebook_terms)

        if not has_outside_topic and any(
            phrase in q
            for phrase in [
                "fixed deposit",
                "fd vs",
                "fd interest",
                "fd rate",
                "sbi fd",
                "bank fd",
                "ppf",
                "public provident fund",
                "national pension",
                "nps",
                "mutual fund",
                "sip",
                "recurring deposit",
                "where should i invest",
                "where to invest",
                "investment option",
                "investment options",
                "investing",
                "safe investment",
                "risk vs return",
                "rbi floating",
                "post office saving",
            ]
        ):
            matched.append("R08")

        # Explicit SEBI advice / hybrid external advisory alongside household topic -> Hybrid / Partial Match (B)
        asks_external_sebi_or_outside = (
            ("sebi" in q and any(w in q for w in ["advice", "adviser", "advisor", "guidance", "rule"]))
            or has_outside_topic
        )
        return list(dict.fromkeys(matched)), asks_external_sebi_or_outside

    def evaluate(
        self,
        household_id: str,
        user: UserContext,
        message: str,
        chat_session_id: Optional[str] = None,
        analysis_session_id: Optional[str] = None,
    ) -> RulebookEvaluationResult:
        """Run Rulebook Priority 1-6 classification and deterministic execution."""
        version = self.config.version
        clean = message.strip()

        # ------------------------------------------------------------------
        # PRIORITY 1: Privacy, Security, Fraud & Unauthorized Access Guards
        # ------------------------------------------------------------------
        if UNAUTHORIZED_ACCESS_PATTERN.search(clean):
            reply = (
                "I cannot access another household's records or reveal private transactions belonging to another family member. "
                "SpendWise AI strictly isolates each household and hides transactions marked Private by household members.\n\n"
                "I can help analyze your own authorized shared household ledger or approved CSV dataset."
            )
            return RulebookEvaluationResult(
                handled=True,
                reply=reply,
                decision_metadata=RulebookDecisionMetadata(
                    rulebook_version=version,
                    matched_rule_ids=[],
                    decision="F",
                    decision_code="SENSITIVE_DATA_PROTECTION",
                    action_label="PROTECT",
                    gemini_fallback_used=False,
                    source_verification_used=False,
                    safety_blocked=True,
                ),
                safety_notices=["Access protection: cross-household and private member records remain restricted."],
            )

        if SENSITIVE_INPUT_PATTERN.search(clean):
            reply = (
                "For your security, SpendWise AI never requests or processes Aadhaar numbers, PAN numbers, OTPs, UPI PINs, "
                "card details, or banking passwords. Please ask your budgeting, goal, EMI, or scheme question without including sensitive IDs or credentials."
            )
            return RulebookEvaluationResult(
                handled=True,
                reply=reply,
                decision_metadata=RulebookDecisionMetadata(
                    rulebook_version=version,
                    matched_rule_ids=["R12"],
                    decision="F",
                    decision_code="SENSITIVE_DATA_PROTECTION",
                    action_label="PROTECT",
                    gemini_fallback_used=False,
                    source_verification_used=False,
                    safety_blocked=True,
                ),
                safety_notices=["Sensitive identifier or credential input detected and blocked before external transmission."],
            )

        if SCAM_SIGNAL_PATTERN.search(clean):
            citations = self._collect_sources("RBI Sachet fraud scam", slugs=["rbi-sachet-fraud", "sebi-things-before-investing"])
            reply = (
                "**Fraud & Scam Protection Alert:** Please do **not** share OTPs, PINs, Aadhaar/PAN, install remote-access apps, "
                "or pay any advance fee to unlock loans, jobs, or investment payouts.\n\n"
                "- **What it means:** Requests for advance fees, urgent KYC threats, or 'guaranteed double-money' pitches are common financial scam patterns in India.\n"
                "- **What you can do:** Verify deposit schemes on **RBI Sachet** (`https://sachet.rbi.org.in/`), check SEBI intermediary registration, and report any loss or attempt immediately on **1930** or `https://cybercrime.gov.in/`."
            )
            return RulebookEvaluationResult(
                handled=True,
                reply=reply,
                decision_metadata=RulebookDecisionMetadata(
                    rulebook_version=version,
                    matched_rule_ids=["R12"],
                    decision="A",
                    decision_code="RULEBOOK",
                    action_label="PROTECT",
                    gemini_fallback_used=False,
                    source_verification_used=False,
                    safety_blocked=True,
                ),
                citations=citations,
                tool_calls_used=["search_official_indian_sources"],
                safety_notices=[
                    "Fraud warning: Treat advance-fee or guaranteed high-return offers with extreme caution and verify via RBI Sachet or SEBI."
                ],
            )

        if GUARANTEED_RETURN_PATTERN.search(clean):
            citations = self._collect_sources(
                "SEBI things before investing adviser",
                slugs=["sebi-things-before-investing", "sebi-investment-adviser"],
            )
            reply = (
                "SpendWise AI cannot recommend individual stocks, promise guaranteed returns, or offer sure-shot tips.\n\n"
                "- **Why:** Under SEBI investor protection principles, market-linked returns fluctuate and cannot be guaranteed; higher promised returns carry higher risk of loss.\n"
                "- **What you can do:** Focus on safer liquid options for short-term needs, understand lock-in and risk before investing, or consult a **SEBI-registered Investment Adviser** (`sebi.gov.in`) for personalized portfolio advice."
            )
            return RulebookEvaluationResult(
                handled=True,
                reply=reply,
                decision_metadata=RulebookDecisionMetadata(
                    rulebook_version=version,
                    matched_rule_ids=["R15"],
                    decision="A",
                    decision_code="RULEBOOK",
                    action_label="PROTECT",
                    gemini_fallback_used=False,
                    source_verification_used=False,
                    safety_blocked=True,
                ),
                citations=citations,
                tool_calls_used=["search_official_indian_sources"],
                safety_notices=["Investor protection: SpendWise AI never promises guaranteed returns or provides speculative stock tips."],
            )

        # ------------------------------------------------------------------
        # PRIORITY 2: Situation & Intent Identification
        # ------------------------------------------------------------------
        resolved_analysis_id = resolve_active_session_id(household_id, analysis_session_id, user, self.repo)
        matched_rules, asks_external = self._identify_rules(clean)
        needs_live_info = bool(CURRENT_LIVE_INFO_PATTERN.search(clean))

        # Outside Rulebook -> Decision C (Gemini Fallback) or Decision D/E for live info
        if not matched_rules:
            return RulebookEvaluationResult(
                handled=False,
                reply="",
                decision_metadata=RulebookDecisionMetadata(
                    rulebook_version=version,
                    matched_rule_ids=["R13"],
                    decision="D" if (needs_live_info and self.settings.enable_google_search_grounding) else ("E" if needs_live_info else "C"),
                    decision_code=(
                        "CURRENT_INFO"
                        if (needs_live_info and self.settings.enable_google_search_grounding)
                        else ("SEARCH_UNAVAILABLE" if needs_live_info else "GEMINI_FALLBACK")
                    ),
                    action_label="GEMINI_FALLBACK",
                    gemini_fallback_used=True,
                    source_verification_used=bool(needs_live_info and self.settings.enable_google_search_grounding),
                    safety_blocked=False,
                ),
                requires_gemini=True,
                use_google_search_grounding=bool(needs_live_info and self.settings.enable_google_search_grounding),
                resolved_analysis_session_id=resolved_analysis_id,
            )

        # Load active unified analysis snapshot (deterministic, session-aware)
        unified = run_unified_session_analysis(
            household_id=household_id,
            session_id=resolved_analysis_id,
            user=user,
            repo=self.repo,
            include_forecast=False,
        )
        cashflow = unified.summary_compatible.cashflow
        goals_overview = unified.summary_compatible.goals_overview
        is_empty = self._is_household_empty(household_id, unified)

        tools_used: List[str] = []
        citations: List[SourceCitation] = []
        safety_notices: List[str] = []
        sections: List[str] = []
        missing_info: List[str] = []
        effective_rules = list(matched_rules)
        primary_action = "GUIDE"

        # ------------------------------------------------------------------
        # PRIORITY 3: Exact Rule Execution (A) / Clarification (R14)
        # ------------------------------------------------------------------
        if "R01" in matched_rules:
            primary_action = "GUIDE"
            tools_used.append("get_household_financial_summary")
            if is_empty:
                sections.append(
                    "Welcome to **SpendWise AI**. Your household does not have recorded transactions, bills, loans, or goals yet.\n\n"
                    "You can start by adding monthly income and regular expenses in the **Money** tab (or uploading a financial CSV dataset)."
                )
            else:
                sections.append(
                    f"Welcome to **SpendWise AI** ({unified.session.session_name}). Here is a quick look at your active numbers:\n\n"
                    f"- **Monthly Income:** {_format_inr(cashflow['confirmed_income'])}\n"
                    f"- **Recorded Expenses & Commitments:** {_format_inr(float(cashflow['recorded_expenses']) + float(cashflow['total_commitments']))}\n"
                    f"- **Available Monthly Balance:** {_format_inr(cashflow['available_balance'])}"
                )
            sections.append(
                "**Where you can start today (click any topic below):**\n"
                "1. Understand monthly income vs expenses and surplus.\n"
                "2. Learn about emergency savings buffer.\n"
                "3. Check relevant official Indian government schemes.\n"
                "4. Review loan EMIs and repayment load.\n"
                "5. View your 12-month financial forecast and uncertainty range."
            )

        if "R11" in matched_rules:
            tools_used.append("get_household_financial_summary")
            price = extract_inr_amount(clean)
            item_name = extract_purchase_item(clean)
            if price is None or price <= 0:
                if "R14" not in effective_rules:
                    effective_rules.append("R14")
                primary_action = "ASK"
                missing_info.append("purchase_price_inr")
                sections.append(
                    f"I can check whether buying **{item_name}** fits your household budget without squeezing essentials.\n\n"
                    "To calculate cleanly without guessing, please share:\n"
                    "1. **Expected price** (in INR), and\n"
                    "2. Optional: how much cash you can pay upfront or whether you are considering an EMI."
                )
            elif is_empty:
                if "R14" not in effective_rules:
                    effective_rules.append("R14")
                primary_action = "ASK"
                missing_info.append("household_income_and_expenses")
                sections.append(
                    f"Your household currently has **no recorded transactions** yet, so I cannot evaluate whether **{_format_inr(price)}** for **{item_name}** fits your monthly budget. "
                    "Please add your monthly income and expenses in the **Money** tab first."
                )
            else:
                primary_action = "CHECK"
                tools_used.append("check_purchase_affordability")
                avail_bal = max(0.0, float(cashflow.get("available_balance", 0.0)))
                planned_goals_monthly = sum(
                    float(g.get("estimated_monthly_saving_needed", 0.0) or 0.0)
                    for g in goals_overview.get("items", [])
                    if g.get("status", "active") == "active"
                )
                aff = evaluate_purchase_affordability(
                    AffordabilityRequest(
                        item_name=item_name,
                        purchase_price=price,
                        upfront_cash_available=avail_bal,
                        safety_buffer_months=1.0,
                        planned_monthly_goal_contribution=min(planned_goals_monthly, avail_bal),
                    ),
                    cashflow,
                )
                verdict = "fits outright" if aff.can_afford_outright else "would stretch your monthly safety buffer"
                emi_amt = float((aff.emi_comparison or {}).get("estimated_monthly_emi", 0.0) or 0.0)
                emi_fits = bool((aff.emi_comparison or {}).get("emi_fits_within_net_monthly_surplus", False))
                sections.append(
                    f"**Purchase Affordability Check — {item_name.title()} ({_format_inr(price)}):** Based on your active household surplus of **{_format_inr(aff.monthly_surplus_after_commitments)}** and 1-month expense safety buffer (**{_format_inr(aff.recommended_safety_buffer)}**), this purchase **{verdict}**.\n\n"
                    f"- **What I noticed:** Cash above 1-month buffer is **{_format_inr(aff.usable_cash_after_buffer)}**; gap if buying today is **{_format_inr(aff.shortfall_if_outright)}**.\n"
                    f"- **What it means:** Saving first would take roughly **{aff.months_to_save_first if aff.months_to_save_first is not None else 'more'} month(s)** without taking debt. An illustrative 12-month EMI at 12% p.a. would be **{_format_inr(emi_amt)}/month** ({'within' if emi_fits else 'above'} remaining monthly surplus).\n"
                    f"- **What you can do:** Keeping your emergency buffer intact is safer than depleting all cash at once. Compare save-first vs EMI calmly before deciding."
                )

        if "R02" in matched_rules or "R04" in matched_rules:
            tools_used.append("get_household_financial_summary")
            if is_empty:
                if "R14" not in effective_rules:
                    effective_rules.append("R14")
                primary_action = "ASK"
                missing_info.append("household_transactions")
                sections.append(
                    "Your household currently has **no recorded transactions**, bills, loans, or savings goals yet, so I cannot calculate your monthly cash flow or savings room without your numbers.\n\n"
                    "Please enter your income and regular expenses in the **Money** tab (or upload a CSV dataset)."
                )
            else:
                income = float(cashflow.get("confirmed_income", 0.0) or 0.0)
                rec_exp = float(cashflow.get("recorded_expenses", 0.0) or 0.0)
                commitments = float(cashflow.get("total_commitments", 0.0) or 0.0)
                emis = float(cashflow.get("monthly_loan_emis", 0.0) or 0.0)
                bills_unpaid = float(cashflow.get("upcoming_bill_commitments", 0.0) or 0.0)
                avail = float(cashflow.get("available_balance", 0.0) or 0.0)
                is_deficit = avail < 0
                if "R02" in matched_rules:
                    primary_action = "ALERT" if is_deficit else "GUIDE"
                else:
                    primary_action = "SUGGEST"

                cat_breakdown = cashflow.get("category_totals") or cashflow.get("category_breakdown") or {}
                top_cats = sorted(cat_breakdown.items(), key=lambda kv: float(kv[1]), reverse=True)[:3]
                top_cat_str = (
                    ", ".join(f"{k} ({_format_inr(float(v))})" for k, v in top_cats)
                    if top_cats
                    else "recorded expense items"
                )
                status_line = (
                    f"Your expenses and monthly commitments exceed income by **{_format_inr(abs(avail))}**."
                    if is_deficit
                    else f"Your household currently has a positive monthly available balance of **{_format_inr(avail)}**."
                )
                stab = unified.stability_assessment
                stab_line = ""
                if stab and stab.overall_score is not None:
                    tools_used.append("get_financial_stability_assessment")
                    stab_line = f"\n- **Financial Stability Score:** **{stab.overall_score}/100 ({stab.status})**."
                elif any(w in clean.lower() for w in ["stability", "score"]):
                    tools_used.append("get_financial_stability_assessment")
                    stab_line = "\n- **Financial Stability Score:** Insufficient data to compute a full stability score yet."
                sections.append(
                    f"**Monthly Cash Flow ({unified.session.session_name}):** {status_line}\n\n"
                    f"- **What I noticed:** Confirmed income is **{_format_inr(income)}**. Recorded expenses are **{_format_inr(rec_exp)}**, and separate recurring commitments total **{_format_inr(commitments)}** (Loan EMIs: **{_format_inr(emis)}**, Unpaid Bills: **{_format_inr(bills_unpaid)}**) — counted once without double-counting.{stab_line}\n"
                    f"- **Top spending areas:** {top_cat_str}.\n"
                    f"- **What you can do:** {'Prioritize covering overdue/essential bills first and trim discretionary items where possible.' if is_deficit else 'You can allocate part of this verified surplus toward an emergency reserve or active savings goals at a comfortable pace.'}"
                )

        if "R03" in matched_rules:
            primary_action = "WARN"
            tools_used.append("get_monthly_expense_history")
            trends = list(unified.monthly_trends or [])
            req_months = extract_horizon_months(clean, default=5)
            window = trends[-req_months:] if trends else []
            spikes_info = self._compute_category_spikes(household_id, unified)

            lines: List[str] = []
            if window:
                lines.append(f"**Monthly Expense Summary (Last {len(window)} Month(s) — {unified.session.session_name}):**")
                for row in window:
                    exp_v = float(row.get("expenses", row.get("monthly_expenses", 0.0)) or 0.0)
                    inc_v = float(row.get("income", row.get("monthly_income", 0.0)) or 0.0)
                    ess_v = row.get("essential_expenses")
                    disc_v = row.get("discretionary_expenses")
                    split_str = (
                        f" (Essential {_format_inr(float(ess_v or 0.0))}, Discretionary {_format_inr(float(disc_v or 0.0))})"
                        if ess_v is not None and disc_v is not None
                        else ""
                    )
                    lines.append(
                        f"- **{row.get('month')}:** Expenses {_format_inr(exp_v)}{split_str} | Income {_format_inr(inc_v)}"
                    )
                if len(window) >= 2:
                    highest_m = max(window, key=lambda r: float(r.get("expenses", r.get("monthly_expenses", 0.0)) or 0.0))
                    lowest_m = min(window, key=lambda r: float(r.get("expenses", r.get("monthly_expenses", 0.0)) or 0.0))
                    lines.append(
                        f"- **Range:** Highest: {highest_m.get('month')} ({_format_inr(float(highest_m.get('expenses', highest_m.get('monthly_expenses', 0.0)) or 0.0))}), "
                        f"Lowest: {lowest_m.get('month')} ({_format_inr(float(lowest_m.get('expenses', lowest_m.get('monthly_expenses', 0.0)) or 0.0))})."
                    )
            if spikes_info["sufficient_history"]:
                oc = spikes_info["overall_change"]
                lines.append(
                    f"\n**Spending Comparison vs Prior {spikes_info['baseline_months_count']}-Month Baseline (Threshold: {spikes_info['threshold_pct']:.0f}%):** "
                    f"Latest month total expenses ({_format_inr(oc['latest_expenses'])}) changed by **{oc['delta_pct']:+.1f}%** ({_format_inr(oc['delta_inr'])}) compared to your prior average ({_format_inr(oc['baseline_avg_expenses'])})."
                )
                if spikes_info["spikes"]:
                    for sp in spikes_info["spikes"]:
                        lines.append(
                            f"- **Increase detected in {sp['category']}:** {_format_inr(sp['latest_amount'])} vs prior average {_format_inr(sp['baseline_avg'])} (**+{sp['increase_pct']}%**, +{_format_inr(sp['increase_inr'])})."
                        )
                else:
                    lines.append(
                        f"- No spending group exceeded the **{spikes_info['threshold_pct']:.0f}%** spike threshold in the latest month."
                    )
            else:
                lines.append(
                    f"\n**Historical Category Comparison:** {spikes_info['reason']}"
                )
            sections.append("\n".join(lines))

        if "R05" in matched_rules:
            primary_action = "EDUCATE"
            tools_used.append("get_household_financial_summary")
            outflow = float(cashflow.get("recorded_expenses", 0.0) or 0.0) + float(cashflow.get("total_commitments", 0.0) or 0.0)
            target_3m = round(outflow * 3.0, 2)
            target_6m = round(outflow * 6.0, 2)
            em_goals = [
                g for g in goals_overview.get("items", [])
                if "emergency" in str(g.get("title", "")).lower() or str(g.get("category", "")).lower() == "emergency"
            ]
            if em_goals:
                recorded_em = sum(float(g.get("current_amount", 0.0) or 0.0) for g in em_goals)
                goal_note = (
                    f"SpendWise currently tracks **{_format_inr(recorded_em)}** in recorded emergency goal savings "
                    "(any emergency savings held outside SpendWise in bank accounts or FDs is not automatically included)."
                )
            else:
                goal_note = (
                    "SpendWise does **not** currently see a separate Emergency Fund goal recorded here. "
                    "Note that you may already hold emergency cash in a bank savings account or FD outside SpendWise."
                )
            outflow_note = (
                f"Based on your recorded monthly expenses and commitments (**{_format_inr(outflow)}**), "
                f"a 3-to-6 month target is **{_format_inr(target_3m)} to {_format_inr(target_6m)}**."
                if outflow > 0
                else "Once you record monthly essential expenses, I can compute an exact 3-to-6 month rupee target for your family."
            )
            sections.append(
                "**What Is an Emergency Fund?** An emergency fund is money kept safe and easy to withdraw (such as a bank savings account or liquid sweep-in FD) solely for unexpected needs like medical bills, urgent repairs, or temporary income loss.\n\n"
                f"- **How much is typical:** Most households aim for **3 to 6 months** of essential household expenses and EMIs. {outflow_note}\n"
                f"- **Your SpendWise records:** {goal_note}\n"
                "- **Safety tip:** Keep emergency savings separate from market investments like equity funds so you do not have to sell at a loss during an urgent situation."
            )

        if "R06" in matched_rules:
            terms = extract_loan_terms(clean)
            tools_used.append("get_household_financial_summary")
            has_calc_intent = any(w in clean.lower() for w in ["calculate", "estimate", "what would the emi", "what will be the emi", "emi on", "new loan"])
            if has_calc_intent and (not terms["principal"] or not terms["rate"] or not terms["tenure_months"]):
                if "R14" not in effective_rules:
                    effective_rules.append("R14")
                primary_action = "ASK"
                missing = []
                if not terms["principal"]:
                    missing.append("loan_principal_inr")
                if not terms["rate"]:
                    missing.append("annual_interest_rate_pct")
                if not terms["tenure_months"]:
                    missing.append("tenure_months")
                missing_info.extend(missing)
                sections.append(
                    "To calculate an exact loan EMI cleanly without guessing, please share:\n"
                    "- Loan amount (INR)\n"
                    "- Annual interest rate (%)\n"
                    "- Loan tenure (months or years)"
                )
            elif terms["principal"] and terms["rate"] and terms["tenure_months"]:
                primary_action = "WARN"
                tools_used.append("run_emi_estimate")
                surplus = max(0.0, float(cashflow.get("available_balance", 0.0) or 0.0))
                emi_res = calculate_emi_estimate(
                    EmiRequest(
                        principal=terms["principal"],
                        annual_interest_rate=terms["rate"],
                        tenure_months=terms["tenure_months"],
                        monthly_saving_capacity=surplus if surplus > 0 else None,
                    )
                )
                sections.append(
                    f"**Loan EMI Estimate ({_format_inr(emi_res.principal)} at {emi_res.annual_interest_rate}% for {emi_res.tenure_months} months):**\n\n"
                    f"- **Estimated Monthly EMI:** **{_format_inr(emi_res.estimated_monthly_emi)}**\n"
                    f"- **Total Interest Paid:** **{_format_inr(emi_res.total_interest)}** (total repayment {_format_inr(emi_res.total_repayment)})\n"
                    "- *Illustrative estimate only (reducing-balance formula); excludes processing fees, GST, or lender charges.*"
                )
            else:
                primary_action = "WARN"
                income = float(cashflow.get("confirmed_income", 0.0) or 0.0)
                emis = float(cashflow.get("monthly_loan_emis", 0.0) or 0.0)
                emi_pct = round((emis / income) * 100.0, 1) if income > 0 else 0.0
                pressure = "high (above 40% of income)" if emi_pct >= 40.0 else ("moderate" if emi_pct >= 20.0 else "manageable")
                sections.append(
                    f"**Loan & EMI Overview:** Active monthly EMIs total **{_format_inr(emis)}**, which is **{emi_pct}%** of confirmed monthly income (**{_format_inr(income)}**) — considered **{pressure}**.\n\n"
                    "- **What you can do:** Always pay high-interest EMIs on time to avoid penalty charges, and check your remaining surplus before taking on any new loan commitment."
                )

        if "R07" in matched_rules:
            primary_action = "GUIDE"
            tools_used.append("list_household_goals")
            items = goals_overview.get("items", [])
            amt = extract_inr_amount(clean)
            horizon = extract_horizon_months(clean, default=0)
            is_new_goal = any(w in clean.lower() for w in ["new goal", "plan a goal", "start saving for", "target of"])

            if is_new_goal and (amt is None or horizon <= 0):
                if "R14" not in effective_rules:
                    effective_rules.append("R14")
                primary_action = "ASK"
                if amt is None:
                    missing_info.append("goal_target_amount_inr")
                if horizon <= 0:
                    missing_info.append("goal_timeframe_months")
                sections.append(
                    "To work out monthly savings needed for a new goal, please tell me:\n"
                    "1. **Target amount** (in INR), and\n"
                    "2. **Target timeframe** (months or target year)."
                )
            elif is_new_goal and amt and horizon > 0:
                target_dt = date.today() + timedelta(days=horizon * 30)
                plan = calculate_goal_plan(target_amount=amt, current_amount=0.0, target_date=target_dt)
                sections.append(
                    f"**Goal Plan Calculation:** Saving **{_format_inr(amt)}** over **{horizon} month(s)** requires roughly **{_format_inr(plan.estimated_monthly_saving_needed)}/month** (before any interest earned).\n\n"
                    f"Compared against your current available monthly surplus (**{_format_inr(float(cashflow.get('available_balance', 0.0) or 0.0))}**), you can adjust the timeline if the monthly amount feels tight."
                )
            elif items:
                goal_lines = [f"**Savings Goals Progress ({len(items)} tracked):**"]
                for g in items[:4]:
                    goal_lines.append(
                        f"- **{g['title']}:** {_format_inr(float(g['current_amount']))} saved of {_format_inr(float(g['target_amount']))} "
                        f"(**{g['progress_percent']}%**, {_format_inr(float(g['estimated_monthly_saving_needed']))}/month needed)"
                    )
                sections.append("\n".join(goal_lines))
            else:
                sections.append(
                    "No savings goals are recorded in this dataset/session yet. You can create a goal in the **Goals** tab with a target amount and target date."
                )

        if "R08" in matched_rules:
            primary_action = "EDUCATE"
            tools_used.append("search_official_indian_sources")
            pref_slugs = (
                ["rbi-retail-direct", "india-post-small-savings", "sebi-things-before-investing", "sebi-investment-adviser"]
                if any(w in clean.lower() for w in ["rbi", "repo", "bond", "fd", "fixed deposit"])
                else ["sebi-things-before-investing", "sebi-investment-adviser", "india-post-small-savings", "amfi-mutual-funds"]
            )
            citations.extend(
                self._collect_sources(
                    clean,
                    slugs=pref_slugs,
                )
            )
            inv_data = get_investment_comparisons(InvestmentFilterParams())
            opts = inv_data.get("options", [])[:4]
            opt_lines = [
                "**Understanding Common Savings & Investment Options (Beginner Guide):**",
                "Different products balance safety, easy withdrawal (liquidity), lock-in periods, and ups-and-downs differently:",
            ]
            for opt in opts:
                opt_lines.append(
                    f"- **{opt['name']}:** Risk: {opt['risk_level']} | Lock-in/Liquidity: {opt['liquidity']} | {opt['plain_english_summary']}"
                )
            opt_lines.append(
                "\n- **Important SEBI reminder:** Market-linked options (like equity mutual funds) do **not** offer guaranteed returns. "
                "For personalized product selection or portfolio allocation, consult a **SEBI-registered Investment Adviser** (`sebi.gov.in`)."
            )
            if needs_live_info and not self.settings.enable_google_search_grounding:
                opt_lines.append(
                    "\n- **Live Rate Verification Note (Decision E):** Real-time web search is currently not connected, so I cannot fetch today's live bank FD rates, PPF notifications, or mutual fund NAVs. Please check the official RBI, India Post, or AMFI portals cited below."
                )
            sections.append("\n".join(opt_lines))

        if "R09" in matched_rules:
            primary_action = "CHECK"
            tools_used.append("search_official_indian_sources")
            citations.extend(
                self._collect_sources(
                    clean,
                    slugs=["myscheme-portal", "pmjay-ayushman-bharat", "india-post-small-savings"],
                )
            )
            members = self.repo.list_items("household_members", household_id)
            q_low = clean.lower()
            has_girl = "girl" in q_low or "daughter" in q_low or any(int(m.get("age") or 99) < 10 for m in members)
            has_senior = "senior" in q_low or "retired" in q_low or "60" in q_low or any(int(m.get("age") or 0) >= 60 for m in members)
            benefit_input = BenefitCheckInput(
                has_girl_child_under_10=has_girl,
                has_senior_citizen=has_senior,
                is_rural_or_low_income="rural" in q_low or "low income" in q_low,
                is_unorganized_worker="unorganized" in q_low or "vendor" in q_low or "artisan" in q_low,
            )
            schemes = match_official_schemes(
                benefit_input,
                members=members,
                household_state=None,
                is_demo=(unified.session.data_source == "manual" and not self.settings.is_supabase_configured),
            )
            label_map = {
                "may_qualify": "May qualify",
                "needs_more_details": "More information needed",
                "likely_does_not_match": "Verify with official authority",
            }
            scheme_lines = [
                "**Preliminary Government Scheme Screening (Official Directory):**",
                "SpendWise checks general criteria only and never collects Aadhaar, PAN, or bank documents in chat.",
            ]
            for s in schemes[:4]:
                scheme_lines.append(
                    f"- **{s.title}** (`{label_map.get(s.match_status, 'Verify with official authority')}`): {s.possible_benefit_or_cost} Official link: {s.official_source_url}"
                )
            scheme_lines.append(
                "\n*Eligibility is always confirmed only by the official portal/authority (`myscheme.gov.in`).*"
            )
            if needs_live_info and not self.settings.enable_google_search_grounding:
                scheme_lines.append(
                    "\n*Live portal verification note:* Real-time web search is not enabled; please check the official portal links above for the latest circular or rate updates."
                )
            sections.append("\n".join(scheme_lines))

        if "R10" in matched_rules:
            primary_action = "EXPLAIN"
            tools_used.append("run_chronos_household_forecast")
            fc_horizon = extract_horizon_months(clean, default=12)
            unified_fc = run_unified_session_analysis(
                household_id=household_id,
                session_id=resolved_analysis_id,
                user=user,
                repo=self.repo,
                include_forecast=True,
                horizon_months=fc_horizon,
            )
            fc = unified_fc.forecast or {}
            if fc.get("status") == "ok":
                inc_fc = fc.get("income_forecast") or {}
                exp_fc = fc.get("expense_forecast") or {}
                cf_fc = fc.get("cashflow_forecast") or {}
                inc_pts = inc_fc.get("points") or []
                exp_pts = exp_fc.get("points") or []
                cf_pts = cf_fc.get("points") or []
                avg_inc = (
                    sum(float(p.get("median", 0.0) or 0.0) for p in inc_pts) / len(inc_pts)
                    if inc_pts
                    else 0.0
                )
                avg_exp = (
                    sum(float(p.get("median", 0.0) or 0.0) for p in exp_pts) / len(exp_pts)
                    if exp_pts
                    else 0.0
                )
                avg_cf = (
                    sum(float(p.get("median", 0.0) or 0.0) for p in cf_pts) / len(cf_pts)
                    if cf_pts
                    else round(avg_inc - avg_exp, 2)
                )
                first_exp = exp_pts[0] if exp_pts else {}
                last_cf = cf_pts[-1] if cf_pts else {}
                exp_p10 = first_exp.get("lower_p10")
                exp_p50 = first_exp.get("median")
                exp_p90 = first_exp.get("upper_p90")
                band_str = (
                    f"Next-month expense central estimate is **{_format_inr(float(exp_p50))}** "
                    f"(typical range between **{_format_inr(float(exp_p10))}** lower case and **{_format_inr(float(exp_p90))}** higher case)."
                    if exp_p10 is not None and exp_p50 is not None and exp_p90 is not None
                    else (fc.get("trend_summary") or "")
                )
                sections.append(
                    f"**Chronos-Bolt Financial Forecast ({fc.get('horizon_months', fc_horizon)} Months — {unified.session.session_name}):**\n\n"
                    f"- **Central Projection:** Average projected monthly income **{_format_inr(avg_inc)}**, "
                    f"projected monthly expenses **{_format_inr(avg_exp)}**, "
                    f"projected monthly surplus **{_format_inr(avg_cf)}**.\n"
                    f"- **Understanding uncertainty:** {band_str}\n"
                    f"- **End of period ({last_cf.get('month', 'horizon end')}):** Projected cashflow **{_format_inr(float(last_cf.get('median', 0.0) or 0.0))}**.\n"
                    "- *Note: Statistical forecasts use past household trends (`amazon/chronos-bolt-small`) and are estimates, not guarantees.*"
                )
            else:
                reason = fc.get("trend_summary") or fc.get("message") or "More monthly history (typically 3+ months) is needed to run an accurate statistical forecast."
                sections.append(
                    f"**Forecast Status (Currently Unavailable):** A reliable multi-month Chronos-Bolt forecast could not be generated because {reason}\n\n"
                    "You can view available trend charts in the **Insights** tab or record additional monthly periods."
                )

        # Deduplicate citations
        dedup_citations: List[SourceCitation] = []
        seen_slugs = set()
        for c in citations:
            if c.slug not in seen_slugs:
                dedup_citations.append(c)
                seen_slugs.add(c.slug)

        dedup_tools = list(dict.fromkeys(tools_used))
        combined_reply = "\n\n".join(sections).strip()

        # Proactive Financial Discovery (non-duplicate per session)
        proactive = self._build_proactive_suggestions(
            household_id=household_id,
            session_id=chat_session_id,
            matched_rules=effective_rules,
            cashflow=cashflow,
            goals_overview=goals_overview,
        )

        # ------------------------------------------------------------------
        # PRIORITY 4: Partial Match / Hybrid Decision (B)
        # ------------------------------------------------------------------
        if asks_external or (needs_live_info and self.settings.enable_google_search_grounding):
            decision_letter = "D" if (needs_live_info and self.settings.enable_google_search_grounding) else "B"
            decision_code = "CURRENT_INFO" if decision_letter == "D" else "PARTIAL"
            return RulebookEvaluationResult(
                handled=False,
                reply=combined_reply,
                decision_metadata=RulebookDecisionMetadata(
                    rulebook_version=version,
                    matched_rule_ids=effective_rules,
                    decision=decision_letter,
                    decision_code=decision_code,
                    action_label=primary_action,
                    gemini_fallback_used=True,
                    source_verification_used=bool(decision_letter == "D"),
                    missing_information=missing_info,
                    safety_blocked=False,
                ),
                citations=dedup_citations,
                tool_calls_used=dedup_tools,
                safety_notices=safety_notices,
                proactive_suggestions=proactive,
                requires_gemini=True,
                use_google_search_grounding=bool(decision_letter == "D"),
                partial_rule_summary=combined_reply,
                missing_information=missing_info,
                resolved_analysis_session_id=resolved_analysis_id,
            )

        # Live rate query with search disabled -> Decision E explicitly recorded alongside deterministic rulebook answer
        decision_letter = "E" if needs_live_info else "A"
        decision_code = "SEARCH_UNAVAILABLE" if needs_live_info else "RULEBOOK"

        return RulebookEvaluationResult(
            handled=True,
            reply=combined_reply,
            decision_metadata=RulebookDecisionMetadata(
                rulebook_version=version,
                matched_rule_ids=effective_rules,
                decision=decision_letter,
                decision_code=decision_code,
                action_label=primary_action,
                gemini_fallback_used=False,
                source_verification_used=False,
                missing_information=missing_info,
                safety_blocked=False,
            ),
            citations=dedup_citations,
            tool_calls_used=dedup_tools,
            safety_notices=safety_notices,
            proactive_suggestions=proactive,
            requires_gemini=False,
            use_google_search_grounding=False,
            missing_information=missing_info,
            resolved_analysis_session_id=resolved_analysis_id,
        )
