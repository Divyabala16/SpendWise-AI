"""Read-only CSV loader that preserves source data, tracks row numbers, and detects missing tokens."""

from __future__ import annotations

import csv
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from model_evaluation.schema import (
    DEFAULT_SCHEMA_CONFIG,
    MISSING_TOKENS,
    SOURCE_COLUMNS,
    SchemaConfig,
)


class SchemaLoadError(ValueError):
    """Raised when a source CSV cannot be loaded or violates header/CSV structure."""


@dataclass
class RawLoadedRow:
    """Single source CSV row with normalized missing tokens and original row audit index."""

    source_row_number: int
    raw_values: Dict[str, Optional[str]]
    extra_cell_count: int = 0


@dataclass
class LoadedDataset:
    """Container for read-only loaded CSV records and header audit metadata."""

    source_path: Path
    columns: Tuple[str, ...]
    unexpected_columns: Tuple[str, ...]
    rows: List[RawLoadedRow]


def normalize_cell_value(
    raw: Optional[str],
    *,
    column_name: Optional[str] = None,
    config: SchemaConfig = DEFAULT_SCHEMA_CONFIG,
) -> Optional[str]:
    """Convert missing tokens ('', 'null', 'NA', 'N/A', 'unknown') to None while preserving '0'.

    For ``loan_status``, literal ``"unknown"`` is preserved as an explicit category when
    ``"unknown"`` is configured in ``config.allowed_loan_statuses``.
    """
    if raw is None:
        return None
    trimmed = raw.strip()
    if (
        column_name == "loan_status"
        and trimmed.lower() == "unknown"
        and "unknown" in tuple(status.lower() for status in config.allowed_loan_statuses)
    ):
        return "unknown"
    if trimmed.lower() in MISSING_TOKENS:
        return None
    return trimmed


def load_source_csv(
    csv_path: Path,
    config: SchemaConfig = DEFAULT_SCHEMA_CONFIG,
) -> LoadedDataset:
    """Load source CSV read-only without modifying the file or discarding rows."""
    if not csv_path.exists() or not csv_path.is_file():
        raise SchemaLoadError(f"Source CSV file not found: {csv_path}")

    try:
        with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle, restkey="__extra_cells__", restval="")
            if reader.fieldnames is None:
                raise SchemaLoadError(f"Source CSV has no header row: {csv_path}")

            header_cols = tuple(col.strip() for col in reader.fieldnames)
            if len(header_cols) != len(set(header_cols)):
                raise SchemaLoadError(f"Source CSV contains duplicate header column names: {csv_path}")

            missing_required = [col for col in SOURCE_COLUMNS if col not in header_cols]
            if missing_required:
                raise SchemaLoadError(
                    f"Source CSV is missing required column(s): {', '.join(missing_required)}"
                )

            unexpected = tuple(col for col in header_cols if col not in SOURCE_COLUMNS)
            if unexpected and config.strict_unexpected_columns:
                raise SchemaLoadError(
                    f"Source CSV contains unexpected column(s): {', '.join(unexpected)}"
                )

            rows: List[RawLoadedRow] = []
            for idx, raw_row in enumerate(reader, start=2):  # CSV line 1 is header; line 2+ are records
                extra_cells = raw_row.get("__extra_cells__") or []
                cleaned: Dict[str, Optional[str]] = {}
                for col in SOURCE_COLUMNS:
                    cleaned[col] = normalize_cell_value(
                        raw_row.get(col),
                        column_name=col,
                        config=config,
                    )
                rows.append(
                    RawLoadedRow(
                        source_row_number=idx,
                        raw_values=cleaned,
                        extra_cell_count=len(extra_cells),
                    )
                )
    except SchemaLoadError:
        raise
    except (csv.Error, UnicodeDecodeError, OSError) as exc:
        raise SchemaLoadError(f"Malformed or unreadable CSV file ({csv_path}): {exc}") from exc

    return LoadedDataset(
        source_path=csv_path,
        columns=header_cols,
        unexpected_columns=unexpected,
        rows=rows,
    )
