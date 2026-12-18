import type {
  AffordabilityResponse,
  AIModelsStatus,
  AnalysisSessionComparisonResponse,
  AnalysisSessionSummary,
  AnalysisType,
  Bill,
  ChatResponse,
  CsvUploadResponse,
  EmiResponse,
  Goal,
  Household,
  HouseholdMember,
  HouseholdSummary,
  InvestmentsResponse,
  Iou,
  Loan,
  PreprocessingReviewResponse,
  Profile,
  ProjectionResponse,
  SaveAndBenefitsResponse,
  ServiceStatus,
  Transaction,
  UnifiedAnalysisResponse,
  UserContext,
} from '../types/finance';

export function normalizeApiBaseUrl(raw?: string): string {
  const trimmed = (raw || 'http://127.0.0.1:8000/api/v1').trim().replace(/\/+$/, '');
  if (!trimmed) {
    return 'http://127.0.0.1:8000/api/v1';
  }
  return trimmed.endsWith('/api/v1') ? trimmed : `${trimmed}/api/v1`;
}

const API_BASE = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL as string | undefined);

let authTokenGetter: () => Promise<string | null> = async () => null;
let authRefreshHandler: (() => Promise<string | null>) | null = null;
let unauthorizedHandler: (() => void | Promise<void>) | null = null;

export function setAuthTokenGetter(getter: () => Promise<string | null>) {
  authTokenGetter = getter;
}

export function setAuthRefreshHandler(handler: (() => Promise<string | null>) | null) {
  authRefreshHandler = handler;
}

export function setUnauthorizedHandler(handler: (() => void | Promise<void>) | null) {
  unauthorizedHandler = handler;
}

interface AuthFetchOptions extends RequestInit {
  skipAuth?: boolean;
  timeoutMs?: number;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Request timed out while waiting for the SpendWise AI backend. Please retry.');
    }
    if (!url.endsWith('/status')) {
      try {
        const probeController = new AbortController();
        const probeTimer = window.setTimeout(() => probeController.abort(), 3000);
        try {
          const probe = await fetch(`${API_BASE}/status`, { signal: probeController.signal });
          if (probe.ok) {
            throw new Error(
              `The SpendWise AI backend is running (${API_BASE}), but this request was dropped or blocked by CORS/server error (check FastAPI logs or stop any older duplicate uvicorn process on port 8000).`
            );
          }
        } finally {
          window.clearTimeout(probeTimer);
        }
      } catch (probeErr) {
        if (probeErr instanceof Error && probeErr.message.startsWith('The SpendWise AI backend is running')) {
          throw probeErr;
        }
      }
    }
    throw new Error(
      `Unable to reach the SpendWise AI backend (${API_BASE}). Confirm the FastAPI server is running and retry.`
    );
  } finally {
    window.clearTimeout(timer);
  }
}

