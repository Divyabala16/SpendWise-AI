"""Unit tests for Supabase new Publishable/Secret API key headers and user JWT verification."""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import HTTPException

from app.config import Settings
from app.services import auth as auth_service
from app.services.repository import SpendWiseRepository


def test_repository_headers_for_new_sb_secret_key() -> None:
    settings = Settings(
        demo_mode=False,
        supabase_url="https://exampleproj.supabase.co",
        supabase_service_role_key="sb_secret_test_non_jwt_opaque_key",
    )
    assert settings.is_supabase_configured is True

    repo = SpendWiseRepository(settings, use_memory=False)
    headers = repo._sb_headers()

    assert headers["apikey"] == "sb_secret_test_non_jwt_opaque_key"
    assert "Authorization" not in headers
    assert headers["Content-Type"] == "application/json"


def test_repository_headers_preserve_legacy_jwt_service_role_key() -> None:
    legacy_jwt = jwt.encode({"role": "service_role"}, "legacy-secret-for-test-only", algorithm="HS256")
    settings = Settings(
        demo_mode=False,
        supabase_url="https://exampleproj.supabase.co",
        supabase_service_role_key=legacy_jwt,
    )
    repo = SpendWiseRepository(settings, use_memory=False)
    headers = repo._sb_headers()

    assert headers["apikey"] == legacy_jwt
    assert headers["Authorization"] == f"Bearer {legacy_jwt}"


def test_api_keys_and_malformed_or_none_alg_tokens_rejected_as_user_jwt() -> None:
    settings = Settings(
        demo_mode=False,
        supabase_url="https://exampleproj.supabase.co",
        supabase_anon_key="sb_publishable_test_key",
        supabase_service_role_key="sb_secret_test_key",
        supabase_jwt_secret="super-secret-hs256-signing-key-32bytes",
    )

    # Secret or publishable API keys must never be accepted as user Bearer tokens
    for api_key_token in ("sb_secret_test_key", "sb_publishable_test_key"):
        with pytest.raises(HTTPException) as exc:
            auth_service._decode_supabase_jwt(api_key_token, settings)
        assert exc.value.status_code == 401

    # Malformed token rejected
    with pytest.raises(HTTPException) as exc:
        auth_service._decode_supabase_jwt("not-a-jwt", settings)
    assert exc.value.status_code == 401

    # Unsigned alg=none JWT rejected
    none_token = jwt.encode({"sub": "user-1"}, key=None, algorithm=None)
    with pytest.raises(HTTPException) as exc:
        auth_service._decode_supabase_jwt(none_token, settings)
    assert exc.value.status_code == 401


def test_hs256_user_jwt_valid_and_invalid() -> None:
    secret = "test-hs256-secret-at-least-32-chars!"
    settings = Settings(
        demo_mode=False,
        supabase_url="https://exampleproj.supabase.co",
        supabase_service_role_key="sb_secret_test_key",
        supabase_jwt_secret=secret,
    )

    valid_token = jwt.encode(
        {
            "sub": "user-123",
            "email": "ananya@example.com",
            "user_metadata": {"display_name": "Ananya"},
            "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
        },
        secret,
        algorithm="HS256",
    )
    user = auth_service._decode_supabase_jwt(valid_token, settings)
    assert user.user_id == "user-123"
    assert user.email == "ananya@example.com"
    assert user.display_name == "Ananya"
    assert user.is_demo_user is False

    # Wrong signature rejected
    bad_token = jwt.encode({"sub": "user-123"}, "wrong-secret-at-least-32-characters", algorithm="HS256")
    with pytest.raises(HTTPException) as exc:
        auth_service._decode_supabase_jwt(bad_token, settings)
    assert exc.value.status_code == 401


def test_es256_user_jwt_verified_via_jwks(monkeypatch: pytest.MonkeyPatch) -> None:
    private_key = ec.generate_private_key(ec.SECP256R1())
    public_key = private_key.public_key()
    wrong_key = ec.generate_private_key(ec.SECP256R1())

    settings = Settings(
        demo_mode=False,
        supabase_url="https://exampleproj.supabase.co",
        supabase_anon_key="sb_publishable_test_key",
        supabase_service_role_key="sb_secret_test_key",
        supabase_jwt_secret="",
    )

    class FakeJwkClient:
        def get_signing_key_from_jwt(self, _token: str):
            return SimpleNamespace(key=public_key)

    monkeypatch.setattr(auth_service, "_get_jwk_client", lambda _url: FakeJwkClient())

    valid_es256 = jwt.encode(
        {"sub": "es-user-1", "email": "rohan@example.com", "exp": datetime.now(timezone.utc) + timedelta(minutes=10)},
        private_key,
        algorithm="ES256",
        headers={"kid": "kid-1"},
    )
    user = auth_service._decode_supabase_jwt(valid_es256, settings)
    assert user.user_id == "es-user-1"

    bad_es256 = jwt.encode(
        {"sub": "es-user-1"},
        wrong_key,
        algorithm="ES256",
        headers={"kid": "kid-1"},
    )
    with pytest.raises(HTTPException) as exc:
        auth_service._decode_supabase_jwt(bad_es256, settings)
    assert exc.value.status_code == 401


