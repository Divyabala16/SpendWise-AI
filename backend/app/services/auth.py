"""Authentication and household membership authorization dependencies."""

from __future__ import annotations

from functools import lru_cache
from typing import Any, Dict, Optional, Tuple

import httpx
import jwt
from fastapi import Depends, Header, HTTPException, status
from jwt import PyJWKClient, PyJWKClientError

from app.config import Settings, get_settings
from app.models.schemas import UserContext
from app.services.repository import DEMO_USER_ID, SpendWiseRepository, get_repository

ASYMMETRIC_ALGS = ("ES256", "RS256", "EdDSA")


@lru_cache(maxsize=4)
def _get_jwk_client(jwks_url: str) -> PyJWKClient:
    return PyJWKClient(jwks_url, cache_keys=True, lifespan=300)


def _user_from_claims(payload: Dict[str, Any], sub_override: Optional[str] = None) -> UserContext:
    sub = sub_override or payload.get("sub")
    if not sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Token missing subject claim."},
        )
    email = payload.get("email")
    meta = payload.get("user_metadata") or {}
    display_name = meta.get("display_name") or meta.get("full_name") or (email.split("@")[0] if email else "Member")
    return UserContext(user_id=sub, email=email, display_name=display_name, is_demo_user=False)


def _verify_via_auth_endpoint(token: str, settings: Settings) -> UserContext:
    """Validate an authenticated user JWT with Supabase Auth /auth/v1/user."""
    url = f"{settings.supabase_url.rstrip('/')}/auth/v1/user"
    api_key = (settings.supabase_anon_key or settings.supabase_service_role_key).strip()
    headers = {
        "apikey": api_key,
        "Authorization": f"Bearer {token}",
    }
    try:
        with httpx.Client(timeout=10.0) as client:
            resp = client.get(url, headers=headers)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "AUTH_SERVICE_UNAVAILABLE", "message": f"Could not verify token with Supabase: {exc}"},
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Authentication token rejected by Supabase Auth."},
        )
    user_data = resp.json()
    return _user_from_claims(user_data, sub_override=user_data.get("id"))


def _decode_supabase_jwt(token: str, settings: Settings) -> UserContext:
    """Validate a Supabase Auth user JWT and return the authenticated UserContext."""
    if token == "demo-token":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "INVALID_TOKEN",
                "message": "Demo authentication token is not valid when Supabase authentication is active.",
            },
        )

    if token.startswith("sb_"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Supabase API keys cannot be used as user session tokens."},
        )

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": f"Malformed authentication token: {exc}"},
        ) from exc

    alg = header.get("alg")
    if not alg or str(alg).lower() == "none":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={"code": "INVALID_TOKEN", "message": "Unsupported JWT signing algorithm."},
        )

    # 1. Legacy symmetric HS256 verification when SUPABASE_JWT_SECRET is configured
    if alg == "HS256" and settings.supabase_jwt_secret and "your-supabase" not in settings.supabase_jwt_secret:
        try:
            payload = jwt.decode(
                token,
                settings.supabase_jwt_secret,
                algorithms=["HS256"],
                options={"verify_aud": False},
            )
            return _user_from_claims(payload)
        except jwt.PyJWTError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "INVALID_TOKEN", "message": f"Invalid or expired authentication token: {exc}"},
            ) from exc

    # 2. Asymmetric verification (ES256/RS256/EdDSA) via Supabase JWKS endpoint
    if alg in ASYMMETRIC_ALGS and settings.is_supabase_configured and header.get("kid"):
        jwks_url = f"{settings.supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
        try:
            signing_key = _get_jwk_client(jwks_url).get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                options={"verify_aud": False},
            )
            return _user_from_claims(payload)
        except PyJWKClientError:
            # Fall back to /auth/v1/user if JWKS discovery/lookup fails
            pass
        except jwt.PyJWTError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail={"code": "INVALID_TOKEN", "message": f"Invalid or expired authentication token: {exc}"},
            ) from exc

    # 3. Fallback: validate token directly with Supabase Auth /auth/v1/user
    if settings.is_supabase_configured:
        return _verify_via_auth_endpoint(token, settings)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": "AUTH_NOT_CONFIGURED", "message": "Supabase authentication is not configured."},
    )


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> UserContext:
    """Resolve the current authenticated user (or explicit local demo user in non-production Demo Mode)."""
    if settings.is_local_demo_active:
        if not authorization:
            return UserContext(
                user_id=DEMO_USER_ID,
                email="demo@spendwise.local",
                display_name="Ananya Sharma (Demo)",
                is_demo_user=True,
            )
        if authorization.lower().startswith("bearer "):
            token = authorization.split(" ", 1)[1].strip()
            if not token or token == "demo-token":
                return UserContext(
                    user_id=DEMO_USER_ID,
                    email="demo@spendwise.local",
                    display_name="Ananya Sharma (Demo)",
                    is_demo_user=True,
                )
            return _decode_supabase_jwt(token, settings)

    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        if token:
            return _decode_supabase_jwt(token, settings)

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": "UNAUTHORIZED", "message": "Bearer authentication token required."},
    )


def assert_household_access(
    household_id: str,
    user: UserContext,
    repo: SpendWiseRepository,
    allowed_roles: Optional[Tuple[str, ...]] = None,
) -> Dict[str, Any]:
    """Strictly verify active household membership and optional role authorization."""
    membership = repo.get_user_household_membership(household_id, user.user_id)
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "HOUSEHOLD_ACCESS_DENIED",
                "message": "You do not have active membership access to this household.",
            },
        )
    role = membership.get("role", "viewer")
    if allowed_roles is not None and role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code": "INSUFFICIENT_ROLE",
                "message": f"Role '{role}' does not have permission to perform this action.",
            },
        )
    return membership


def assert_household_writer(
    household_id: str,
    user: UserContext,
    repo: SpendWiseRepository,
) -> Dict[str, Any]:
    """Require organizer or member role (blocks read-only viewers)."""
    return assert_household_access(household_id, user, repo, allowed_roles=("organizer", "member"))


def assert_household_organizer(
    household_id: str,
    user: UserContext,
    repo: SpendWiseRepository,
) -> Dict[str, Any]:
    """Require organizer role."""
    return assert_household_access(household_id, user, repo, allowed_roles=("organizer",))
