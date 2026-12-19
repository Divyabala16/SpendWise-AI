# SpendWise AI — Financial Chatbot Rulebook Architecture (v1.0)

SpendWise AI's floating financial assistant uses a **Rulebook First + Gemini Fallback** decision architecture built directly from [`SpendWise_AI_Financial_Chatbot_Rulebook.pdf`](../backend/resources/rulebooks/SpendWise_AI_Financial_Chatbot_Rulebook.pdf).

## Resource Files
- Approved specification PDF: `backend/resources/rulebooks/SpendWise_AI_Financial_Chatbot_Rulebook.pdf`
- Structured rulebook definition: `backend/resources/rulebooks/rulebook_v1.json`
- Config loader & validator: `backend/app/services/rulebook_config.py`
- Decision engine: `backend/app/services/rulebook_service.py`

If the PDF or structured JSON configuration is missing or unreadable, `load_rulebook_config()` raises `RulebookUnavailableError` and `ChatService` returns a safe configuration notice (`decision_code = "RULEBOOK_UNAVAILABLE"`) instead of pretending rulebook verification succeeded.

## Decision Priority Order
1. **Priority 1 — Safety, Privacy & Access (`PROTECT` / Decision `F`)**:
   - Blocks Aadhaar, PAN, OTP, UPI PIN, card details, passwords, and bearer tokens before external transmission.
   - Blocks unauthorized cross-household or private member transaction requests.
   - Triggers immediate fraud/scam alerts (`R12`, citing RBI Sachet and Helpline 1930) and refuses guaranteed-return / speculative stock-tip prompts (`R15`, citing SEBI Investor Education and SEBI-registered Investment Advisers).
2. **Priority 2 — Situation & Input Extraction (`R01`–`R15`)**:
   - Classifies natural-language household queries across all 15 rules and extracts numeric parameters (INR amounts, loan rate/tenure, forecast horizon) safely.
3. **Priority 3 — Exact Rule Match (`A: RULEBOOK` / `ASK` `R14`)**:
   - Executes deterministic SpendWise financial calculations (`finance_calc.py`, `analysis.py`, `unified_analysis.py`, and Chronos-Bolt forecasting for `R10`) without calling Gemini unnecessarily.
   - Uses `R14` (`ASK`) when required inputs (such as purchase price in `R11`, loan terms in `R06`, or new goal details in `R07`) are missing.
   - `R03` spending comparisons use configurable `Settings.high_spending_increase_pct` (default `20.0%`) and `Settings.high_spending_min_delta_inr` (`1000.0`), stating honestly when `< 2` months of category history exist.
   - `R05` explains emergency funds cleanly without assuming the user holds zero unrecorded external bank savings.
4. **Priority 4 — Partial Match Hybrid (`B: PARTIAL`)**:
   - Combines deterministic household rulebook results with Gemini tool-grounded reasoning for hybrid questions.
5. **Priority 5 — Privacy-Filtered Gemini Fallback (`C`) & Live Info Search (`D` / `E`)**:
   - Topics outside `R01`–`R12`/`R14`–`R15` (`R13`, e.g., municipal bonds) fall back to Gemini under strict `Decision F` privacy scrubbing.
   - Queries requiring current/live interest rates, NAVs, or policy notifications use Google Search grounding (`Decision D`) only when `ENABLE_GOOGLE_SEARCH_GROUNDING=true` and grounded metadata is verified; otherwise they honestly disclose live search unavailability (`Decision E`) and cite official portals (`myScheme`, `RBI`, `SEBI`, `India Post`).
6. **Proactive Financial Discovery**:
   - Returns deduplicated beginner-friendly follow-up prompts aligned with Opportunities 1–6.
