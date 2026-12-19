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
    analysis_session_id: Optional[str] = None
    message: str = Field(..., min_length=1, max_length=2000)


class RulebookDecisionMetadata(BaseModel):
    rulebook_version: str = "1.0"
    matched_rule_ids: List[str] = Field(default_factory=list)
    decision: str = "A"
    decision_code: str = "RULEBOOK"
    action_label: str = "GUIDE"
    gemini_fallback_used: bool = False
    source_verification_used: bool = False
    missing_information: List[str] = Field(default_factory=list)
    safety_blocked: bool = False


class ProactiveSuggestion(BaseModel):
    opportunity_id: str
    title: str
    prompt: str
    reason: str = ""


class ChatMessageResponse(BaseModel):
    session_id: str
    analysis_session_id: Optional[str] = None
    user_message_id: str
    assistant_message_id: str
    reply: str
    citations: List[SourceCitation] = Field(default_factory=list)
    tool_calls_used: List[str] = Field(default_factory=list)
    gemini_active: bool = False
    model_used: Optional[str] = None
    safety_notices: List[str] = Field(default_factory=list)
    decision_metadata: Optional[RulebookDecisionMetadata] = None
    proactive_suggestions: List[ProactiveSuggestion] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Unified Analysis Sessions, CSV Upload, Preprocessing & Financial Stability
# ---------------------------------------------------------------------------

DataSourceType = Literal["manual", "csv_upload"]
AnalysisType = Literal["comprehensive", "cashflow_and_stability", "forecasting"]
SessionProcessingStatus = Literal[
    "active_manual",
    "uploaded_pending_mapping",
    "preprocessed_pending_review",
    "approved_and_analyzed",
    "insufficient_data",
    "error",
]


class ColumnMappingSuggestion(BaseModel):
    csv_column: str
    suggested_target: Optional[str] = None
    confidence: Literal["exact", "alias", "ambiguous", "unmapped"] = "unmapped"
    candidate_targets: List[str] = Field(default_factory=list)


class CsvUploadResponse(BaseModel):
    session_id: str
    household_id: str
    filename: str
    file_size_bytes: int
    sha256: str
    row_count: int
    detected_columns: List[str]
    preview_rows: List[Dict[str, str]]
    mapping_suggestions: List[ColumnMappingSuggestion]
    ambiguous_columns: List[str] = Field(default_factory=list)
    required_fields_by_analysis_type: Dict[str, List[str]] = Field(default_factory=dict)
    analysis_type: AnalysisType = "comprehensive"
    is_spendwise_25_col_format: bool = False


class CsvPreprocessRequest(BaseModel):
    column_mapping: Dict[str, Optional[str]] = Field(default_factory=dict)
    analysis_type: AnalysisType = "comprehensive"
    assume_shared_if_unmapped: bool = True


class PreprocessingReviewResponse(BaseModel):
    session_id: str
    household_id: str
    session_name: str
    analysis_type: AnalysisType
    processing_status: SessionProcessingStatus
    source_metadata: Dict[str, Any]
    row_reconciliation: Dict[str, Any]
    missing_values_by_column: Dict[str, int]
    validation_errors: Dict[str, int]
    validation_warnings: Dict[str, int]
    quarantine_reasons: Dict[str, int]
    available_financial_fields: List[str]
    supported_analysis_types: List[AnalysisType]
    can_proceed: bool
    proceed_blockers: List[str] = Field(default_factory=list)
    forecasting_supported: bool
    forecasting_reason: str
    quality_notices: List[str] = Field(default_factory=list)
    preview_cleaned_rows: List[Dict[str, Any]] = Field(default_factory=list)
    preview_quarantined_rows: List[Dict[str, Any]] = Field(default_factory=list)
    preprocessing_report: Dict[str, Any] = Field(default_factory=dict)


class FinancialStabilityIndicator(BaseModel):
    key: str
    label: str
    numeric_value: Optional[float] = None
    value_display: str
    weight: float
    weighted_points: Optional[float] = None
    max_points: float
    status: Literal["healthy", "caution", "needs_attention", "insufficient_data"]
    formula: str
    caveat: str


class FinancialStabilityAssessment(BaseModel):
    overall_score: Optional[float] = None
    max_possible_score: float = 100.0
    available_weight_coverage_pct: float = 0.0
    status: Literal["strong", "moderate", "needs_attention", "insufficient_data"]
    scoring_rule: str
    indicators: List[FinancialStabilityIndicator] = Field(default_factory=list)
    positive_indicators: List[str] = Field(default_factory=list)
    risks: List[str] = Field(default_factory=list)
    observations: List[str] = Field(default_factory=list)
    disclaimer: str = (
        "Calculated deterministically from available verified indicators only; missing metrics are never fabricated, "
        "and this score is an educational rule-based summary rather than a guarantee of financial wellbeing."
    )


class AnalysisSessionSummary(BaseModel):
    session_id: str
    household_id: str
    owner_user_id: str
    data_source: DataSourceType
    session_name: str
    analysis_type: AnalysisType
    processing_status: SessionProcessingStatus
    is_active: bool
    analysis_period: Optional[str] = None
    data_quality_status: str = "clean"
    overlapping_period_warning: Optional[str] = None
    last_analyzed_at: Optional[str] = None
    created_at: Optional[str] = None
    row_count: Optional[int] = None
    forecasting_supported: Optional[bool] = None


class UnifiedAnalysisResponse(BaseModel):
    session: AnalysisSessionSummary
    income_analysis: Dict[str, Any]
    expense_analysis: Dict[str, Any]
    savings_analysis: Dict[str, Any]
    loan_analysis: Dict[str, Any]
    bills_analysis: Dict[str, Any]
    iou_analysis: Dict[str, Any]
    goal_analysis: Dict[str, Any]
    household_analysis: Dict[str, Any]
    monthly_trends: List[Dict[str, Any]]
    category_spending: List[Dict[str, Any]]
    stability_assessment: FinancialStabilityAssessment
    forecast_readiness: Dict[str, Any]
    forecast: Optional[Dict[str, Any]] = None
    summary_compatible: HouseholdSummaryResponse
    calculation_warnings: List[str] = Field(default_factory=list)
    value_provenance_note: str


class AnalysisSessionComparisonItem(BaseModel):
    session_id: str
    session_name: str
    data_source: DataSourceType
    analysis_period: Optional[str] = None
    monthly_income: Optional[float] = None
    monthly_expenses: Optional[float] = None
    monthly_commitments: Optional[float] = None
    monthly_surplus: Optional[float] = None
    stability_score: Optional[float] = None
    stability_status: str
    forecasting_supported: bool


class AnalysisSessionComparisonResponse(BaseModel):
    household_id: str
    compared_sessions: List[AnalysisSessionComparisonItem]
    note: str = "Comparison aligns distinct sessions side-by-side without merging or double-counting records."
