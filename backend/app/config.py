"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ENV_FILE = Path(__file__).resolve().parents[1] / ".env"


class Settings(BaseSettings):
    """Typed backend settings. Secrets remain strictly server-side."""

    model_config = SettingsConfigDict(
        env_file=(str(BACKEND_ENV_FILE), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    demo_mode: bool = True
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    supabase_url: str = ""
    supabase_anon_key: str = ""
    supabase_service_role_key: str = ""
    supabase_jwt_secret: str = ""

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    enable_google_search_grounding: bool = False

    # Chatbot Rulebook Configuration (v1.0)
    high_spending_increase_pct: float = 20.0
    high_spending_min_delta_inr: float = 1000.0
    rulebook_version: str = "1.0"
    rulebook_pdf_path: str = str(
        Path(__file__).resolve().parents[1]
        / "resources"
        / "rulebooks"
        / "SpendWise_AI_Financial_Chatbot_Rulebook.pdf"
    )
    rulebook_config_path: str = str(
        Path(__file__).resolve().parents[1]
        / "resources"
        / "rulebooks"
        / "rulebook_v1.json"
    )

    # AI Model Layer (Chronos-Bolt, FinBERT, FinGPT)
    chronos_model_id: str = "amazon/chronos-bolt-small"
    finbert_model_id: str = "ProsusAI/finbert"
    fingpt_model_id: str = "FinGPT/fingpt-mt_llama2-7b_lora"
    fingpt_base_model_id: str = "meta-llama/Llama-2-7b-chat-hf"
    enable_fingpt_local: bool = False
    hf_token: str = ""
    ai_model_cache_dir: str = ""

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() in ("production", "prod")

    @property
    def is_local_demo_active(self) -> bool:
        """Explicit local-development-only demo mode; never active in production."""
        return bool(self.demo_mode) and not self.is_production

    @property
    def is_supabase_configured(self) -> bool:
        return (
            bool(self.supabase_url)
            and "your-project-ref" not in self.supabase_url
            and bool(self.supabase_service_role_key)
            and "your-supabase" not in self.supabase_service_role_key
        )

    @property
    def normalized_gemini_api_key(self) -> str:
        return self.gemini_api_key.strip().strip('"').strip("'")

    @property
    def normalized_gemini_model(self) -> str:
        cleaned = (self.gemini_model or "gemini-3.5-flash-lite").strip().strip('"').strip("'")
        return cleaned or "gemini-3.5-flash-lite"

    @property
    def is_gemini_configured(self) -> bool:
        key = self.normalized_gemini_api_key
        lowered = key.lower()
        return (
            bool(key)
            and "your-gemini" not in lowered
            and "your_gemini" not in lowered
            and "placeholder" not in lowered
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()
