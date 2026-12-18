"""CSV upload, preprocessing review, analysis session management, and unified analysis endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from email.parser import BytesParser
from email.policy import default
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status

from app.ai_models.model_manager import AIModelManager, get_ai_model_manager
from app.models.schemas import (
    AnalysisSessionComparisonResponse,
    AnalysisSessionSummary,
    CsvPreprocessRequest,
    CsvUploadResponse,
    PreprocessingReviewResponse,
    UnifiedAnalysisResponse,
    UserContext,
)
from app.services.auth import assert_household_access, assert_household_writer, get_current_user
from app.services.csv_pipeline_adapter import (
    MAX_CSV_BYTES,
    REQUIRED_FIELDS_BY_ANALYSIS,
    run_mapped_csv_preprocessing,
    validate_and_inspect_csv_bytes,
)
from app.services.repository import SpendWiseRepository, get_repository
from app.services.unified_analysis import (
    compare_household_sessions,
    list_household_sessions_with_manual,
    manual_session_id,
    run_unified_session_analysis,
)

router = APIRouter(prefix="/households/{household_id}", tags=["CSV Upload & Unified Analysis Sessions"])


def _require_owned_csv_session(
    household_id: str,
    session_id: str,
    user: UserContext,
    repo: SpendWiseRepository,
) -> Dict[str, Any]:
    rec = repo.get_analysis_session(household_id, session_id)
    if not rec:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Analysis session not found."})
    if rec.get("owner_user_id") != user.user_id and not user.is_demo_user:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "FORBIDDEN", "message": "You do not have access to this analysis session."},
        )
    return rec


async def _extract_upload_payload(request: Request) -> tuple[bytes, str, str]:
    """Parse either multipart/form-data or application/json CSV upload without extra dependencies."""
    content_type = request.headers.get("content-type", "")
    raw_body = await request.body()
    if len(raw_body) > MAX_CSV_BYTES + 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail={"code": "FILE_TOO_LARGE", "message": "Upload payload exceeds 10 MB limit."},
        )

    if "multipart/form-data" in content_type.lower():
        msg = BytesParser(policy=default).parsebytes(
            f"Content-Type: {content_type}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1") + raw_body
        )
        file_bytes: Optional[bytes] = None
        filename = "upload.csv"
        analysis_type = "comprehensive"
        for part in msg.iter_parts():
            field_name = part.get_param("name", header="content-disposition")
            if field_name == "file":
                filename = part.get_filename() or "upload.csv"
                payload = part.get_payload(decode=True)
                file_bytes = payload if payload is not None else b""
            elif field_name == "analysis_type":
                val = part.get_payload(decode=True)
                if val:
                    analysis_type = val.decode("utf-8", errors="ignore").strip() or "comprehensive"
        if file_bytes is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "MISSING_FILE", "message": "No 'file' field was included in multipart upload."},
            )
        return file_bytes, filename, analysis_type

    if "application/json" in content_type.lower():
        import json

        try:
            body_json = json.loads(raw_body.decode("utf-8"))
        except Exception as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_JSON", "message": "Invalid JSON upload payload."},
            ) from exc
        filename = str(body_json.get("filename") or "upload.csv")
        csv_text = str(body_json.get("csv_content") or "")
        analysis_type = str(body_json.get("analysis_type") or "comprehensive")
        return csv_text.encode("utf-8"), filename, analysis_type

    raise HTTPException(
        status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
        detail={"code": "UNSUPPORTED_MEDIA_TYPE", "message": "Use multipart/form-data or application/json for CSV upload."},
    )


@router.post("/csv/upload", response_model=CsvUploadResponse, status_code=status.HTTP_201_CREATED)
async def upload_financial_csv(
    household_id: str,
    request: Request,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> CsvUploadResponse:
    """Validate uploaded CSV structure, store original file privately, and suggest column mappings."""
    assert_household_writer(household_id, user, repo)
    file_bytes, filename, analysis_type = await _extract_upload_payload(request)
    if analysis_type not in REQUIRED_FIELDS_BY_ANALYSIS:
        analysis_type = "comprehensive"

    inspection = validate_and_inspect_csv_bytes(file_bytes, filename)
    session_id = str(uuid.uuid4())
    sess_dir = repo.get_session_storage_dir(household_id, session_id, create=True)
    raw_path = sess_dir / "raw_upload.csv"
    raw_path.write_bytes(file_bytes)

    repo.create_analysis_session(
        {
            "id": session_id,
            "household_id": household_id,
            "owner_user_id": user.user_id,
            "data_source": "csv_upload",
            "session_name": inspection["filename"],
            "analysis_type": analysis_type,
            "processing_status": "uploaded_pending_mapping",
            "is_active": False,
            "source_metadata": {
                "filename": inspection["filename"],
                "file_size_bytes": inspection["file_size_bytes"],
                "sha256": inspection["sha256"],
                "row_count": inspection["row_count"],
                "detected_columns": inspection["detected_columns"],
                "raw_csv_path": str(raw_path),
            },
            "column_mapping": {},
            "validation_report": {},
        }
    )

    return CsvUploadResponse(
        session_id=session_id,
        household_id=household_id,
        analysis_type=analysis_type,  # type: ignore[arg-type]
        **inspection,
    )


@router.post("/csv/{session_id}/preprocess", response_model=PreprocessingReviewResponse)
def preprocess_uploaded_csv(
    household_id: str,
    session_id: str,
    payload: CsvPreprocessRequest,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> PreprocessingReviewResponse:
    """Run mandatory `model_evaluation` preprocessing pipeline on the uploaded CSV before user approval."""
    assert_household_writer(household_id, user, repo)
    rec = _require_owned_csv_session(household_id, session_id, user, repo)
    src_meta = dict(rec.get("source_metadata") or {})
    raw_path = Path(src_meta.get("raw_csv_path") or (repo.get_session_storage_dir(household_id, session_id) / "raw_upload.csv"))
    if not raw_path.exists():
        raise HTTPException(
            status_code=404,
            detail={"code": "RAW_CSV_MISSING", "message": "Uploaded raw CSV file could not be located."},
        )

    work_dir = repo.get_session_storage_dir(household_id, session_id, create=True)
    prep = run_mapped_csv_preprocessing(
        raw_csv_path=raw_path,
        work_dir=work_dir,
        household_id=household_id,
        session_id=session_id,
        column_mapping=payload.column_mapping,
        analysis_type=payload.analysis_type,
        assume_shared_if_unmapped=payload.assume_shared_if_unmapped,
    )

    new_status = "preprocessed_pending_review" if prep["can_proceed"] else "insufficient_data"
    src_meta["synthesized_structural_columns"] = prep["synthesized_structural_columns"]
    repo.update_analysis_session(
        household_id,
        session_id,
        {
            "analysis_type": payload.analysis_type,
            "processing_status": new_status,
            "analysis_period": prep["analysis_period"],
            "source_metadata": src_meta,
            "column_mapping": payload.column_mapping,
            "validation_report": {
                "row_reconciliation": prep["row_reconciliation"],
                "missing_values_by_column": prep["missing_values_by_column"],
                "validation_errors": prep["validation_errors"],
                "validation_warnings": prep["validation_warnings"],
                "quarantine_reasons": prep["quarantine_reasons"],
                "available_financial_fields": prep["available_financial_fields"],
                "supported_analysis_types": prep["supported_analysis_types"],
                "can_proceed": prep["can_proceed"],
                "proceed_blockers": prep["proceed_blockers"],
                "forecasting_supported": prep["forecasting_supported"],
                "forecasting_reason": prep["forecasting_reason"],
                "quality_notices": prep["quality_notices"],
                "processed_dir": prep["processed_dir"],
            },
            "cleaned_storage_ref": prep["processed_dir"],
        },
    )

    return PreprocessingReviewResponse(
        session_id=session_id,
        household_id=household_id,
        session_name=rec["session_name"],
        analysis_type=payload.analysis_type,
        processing_status=new_status,  # type: ignore[arg-type]
        source_metadata=src_meta,
        row_reconciliation=prep["row_reconciliation"],
        missing_values_by_column=prep["missing_values_by_column"],
        validation_errors=prep["validation_errors"],
        validation_warnings=prep["validation_warnings"],
        quarantine_reasons=prep["quarantine_reasons"],
        available_financial_fields=prep["available_financial_fields"],
        supported_analysis_types=prep["supported_analysis_types"],  # type: ignore[arg-type]
        can_proceed=prep["can_proceed"],
        proceed_blockers=prep["proceed_blockers"],
        forecasting_supported=prep["forecasting_supported"],
        forecasting_reason=prep["forecasting_reason"],
        quality_notices=prep["quality_notices"],
        preview_cleaned_rows=prep["preview_cleaned_rows"],
        preview_quarantined_rows=prep["preview_quarantined_rows"],
        preprocessing_report=prep["preprocessing_report"],
    )


@router.post("/analysis-sessions/{session_id}/approve", response_model=UnifiedAnalysisResponse)
def approve_and_analyze_csv_session(
    household_id: str,
    session_id: str,
    activate: bool = Query(default=True),
    include_forecast: bool = Query(default=True),
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
    manager: AIModelManager = Depends(get_ai_model_manager),
) -> UnifiedAnalysisResponse:
    """Confirm preprocessed cleaned CSV dataset, trigger unified engine + stability + Chronos-Bolt, and optionally activate."""
    assert_household_writer(household_id, user, repo)
    rec = _require_owned_csv_session(household_id, session_id, user, repo)
    val_rep = rec.get("validation_report") or {}
    if rec.get("processing_status") not in ("preprocessed_pending_review", "approved_and_analyzed") or not val_rep.get("can_proceed"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "PREPROCESSING_INCOMPLETE",
                "message": "Dataset must successfully pass preprocessing validation before confirmation.",
            },
        )

    if activate:
        repo.set_active_analysis_session(household_id, session_id)

    repo.update_analysis_session(
        household_id,
        session_id,
        {
            "processing_status": "approved_and_analyzed",
            "is_active": activate or bool(rec.get("is_active")),
            "last_analyzed_at": datetime.now(timezone.utc).isoformat(),
        },
    )

    should_forecast = include_forecast and bool(val_rep.get("forecasting_supported"))
    unified = run_unified_session_analysis(
        household_id=household_id,
        session_id=session_id,
        user=user,
        repo=repo,
        include_forecast=should_forecast,
        manager=manager,
    )

    repo.update_analysis_session(
        household_id,
        session_id,
        {
            "analysis_results": {
                "overlapping_period_warning": unified.session.overlapping_period_warning,
                "income_analysis": unified.income_analysis,
                "expense_analysis": unified.expense_analysis,
                "savings_analysis": unified.savings_analysis,
            },
            "stability_assessment": unified.stability_assessment.model_dump(),
            "forecast_results": unified.forecast,
        },
    )
    return unified


@router.get("/analysis-sessions", response_model=List[AnalysisSessionSummary])
def list_analysis_sessions(
    household_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> List[AnalysisSessionSummary]:
    assert_household_access(household_id, user, repo)
    return list_household_sessions_with_manual(household_id, user, repo)


@router.get("/analysis-sessions/compare", response_model=AnalysisSessionComparisonResponse)
def compare_sessions(
    household_id: str,
    session_ids: str = Query(..., description="Comma-separated analysis session IDs to compare"),
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> AnalysisSessionComparisonResponse:
    assert_household_access(household_id, user, repo)
    ids = [s.strip() for s in session_ids.split(",") if s.strip()]
    if not ids:
        raise HTTPException(status_code=400, detail={"code": "EMPTY_IDS", "message": "Provide at least one session_id."})
    items = compare_household_sessions(household_id=household_id, session_ids=ids, user=user, repo=repo)
    return AnalysisSessionComparisonResponse(household_id=household_id, compared_sessions=items)


@router.post("/analysis-sessions/{session_id}/activate", response_model=AnalysisSessionSummary)
def activate_analysis_session(
    household_id: str,
    session_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> AnalysisSessionSummary:
    assert_household_writer(household_id, user, repo)
    if session_id == manual_session_id(household_id):
        repo.set_active_analysis_session(household_id, None)
    else:
        rec = _require_owned_csv_session(household_id, session_id, user, repo)
        if rec.get("processing_status") != "approved_and_analyzed":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={"code": "APPROVAL_REQUIRED", "message": "Confirm preprocessing before activating this CSV dataset."},
            )
        repo.set_active_analysis_session(household_id, session_id)

    for s in list_household_sessions_with_manual(household_id, user, repo):
        if s.session_id == session_id:
            return s
    raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Session not found."})


@router.get("/analysis-sessions/{session_id}/analysis", response_model=UnifiedAnalysisResponse)
def get_session_unified_analysis(
    household_id: str,
    session_id: str,
    include_forecast: bool = Query(default=False),
    horizon_months: int = Query(default=12, ge=1, le=60),
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
    manager: AIModelManager = Depends(get_ai_model_manager),
) -> UnifiedAnalysisResponse:
    assert_household_access(household_id, user, repo)
    sid = None if session_id == "active" else session_id
    return run_unified_session_analysis(
        household_id=household_id,
        session_id=sid,
        user=user,
        repo=repo,
        include_forecast=include_forecast,
        horizon_months=horizon_months,
        manager=manager,
    )


@router.post("/analysis-sessions/{session_id}/forecast", response_model=UnifiedAnalysisResponse)
def run_session_forecast(
    household_id: str,
    session_id: str,
    horizon_months: int = Query(default=12, ge=1, le=60),
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
    manager: AIModelManager = Depends(get_ai_model_manager),
) -> UnifiedAnalysisResponse:
    assert_household_access(household_id, user, repo)
    sid = None if session_id == "active" else session_id
    return run_unified_session_analysis(
        household_id=household_id,
        session_id=sid,
        user=user,
        repo=repo,
        include_forecast=True,
        horizon_months=horizon_months,
        manager=manager,
    )


@router.delete("/analysis-sessions/{session_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_uploaded_session(
    household_id: str,
    session_id: str,
    user: UserContext = Depends(get_current_user),
    repo: SpendWiseRepository = Depends(get_repository),
) -> Response:
    assert_household_writer(household_id, user, repo)
    if session_id == manual_session_id(household_id):
        raise HTTPException(
            status_code=400,
            detail={"code": "CANNOT_DELETE_MANUAL_SESSION", "message": "The household Manual Ledger session cannot be deleted."},
        )
    _require_owned_csv_session(household_id, session_id, user, repo)
    repo.delete_analysis_session(household_id, session_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
