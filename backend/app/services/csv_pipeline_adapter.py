"""Server-side CSV upload validator, column mapper, and adapter wrapping `model_evaluation`.

Strict guarantees:
- Reuses `model_evaluation` (schema, loader, rules, aggregator, pipeline, report) directly.
- Never mutates the original uploaded CSV file (stored privately per session).
- Never routes unpreprocessed raw CSV directly to financial calculations, Chronos-Bolt, or Gemini.
- Preserves missing values as missing (`""`) and zero as zero; never invents financial figures.
"""

from __future__ import annotations

import csv
import hashlib
import io
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status

# Ensure repo root is importable so backend reuses model_evaluation directly
REPO_ROOT = Path(__file__).resolve().parents[3]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from model_evaluation.pipeline import PipelineResult, run_preprocessing_pipeline  # noqa: E402
from model_evaluation.schema import SOURCE_COLUMNS, SchemaConfig  # noqa: E402

MAX_CSV_BYTES = 10 * 1024 * 1024  # 10 MB hard upload cap
MAX_CSV_ROWS = 25_000

FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")

REQUIRED_FIELDS_BY_ANALYSIS: Dict[str, List[str]] = {
    "cashflow_and_stability": ["month", "monthly_income_inr", "monthly_expenses_inr"],
    "comprehensive": ["month", "monthly_income_inr", "monthly_expenses_inr"],
    "forecasting": ["month", "monthly_income_inr", "monthly_expenses_inr"],
}

TARGET_ALIASES: Dict[str, Tuple[str, ...]] = {
    "record_id": ("record_id", "row_id", "entry_id", "transaction_id", "tx_id"),
    "household_id": ("household_id", "family_id", "hh_id"),
    "member_id": ("member_id", "person_id", "member", "member_name"),
    "month": ("month", "period", "year_month", "month_year", "date", "transaction_date", "record_date"),
    "age_group": ("age_group", "age_bracket", "member_age_group"),
    "is_shared_in_household": ("is_shared_in_household", "is_shared", "shared", "share_with_household"),
    "monthly_income_inr": ("monthly_income_inr", "income", "monthly_income", "total_income", "income_inr", "salary_income"),
    "monthly_expenses_inr": ("monthly_expenses_inr", "expenses", "monthly_expenses", "total_expenses", "expenses_inr", "total_spend"),
    "essential_expenses_inr": ("essential_expenses_inr", "essential_expenses", "essentials", "needs_expenses", "fixed_expenses"),
    "discretionary_expenses_inr": ("discretionary_expenses_inr", "discretionary_expenses", "discretionary", "wants_expenses", "lifestyle_expenses"),
    "savings_balance_inr": ("savings_balance_inr", "savings_balance", "savings", "liquid_savings", "bank_balance"),
    "has_loan": ("has_loan", "loan_flag", "active_loan"),
    "loan_status": ("loan_status",),
    "loan_type": ("loan_type",),
    "loan_outstanding_inr": ("loan_outstanding_inr", "loan_outstanding", "outstanding_loan", "outstanding_principal", "debt_balance"),
    "monthly_emi_inr": ("monthly_emi_inr", "monthly_emi", "emi", "emi_amount", "loan_emi"),
    "loan_interest_rate_pct": ("loan_interest_rate_pct", "loan_interest_rate", "interest_rate", "annual_interest_rate"),
    "recurring_bills_inr": ("recurring_bills_inr", "recurring_bills", "monthly_bills", "bills"),
    "overdue_bills_inr": ("overdue_bills_inr", "overdue_bills", "unpaid_overdue_bills"),
    "iou_lent_inr": ("iou_lent_inr", "iou_lent", "lent_amount"),
    "iou_borrowed_inr": ("iou_borrowed_inr", "iou_borrowed", "borrowed_amount"),
    "has_goal": ("has_goal", "goal_flag"),
    "goal_target_inr": ("goal_target_inr", "goal_target", "target_amount"),
    "goal_current_inr": ("goal_current_inr", "goal_current", "goal_saved", "current_goal_savings"),
    "goal_months_remaining": ("goal_months_remaining", "months_remaining", "goal_months"),
}

