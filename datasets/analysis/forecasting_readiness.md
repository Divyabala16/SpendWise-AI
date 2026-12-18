# SpendWise AI — Forecasting Readiness & Split Strategy

## 1. Candidate Target Assessment (Task 6)

| Candidate Target | Member Obs (/5,400) | Member Full 12M Series (/450) | Member Missingness | HH Complete Obs (/1,800) | HH Full 12M Series (/150) | Suitability & Notes |
| :--- | ---: | ---: | ---: | ---: | ---: | :--- |
| `monthly_expenses_inr` | 5333 | 390 | 1.24% | 1738 | 102 | Strong candidate |
| `monthly_income_inr` | 5337 | 390 | 1.17% | 1740 | 99 | Moderate-Strong candidate (household/earner level; sparse/zero for dependents) |
| `monthly_surplus_inr` | 5272 | 336 | 2.37% | 1682 | 68 | Secondary derived target (compounded missingness + negative member values) |
| `savings_balance_inr` | 5309 | 364 | 1.69% | 1720 | 87 | Strong candidate (smooth monotonic drift) |
| `essential_expenses_inr` | 5347 | 401 | 0.98% | 1752 | 110 | Strong candidate |
| `discretionary_expenses_inr` | 5344 | 398 | 1.04% | 1746 | 108 | Strong candidate (seasonal spike in festive Oct/Feb) |

### Why Not All 25 Columns Are Forecasting Features
- **Static / structural identifiers:** `record_id`, `household_id`, `member_id`, `month`, `age_group`, `is_shared_in_household` describe entity/time keys or privacy rules rather than numerical targets.
- **Sparse / conditional event attributes:** `loan_interest_rate_pct` (`85.48%` missing), `goal_months_remaining` (`71.52%` missing), `loan_type` (`85.35%` missing in raw source; normalized to `not_applicable` for `84.24%` non-borrowers), `overdue_bills_inr` (`95.0%` zeros among observed), and `iou_lent_inr` / `iou_borrowed_inr` (`>97%` zeros among observed) are sparse conditional states or rare events, unsuitable as dense continuous regression/time-series targets without event/hurdle framing.
- **Derived ratios:** `essential_expense_share`, `monthly_emi_to_income_ratio`, `goal_gap_inr`, and `emergency_fund_months` should generally be recomputed from deterministic forecasts or restricted to complete denominators (`monthly_emi_to_income_ratio` is missing in `49.22%` of rows primarily due to `2,526` zero-income member rows).

## 2. Critical Limitations of the 12-Month Historical Window (`2025-01` to `2025-12`)

1. **Single annual cycle only:** With exactly `12` consecutive months, annual seasonal effects (such as the observed October festive spending peak and May trough) occur **only once** per series. Models cannot validate year-over-year seasonality (`lag-12`) or separate recurring calendar effects from one-off shocks.
2. **Context vs. forecast horizon squeeze:** Zero-shot foundation models such as **Chronos-Bolt** rely on historical context length. Evaluating multi-step horizons (e.g., `h = 3` or `h = 6` months) leaves only `6–9` context points per member or household series, making 12-month-ahead backtesting impossible without overlapping into future data.
3. **Missingness amplification in household complete aggregates:** Because household complete totals withhold months where *any* shared member has missing values, uninterrupted 12-month household series drop from `150` households to `102` for `monthly_expenses_inr_complete` and only `68` for `household_monthly_surplus_inr_complete`.
4. **Zero-inflated / non-earning members:** `2,529` member-month income observations are `0.00` (e.g., `1,384` `child` rows and non-earning adults/seniors), causing `2,493` member-level negative surplus observations. Household-level forecasting (`household_month_summary.csv`) avoids mistaking intrahousehold dependent spending for household financial distress.

## 3. Data Splitting & Leakage Prevention Recommendations (Task 7)

- **Strictly prohibit random row-level splitting:** Each of the `450` members (`150` households) has `12` repeated monthly observations. Random shuffling leaks future months (`t+k`) of a member/household into training while predicting earlier months (`t`).
- **Prohibit leakage across preprocessing steps:** Never compute scaling factors, anomaly thresholds, or summary statistics across the full 12-month series before splitting; compute any calibration statistics exclusively on the training window (`<= T_train`) and training households.
- **Prohibit cross-household contamination in supervised training:** If supervised baselines or global panel models are trained across households alongside Chronos-Bolt evaluation, partition **households** cleanly (e.g., `105` train households / `22` validation households / `23` held-out test households — keeping all members of a household together) AND enforce **chronological cutoffs**.

### Recommended Rolling-Origin Evaluation Design
- **Zero-shot pre-trained Chronos-Bolt evaluation (backtesting):**
  - Use expanding-window rolling origins starting only after a minimum context window (e.g., minimum `6` months `2025-01..2025-06`).
  - Short-horizon (`h = 1`): Origins `2025-06` through `2025-11` predicting `2025-07` through `2025-12` (`6` evaluation folds × eligible series).
  - Quarter-horizon (`h = 3`): Origins `2025-06`, `2025-07`, `2025-08`, `2025-09` predicting 3-month future windows inside `2025-07..2025-12`.
  - Series with internal missing target months in a given context window must either be evaluated transparently with missingness noted or isolated from uninterrupted-series benchmarks without forward/backward leakage imputation.
- **Fixed chronological holdout (when comparing global statistical/ML baselines against Chronos-Bolt):**
  - **Train window:** `2025-01` – `2025-08` (`8` months) on training households (`70%` of households).
  - **Validation window:** `2025-09` – `2025-10` (`2` months) on validation households (`15%`).
  - **Test window:** `2025-11` – `2025-12` (`2` months) on strictly held-out test households (`15%`), ensuring zero temporal or household overlap.
