"""FastAPI endpoints for SpendWise AI's pretrained model layer (Chronos-Bolt, FinBERT, FinGPT)."""

import logging

from fastapi import APIRouter, Depends, HTTPException, status

logger = logging.getLogger(__name__)

from app.ai_models.model_manager import AIModelManager, get_ai_model_manager
from app.ai_models.schemas import (
    AIModelsStatusResponse,
    FinancialAnalysisRequest,
    FinancialAnalysisResponse,
    ForecastRequest,
    ForecastResponse,
    SentimentRequest,
    SentimentResponse,
)
from app.models.schemas import UserContext
from app.services.auth import assert_household_access, get_current_user
from app.services.repository import SpendWiseRepository, get_repository

router = APIRouter(prefix="/ai-models", tags=["AI Model Layer (Chronos-Bolt, FinBERT, FinGPT)"])


@router.get("/status", response_model=AIModelsStatusResponse)
def get_ai_models_status(
    user: UserContext = Depends(get_current_user),
    manager: AIModelManager = Depends(get_ai_model_manager),
) -> AIModelsStatusResponse:
    """Inspect availability, lazy-load state, and hardware profile for Chronos-Bolt, FinBERT, and FinGPT."""
    _ = user
    return manager.get_status()


@router.post("/forecast", response_model=ForecastResponse)
def run_household_forecast(
    payload: ForecastRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
    manager: AIModelManager = Depends(get_ai_model_manager),
) -> ForecastResponse:
    """Generate Chronos-Bolt forecasts (up to 24m) and 5-year scenario projections from authorized household history."""
    assert_household_access(payload.household_id, user, repo)
    try:
        service = manager.get_forecasting_service(repo)
        return service.forecast_household(payload)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Unhandled error during /ai-models/forecast for household %s", payload.household_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "FORECAST_ERROR", "message": "Unable to generate household financial forecast."},
        ) from exc


@router.post("/sentiment", response_model=SentimentResponse)
def analyze_financial_sentiment(
    payload: SentimentRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
    manager: AIModelManager = Depends(get_ai_model_manager),
) -> SentimentResponse:
    """Classify financial news, reports, or updates using pretrained FinBERT."""
    if payload.household_id:
        assert_household_access(payload.household_id, user, repo)
    if not payload.text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "EMPTY_TEXT", "message": "Text must not be blank."},
        )
    return manager.get_nlp_service().analyze_sentiment(payload.text)


@router.post("/financial-analysis", response_model=FinancialAnalysisResponse)
def run_financial_language_analysis(
    payload: FinancialAnalysisRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
    manager: AIModelManager = Depends(get_ai_model_manager),
) -> FinancialAnalysisResponse:
    """Analyze financial text using FinBERT sentiment, FinGPT understanding (when hardware/token allow), and optional Gemini explanation."""
    if payload.household_id:
        assert_household_access(payload.household_id, user, repo)
    if not payload.text.strip():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "EMPTY_TEXT", "message": "Text must not be blank."},
        )
    return manager.get_nlp_service().analyze_financial_text(payload)
