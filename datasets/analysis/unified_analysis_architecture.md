# SpendWise AI — Unified Analysis Architecture (Phase 1 Inspection & Blueprint)

## 1. Existing Architecture Inventory

### A. Frontend (`frontend/src/`)
- **Framework:** React + TypeScript + Vite + Tailwind CSS + Recharts, enforcing strict design palette (`#F7F9FC` Cloud, `#0B1F3A` Bank Navy, `#0F7A55` Growth Green, `#DCE3EE` Steel Mist, `#FFFFFF` cards, `#B91C1C` only for errors/loss/overdue).
- **Navigation (`App.tsx`):** Exactly 6 main tabs (`Home`, `Money`, `Goals`, `Save & Benefits`, `Investments`, `Insights`), plus profile modal (`Family Profile`, `Settings`) and slide-over `ChatDrawer.tsx`.
- **Manual Entry Forms:**
  - `MoneyTab.tsx`: Transactions (income/expense, member assignment, category, date, amount, payment mode, recurring, private), Bills, Loans, and Family IOUs with create/edit/delete + confirmation dialogs.
  - `GoalsTab.tsx`: Savings goals CRUD, custom goal contributions (`addGoalContribution`), affordability calculator, EMI vs save-first comparison.
  - `HomeTab.tsx`: KPI summary, Income vs Expenses & Repayments bar chart, Category donut chart, upcoming bills/EMIs, goals progress, recent transactions with delete confirmation.
  - `InsightsTab.tsx`: Yearly/monthly trends, resilience indicators, 1-year/10-year assumption scenarios, downloadable Markdown report.

### B. Backend (`backend/app/`)
- **Entrypoint & Config:** `main.py` mounts all routers under `/api/v1` (`auth`, `households`, `money`, `goals`, `insights`, `chat`, `ai_models`). `config.py` configures Supabase keys, local `demo_mode`, Gemini model/key, and AI model IDs.
- **Registered API Endpoints:**
  - `/status`, `/auth/me`, `/profile` (`auth.py`)
  - `/households`, `/households/{id}`, `/households/{id}/members`, `/households/{id}/data` (`households.py`)
  - `/households/{id}/transactions|bills|loans|ious` (`money.py`)
  - `/households/{id}/goals`, `/goals/{gid}/contributions`, `/calculators/affordability`, `/calculators/emi` (`goals.py`)
  - `/households/{id}/summary`, `/insights/projections`, `/save-and-benefits`, `/investments/comparisons`, `/sources/search`, `/reports/summary` (`insights.py`)
  - `/households/{id}/chat/sessions`, `/chat/messages` (`chat.py`)
  - `/ai-models/status`, `/ai-models/forecast`, `/ai-models/sentiment`, `/ai-models/financial-analysis` (`ai_models.py`)
- **Existing Calculation, Forecasting, NLP & AI Services:**
  - `finance_calc.py`: Deterministic calculations (`calculate_household_cashflow`, `calculate_goal_commitments_summary`, `calculate_goal_plan`, `apply_goal_contribution`, `calculate_emi_estimate`, `evaluate_purchase_affordability`, `calculate_projection_scenarios`, `calculate_resilience_indicators`).
  - `analysis.py` & `rag.py`: Non-judgmental expense review flags, general savings strategies/containers, official scheme matcher, SEBI-compliant investment education, curated official Indian sources (`rag.py`).
  - `ai_models/`: `ChronosBoltModel` + `ForecastingService` (up to 24 months Chronos-Bolt statistical prediction + optional 5-year assumption scenario), `FinBERTModel` + `NLPService` (financial text sentiment), `AIModelManager` (lazy loading).
  - `chat_service.py`: Gemini `google-genai` SDK with automatic function calling tools (`get_household_financial_summary`, `list_household_goals`, `run_emi_estimate`, `check_purchase_affordability`, `search_official_indian_sources`, `run_chronos_household_forecast`, `analyze_financial_text_sentiment`) and PII/scam guardrails + deterministic fallback.

