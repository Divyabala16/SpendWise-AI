# SpendWise AI — AI Architecture (`backend/app/ai_models` & Gemini Integration)

SpendWise AI combines two AI models alongside its deterministic Python financial calculator ([finance_calc.py](file:///D:/SpendWise-AI/backend/app/services/finance_calc.py)):

---

## 1. Model Roles & Responsibilities

| Component | Model / Variant | License | Responsibility |
| :--- | :--- | :--- | :--- |
| **Chronos-Bolt Small** | `amazon/chronos-bolt-small` (48M params) | Apache-2.0 | Zero-shot probabilistic 12-month time-series forecasting (`p10`, `p50` median, `p90` intervals) for household income, expenses, savings, and cash flow. |
| **Gemini AI** | `gemini-3.5-flash-lite` / configured Gemini model (`google-genai`) | Google API Terms | Conversational financial assistance and plain-language explanation of deterministic calculations and Chronos-Bolt forecasts (never fabricates or overrides model numbers). |
| **Deterministic Engine** | `finance_calc.py` | Project License | Source of truth for household cash flow, goal plans, EMI, affordability, and resilience ratios. |

---

## 2. Architecture

```text
backend/app/ai_models/
├── base_model.py                    # BaseAIModel (thread-safe lazy loading), hardware & RAM checks
├── model_manager.py                 # AIModelManager singleton (no eager heavy loading at startup)
├── schemas.py                       # Pydantic v2 request/response contracts
└── forecasting/
    ├── chronos_model.py             # Amazon Chronos-Bolt Small pipeline adapter
    └── forecasting_service.py       # Authorized transaction aggregation + 12m forecast + 5y scenario
```

### Design Guarantees
- **Lazy Loading**: Models load on first inference call rather than blocking FastAPI startup.
- **Privacy & Access Control**: `ForecastingService` queries `SpendWiseRepository` only after `assert_household_access` succeeds, and excludes private (`is_private = True`) and unshared (`share_with_household = False`) transactions.
- **No Fabricated History**: If a household has `0` months of recorded transactions, `/ai-models/forecast` returns `status: "insufficient_data"` without inventing synthetic months.

---

## 3. Dependencies & Installation

Added to [backend/requirements.txt](file:///D:/SpendWise-AI/backend/requirements.txt):
- `torch>=2.5.0` (CPU wheel recommended on CPU-only machines)
- `chronos-forecasting>=2.0.0`
- `transformers>=4.46.0`
- `pandas>=2.2.0`
- `numpy>=1.26.0`

Install CPU-only dependencies without caching huge CUDA wheels:
```powershell
cd D:\SpendWise-AI\backend
.\.venv\Scripts\python.exe -m pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt
```

### Model Weight Downloads
Weights are downloaded lazily on first inference into `AI_MODEL_CACHE_DIR` (defaults to `D:\SpendWise-AI\backend\.model_cache`, which is gitignored):
- `amazon/chronos-bolt-small` (~190 MB) — public Hugging Face repo.

---

## 4. Environment Configuration

Optional settings in `backend/.env` (documented in [backend/.env.example](file:///D:/SpendWise-AI/backend/.env.example)):

```ini
CHRONOS_MODEL_ID=amazon/chronos-bolt-small
AI_MODEL_CACHE_DIR=
```

---

## 5. API Endpoints

All endpoints require Bearer authentication (`get_current_user`). Household-scoped requests enforce `assert_household_access`.

- **`GET /api/v1/ai-models/status`**: Returns detected CPU/RAM/GPU hardware profile, cache path, `gemini_configured`, and lazy-load/availability status.
- **`POST /api/v1/ai-models/forecast`**:
  - Request: `{ household_id, horizon_months (1-24, default 12), include_five_year_projection, assumed_annual_return_pct, assumed_inflation_pct, annual_step_up_pct, explain_with_gemini }`
  - Response: Historical monthly series + 12-month Chronos-Bolt forecasts (`median`, `lower_p10`, `upper_p90`) for `income`, `expenses`, `savings`, and `cashflow`, transparent 5-year compounding scenario, `data_warnings`, and optional Gemini explanation.

---

## 6. Hardware Requirements & Limitations

| Model | CPU RAM Needed | GPU VRAM (Optional) | Verified Local Status (16.85 GB CPU-only host) |
| :--- | :--- | :--- | :--- |
| **Chronos-Bolt Small** | ~0.5 GB | Optional (~0.3 GB) | **Runs on CPU** cleanly. |

### Additional Model Limitations
1. **Short Household Histories**: Households with fewer than 6 months of transactions receive wider Chronos-Bolt uncertainty bands and explicit `data_warnings`.
2. **Regulatory Boundary**: Neither Chronos-Bolt Small nor Gemini AI provides personalized buy/sell investment advice. Users seeking securities advice are directed to a SEBI-registered Investment Adviser.

---

## 7. Testing Instructions

- **Fast Unit & API Security Tests (mocked model inference, offline)**:
  ```powershell
  cd D:\SpendWise-AI\backend
  .\.venv\Scripts\pytest.exe -v --ignore=tests/test_ai_models_real_inference.py
  ```
- **Real Pretrained CPU Inference Tests (downloads `amazon/chronos-bolt-small` into `backend/.model_cache`)**:
  ```powershell
  cd D:\SpendWise-AI\backend
  .\.venv\Scripts\pytest.exe -v tests/test_ai_models_real_inference.py
  ```
