# SpendWise AI — Complete UI/UX Documentation & Interface Audit

**Audit Scope:** Full read-only inspection of the current `SpendWise-AI` frontend (`D:\SpendWise-AI\frontend`, checked on branch `feature/dashboard-redesign` after recent UI/UX redesign work + documentation updates) alongside its connected FastAPI APIs (`D:\SpendWise-AI\backend\app\routers`).  
**Status Note:** Zero frontend or backend source files, stylesheets, configs, or dependencies were altered for this audit. All findings distinguish between:
- **Implemented:** Active, wired UI and backend behavior verified directly in source files.
- **Inconsistent / Legacy-Styled:** Working features in modals/markdown helpers that still retain pre-redesign visual tokens (`#0B1F3A`, `#0F7A55`, `#DCE3EE`, `#F7F9FC`, `#B91C1C`) while the main dashboard shell and tabs use the newer Slate/Indigo/Emerald design system.
- **Planned / Partially Connected:** Capabilities explicitly marked unavailable or deferred in UI/backend (e.g., live market rate/NAV feeds marked `"Source not connected"`, FinGPT/FinBERT adapters gated or excluded from frontend UX).

---

## 1. Project Frontend Overview

| Dimension | Implementation Details | Source |
| :--- | :--- | :--- |
| **Framework & Language** | React `18.3.1` + TypeScript `5.6.3` (`strict` via `tsc --noEmit` / `tsc -b`) | [package.json](file:///d:/SpendWise-AI/frontend/package.json) |
| **Build Tool** | Vite `5.4.11` (`@vitejs/plugin-react` `4.3.4`), dev server pinned to port `5173` | [vite.config.ts](file:///d:/SpendWise-AI/frontend/vite.config.ts) |
| **CSS & Styling** | Tailwind CSS `3.4.15` + PostCSS + custom CSS utility classes & variables | [index.css](file:///d:/SpendWise-AI/frontend/src/index.css), [tailwind.config.cjs](file:///d:/SpendWise-AI/frontend/tailwind.config.cjs) |
| **Iconography** | `lucide-react` `0.460.0` | [package.json](file:///d:/SpendWise-AI/frontend/package.json) |
| **Data Visualization** | Recharts `2.13.3` (`BarChart`, `PieChart`, `LineChart`, `ComposedChart`) | [HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx), [InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx) |
| **Auth Client** | `@supabase/supabase-js` `2.46.1` (Session persistence, auto-refresh, JWT checks) + Local Demo Mode bypass | [supabase.ts](file:///d:/SpendWise-AI/frontend/src/lib/supabase.ts) |
| **Entry Point** | `ReactDOM.createRoot` rendering `<React.StrictMode><App /></React.StrictMode>` | [main.tsx](file:///d:/SpendWise-AI/frontend/src/main.tsx) |
| **Routing Mechanism** | **State-driven tab & modal routing** (`activeTab` state across 6 `MainTab` views — no URL router library such as `react-router-dom`) | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx) |
| **State Management** | Local React component hooks (`useState`, `useEffect`, `useMemo`, `useCallback`) lifted to `App` and passed as props; no Redux/Zustand/React Query | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx) |
| **API Layer** | Typed native `fetch` wrapper (`authFetch` / `apiFetch`) with `90000 ms` `AbortController` timeout, auto 401 token refresh, and `/status` reachability probing | [api.ts](file:///d:/SpendWise-AI/frontend/src/lib/api.ts) |

---

## 2. Frontend Architecture and Folder Structure

```text
frontend/
├── index.html                        # Root document shell (#F5F7FB body, #0F172A text)
├── package.json                      # Dependencies & scripts (dev, build, lint, preview)
├── tailwind.config.cjs               # Tailwind content paths & legacy color/font extensions
├── postcss.config.cjs                # Tailwind + Autoprefixer plugin config
├── vite.config.ts                    # Vite React plugin & server.port = 5173
├── .env.example                      # Safe env template (VITE_API_BASE_URL, VITE_SUPABASE_*, VITE_DEMO_MODE)
└── src/
    ├── main.tsx                      # React 18 root mount
    ├── index.css                     # CSS custom properties & reusable surface/button/input classes
    ├── App.tsx                       # Root application shell, auth gate, workspace loader, top nav, modal orchestrator
    ├── types/
    │   └── finance.ts                # Complete TypeScript API & UI domain contracts (606 lines)
    ├── lib/
    │   ├── api.ts                    # Typed HTTP client (API_BASE normalization, timeout, auth refresh, all endpoints)
    │   ├── supabase.ts               # Conditional Supabase client, JWT validation, expiration check, refresh helper
    │   └── format.ts                 # INR formatters (formatInr, formatInrCompact, formatInrDetailed, formatDateShort)
    └── components/
        ├── HomeTab.tsx               # Tab 1: Overview & navigation hub + Ask AI spotlight + recent activity delete
        ├── MoneyTab.tsx              # Tab 2: Ledger sub-tabs (Transactions, Bills, Loans, IOUs) CRUD & filters
        ├── GoalsTab.tsx              # Tab 3: Goal CRUD, custom contributions, Purchase Affordability & EMI compare
        ├── SaveBenefitsTab.tsx       # Tab 4: Spending prompts, savings container ranking, official schemes finder
        ├── InvestmentsTab.tsx        # Tab 5: SEBI educational disclosure, category filters, compounding calculator
        ├── InsightsTab.tsx           # Tab 6: Stability matrix, Chronos-Bolt forecasting, resilience, CSV table, 1Y/10Y scenarios, report download
        ├── ChatDrawer.tsx            # Slide-over Ask SpendWise AI assistant drawer
        ├── AnalysisSessionBar.tsx    # Active dataset status bar, session switcher rail, session delete & compare table
        ├── CsvUploadModal.tsx        # 4-step modal wizard (Choose -> Upload -> Map -> Preprocessing Review & Approval)
        ├── ProfileSettingsModal.tsx  # 2-view modal (Family Profile members/sharing & Settings/Privacy/Clear Data/Sign Out)
        ├── StabilityCard.tsx         # Rule-based financial stability score card, 4 weighted indicators, risks & positives
        ├── HorizontalScrollStrip.tsx # Reusable touch-swipe & desktop-arrow horizontal rail
        ├── ConfirmDialog.tsx         # Shared destructive action confirmation dialog
        └── SafeMarkdown.tsx          # XSS-safe markdown renderer (headings, tables, lists, links, bold/code) for AI replies
```

---

## 3. Global Layout and Navigation

SpendWise AI uses a **top-bar workspace layout without a permanent left sidebar**. Page-level navigation resides exclusively in the sticky top `<header>` and conditional mobile/tablet drawers, while secondary metadata and dataset management sit in thin horizontal bands above `<main>`.

### Vertical Stacking Order (`App.tsx`)

| Band | Position & Behavior | Contents & Interactive Controls | File Reference |
| :--- | :--- | :--- | :--- |
| **1. Sticky Top Header** | `sticky top-0 z-30`, `#FFFFFF/95`, `backdrop-blur-sm`, `border-b #E2E8F0` | **Left:** Brand button (`SW` gradient badge + `SpendWise AI` / `Indian Household Finance`, resets to `Home`). **Center (`lg:`):** Segmented pill nav with 6 main tabs. **Right:** `Ask AI` indigo button, Profile dropdown trigger (`Family Profile`, `Settings & Privacy`), Mobile Menu toggle (`lg:hidden`). | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx#L417-L545) |
| **2. Tablet/Mobile Horizontal Tab Strip** | Shown below top header on `< lg` (`< 1024px`) | Horizontally scrollable (`overflow-x-auto no-scrollbar`) pill strip of all 6 main tabs with icons (`Home`, `Money`, `Goals`, `Save & Benefits`, `Investments`, `Insights`). | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx#L502-L523) |
| **3. Mobile Grid Nav Drawer** | Conditional (`mobileMenuOpen`, `< lg`) | 2-column button grid of the 6 tab labels (`rounded-xl`). | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx#L525-L544) |
| **4. Runtime Status Banner** | Conditional (`demo_mode \|\| !gemini_configured`) | Left: `Status: {serviceStatus.message}`. Right: `Live market rate feeds: Not connected`. | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx#L547-L557) |
| **5. Active Dataset & Session Bar** | Always shown once `household` loads | Active dataset badge (`Manual Household Ledger` vs CSV name), source/period/quality badges, `Add / Upload Financial Data` CTA, expandable `Datasets & Sessions (N)` drawer, overlapping-period notice. | [AnalysisSessionBar.tsx](file:///d:/SpendWise-AI/frontend/src/components/AnalysisSessionBar.tsx#L49-L250) |
| **6. Main Content Container** | `mx-auto max-w-7xl px-4 py-6 sm:px-6` | Renders optional top-level `error` banner, `Loading SpendWise AI...` state, or active tab component (`HomeTab`, `MoneyTab`, `GoalsTab`, `SaveBenefitsTab`, `InvestmentsTab`, `InsightsTab`). | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx#L571-L633) |
| **7. Global Overlays** | Fixed `z-50` portals/overlays inside `App` | `ChatDrawer` (right slide-over), `CsvUploadModal` (centered wizard modal), `ProfileSettingsModal` (centered profile/settings modal). | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx#L635-L668) |

---

## 4. Dashboard – Complete Breakdown

In `App.tsx`, loading the authenticated or Demo Mode workspace triggers parallel fetches:
1. Initial boot: `GET /api/v1/status` (`api.getStatus()`).
2. Workspace hydration (`loadHouseholdWorkspace`): parallel `getStatus`, `getProfile`, `listHouseholds` (auto-creating `"My Family Household"` if none exists), followed by 8 parallel household fetches: `getSummary`, `listTransactions`, `listBills`, `listLoans`, `listIous`, `listGoals`, `listAnalysisSessions`, and `getUnifiedAnalysis(..., 'active', false)`.
3. Development-only console check (`import.meta.env.DEV`): background `GET /api/v1/ai-models/status` logged to `console.info` and exposed as `window.__spendwiseVerifyAiModels`.

> **Unauthenticated Auth Gate (`needsAuth = true`):** If `demo_mode` is `false` and Supabase has no valid JWT (`getValidAccessToken()` returns `null`), `App` replaces the entire shell with a centered Sign In / Sign Up card (`max-w-md`) requiring email & password via `supabase.auth.signInWithPassword` or `signUp`.

---

## 5. Home Page – Complete Breakdown

### A. Page Structure & Components
Source: [HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx) (`462` lines). Designed as a **financial overview and navigation hub** organized into 5 vertical bands:

1. **Welcome Hero (`hero-header-wash`):**
   - Dataset pill (`Uploaded Dataset · <name>` or `Household Overview · <period_label>`), Household heading (`displayHouseholdName`, stripping trailing `(Demo)`), 1-sentence `overall_narrative`, and two action buttons: `Add Entry` / `Upload Another CSV` (secondary) and `Ask SpendWise AI` (primary indigo).
2. **Important Financial Summary (`HorizontalScrollStrip`):**
   - 4 horizontal/grid KPI cards (`min-w-[240px] flex-1 snap-start`).
3. **Core Snapshot & Assistant Grid (`lg:grid-cols-12`):**
   - **Left (`lg:col-span-7`):** Financial Snapshot Recharts card with segmented toggle (`Cash Flow` bar chart vs `Categories` donut chart + legend).
   - **Right (`lg:col-span-5`):** `Ask SpendWise AI` Spotlight card (`assistant-spotlight-card`) with `Live Assistant` badge, short description, 3 clickable `QUICK_AI_PROMPTS`, and `Open Ask SpendWise AI` CTA.
4. **Key Insights & Activity Row (`lg:grid-cols-2`):**
   - **Left (`Household Financial Insight`):** Stability status pill (`Strong · 83/100`), top insight quote (`positive_indicators[0]` or `risks[0]` or `observations[0]`), 2 compact stat tiles (`Monthly Commitments`, `Formula Basis` + excluded private count), and deep-link buttons to `Insights` and Chronos-Bolt Forecast.
   - **Right (`Recent Transactions` / `CSV Months` vs `Bills & EMIs (N)`):** Tabbed list card showing up to `5` items. On Manual Ledger transactions, each row exposes an inline **Delete** trash icon backed by `ConfirmDialog`.
5. **Explore SpendWise Features (`HorizontalScrollStrip`):**
   - 6 clickable horizontal feature cards (`w-64 sm:w-72 shrink-0`): `Money Management`, `Financial Goals`, `Save & Benefits`, `Investments`, `Financial Insights`, `Forecasting`.

### B. Information Displayed & Interactions

| Element | Exact Data Displayed | Data Source | Interaction & Expected Result |
| :--- | :--- | :--- | :--- |
| Welcome Heading & Narrative | Stripped household name + `overall_narrative` | `unifiedAnalysis?.summary_compatible \|\| summary` | `Add Entry` navigates to `Money` (or opens CSV upload if CSV active); `Ask SpendWise AI` opens `ChatDrawer`. |
| KPI 1: Monthly Income | `formatInr(cashflow.confirmed_income)` | Backend `summary` / unified engine | Read-only display card. |
| KPI 2: Monthly Expenses | `formatInr(cashflow.recorded_expenses)` | Backend `summary` / unified engine | Read-only display card. |
| KPI 3: Available Balance | `formatInr(cashflow.available_balance)` + commitments subtitle | Calculated `cashflow.available_balance` (red `#DC2626` if `< 0`, else `#059669`) | Read-only display card. |
| KPI 4: Goal Progress | `overall_progress_percent%`, `total_saved`, `total_target`, progress bar | `goals_overview` | Read-only display card. |
| Chart Card (`Cash Flow` / `Categories`) | Monthly `BarChart` (`income`, `expenses`, `repayments`) OR `PieChart` + top 6 category amounts | `monthly_series`, `category_spending` | Clicking `Cash Flow` / `Categories` toggles local `chartView` state without network calls. Empty state links to `Money` or `Upload CSV`. |
| `Ask SpendWise AI` Quick Prompts | 3 preset prompt buttons | Hardcoded `QUICK_AI_PROMPTS` | Clicking calls `onOpenChat(prompt)`, setting `queuedChatPrompt` in `App` and immediately dispatching `POST /chat/messages` inside `ChatDrawer`. |
| Household Insight Links | Stability badge + `topInsightText` + `cashflow.formula` | `unifiedAnalysis.stability_assessment`, `cashflow` | `View full stability & resilience analysis` → `Insights`; `Chronos-Bolt Forecast` → `Insights` + smooth scroll to `#chronos-forecast`. |
| Activity / Bills Tab Card | Top 5 `recentTransactions` (Manual) or last 5 `monthly_trends` (CSV) OR top 5 `upcoming_commitments` | `transactions`, `monthly_trends`, `upcoming_commitments` | Clicking trash icon opens `ConfirmDialog`; confirming calls `DELETE /transactions/{id}` and triggers `refreshActive()` across all tabs. |
| 6 Explore Feature Cards | Title + 1-line description + icon | Static navigation config in `HomeTab.tsx` | Clicking first 5 sets `activeTab`; clicking `Forecasting` sets `activeTab = 'Insights'` and scrolls to `#chronos-forecast`. |

### C. Technical Mapping
- **Component:** `HomeTab` in [HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx)
- **Props:** `summary`, `unifiedAnalysis`, `recentTransactions`, `onDeleteTransaction`, `onNavigate`, `onOpenForecasting`, `onOpenChat`, `onOpenInputHub`
- **State:** `txToDelete`, `deleting`, `chartView` (`'cashflow' | 'categories'`), `activityTab` (`'activity' | 'commitments'`)
- **APIs Triggered Directly from Home:** `DELETE /api/v1/households/{household_id}/transactions/{txId}` (via `onDeleteTransaction`), followed by full workspace refresh (`GET summary`, `transactions`, `bills`, `loans`, `ious`, `goals`, `analysis-sessions`, `analysis-sessions/active/analysis`).
- **Backend Services / Tables:** `insights.py` / `unified_analysis.py` / `money.py` → `households`, `household_members`, `transactions`, `bills`, `loans`, `goals`, `analysis_sessions`.

---

## 6. Money Page – Complete Breakdown

### A. Page Structure
Source: [MoneyTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/MoneyTab.tsx) (`933` lines).
1. **Header & Ledger Summary (`hero-header-wash` + `HorizontalScrollStrip`):** Displays 4 computed summary cards (`Shared Income`, `Shared Expenses`, `Unpaid Bills`, `Monthly Loan EMIs`).
2. **Sub-Navigation Pill Bar:** Horizontal scrollable pills:
   - `Transactions ({transactions.length})`
   - `Bills & Recurring ({bills.length})`
   - `Loans & EMIs ({loans.length})`
   - `Family IOUs ({ious.length})`
3. **Two-Column Workbench (`lg:grid-cols-3`):** Sticky left creation/edit `<form>` (`lg:col-span-1`) paired with right ledger list/table (`lg:col-span-2`).

### B. Information & Controls per Sub-Tab

| Sub-Tab | Left Form Fields | Right Ledger Information & Filters | Actions & API Calls |
| :--- | :--- | :--- | :--- |
| **Transactions** | Toggle `expense` / `income`, Member dropdown, Category dropdown (`11` categories), Amount (INR), Date, Payment Mode (`7` modes), Description, checkboxes (`Recurring monthly entry`, `Keep private`). | Filters: Search box, Type (`All`/`Income`/`Expense`), Category (`11`), Member dropdown. Table columns: `Date`, `Details` (category, mode, `Private (excluded)` tag), `Member`, `Amount` (`+`/`-`), `Actions`. | `Save Transaction` / `Update Entry` (`POST` or `PATCH /transactions`), `Edit` (loads row into form), `Delete` (`ConfirmDialog` → `DELETE /transactions/{id}`). |
| **Bills & Recurring** | Bill Title, Amount (INR), Frequency (`monthly`, `quarterly`, `yearly`, `one_time`), Category, Next Due Date, `Auto-pay / mandate enabled` checkbox. | Card list showing Title, Category, Frequency, Due Date, Auto-pay label, Amount. | `Add Bill` (`POST /bills`), `Mark Paid` / `Paid` toggle (`PATCH /bills/{id}` flipping `status`), `Delete` (`ConfirmDialog` → `DELETE /bills/{id}`). |
| **Loans & EMIs** | Lender Name, Loan Type, Interest `% p.a.`, Original Principal, Outstanding, Monthly EMI (INR), Tenure (months). | Card list showing Lender + Type, Interest rate, Remaining/Total months, EMI/mo, Outstanding balance. | `Add Loan` (`POST /loans`), `Mark Closed` / `Reopen` toggle (`PATCH /loans/{id}`), `Delete` (`ConfirmDialog` → `DELETE /loans/{id}`). |
| **Family IOUs** | Direction toggle (`We Lent` / `We Borrowed`), Member dropdown, Counterparty name, Amount (INR), Due date (optional), Notes. | Card list showing `Lent to` / `Borrowed from` + counterparty, Due date, Notes, Amount (green lent, red borrowed, strikethrough if settled). | `Save Family IOU` (`POST /ious`), `Mark Settled` / `Settled` toggle (`PATCH /ious/{id}`), `Delete` (`ConfirmDialog` → `DELETE /ious/{id}`). |

### C. Technical Mapping
- **Component:** `MoneyTab` in [MoneyTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/MoneyTab.tsx)
- **Important Note:** In `MoneyTab`, CRUD edits **manual household tables** directly (`transactions`, `bills`, `loans`, `ious`), even if a CSV session is currently selected as active in `AnalysisSessionBar`. Every mutation invokes `onRefresh()` which reloads all workspace state in `App.tsx`.
- **State Variables:** `section`, `error`, `busy`, filter states (`filterType`, `filterCategory`, `filterMember`, `searchQuery`), transaction/bill/loan/IOU form states, `pendingDelete`.
- **Endpoints:** `POST/PATCH/DELETE /api/v1/households/{id}/transactions`, `/bills`, `/loans`, `/ious` ([money.py](file:///d:/SpendWise-AI/backend/app/routers/money.py)).

---

## 7. Goals Page – Complete Breakdown

### A. Page Structure
Source: [GoalsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/GoalsTab.tsx) (`567` lines).
1. **Header & Goals Metrics (`hero-header-wash` + `HorizontalScrollStrip`):** `Total Saved`, `Target Total`, `Overall Progress %`, `Monthly Surplus` (`availableMonthlyBalance`).
2. **Goal Creation & Active Goals Grid (`lg:grid-cols-3`):** Left `Create / Edit Savings Goal` form; right vertical list of Goal progress cards (`lg:col-span-2`).
3. **Purchase Affordability & Save-First vs. Loan/EMI Comparison:** Full-width workbench card at bottom with 7-input form (`Planned Purchase`, `Purchase Price`, `Available Cash Saved`, `Safety Buffer (Months)`, `Monthly Goal Allocation`, `Assumed Loan Rate`, `Loan Tenure`) + `Compare Options` button.

### B. Information Displayed & Functionality
- **Each Goal Card displays:** Title, Category pill (`Emergency Fund`, `Education`, `Healthcare`, `Home & Appliance`, `Festival & Travel`, `Retirement`, `Other`), Target Date, Months Remaining, Status label (red if includes `Overdue`), Progress `%` + visual bar, `saved of target`, `Remaining` INR, `Monthly saving needed` INR/mo, inline **Add Custom Contribution** inputs (`amount`, `note`) + `Add Contribution` button, and latest contribution metadata.
- **Purchase Affordability Comparison renders (on submit):**
  - **Option A (`Save First / Buy Outright`):** Badge (`Affordable After Buffer` vs `Save First`), usable cash after safety buffer, outright shortfall, estimated months to save, `Rs 0 interest`.
  - **Option B (`Loan / EMI`):** Estimated Monthly EMI, Total Repayment, Total Estimated Interest (red `#DC2626`), cash-flow fit indicator (`Yes` / `No (tight cash flow)`).
  - **Collapsible Formula Disclosure (`showCompareDetails`):** Toggles `affordabilityResult.formula_breakdown`, `emiResult.formula`, and `affordabilityResult.assumptions`.

### C. Technical Mapping
- **Component:** `GoalsTab` in [GoalsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/GoalsTab.tsx)
- **Endpoints:** `POST/PATCH/DELETE /api/v1/households/{id}/goals`, `POST /goals/{goal_id}/contributions`, `POST /calculators/affordability`, `POST /calculators/emi` ([goals.py](file:///d:/SpendWise-AI/backend/app/routers/goals.py)).
- **Backend Service / Tables:** `finance_calc.py` (`calculate_goal_plan`, `evaluate_purchase_affordability`, `calculate_emi_estimate`) → `goals`, `goal_contributions`.

---

## 8. Save & Benefits Page – Complete Breakdown

### A. Page Structure
Source: [SaveBenefitsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/SaveBenefitsTab.tsx) (`356` lines).
1. **Header & Monthly Surplus Rail (`hero-header-wash` + `HorizontalScrollStrip`):** Shows `Confirmed Income`, `Recorded Expenses`, `Monthly Commitments`, `Estimated Surplus`, plus conditional `Sample Demo Data` pill when `is_sample` is true.
2. **Areas You May Want to Review:** 2-column grid of non-judgmental spending prompt cards (`why_relevant`, `Trade-off`, `Missing details`, `notice`, `Checked: date`).
3. **General Savings Strategies & Containers:** Collapsible `Show/Hide ranking formula` disclosure (`ranking_transparency.formula`), 2-column strategy cards with official portal links, and a 5-column comparison table (`Savings Container`, `Typical Use & Liquidity`, `Rate Status`, `Fit Score / 10`, `Official Source`).
4. **Official Benefits & Government Schemes Finder:** 6-column criteria filter bar (`State / UT`, `Annual Income`, `Senior Citizen (60+)?`, `Girl Child < 10 yrs?`, `Ration / BPL Card?`, `Check Criteria` submit button) + 2-column matched scheme cards (`May qualify`, `Needs more details`, `Likely does not match` badges + external links).

### B. Technical Mapping
- **Component:** `SaveBenefitsTab` in [SaveBenefitsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/SaveBenefitsTab.tsx)
- **State:** `data`, `loading`, `error`, `showRankingDetails`, `annualIncome`, `stateName`, `hasGirlChild`, `hasSenior`, `hasRationCard`.
- **Endpoint:** `POST /api/v1/households/{id}/save-and-benefits` ([insights.py](file:///d:/SpendWise-AI/backend/app/routers/insights.py#L188)) triggered on mount (`householdId`) and form submit (`Check Criteria`).
- **Backend Service / Data Source:** `analysis.py` (`build_expense_review_flags`, `get_general_savings_strategies_and_products`, `match_official_schemes`) + `rag.py` curated Indian official sources (`official_sources` / `transactions`, `bills`, `household_members`).

---

## 9. Investments Page – Complete Breakdown

### A. Page Structure
Source: [InvestmentsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InvestmentsTab.tsx) (`308` lines).
1. **Header & SEBI / Live-Data Disclosure (`hero-header-wash`):** Educational overview with external links to SEBI Investor Education and Registered Investment Advisers, plus white callout box explicitly stating: **`Live Market Data: Source not connected`**.
2. **Filter Bar (`sm:grid-cols-3`):** Dropdowns for `Goal Time Horizon` (`All`, `Short < 2y`, `Medium 2-5y`, `Long 5+y`), `General Risk Comfort` (`All`, `Low`, `Moderate`, `Higher`), and `Liquidity Need` (`All`, `High`, `Medium`, `Low`). Any change triggers an immediate API refresh.
3. **Matched Options & Collapsible Alternatives:** `Options Matching Your Selected Filters (N)` 2-column card grid + collapsible `Alternatives & Trade-offs (N)` section (`showAlternatives`, default expanded) + `Bond & Fixed-Income Risk Disclosure` banner.
4. **Illustrative Compounding Calculator (`sm:grid-cols-5`):** Inputs for `Starting Amount`, `Monthly Addition`, `Assumed Return (% p.a.)`, `Assumed Inflation (% p.a.)`, `Calculate Estimate` button, displaying `1-Year` and `10-Year` nominal vs. inflation-adjusted values and exact formula.

### B. Technical Mapping
- **Component:** `InvestmentsTab` in [InvestmentsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InvestmentsTab.tsx)
- **Endpoints:**
  - `GET /api/v1/investments/comparisons?goal_horizon=...&risk_tolerance=...&liquidity_need=...` ([insights.py](file:///d:/SpendWise-AI/backend/app/routers/insights.py#L235))
  - `POST /api/v1/households/{id}/insights/projections` ([insights.py](file:///d:/SpendWise-AI/backend/app/routers/insights.py#L177))
- **Backend Service:** `analysis.py` (`get_investment_comparisons`) and `finance_calc.py` (`calculate_projection_scenarios`).

---

## 10. Insights Page – Complete Breakdown

### A. Page Structure
Source: [InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx) (`559` lines). Acts as the deep analytics, forecasting, and reporting workbench:
1. **Header & Export CTA (`hero-header-wash`):** Session title, `value_provenance_note`, and `Download Household Report` button (`GET /report` → downloads `.md` file via Blob URL).
2. **Horizontal Key Metrics Strip (`HorizontalScrollStrip`):** `Annualized Run-Rate` (`available_balance * 12`), `Active Debt Outstanding`, `Goal Progress Total`.
3. **Financial Stability Assessment (`StabilityCard`):** Overall score (`0–100`), status badge, coverage `%`, 4 weighted indicator cards, expandable formula toggle, `Positive Indicators`, `Identified Financial Risks`, and disclaimer.
4. **Chronos-Bolt Financial Forecast (`#chronos-forecast`):**
   - Horizon pill group (`3M`, `6M`, `12M`, `24M`) + `Generate Forecast` button.
   - Summary bar (`model_id`, legend explanation) + **Recharts `ComposedChart`** plotting Historical vs Forecasted (`p50`) lines plus shaded `p10–p90` Net Cash Flow uncertainty area.
   - Conditional **5-Year Scenario Outlook** table (`Year`, `Total Contributed`, `Nominal Estimate`, `Inflation-Adjusted`).
5. **Financial Resilience Indicators:** `HorizontalScrollStrip` of calculated ratios with `Show/Hide formulas & caveats` toggle (`showAllFormulas`).
6. **Charts Row (`lg:grid-cols-2`):** `Income vs. Expenses & Repayments` `BarChart` + `Spending by Category` `PieChart` (donut) with side legend.
7. **Approved CSV Monthly Breakdown Table (`isCsvActive` only):** Complete chronological table of all uploaded CSV months (`Month`, `Income`, `Expenses`, `Repayments (EMI)`, `Surplus`, `Savings Balance`).
8. **1-Year & 10-Year Scenarios Calculator:** 5 editable numeric inputs + `Update Scenarios` button + `1-Year` / `10-Year` summary tiles + multi-line `LineChart` (`Estimated Nominal Value`, `Estimated Inflation-Adjusted`, `Total Contributed`).

### B. Technical Mapping
- **Component:** `InsightsTab` in [InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx) + [StabilityCard.tsx](file:///d:/SpendWise-AI/frontend/src/components/StabilityCard.tsx)
- **Endpoints:**
  - `POST /api/v1/households/{id}/analysis-sessions/{session_id}/forecast?horizon_months={3|6|12|24}` ([analysis_sessions.py](file:///d:/SpendWise-AI/backend/app/routers/analysis_sessions.py#L385))
  - `POST /api/v1/households/{id}/insights/projections` ([insights.py](file:///d:/SpendWise-AI/backend/app/routers/insights.py#L177))
  - `GET /api/v1/households/{id}/report` ([households.py](file:///d:/SpendWise-AI/backend/app/routers/households.py#L151))
- **Backend Services:** `unified_analysis.py`, `financial_stability.py`, `forecasting_service.py` (`amazon/chronos-bolt-small`), `finance_calc.py`.

---

## 11. Ask AI Page (Slide-Over Drawer) – Complete Breakdown

### A. Component Structure
Source: [ChatDrawer.tsx](file:///d:/SpendWise-AI/frontend/src/components/ChatDrawer.tsx) (`286` lines) + [SafeMarkdown.tsx](file:///d:/SpendWise-AI/frontend/src/components/SafeMarkdown.tsx) (`233` lines). Triggered globally from the Top Header (`Ask AI`) or `HomeTab` Spotlight (`Open Ask SpendWise AI` / quick prompt chips).

1. **Drawer Container:** Fixed full-height right-side drawer (`max-w-xl w-full`, backdrop `bg-[#0F172A]/40 backdrop-blur-[1px]`).
2. **Header:** Bot badge, `Ask SpendWise AI`, status badge (`Gemini + Verified Tools` vs `Deterministic Mode`), active dataset badge (`Dataset: {session_name} ({data_source})`), close (`X`) button.
3. **Safety Notice Bar:** Privacy warning against Aadhaar, PAN, OTPs, UPI PINs, or passwords.
4. **Message Feed:**
   - Empty state: Intro card + 4 `SUGGESTED_QUESTIONS` buttons.
   - Message bubbles: User (right-indented `ml-10`, `#EEF2FF` indigo tint) vs Assistant (`mr-4`, `#FFFFFF`, model header `SpendWise AI (gemini-3.5-flash-lite)` or `Deterministic Fallback`, tool pills `Tools: ...`, `<SafeMarkdown />` body, and `Official Sources & Check Dates` links).
   - Pending indicator: Pulsing dot + `Analyzing verified household data and official sources...`.
   - Error banner: Red `#FEF2F2` card with `Retry Request` (deduplicates user message bubble via tail check!) and `Edit Question` (restores failed prompt into input box).
5. **Bottom Composer:** Single-line `<input>` + `Send` indigo button.

### B. Functionality & Technical Mapping
- **Context Reset:** Changing `activeSession?.session_id` clears `messages`, `sessionId`, `error`, and `lastFailedPrompt` so manual and CSV conversations never mix.
- **Queued Prompts:** Supports `queuedPrompt` prop from `HomeTab` quick prompt chips; auto-sends upon opening.
- **Endpoint:** `POST /api/v1/households/{id}/chat/messages` ([chat.py](file:///d:/SpendWise-AI/backend/app/routers/chat.py#L37)) sending `{ session_id, analysis_session_id, message }`.
- **Backend Service & Tools:** `chat_service.py` (`ChatService.send_message`, `google-genai` + 9 Python tools including `get_household_financial_summary`, `get_monthly_expense_history`, `get_financial_stability_assessment`, `list_household_goals`, `run_emi_estimate`, `check_purchase_affordability`, `search_official_indian_sources`, `run_chronos_household_forecast`, `analyze_financial_text_sentiment`) → persists to `chat_sessions` & `chat_messages`.
- **Error Handling (`api.ts`):** `90000 ms` `AbortController` timeout + `/status` probe on network/CORS drop distinguishing an unreachable server from a CORS/500 failure.

---

## 12. Complete Component Inventory

| Category | Component | Location | Usage & Functionality | Source File |
| :--- | :--- | :--- | :--- | :--- |
| **Shell / Routing** | `App` | Root | Auth gate, top nav, status/session banners, tab switching, modals | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx) |
| **Navigation** | `HorizontalScrollStrip` | Home, Insights, Money, Goals, Save, SessionBar | Smooth horizontal card rail with touch swipe & desktop `<`/`>` scroll arrows | [HorizontalScrollStrip.tsx](file:///d:/SpendWise-AI/frontend/src/components/HorizontalScrollStrip.tsx) |
| **Tabs (6)** | `HomeTab` | Main tab `Home` | Overview hub, 4 KPIs, Cash Flow/Category toggle, AI spotlight, insights, activity delete, 6 previews | [HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx) |
| **Tabs (6)** | `MoneyTab` | Main tab `Money` | 4 sub-tabs (`Transactions`, `Bills`, `Loans`, `IOUs`) with CRUD & search/filter | [MoneyTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/MoneyTab.tsx) |
| **Tabs (6)** | `GoalsTab` | Main tab `Goals` | Goal CRUD, progress bars, custom contributions, Purchase Affordability & EMI compare | [GoalsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/GoalsTab.tsx) |
| **Tabs (6)** | `SaveBenefitsTab` | Main tab `Save & Benefits` | Spending prompts, container table, 5-field official scheme finder | [SaveBenefitsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/SaveBenefitsTab.tsx) |
| **Tabs (6)** | `InvestmentsTab` | Main tab `Investments` | SEBI disclosure, 3 filter selects, asset comparison cards, compounding calculator | [InvestmentsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InvestmentsTab.tsx) |
| **Tabs (6)** | `InsightsTab` | Main tab `Insights` | Chronos-Bolt forecasting (`3M`–`24M` + 5Y), stability card, resilience, CSV breakdown, 1Y/10Y calculator, MD report | [InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx) |
| **Dataset Mgmt** | `AnalysisSessionBar` | Below header | Active dataset pills, expandable session rail, session switching, delete, side-by-side compare | [AnalysisSessionBar.tsx](file:///d:/SpendWise-AI/frontend/src/components/AnalysisSessionBar.tsx) |
| **Wizard Modal** | `CsvUploadModal` | Global portal | 4-step modal: `choose` (Manual vs CSV) → `upload` (drag/drop) → `map` (25-col auto-map) → `review` (reconciliation & approval) | [CsvUploadModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/CsvUploadModal.tsx) |
| **Profile Modal** | `ProfileSettingsModal` | Profile menu | 2 views: `Family Profile` (members, roles, `share_with_household` consent) & `Settings & Privacy` (household edit, service status, Wipe All Data, Sign Out) | [ProfileSettingsModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/ProfileSettingsModal.tsx) |
| **AI Assistant** | `ChatDrawer` | Global slide-over | Grounded Gemini chat UI, tool & source citations, retry/edit error recovery | [ChatDrawer.tsx](file:///d:/SpendWise-AI/frontend/src/components/ChatDrawer.tsx) |
| **AI Formatting** | `SafeMarkdown` | Inside `ChatDrawer` | Safe regex tokenizer & block parser (`#`, tables, lists, links, bold, code, `<hr>`) without `dangerouslySetInnerHTML` | [SafeMarkdown.tsx](file:///d:/SpendWise-AI/frontend/src/components/SafeMarkdown.tsx) |
| **Analytics Card** | `StabilityCard` | `InsightsTab` | Stability score, status badge, 4 weighted indicator tiles, expandable formulas, positives/risks | [StabilityCard.tsx](file:///d:/SpendWise-AI/frontend/src/components/StabilityCard.tsx) |
| **Dialog** | `ConfirmDialog` | Home, Money, Goals, SessionBar, ProfileModal | Reusable destructive confirmation modal (`Cancel` + red confirm action) | [ConfirmDialog.tsx](file:///d:/SpendWise-AI/frontend/src/components/ConfirmDialog.tsx) |

*(Note: All forms, dropdowns, badges, progress bars, empty states, loading banners, and error alerts are implemented inline using CSS classes `.card-surface`, `.card-subtle`, `.input-field`, `.btn-primary`, `.btn-indigo`, and `.btn-secondary` rather than wrapped as separate primitive UI components.)*

---

## 13. Visual Design System

### Two-Tier Token Reality Observed in Code
During the redesign on `feature/dashboard-redesign`, [index.css](file:///d:/SpendWise-AI/frontend/src/index.css) and the core tabs adopted a new Slate/Indigo/Emerald palette, while [tailwind.config.cjs](file:///d:/SpendWise-AI/frontend/tailwind.config.cjs) and three un-updated components (`CsvUploadModal`, `ProfileSettingsModal`, `SafeMarkdown`) still use the older Cloud/Navy/Green hex tokens.

#### A. Current Primary Palette ([index.css](file:///d:/SpendWise-AI/frontend/src/index.css))

| Role | CSS Variable / Token | Hex Value | Actual Usage |
| :--- | :--- | :--- | :--- |
| **Page Background** | `--bg-canvas` | `#F5F7FB` | `body` background and `App` root wrapper |
| **Card Background** | `--surface-white` | `#FFFFFF` | `.card-surface`, header, modals, drawer |
| **Subtle Surface** | `--surface-muted` | `#F8FAFC` | `.card-subtle`, indicator tiles, table headers, filter bars |
| **Primary Text / Ink** | `--text-ink` | `#0F172A` | Headings, metric figures, body text |
| **Muted Text** | `--text-muted` / Tailwind | `#475569`, `#64748B`, `#334155` | Descriptions, uppercase KPI labels, subtitles |
| **Border Subtle** | `--border-subtle` | `#E2E8F0` | Card borders (`1px`), dividers, `.input-field` |
| **Primary Accent (Nav / AI)** | `--accent-indigo` | `#4F46E5` (hover `#4338CA`, soft `#EEF2FF`, text `#3730A3`) | Active top/sub-nav pills, `.btn-indigo`, `Ask AI`, hero wash, chart primary |
| **Success / Savings Accent** | `--accent-emerald` | `#059669` (hover `#047857`, soft `#ECFDF5`) | `.btn-primary`, income, positive balance, strong stability badges |
| **Error / Loss / Overdue** | `--error-red` | `#DC2626` (soft `#FEF2F2`, border `#FECACA`) | Negative balance, overdue status, error alerts, delete buttons |
| **Hero Header Wash** | `.hero-header-wash` | `linear-gradient(135deg, #FFFFFF 0%, #F1F5FF 65%, #EEF2FF 100%)` | Top section hero card on each tab (`border: 1px solid #DDE5F4`) |

#### B. Legacy Palette Still Present in Un-Updated Files
Used in [tailwind.config.cjs](file:///d:/SpendWise-AI/frontend/tailwind.config.cjs), [CsvUploadModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/CsvUploadModal.tsx), [ProfileSettingsModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/ProfileSettingsModal.tsx), and [SafeMarkdown.tsx](file:///d:/SpendWise-AI/frontend/src/components/SafeMarkdown.tsx):
- Background Cloud `#F7F9FC`, Bank Navy `#0B1F3A`, Growth Green `#0F7A55`, Steel Mist `#DCE3EE`, Alert Red `#B91C1C`.

### Typography, Spacing & Visual Measurements (`index.css`)
- **Font Family:** `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif` (note: `Inter` is declared in CSS/Tailwind, **not** imported via Google Fonts or local font package in `index.html`, so Windows falls back to `Segoe UI`).
- **Heading & Numeric Scale:**
  - Page hero headings: `text-lg sm:text-xl` (`18px`–`20px`) or `text-xl sm:text-2xl` (`20px`–`24px`) `font-bold`.
  - Section headings: `text-base font-bold` (`16px`).
  - KPI values: `text-2xl font-bold tabular-nums` (`24px`) on Home/Insights; `text-lg` (`18px`) in Money/Goals/Save strips.
  - Uppercase labels: `text-[11px]` or `text-xs` (`11px`–`12px`), `font-semibold uppercase tracking-wide`.
- **Layout Dimensions & Radii:**
  - Max content width: `max-w-7xl` (`1280px`) centered with `px-4 py-6 sm:px-6` (`16px` mobile / `24px` tablet+ padding).
  - `.card-surface`: `border-radius: 1rem` (`16px`), `border: 1px solid #E2E8F0`, `box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04)`, inner padding `p-4` (`16px`) to `p-6` (`24px`).
  - `.hero-header-wash` & `.assistant-spotlight-card`: `border-radius: 1.25rem` (`20px`).
  - `.btn-primary`, `.btn-indigo`, `.btn-secondary`, `.input-field`: `border-radius: 0.625rem` (`10px`).
  - Focus ring on `.input-field`: `border-color: #4F46E5; box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12)`.

---

## 14. Charts and Data Visualization

All 6 Recharts visualizations are wrapped in `<ResponsiveContainer width="100%" height="100%">` inside fixed-height (`h-56` / `h-60` / `h-64` / `h-72`) containers.

| Chart Name & Location | Recharts Type | Purpose & Data Displayed | Axes, Legend & Tooltip | Visual Effectiveness & Improvement Opportunity |
| :--- | :--- | :--- | :--- | :--- |
| **Home Cash Flow** ([HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx#L251-L270)) | `BarChart` | Compares monthly `income` (`#059669`), `expenses` (`#4F46E5`), `repayments` (`#94A3B8`). | X: `month`; Y: `formatInrCompact`; Legend enabled; INR Tooltip. | Clean & readable. On 12-month CSVs, 36 bars slightly crowd narrow mobile widths without period zoom/slice. |
| **Home Category Breakdown** ([HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx#L277-L309)) | `PieChart` (Donut) | Expense distribution across categories (`innerRadius=52`, `outerRadius=84`) + top-6 list. | No axes; side custom color dot legend; INR Tooltip. | Very clear. Only lists top 6 in legend even if `category_spending` has >6 entries (`slice(0, 6)`). |
| **Chronos-Bolt Forecast** ([InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx#L315-L374)) | `ComposedChart` (`Area` + `Line`) | Plots historical income/expenses (solid), forecasted `p50` lines (dashed), and `p10–p90` net cash-flow uncertainty range (`#C7D2FE`). | X: `month`; Y: `formatInrCompact`; Legend enabled; Range Tooltip (`p10 – p90`). | High clarity distinguishing historical vs. forecast vs. uncertainty. Minor gap: uncertainty band covers only `cashflow_range`, not optional income/expense `p10–p90` toggles. |
| **Insights Cash Flow Bar** ([InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx#L451-L465)) | `BarChart` | Full monthly Income vs. Expenses & Repayments bar chart. | Identical series/config to Home BarChart. | Exact duplicate of Home's Cash Flow chart without adding extra category/drilldown context. |
| **Insights Category Donut** ([InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx#L477-L511)) | `PieChart` (Donut) | Full-tab category expense donut + top-6 breakdown list. | Side custom legend (`slice(0, 6)`); INR Tooltip. | Duplicate of Home's Categories chart; could show percentage shares or month-over-month delta on Insights. |
| **1Y / 10Y Compounding** ([InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx#L596-L625)) | `LineChart` | Plots 10-year `estimated_nominal_value`, `estimated_real_value`, and `total_contributed`. | X: `Yr {year}`; Y: `formatInrCompact`; Legend enabled; `Year N` Tooltip. | Clear separation via color (`#4F46E5`, `#059669`) and dashed principal baseline (`#94A3B8`). |

---

## 15. User Journey and Interaction Mapping

1. **Open Dashboard (`App.tsx`):** `getStatus()` runs; in Demo Mode (`demo_mode: true`), `Home` loads immediately with fictional Sharma Family data. Otherwise checks Supabase JWT and shows Sign In/Up if unauthenticated.
2. **Check Overview (`HomeTab`):** Reads 4 horizontal KPI cards, toggles Cash Flow/Categories chart, reads Household Financial Insight, checks Recent Transactions / Bills tabs.
3. **Upload / Switch Datasets (`AnalysisSessionBar` + `CsvUploadModal`):** Clicks `Add / Upload Financial Data` → `Option 2 — Upload CSV` → uploads file → inspects mapping → runs preprocessing → reviews counts (`Valid`, `Needs Review`, `Quarantined`) → `Confirm Cleaned Data & Run Analysis` → dashboard & Ask AI switch cleanly to CSV context.
4. **Navigate to Money (`MoneyTab`):** Switches sub-tab pill (`Transactions`, `Bills`, `Loans`, `IOUs`), adds/edits/filters entries, marks bills paid / loans closed / IOUs settled, or deletes via `ConfirmDialog`.
5. **Manage Goals (`GoalsTab`):** Creates/edits goal, enters custom INR contribution (`Add Contribution`) updating progress immediately, or runs `Compare Options` for Save-First vs EMI math.
6. **Explore Save & Benefits (`SaveBenefitsTab`):** Reads spending prompts, compares savings containers, enters optional state/income/demographic criteria, clicks `Check Criteria`, opens official government links.
7. **Explore Investments (`InvestmentsTab`):** Adjusts 3 filter dropdowns (`goal_horizon`, `risk_tolerance`, `liquidity_need`) auto-refreshing matched categories, tests compounding estimator.
8. **Review Insights & Forecasts (`InsightsTab`):** Reviews `StabilityCard`, chooses `3M`–`24M`, clicks `Generate Forecast` (Chronos-Bolt), edits 1Y/10Y scenario inputs, downloads `.md` report.
9. **Interact with Ask AI (`ChatDrawer`):** Opens drawer from header or `Home` quick prompt, sees active dataset badge, sends question to Gemini + verified Python tools, retries cleanly on transient errors without message duplication.

### Journey Friction Points Identified
- **Dual Dataset Confusion Risk on `Money`/`Goals`:** When a user activates an uploaded CSV dataset (`spendwise_ai_synthetic_5400.csv`), `Home`, `Insights`, and `ChatDrawer` reflect CSV numbers, whereas `MoneyTab` and `GoalsTab` still display and edit the **Manual Household Ledger** (`transactions`, `bills`, `loans`, `ious`, `goals`) without a contextual banner explaining that manual forms edit the manual ledger rather than the active CSV.
- **Extra Clicks in Mobile/Tablet Nav:** On screens `< 1024px`, BOTH a horizontal scrollable pill strip AND a hamburger `Menu` drawer (`mobileMenuOpen`) exist simultaneously for the exact same 6 tabs — redundant interaction controls.
- **Repeated Charts Across `Home` & `Insights`:** Both tabs display the exact same BarChart and PieChart (`monthly_series` and `category_spending`).

---

## 16. Responsive Design Analysis

| Breakpoint | Header & Navigation | Grid & Card Behavior | Horizontal Strips & Tables | Verified Issues / Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop (`>= 1280px` / `xl`)** | Single-row header (`max-w-7xl`), 6 segmented tabs centered, `Ask AI` + `Profile` visible. | 4 KPIs sit in row cleanly; Home Snapshot (`7/12`) + AI (`5/12`); Money/Goals (`1/3` form + `2/3` list). | `HorizontalScrollStrip` fits all 4 KPIs; 6 feature cards scroll smoothly with `<`/`>` arrow buttons. | Verified `0` console/network failures at `1280x800`. |
| **Laptop (`1024px` / `lg`)** | `lg:flex` shows centered segmented tabs; tight horizontal fit between brand, 6 tabs, `Ask AI`, and Profile name. | Multi-column `lg:` grids activate cleanly. | Feature cards show ~3.2 cards + right scroll arrow. | On ~`1024px` exact, long profile display names (`Ananya Sharma (Demo)`) + `Save & Benefits` can crowd the header center pill bar. |
| **Tablet (`640px`–`1023px` / `sm`–`md`)** | Centered nav hides; secondary **horizontal scrollable pill bar** appears under header + hamburger menu button still shown. | `sm:grid-cols-2` activates on pie legend, scenarios, criteria; charts stack 1-column until `lg`. | Touch + desktop `<`/`>` arrows active (`md:inline-flex`). Tables wrap in `overflow-x-auto`. | Redundant hamburger drawer duplicates the always-visible horizontal pill strip below the header. |
| **Mobile (`390px` / `< 640px`)** | Brand label (`Indian Household Finance`), icon-only `Ask AI` button, icon-only Profile button, Hamburger button, plus horizontal pill nav strip (`Save & Benefits`, `Investments`, `Insights` scroll smoothly). | Single-column vertical stack; inputs full-width; `ChatDrawer` fills `100%` width (`max-w-xl`). | Contained `overflow-x-auto` card strips (`html`/`body`/`main` measured `374.67px <= 390px` with zero horizontal page scroll). `AnalysisSessionBar` badges wrap cleanly onto 2 lines. | On `390px`, `HomeTab` hero title wraps onto 3 lines when showing long CSV filenames (`Sharma Family Household — spendwise_ai_synthetic_5400.csv`). Left-hand forms in `Money`/`Goals` stack **above** the transaction/goal lists, pushing existing records below the fold on mobile. |

---

## 17. UI/UX Problems Identified

| # | Current Implementation | Why It Is a UX Problem | Affected Component(s) | Suggested Improvement | Expected Benefit | Priority |
| :-: | :--- | :--- | :--- | :--- | :--- | :---: |
| **1** | Un-updated palette (`#0B1F3A`, `#0F7A55`, `#DCE3EE`, `#F7F9FC`, `#B91C1C`) & outdated `tailwind.config.cjs` aliases | Creates a visible split between the Indigo/Emerald/Slate main dashboard and old Navy/Green modals (`Upload CSV`, `Family Profile & Settings`, Markdown links/code blocks). | [CsvUploadModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/CsvUploadModal.tsx), [ProfileSettingsModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/ProfileSettingsModal.tsx), [SafeMarkdown.tsx](file:///d:/SpendWise-AI/frontend/src/components/SafeMarkdown.tsx), [tailwind.config.cjs](file:///d:/SpendWise-AI/frontend/tailwind.config.cjs) | Migrate modal/markdown classes and `tailwind.config.cjs` tokens to the unified `#F5F7FB` / `#0F172A` / `#4F46E5` / `#059669` / `#E2E8F0` / `#DC2626` palette. | Seamless, single-product visual consistency across every modal and AI reply. | **High** |
| **2** | When a CSV session is active, `MoneyTab` and `GoalsTab` still display & mutate the Manual Ledger with no contextual notice | Users viewing `spendwise_ai_synthetic_5400.csv` on Home/Insights may wonder why `Money` shows `9` manual transactions or `Goals` shows `₹6,00,000` instead of CSV values, or accidentally edit manual data expecting CSV updates. | [MoneyTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/MoneyTab.tsx), [GoalsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/GoalsTab.tsx) | Add a slim contextual banner at top of `Money` / `Goals` when `data_source === 'csv_upload'` with a 1-click `Switch to Manual Household Ledger` action. | Prevents mental-model confusion between CSV snapshots and live manual CRUD. | **High** |
| **3** | Mobile header shows **both** the horizontal scrollable tab strip and a hamburger menu (`mobileMenuOpen`) rendering the exact same 6 tabs | Redundant navigation controls clutter mobile headers and create two places where users look for navigation. | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx#L492-L544) | Remove the redundant hamburger grid drawer on `< lg` and rely on the always-accessible horizontal scrollable tab strip (or consolidate `Ask AI` + `Profile` cleanly). | Cleaner header, less code, single consistent mobile navigation pattern. | **Medium** |
| **4** | `MoneyTab` & `GoalsTab` put creation `<form>` first in DOM (`lg:grid-cols-3`), pushing lists below the fold on mobile (`< 1024px`) | Mobile users opening `Money` or `Goals` to check a bill, EMI, or goal balance must scroll past 8–10 form fields before seeing their records. | [MoneyTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/MoneyTab.tsx), [GoalsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/GoalsTab.tsx) | Use an expandable `+ Add Entry` drawer/accordion on mobile or `order-2 lg:order-1` on forms so existing transactions/goals appear immediately at top on small screens. | Immediate visibility of live household records on mobile. | **Medium** |
| **5** | `HomeTab` & `InsightsTab` render identical Recharts `BarChart` and `PieChart` instances with no deep differentiation | Visiting `Insights` repeats the same two charts already seen on `Home`, reducing the distinctiveness of `Insights`. | [HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx), [InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx) | Keep `Home` charts summary-oriented (e.g., last 6 months / toggle) and upgrade `Insights` charts with Essential vs. Discretionary stacked comparison or full category table + percentages. | Stronger analytical depth in `Insights` and less visual repetition. | **Medium** |
| **6** | Dropdown/menu accessibility gaps: `profileMenuOpen` lacks outside-click/Escape dismissal; custom buttons in `SaveBenefitsTab` (`Sample Demo Data` pill still shown despite removal on Home) | Clicking outside the Profile dropdown does not close it; `ESC` does not close modals/drawer uniformly; `Sample Demo Data` badge remains inconsistent with Home. | [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx), [ChatDrawer.tsx](file:///d:/SpendWise-AI/frontend/src/components/ChatDrawer.tsx), [SaveBenefitsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/SaveBenefitsTab.tsx#L77-L81) | Add `Escape` key + outside-click listeners to dropdown/modals/drawer, and align `SaveBenefitsTab` badge visibility with Home. | Better keyboard accessibility, polish, and consistency. | **Medium** |
| **7** | `Inter` font declared in CSS without loading a webfont (`index.html`), plus single `1,018.85 kB` JS bundle chunk (Recharts + Supabase bundled eagerly) | Renders system fallback (`Segoe UI` on Windows) rather than `Inter`; initial JS bundle triggers Vite's `> 500 kB` chunk warning. | [index.html](file:///d:/SpendWise-AI/frontend/index.html), [index.css](file:///d:/SpendWise-AI/frontend/src/index.css), [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx) | Optionally lazy-load `InsightsTab` / `CsvUploadModal` via `React.lazy` and decide whether to bundle `@fontsource/inter` or align font stack intentionally. | Faster initial page load and crisp typography across OSes. | **Low** |
| **8** | `Home` `Categories` & `Insights` category legends truncate at 6 items (`slice(0, 6)`) while PieChart plots all categories; Chronos forecast shows `p10–p90` band only for `cashflow` | Users with >6 spending categories see slices in the donut chart with no legend label; forecast users cannot toggle `p10–p90` band onto income or expenses. | [HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx#L296), [InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx#L328-L335) | Group minor slices beyond top 5 into `Other` or show full scrollable legend; add metric pill (`Cash Flow` / `Income` / `Expenses`) on Chronos uncertainty area. | Complete chart-to-legend accuracy and richer forecast inspection. | **Low** |

---

## 18. Recommended Improvements

1. **Unify Theme Tokens in Tailwind Config & Legacy Modals:** Sync `tailwind.config.cjs` (`canvas`, `ink`, `indigoAccent`, `emeraldAccent`, `borderSubtle`) and restyle `CsvUploadModal`, `ProfileSettingsModal`, and `SafeMarkdown` so 100% of surfaces, links, badges, and tables share the exact same design system.
2. **Workspace Mode Guardrails:** Show a concise context strip on `Money` and `Goals` whenever `activeSession.data_source === 'csv_upload'`, clarifying `"You are currently viewing uploaded CSV analytics on Home & Insights. Entries edited below update your Manual Household Ledger."` with a 1-click switch button.
3. **Mobile-First Form Ergonomics:** Collapse or reorder left-hand creation forms below lists (with a sticky/top `+ Add` toggle button) on `< 1024px` viewports, and remove the duplicate hamburger menu drawer in `App.tsx`.
4. **Richer `Insights` Visualizations:** Replace identical Bar/Donut duplication with an **Essential vs. Discretionary Stacked Monthly Trend** chart (leveraging `unifiedAnalysis.monthly_trends`) and allow switching the `p10–p90` uncertainty band in Chronos-Bolt across `Cash Flow`, `Income`, and `Expenses`.
5. **Keyboard & Focus Polish:** Add `Escape`-to-close and backdrop click-to-close on `ChatDrawer`, `ProfileSettingsModal`, `CsvUploadModal`, `ConfirmDialog`, and the Profile dropdown menu, plus trap or restore focus neatly.
6. **Code Splitting:** Use `React.lazy` + `<Suspense>` for `InsightsTab` (heaviest Recharts + forecasting logic) and `CsvUploadModal` to shrink the initial bundle size below `500 kB`.

---

## 19. Redesign Priority Roadmap

| Phase | Focus Area | Concrete Deliverables | Expected Impact |
| :--- | :--- | :--- | :--- |
| **Phase A (Quick Wins)** | **Token & Modal Parity + Accessibility** | Restyle `CsvUploadModal`, `ProfileSettingsModal`, `SafeMarkdown`; sync `tailwind.config.cjs`; remove duplicate mobile hamburger menu; add `Escape` / outside-click close; remove mismatched `Sample Demo Data` pill in `SaveBenefitsTab`. | Eliminates visual inconsistency and navigation redundancy in < 1 day. |
| **Phase B (Core UX)** | **Context Clarity & Mobile Order** | Add CSV-active banner + switch action on `MoneyTab` / `GoalsTab`; reorder/collapse creation forms on `< lg` screens so existing records load above the fold; handle long CSV filenames gracefully in `HomeTab` hero. | Fixes dataset-context confusion and mobile scrolling ergonomics. |
| **Phase C (Analytics)** | **Chart Differentiation & Forecast Controls** | Upgrade `InsightsTab` category & trend visualizations (`Essential` vs `Discretionary` monthly breakdown, complete legend, metric toggle for Chronos `p10–p90` uncertainty area). | Elevates `Insights` beyond `Home` chart duplication. |
| **Phase D (Performance)** | **Bundle Optimization & Typography** | Code-split `InsightsTab` & `CsvUploadModal` via `React.lazy`; evaluate local `@fontsource/inter` vs system sans stack. | Resolves Vite `> 500 kB` bundle warning and stabilizes font rendering. |

---

## 20. Important Frontend File References

- **Build & Styling:**
  - [index.html](file:///d:/SpendWise-AI/frontend/index.html)
  - [package.json](file:///d:/SpendWise-AI/frontend/package.json)
  - [tailwind.config.cjs](file:///d:/SpendWise-AI/frontend/tailwind.config.cjs)
  - [vite.config.ts](file:///d:/SpendWise-AI/frontend/vite.config.ts)
  - [index.css](file:///d:/SpendWise-AI/frontend/src/index.css)
- **Core App, Auth, API & Types:**
  - [main.tsx](file:///d:/SpendWise-AI/frontend/src/main.tsx)
  - [App.tsx](file:///d:/SpendWise-AI/frontend/src/App.tsx)
  - [api.ts](file:///d:/SpendWise-AI/frontend/src/lib/api.ts)
  - [supabase.ts](file:///d:/SpendWise-AI/frontend/src/lib/supabase.ts)
  - [format.ts](file:///d:/SpendWise-AI/frontend/src/lib/format.ts)
  - [finance.ts](file:///d:/SpendWise-AI/frontend/src/types/finance.ts)
- **Main Dashboard Tabs (`6`):**
  - [HomeTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/HomeTab.tsx)
  - [MoneyTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/MoneyTab.tsx)
  - [GoalsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/GoalsTab.tsx)
  - [SaveBenefitsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/SaveBenefitsTab.tsx)
  - [InvestmentsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InvestmentsTab.tsx)
  - [InsightsTab.tsx](file:///d:/SpendWise-AI/frontend/src/components/InsightsTab.tsx)
- **Modals, AI & Reusable UI Components:**
  - [ChatDrawer.tsx](file:///d:/SpendWise-AI/frontend/src/components/ChatDrawer.tsx)
  - [SafeMarkdown.tsx](file:///d:/SpendWise-AI/frontend/src/components/SafeMarkdown.tsx)
  - [AnalysisSessionBar.tsx](file:///d:/SpendWise-AI/frontend/src/components/AnalysisSessionBar.tsx)
  - [CsvUploadModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/CsvUploadModal.tsx)
  - [ProfileSettingsModal.tsx](file:///d:/SpendWise-AI/frontend/src/components/ProfileSettingsModal.tsx)
  - [StabilityCard.tsx](file:///d:/SpendWise-AI/frontend/src/components/StabilityCard.tsx)
  - [HorizontalScrollStrip.tsx](file:///d:/SpendWise-AI/frontend/src/components/HorizontalScrollStrip.tsx)
  - [ConfirmDialog.tsx](file:///d:/SpendWise-AI/frontend/src/components/ConfirmDialog.tsx)
