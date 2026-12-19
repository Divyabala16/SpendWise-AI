export type MainTab =
  | 'Home'
  | 'Money'
  | 'Goals'
  | 'Save & Benefits'
  | 'Investments'
  | 'Insights';

export interface ServiceStatus {
  status: string;
  app_env: string;
  demo_mode: boolean;
  supabase_configured: boolean;
  gemini_configured: boolean;
  live_market_data_connected: boolean;
  message: string;
}

export interface UserContext {
  user_id: string;
  email?: string | null;
  display_name: string;
  is_demo_user: boolean;
}

export interface Profile {
  id: string;
  display_name: string;
  preferred_currency: string;
  consent_financial_storage: boolean;
  consent_updated_at?: string | null;
}

export interface HouseholdMember {
  id: string;
  household_id: string;
  user_id?: string | null;
  name: string;
  relationship: string;
  role: 'organizer' | 'member' | 'viewer';
  age_group: 'child' | 'adult' | 'senior';
  is_earner: boolean;
  share_with_household: boolean;
  status: string;
}

export interface Household {
  id: string;
  name: string;
  city?: string | null;
  state?: string | null;
  currency: string;
  monthly_budget_target?: number | null;
  is_demo: boolean;
  members: HouseholdMember[];
}

export interface Transaction {
  id: string;
  household_id: string;
  member_id?: string | null;
  member_name?: string | null;
  type: 'income' | 'expense';
  category: string;
  amount: number;
  transaction_date: string;
  description: string;
  payment_mode: 'UPI' | 'Bank Transfer' | 'Cash' | 'Debit Card' | 'Credit Card' | 'Auto-Debit' | 'Other';
  is_recurring: boolean;
  is_private: boolean;
  is_demo: boolean;
  included_in_household_totals: boolean;
}

export interface Bill {
  id: string;
  household_id: string;
  member_id?: string | null;
  title: string;
  category: string;
  amount: number;
  due_day: number;
  next_due_date: string;
  frequency: 'monthly' | 'quarterly' | 'yearly' | 'one_time';
  is_autopay: boolean;
  status: 'upcoming' | 'paid' | 'overdue';
  is_demo: boolean;
}

export interface Loan {
  id: string;
  household_id: string;
  member_id?: string | null;
  lender_name: string;
  loan_type: string;
  principal_amount: number;
  outstanding_principal: number;
  annual_interest_rate: number;
  emi_amount: number;
  tenure_months: number;
  remaining_months: number;
  next_emi_date?: string | null;
  status: 'active' | 'closed';
  is_demo: boolean;
}

export interface Iou {
  id: string;
  household_id: string;
  from_member_id?: string | null;
  to_member_id?: string | null;
  counterparty_name: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  due_date?: string | null;
  notes: string;
  is_settled: boolean;
  is_demo: boolean;
}

export interface GoalPlanMetrics {
  amount_remaining: number;
  progress_percent: number;
  months_remaining: number;
  estimated_monthly_saving_needed: number;
  status_label: string;
  formula: string;
}

export interface GoalContribution {
  id: string;
  goal_id: string;
  household_id: string;
  member_id?: string | null;
  amount: number;
  contribution_date: string;
  note: string;
  is_demo: boolean;
}

export interface Goal {
  id: string;
  household_id: string;
  member_id?: string | null;
  title: string;
  category: string;
  target_amount: number;
  current_amount: number;
  target_date: string;
  priority: 'essential' | 'important' | 'aspirational';
  status: 'active' | 'completed' | 'paused';
  is_demo: boolean;
  plan: GoalPlanMetrics;
  recent_contributions: GoalContribution[];
}

export interface ResilienceIndicator {
  name: string;
  value_display: string;
  numeric_value?: number | null;
  status: 'healthy' | 'caution' | 'needs_attention' | 'insufficient_data';
  formula: string;
  caveat: string;
}

