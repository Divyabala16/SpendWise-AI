# SpendWise AI — Phase 2 Exploratory Data Analysis (EDA) Report

## 1. Dataset Overview (Task 1)

- **Cleaned dataset (`datasets/processed/cleaned_member_month.csv`):** `5400` rows × `59` columns (`5352` clean valid + `48` `needs_review`; `0` quarantined)
- **Household summary (`datasets/processed/household_month_summary.csv`):** `1800` household-month rows × `61` columns (`150` households × `12` months)
- **Unique members / series:** `450` members across `150` households (`2025-01` to `2025-12`, `0` missing months)
- **Observed vs. derived column separation:** Source missingness is preserved natively via `*_is_missing` flags without imputation; normalized rules apply explicit zeroing only when `has_loan=false` (`4,549` rows) or `has_goal=false` (`3,789` rows) with raw values preserved in `raw_*`; derived metrics (`monthly_surplus_inr`, ratios, gaps, buffer months) are computed strictly without imputation.
- **Categorical distributions (`cleaned_member_month.csv`):**
  - `age_group`: `adult` (3583), `child` (1398), `senior` (392), missing (27)
  - `is_shared_in_household`: `True` (5081), `False` (298), missing (21)
  - `loan_status`: `no_loan` (4549), `complete` (632), `details_unknown` (204), `unknown` (15)
  - `loan_type` (active/unknown loan rows): `education` (204), `home` (171), `gold` (161), `vehicle` (151), `personal` (104), `not_applicable` (4549), missing (60)
  - `goal_status`: `no_goal` (3789), `active_goal` (1458), `details_unknown` (131), `unknown` (22)

## 2. Numerical Feature Highlights (Task 2 — Never Treating Missing as Zero)

| Feature | Available N | Missing % | Mean | Median | Std Dev | Min – Max |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `monthly_income_inr` | 5337 | 1.17% | 33437.70 | 24400.00 | 36505.09 | 0.00 – 112100.00 |
| `monthly_expenses_inr` | 5333 | 1.24% | 25204.31 | 19700.00 | 17602.22 | 2700.00 – 112400.00 |
| `essential_expenses_inr` | 5347 | 0.98% | 18978.51 | 14700.00 | 13417.96 | 1800.00 – 90200.00 |
| `discretionary_expenses_inr` | 5344 | 1.04% | 6186.12 | 4700.00 | 4736.35 | 400.00 – 35400.00 |
| `savings_balance_inr` | 5309 | 1.69% | 114441.53 | 84600.00 | 83244.49 | 900.00 – 296800.00 |
| `monthly_surplus_inr` | 5272 | 2.37% | 8315.40 | -3500.00 | 27679.56 | -53900.00 – 86000.00 |
| `loan_outstanding_inr` | 5332 | 1.26% | 62376.97 | 0.00 | 175482.94 | 0.00 – 870000.00 |
| `monthly_emi_inr` | 5331 | 1.28% | 1157.21 | 0.00 | 3202.53 | 0.00 – 17700.00 |
| `loan_interest_rate_pct` | 784 | 85.48% | 14.69 | 13.58 | 5.35 | 7.04 – 23.88 |
| `recurring_bills_inr` | 5314 | 1.59% | 3748.57 | 2850.00 | 2903.55 | 200.00 – 19500.00 |
| `overdue_bills_inr` | 5343 | 1.06% | 261.61 | 0.00 | 1455.29 | 0.00 – 11900.00 |
| `iou_lent_inr` | 5337 | 1.17% | 133.78 | 0.00 | 1261.04 | 0.00 – 18000.00 |
| `iou_borrowed_inr` | 5336 | 1.19% | 131.93 | 0.00 | 1252.22 | 0.00 – 18000.00 |
| `goal_target_inr` | 5333 | 1.24% | 90560.29 | 0.00 | 166137.09 | 0.00 – 589000.00 |
| `goal_current_inr` | 5343 | 1.06% | 42058.75 | 0.00 | 82378.08 | 0.00 – 440000.00 |
| `goal_months_remaining` | 1538 | 71.52% | 13.77 | 14.00 | 9.52 | 0.00 – 36.00 |

- **Zero-inflation & subgroup clarity:** `monthly_income_inr` is `0.0` in `2,529` observations (`1,384` `child`, `862` `adult`, `271` `senior`, `12` missing `age_group`). Among positive earners (`n = 2,808`), income mean is `₹63,553.06` (median `₹64,700.00`). Similarly, conditional subsets (`has_loan=True`: EMI mean `₹7,888.87`; `has_goal=True`: target mean `₹312,796.63`, current mean `₹144,607.40`) differ sharply from all-row averages inflated by `no_loan`/`no_goal` zeros.
- **Household complete surplus:** Across `1,682` complete household-months (`118` incomplete months withheld), `household_monthly_surplus_inr_complete` averages `₹22085.85` (median `₹21300.00`; `227` negative household-months vs. `2,769` negative member-months driven heavily by non-earning dependents).
- See full distributional tables in `datasets/analysis/feature_statistics.csv`.

## 3. Feature Relationships & Correlation Limitations (Task 3)

