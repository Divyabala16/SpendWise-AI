"""Pydantic v2 schemas for the SpendWise AI model layer endpoints."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class ModelStatusItem(BaseModel):
    name: str
    model_id: str
    task_type: str
    license: str
    loaded: bool
    available: bool
    device: str
    status: str
    reason: Optional[str] = None
    last_loaded_at: Optional[str] = None


class AIModelsStatusResponse(BaseModel):
    hardware: Dict[str, Any]
    cache_dir: str
    models: List[ModelStatusItem]
    gemini_configured: bool


# ---------------------------------------------------------------------------
# Chronos-Bolt Forecasting Schemas
# ---------------------------------------------------------------------------

class ForecastRequest(BaseModel):
    household_id: str = Field(..., min_length=1)
    horizon_months: int = Field(default=12, ge=1, le=60)
    include_five_year_projection: bool = True
    assumed_annual_return_pct: float = Field(default=6.0, ge=0.0, le=30.0)
    assumed_inflation_pct: float = Field(default=5.0, ge=0.0, le=25.0)
    annual_step_up_pct: float = Field(default=0.0, ge=0.0, le=50.0)
    explain_with_gemini: bool = False


class ForecastPoint(BaseModel):
    month: str
    median: float
    lower_p10: Optional[float] = None
    upper_p90: Optional[float] = None


class MetricForecast(BaseModel):
    metric: Literal["income", "expenses", "savings", "cashflow"]
    historical: List[Dict[str, Any]]
    forecast: List[ForecastPoint]
    twelve_month_total_median: float


class FiveYearYearPoint(BaseModel):
    year: int
    total_contributed: float
    estimated_nominal_value: float
    estimated_real_value: float
    projected_annual_commitments: Optional[float] = None
    projected_unallocated_surplus: Optional[float] = None
    active_loans_remaining_count: Optional[int] = None


class FiveYearProjectionResult(BaseModel):
    label: str = "5-year illustrative scenario combining Chronos-Bolt baseline, verified commitments/loans/goals, and explicit user assumptions (not a guarantee)"
    starting_monthly_savings_baseline: float
    verified_baseline: Optional[Dict[str, Any]] = None
    monthly_projection_preview: List[Dict[str, Any]] = Field(default_factory=list)
    assumptions: List[str]
    formula: str
    yearly_series: List[FiveYearYearPoint]


class ForecastResponse(BaseModel):
    status: Literal["ok", "insufficient_data", "model_unavailable"]
    household_id: str
    model_id: str
    device: str
    historical_months_count: int
    horizon_months: int
    income_forecast: Optional[MetricForecast] = None
    expense_forecast: Optional[MetricForecast] = None
    savings_forecast: Optional[MetricForecast] = None
    cashflow_forecast: Optional[MetricForecast] = None
    trend_summary: str
    five_year_projection: Optional[FiveYearProjectionResult] = None
    data_warnings: List[str] = Field(default_factory=list)
    gemini_explanation: Optional[str] = None
    error_detail: Optional[str] = None
    disclaimer: str


# ---------------------------------------------------------------------------
# FinBERT Sentiment Schemas
# ---------------------------------------------------------------------------

class SentimentRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    household_id: Optional[str] = None


class SentimentScores(BaseModel):
    positive: float
    negative: float
    neutral: float


class SentimentResponse(BaseModel):
    status: Literal["ok", "model_unavailable"]
    model_id: str
    device: str
    label: Optional[Literal["positive", "negative", "neutral"]] = None
    confidence: Optional[float] = None
    scores: Optional[SentimentScores] = None
    classification_summary: str
    error_detail: Optional[str] = None
    disclaimer: str


# ---------------------------------------------------------------------------
# FinGPT & Combined Financial Language Understanding Schemas
# ---------------------------------------------------------------------------

FinGPTTask = Literal[
    "financial_understanding",
    "information_extraction",
    "financial_analysis",
    "headline_classification",
    "sentiment",
]


class FinancialAnalysisRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=4000)
    task: FinGPTTask = "financial_understanding"
    household_id: Optional[str] = None
    include_finbert: bool = True
    explain_with_gemini: bool = False


class FinGPTResult(BaseModel):
    status: Literal["ok", "model_unavailable", "unsupported_task"]
    model_id: str
    base_model_id: str
    task: str
    raw_output: Optional[str] = None
    structured_findings: Optional[Dict[str, Any]] = None
    hardware_or_access_limitation: Optional[str] = None


class FinancialAnalysisResponse(BaseModel):
    status: Literal["ok", "partial", "unavailable"]
    finbert_result: Optional[SentimentResponse] = None
    fingpt_result: FinGPTResult
    gemini_explanation: Optional[str] = None
    disclaimer: str