FLEXIBLE_SCHEMA_CONFIG = SchemaConfig(
    allowed_age_groups=("child", "adult", "senior"),
    allowed_loan_statuses=("no_loan", "complete", "details_unknown", "unknown", "active", "closed"),
    allowed_loan_types=(
        "education",
        "home",
        "gold",
        "vehicle",
        "personal",
        "not_applicable",
        "Home Loan",
        "Vehicle Loan",
        "Education Loan",
        "Personal Loan",
        "Gold Loan",
        "Consumer Durable Loan",
        "Business Loan",
        "Credit Card EMI",
        "Other",
    ),
)

_CURRENCY_PREFIX_RE = re.compile(r"^\s*(?:₹|INR|Rs\.?)\s*", re.IGNORECASE)
_ISO_DATE_RE = re.compile(r"^(\d{4})-(\d{2})-\d{2}$")
_SLASH_DATE_DMY_RE = re.compile(r"^(\d{1,2})/(\d{1,2})/(\d{4})$")


def sanitize_csv_export_cell(val: Any) -> str:
    """Prevent spreadsheet formula injection when exporting/previewing user strings."""
    text = "" if val is None else str(val)
    if text and text[0] in FORMULA_PREFIXES and not _is_signed_number(text):
        return f"'{text}"
    return text


def _is_signed_number(text: str) -> bool:
    try:
        float(text.replace(",", ""))
        return True
    except ValueError:
        return False


