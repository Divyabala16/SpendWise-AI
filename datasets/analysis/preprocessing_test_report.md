# SpendWise AI — Preprocessing Pipeline Verification Report

## 1. Automated `model_evaluation` Test Suite
- **Command:** `.\backend\.venv\Scripts\python.exe -m pytest model_evaluation/tests -v`
- **Result:** **23 passed, 1 warning in 3.18s** (`22` preprocessing tests covering missing tokens, `0` vs missing distinction, `has_loan`/`has_goal` rules & `raw_*` conflict audits, invalid months, negative amounts, duplicate `record_id` / `(household_id, member_id, month)` quarantine, missing identifiers, privacy exclusions, incomplete household totals, temporal gaps, 1-to-1 row accounting, UTF-8 BOM + explicit `loan_status="unknown"`, unknown sharing exclusions, repeatability + `1` EDA deliverable verification test).

## 2. Backend CSV Adapter Preprocessing Tests (`test_unified_csv_and_analysis.py`)
- Verified invalid extensions, empty CSVs, header-only CSVs, duplicate headers, ambiguous header mapping suggestions, formula-injection sanitization, missing-value preservation (`None` never zeroed), negative amount `needs_review` flagging (`negative_amount`), 1-to-1 row reconciliation, raw CSV SHA-256 immutability, and strict `409 PREPROCESSING_APPROVAL_REQUIRED` gating before review confirmation.

## 3. Real 5,400-Row Dataset HTTP Preprocessing Verification
- Tested `datasets/raw/spendwise_ai_synthetic_5400.csv` directly via `POST /api/v1/households/{hid}/csv/upload` and `POST /api/v1/households/{hid}/csv/{sid}/preprocess`:
  - Uploaded `5,400` rows, `25` canonical columns detected (`25col_exact = True`).
  - Preprocessing output: `input_rows=5400`, `retained_rows=5400`, `quarantined_rows=0`, `reconciled=True`, `exact_source_row_accounting=True`, `needs_review_rows=48`, `valid_clean_rows=5352`, `forecasting_supported=True`.
  - Verified source SHA-256 remained unchanged (`5015c97cc0fb799a3ed163dccc5c4ce9de528ced6de22ffe6b4cc8cdbd38eec4`).
