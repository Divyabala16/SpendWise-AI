# SpendWise AI — Offline Synthetic Dataset Preprocessing (`model_evaluation`)

This standalone offline module validates, normalizes, audits, and prepares synthetic Indian household member-month CSV data for future Chronos-Bolt forecasting evaluation and backtesting. It does **not** touch the live FastAPI backend, Supabase database, Gemini integration, or Chronos-Bolt production execution.

---

## 1. Folder Structure

```text
model_evaluation/
├── __init__.py
├── schema.py              # Central 25-column contract, categories, bounds, and missing tokens
├── loader.py              # Read-only CSV loader with missing-token parsing & row audit trail
├── rules.py               # Missingness indicators, loan/goal rules, validation, feature engineering
├── aggregator.py          # Household+month aggregation (privacy/completeness) & temporal checks
├── report.py              # Reconciled JSON & Markdown preprocessing report generator
├── pipeline.py            # End-to-end offline preprocessing orchestrator
├── run_preprocessing.py   # CLI entrypoint
├── eda.py                 # Offline EDA, correlation, outlier & forecasting-readiness CLI
├── tests/
│   ├── __init__.py
│   ├── test_eda.py
│   └── test_preprocessing.py
└── README.md
```

---

## 2. Dataset Contract & 25-Column Data Dictionary

Each row in the source CSV represents **one household member for one month**, identified uniquely by `record_id` and by `(household_id, member_id, month)`.

| # | Column | Type | Required / Allowed Values | Notes |
| ---: | :--- | :--- | :--- | :--- |
| 1 | `record_id` | `string` | Essential, unique | Missing or duplicate `record_id` rows are quarantined (all conflicting duplicates quarantined). |
| 2 | `household_id` | `string` | Essential | Rows missing `household_id` are quarantined. |
| 3 | `member_id` | `string` | Essential | Unique with `(household_id, month)`; duplicates quarantined. |
| 4 | `month` | `YYYY-MM` | Essential, `2000..2035` | Invalid format retained as `needs_review` and excluded from temporal series. |
| 5 | `age_group` | `category` | `child`, `adult`, `senior` | Configurable in `SchemaConfig.allowed_age_groups`. |
| 6 | `is_shared_in_household` | `boolean` | `true` / `false` | Only `true` records contribute to shared household totals. |
| 7 | `monthly_income_inr` | `float >= 0` | Optional (nullable) | Tracked with `monthly_income_inr_is_missing`. |
| 8 | `monthly_expenses_inr` | `float >= 0` | Optional (nullable) | Tracked with `monthly_expenses_inr_is_missing`. |
| 9 | `essential_expenses_inr` | `float >= 0` | Optional (nullable) | Compared against total expenses with reconciliation warning (never altered). |
| 10 | `discretionary_expenses_inr` | `float >= 0` | Optional (nullable) | Compared against total expenses with reconciliation warning (never altered). |
| 11 | `savings_balance_inr` | `float >= 0` | Optional (nullable) | Liquid/savings balance used for emergency coverage feature. |
| 12 | `has_loan` | `boolean` | Optional (`true`/`false`/missing) | Missing value is never inferred as `false`. |
| 13 | `loan_status` | `category` | `no_loan`, `complete`, `details_unknown`, `unknown` | Configurable in `SchemaConfig.allowed_loan_statuses`; explicit `unknown` preserved. |
| 14 | `loan_type` | `category` | `education`, `home`, `gold`, `vehicle`, `personal`, `not_applicable` | Configurable in `SchemaConfig.allowed_loan_types`. |
| 15 | `loan_outstanding_inr` | `float >= 0` | Optional (nullable) | Set to `0.0` only when `has_loan=false` without contradictions. |
| 16 | `monthly_emi_inr` | `float >= 0` | Optional (nullable) | Set to `0.0` only when `has_loan=false` without contradictions. |
| 17 | `loan_interest_rate_pct` | `float [0..60]` | Optional (nullable) | Left blank (`None`) / not applicable when `has_loan=false`. |
| 18 | `recurring_bills_inr` | `float >= 0` | Optional (nullable) | Monthly-equivalent recurring bills. |
| 19 | `overdue_bills_inr` | `float >= 0` | Optional (nullable) | Overdue bill amount (`0` is valid and distinct from missing). |
| 20 | `iou_lent_inr` | `float >= 0` | Optional (nullable) | Family money lent. |
| 21 | `iou_borrowed_inr` | `float >= 0` | Optional (nullable) | Family money borrowed. |
| 22 | `has_goal` | `boolean` | Optional (`true`/`false`/missing) | Missing value is never inferred as `false`. |
| 23 | `goal_target_inr` | `float >= 0` | Optional (nullable) | Set to `0.0` only when `has_goal=false` without contradictions. |
| 24 | `goal_current_inr` | `float >= 0` | Optional (nullable) | Set to `0.0` only when `has_goal=false` without contradictions. |
| 25 | `goal_months_remaining` | `int [0..600]` | Optional (nullable) | Left blank (`None`) / not applicable when `has_goal=false`. |