def _normalize_header_token(header: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", header.strip().lower()).strip("_")


def suggest_column_mappings(detected_columns: List[str]) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Suggest mappings from uploaded headers to canonical 25-column SpendWise names."""
    suggestions: List[Dict[str, Any]] = []
    target_claimants: Dict[str, List[str]] = {}

    # First pass: collect candidates per column
    preliminary: List[Tuple[str, Optional[str], str, List[str]]] = []
    for col in detected_columns:
        norm = _normalize_header_token(col)
        if col in SOURCE_COLUMNS:
            target_claimants.setdefault(col, []).append(col)
            preliminary.append((col, col, "exact", [col]))
            continue

        matched_targets: List[str] = []
        for target, aliases in TARGET_ALIASES.items():
            if norm == target or norm in aliases:
                matched_targets.append(target)
        if len(matched_targets) == 1:
            t = matched_targets[0]
            target_claimants.setdefault(t, []).append(col)
            preliminary.append((col, t, "alias", matched_targets))
        elif len(matched_targets) > 1:
            preliminary.append((col, None, "ambiguous", matched_targets))
        else:
            preliminary.append((col, None, "unmapped", []))

    ambiguous_cols: List[str] = []
    for col, suggested, conf, candidates in preliminary:
        if conf == "ambiguous":
            ambiguous_cols.append(col)
            suggestions.append(
                {
                    "csv_column": col,
                    "suggested_target": None,
                    "confidence": "ambiguous",
                    "candidate_targets": candidates,
                }
            )
        elif suggested and len(target_claimants.get(suggested, [])) > 1 and conf != "exact":
            ambiguous_cols.append(col)
            suggestions.append(
                {
                    "csv_column": col,
                    "suggested_target": None,
                    "confidence": "ambiguous",
                    "candidate_targets": [suggested],
                }
            )
        else:
            suggestions.append(
                {
                    "csv_column": col,
                    "suggested_target": suggested,
                    "confidence": conf,
                    "candidate_targets": candidates,
                }
            )

    return suggestions, ambiguous_cols


def validate_and_inspect_csv_bytes(
    raw_bytes: bytes,
    filename: str,
) -> Dict[str, Any]:
    """Validate uploaded CSV size, encoding, headers, and structure before persisting."""
    clean_name = Path(filename or "upload.csv").name
    if not clean_name.lower().endswith(".csv"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_FILE_TYPE", "message": "Only .csv files are supported."},
        )
    if len(raw_bytes) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "EMPTY_FILE", "message": "Uploaded CSV file is empty."},
        )
    if len(raw_bytes) > MAX_CSV_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail={"code": "FILE_TOO_LARGE", "message": "CSV file exceeds 10 MB upload limit."},
        )

    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "INVALID_ENCODING", "message": "CSV must be UTF-8 encoded text."},
        ) from exc

    try:
        reader = csv.DictReader(io.StringIO(text, newline=""), restkey="__extra__", restval="")
        if not reader.fieldnames:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "MISSING_HEADER", "message": "CSV header row is missing."},
            )
        headers = [h.strip() for h in reader.fieldnames]
        if any(not h for h in headers):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "BLANK_HEADER", "message": "CSV contains an empty column header name."},
            )
        if len(headers) != len(set(headers)):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "DUPLICATE_HEADER", "message": "CSV contains duplicate column names."},
            )

        rows: List[Dict[str, str]] = []
        for idx, row in enumerate(reader, start=1):
            if idx > MAX_CSV_ROWS:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail={"code": "TOO_MANY_ROWS", "message": f"CSV exceeds maximum supported {MAX_CSV_ROWS:,} rows."},
                )
            rows.append({h: str(row.get(h, "")) for h in headers})
    except HTTPException:
        raise
    except csv.Error as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "MALFORMED_CSV", "message": f"Malformed CSV syntax: {exc}"},
        ) from exc

    if not rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "NO_DATA_ROWS", "message": "CSV contains headers but zero data rows."},
        )

    suggestions, ambiguous = suggest_column_mappings(headers)
    is_25_col = set(SOURCE_COLUMNS).issubset(set(headers))

    return {
        "filename": clean_name,
        "file_size_bytes": len(raw_bytes),
        "sha256": hashlib.sha256(raw_bytes).hexdigest(),
        "row_count": len(rows),
        "detected_columns": headers,
        "preview_rows": rows[:5],
        "mapping_suggestions": suggestions,
        "ambiguous_columns": ambiguous,
        "required_fields_by_analysis_type": REQUIRED_FIELDS_BY_ANALYSIS,
        "is_spendwise_25_col_format": is_25_col,
    }


def _normalize_mapped_cell(target_col: str, raw_val: Optional[str]) -> str:
    """Normalize date/currency representations safely without inventing missing values."""
    if raw_val is None:
        return ""
    text = raw_val.strip()
    if text == "" or text.lower() in ("null", "na", "n/a", "unknown"):
        # Preserve explicit "unknown" on loan_status; keep missing token intact for loader
        return text

    if target_col == "month":
        m_iso = _ISO_DATE_RE.match(text)
        if m_iso:
            return f"{m_iso.group(1)}-{m_iso.group(2)}"
        m_dmy = _SLASH_DATE_DMY_RE.match(text)
        if m_dmy:
            return f"{m_dmy.group(3)}-{int(m_dmy.group(2)):02d}"
        return text

    if target_col.endswith("_inr") or target_col.endswith("_pct"):
        cleaned = _CURRENCY_PREFIX_RE.sub("", text).replace(",", "").strip()
        return cleaned

    return text


def run_mapped_csv_preprocessing(
    *,
    raw_csv_path: Path,
    work_dir: Path,
    household_id: str,
    session_id: str,
    column_mapping: Dict[str, Optional[str]],
    analysis_type: str,
    assume_shared_if_unmapped: bool = True,
) -> Dict[str, Any]:
    """Map uploaded CSV cleanly into canonical 25-column format and execute `model_evaluation` pipeline."""
    # Reverse map: target_col -> source_csv_col (must be 1-to-1 for mapped non-null targets)
    target_to_src: Dict[str, str] = {}
    for src_col, tgt_col in column_mapping.items():
        if not tgt_col:
            continue
        if tgt_col not in SOURCE_COLUMNS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "INVALID_TARGET_COLUMN", "message": f"Unknown target schema column: {tgt_col}"},
            )
        if tgt_col in target_to_src:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={
                    "code": "DUPLICATE_COLUMN_MAPPING",
                    "message": f"Multiple CSV columns mapped to '{tgt_col}': {target_to_src[tgt_col]} and {src_col}.",
                },
            )
        target_to_src[tgt_col] = src_col

    if "month" not in target_to_src:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "MISSING_REQUIRED_MAPPING",
                "message": "A date/month column must be mapped to 'month' before preprocessing.",
            },
        )
    if "monthly_income_inr" not in target_to_src and "monthly_expenses_inr" not in target_to_src:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "MISSING_REQUIRED_MAPPING",
                "message": "Map at least 'monthly_income_inr' or 'monthly_expenses_inr' before preprocessing.",
            },
        )

    # Read original upload read-only & materialize private mapped staging CSV without overwriting raw upload
    with raw_csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle, restkey="__extra__", restval="")
        raw_rows = list(reader)

    synthesized_cols: List[str] = []
    if "record_id" not in target_to_src:
        synthesized_cols.append("record_id")
    if "household_id" not in target_to_src:
        synthesized_cols.append("household_id")
    if "member_id" not in target_to_src:
        synthesized_cols.append("member_id")
    if "age_group" not in target_to_src:
        synthesized_cols.append("age_group")
    if "is_shared_in_household" not in target_to_src:
        synthesized_cols.append("is_shared_in_household")

    mapped_input_csv = work_dir / "mapped_canonical_input.csv"
    with mapped_input_csv.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=SOURCE_COLUMNS)
        writer.writeheader()
        for row_idx, raw_row in enumerate(raw_rows, start=2):
            out_row: Dict[str, str] = {}
            for col in SOURCE_COLUMNS:
                if col in target_to_src:
                    out_row[col] = _normalize_mapped_cell(col, raw_row.get(target_to_src[col]))
                elif col == "record_id":
                    out_row[col] = f"UP-{session_id[:6]}-R{row_idx:04d}"
                elif col == "household_id":
                    out_row[col] = household_id
                elif col == "member_id":
                    out_row[col] = "UPLOAD-MEMBER-1"
                elif col == "age_group":
                    out_row[col] = "adult"
                elif col == "is_shared_in_household":
                    out_row[col] = "true" if assume_shared_if_unmapped else ""
                else:
                    # Preserve unmapped optional financial/loan/goal columns strictly as missing ("")
                    out_row[col] = ""
            writer.writerow(out_row)

    processed_dir = work_dir / "processed"
    result: PipelineResult = run_preprocessing_pipeline(
        input_csv=mapped_input_csv,
        output_dir=processed_dir,
        config=FLEXIBLE_SCHEMA_CONFIG,
    )

    rep = result.report
    rec = rep["row_reconciliation"]
    retained_count = int(rec["retained_rows"])
    quarantined_count = int(rec["quarantined_rows"])
    needs_review_count = int(rec["needs_review_rows"])

    mapped_financial = [
        c
        for c in (
            "monthly_income_inr",
            "monthly_expenses_inr",
            "essential_expenses_inr",
            "discretionary_expenses_inr",
            "savings_balance_inr",
            "loan_outstanding_inr",
            "monthly_emi_inr",
            "recurring_bills_inr",
            "overdue_bills_inr",
            "iou_lent_inr",
            "iou_borrowed_inr",
            "goal_target_inr",
            "goal_current_inr",
        )
        if c in target_to_src
    ]

    # Check forecasting readiness honestly
    hh_months = sorted({str(r["month"]) for r in result.household_summary_rows if r.get("month")})
    tq = rep.get("temporal_quality", {})
    missing_months = int(tq.get("total_household_missing_months", 0))
    if retained_count == 0 or not hh_months:
        forecasting_supported = False
        forecasting_reason = "No valid shared household months remain after quarantining/validation."
    elif len(hh_months) < 2:
        forecasting_supported = False
        forecasting_reason = (
            f"Only {len(hh_months)} historical month present ({hh_months[0]}); Chronos-Bolt requires at least 2 chronological months "
            "(and 6+ months are recommended for reliable interval estimates)."
        )
    else:
        forecasting_supported = True
        forecasting_reason = (
            f"{len(hh_months)} chronological household month(s) detected ({hh_months[0]} to {hh_months[-1]})."
            + (f" Caution: fewer than 6 months limits seasonal pattern detection." if len(hh_months) < 6 else "")
            + (f" Missing intermediate month gaps detected: {missing_months}." if missing_months > 0 else "")
        )

    proceed_blockers: List[str] = []
    if retained_count == 0:
        proceed_blockers.append("Zero retained rows remain after preprocessing; all uploaded rows were quarantined.")
    if not mapped_financial:
        proceed_blockers.append("No numeric financial columns were mapped.")
    if analysis_type == "forecasting" and not forecasting_supported:
        proceed_blockers.append(forecasting_reason)

    supported_types: List[str] = []
    if retained_count > 0 and mapped_financial:
        supported_types.extend(["cashflow_and_stability", "comprehensive"])
    if forecasting_supported:
        supported_types.append("forecasting")

    quality_notices: List[str] = []
    if needs_review_count > 0:
        quality_notices.append(
            f"{needs_review_count} retained row(s) are flagged needs_review due to validation errors; missing values were preserved without zero-filling."
        )
    if quarantined_count > 0:
        quality_notices.append(
            f"{quarantined_count} row(s) were quarantined (missing essential identifiers or duplicate conflicts) and will be excluded from downstream financial calculations."
        )
    if synthesized_cols:
        quality_notices.append(
            f"Unmapped structural columns assigned deterministic upload identifiers: {', '.join(synthesized_cols)}."
        )
    if missing_months > 0:
        quality_notices.append(f"Temporal check detected {missing_months} missing household month gap(s).")
    if not quality_notices:
        quality_notices.append("All uploaded records passed schema validation and source-row reconciliation cleanly.")

    # Load cleaned & quarantined CSV previews for user review
    cleaned_csv_path = processed_dir / "cleaned_member_month.csv"
    quarantined_csv_path = processed_dir / "quarantined_records.csv"
    with cleaned_csv_path.open("r", encoding="utf-8", newline="") as f:
        cleaned_preview = list(csv.DictReader(f))[:10]
    with quarantined_csv_path.open("r", encoding="utf-8", newline="") as f:
        quarantined_preview = list(csv.DictReader(f))[:10]

    return {
        "row_reconciliation": rec,
        "missing_values_by_column": rep["missing_values_by_source_column"],
        "validation_errors": rep["validation_summary"]["error_counts_by_rule"],
        "validation_warnings": rep["validation_summary"]["warning_counts_by_rule"],
        "quarantine_reasons": rep["validation_summary"]["quarantine_reason_counts"],
        "available_financial_fields": mapped_financial,
        "supported_analysis_types": supported_types,
        "can_proceed": len(proceed_blockers) == 0,
        "proceed_blockers": proceed_blockers,
        "forecasting_supported": forecasting_supported,
        "forecasting_reason": forecasting_reason,
        "quality_notices": quality_notices,
        "preview_cleaned_rows": cleaned_preview,
        "preview_quarantined_rows": quarantined_preview,
        "preprocessing_report": rep,
        "synthesized_structural_columns": synthesized_cols,
        "processed_dir": str(processed_dir),
        "analysis_period": (
            f"{hh_months[0]} to {hh_months[-1]}" if len(hh_months) > 1 else (hh_months[0] if hh_months else None)
        ),
    }
