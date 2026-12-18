# SpendWise AI — Synthetic Dataset Preprocessing Report

- **Generated (UTC):** `2026-12-17T10:27:30.236600+00:00`
- **Source CSV (Read-Only):** `datasets\raw\spendwise_ai_synthetic_5400.csv`
- **Unexpected Columns:** `None`

## 1. Row Reconciliation & Quality Summary

| Metric | Count |
| :--- | ---: |
| Input Rows | 5400 |
| Retained Rows (`cleaned_member_month.csv`) | 5400 |
| Quarantined Rows (`quarantined_records.csv`) | 0 |
| Reconciled (`input == retained + quarantined`) | `True` |
| Needs Review (retained with errors) | 48 |
| Clean Valid Rows | 5352 |
| Validation Errors | 48 |
| Validation Warnings | 6 |
| Duplicate `record_id` Conflicts | 0 |
| Duplicate `(household_id, member_id, month)` Conflicts | 0 |
| Privacy Excluded Records (`is_shared_in_household = false`) | 298 |
| Unknown Sharing Excluded Records (`is_shared_in_household` missing) | 21 |

## 2. Loan & Goal Status Counts (Retained)

### Loan Status Counts
| Loan Status | Rows |
| :--- | ---: |
| `complete` | 632 |
| `details_unknown` | 204 |
| `no_loan` | 4549 |
| `unknown` | 15 |

### Goal Status Counts
| Goal Status | Rows |
| :--- | ---: |
| `active_goal` | 1458 |
| `details_unknown` | 131 |
| `no_goal` | 3789 |
| `unknown` | 22 |

## 3. Temporal Quality & Continuity

- **Member series evaluated:** 450
- **Household series evaluated:** 150
- **Missing months across member series:** 0
- **Missing months across household series:** 0
- **Out-of-order input member series detected (sorted chronologically in output):** 0

## 4. Derived Feature Calculation Failures

| Feature | Missing Outputs | Failure Reasons |
| :--- | ---: | :--- |
| `monthly_surplus_inr` | 128 | `missing_input:monthly_expenses_inr` (65), `missing_input:monthly_income_inr` (61), `missing_input:monthly_income_inr+monthly_expenses_inr` (2) |
| `essential_expense_share` | 120 | `missing_input:essential_expenses_inr` (53), `missing_input:monthly_expenses_inr` (67) |
| `monthly_emi_to_income_ratio` | 2658 | `missing_input:monthly_emi_inr` (69), `missing_input:monthly_income_inr` (63), `zero_or_nonpositive_denominator:monthly_income_inr` (2526) |
| `goal_gap_inr` | 102 | `missing_input:goal_current_inr` (35), `missing_input:goal_target_inr` (45), `missing_input:goal_target_inr+goal_current_inr` (22) |
| `emergency_fund_months` | 144 | `missing_input:essential_expenses_inr` (53), `missing_input:savings_balance_inr` (91) |

## 5. Missing-Value Counts (Raw Source)

| Source Column | Missing Count |
| :--- | ---: |
| `age_group` | 27 |
| `is_shared_in_household` | 21 |
| `monthly_income_inr` | 63 |
| `monthly_expenses_inr` | 67 |
| `essential_expenses_inr` | 53 |
| `discretionary_expenses_inr` | 56 |
| `savings_balance_inr` | 91 |
| `has_loan` | 15 |
| `loan_type` | 4609 |
| `loan_outstanding_inr` | 68 |
| `monthly_emi_inr` | 69 |
| `loan_interest_rate_pct` | 4616 |
| `recurring_bills_inr` | 86 |
| `overdue_bills_inr` | 57 |
| `iou_lent_inr` | 63 |
| `iou_borrowed_inr` | 64 |
| `has_goal` | 22 |
| `goal_target_inr` | 67 |
| `goal_current_inr` | 57 |
| `goal_months_remaining` | 3862 |

## 6. Output Artifacts

- **cleaned_member_month:** `datasets\processed\cleaned_member_month.csv`
- **quarantined_records:** `datasets\processed\quarantined_records.csv`
- **household_month_summary:** `datasets\processed\household_month_summary.csv`
- **preprocessing_report_json:** `datasets\processed\preprocessing_report.json`
- **preprocessing_report_markdown:** `datasets\processed\preprocessing_report.md`
