import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSpreadsheet, PenSquare, UploadCloud, X } from 'lucide-react';
import { api } from '../lib/api';
import type {
  AnalysisType,
  CsvUploadResponse,
  MainTab,
  PreprocessingReviewResponse,
  UnifiedAnalysisResponse,
} from '../types/finance';

interface CsvUploadModalProps {
  open: boolean;
  initialMode?: 'choose' | 'upload';
  householdId: string;
  onClose: () => void;
  onChooseManual: (tab: MainTab) => void;
  onApprovedAnalysis: (unified: UnifiedAnalysisResponse) => Promise<void>;
}

const CANONICAL_TARGETS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Skip / Unmapped (leave missing)' },
  { value: 'record_id', label: 'record_id (Row ID)' },
  { value: 'household_id', label: 'household_id' },
  { value: 'member_id', label: 'member_id' },
  { value: 'month', label: 'month (YYYY-MM or Date)' },
  { value: 'age_group', label: 'age_group (child/adult/senior)' },
  { value: 'is_shared_in_household', label: 'is_shared_in_household (boolean)' },
  { value: 'monthly_income_inr', label: 'monthly_income_inr' },
  { value: 'monthly_expenses_inr', label: 'monthly_expenses_inr' },
  { value: 'essential_expenses_inr', label: 'essential_expenses_inr' },
  { value: 'discretionary_expenses_inr', label: 'discretionary_expenses_inr' },
  { value: 'savings_balance_inr', label: 'savings_balance_inr' },
  { value: 'has_loan', label: 'has_loan (boolean)' },
  { value: 'loan_status', label: 'loan_status' },
  { value: 'loan_type', label: 'loan_type' },
  { value: 'loan_outstanding_inr', label: 'loan_outstanding_inr' },
  { value: 'monthly_emi_inr', label: 'monthly_emi_inr' },
  { value: 'loan_interest_rate_pct', label: 'loan_interest_rate_pct' },
  { value: 'recurring_bills_inr', label: 'recurring_bills_inr' },
  { value: 'overdue_bills_inr', label: 'overdue_bills_inr' },
  { value: 'iou_lent_inr', label: 'iou_lent_inr' },
  { value: 'iou_borrowed_inr', label: 'iou_borrowed_inr' },
  { value: 'has_goal', label: 'has_goal (boolean)' },
  { value: 'goal_target_inr', label: 'goal_target_inr' },
  { value: 'goal_current_inr', label: 'goal_current_inr' },
  { value: 'goal_months_remaining', label: 'goal_months_remaining' },
];

