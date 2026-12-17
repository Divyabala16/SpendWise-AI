"""Authentication, profile, consent, and service status endpoints."""

from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.models.schemas import (
    ProfileResponse,
    ProfileUpdate,
    ServiceStatusResponse,
    UserContext,
)
from app.services.auth import get_current_user
from app.services.repository import SpendWiseRepository, get_repository

router = APIRouter(tags=["Auth & Status"])


@router.get("/status", response_model=ServiceStatusResponse)
def get_service_status(settings: Settings = Depends(get_settings)) -> ServiceStatusResponse:
    """Return non-sensitive configuration status for frontend banners."""
    demo_active = settings.is_local_demo_active
    if demo_active:
        msg = "Running in local Demo Mode with fictional sample Indian household data."
    elif settings.is_supabase_configured and not settings.is_gemini_configured:
        msg = "Connected to Supabase. Gemini AI key is not configured; deterministic assistant mode is active."
    elif settings.is_supabase_configured and settings.is_gemini_configured:
        msg = "Connected to Supabase and Gemini AI."
    else:
        msg = "External services need configuration. See .env.example."

    return ServiceStatusResponse(
        app_env=settings.app_env,
        demo_mode=demo_active,
        supabase_configured=settings.is_supabase_configured,
        gemini_configured=settings.is_gemini_configured,
        live_market_data_connected=False,
        message=msg,
    )


@router.get("/auth/me", response_model=UserContext)
def get_authenticated_user(user: UserContext = Depends(get_current_user)) -> UserContext:
    """Validate token and return authenticated user context."""
    return user


@router.get("/profile", response_model=ProfileResponse)
def get_profile(
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> ProfileResponse:
    prof = repo.get_or_create_profile(user.user_id, user.display_name)
    return ProfileResponse(**prof)


@router.patch("/profile", response_model=ProfileResponse)
def update_profile(
    payload: ProfileUpdate,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> ProfileResponse:
    prof = repo.update_profile(user.user_id, payload.model_dump(exclude_unset=True))
    return ProfileResponse(**prof)