### C. Existing Database Schema & Security (`supabase/migrations/`)
- `0001_initial_schema.sql`: 13 PostgreSQL tables (`profiles`, `households`, `household_members`, `transactions`, `bills`, `loans`, `ious`, `goals`, `goal_contributions`, `sources`, `recommendations`, `chat_sessions`, `chat_messages`).
- `0002_rls_policies.sql`: RLS enabled on all 13 tables, helper functions (`is_household_member`, `is_household_writer`, `is_household_organizer`), triggers enforcing immutable `household_id` / membership privilege escalation protections and creator-only private transactions.
- `auth.py` + `repository.py`: Supports Supabase JWT verification (HS256 / ES256 JWKS / `/auth/v1/user` fallback), explicit `viewer` read-only enforcement, and Demo Mode isolation (`DEMO_USER_ID`, `DEMO_HOUSEHOLD_ID`).

### D. Existing Offline Preprocessing (`model_evaluation/`)
- Proven 25-column ingestion & cleansing pipeline (`schema.py`, `loader.py`, `rules.py`, `aggregator.py`, `pipeline.py`, `report.py`) validated on both unit tests (22 preprocessing tests) and the 5,400-row dataset (`cleaned_member_month.csv`, `household_month_summary.csv`, `quarantined_records.csv`, `preprocessing_report.json/.md`).

---

## 2. Existing Data Flow vs. Proposed Unified Architecture

### Current Gap
- Manual entries live in transactional ledger tables (`transactions`, `bills`, `loans`, `ious`, `goals`) and feed `finance_calc.py` + `ForecastingService` directly.
- CSV datasets were only processed offline by `model_evaluation` with no upload API, flexible header mapping, review confirmation gate, active analysis session management, composite financial stability score, or connection into the dashboard / Chronos-Bolt / Gemini Ask AI.

### Proposed Unified Pipeline
```text
Manual Entry (validated ledger) ──┐
                                  ▼
CSV Upload ─► Validation & Mapping ─► model_evaluation Preprocessing ─► User Review & Confirmation
                                                                                │
                                                                                ▼
     [Unified Normalized Financial Snapshot & Session Contract (manual | csv_upload)]
                                        │
        ┌───────────────────────────────┼───────────────────────────────┐
        ▼                               ▼                               ▼
Shared Analysis Engine        Chronos-Bolt Forecasting      Financial Stability Score
(income/expense/savings/      (up to 24m statistical +      (transparent weighted rules,
 loans/bills/IOUs/goals)       years 3-5 scenario)           unavailable metrics guarded)
        └───────────────────────────────┼───────────────────────────────┘
                                        ▼
         Active Session Dashboard (Home, Money, Goals, Save & Benefits, Insights)
                                        │
                                        ▼
                Gemini Ask AI (scoped strictly to active_session_id)
```

---

## 3. Target Unified Data Model & Session Isolation

### `AnalysisSession` & Provenance Contract
- `session_id`: UUID (or deterministic `"manual:<household_id>"` for live manual ledger view)
- `owner_user_id`: Authenticated `user_id`
- `household_id`: Scoped household UUID
- `data_source`: `"manual"` | `"csv_upload"`
- `session_name`: User-facing label (e.g., `"Household Manual Ledger"` or uploaded filename)
- `analysis_period`: Derived min–max month/date range (e.g., `"2025-01 to 2025-12"`)
- `processing_status`: `"active_manual"` | `"uploaded_pending_mapping"` | `"preprocessed_pending_review"` | `"approved_and_analyzed"` | `"insufficient_data"` | `"error"`
- `is_active`: Boolean pointer tracking the user's currently active dataset/session per household
- **Provenance & Coexistence Guarantees:**
  - Uploading a CSV **never** writes into or mutates `transactions`, `bills`, `loans`, `ious`, or `goals`.
  - If an approved CSV covers months already present in manual entries, an explicit `overlapping_period_warning` is surfaced without merging or double-counting.
  - Raw uploaded CSV files remain isolated in private server-side session storage (`backend/.runtime_sessions/<household_id>/<session_id>/raw_upload.csv`), never placed in public folders, and never passed raw to financial calculations, Chronos-Bolt, or Gemini AI.
  - Deleting an uploaded CSV session verifies ownership + writer role and deletes both metadata and private stored artifacts.

---

## 4. Planned Files, Migrations & Modules