export interface HouseholdSummary {
  household_id: string;
  household_name: string;
  is_demo: boolean;
  period_label: string;
  cashflow: {
    confirmed_income: number;
    recorded_expenses: number;
    monthly_loan_emis: number;
    upcoming_bill_commitments: number;
    total_commitments: number;
    available_after_expenses: number;
    available_balance: number;
    private_entries_excluded_count: number;
    category_totals: Record<string, number>;
    formula: string;
  };
  category_spending: Array<{ category: string; amount: number }>;
  monthly_series: Array<{ month: string; income: number; expenses: number; repayments: number }>;
  upcoming_commitments: Array<{
    id: string;
    kind: string;
    title: string;
    amount: number;
    due_date: string;
    status: string;
    is_autopay: boolean;
  }>;
  goals_overview: {
    total_goals: number;
    total_target: number;
    total_saved: number;
    overall_progress_percent: number;
    items: Array<{
      id: string;
      title: string;
      category: string;
      current_amount: number;
      target_amount: number;
      progress_percent: number;
      estimated_monthly_saving_needed: number;
    }>;
  };
  resilience_indicators: ResilienceIndicator[];
  private_entries_excluded_count: number;
  overall_narrative: string;
  value_labels_note: string;
}

export interface AffordabilityResponse {
  item_name: string;
  purchase_price: number;
  monthly_confirmed_income: number;
  monthly_expenses_and_commitments: number;
  monthly_surplus_after_commitments: number;
  upfront_cash_available: number;
  recommended_safety_buffer: number;
  usable_cash_after_buffer: number;
  can_afford_outright: boolean;
  shortfall_if_outright: number;
  months_to_save_first?: number | null;
  emi_comparison: {
    estimated_monthly_emi: number;
    total_repayment_with_emi: number;
    total_interest_cost: number;
    emi_fits_within_net_monthly_surplus: boolean;
    net_monthly_surplus_after_goal_allocation: number;
  };
  assumptions: string[];
  formula_breakdown: string;
}

export interface EmiResponse {
  label: string;
  principal: number;
  annual_interest_rate: number;
  tenure_months: number;
  estimated_monthly_emi: number;
  total_repayment: number;
  total_interest: number;
  interest_as_percent_of_principal: number;
  save_first_comparison?: {
    monthly_saving_capacity: number;
    months_to_save_full_amount: number;
    total_paid_if_saved_first: number;
    estimated_interest_avoided: number;
    note: string;
  } | null;
  assumptions: string[];
  formula: string;
}

export interface ProjectionResponse {
  label: string;
  one_year: {
    year: number;
    total_contributed: number;
    estimated_nominal_value: number;
    estimated_real_value: number;
  };
  ten_year: {
    year: number;
    total_contributed: number;
    estimated_nominal_value: number;
    estimated_real_value: number;
  };
  yearly_series: Array<{
    year: number;
    total_contributed: number;
    estimated_nominal_value: number;
    estimated_real_value: number;
  }>;
  assumptions: string[];
  formula: string;
}

export interface SaveAndBenefitsResponse {
  household_monthly_savings_summary: {
    confirmed_income: number;
    recorded_expenses: number;
    total_commitments: number;
    estimated_monthly_surplus: number;
    is_sample: boolean;
  };
  spending_review_flags: Array<{
    id: string;
    title: string;
    why_relevant: string;
    possible_benefit_or_cost: string;
    missing_details: string[];
    official_source_url: string;
    last_checked_at: string;
    is_sample: boolean;
    notice: string;
  }>;
  general_savings_strategies: Array<{
    id: string;
    title: string;
    why_relevant: string;
    possible_benefit_or_cost: string;
    official_source_url: string;
    last_checked_at: string;
  }>;
  savings_products_comparison: Array<{
    name: string;
    typical_use: string;
    liquidity: string;
    rate_status: string;
    risk_and_safeguard: string;
    factor_scores: Record<string, number>;
    weighted_fit_score: number;
    official_source_url: string;
    last_checked_at: string;
  }>;
  ranking_transparency: {
    scope: string;
    weights: Record<string, number>;
    formula: string;
    note: string;
  };
  schemes: Array<{
    id: string;
    title: string;
    authority: string;
    match_status: 'may_qualify' | 'needs_more_details' | 'likely_does_not_match';
    why_relevant: string;
    possible_benefit_or_cost: string;
    missing_eligibility_details: string[];
    official_source_url: string;
    last_checked_at: string;
    is_sample: boolean;
    disclaimer: string;
  }>;
}

