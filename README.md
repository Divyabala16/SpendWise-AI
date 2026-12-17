# SpendWise AI — Family Finance Application for India

SpendWise AI is a full-stack household finance web application tailored for Indian families. It helps the household organizer track income, expenses, recurring bills, loan EMIs, family IOUs, and savings goals; evaluate planned purchases; explore non-judgmental savings review prompts and official government schemes; learn about Indian savings and investment categories; and ask plain-language questions via a context-aware AI assistant.

---

## Key Safeguards & Architecture

- **Strict Palette & Accessible UI**: Cloud `#F7F9FC`, Bank Navy `#0B1F3A`, Growth Green `#0F7A55`, Steel Mist `#DCE3EE`, White `#FFFFFF`, and Red `#B91C1C` solely for error, loss, or overdue states.
- **Six Main Tabs**: `Home`, `Money`, `Goals`, `Save & Benefits`, `Investments`, and `Insights`. `Family Profile` and `Settings & Privacy` live inside the top-right profile menu.
- **AI Architecture**:
  - **Chronos-Bolt Small** (`amazon/chronos-bolt-small`) – household income and expense forecasting (zero-shot 12-month time-series forecasts with uncertainty intervals from authorized shared household history).
  - **Gemini AI** – conversational financial assistance grounded in verified backend tool calls and official Indian sources.
- **Deterministic Financial Calculations**: All cash flow, goal progress, purchase affordability, reducing-balance EMI, 1-year/10-year projections, and resilience ratios run in Python (`backend/app/services/finance_calc.py`) with documented formulas and caveats. The language model never performs arithmetic.
- **Privacy & Access Control**:
  - Private transactions (`is_private = true`) and members with `share_with_household = false` are excluded from shared household totals.
  - Supabase Row Level Security (`supabase/migrations/0002_rls_policies.sql`) restricts all household tables to active household members.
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
│   │   ├── routers/             # auth, households, money, goals, insights, chat, ai_models
│   │   └── services/            # finance_calc, analysis, rag, repository, auth, chat_service
│   ├── tests/                   # pytest unit & integration tests
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── components/          # HomeTab, MoneyTab, GoalsTab, SaveBenefitsTab, InvestmentsTab, InsightsTab, ChatDrawer, ProfileSettingsModal
│   │   ├── lib/                 # api.ts, supabase.ts, format.ts
│   │   └── types/finance.ts
│   ├── package.json
│   └── .env.example
├── supabase/
│   ├── migrations/
│   │   ├── 0001_initial_schema.sql
│   │   └── 0002_rls_policies.sql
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

Run backend tests:
```powershell
cd backend
.\.venv\Scripts\pytest.exe -v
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
   3. *(Optional fictional demo data & official sources)* `supabase/seed.sql`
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
2. **Home**: Review the fictional **Sharma Family Household (Demo)** cash flow, charts, upcoming bills/EMIs, and delete a recent transaction (confirming in the modal) to watch all totals and charts recalculate.
3. **Money**: Filter transactions, add a private expense (verify it is excluded from shared household totals), toggle a bill as paid, or settle a family IOU.
4. **Goals**: Enter a custom contribution amount on any goal (e.g., `4500`) and watch progress and monthly saving needed recalculate; test the Purchase Affordability & Save-First vs. EMI comparison.
5. **Save & Benefits**: Enter optional household criteria (State, Senior Citizen, Girl Child) to view transparent scheme screening with official links (`myScheme`, `India Post`, `PM-JAY`).
6. **Investments**: Filter asset categories by horizon/risk/liquidity, review the `"source not connected"` live rate disclosure and SEBI links, and test the illustrative compounding calculator.
7. **Insights**: Adjust 1-year and 10-year assumptions and download the Markdown household report.
8. **Ask SpendWise AI**: Open the AI drawer from Home or the top bar to ask questions grounded in backend tools and official sources.

---

## Known Limitations

- **Live Market & Bank Rates**: No live bank FD, RBI G-Sec auction, AMFI NAV, or bullion API feed is connected; the app explicitly shows `"Source not connected"` instead of inventing rates.
- **Official Scheme Eligibility**: Scheme matching is an educational pre-check only; final eligibility must always be verified on official portals (`myscheme.gov.in`, `indiapost.gov.in`, `beneficiary.nha.gov.in`).
- **Demo Mode Persistence**: When running without Supabase configured, the backend uses an in-memory store seeded with fictional sample data (resets on backend restart). Connect Supabase for durable multi-user PostgreSQL persistence.