### New Backend Modules
- `backend/app/services/csv_pipeline_adapter.py`: Wraps `model_evaluation` (`schema.py`, `loader.py`, `rules.py`, `aggregator.py`, `pipeline.py`, `report.py`) for uploaded CSVs, flexible column mapping with ambiguity detection, CSV formula-injection protection, private file retention, and cleaned-row-to-normalized-snapshot conversion.
- `backend/app/services/financial_stability.py`: Deterministic documented Financial Stability Assessment computing component scores (Savings Rate, Monthly Surplus, EMI-to-Income Ratio, Essential Expense Share, Emergency Fund Coverage, Overdue Commitments, Savings Goal Progress) while refusing to fabricate missing inputs.
- `backend/app/services/unified_analysis.py`: **Single Shared Financial Analysis Engine** consuming normalized financial data from either `data_source="manual"` (after ledger validation/normalization) OR approved `data_source="csv_upload"` sessions (`cleaned_member_month.csv` + `household_month_summary.csv`), powering Dashboard summaries, Monthly Trends, Stability Assessment, Chronos-Bolt Forecasting inputs, and Ask AI tools.
- `backend/app/routers/analysis_sessions.py`: API endpoints for CSV upload (`POST /households/{hid}/csv/upload`), mapping/preprocessing (`POST .../preprocess`), preprocessing summary/cleaned preview (`GET ...`), user approval (`POST .../approve`), session list/activate/compare/delete (`GET/POST/DELETE .../analysis-sessions`), and unified analysis/stability/forecast retrieval (`GET .../analysis-sessions/{sid}/analysis`, `POST .../analysis-sessions/{sid}/forecast`).

### Modified Backend Files
- `backend/app/models/schemas.py`: Unified schemas (`AnalysisSessionSummary`, `CsvUploadResponse`, `CsvMappingRequest`, `PreprocessingReviewResponse`, `FinancialStabilityResponse`, `UnifiedAnalysisResponse`, `NormalizedMonthlySnapshot`, plus manual savings balance field on Household/Summary if tracked).
- `backend/app/services/repository.py`: Session store & private file lifecycle (`analysis_sessions` table in memory / optional Supabase persistence + local runtime private file store under `backend/.runtime_sessions/`).
- `backend/app/ai_models/forecasting/forecasting_service.py`: Allow `ForecastingService` to forecast directly from approved unified monthly series (`months`, `income`, `expenses`, `cashflow`, loans, bills, goals) for any active `session_id` without bypassing missing-month / history-length checks.
- `backend/app/services/chat_service.py` & `backend/app/routers/chat.py`: Accept optional `session_id` (`analysis_session_id`), bind all Gemini tools (`get_household_financial_summary`, `get_financial_stability_assessment`, `run_chronos_household_forecast`, etc.) strictly to the selected active session's verified approved data.
- `backend/app/main.py`: Register `analysis_sessions.router` under `/api/v1`.

### New Database Migration (Non-Destructive, Additive Only)
- `supabase/migrations/0003_analysis_sessions.sql`: Additive `analysis_sessions` and `normalized_financial_snapshots` tables with RLS enabled (`auth.uid() = owner_user_id` & `is_household_member`), viewer read-only policies, and `household_id` immutability triggers. (Provided in repo; NOT executed against live Supabase without explicit approval.)

### Frontend Additions & Updates (`frontend/src/`)
- `types/finance.ts` & `lib/api.ts`: Complete TypeScript contracts and API methods for CSV upload, mapping, preprocessing review, approval, session switching/deletion/comparison, unified analysis, stability, and session-scoped forecasts/chat.
- New components:
  - `components/DataInputHubModal.tsx` (or integrated wizard): **"How would you like to add your financial data?"** chooser (`Option 1 — Manual Entry` / `Option 2 — Upload CSV`) + multi-step CSV Upload → Validation & Preview → Column Mapping → Preprocessing Summary & Quality Report Review → Confirmation & Analysis flow.
  - `components/AnalysisSessionBar.tsx`: Always-visible bar displaying active dataset/session name, data source (`manual` vs `csv_upload`), analysis period, processing status, quality status, timestamp, and Session History / Switch / Compare / Delete controls.
  - `components/StabilityCard.tsx`: Transparent Financial Stability Assessment breakdown showing overall status/score, formulas, component indicators, risks, strengths, and missing metrics.
- Updated components: `App.tsx`, `HomeTab.tsx`, `MoneyTab.tsx`, `InsightsTab.tsx`, `ChatDrawer.tsx`.
