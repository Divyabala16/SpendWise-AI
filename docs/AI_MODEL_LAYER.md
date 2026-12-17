# SpendWise AI — AI Model Layer (`backend/app/ai_models`)

The AI Model Layer extends SpendWise AI with three specialized pretrained open-source models alongside **Gemini 2.5 Flash** and the deterministic Python financial calculator ([finance_calc.py](file:///D:/SpendWise-AI/backend/app/services/finance_calc.py)).

---

## 1. Model Roles & Responsibilities

| Component | Model / Variant | License | Responsibility |
| :--- | :--- | :--- | :--- |
| **Chronos-Bolt** | `amazon/chronos-bolt-small` (48M params) | Apache-2.0 | Zero-shot probabilistic 12-month time-series forecasting (`p10`, `p50` median, `p90` intervals) on real aggregated monthly household income, expenses, savings, and cash flow. |
| **FinBERT** | `ProsusAI/finbert` (BERT-base, 110M params) | CC-BY-NC-SA-4.0 | Financial sentiment classification (`positive`, `negative`, `neutral`) with confidence scores on financial news, reports, and text. Never used for numerical forecasting. |
| **FinGPT** | `FinGPT/fingpt-mt_llama2-7b_lora` over `meta-llama/Llama-2-7b-chat-hf` | MIT (LoRA) + Meta Llama 2 Community License (gated base) | Financial language understanding, information extraction, headline classification, and analysis via `Instruction/Input/Answer` prompts when hardware + license access are available. |
| **Gemini 2.5 Flash** | `gemini-2.5-flash` (`google-genai`) | Google API Terms | Conversational assistant and plain-language explanation of deterministic calculations, Chronos-Bolt forecasts, and NLP outputs (never fabricates or overrides model numbers). |
| **Deterministic Engine** | `finance_calc.py` | Project License | Source of truth for household cash flow, goal plans, EMI, affordability, and resilience ratios. |

---

## 2. Architecture

```text
backend/app/ai_models/
├── base_model.py                    # BaseAIModel (thread-safe lazy loading), hardware & RAM checks
├── model_manager.py                 # AIModelManager singleton (no eager heavy loading at startup)
├── schemas.py                       # Pydantic v2 request/response contracts
├── forecasting/
│   ├── chronos_model.py             # Amazon Chronos-Bolt pipeline adapter
│   └── forecasting_service.py       # Authorized transaction aggregation + 12m forecast + 5y scenario
└── financial_nlp/
    ├── finbert_model.py             # ProsusAI/finbert sentiment classifier adapter
    ├── fingpt_model.py              # FinGPT PEFT LoRA adapter + hardware/HF_TOKEN gate
    └── nlp_service.py               # FinBERT + FinGPT + optional Gemini explanation orchestrator
```

### Design Guarantees
- **Lazy Loading**: Models load on first inference call rather than blocking FastAPI startup.
- **Privacy & Access Control**: `ForecastingService` queries `SpendWiseRepository` only after `assert_household_access` succeeds, and excludes private (`is_private = True`) and unshared (`share_with_household = False`) transactions.
- **No Fabricated History**: If a household has `0` months of recorded transactions, `/ai-models/forecast` returns `status: "insufficient_data"` without inventing synthetic months.
- **No Fake FinGPT Outputs**: When hardware or gated `HF_TOKEN` requirements are not met, `FinGPTModel` returns `status: "model_unavailable"` with the exact hardware/token diagnostic message.

---

## 3. Dependencies & Installation

Added to [backend/requirements.txt](file:///D:/SpendWise-AI/backend/requirements.txt):
- `torch>=2.5.0` (CPU wheel recommended on CPU-only machines)
- `chronos-forecasting>=2.0.0`
- `transformers>=4.46.0`
- `peft>=0.13.0`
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
- `ProsusAI/finbert` (~438 MB) — public Hugging Face repo.
- `FinGPT/fingpt-mt_llama2-7b_lora` (~17 MB LoRA) + `meta-llama/Llama-2-7b-chat-hf` (~13.5 GB FP16) — requires Meta Llama 2 license approval on Hugging Face and `HF_TOKEN`.

---

## 4. Environment Configuration

Optional settings in `backend/.env` (documented in [backend/.env.example](file:///D:/SpendWise-AI/backend/.env.example)):

```ini
CHRONOS_MODEL_ID=amazon/chronos-bolt-small
FINBERT_MODEL_ID=ProsusAI/finbert
FINGPT_MODEL_ID=FinGPT/fingpt-mt_llama2-7b_lora
FINGPT_BASE_MODEL_ID=meta-llama/Llama-2-7b-chat-hf
ENABLE_FINGPT_LOCAL=false
HF_TOKEN=
AI_MODEL_CACHE_DIR=
```

---

## 5. API Endpoints

All endpoints require Bearer authentication (`get_current_user`). Household-scoped requests enforce `assert_household_access`.

- **`GET /api/v1/ai-models/status`**: Returns detected CPU/RAM/GPU hardware profile, cache path, `gemini_configured`, and lazy-load/availability status for `chronos_bolt`, `finbert`, and `fingpt`.
- **`POST /api/v1/ai-models/forecast`**:
  - Request: `{ household_id, horizon_months (1-24, default 12), include_five_year_projection, assumed_annual_return_pct, assumed_inflation_pct, annual_step_up_pct, explain_with_gemini }`
  - Response: Historical monthly series + 12-month Chronos-Bolt forecasts (`median`, `lower_p10`, `upper_p90`) for `income`, `expenses`, `savings`, and `cashflow`, transparent 5-year compounding scenario, `data_warnings`, and optional Gemini explanation.
- **`POST /api/v1/ai-models/sentiment`**:
  - Request: `{ text, household_id? }`
  - Response: FinBERT `label` (`positive`/`negative`/`neutral`), `confidence`, and `scores`.
- **`POST /api/v1/ai-models/financial-analysis`**:
  - Request: `{ text, task, household_id?, include_finbert, explain_with_gemini }`
  - Response: Combined FinBERT sentiment, FinGPT analysis (or explicit `model_unavailable` hardware/access status), and optional Gemini explanation.

---

## 6. Hardware Requirements & Verified Limitations

| Model | CPU RAM Needed | GPU VRAM (Optional) | Verified Local Status (16.85 GB CPU-only host) |
| :--- | :--- | :--- | :--- |
| **Chronos-Bolt Small** | ~0.5 GB | Optional (~0.3 GB) | **Runs on CPU** cleanly. |
| **FinBERT** | ~0.6 GB | Optional (~0.5 GB) | **Runs on CPU** cleanly. |
| **FinGPT (Llama-2-7B + LoRA)** | >= 14 GB free RAM (FP16 CPU) | >= 6–8 GB VRAM (4-bit) / 14–16 GB (FP16) | **Gated & Hardware-Limited**: Requires NVIDIA GPU (>= 6 GB VRAM) or >= 14 GB free RAM + `HF_TOKEN` + `ENABLE_FINGPT_LOCAL=true`. |

### Additional Model Limitations
1. **Short Household Histories**: Households with fewer than 6 months of transactions receive wider Chronos-Bolt uncertainty bands and explicit `data_warnings`.
2. **FinGPT Task Scope**: `FinGPT/fingpt-mt_llama2-7b_lora` is trained for sentiment, headline classification, named-entity/relation extraction, and financial Q&A—not long-document summarization.
3. **Regulatory Boundary**: None of the models provide personalized buy/sell investment advice. Users seeking securities advice are directed to a SEBI-registered Investment Adviser.

---

## 7. Testing Instructions

- **Fast Unit & API Security Tests (mocked model inference, offline)**:
  ```powershell
  cd D:\SpendWise-AI\backend
  .\.venv\Scripts\pytest.exe -v --ignore=tests/test_ai_models_real_inference.py
  ```
- **Real Pretrained CPU Inference Tests (downloads `amazon/chronos-bolt-small` & `ProsusAI/finbert` into `backend/.model_cache`)**:
  ```powershell
  cd D:\SpendWise-AI\backend
  .\.venv\Scripts\pytest.exe -v tests/test_ai_models_real_inference.py
  ```
