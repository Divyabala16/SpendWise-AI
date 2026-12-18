# SpendWise AI — Family Finance Application for India

SpendWise AI is a full-stack household finance web application tailored for Indian families. It helps the household organizer track income, expenses, recurring bills, loan EMIs, family IOUs, and savings goals; evaluate planned purchases; explore non-judgmental savings review prompts and official government schemes; learn about Indian savings and investment categories; and ask plain-language questions via a context-aware AI assistant.

---

## Key Safeguards & Architecture

- **Visual System & Navigation**: Light Slate Canvas `#F5F7FB`, Slate Ink `#0F172A`, Indigo `#4F46E5`, Emerald `#059669`, White `#FFFFFF`, Border `#E2E8F0`, and Red `#DC2626` solely for error, loss, or overdue states, paired with responsive horizontal navigation and touch-friendly card rails.
- **Six Main Tabs**: `Home` (overview & navigation hub), `Money`, `Goals`, `Save & Benefits`, `Investments`, and `Insights`. `Family Profile` and `Settings & Privacy` live inside the top-right profile menu.
- **AI Architecture**:
  - **Chronos-Bolt Small** (`amazon/chronos-bolt-small`) – household income, expense, savings, and cash-flow forecasting (zero-shot statistical forecasts up to 24 months with `p10`–`p90` uncertainty ranges from authorized shared history, plus assumption-based 5-year projections).
  - **Gemini AI** (`google-genai`) – conversational financial assistance grounded in verified backend tool calls (financial summary, monthly expense history, stability assessment, goals, EMI/affordability calculators, Chronos-Bolt forecasting, and official Indian sources).
- **Deterministic Calculations & Unified Engine**: Cash flow, goal progress, purchase affordability, reducing-balance EMI, financial stability scoring, 1-year/10-year projections, and resilience ratios run deterministically in Python (`backend/app/services/finance_calc.py`, `financial_stability.py`, `unified_analysis.py`, `csv_pipeline_adapter.py`). Both manual household entries and approved preprocessed CSV uploads flow through this single analysis engine.
- **Privacy & Access Control**:
  - Private transactions (`is_private = true`) and members with `share_with_household = false` are excluded from shared household totals.
  - Supabase Row Level Security (`supabase/migrations/0002_rls_policies.sql`, `0003_analysis_sessions.sql`) restricts household tables, analysis sessions, and normalized snapshots to authorized household members.
  - FastAPI validates the user token and enforces household membership on every household endpoint.
  - Never collects Aadhaar, PAN, passwords, OTPs, UPI PINs, or full card numbers.
