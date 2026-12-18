"""Chatbot session and message endpoints."""

from typing import Any, Dict, List
from fastapi import APIRouter, Depends

from app.config import Settings, get_settings
from app.models.schemas import ChatMessageRequest, ChatMessageResponse, UserContext
from app.services.auth import assert_household_access, assert_household_writer, get_current_user
from app.services.chat_service import ChatService
from app.services.repository import SpendWiseRepository, get_repository

router = APIRouter(prefix="/households/{household_id}/chat", tags=["SpendWise AI Chatbot"])


@router.get("/sessions")
def list_chat_sessions(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[Dict[str, Any]]:
    assert_household_access(household_id, user, repo)
    return repo.list_items("chat_sessions", household_id)


@router.get("/sessions/{session_id}/messages")
def list_session_messages(
    household_id: str,
    session_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[Dict[str, Any]]:
    assert_household_access(household_id, user, repo)
    msgs = repo.list_items("chat_messages", household_id)
    return [m for m in msgs if m.get("session_id") == session_id]


@router.post("/messages", response_model=ChatMessageResponse)
def send_chat_message(
    household_id: str,
    payload: ChatMessageRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
    settings: Settings = Depends(get_settings),
) -> ChatMessageResponse:
    assert_household_writer(household_id, user, repo)
    service = ChatService(settings=settings, repo=repo)
    return service.send_message(
        household_id=household_id,
        user=user,
        message=payload.message,
        session_id=payload.session_id,
        analysis_session_id=payload.analysis_session_id,
    )
