"""Pydantic v2 request and response schemas for SpendWise AI."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field, field_validator


# ---------------------------------------------------------------------------
# Common & Auth
# ---------------------------------------------------------------------------

class ErrorResponse(BaseModel):
    code: str
    message: str
    details: Optional[Any] = None


class ServiceStatusResponse(BaseModel):
    status: str = "ok"
    app_env: str
    demo_mode: bool
    supabase_configured: bool
    gemini_configured: bool
    live_market_data_connected: bool = False
    message: str


class UserContext(BaseModel):
    user_id: str
    email: Optional[str] = None
    display_name: str
    is_demo_user: bool = False


class ProfileUpdate(BaseModel):
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    consent_financial_storage: Optional[bool] = None


class ProfileResponse(BaseModel):
    id: str
    display_name: str
    preferred_currency: str = "INR"
    consent_financial_storage: bool = False
    consent_updated_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Household & Members
# ---------------------------------------------------------------------------

MemberRole = Literal["organizer", "member", "viewer"]
AgeGroup = Literal["child", "adult", "senior"]


class HouseholdCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    city: Optional[str] = Field(default=None, max_length=80)
    state: Optional[str] = Field(default=None, max_length=80)
    monthly_budget_target: Optional[float] = Field(default=None, ge=0)


class HouseholdUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    city: Optional[str] = Field(default=None, max_length=80)
    state: Optional[str] = Field(default=None, max_length=80)
    monthly_budget_target: Optional[float] = Field(default=None, ge=0)


class HouseholdMemberCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    relationship: str = Field(default="Member", max_length=60)
    role: MemberRole = "member"
    age_group: AgeGroup = "adult"
    is_earner: bool = False
    share_with_household: bool = True


class HouseholdMemberUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    relationship: Optional[str] = Field(default=None, max_length=60)
    role: Optional[MemberRole] = None
    age_group: Optional[AgeGroup] = None
    is_earner: Optional[bool] = None
    share_with_household: Optional[bool] = None


class HouseholdMemberResponse(BaseModel):
    id: str
    household_id: str
    user_id: Optional[str] = None
    name: str
    relationship: str
    role: MemberRole
    age_group: AgeGroup
    is_earner: bool
    share_with_household: bool
    status: str = "active"


class HouseholdResponse(BaseModel):
    id: str
    name: str
    city: Optional[str] = None
    state: Optional[str] = None
    currency: str = "INR"
    monthly_budget_target: Optional[float] = None
    is_demo: bool = False
    members: List[HouseholdMemberResponse] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Money: Transactions, Bills, Loans, IOUs
# ---------------------------------------------------------------------------

TransactionType = Literal["income", "expense"]
PaymentMode = Literal[
    "UPI", "Bank Transfer", "Cash", "Debit Card", "Credit Card", "Auto-Debit", "Other"
]


class TransactionCreate(BaseModel):
    member_id: Optional[str] = None
    type: TransactionType
    category: str = Field(..., min_length=1, max_length=80)
    amount: float = Field(..., gt=0, le=1_000_000_000)
    transaction_date: date
    description: str = Field(default="", max_length=250)
    payment_mode: PaymentMode = "UPI"
    is_recurring: bool = False
    is_private: bool = False


class TransactionUpdate(BaseModel):
    member_id: Optional[str] = None
    type: Optional[TransactionType] = None
    category: Optional[str] = Field(default=None, min_length=1, max_length=80)
    amount: Optional[float] = Field(default=None, gt=0, le=1_000_000_000)
    transaction_date: Optional[date] = None
    description: Optional[str] = Field(default=None, max_length=250)
    payment_mode: Optional[PaymentMode] = None
    is_recurring: Optional[bool] = None
    is_private: Optional[bool] = None


class TransactionResponse(BaseModel):
    id: str
    household_id: str
    member_id: Optional[str] = None
    member_name: Optional[str] = None
    type: TransactionType
    category: str
    amount: float
    transaction_date: date
    description: str
    payment_mode: PaymentMode
    is_recurring: bool
    is_private: bool
    is_demo: bool = False
    included_in_household_totals: bool = True


BillFrequency = Literal["monthly", "quarterly", "yearly", "one_time"]
BillStatus = Literal["upcoming", "paid", "overdue"]


class BillCreate(BaseModel):
    member_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="Utilities", max_length=80)
    amount: float = Field(..., gt=0, le=1_000_000_000)
    due_day: int = Field(default=5, ge=1, le=31)
    next_due_date: date
    frequency: BillFrequency = "monthly"
    is_autopay: bool = False
    status: BillStatus = "upcoming"


class BillUpdate(BaseModel):
    member_id: Optional[str] = None
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    category: Optional[str] = Field(default=None, max_length=80)
    amount: Optional[float] = Field(default=None, gt=0, le=1_000_000_000)
    due_day: Optional[int] = Field(default=None, ge=1, le=31)
    next_due_date: Optional[date] = None
    frequency: Optional[BillFrequency] = None
    is_autopay: Optional[bool] = None
    status: Optional[BillStatus] = None


class BillResponse(BaseModel):
    id: str
    household_id: str
    member_id: Optional[str] = None
    title: str
    category: str
    amount: float
    due_day: int
    next_due_date: date
    frequency: BillFrequency
    is_autopay: bool
    status: BillStatus
    is_demo: bool = False


LoanStatus = Literal["active", "closed"]


class LoanCreate(BaseModel):
    member_id: Optional[str] = None
    lender_name: str = Field(..., min_length=1, max_length=120)
    loan_type: str = Field(default="Home Loan", max_length=80)
    principal_amount: float = Field(..., gt=0)
    outstanding_principal: float = Field(..., ge=0)
    annual_interest_rate: float = Field(..., ge=0, le=60)
    emi_amount: float = Field(..., ge=0)
    tenure_months: int = Field(..., gt=0, le=600)
    remaining_months: int = Field(..., ge=0, le=600)
    next_emi_date: Optional[date] = None
    status: LoanStatus = "active"


class LoanUpdate(BaseModel):
    member_id: Optional[str] = None
    lender_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    loan_type: Optional[str] = Field(default=None, max_length=80)
    outstanding_principal: Optional[float] = Field(default=None, ge=0)
    annual_interest_rate: Optional[float] = Field(default=None, ge=0, le=60)
    emi_amount: Optional[float] = Field(default=None, ge=0)
    remaining_months: Optional[int] = Field(default=None, ge=0, le=600)
    next_emi_date: Optional[date] = None
    status: Optional[LoanStatus] = None


class LoanResponse(BaseModel):
    id: str
    household_id: str
    member_id: Optional[str] = None
    lender_name: str
    loan_type: str
    principal_amount: float
    outstanding_principal: float
    annual_interest_rate: float
    emi_amount: float
    tenure_months: int
    remaining_months: int
    next_emi_date: Optional[date] = None
    status: LoanStatus
    is_demo: bool = False


IouDirection = Literal["lent", "borrowed"]


class IouCreate(BaseModel):
    from_member_id: Optional[str] = None
    to_member_id: Optional[str] = None
    counterparty_name: str = Field(..., min_length=1, max_length=120)
    direction: IouDirection
    amount: float = Field(..., gt=0, le=1_000_000_000)
    due_date: Optional[date] = None
    notes: str = Field(default="", max_length=250)


class IouUpdate(BaseModel):
    counterparty_name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    direction: Optional[IouDirection] = None
    amount: Optional[float] = Field(default=None, gt=0, le=1_000_000_000)
    due_date: Optional[date] = None
    notes: Optional[str] = Field(default=None, max_length=250)
    is_settled: Optional[bool] = None


class IouResponse(BaseModel):
    id: str
    household_id: str
    from_member_id: Optional[str] = None
    to_member_id: Optional[str] = None
    counterparty_name: str
    direction: IouDirection
    amount: float
    due_date: Optional[date] = None
    notes: str
    is_settled: bool
    is_demo: bool = False


# ---------------------------------------------------------------------------
# Goals & Contributions
# ---------------------------------------------------------------------------

GoalPriority = Literal["essential", "important", "aspirational"]
GoalStatus = Literal["active", "completed", "paused"]


class GoalCreate(BaseModel):
    member_id: Optional[str] = None
    title: str = Field(..., min_length=1, max_length=120)
    category: str = Field(default="Emergency Fund", max_length=80)
    target_amount: float = Field(..., gt=0, le=1_000_000_000)
    current_amount: float = Field(default=0, ge=0, le=1_000_000_000)
    target_date: date
    priority: GoalPriority = "important"


class GoalUpdate(BaseModel):
    member_id: Optional[str] = None
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    category: Optional[str] = Field(default=None, max_length=80)
    target_amount: Optional[float] = Field(default=None, gt=0, le=1_000_000_000)
    current_amount: Optional[float] = Field(default=None, ge=0, le=1_000_000_000)
    target_date: Optional[date] = None
    priority: Optional[GoalPriority] = None
    status: Optional[GoalStatus] = None


class GoalContributionCreate(BaseModel):
    member_id: Optional[str] = None
    amount: float = Field(..., gt=0, le=1_000_000_000)
    contribution_date: Optional[date] = None
    note: str = Field(default="", max_length=200)

    @field_validator("amount")
    @classmethod
    def validate_positive_amount(cls, v: float) -> float:
        if v <= 0:
            raise ValueError("Contribution amount must be greater than zero.")
        return round(v, 2)


class GoalContributionResponse(BaseModel):
    id: str
    goal_id: str
    household_id: str
    member_id: Optional[str] = None
    amount: float
    contribution_date: date
    note: str
    is_demo: bool = False


class GoalPlanMetrics(BaseModel):
    amount_remaining: float
    progress_percent: float
    months_remaining: int
    estimated_monthly_saving_needed: float
    status_label: str
    formula: str


class GoalResponse(BaseModel):
    id: str
    household_id: str
    member_id: Optional[str] = None
    title: str
    category: str
    target_amount: float
    current_amount: float
    target_date: date
    priority: GoalPriority
    status: GoalStatus
    is_demo: bool = False
    plan: GoalPlanMetrics
    recent_contributions: List[GoalContributionResponse] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Calculators, Summary & Insights
# ---------------------------------------------------------------------------

class AffordabilityRequest(BaseModel):
    item_name: str = Field(default="Planned Purchase", max_length=120)
    purchase_price: float = Field(..., gt=0, le=1_000_000_000)
    upfront_cash_available: float = Field(..., ge=0, le=1_000_000_000)
    safety_buffer_months: float = Field(default=1.0, ge=0, le=24)
    planned_monthly_goal_contribution: float = Field(default=0, ge=0)
    loan_annual_interest_rate: float = Field(default=12.0, ge=0, le=60)
    loan_tenure_months: int = Field(default=12, ge=1, le=360)


class AffordabilityResponse(BaseModel):
    item_name: str
    purchase_price: float
    monthly_confirmed_income: float
    monthly_expenses_and_commitments: float
    monthly_surplus_after_commitments: float
    upfront_cash_available: float
    recommended_safety_buffer: float
    usable_cash_after_buffer: float
    can_afford_outright: bool
    shortfall_if_outright: float
    months_to_save_first: Optional[int] = None
    emi_comparison: Dict[str, Any]
    assumptions: List[str]
    formula_breakdown: str


class EmiRequest(BaseModel):
    principal: float = Field(..., gt=0, le=1_000_000_000)
    annual_interest_rate: float = Field(..., ge=0, le=60)
    tenure_months: int = Field(..., ge=1, le=600)
    monthly_saving_capacity: Optional[float] = Field(default=None, gt=0)


class EmiResponse(BaseModel):
    label: str = "Estimate (reducing-balance formula)"
    principal: float
    annual_interest_rate: float
    tenure_months: int
    estimated_monthly_emi: float
    total_repayment: float
    total_interest: float
    interest_as_percent_of_principal: float
    save_first_comparison: Optional[Dict[str, Any]] = None
    assumptions: List[str]
    formula: str


class ProjectionRequest(BaseModel):
    initial_savings: float = Field(..., ge=0)
    monthly_contribution: float = Field(..., ge=0)
    annual_contribution_step_up_pct: float = Field(default=0.0, ge=0, le=50)
    assumed_annual_return_pct: float = Field(default=6.0, ge=0, le=30)
    assumed_inflation_pct: float = Field(default=5.0, ge=0, le=25)


class ProjectionPoint(BaseModel):
    year: int
    total_contributed: float
    estimated_nominal_value: float
    estimated_real_value: float


class ProjectionResponse(BaseModel):
    label: str = "Scenario estimate under user-selected assumptions (not a forecast or guarantee)"
    one_year: ProjectionPoint
    ten_year: ProjectionPoint
    yearly_series: List[ProjectionPoint]
    assumptions: List[str]
    formula: str


class ResilienceIndicator(BaseModel):
    name: str
    value_display: str
    numeric_value: Optional[float] = None
    status: Literal["healthy", "caution", "needs_attention", "insufficient_data"]
    formula: str
    caveat: str


class HouseholdSummaryResponse(BaseModel):
    household_id: str
    household_name: str
    is_demo: bool
    period_label: str
    cashflow: Dict[str, Any]
    category_spending: List[Dict[str, Any]]
    monthly_series: List[Dict[str, Any]]
    upcoming_commitments: List[Dict[str, Any]]
    goals_overview: Dict[str, Any]
    resilience_indicators: List[ResilienceIndicator]
    private_entries_excluded_count: int = 0
    overall_narrative: str
    value_labels_note: str


# ---------------------------------------------------------------------------
# Save & Benefits, Investments & Sources
# ---------------------------------------------------------------------------

class SourceCitation(BaseModel):
    id: str
    slug: str
    title: str
    authority: str
    topic: str
    url: str
    summary: str
    published_or_updated_at: Optional[str] = None
    last_checked_at: str
    is_official: bool = True


class BenefitCheckInput(BaseModel):
    annual_household_income_inr: Optional[float] = Field(default=None, ge=0)
    has_girl_child_under_10: Optional[bool] = None
    has_senior_citizen_60_plus: Optional[bool] = None
    state_name: Optional[str] = Field(default=None, max_length=60)
    has_ration_or_bpl_card: Optional[bool] = None


class SchemeMatchItem(BaseModel):
    id: str
    title: str
    authority: str
    match_status: Literal["may_qualify", "needs_more_details", "likely_does_not_match"]
    why_relevant: str
    possible_benefit_or_cost: str
    missing_eligibility_details: List[str]
    official_source_url: str
    last_checked_at: str
    is_sample: bool = False
    disclaimer: str


class SaveAndBenefitsResponse(BaseModel):
    household_monthly_savings_summary: Dict[str, Any]
    spending_review_flags: List[Dict[str, Any]]
    general_savings_strategies: List[Dict[str, Any]]
    savings_products_comparison: List[Dict[str, Any]]
    ranking_transparency: Dict[str, Any]
    schemes: List[SchemeMatchItem]


class InvestmentFilterParams(BaseModel):
    goal_horizon: Literal["all", "short", "medium", "long"] = "all"
    risk_tolerance: Literal["all", "low", "moderate", "high"] = "all"
    liquidity_need: Literal["all", "high", "medium", "low"] = "all"


# ---------------------------------------------------------------------------
# Chatbot
# ---------------------------------------------------------------------------

class ChatMessageRequest(BaseModel):
    session_id: Optional[str] = None
    message: str = Field(..., min_length=1, max_length=2000)


class ChatMessageResponse(BaseModel):
    session_id: str
    user_message_id: str
    assistant_message_id: str
    reply: str
    citations: List[SourceCitation] = Field(default_factory=list)
    tool_calls_used: List[str] = Field(default_factory=list)
    gemini_active: bool = False
    model_used: Optional[str] = None
    safety_notices: List[str] = Field(default_factory=list)