- **SEBI & Official Source Grounding**:
  - Live market yields/rates/NAVs are explicitly marked **"source not connected"** rather than invented.
  - Investment education cites [SEBI: Things to Consider Before Investing](https://investor.sebi.gov.in/investment-thingsbeforeinv.html) and directs personalized securities questions to a [SEBI-registered Investment Adviser](https://investor.sebi.gov.in/investment_advisor.html).

---

## Project Structure

```text
SpendWise-AI/
├── backend/
│   ├── app/
│   │   ├── main.py              # FastAPI app & exception handlers
│   │   ├── config.py            # Typed environment settings
│   │   ├── ai_models/           # Chronos-Bolt Small forecasting model layer
│   │   ├── models/schemas.py    # Pydantic v2 request/response schemas
│   │   ├── routers/             # auth, households, money, goals, insights, chat, ai_models, analysis_sessions
│   │   └── services/            # finance_calc, analysis, financial_stability, unified_analysis, csv_pipeline_adapter, rag, repository, auth, chat_service
│   ├── tests/                   # pytest unit & integration tests
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/          # HomeTab, MoneyTab, GoalsTab, SaveBenefitsTab, InvestmentsTab, InsightsTab, ChatDrawer, AnalysisSessionBar, CsvUploadModal, StabilityCard, HorizontalScrollStrip, ProfileSettingsModal, SafeMarkdown, ConfirmDialog
│   │   ├── lib/                 # api.ts, supabase.ts, format.ts
│   │   └── types/finance.ts
│   ├── package.json
│   └── .env.example
├── model_evaluation/            # Offline 25-column CSV preprocessing, validation, EDA & pytest suite
├── datasets/
│   ├── raw/                     # Synthetic 5,400-row source CSV (spendwise_ai_synthetic_5400.csv)
│   ├── processed/               # Cleaned member-month & household summary CSVs + preprocessing reports
│   └── analysis/                # Offline EDA, correlation, outlier & forecasting-readiness reports
├── supabase/
│   ├── migrations/
│   │   ├── 0001_initial_schema.sql
│   │   ├── 0002_rls_policies.sql
│   │   └── 0003_analysis_sessions.sql
│   └── seed.sql                 # Fictional Sharma Family demo household + official sources
├── docs/
│   ├── AI_MODEL_LAYER.md
│   └── API_CONTRACT.md
└── .env.example
```

---

## Local Setup & Run Instructions

### 1. Environment Variables
Copy the example files (never commit `.env` files or real credentials):
- `backend/.env.example` → `backend/.env`
- `frontend/.env.example` → `frontend/.env`

In **Demo Mode** (default when `DEMO_MODE=true` and Supabase credentials are left as placeholders), the app runs locally with fictional sample Indian household data without requiring external credentials.

### 2. Backend Setup (FastAPI)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```

- API docs (OpenAPI): http://localhost:8000/api/v1/docs
- Health check: http://localhost:8000/health

Run backend & offline preprocessing tests:
```powershell
cd backend
.\.venv\Scripts\pytest.exe -v --ignore=tests/test_ai_models_real_inference.py

# Offline dataset preprocessing & EDA suite (from repository root):
.\backend\.venv\Scripts\python.exe -m pytest model_evaluation/tests -v
```

### 3. Frontend Setup (React + Vite + TypeScript)

```powershell
cd frontend
npm install
npm run dev
```

- App URL: http://localhost:5173

Build & typecheck:
```powershell
cd frontend
npm run lint
npm run build
```

### 4. Supabase Setup (PostgreSQL + Auth + RLS)

1. Create a Supabase project at https://supabase.com.
2. Open the **SQL Editor** and run in order:
   1. `supabase/migrations/0001_initial_schema.sql`
   2. `supabase/migrations/0002_rls_policies.sql`
   3. `supabase/migrations/0003_analysis_sessions.sql`
   4. *(Optional fictional demo data & official sources)* `supabase/seed.sql`
3. In **Authentication → Providers**, enable Email/Password (or your preferred provider).
4. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_JWT_SECRET` in `backend/.env` (keep `SUPABASE_SERVICE_ROLE_KEY` strictly on the backend).
5. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `frontend/.env`, and set `DEMO_MODE=false` / `VITE_DEMO_MODE=false` for production auth.

### 5. Google Gemini Setup (Backend Only)

1. Create an API key in Google AI Studio.
2. Set `GEMINI_API_KEY` (and optional `GEMINI_MODEL=gemini-2.5-flash`) in `backend/.env`.
3. Never expose `GEMINI_API_KEY` to `frontend/.env`.
4. If `GEMINI_API_KEY` is omitted, the chatbot automatically runs in **Deterministic Fallback Mode**, answering from verified backend calculations and official RAG sources without failing.

---

## Demo Flow Walkthrough

1. Start both backend (`uvicorn`) and frontend (`npm run dev`).
2. **Home**: Review the **Sharma Family Household** KPI summary rail, Cash Flow / Category snapshot, Ask SpendWise AI spotlight card, financial insight, recent transactions (with Delete confirmation) or upcoming bills, and clickable feature previews. Use **Add / Upload Financial Data** in the session bar to upload, preprocess, review, and activate a CSV dataset alongside the manual ledger.
3. **Money**: Filter transactions, add a private expense (verify it is excluded from shared household totals), toggle a bill as paid, manage loans, or settle a family IOU.
4. **Goals**: Enter a custom contribution amount on any goal (e.g., `4500`) and watch progress and monthly saving needed recalculate; test the Purchase Affordability & Save-First vs. EMI comparison.
5. **Save & Benefits**: Enter optional household criteria (State, Senior Citizen, Girl Child) to view transparent scheme screening with official links (`myScheme`, `India Post`, `PM-JAY`).
6. **Investments**: Filter asset categories by horizon/risk/liquidity, review the `"source not connected"` live rate disclosure and SEBI links, and test the illustrative compounding calculator.
7. **Insights**: Review the full stability assessment and resilience indicators, generate `3M`–`24M` **Chronos-Bolt** forecasts (`p10`–`p90` uncertainty bands + 5-year scenario outlook), adjust 1-year/10-year assumptions, and download the Markdown household report.
8. **Ask SpendWise AI**: Open the AI drawer from Home or the top bar to ask questions grounded in the active dataset (`Manual Household Ledger` or approved CSV), backend tools, and official sources.

---

## Known Limitations

- **Live Market & Bank Rates**: No live bank FD, RBI G-Sec auction, AMFI NAV, or bullion API feed is connected; the app explicitly shows `"Source not connected"` instead of inventing rates.
- **Official Scheme Eligibility**: Scheme matching is an educational pre-check only; final eligibility must always be verified on official portals (`myscheme.gov.in`, `indiapost.gov.in`, `beneficiary.nha.gov.in`).
- **Demo Mode Persistence**: When running without Supabase configured, the backend uses an in-memory store seeded with fictional sample data (resets on backend restart). Connect Supabase for durable multi-user PostgreSQL persistence.
