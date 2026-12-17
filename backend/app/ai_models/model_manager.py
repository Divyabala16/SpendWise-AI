"""Lazy model registry and availability manager for SpendWise AI."""

from __future__ import annotations

from typing import Optional

from app.ai_models.base_model import detect_hardware_profile, resolve_cache_dir
from app.ai_models.financial_nlp.finbert_model import FinBERTModel
from app.ai_models.financial_nlp.fingpt_model import FinGPTModel
from app.ai_models.financial_nlp.nlp_service import FinancialNLPService
from app.ai_models.forecasting.chronos_model import ChronosBoltModel
from app.ai_models.forecasting.forecasting_service import ForecastingService
from app.ai_models.schemas import AIModelsStatusResponse, ModelStatusItem
from app.config import Settings, get_settings
from app.services.repository import SpendWiseRepository


class AIModelManager:
    """Manages lazy-loaded pretrained AI models without blocking FastAPI startup."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self.cache_dir = resolve_cache_dir(settings.ai_model_cache_dir)
        self._chronos: Optional[ChronosBoltModel] = None
        self._finbert: Optional[FinBERTModel] = None
        self._fingpt: Optional[FinGPTModel] = None

    def get_chronos(self) -> ChronosBoltModel:
        if self._chronos is None:
            self._chronos = ChronosBoltModel(
                model_id=self.settings.chronos_model_id,
                cache_dir=self.cache_dir,
            )
        return self._chronos

    def get_finbert(self) -> FinBERTModel:
        if self._finbert is None:
            self._finbert = FinBERTModel(
                model_id=self.settings.finbert_model_id,
                cache_dir=self.cache_dir,
            )
        return self._finbert

    def get_fingpt(self) -> FinGPTModel:
        if self._fingpt is None:
            self._fingpt = FinGPTModel(
                model_id=self.settings.fingpt_model_id,
                base_model_id=self.settings.fingpt_base_model_id,
                hf_token=self.settings.hf_token,
                enable_local_load=self.settings.enable_fingpt_local,
                cache_dir=self.cache_dir,
            )
        return self._fingpt

    def get_forecasting_service(self, repo: SpendWiseRepository) -> ForecastingService:
        return ForecastingService(chronos=self.get_chronos(), repo=repo, settings=self.settings)

    def get_nlp_service(self) -> FinancialNLPService:
        return FinancialNLPService(
            finbert=self.get_finbert(),
            fingpt=self.get_fingpt(),
            settings=self.settings,
        )

    def get_status(self) -> AIModelsStatusResponse:
        models = [
            ModelStatusItem(**self.get_chronos().get_status()),
            ModelStatusItem(**self.get_finbert().get_status()),
            ModelStatusItem(**self.get_fingpt().get_status()),
        ]
        return AIModelsStatusResponse(
            hardware=detect_hardware_profile(),
            cache_dir=str(self.cache_dir),
            models=models,
            gemini_configured=self.settings.is_gemini_configured,
        )


_manager_singleton: Optional[AIModelManager] = None


def get_ai_model_manager() -> AIModelManager:
    global _manager_singleton
    if _manager_singleton is None:
        _manager_singleton = AIModelManager(get_settings())
    return _manager_singleton