export interface SourceCitation {
  id: string;
  slug: string;
  title: string;
  authority: string;
  topic: string;
  url: string;
  summary: string;
  published_or_updated_at?: string | null;
  last_checked_at: string;
  is_official: boolean;
}

export interface InvestmentComparisonItem {
  id: string;
  category: string;
  typical_goals: string;
  time_horizon: string;
  liquidity: string;
  risk_level: string;
  costs: string;
  live_rate_status: string;
  live_rate_note: string;
  trade_offs: string;
  source_title: string;
  source_url: string;
  last_checked_at: string;
  matches_filters: boolean;
  match_explanation: string;
}

export interface InvestmentsResponse {
  live_market_data_status: string;
  live_market_data_banner: string;
  filters_applied: Record<string, string>;
  matched_options: InvestmentComparisonItem[];
  alternative_options_and_tradeoffs: InvestmentComparisonItem[];
  bond_risk_disclosure: string;
  sebi_guidance: {
    summary: string;
    links: Array<{ label: string; url: string; last_checked_at: string }>;
  };
}

export interface RulebookDecisionMetadata {
  rulebook_version: string;
  matched_rule_ids: string[];
  decision: string;
  decision_code: string;
  action_label: string;
  gemini_fallback_used: boolean;
  source_verification_used: boolean;
  missing_information: string[];
  safety_blocked: boolean;
}

export interface ProactiveSuggestion {
  opportunity_id: string;
  title: string;
  prompt: string;
  reason: string;
}

export interface ChatResponse {
  session_id: string;
  analysis_session_id?: string | null;
  user_message_id: string;
  assistant_message_id: string;
  reply: string;
  citations: SourceCitation[];
  tool_calls_used: string[];
  gemini_active: boolean;
  model_used?: string | null;
  safety_notices: string[];
  decision_metadata?: RulebookDecisionMetadata | null;
  proactive_suggestions?: ProactiveSuggestion[];
}

export type DataSourceType = 'manual' | 'csv_upload';
export type AnalysisType = 'comprehensive' | 'cashflow_and_stability' | 'forecasting';
export type SessionProcessingStatus =
  | 'active_manual'
  | 'uploaded_pending_mapping'
  | 'preprocessed_pending_review'
  | 'approved_and_analyzed'
  | 'insufficient_data'
  | 'error';

export interface ColumnMappingSuggestion {
  csv_column: string;
  suggested_target?: string | null;
  confidence: 'exact' | 'alias' | 'ambiguous' | 'unmapped';
  candidate_targets: string[];
}

export interface CsvUploadResponse {
  session_id: string;
  household_id: string;
  filename: string;
  file_size_bytes: number;
  sha256: string;
  row_count: number;
  detected_columns: string[];
  preview_rows: Array<Record<string, string>>;
  mapping_suggestions: ColumnMappingSuggestion[];
  ambiguous_columns: string[];
  required_fields_by_analysis_type: Record<string, string[]>;
  analysis_type: AnalysisType;
  is_spendwise_25_col_format: boolean;
}

export interface PreprocessingReviewResponse {
  session_id: string;
  household_id: string;
  session_name: string;
  analysis_type: AnalysisType;
  processing_status: SessionProcessingStatus;
  source_metadata: Record<string, unknown>;
  row_reconciliation: {
    input_rows: number;
    retained_rows: number;
    quarantined_rows: number;
    needs_review_rows: number;
    valid_clean_rows: number;
    reconciled: boolean;
  };
  missing_values_by_column: Record<string, number>;
  validation_errors: Record<string, number>;
  validation_warnings: Record<string, number>;
  quarantine_reasons: Record<string, number>;
  available_financial_fields: string[];
  supported_analysis_types: AnalysisType[];
  can_proceed: boolean;
  proceed_blockers: string[];
  forecasting_supported: boolean;
  forecasting_reason: string;
  quality_notices: string[];
  preview_cleaned_rows: Array<Record<string, unknown>>;
  preview_quarantined_rows: Array<Record<string, unknown>>;
}