async function authFetch(path: string, init: AuthFetchOptions = {}): Promise<Response> {
  const { skipAuth = false, timeoutMs = 90000, ...fetchInit } = init;
  const headers: Record<string, string> = {
    ...(fetchInit.headers as Record<string, string> | undefined),
  };

  if (!skipAuth) {
    const token = (await authTokenGetter())?.trim() || null;
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  let res = await fetchWithTimeout(`${API_BASE}${path}`, { ...fetchInit, headers }, timeoutMs);
  if (res.status === 401 && !skipAuth && authRefreshHandler) {
    const refreshedToken = (await authRefreshHandler())?.trim() || null;
    if (refreshedToken) {
      headers['Authorization'] = `Bearer ${refreshedToken}`;
      res = await fetchWithTimeout(`${API_BASE}${path}`, { ...fetchInit, headers }, timeoutMs);
    }
  }

  if (!res.ok) {
    if (res.status === 401 && !skipAuth && unauthorizedHandler) {
      await unauthorizedHandler();
    }
    let message =
      res.status === 401
        ? 'Authentication required. Please sign in to continue.'
        : `Request failed (${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.message) message = errBody.message;
    } catch {
      // ignore non-json error bodies
    }
    throw new Error(message);
  }
  return res;
}

async function apiFetch<T>(path: string, init: AuthFetchOptions = {}): Promise<T> {
  const res = await authFetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export const api = {
  getStatus: () => apiFetch<ServiceStatus>('/status', { skipAuth: true }),
  getAiModelsStatus: () => apiFetch<AIModelsStatus>('/ai-models/status'),
  getMe: () => apiFetch<UserContext>('/auth/me'),
  getProfile: () => apiFetch<Profile>('/profile'),
  updateProfile: (payload: Partial<Profile>) =>
    apiFetch<Profile>('/profile', { method: 'PATCH', body: JSON.stringify(payload) }),

  listHouseholds: () => apiFetch<Household[]>('/households'),
  createHousehold: (payload: { name: string; city?: string; state?: string; monthly_budget_target?: number }) =>
    apiFetch<Household>('/households', { method: 'POST', body: JSON.stringify(payload) }),
  updateHousehold: (householdId: string, payload: Partial<Household>) =>
    apiFetch<Household>(`/households/${householdId}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  addMember: (
    householdId: string,
    payload: Omit<HouseholdMember, 'id' | 'household_id' | 'user_id' | 'status'>
  ) =>
    apiFetch<HouseholdMember>(`/households/${householdId}/members`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMember: (householdId: string, memberId: string, payload: Partial<HouseholdMember>) =>
    apiFetch<HouseholdMember>(`/households/${householdId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteMember: (householdId: string, memberId: string) =>
    apiFetch<void>(`/households/${householdId}/members/${memberId}`, { method: 'DELETE' }),
  deleteAllHouseholdData: (householdId: string) =>
    apiFetch<void>(`/households/${householdId}/data`, { method: 'DELETE' }),

  getSummary: (householdId: string) => apiFetch<HouseholdSummary>(`/households/${householdId}/summary`),

  listTransactions: (householdId: string, params?: Record<string, string>) => {
    const qs = params ? new URLSearchParams(params).toString() : '';
    return apiFetch<Transaction[]>(`/households/${householdId}/transactions${qs ? `?${qs}` : ''}`);
  },
  createTransaction: (
    householdId: string,
    payload: Omit<Transaction, 'id' | 'household_id' | 'member_name' | 'is_demo' | 'included_in_household_totals'>
  ) =>
    apiFetch<Transaction>(`/households/${householdId}/transactions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateTransaction: (householdId: string, txId: string, payload: Partial<Transaction>) =>
    apiFetch<Transaction>(`/households/${householdId}/transactions/${txId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteTransaction: (householdId: string, txId: string) =>
    apiFetch<void>(`/households/${householdId}/transactions/${txId}`, { method: 'DELETE' }),

  listBills: (householdId: string) => apiFetch<Bill[]>(`/households/${householdId}/bills`),
  createBill: (householdId: string, payload: Omit<Bill, 'id' | 'household_id' | 'is_demo'>) =>
    apiFetch<Bill>(`/households/${householdId}/bills`, { method: 'POST', body: JSON.stringify(payload) }),
  updateBill: (householdId: string, billId: string, payload: Partial<Bill>) =>
    apiFetch<Bill>(`/households/${householdId}/bills/${billId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteBill: (householdId: string, billId: string) =>
    apiFetch<void>(`/households/${householdId}/bills/${billId}`, { method: 'DELETE' }),

  listLoans: (householdId: string) => apiFetch<Loan[]>(`/households/${householdId}/loans`),
  createLoan: (householdId: string, payload: Omit<Loan, 'id' | 'household_id' | 'is_demo'>) =>
    apiFetch<Loan>(`/households/${householdId}/loans`, { method: 'POST', body: JSON.stringify(payload) }),
  updateLoan: (householdId: string, loanId: string, payload: Partial<Loan>) =>
    apiFetch<Loan>(`/households/${householdId}/loans/${loanId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteLoan: (householdId: string, loanId: string) =>
    apiFetch<void>(`/households/${householdId}/loans/${loanId}`, { method: 'DELETE' }),

  listIous: (householdId: string) => apiFetch<Iou[]>(`/households/${householdId}/ious`),
  createIou: (householdId: string, payload: Omit<Iou, 'id' | 'household_id' | 'is_settled' | 'is_demo'>) =>
    apiFetch<Iou>(`/households/${householdId}/ious`, { method: 'POST', body: JSON.stringify(payload) }),
  updateIou: (householdId: string, iouId: string, payload: Partial<Iou>) =>
    apiFetch<Iou>(`/households/${householdId}/ious/${iouId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteIou: (householdId: string, iouId: string) =>
    apiFetch<void>(`/households/${householdId}/ious/${iouId}`, { method: 'DELETE' }),

  listGoals: (householdId: string) => apiFetch<Goal[]>(`/households/${householdId}/goals`),
  createGoal: (
    householdId: string,
    payload: {
      member_id?: string | null;
      title: string;
      category: string;
      target_amount: number;
      current_amount: number;
      target_date: string;
      priority: 'essential' | 'important' | 'aspirational';
    }
  ) => apiFetch<Goal>(`/households/${householdId}/goals`, { method: 'POST', body: JSON.stringify(payload) }),
  updateGoal: (householdId: string, goalId: string, payload: Partial<Goal>) =>
    apiFetch<Goal>(`/households/${householdId}/goals/${goalId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteGoal: (householdId: string, goalId: string) =>
    apiFetch<void>(`/households/${householdId}/goals/${goalId}`, { method: 'DELETE' }),
  addGoalContribution: (
    householdId: string,
    goalId: string,
    payload: { amount: number; member_id?: string | null; note?: string }
  ) =>
    apiFetch<Goal>(`/households/${householdId}/goals/${goalId}/contributions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  calculateAffordability: (
    householdId: string,
    payload: {
      item_name: string;
      purchase_price: number;
      upfront_cash_available: number;
      safety_buffer_months: number;
      planned_monthly_goal_contribution: number;
      loan_annual_interest_rate: number;
      loan_tenure_months: number;
    }
  ) =>
    apiFetch<AffordabilityResponse>(`/households/${householdId}/calculators/affordability`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  calculateEmi: (
    householdId: string,
    payload: {
      principal: number;
      annual_interest_rate: number;
      tenure_months: number;
      monthly_saving_capacity?: number;
    }
  ) =>
    apiFetch<EmiResponse>(`/households/${householdId}/calculators/emi`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  calculateProjections: (
    householdId: string,
    payload: {
      initial_savings: number;
      monthly_contribution: number;
      annual_contribution_step_up_pct: number;
      assumed_annual_return_pct: number;
      assumed_inflation_pct: number;
    }
  ) =>
    apiFetch<ProjectionResponse>(`/households/${householdId}/insights/projections`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSaveAndBenefits: (
    householdId: string,
    details?: {
      annual_household_income_inr?: number;
      has_girl_child_under_10?: boolean;
      has_senior_citizen_60_plus?: boolean;
      state_name?: string;
      has_ration_or_bpl_card?: boolean;
    }
  ) =>
    apiFetch<SaveAndBenefitsResponse>(`/households/${householdId}/save-and-benefits`, {
      method: 'POST',
      body: JSON.stringify(details || {}),
    }),

  getInvestments: (filters: { goal_horizon: string; risk_tolerance: string; liquidity_need: string }) => {
    const qs = new URLSearchParams(filters).toString();
    return apiFetch<InvestmentsResponse>(`/investments/comparisons?${qs}`);
  },

  sendChatMessage: (
    householdId: string,
    payload: { session_id?: string | null; analysis_session_id?: string | null; message: string }
  ) =>
    apiFetch<ChatResponse>(`/households/${householdId}/chat/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  uploadCsv: async (
    householdId: string,
    file: File,
    analysisType: AnalysisType = 'comprehensive'
  ): Promise<CsvUploadResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('analysis_type', analysisType);
    const res = await authFetch(`/households/${householdId}/csv/upload`, {
      method: 'POST',
      body: formData,
    });
    return (await res.json()) as CsvUploadResponse;
  },

  preprocessCsv: (
    householdId: string,
    sessionId: string,
    payload: {
      column_mapping: Record<string, string | null>;
      analysis_type: AnalysisType;
      assume_shared_if_unmapped: boolean;
    }
  ) =>
    apiFetch<PreprocessingReviewResponse>(`/households/${householdId}/csv/${sessionId}/preprocess`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  approveCsvSession: (
    householdId: string,
    sessionId: string,
    activate = true,
    includeForecast = true
  ) =>
    apiFetch<UnifiedAnalysisResponse>(
      `/households/${householdId}/analysis-sessions/${sessionId}/approve?activate=${activate}&include_forecast=${includeForecast}`,
      { method: 'POST' }
    ),

  listAnalysisSessions: (householdId: string) =>
    apiFetch<AnalysisSessionSummary[]>(`/households/${householdId}/analysis-sessions`),

  activateAnalysisSession: (householdId: string, sessionId: string) =>
    apiFetch<AnalysisSessionSummary>(
      `/households/${householdId}/analysis-sessions/${encodeURIComponent(sessionId)}/activate`,
      { method: 'POST' }
    ),

  getUnifiedAnalysis: (
    householdId: string,
    sessionId = 'active',
    includeForecast = false,
    horizonMonths = 12
  ) =>
    apiFetch<UnifiedAnalysisResponse>(
      `/households/${householdId}/analysis-sessions/${encodeURIComponent(sessionId)}/analysis?include_forecast=${includeForecast}&horizon_months=${horizonMonths}`
    ),

  runSessionForecast: (householdId: string, sessionId = 'active', horizonMonths = 12) =>
    apiFetch<UnifiedAnalysisResponse>(
      `/households/${householdId}/analysis-sessions/${encodeURIComponent(sessionId)}/forecast?horizon_months=${horizonMonths}`,
      { method: 'POST' }
    ),

  compareAnalysisSessions: (householdId: string, sessionIds: string[]) =>
    apiFetch<AnalysisSessionComparisonResponse>(
      `/households/${householdId}/analysis-sessions/compare?session_ids=${encodeURIComponent(sessionIds.join(','))}`
    ),

  deleteAnalysisSession: (householdId: string, sessionId: string) =>
    apiFetch<void>(`/households/${householdId}/analysis-sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }),

  downloadReport: async (householdId: string): Promise<Blob> => {
    const res = await authFetch(`/households/${householdId}/report`);
    return res.blob();
  },

  downloadReportUrl: (householdId: string) => `${API_BASE}/households/${householdId}/report`,
};
