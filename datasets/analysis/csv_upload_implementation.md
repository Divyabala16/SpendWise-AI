# SpendWise AI — CSV Upload & Preprocessing Implementation Report

## 1. Overview
Implemented the complete server-side & UI CSV upload workflow reusing `model_evaluation/` (`schema.py`, `loader.py`, `rules.py`, `aggregator.py`, `pipeline.py`, `report.py`) with zero duplication of preprocessing rules and strict enforcement of a user-review gate before any cleaned data enters financial analysis, Chronos-Bolt forecasting, financial stability scoring, or Gemini Ask AI.

## 2. Backend Upload, Validation & Mapping Pipeline (`csv_pipeline_adapter.py` & `analysis_sessions.py`)
- **Upload Endpoint:** `POST /api/v1/households/{household_id}/csv/upload`
  - Accepts both `multipart/form-data` (parsed via Python standard library `email.parser.BytesParser` — no extra package required) and `application/json`.
  - Validates `.csv` file extension, non-empty content, `10 MB` max upload cap, `25,000` max row cap, UTF-8 / `utf-8-sig` (BOM) encoding, non-blank unique headers, and presence of at least 1 data row.
  - Stores the original raw upload unmodified inside an isolated private per-session path (`backend/.runtime_sessions/<household_id>/<session_id>/raw_upload.csv`), which is `.gitignore`d and never exposed publicly or passed downstream raw.
- **Configurable Ambiguity-Aware Mapping (`suggest_column_mappings`):**
  - Recognizes SpendWise's 25 canonical columns (`exact` confidence) and common unambiguous aliases (`income` -> `monthly_income_inr`, `expenses` -> `monthly_expenses_inr`, `period`/`date` -> `month`, `savings` -> `savings_balance_inr`, etc.).
  - Marks conflicting synonyms (e.g., `income` + `salary_income` both present) as `ambiguous` so users manually confirm the target field in the UI.
- **Mandatory Preprocessing Endpoint:** `POST /api/v1/households/{household_id}/csv/{session_id}/preprocess`
  - Normalizes ISO/DMY dates (`YYYY-MM-DD`, `DD/MM/YYYY`) into `YYYY-MM` while keeping genuinely invalid date strings intact so `model_evaluation` flags them.
  - Strips currency prefixes/commas (`₹`, `INR`, `,`) cleanly while leaving invalid text intact so `model_evaluation` catches `invalid_number`.
  - Keeps unmapped optional financial/loan/goal columns strictly empty (`""`) — **never zero-filling missing figures**.
  - Records any deterministic structural identifier columns generated for minimal non-25-col CSVs (`record_id`, `household_id`, `member_id`, `age_group`, `is_shared_in_household`) in `source_metadata.synthesized_structural_columns`.
  - Invokes `model_evaluation.pipeline.run_preprocessing_pipeline()` and persists cleaned, quarantined, household-summary, and JSON/MD audit outputs.
- **Approval Gate (`POST /api/v1/households/{household_id}/analysis-sessions/{session_id}/approve`):**
  - Calling `/analysis`, `/forecast`, or `ChatService` before user approval returns `HTTP 409 PREPROCESSING_APPROVAL_REQUIRED`.
  - Only approved sessions proceed into `unified_analysis.py`.

## 3. Frontend Experience (`CsvUploadModal.tsx`, `AnalysisSessionBar.tsx`, `HomeTab.tsx`)
- Added unified entry chooser (`"How would you like to add your financial data?"`: **Option 1 — Manual Entry** vs **Option 2 — Upload CSV**) in both `HomeTab` and the modal wizard.
- Implemented drag-and-drop & file selection, 5-row data preview, interactive column mapping `<select>` table with confidence badges, complete preprocessing audit review display (`valid`, `needs_review`, `quarantined`, missingness counts, validation errors/warnings, forecasting support status), and explicit user confirmation button.
