"""SpendWise AI FastAPI application entrypoint."""

import logging

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse

from app.config import get_settings
from app.routers import ai_models, analysis_sessions, auth, chat, goals, households, insights, money

logger = logging.getLogger(__name__)

settings = get_settings()

app = FastAPI(
    title="SpendWise AI API",
    version="1.0.0",
    description=(
        "Full-stack Indian household finance backend with deterministic calculations, "
        "Supabase Auth/RLS membership checks, official-source RAG, and Gemini AI."
    ),
    openapi_url="/api/v1/openapi.json",
    docs_url="/api/v1/docs",
    redoc_url="/api/v1/redoc",
    swagger_ui_oauth2_redirect_url="/api/v1/docs/oauth2-redirect",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    detail = exc.detail
    if isinstance(detail, dict) and "code" in detail and "message" in detail:
        payload = detail
    else:
        payload = {"code": "HTTP_ERROR", "message": str(detail)}
    return JSONResponse(status_code=exc.status_code, content=payload)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={
            "code": "VALIDATION_ERROR",
            "message": "Request validation failed.",
            "details": exc.errors(),
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Ensure unhandled exceptions return clean JSON through CORSMiddleware instead of opaque network errors."""
    logger.exception("Unhandled server exception on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "code": "INTERNAL_SERVER_ERROR",
            "message": "An unexpected server error occurred while processing your request. Please retry.",
        },
    )


@app.get("/", tags=["Health"])
def root_info() -> dict:
    return {
        "name": "SpendWise AI API",
        "version": "1.0.0",
        "status": "ok",
        "health_url": "/health",
        "docs_url": "/api/v1/docs",
        "openapi_url": "/api/v1/openapi.json",
    }


@app.get("/docs", include_in_schema=False)
def swagger_docs_alias() -> HTMLResponse:
    return get_swagger_ui_html(
        openapi_url="/api/v1/openapi.json",
        title="SpendWise AI API - Swagger UI",
        oauth2_redirect_url="/api/v1/docs/oauth2-redirect",
    )


@app.get("/health", tags=["Health"])
def healthcheck() -> dict:
    return {"status": "ok"}


API_PREFIX = "/api/v1"
app.include_router(auth.router, prefix=API_PREFIX)
app.include_router(households.router, prefix=API_PREFIX)
app.include_router(money.router, prefix=API_PREFIX)
app.include_router(goals.router, prefix=API_PREFIX)
app.include_router(insights.router, prefix=API_PREFIX)
app.include_router(chat.router, prefix=API_PREFIX)
app.include_router(ai_models.router, prefix=API_PREFIX)
app.include_router(analysis_sessions.router, prefix=API_PREFIX)
