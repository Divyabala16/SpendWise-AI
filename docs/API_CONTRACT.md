# SpendWise AI — Shared API Contract (`v1`)

Base path: `/api/v1`  
OpenAPI interactive docs: `/api/v1/docs`  
OpenAPI JSON schema: `/api/v1/openapi.json`

## Authentication & Error Format

- Protected routes expect `Authorization: Bearer <supabase-access-token>` (or `Bearer demo-token` when `DEMO_MODE=true` and Supabase is not configured).
- Every household-specific endpoint (`/households/{household_id}/...`) validates active membership in `household_members` before reading or mutating any data, returning `403 Forbidden` otherwise.
- Errors follow a consistent JSON shape:
  ```json
  {
    "code": "ERROR_CODE",
    "message": "Human-readable explanation",
    "details": null
  }
  ```

## Endpoints

### Auth & Status
- `GET /status` — Returns configuration status (`demo_mode`, `supabase_configured`, `gemini_configured`, `live_market_data_connected`).
- `GET /auth/me` — Validates bearer token and returns `UserContext`.
- `GET /profile` / `PATCH /profile` — User display name and explicit financial storage consent.

### Households & Members
- `GET /households` — Lists households where the authenticated user is an active member.
- `POST /households` — Creates a new household and adds creator as `organizer`.
- `GET /households/{household_id}` / `PATCH /households/{household_id}` — Read/update household metadata.
- `POST /households/{household_id}/members` / `PATCH .../members/{member_id}` / `DELETE .../members/{member_id}` — Manage family members and `share_with_household` privacy toggles.
- `DELETE /households/{household_id}/data` — Delete all financial entries for the household (data control).
- `GET /households/{household_id}/report` — Downloadable Markdown household financial report.

### Money
- `GET / POST /households/{household_id}/transactions` — List (with `type`, `category`, `member_id`, `search`, `limit`, `offset`) and create income/expense transactions.
- `PATCH / DELETE /households/{household_id}/transactions/{transaction_id}` — Edit or delete a transaction.
- `GET / POST / PATCH / DELETE /households/{household_id}/bills` and `.../bills/{bill_id}` — Recurring bills & reminders.
- `GET / POST / PATCH / DELETE /households/{household_id}/loans` and `.../loans/{loan_id}` — Loans & EMIs.
- `GET / POST / PATCH / DELETE /households/{household_id}/ious` and `.../ious/{iou_id}` — Family IOUs with settled state.

### Goals & Deterministic Calculators
- `GET / POST / PATCH / DELETE /households/{household_id}/goals` and `.../goals/{goal_id}` — Savings goals with deterministic `GoalPlanMetrics`.
- `POST /households/{household_id}/goals/{goal_id}/contributions` — Persists user-entered custom contribution amount (`amount > 0`) and recalculates progress.
- `POST /households/{household_id}/calculators/affordability` — Purchase affordability vs buffer, surplus, and EMI.
- `POST /households/{household_id}/calculators/emi` — Reducing-balance EMI + save-first comparison.

### Summary, Insights, Save & Benefits, Investments & Sources
- `GET /households/{household_id}/summary` — Cash flow, category spending, monthly series, upcoming commitments, goal overview, and resilience indicators with formulas and caveats.
- `POST /households/{household_id}/insights/projections` — 1-year and 10-year scenario estimates under editable assumptions.
- `POST /households/{household_id}/save-and-benefits` — Spending review flags, savings strategies/containers (with explicit weights), and official scheme screening.
- `GET /investments/comparisons` — Educational comparisons (FD/RD, G-Secs/Bonds, Mutual Funds, Gold) with filters, explicit `"source_not_connected"` live rate status, and SEBI links.
- `GET /sources/search` — Search curated official Indian regulatory/government sources.

### Chatbot
- `GET /households/{household_id}/chat/sessions` — List household chat sessions.
- `GET /households/{household_id}/chat/sessions/{session_id}/messages` — List messages for a session.
- `POST /households/{household_id}/chat/messages` — Send a message; enforces PII/credential/scam guardrails, invokes Python tool functions via `google-genai` (or deterministic fallback if `GEMINI_API_KEY` is unset), and returns verified reply + official source citations.