---

## 3. Dependencies & Installation

Preprocessing uses Python 3.10+ (`3.14.2` verified) with `pytest` already present in `backend/.venv`:

```powershell
cd D:\SpendWise-AI
.\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

*(Note: Core preprocessing relies only on the Python standard library; `eda.py` uses `pandas` and `numpy` from `backend/requirements.txt`, and `pytest` is used for automated verification.)*

---

## 4. Running Preprocessing, EDA & Tests

### Run CLI Preprocessing
```powershell
cd D:\SpendWise-AI
.\backend\.venv\Scripts\python.exe -m model_evaluation.run_preprocessing --input datasets/raw/spendwise_ai_synthetic_5400.csv --output-dir datasets/processed
```

Options:
- `--input`: Path to the read-only source CSV (never modified).
- `--output-dir`: Destination folder for all 5 output artifacts (default: `datasets/processed`).
- `--strict-columns`: Fail with exit code `2` if unexpected columns exist beyond the 25 source columns.

Generated preprocessing outputs:
1. `cleaned_member_month.csv`
2. `quarantined_records.csv`
3. `household_month_summary.csv`
4. `preprocessing_report.json`
5. `preprocessing_report.md`

### Run Offline EDA & Forecasting Readiness
```powershell
cd D:\SpendWise-AI
.\backend\.venv\Scripts\python.exe -m model_evaluation.eda
```
Reads `datasets/processed/` and writes `feature_statistics.csv`, `correlation_analysis.csv`, `monthly_trends.csv`, `outlier_analysis.csv`, `forecasting_readiness.md`, and `eda_report.md` under `datasets/analysis/`.

### Run Automated Tests
```powershell
cd D:\SpendWise-AI
.\backend\.venv\Scripts\python.exe -m pytest model_evaluation/tests -v
```

---

## 5. Record Statuses, Missingness & Audit Reconciliation

Every input row is preserved with its original `source_row_number` and accounted for **exactly once**:

`input_rows = retained_rows + quarantined_rows`

- **Retained (`valid`):** Passed schema, type, range, and logical consistency checks (written to `cleaned_member_month.csv`).
- **Retained (`needs_review`):** Identifiable rows that have type/format/range/contradiction errors (e.g., invalid `YYYY-MM`, negative INR amount, contradictory `has_loan=false` with active loan balance). Retained in `cleaned_member_month.csv` with `needs_review=true` and explicit `validation_errors` rather than silently corrected or deleted.
- **Quarantined (`quarantined_records.csv`):** Rows missing essential identifiers (`record_id`, `household_id`, `member_id`, `month`), ALL rows involved in duplicate `record_id` conflicts, or ALL rows involved in duplicate `(household_id, member_id, month)` conflicts.

### Missingness Handling
- Tokens `""`, `"null"`, `"NA"`, `"N/A"`, and `"unknown"` (case-insensitive) are parsed as missing (`None`), while `"0"` / `"0.0"` remain valid numeric zero.
- Original missingness indicators (`<financial_col>_is_missing`) are captured **before** applying `has_loan=false` or `has_goal=false` structural rules, preserving source auditability.
- All original loan and goal source values are preserved in `raw_*` columns (`raw_loan_status`, `raw_loan_type`, `raw_loan_outstanding_inr`, `raw_monthly_emi_inr`, `raw_loan_interest_rate_pct`, `raw_goal_target_inr`, `raw_goal_current_inr`, `raw_goal_months_remaining`), even when contradictory records are normalized and flagged `needs_review`.
- Category values and boolean tokens are centrally configured in `SchemaConfig`; unknown category labels are flagged `needs_review` rather than silently converted.
- No values are statistically imputed.
- Derived features (`monthly_surplus_inr`, `essential_expense_share`, `monthly_emi_to_income_ratio`, `goal_gap_inr`, `emergency_fund_months`) remain missing whenever any input is missing or a denominator is zero/non-positive, with explicit reasons recorded. Negative `goal_gap_inr` values are preserved to represent overfunded goals.

---

## 6. Household Totals & Future Chronos-Bolt Backtesting

- `household_month_summary.csv` groups retained records by `(household_id, month)` and includes **only** records where `is_shared_in_household=true` (private/unshared records are excluded and counted in `excluded_private_member_count`).
- For each financial field `X`:
  - `<X>_partial_sum`: sum of known shared member values.
  - `<X>_missing_member_count`: number of included shared members missing `X`.
  - `<X>_is_complete`: `true` only when `included_shared_member_count > 0` and `<X>_missing_member_count == 0`.
  - `<X>_complete`: populated **only** when `<X>_is_complete` is `true`; otherwise left empty so partial sums are never mistaken for complete household totals.
- **Chronos-Bolt Backtesting Integration:** Future evaluation scripts will read complete, non-quarantined, chronologically ordered series from `household_month_summary.csv` (`*_complete` columns) and `cleaned_member_month.csv`, filtering out `needs_review` anomalies or series with temporal gaps flagged in `preprocessing_report.json` without fabricating missing historical months.