| Feature X | Feature Y | Subset | N | Pearson r | Spearman rho |
| :--- | :--- | :--- | ---: | ---: | ---: |
| `monthly_income_inr` | `monthly_expenses_inr` | `all_available` | 5272 | 0.6824 | 0.6801 |
| `monthly_income_inr` | `monthly_expenses_inr` | `income_gt_0` | 2779 | 0.5099 | 0.5257 |
| `monthly_income_inr` | `savings_balance_inr` | `all_available` | 5249 | 0.3489 | 0.3466 |
| `monthly_income_inr` | `savings_balance_inr` | `income_gt_0` | 2759 | 0.0988 | 0.0961 |
| `essential_expenses_inr` | `discretionary_expenses_inr` | `all_available` | 5292 | 0.8496 | 0.8957 |
| `monthly_emi_inr` | `monthly_income_inr` | `all_available` | 5268 | 0.3573 | 0.3940 |
| `monthly_emi_inr` | `monthly_income_inr` | `has_loan_and_income_gt_0` | 769 | 0.2002 | 0.1613 |
| `loan_outstanding_inr` | `monthly_emi_inr` | `all_available` | 5278 | 0.7454 | 0.9871 |
| `loan_outstanding_inr` | `monthly_emi_inr` | `has_loan_true` | 729 | -0.0343 | -0.0142 |
| `savings_balance_inr` | `essential_expenses_inr` | `all_available` | 5256 | 0.2929 | 0.3245 |
| `goal_target_inr` | `goal_current_inr` | `all_available` | 5298 | 0.8990 | 0.9890 |
| `goal_target_inr` | `goal_current_inr` | `has_goal_true` | 1509 | 0.6924 | 0.6974 |
| `recurring_bills_inr` | `monthly_income_inr` | `all_available` | 5252 | 0.6158 | 0.6354 |
| `recurring_bills_inr` | `monthly_income_inr` | `income_gt_0` | 2772 | 0.4364 | 0.4738 |

- **Methodological caution:** Zero-inflated variables create severe aggregation illusions. For example, `loan_outstanding_inr` vs `monthly_emi_inr` shows `r = 0.7454` (`rho = 0.9871`) across all rows only because `4,549` zero-loan rows cluster at `(0, 0)`; among active borrowers (`n = 729`), correlation disappears (`r = -0.0343`, `rho = -0.0142`) because amortizing principals decline over time while EMIs remain flat across mixed loan tenures. Likewise, `income` vs `savings` drops from `r = 0.3489` overall to `r = 0.0988` among positive earners. Correlations indicate statistical co-occurrence only and **never imply causation**.
- See complete member and household correlation tables in `datasets/analysis/correlation_analysis.csv`.

## 4. Temporal Analysis — Jan to Dec 2025 (Task 4)

- **Income stability:** Member mean income remained relatively stable across 2025 (`₹33018.24` in Dec to `₹34021.80` in Mar).
- **Expense seasonality:** Member mean expenses dipped in May (`₹24163.82`) and peaked in October (`₹26252.03`, corresponding with festive spending) and February (`₹26029.35`), squeezing October member surplus to a low of `₹7283.30`.
- **Steady reserve & goal accumulation, gradual loan paydown:** Member mean savings rose steadily from `₹109827.38` (Jan) to `₹119863.80` (Dec); active goal progress climbed from `₹116160.94` to `₹172240.46`; and overall member loan outstanding trended downward from `₹64013.48` to `₹59434.91`.
- All `5,400` member-month records remain chronologically ordered in `datasets/analysis/monthly_trends.csv` without row shuffling.

## 5. Data Quality & Outlier Audit (Task 5 — Flagged, Never Removed)

Total outlier/review flag entries logged in `outlier_analysis.csv`: **1554** (individual rows may appear under multiple distinct checks; zero rows were deleted).

| Outlier / Quality Category | Flagged Rows |
| :--- | ---: |
| `high_discretionary_expenses_iqr` | 232 |
| `high_discretionary_share` | 510 |
| `high_emi_to_income_ratio` | 56 |
| `high_income_p99_plus` | 29 |
| `high_monthly_expenses_iqr` | 147 |
| `inconsistent_goal_zero_months_remaining_unfunded` | 145 |
| `inconsistent_loan_zero_outstanding_positive_emi` | 6 |
| `negative_surplus_positive_earner` | 276 |
| `unusual_savings_drawdown_p01` | 50 |
| `unusual_savings_jump_p99` | 55 |
| `validation_needs_review_missing_required_field` | 48 |

- Key audit patterns: `276` positive-income earners spent above their own monthly income; `56` records exceeded `25%` EMI-to-income ratio (max `0.2795`); `145` goal records showed `goal_months_remaining = 0` with `goal_gap_inr > 0`; and `6` loan records (`HH0046-M01`, `2025-07..12`) had `loan_outstanding_inr = 0` while `monthly_emi_inr = 12800`.

## 6. Forecasting Readiness & Leakage Controls (Tasks 6–7)

- Detailed target-by-target coverage, 12-month horizon limits, and chronological / household-grouped evaluation splits are documented in `datasets/analysis/forecasting_readiness.md`.
