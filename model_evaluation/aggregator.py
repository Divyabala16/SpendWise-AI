"""Household-month aggregation and temporal continuity verification."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Tuple

from model_evaluation.rules import ProcessedRecord, is_valid_month_format
from model_evaluation.schema import DEFAULT_SCHEMA_CONFIG, HOUSEHOLD_SUM_COLUMNS, SchemaConfig


def _enumerate_month_range(start_ym: str, end_ym: str) -> List[str]:
    """Return inclusive consecutive YYYY-MM strings from start_ym to end_ym."""
    sy, sm = (int(x) for x in start_ym.split("-"))
    ey, em = (int(x) for x in end_ym.split("-"))
    out: List[str] = []
    y, m = sy, sm
    while (y, m) <= (ey, em):
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m > 12:
            m = 1
            y += 1
    return out


@dataclass
class HouseholdAggregationResult:
    summary_rows: List[Dict[str, Any]]
    total_privacy_excluded_records: int
    total_unknown_sharing_excluded_records: int
    skipped_invalid_month_records: int


def aggregate_household_months(
    retained_records: List[ProcessedRecord],
    config: SchemaConfig = DEFAULT_SCHEMA_CONFIG,
) -> HouseholdAggregationResult:
    """Aggregate retained shared member records into household_id + month rows.

    - Includes only rows explicitly marked `is_shared_in_household=True`.
    - Excludes private / unknown-sharing rows and reports excluded counts.
    - If any included shared member has a missing value for field X, leaves
      `<col>_complete` empty (None), sets `<col>_is_complete = False`, preserves
      `<col>_partial_sum`, and records `<col>_missing_member_count`.
    """
    grouped: Dict[Tuple[str, str], List[ProcessedRecord]] = defaultdict(list)
    skipped_invalid_month = 0

    for rec in retained_records:
        hid = rec.data.get("household_id")
        month_val = rec.data.get("month")
        if not hid or not is_valid_month_format(month_val, config):
            skipped_invalid_month += 1
            continue
        grouped[(hid, month_val)].append(rec)

    summary_rows: List[Dict[str, Any]] = []
    total_privacy_excluded = 0
    total_unknown_sharing_excluded = 0

    for hid, month_val in sorted(grouped.keys()):
        group_recs = grouped[(hid, month_val)]
        shared_recs = [r for r in group_recs if r.data.get("is_shared_in_household") is True]
        private_recs = [r for r in group_recs if r.data.get("is_shared_in_household") is False]
        unknown_sharing_recs = [r for r in group_recs if r.data.get("is_shared_in_household") is None]

        private_excluded_count = len(private_recs)
        unknown_sharing_excluded_count = len(unknown_sharing_recs)
        total_privacy_excluded += private_excluded_count
        total_unknown_sharing_excluded += unknown_sharing_excluded_count

        row: Dict[str, Any] = {
            "household_id": hid,
            "month": month_val,
            "total_retained_member_records": len(group_recs),
            "included_shared_member_count": len(shared_recs),
            "excluded_private_member_count": private_excluded_count,
            "excluded_unknown_sharing_member_count": unknown_sharing_excluded_count,
            "needs_review_member_count": sum(1 for r in shared_recs if r.needs_review),
        }

        incomplete_fields: List[str] = []
        for col in HOUSEHOLD_SUM_COLUMNS:
            if not shared_recs:
                row[f"{col}_complete"] = None
                row[f"{col}_partial_sum"] = None
                row[f"{col}_missing_member_count"] = 0
                row[f"{col}_is_complete"] = False
                continue

            known_vals = [r.data[col] for r in shared_recs if r.data.get(col) is not None]
            missing_cnt = len(shared_recs) - len(known_vals)
            partial_sum = round(sum(float(v) for v in known_vals), 2) if known_vals else None
            is_complete = (missing_cnt == 0 and len(known_vals) == len(shared_recs))

            row[f"{col}_complete"] = partial_sum if is_complete else None
            row[f"{col}_partial_sum"] = partial_sum
            row[f"{col}_missing_member_count"] = missing_cnt
            row[f"{col}_is_complete"] = is_complete

            if not is_complete:
                incomplete_fields.append(f"{col}({missing_cnt})")

        inc_complete = row["monthly_income_inr_complete"]
        exp_complete = row["monthly_expenses_inr_complete"]
        row["household_monthly_surplus_inr_complete"] = (
            round(inc_complete - exp_complete, 2)
            if inc_complete is not None and exp_complete is not None
            else None
        )
        row["incomplete_fields_summary"] = "; ".join(incomplete_fields)
        summary_rows.append(row)

    return HouseholdAggregationResult(
        summary_rows=summary_rows,
        total_privacy_excluded_records=total_privacy_excluded,
        total_unknown_sharing_excluded_records=total_unknown_sharing_excluded,
        skipped_invalid_month_records=skipped_invalid_month,
    )


def analyze_temporal_continuity(
    retained_records: List[ProcessedRecord],
    config: SchemaConfig = DEFAULT_SCHEMA_CONFIG,
) -> Dict[str, Any]:
    """Inspect chronological monthly continuity per member and household without fabricating gaps."""
    member_months: Dict[Tuple[str, str], List[Tuple[int, str]]] = defaultdict(list)
    household_months: Dict[str, set[str]] = defaultdict(set)
    invalid_month_rows: List[int] = []

    for rec in retained_records:
        hid = rec.data.get("household_id")
        mid = rec.data.get("member_id")
        m_val = rec.data.get("month")
        if not hid or not mid or not is_valid_month_format(m_val, config):
            invalid_month_rows.append(rec.source_row_number)
            continue
        member_months[(hid, mid)].append((rec.source_row_number, m_val))
        household_months[hid].add(m_val)

    member_gaps: List[Dict[str, Any]] = []
    out_of_order_series_count = 0
    total_member_missing_months = 0

    for (hid, mid), entries in sorted(member_months.items()):
        raw_seq = [m for _rn, m in sorted(entries, key=lambda item: item[0])]
        sorted_seq = sorted(set(raw_seq))
        if raw_seq != sorted(raw_seq):
            out_of_order_series_count += 1
        expected = _enumerate_month_range(sorted_seq[0], sorted_seq[-1])
        missing = [m for m in expected if m not in set(sorted_seq)]
        if missing:
            total_member_missing_months += len(missing)
            member_gaps.append(
                {
                    "household_id": hid,
                    "member_id": mid,
                    "start_month": sorted_seq[0],
                    "end_month": sorted_seq[-1],
                    "observed_months_count": len(sorted_seq),
                    "missing_months_count": len(missing),
                    "missing_months": missing,
                }
            )

    household_gaps: List[Dict[str, Any]] = []
    total_household_missing_months = 0
    for hid, mset in sorted(household_months.items()):
        sorted_seq = sorted(mset)
        expected = _enumerate_month_range(sorted_seq[0], sorted_seq[-1])
        missing = [m for m in expected if m not in mset]
        if missing:
            total_household_missing_months += len(missing)
            household_gaps.append(
                {
                    "household_id": hid,
                    "start_month": sorted_seq[0],
                    "end_month": sorted_seq[-1],
                    "observed_months_count": len(sorted_seq),
                    "missing_months_count": len(missing),
                    "missing_months": missing,
                }
            )

    return {
        "member_series_count": len(member_months),
        "household_series_count": len(household_months),
        "invalid_month_source_rows": invalid_month_rows,
        "out_of_order_member_series_count": out_of_order_series_count,
        "total_member_missing_months": total_member_missing_months,
        "total_household_missing_months": total_household_missing_months,
        "member_series_with_gaps": member_gaps,
        "household_series_with_gaps": household_gaps,
    }
