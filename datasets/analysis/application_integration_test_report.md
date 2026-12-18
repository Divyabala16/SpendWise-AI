# SpendWise AI — Application Integration Test Report

## 1. Test Scope
Verified cross-layer integration across React TypeScript build (`frontend/`), FastAPI routers (`backend/app/routers/`), Supabase Auth/RLS migrations (`0001`–`0003`), Chronos-Bolt forecasting hooks, FinBERT NLP, and Gemini Ask AI function calling.

## 2. Executed Checks & Actual Results
1. **Frontend TypeScript Check & Production Bundle:**
   - `npm run lint` (`tsc --noEmit`): **Passed** (`exit code 0`).
   - `npm run build` (`tsc -b && vite build`): **Passed** (`exit code 0`, 2,230 modules bundled).
2. **Backend FastAPI Unit, Security & Integration Suite (`tests/` excluding `test_ai_models_real_inference.py`):**
   - `.\.venv\Scripts\python.exe -m pytest -v --ignore=tests/test_ai_models_real_inference.py`
   - **Result:** **49 passed, 4 warnings in 23.24s** (`0` failures).
   - Verified integrations:
     - Router registration (`test_routing_and_docs.py`): all 8 routers mounted once under `/api/v1` including `/api/v1/households/{household_id}/csv/upload` and `/api/v1/households/{household_id}/analysis-sessions`.
     - Role-based access & session isolation (`test_api_and_security.py` + `test_unified_csv_and_analysis.py`): read-only `viewer` blocked (`403`) on CSV upload/delete/mutation; non-member outsiders blocked (`403`); private transactions hidden from other household members.
     - Supabase key formats & JWT/JWKS auth (`test_supabase_keys_and_auth.py`): HS256, ES256 JWKS, `/auth/v1/user` fallback, and demo-mode production guard all passed.
     - Chronos-Bolt, FinBERT & Gemini tool calls (`test_ai_models_unit.py` + `test_migrations_and_gemini.py`): mocked Chronos-Bolt / FinBERT / Gemini AFC tool bindings verified (`test_ai_models_real_inference.py` was excluded from this automated run).
3. **Database Migration:**
   - Added [0003_analysis_sessions.sql](file:///d:/SpendWise-AI/supabase/migrations/0003_analysis_sessions.sql) with RLS enabled, `owner_user_id = auth.uid()`, `is_household_member` / `is_household_writer`, and `service_role`-only immutability triggers (`DROP/DELETE/TRUNCATE` free for table definitions; not executed against remote Supabase automatically).