def test_auth_v1_user_fallback_uses_publishable_apikey_and_rejects_invalid(monkeypatch: pytest.MonkeyPatch) -> None:
    captured = {}

    class FakeResponse:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class FakeClient:
        def __init__(self, timeout: float):
            _ = timeout

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def get(self, url: str, headers: dict):
            captured["url"] = url
            captured["headers"] = headers
            if headers["Authorization"] == "Bearer " + valid_token:
                return FakeResponse(200, {"id": "fallback-user-1", "email": "meera@example.com", "user_metadata": {}})
            return FakeResponse(401, {"msg": "Invalid JWT"})

    monkeypatch.setattr(auth_service.httpx, "Client", FakeClient)

    settings = Settings(
        demo_mode=False,
        supabase_url="https://exampleproj.supabase.co",
        supabase_anon_key="sb_publishable_public_key",
        supabase_service_role_key="sb_secret_private_key",
        supabase_jwt_secret="",
    )

    valid_token = jwt.encode({"sub": "fallback-user-1"}, "external-hs256-secret-key-32chars!", algorithm="HS256")
    user = auth_service._decode_supabase_jwt(valid_token, settings)
    assert user.user_id == "fallback-user-1"
    assert captured["url"] == "https://exampleproj.supabase.co/auth/v1/user"
    assert captured["headers"]["apikey"] == "sb_publishable_public_key"
    assert captured["headers"]["Authorization"] == f"Bearer {valid_token}"

    rejected_token = jwt.encode({"sub": "bad-user"}, "external-hs256-secret-key-32chars!", algorithm="HS256")
    with pytest.raises(HTTPException) as exc:
        auth_service._decode_supabase_jwt(rejected_token, settings)
    assert exc.value.status_code == 401


def test_demo_token_rejected_when_demo_mode_disabled_or_in_production() -> None:
    # 1. Local dev with demo_mode=False rejects demo-token and unauthenticated requests
    dev_real = Settings(
        app_env="development",
        demo_mode=False,
        supabase_url="https://exampleproj.supabase.co",
        supabase_anon_key="sb_publishable_public_key",
        supabase_service_role_key="sb_secret_private_key",
    )
    assert dev_real.is_local_demo_active is False
    with pytest.raises(HTTPException) as exc:
        auth_service.get_current_user(authorization="Bearer demo-token", settings=dev_real)
    assert exc.value.status_code == 401
    assert exc.value.detail["code"] == "INVALID_TOKEN"

    with pytest.raises(HTTPException) as exc2:
        auth_service.get_current_user(authorization="Bearer malformed-token", settings=dev_real)
    assert exc2.value.status_code == 401
    assert exc2.value.detail["code"] == "INVALID_TOKEN"

    # 2. Production NEVER activates demo mode even if demo_mode=True in env
    prod_misconfigured = Settings(
        app_env="production",
        demo_mode=True,
        supabase_url="https://exampleproj.supabase.co",
        supabase_anon_key="sb_publishable_public_key",
        supabase_service_role_key="sb_secret_private_key",
    )
    assert prod_misconfigured.is_production is True
    assert prod_misconfigured.is_local_demo_active is False
    with pytest.raises(HTTPException) as prod_unauth:
        auth_service.get_current_user(authorization=None, settings=prod_misconfigured)
    assert prod_unauth.value.status_code == 401
    with pytest.raises(HTTPException) as prod_demo:
        auth_service.get_current_user(authorization="Bearer demo-token", settings=prod_misconfigured)
    assert prod_demo.value.status_code == 401

    # 3. Local dev with demo_mode=True enables demo user even when Supabase creds exist
    dev_demo = Settings(
        app_env="development",
        demo_mode=True,
        supabase_url="https://exampleproj.supabase.co",
        supabase_anon_key="sb_publishable_public_key",
        supabase_service_role_key="sb_secret_private_key",
    )
    assert dev_demo.is_local_demo_active is True
    demo_user = auth_service.get_current_user(authorization=None, settings=dev_demo)
    assert demo_user.is_demo_user is True
    assert demo_user.display_name == "Ananya Sharma (Demo)"