export const CsvUploadModal: React.FC<CsvUploadModalProps> = ({
  open,
  initialMode = 'choose',
  householdId,
  onClose,
  onChooseManual,
  onApprovedAnalysis,
}) => {
  const [step, setStep] = useState<'choose' | 'upload' | 'map' | 'review'>(initialMode);
  const [analysisType, setAnalysisType] = useState<AnalysisType>('comprehensive');
  const [dragging, setDragging] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadRes, setUploadRes] = useState<CsvUploadResponse | null>(null);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [assumeShared, setAssumeShared] = useState(true);
  const [reviewRes, setReviewRes] = useState<PreprocessingReviewResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep(initialMode);
      setError(null);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !busy) {
        resetWizard('choose');
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onClose]);

  if (!open) return null;

  const resetWizard = (nextStep: 'choose' | 'upload' = 'choose') => {
    setStep(nextStep);
    setSelectedFile(null);
    setUploadRes(null);
    setColumnMapping({});
    setReviewRes(null);
    setError(null);
  };

  const handleFilePicked = (file: File | null) => {
    setError(null);
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      setError('Please select a valid .csv file.');
      return;
    }
    if (file.size === 0) {
      setError('Selected CSV file is empty.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('CSV file exceeds the 10 MB size limit.');
      return;
    }
    setSelectedFile(file);
  };

  const handleUploadCsv = async () => {
    if (!selectedFile) {
      setError('Please choose a CSV file to upload.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.uploadCsv(householdId, selectedFile, analysisType);
      const initialMap: Record<string, string> = {};
      for (const s of res.mapping_suggestions) {
        if (s.suggested_target) {
          initialMap[s.csv_column] = s.suggested_target;
        }
      }
      setUploadRes(res);
      setColumnMapping(initialMap);
      setStep('map');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect CSV file.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunPreprocessing = async () => {
    if (!uploadRes) return;
    setBusy(true);
    setError(null);
    try {
      const cleanedMap: Record<string, string | null> = {};
      for (const col of uploadRes.detected_columns) {
        cleanedMap[col] = columnMapping[col] || null;
      }
      const res = await api.preprocessCsv(householdId, uploadRes.session_id, {
        column_mapping: cleanedMap,
        analysis_type: analysisType,
        assume_shared_if_unmapped: assumeShared,
      });
      setReviewRes(res);
      setStep('review');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preprocessing failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAndAnalyze = async () => {
    if (!reviewRes || !reviewRes.can_proceed) return;
    setBusy(true);
    setError(null);
    try {
      const unified = await api.approveCsvSession(
        householdId,
        reviewRes.session_id,
        true,
        reviewRes.forecasting_supported
      );
      await onApprovedAnalysis(unified);
      resetWizard('choose');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to run unified analysis on cleaned dataset.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#000000]/70 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          resetWizard('choose');
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Add or upload financial dataset"
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#24372E] bg-[#121E19] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#24372E] px-6 py-4">
          <div>
            <h2 className="text-lg font-semibold text-[#E7F0EA]">
              {step === 'choose'
                ? 'How would you like to add your financial data?'
                : step === 'upload'
                  ? 'Upload Financial CSV Dataset'
                  : step === 'map'
                    ? 'Inspect Preview & Confirm Column Mapping'
                    : 'Preprocessing Summary & Review Confirmation'}
            </h2>
            <p className="mt-0.5 text-xs text-[#91A49A]">
              All uploaded CSVs pass mandatory validation, cleansing, and user review before entering financial calculations or AI tools.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              resetWizard('choose');
              onClose();
            }}
            className="rounded-lg p-1.5 text-[#91A49A] transition-colors hover:bg-[#172720] hover:text-[#E7F0EA]"
            aria-label="Close data input dialog"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && (
            <div className="rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 px-4 py-3 text-xs font-medium text-[#E47777]">
              {error}
            </div>
          )}

          {step === 'choose' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <button
                type="button"
                onClick={() => {
                  onChooseManual('Money');
                  onClose();
                }}
                className="flex flex-col items-start gap-2 rounded-xl border border-[#24372E] bg-[#172720] p-5 text-left transition-all hover:border-[#16C79A] hover:bg-[#1B2D25]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#16C79A]/40 bg-[#16C79A]/15 text-[#16C79A]">
                  <PenSquare className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-[#E7F0EA]">Option 1 — Manual Entry</h3>
                <p className="text-xs leading-relaxed text-[#91A49A]">
                  Enter your income, expenses, savings, loans, bills, IOUs, and goals directly in your live household ledger.
                </p>
                <span className="mt-2 text-xs font-semibold text-[#16C79A]">Go to Manual Forms →</span>
              </button>

              <button
                type="button"
                onClick={() => setStep('upload')}
                className="flex flex-col items-start gap-2 rounded-xl border border-[#24372E] bg-[#172720] p-5 text-left transition-all hover:border-[#16C79A] hover:bg-[#1B2D25]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#16C79A]/40 bg-[#16C79A]/15 text-[#16C79A]">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <h3 className="text-base font-semibold text-[#E7F0EA]">Option 2 — Upload CSV</h3>
                <p className="text-xs leading-relaxed text-[#91A49A]">
                  Upload an existing financial CSV dataset, review automated preprocessing and missingness checks, and run unified AI analysis.
                </p>
                <span className="mt-2 text-xs font-semibold text-[#16C79A]">Upload & Preprocess CSV →</span>
              </button>
            </div>
          )}

          {step === 'upload' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#E7F0EA]">
                  Selected Analysis Purpose
                </label>
                <select
                  className="input-field max-w-md"
                  value={analysisType}
                  onChange={(e) => setAnalysisType(e.target.value as AnalysisType)}
                >
                  <option value="comprehensive">Comprehensive Analysis (Cashflow + Stability + Goals + Forecast)</option>
                  <option value="cashflow_and_stability">Cash Flow & Financial Stability Assessment</option>
                  <option value="forecasting">Multi-Month Chronos-Bolt Forecasting (requires 2+ months)</option>
                </select>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const dropped = e.dataTransfer.files?.[0] || null;
                  handleFilePicked(dropped);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition-colors ${
                  dragging ? 'border-[#16C79A] bg-[#16C79A]/10' : 'border-[#24372E] bg-[#172720]'
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#16C79A]/40 bg-[#16C79A]/15 text-[#16C79A]">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <p className="mt-3 text-sm font-semibold text-[#E7F0EA]">
                  Drag & drop your .csv financial dataset here, or select a file
                </p>
                <p className="mt-1 text-xs text-[#91A49A]">
                  Supports SpendWise 25-column CSVs or general monthly finance CSVs (UTF-8, max 10 MB, max 25,000 rows).
                </p>
                <label className="btn-secondary mt-4 cursor-pointer px-4 py-2 text-xs">
                  Choose CSV File
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleFilePicked(e.target.files?.[0] || null)}
                  />
                </label>
                {selectedFile && (
                  <p className="mt-3 text-xs font-semibold text-[#16C79A]">
                    Selected: {selectedFile.name} ({(selectedFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>

              <div className="flex justify-between">
                <button type="button" onClick={() => resetWizard('choose')} className="btn-secondary px-4 py-2 text-xs">
                  Back
                </button>
                <button
                  type="button"
                  disabled={!selectedFile || busy}
                  onClick={handleUploadCsv}
                  className="btn-primary px-5 py-2 text-xs"
                >
                  {busy ? 'Validating CSV...' : 'Upload & Inspect Columns'}
                </button>
              </div>
            </div>
          )}

          {step === 'map' && uploadRes && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#24372E] bg-[#172720] p-3.5 text-xs sm:grid-cols-4">
                <div>
                  <span className="text-[#91A49A]">File:</span>{' '}
                  <strong className="text-[#E7F0EA]">{uploadRes.filename}</strong>
                </div>
                <div>
                  <span className="text-[#91A49A]">Rows:</span>{' '}
                  <strong className="text-[#E7F0EA]">{uploadRes.row_count}</strong>
                </div>
                <div>
                  <span className="text-[#91A49A]">Columns:</span>{' '}
                  <strong className="text-[#E7F0EA]">{uploadRes.detected_columns.length}</strong>
                </div>
                <div>
                  <span className="text-[#91A49A]">25-Col Format:</span>{' '}
                  <strong className="text-[#16C79A]">{uploadRes.is_spendwise_25_col_format ? 'Exact Match' : 'Custom Mapping'}</strong>
                </div>
              </div>

              {uploadRes.ambiguous_columns.length > 0 && (
                <div className="rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 p-3 text-xs font-medium text-[#E47777]">
                  Ambiguous columns detected ({uploadRes.ambiguous_columns.join(', ')}). Please select their exact target fields below.
                </div>
              )}

              {/* Column Mapping Table */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-[#91A49A]">
                  Column Mapping (Unmapped financial fields stay missing, never zero-filled)
                </h4>
                <div className="max-h-60 overflow-y-auto rounded-lg border border-[#24372E]">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-[#172720] text-[#91A49A]">
                      <tr>
                        <th className="px-3 py-2 font-medium">Uploaded CSV Header</th>
                        <th className="px-3 py-2 font-medium">Detection Confidence</th>
                        <th className="px-3 py-2 font-medium">Mapped SpendWise Field</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uploadRes.mapping_suggestions.map((m) => (
                        <tr key={m.csv_column} className="border-t border-[#1D2E26]">
                          <td className="px-3 py-2 font-semibold text-[#E7F0EA]">{m.csv_column}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                                m.confidence === 'exact'
                                  ? 'bg-[#16C79A]/15 text-[#16C79A]'
                                  : m.confidence === 'ambiguous'
                                    ? 'bg-[#E47777]/15 text-[#E47777]'
                                    : 'bg-[#172720] text-[#91A49A]'
                              }`}
                            >
                              {m.confidence}
                            </span>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              className="input-field py-1.5 text-xs"
                              value={columnMapping[m.csv_column] || ''}
                              onChange={(e) =>
                                setColumnMapping((prev) => ({
                                  ...prev,
                                  [m.csv_column]: e.target.value,
                                }))
                              }
                            >
                              {CANONICAL_TARGETS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#91A49A]">
                <input
                  type="checkbox"
                  checked={assumeShared}
                  className="accent-[#16C79A]"
                  onChange={(e) => setAssumeShared(e.target.checked)}
                />
                If `is_shared_in_household` column is absent, treat uploaded rows as shared household records
              </label>

              {/* Raw Data Preview (first 5 rows) */}
              {uploadRes.preview_rows.length > 0 && (
                <div className="space-y-1.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-[#91A49A]">
                    Raw CSV Preview (first {uploadRes.preview_rows.length} rows — read-only)
                  </h4>
                  <div className="max-h-40 overflow-auto rounded-lg border border-[#24372E]">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-[#172720] text-[#91A49A]">
                        <tr>
                          {uploadRes.detected_columns.map((c) => (
                            <th key={c} className="whitespace-nowrap px-2.5 py-1.5 font-medium">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {uploadRes.preview_rows.map((r, i) => (
                          <tr key={i} className="border-t border-[#1D2E26]">
                            {uploadRes.detected_columns.map((c) => (
                              <td key={c} className="whitespace-nowrap px-2.5 py-1 text-[#E7F0EA]">
                                {r[c] || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep('upload')} className="btn-secondary px-4 py-2 text-xs">
                  Back
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRunPreprocessing}
                  className="btn-primary px-5 py-2 text-xs"
                >
                  {busy ? 'Running Preprocessing Pipeline...' : 'Preprocess & Cleanse Dataset'}
                </button>
              </div>
            </div>
          )}

          {step === 'review' && reviewRes && (
            <div className="space-y-4">
              {/* Row Accounting KPIs */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="card-subtle p-3">
                  <p className="text-[11px] font-medium text-[#91A49A]">Uploaded Rows</p>
                  <p className="mt-0.5 text-lg font-bold text-[#E7F0EA]">{reviewRes.row_reconciliation.input_rows}</p>
                </div>
                <div className="card-subtle p-3">
                  <p className="text-[11px] font-medium text-[#91A49A]">Valid Clean Rows</p>
                  <p className="mt-0.5 text-lg font-bold text-[#16C79A]">{reviewRes.row_reconciliation.valid_clean_rows}</p>
                </div>
                <div className="card-subtle p-3">
                  <p className="text-[11px] font-medium text-[#91A49A]">Needs Review</p>
                  <p className="mt-0.5 text-lg font-bold text-[#D9B66F]">{reviewRes.row_reconciliation.needs_review_rows}</p>
                </div>
                <div className="card-subtle p-3">
                  <p className="text-[11px] font-medium text-[#91A49A]">Quarantined Rows</p>
                  <p
                    className={`mt-0.5 text-lg font-bold ${
                      reviewRes.row_reconciliation.quarantined_rows > 0 ? 'text-[#E47777]' : 'text-[#E7F0EA]'
                    }`}
                  >
                    {reviewRes.row_reconciliation.quarantined_rows}
                  </p>
                </div>
              </div>

              {/* Quality Notices & Forecasting Support */}
              <div className="card-subtle space-y-2 p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#E7F0EA]">
                  {reviewRes.can_proceed ? (
                    <CheckCircle2 className="h-4 w-4 text-[#16C79A]" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-[#E47777]" />
                  )}
                  Preprocessing Quality Report ({reviewRes.processing_status})
                </div>
                <ul className="list-disc space-y-1 pl-5 text-[#91A49A]">
                  {reviewRes.quality_notices.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                  <li>
                    <strong className="text-[#E7F0EA]">Forecasting readiness:</strong>{' '}
                    {reviewRes.forecasting_supported ? 'Supported' : 'Not Supported'} — {reviewRes.forecasting_reason}
                  </li>
                  <li>
                    <strong className="text-[#E7F0EA]">Available financial fields:</strong>{' '}
                    {reviewRes.available_financial_fields.join(', ') || 'None'}
                  </li>
                </ul>
              </div>

              {reviewRes.proceed_blockers.length > 0 && (
                <div className="rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 p-3 text-xs font-medium text-[#E47777]">
                  <strong>Cannot proceed to analysis:</strong> {reviewRes.proceed_blockers.join(' ')}
                </div>
              )}

              {/* Validation Error & Missingness Breakdown */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="card-subtle p-3.5 text-xs">
                  <p className="mb-2 font-semibold text-[#E7F0EA]">Missing Values Preserved by Source Column</p>
                  <div className="max-h-36 space-y-1 overflow-y-auto text-[#91A49A]">
                    {Object.entries(reviewRes.missing_values_by_column)
                      .filter(([, cnt]) => cnt > 0)
                      .map(([col, cnt]) => (
                        <div key={col} className="flex justify-between">
                          <span>{col}</span>
                          <strong className="text-[#E7F0EA]">{cnt}</strong>
                        </div>
                      ))}
                    {Object.values(reviewRes.missing_values_by_column).every((c) => c === 0) && (
                      <p className="text-[#66796F]">Zero missing values detected in mapped columns.</p>
                    )}
                  </div>
                </div>

                <div className="card-subtle p-3.5 text-xs">
                  <p className="mb-2 font-semibold text-[#E7F0EA]">Validation Rules & Quarantine Counts</p>
                  <div className="max-h-36 space-y-1 overflow-y-auto">
                    {Object.entries(reviewRes.validation_errors).map(([rule, cnt]) => (
                      <div key={rule} className="flex justify-between text-[#E47777]">
                        <span>Error: {rule}</span>
                        <strong>{cnt}</strong>
                      </div>
                    ))}
                    {Object.entries(reviewRes.quarantine_reasons).map(([rule, cnt]) => (
                      <div key={rule} className="flex justify-between text-[#E47777]">
                        <span>Quarantined: {rule}</span>
                        <strong>{cnt}</strong>
                      </div>
                    ))}
                    {Object.entries(reviewRes.validation_warnings).map(([rule, cnt]) => (
                      <div key={rule} className="flex justify-between text-[#91A49A]">
                        <span>Warning: {rule}</span>
                        <strong className="text-[#D9B66F]">{cnt}</strong>
                      </div>
                    ))}
                    {Object.keys(reviewRes.validation_errors).length === 0 &&
                      Object.keys(reviewRes.quarantine_reasons).length === 0 &&
                      Object.keys(reviewRes.validation_warnings).length === 0 && (
                        <p className="text-[#16C79A]">Zero validation errors or quarantined conflicts.</p>
                      )}
                  </div>
                </div>
              </div>

              <div className="flex justify-between">
                <button type="button" onClick={() => setStep('map')} className="btn-secondary px-4 py-2 text-xs">
                  Adjust Column Mapping
                </button>
                <button
                  type="button"
                  disabled={!reviewRes.can_proceed || busy}
                  onClick={handleConfirmAndAnalyze}
                  className="btn-primary px-5 py-2 text-xs"
                >
                  {busy ? 'Running Unified Analysis...' : 'Confirm Cleaned Data & Run Analysis'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