export interface FinancialStabilityIndicator {
  key: string;
  label: string;
  numeric_value?: number | null;
  value_display: string;
  weight: number;
  weighted_points?: number | null;
  max_points: number;
  status: 'healthy' | 'caution' | 'needs_attention' | 'insufficient_data';
  formula: string;
  caveat: string;
}

export interface FinancialStabilityAssessment {
  overall_score?: number | null;
  max_possible_score: number;
  available_weight_coverage_pct: number;
  status: 'strong' | 'moderate' | 'needs_attention' | 'insufficient_data';
  scoring_rule: string;
  indicators: FinancialStabilityIndicator[];
  positive_indicators: string[];
  risks: string[];
  observations: string[];
  disclaimer: string;
}

export interface AnalysisSessionSummary {
  session_id: string;
  household_id: string;
  owner_user_id: string;
  data_source: DataSourceType;
  session_name: string;
  analysis_type: AnalysisType;
  processing_status: SessionProcessingStatus;
  is_active: boolean;
  analysis_period?: string | null;
  data_quality_status: string;
  overlapping_period_warning?: string | null;
  last_analyzed_at?: string | null;
  created_at?: string | null;
  row_count?: number | null;
  forecasting_supported?: boolean | null;
}

export interface ForecastMetricBlock {
  metric: 'income' | 'expenses' | 'savings' | 'cashflow';
  historical: Array<{ month: string; value: number }>;
  forecast: Array<{ month: string; median: number; lower_p10: number; upper_p90: number }>;
  twelve_month_total_median: number;
}

export interface UnifiedAnalysisResponse {
  session: AnalysisSessionSummary;
  income_analysis: Record<string, unknown>;
  expense_analysis: Record<string, unknown>;
  savings_analysis: Record<string, unknown>;
  loan_analysis: Record<string, unknown>;
  bills_analysis: Record<string, unknown>;
  iou_analysis: Record<string, unknown>;
  goal_analysis: Record<string, unknown>;
  household_analysis: Record<string, unknown>;
  monthly_trends: Array<Record<string, unknown>>;
  category_spending: Array<{ category: string; amount: number }>;
  stability_assessment: FinancialStabilityAssessment;
  forecast_readiness: {
    supported: boolean;
    historical_months_count: number;
    missing_months_count: number;
    min_recommended_months: number;
    reason: string;
    limitations: string[];
  };
  forecast?: {
    status: string;
    model_id: string;
    device: string;
    historical_months_count: number;
    horizon_months: number;
    trend_summary: string;
    data_warnings: string[];
    disclaimer: string;
    income_forecast?: ForecastMetricBlock | null;
    expense_forecast?: ForecastMetricBlock | null;
    savings_forecast?: ForecastMetricBlock | null;
    cashflow_forecast?: ForecastMetricBlock | null;
    five_year_projection?: {
      yearly_series: Array<{
        year: number;
        total_contributed: number;
        estimated_nominal_value: number;
        estimated_real_value: number;
      }>;
      assumptions: string[];
    } | null;
  } | null;
  summary_compatible: HouseholdSummary;
  calculation_warnings: string[];
  value_provenance_note: string;
}

export interface AnalysisSessionComparisonResponse {
  household_id: string;
  compared_sessions: Array<{
    session_id: string;
    session_name: string;
    data_source: DataSourceType;
    analysis_period?: string | null;
    monthly_income?: number | null;
    monthly_expenses?: number | null;
    monthly_commitments?: number | null;
    monthly_surplus?: number | null;
    stability_score?: number | null;
    stability_status: string;
    forecasting_supported: boolean;
  }>;
  note: string;
}

export interface AIModelStatusItem {
  name: string;
  model_id: string;
  task_type: string;
  license: string;
  loaded: boolean;
  available: boolean;
  device: string;
  status: string;
  reason?: string | null;
  last_loaded_at?: string | null;
}

export interface AIModelsStatus {
  hardware: {
    cpu_cores?: number | null;
    cuda_available: boolean;
    gpu_name?: string | null;
    gpu_vram_gb?: number | null;
    torch_version?: string | null;
    device: string;
    total_ram_gb?: number | null;
    available_ram_gb?: number | null;
  };
  cache_dir: string;
  models: AIModelStatusItem[];
  gemini_configured: boolean;
}
