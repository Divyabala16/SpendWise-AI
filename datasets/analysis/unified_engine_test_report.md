# SpendWise AI — Unified Analysis Engine & Financial Stability Test Report

## 1. Architecture Summary
- **Single Shared Engine:** `backend/app/services/unified_analysis.py` serves both `data_source = "manual"` (`manual:<household_id>`) and approved `data_source = "csv_upload"` sessions using the exact same schemas (`UnifiedAnalysisResponse`), dashboard compatibility object (`summary_compatible`), stability scoring engine (`financial_stability.py`), Chronos-Bolt forecasting adapter (`ForecastingService.forecast_from_series`), and Ask AI tool bindings (`chat_service.py`).
- **Session Isolation & Overlap Guard:** Uploaded CSVs never overwrite or insert into manual ledger tables (`transactions`, `bills`, `loans`, `ious`, `goals`). Overlapping `YYYY-MM` months trigger `overlapping_period_warning` explicitly without merging or double-counting.

## 2. Deterministic Financial Stability Engine (`financial_stability.py`)
Evaluates 7 documented rule-based indicators (never inventing missing inputs or dividing by zero):
1. `savings_rate` (`20%` weight)
2. `monthly_surplus` (`15%` weight)
3. `emi_to_income_ratio` (`15%` weight)
4. `essential_expense_share` (`10%` weight)
5. `emergency_fund_coverage` (`20%` weight)
6. `overdue_commitments` (`10%` weight)
7. `savings_goal_progress` (`10%` weight)

Scores normalize strictly across available weights (`(sum earned / sum available weights) * 100`) and return `status = "insufficient_data"` (`overall_score = null`) if cash flow or minimum `30%` weight coverage is absent.

## 3. Executed Test Coverage (`tests/test_unified_csv_and_analysis.py`)
- `test_unified_engine_manual_vs_csv_parity_overlap_warning_and_chat_isolation`: Verified identical inputs (`income = 100,000`, `expenses = 40,000` [`30,000` essential / `10,000` discretionary], `0` EMI, `0` bills, `savings = 250,000`, `goal = 250,000 / 500,000`) through Manual Entry and CSV Upload produce matching stability scores (`96.0/100`), identical cashflow figures, explicit overlap warnings without double-counting, clean side-by-side comparison (`GET /analysis-sessions/compare`), and safe Ask AI grounding.
- `test_financial_stability_handles_insufficient_and_risky_data_without_div_zero`: Verified `overall_score is None` / `insufficient_data` on empty inputs and accurate `needs_attention` scoring (`0` income without ZeroDivisionError).
- **Result:** All 6 new tests in `tests/test_unified_csv_and_analysis.py` passed (`49 passed, 4 warnings in 23.24s` across the non-real-inference backend suite).
