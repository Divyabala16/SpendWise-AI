import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileSpreadsheet,
  Lock,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateShort, formatInr } from '../lib/format';
import type {
  Bill,
  HouseholdMember,
  Iou,
  Loan,
  Transaction,
  UnifiedAnalysisResponse,
} from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';

interface MoneyTabProps {
  householdId: string;
  members: HouseholdMember[];
  transactions: Transaction[];
  bills: Bill[];
  loans: Loan[];
  ious: Iou[];
  unifiedAnalysis?: UnifiedAnalysisResponse | null;
  onRefresh: () => Promise<void>;
  onOpenInputHub?: (mode: 'choose' | 'upload') => void;
}

type MoneySection = 'transactions' | 'bills' | 'loans' | 'ious';
type PrivacyFilter = 'all' | 'shared' | 'private';

const CATEGORIES = [
  'Salary',
  'Business / Freelance',
  'Housing & Rent',
  'Groceries',
  'Utilities',
  'Education',
  'Healthcare',
  'Transport & Fuel',
  'Dining & Subscriptions',
  'Insurance',
  'Other',
];

const PAYMENT_MODES: Transaction['payment_mode'][] = [
  'UPI',
  'Bank Transfer',
  'Cash',
  'Debit Card',
  'Credit Card',
  'Auto-Debit',
  'Other',
];

const BILL_STATUS_STYLE: Record<Bill['status'], { label: string; badgeClass: string; borderClass: string }> = {
  overdue: {
    label: 'Overdue',
    badgeClass: 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]',
    borderClass: 'border-[#B91C1C]/45',
  },
  upcoming: {
    label: 'Upcoming',
    badgeClass: 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]',
    borderClass: 'border-[#DCE3EE]',
  },
  paid: {
    label: 'Paid',
    badgeClass: 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]',
    borderClass: 'border-[#DCE3EE]',
  },
};

export const MoneyTab: React.FC<MoneyTabProps> = ({
  householdId,
  members,
  transactions,
  bills,
  loans,
  ious,
  unifiedAnalysis,
  onRefresh,
  onOpenInputHub,
}) => {
  const [section, setSection] = useState<MoneySection>('transactions');
  const [formOpen, setFormOpen] = useState(false);
  const [csvPreviewOpen, setCsvPreviewOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const formPanelRef = useRef<HTMLDivElement | null>(null);

  // Transaction filters
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [filterPrivacy, setFilterPrivacy] = useState<PrivacyFilter>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterMember, setFilterMember] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Transaction Create / Edit form
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [txType, setTxType] = useState<'income' | 'expense'>('expense');
  const [txCategory, setTxCategory] = useState('Groceries');
  const [txAmount, setTxAmount] = useState('');
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txMemberId, setTxMemberId] = useState<string>(members[0]?.id || '');
  const [txMode, setTxMode] = useState<Transaction['payment_mode']>('UPI');
  const [txDesc, setTxDesc] = useState('');
  const [txRecurring, setTxRecurring] = useState(false);
  const [txPrivate, setTxPrivate] = useState(false);

  // Bill form
  const [billMemberId, setBillMemberId] = useState<string>(members[0]?.id || '');
  const [billTitle, setBillTitle] = useState('');
  const [billCategory, setBillCategory] = useState('Utilities');
  const [billAmount, setBillAmount] = useState('');
  const [billDueDate, setBillDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [billFrequency, setBillFrequency] = useState<Bill['frequency']>('monthly');
  const [billAutopay, setBillAutopay] = useState(false);

  // Loan form
  const [loanMemberId, setLoanMemberId] = useState<string>(members[0]?.id || '');
  const [lenderName, setLenderName] = useState('');
  const [loanType, setLoanType] = useState('Home Loan');
  const [loanPrincipal, setLoanPrincipal] = useState('');
  const [loanOutstanding, setLoanOutstanding] = useState('');
  const [loanRate, setLoanRate] = useState('8.5');
  const [loanEmi, setLoanEmi] = useState('');
  const [loanTenure, setLoanTenure] = useState('60');
  const [loanRemaining, setLoanRemaining] = useState('');

  // Family IOU form
  const [iouCounterparty, setIouCounterparty] = useState('');
  const [iouDirection, setIouDirection] = useState<'lent' | 'borrowed'>('lent');
  const [iouAmount, setIouAmount] = useState('');
  const [iouDueDate, setIouDueDate] = useState('');
  const [iouMemberId, setIouMemberId] = useState<string>(members[0]?.id || '');
  const [iouNotes, setIouNotes] = useState('');

  // Delete confirmation modal state
  const [pendingDelete, setPendingDelete] = useState<{ kind: MoneySection; id: string; label: string } | null>(null);

  const isCsvActive = unifiedAnalysis?.session.data_source === 'csv_upload';
  const csvSummary = isCsvActive ? unifiedAnalysis?.summary_compatible : null;

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => map.set(m.id, m.name));
    return map;
  }, [members]);

  const ledgerSummary = useMemo(() => {
    const sharedIncome = transactions
      .filter((t) => t.type === 'income' && t.included_in_household_totals)
      .reduce((acc, t) => acc + t.amount, 0);
    const sharedExpenses = transactions
      .filter((t) => t.type === 'expense' && t.included_in_household_totals)
      .reduce((acc, t) => acc + t.amount, 0);
    const privateCount = transactions.filter((t) => t.is_private).length;

    const unpaidBills = bills.filter((b) => b.status !== 'paid');
    const overdueBillsCount = unpaidBills.filter((b) => b.status === 'overdue').length;
    const unpaidBillsTotal = unpaidBills.reduce((acc, b) => acc + b.amount, 0);

    const activeLoans = loans.filter((l) => l.status === 'active');
    const activeEmiTotal = activeLoans.reduce((acc, l) => acc + l.emi_amount, 0);

    const openOwedToUs = ious
      .filter((i) => !i.is_settled && i.direction === 'lent')
      .reduce((acc, i) => acc + i.amount, 0);
    const openWeOwe = ious
      .filter((i) => !i.is_settled && i.direction === 'borrowed')
      .reduce((acc, i) => acc + i.amount, 0);

    return {
      sharedIncome,
      sharedExpenses,
      privateCount,
      unpaidBillsTotal,
      unpaidBillsCount: unpaidBills.length,
      overdueBillsCount,
      activeEmiTotal,
      activeLoansCount: activeLoans.length,
      openOwedToUs,
      openWeOwe,
    };
  }, [transactions, bills, loans, ious]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (filterType !== 'all' && tx.type !== filterType) return false;
      if (filterPrivacy === 'shared' && tx.is_private) return false;
      if (filterPrivacy === 'private' && !tx.is_private) return false;
      if (filterCategory !== 'all' && tx.category !== filterCategory) return false;
      if (filterMember !== 'all' && (tx.member_id || '') !== filterMember) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const memberLabel = (tx.member_name || '').toLowerCase();
        if (
          !tx.description.toLowerCase().includes(q) &&
          !tx.category.toLowerCase().includes(q) &&
          !memberLabel.includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [transactions, filterType, filterPrivacy, filterCategory, filterMember, searchQuery]);

  const hasActiveTxFilters =
    filterType !== 'all' ||
    filterPrivacy !== 'all' ||
    filterCategory !== 'all' ||
    filterMember !== 'all' ||
    searchQuery.trim().length > 0;

  const resetTxFilters = () => {
    setFilterType('all');
    setFilterPrivacy('all');
    setFilterCategory('all');
    setFilterMember('all');
    setSearchQuery('');
  };

  const resetTxForm = (keepOpen = false) => {
    setEditingTxId(null);
    setTxType('expense');
    setTxCategory('Groceries');
    setTxAmount('');
    setTxDesc('');
    setTxRecurring(false);
    setTxPrivate(false);
    if (!keepOpen) {
      setFormOpen(false);
    }
  };

  const openAddFormForSection = (targetSection: MoneySection) => {
    setError(null);
    if (targetSection !== section) {
      setSection(targetSection);
      setFormOpen(true);
    } else if (editingTxId) {
      resetTxForm(true);
      setFormOpen(true);
    } else {
      setFormOpen((prev) => !prev);
    }
    window.setTimeout(() => {
      formPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const startEditTx = (tx: Transaction) => {
    setError(null);
    setEditingTxId(tx.id);
    setTxType(tx.type);
    setTxCategory(tx.category);
    setTxAmount(String(tx.amount));
    setTxDate(tx.transaction_date.slice(0, 10));
    setTxMemberId(tx.member_id || '');
    setTxMode(tx.payment_mode);
    setTxDesc(tx.description);
    setTxRecurring(tx.is_recurring);
    setTxPrivate(tx.is_private);
    setSection('transactions');
    setFormOpen(true);
    window.setTimeout(() => {
      formPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Please enter a valid positive amount in INR.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const payload = {
        member_id: txMemberId || null,
        type: txType,
        category: txCategory,
        amount: amt,
        transaction_date: txDate,
        description: txDesc.trim(),
        payment_mode: txMode,
        is_recurring: txRecurring,
        is_private: txPrivate,
      };
      if (editingTxId) {
        await api.updateTransaction(householdId, editingTxId, payload);
      } else {
        await api.createTransaction(householdId, payload);
      }
      resetTxForm(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save transaction.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(billAmount);
    if (!billTitle.trim() || !Number.isFinite(amt) || amt <= 0) {
      setError('Enter a bill name and a positive INR amount.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const parsedDay = Number(billDueDate.split('-')[2]) || new Date(billDueDate).getDate() || 5;
      await api.createBill(householdId, {
        member_id: billMemberId || null,
        title: billTitle.trim(),
        category: billCategory.trim() || 'Utilities',
        amount: amt,
        due_day: parsedDay,
        next_due_date: billDueDate,
        frequency: billFrequency,
        is_autopay: billAutopay,
        status: 'upcoming',
      });
      setBillTitle('');
      setBillAmount('');
      setBillAutopay(false);
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add bill.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(loanPrincipal);
    const out = loanOutstanding.trim() ? Number(loanOutstanding) : p;
    const r = Number(loanRate);
    const emi = Number(loanEmi);
    const tenure = Number(loanTenure);
    const remaining = loanRemaining.trim() ? Number(loanRemaining) : tenure;
    if (
      !lenderName.trim() ||
      !Number.isFinite(p) ||
      p <= 0 ||
      !Number.isFinite(out) ||
      out < 0 ||
      !Number.isFinite(emi) ||
      emi < 0 ||
      !Number.isFinite(tenure) ||
      tenure <= 0 ||
      !Number.isFinite(remaining) ||
      remaining < 0
    ) {
      setError('Please check the lender name, loan amount, EMI, and months entered.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.createLoan(householdId, {
        member_id: loanMemberId || null,
        lender_name: lenderName.trim(),
        loan_type: loanType.trim() || 'Personal Loan',
        principal_amount: p,
        outstanding_principal: out,
        annual_interest_rate: r,
        emi_amount: emi,
        tenure_months: tenure,
        remaining_months: Math.min(remaining, tenure),
        next_emi_date: new Date().toISOString().slice(0, 10),
        status: 'active',
      });
      setLenderName('');
      setLoanPrincipal('');
      setLoanOutstanding('');
      setLoanEmi('');
      setLoanRemaining('');
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add loan.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateIou = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(iouAmount);
    if (!iouCounterparty.trim() || !Number.isFinite(amt) || amt <= 0) {
      setError('Enter the person’s name and a positive INR amount.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.createIou(householdId, {
        from_member_id: iouMemberId || null,
        to_member_id: null,
        counterparty_name: iouCounterparty.trim(),
        direction: iouDirection,
        amount: amt,
        due_date: iouDueDate || null,
        notes: iouNotes.trim(),
      });
      setIouCounterparty('');
      setIouAmount('');
      setIouDueDate('');
      setIouNotes('');
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record family IOU.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBillStatus = async (bill: Bill) => {
    setError(null);
    setBusy(true);
    try {
      await api.updateBill(householdId, bill.id, {
        status: bill.status === 'paid' ? 'upcoming' : 'paid',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update bill status.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLoanStatus = async (loan: Loan) => {
    setError(null);
    setBusy(true);
    try {
      await api.updateLoan(householdId, loan.id, {
        status: loan.status === 'active' ? 'closed' : 'active',
      });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update loan status.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleIouSettled = async (iou: Iou) => {
    setError(null);
    setBusy(true);
    try {
      await api.updateIou(householdId, iou.id, { is_settled: !iou.is_settled });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update IOU status.');
    } finally {
      setBusy(false);
    }
  };

  const executeConfirmDelete = async () => {
    if (!pendingDelete) return;
    setBusy(true);
    setError(null);
    try {
      if (pendingDelete.kind === 'transactions') {
        await api.deleteTransaction(householdId, pendingDelete.id);
      } else if (pendingDelete.kind === 'bills') {
        await api.deleteBill(householdId, pendingDelete.id);
      } else if (pendingDelete.kind === 'loans') {
        await api.deleteLoan(householdId, pendingDelete.id);
      } else {
        await api.deleteIou(householdId, pendingDelete.id);
      }
      if (editingTxId && pendingDelete.id === editingTxId) {
        resetTxForm(false);
      }
      setPendingDelete(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  };

  const primaryCtaLabel: Record<MoneySection, string> = {
    transactions: editingTxId ? 'Editing Entry' : formOpen ? 'Close Entry Form' : 'Add Income or Expense',
    bills: formOpen ? 'Close Bill Form' : 'Add Recurring Bill',
    loans: formOpen ? 'Close Loan Form' : 'Add Loan & EMI',
    ious: formOpen ? 'Close IOU Form' : 'Add Family IOU',
  };

  return (
    <div className="space-y-6">
      {/* 1. Page Heading & Top Primary Actions */}
      <section aria-label="Money header" className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0F7A55]">
            {isCsvActive ? 'Uploaded CSV Active · Manual Household Ledger Below' : 'Manual Household Ledger'}
          </p>
          <h2 className="text-2xl font-bold text-[#0B1F3A]">Household Money &amp; Commitments</h2>
          <p className="max-w-2xl text-sm text-[#42546D] sm:text-base">
            Track daily income and expenses, stay ahead of upcoming bills and loan EMIs, and keep track of family IOUs.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {onOpenInputHub && (
            <button
              type="button"
              onClick={() => onOpenInputHub('upload')}
              className="btn-secondary inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm"
            >
              <Upload className="h-4 w-4 text-[#0B1F3A]" aria-hidden="true" />
              <span>{isCsvActive ? 'Upload Another CSV' : 'Upload CSV'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openAddFormForSection(section)}
            aria-expanded={formOpen}
            className="btn-primary inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm"
          >
            {formOpen && !editingTxId ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{primaryCtaLabel[section]}</span>
          </button>
        </div>
      </section>

      {/* 2. Clear Separation Banner when an Uploaded CSV Dataset is Active */}
      {isCsvActive && unifiedAnalysis && csvSummary && (
        <section
          aria-label="Uploaded CSV notice"
          className="card-surface border-[#0F7A55]/40 bg-[#FFFFFF] p-4 sm:p-5"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#0F7A55]">
                <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Uploaded CSV Dataset Active</span>
              </div>
              <p className="text-sm font-semibold text-[#0B1F3A] [overflow-wrap:anywhere]">
                Active dashboard source: {unifiedAnalysis.session.session_name} ({unifiedAnalysis.session.analysis_period || 'CSV upload'})
              </p>
              <p className="text-sm text-[#42546D]">
                The cards, transactions, bills, loans, and IOUs managed below belong to your{' '}
                <strong className="text-[#0B1F3A]">Manual Household Ledger</strong> and remain completely separate from your uploaded CSV.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setCsvPreviewOpen((prev) => !prev)}
              aria-expanded={csvPreviewOpen}
              className="btn-secondary inline-flex shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-xs"
            >
              <span>{csvPreviewOpen ? 'Hide CSV Snapshot' : 'View CSV Snapshot'}</span>
              {csvPreviewOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-[#DCE3EE] pt-3 sm:grid-cols-3">
            <div className="card-subtle px-3.5 py-2.5">
              <p className="text-xs text-[#42546D]">CSV Monthly Income</p>
              <p className="text-base font-bold tabular-nums text-[#0F7A55]">
                {formatInr(csvSummary.cashflow.confirmed_income)}
              </p>
            </div>
            <div className="card-subtle px-3.5 py-2.5">
              <p className="text-xs text-[#42546D]">CSV Monthly Expenses</p>
              <p className="text-base font-bold tabular-nums text-[#0B1F3A]">
                {formatInr(csvSummary.cashflow.recorded_expenses)}
              </p>
            </div>
            <div className="card-subtle px-3.5 py-2.5">
              <p className="text-xs text-[#42546D]">CSV Available Surplus</p>
              <p
                className={`text-base font-bold tabular-nums ${
                  csvSummary.cashflow.available_balance < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
                }`}
              >
                {formatInr(csvSummary.cashflow.available_balance)}
              </p>
            </div>
          </div>

          {csvPreviewOpen && csvSummary.monthly_series.length > 0 && (
            <div className="mt-3 overflow-x-auto border-t border-[#DCE3EE] pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#42546D]">
                Uploaded CSV Monthly Totals ({csvSummary.monthly_series.length} months)
              </p>
              <table className="w-full min-w-[460px] text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#DCE3EE] text-[#42546D]">
                    <th className="py-1.5 pr-3 font-semibold">Month</th>
                    <th className="py-1.5 pr-3 text-right font-semibold">Income</th>
                    <th className="py-1.5 pr-3 text-right font-semibold">Expenses</th>
                    <th className="py-1.5 pr-3 text-right font-semibold">Repayments</th>
                    <th className="py-1.5 text-right font-semibold">Monthly Surplus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3EE]/60">
                  {csvSummary.monthly_series.map((row) => {
                    const netSurplus = row.income - row.expenses - row.repayments;
                    return (
                      <tr key={row.month}>
                        <td className="py-1.5 pr-3 font-semibold text-[#0B1F3A]">{row.month}</td>
                        <td className="py-1.5 pr-3 text-right text-[#0F7A55]">{formatInr(row.income)}</td>
                        <td className="py-1.5 pr-3 text-right text-[#0B1F3A]">{formatInr(row.expenses)}</td>
                        <td className="py-1.5 pr-3 text-right text-[#42546D]">{formatInr(row.repayments)}</td>
                        <td
                          className={`py-1.5 text-right font-semibold ${
                            netSurplus < 0 ? 'text-[#B91C1C]' : 'text-[#0B1F3A]'
                          }`}
                        >
                          {formatInr(netSurplus)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* 3. Manual Household Ledger Summary Cards */}
      <section aria-label="Manual household ledger totals" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Shared Income</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F7A55]">
            {formatInr(ledgerSummary.sharedIncome)}
          </p>
          <p className="mt-1 text-xs text-[#42546D]">Included in shared household totals</p>
        </div>

        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Shared Expenses</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">
            {formatInr(ledgerSummary.sharedExpenses)}
          </p>
          <p className="mt-1 text-xs text-[#42546D]">
            {ledgerSummary.privateCount > 0
              ? `${ledgerSummary.privateCount} private entry kept separate`
              : 'Day-to-day household spending'}
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Unpaid Bills</p>
          <p
            className={`mt-1.5 text-xl font-bold tabular-nums ${
              ledgerSummary.overdueBillsCount > 0 ? 'text-[#B91C1C]' : 'text-[#0B1F3A]'
            }`}
          >
            {formatInr(ledgerSummary.unpaidBillsTotal)}
          </p>
          <p className="mt-1 text-xs text-[#42546D]">
            {ledgerSummary.unpaidBillsCount === 0
              ? 'All bills marked paid'
              : `${ledgerSummary.overdueBillsCount > 0 ? `${ledgerSummary.overdueBillsCount} overdue · ` : ''}${ledgerSummary.unpaidBillsCount} due`}
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Monthly Loan EMIs</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">
            {formatInr(ledgerSummary.activeEmiTotal)}
          </p>
          <p className="mt-1 text-xs text-[#42546D]">{ledgerSummary.activeLoansCount} active loan(s)</p>
        </div>
      </section>

      {/* 4. Money Sub-Section Switcher */}
      <div role="tablist" aria-label="Money sections" className="flex flex-wrap gap-2">
        {(
          [
            ['transactions', `Transactions (${transactions.length})`],
            ['bills', `Bills & Recurring (${bills.length})`],
            ['loans', `Loans & EMIs (${loans.length})`],
            ['ious', `Family IOUs (${ious.length})`],
          ] as const
        ).map(([key, label]) => {
          const active = section === key;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setSection(key);
                setError(null);
                if (editingTxId && key !== 'transactions') {
                  resetTxForm(false);
                }
              }}
              className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                active
                  ? 'bg-[#0B1F3A] text-[#FFFFFF]'
                  : 'border border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A] hover:bg-[#F7F9FC]'
              }`}
            >
              <span>{label}</span>
              {key === 'bills' && ledgerSummary.overdueBillsCount > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${
                    active ? 'bg-[#B91C1C] text-[#FFFFFF]' : 'bg-[#FEF2F2] text-[#B91C1C]'
                  }`}
                >
                  {ledgerSummary.overdueBillsCount} overdue
                </span>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#B91C1C] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* 5. Guided Contextual Entry / Edit Panel */}
      {formOpen && (
        <div ref={formPanelRef} className="card-surface border-[#0B1F3A]/25 p-5 sm:p-6">
          {section === 'transactions' && (
            <form onSubmit={handleSaveTransaction} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EE] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#0B1F3A]">
                    {editingTxId ? 'Edit Transaction Entry' : 'Record Income or Expense'}
                  </h3>
                  <p className="text-xs text-[#42546D]">
                    Saved to your Manual Household Ledger. Private items stay hidden from shared totals.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => resetTxForm(false)}
                  aria-label="Close transaction form"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DCE3EE] text-[#0B1F3A] hover:bg-[#F7F9FC]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:max-w-xs" role="group" aria-label="Transaction type">
                {(['expense', 'income'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTxType(t);
                      if (!editingTxId) {
                        if (t === 'income') {
                          setTxCategory('Salary');
                        } else if (txCategory === 'Salary') {
                          setTxCategory('Groceries');
                        }
                      }
                    }}
                    className={`min-h-[44px] rounded-lg border text-sm font-semibold capitalize transition ${
                      txType === t
                        ? t === 'income'
                          ? 'border-[#0F7A55] bg-[#0F7A55] text-[#FFFFFF]'
                          : 'border-[#0B1F3A] bg-[#0B1F3A] text-[#FFFFFF]'
                        : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A] hover:bg-[#FFFFFF]'
                    }`}
                  >
                    {t === 'income' ? 'Income (+)' : 'Expense (-)'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="tx-amount" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Amount (INR) *
                  </label>
                  <input
                    id="tx-amount"
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    className="input-field"
                    value={txAmount}
                    onChange={(e) => setTxAmount(e.target.value)}
                    placeholder="e.g. 2400"
                  />
                </div>

                <div>
                  <label htmlFor="tx-category" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Category
                  </label>
                  <select
                    id="tx-category"
                    className="input-field"
                    value={txCategory}
                    onChange={(e) => setTxCategory(e.target.value)}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="tx-date" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Date
                  </label>
                  <input
                    id="tx-date"
                    type="date"
                    required
                    className="input-field"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="tx-member" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Family Member
                  </label>
                  <select
                    id="tx-member"
                    className="input-field"
                    value={txMemberId}
                    onChange={(e) => setTxMemberId(e.target.value)}
                  >
                    <option value="">Household Shared</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.relationship})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="tx-mode" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Payment Mode
                  </label>
                  <select
                    id="tx-mode"
                    className="input-field"
                    value={txMode}
                    onChange={(e) => setTxMode(e.target.value as Transaction['payment_mode'])}
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="tx-desc" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Note / Description
                  </label>
                  <input
                    id="tx-desc"
                    type="text"
                    className="input-field"
                    value={txDesc}
                    onChange={(e) => setTxDesc(e.target.value)}
                    placeholder="e.g. Weekly vegetables, BESCOM bill"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-3 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3.5 sm:flex-row sm:items-center sm:gap-6">
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-sm text-[#0B1F3A]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#0F7A55]"
                    checked={txRecurring}
                    onChange={(e) => setTxRecurring(e.target.checked)}
                  />
                  <span>Repeats every month</span>
                </label>

                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-sm text-[#0B1F3A]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#0B1F3A]"
                    checked={txPrivate}
                    onChange={(e) => setTxPrivate(e.target.checked)}
                  />
                  <span>Private entry (exclude from shared household totals)</span>
                </label>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2.5 text-sm">
                  {busy ? 'Saving...' : editingTxId ? 'Update Entry' : 'Save Transaction'}
                </button>
                <button type="button" onClick={() => resetTxForm(false)} className="btn-secondary px-4 py-2.5 text-sm">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {section === 'bills' && (
            <form onSubmit={handleCreateBill} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EE] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#0B1F3A]">Add Recurring Bill or Utility</h3>
                  <p className="text-xs text-[#42546D]">
                    Include electricity, Wi-Fi, maintenance, gas, or school fee reminders.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label="Close bill form"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DCE3EE] text-[#0B1F3A] hover:bg-[#F7F9FC]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="bill-title" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Bill Name *
                  </label>
                  <input
                    id="bill-title"
                    type="text"
                    required
                    className="input-field"
                    placeholder="e.g. BESCOM Electricity / Fiber Wi-Fi"
                    value={billTitle}
                    onChange={(e) => setBillTitle(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="bill-amount" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Amount (INR) *
                  </label>
                  <input
                    id="bill-amount"
                    type="number"
                    required
                    min="1"
                    className="input-field"
                    placeholder="e.g. 1499"
                    value={billAmount}
                    onChange={(e) => setBillAmount(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="bill-due" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Next Due Date *
                  </label>
                  <input
                    id="bill-due"
                    type="date"
                    required
                    className="input-field"
                    value={billDueDate}
                    onChange={(e) => setBillDueDate(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="bill-frequency" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    How Often
                  </label>
                  <select
                    id="bill-frequency"
                    className="input-field"
                    value={billFrequency}
                    onChange={(e) => setBillFrequency(e.target.value as Bill['frequency'])}
                  >
                    <option value="monthly">Monthly</option>
                    <option value="quarterly">Quarterly</option>
                    <option value="yearly">Yearly</option>
                    <option value="one_time">One-time</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="bill-category" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Category
                  </label>
                  <input
                    id="bill-category"
                    type="text"
                    className="input-field"
                    placeholder="e.g. Utilities"
                    value={billCategory}
                    onChange={(e) => setBillCategory(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="bill-member" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Responsible Member
                  </label>
                  <select
                    id="bill-member"
                    className="input-field"
                    value={billMemberId}
                    onChange={(e) => setBillMemberId(e.target.value)}
                  >
                    <option value="">Household Shared</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-sm text-[#0B1F3A]">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#0F7A55]"
                  checked={billAutopay}
                  onChange={(e) => setBillAutopay(e.target.checked)}
                />
                <span>Auto-pay / UPI Autopay mandate enabled</span>
              </label>

              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2.5 text-sm">
                  {busy ? 'Saving...' : 'Save Bill'}
                </button>
                <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary px-4 py-2.5 text-sm">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {section === 'loans' && (
            <form onSubmit={handleCreateLoan} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EE] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#0B1F3A]">Add Loan &amp; Monthly EMI</h3>
                  <p className="text-xs text-[#42546D]">
                    Active EMIs are counted automatically when calculating your monthly money left over.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label="Close loan form"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DCE3EE] text-[#0B1F3A] hover:bg-[#F7F9FC]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="loan-lender" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Bank or Lender Name *
                  </label>
                  <input
                    id="loan-lender"
                    type="text"
                    required
                    className="input-field"
                    placeholder="e.g. SBI / HDFC Bank"
                    value={lenderName}
                    onChange={(e) => setLenderName(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="loan-type" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Loan Type
                  </label>
                  <input
                    id="loan-type"
                    type="text"
                    className="input-field"
                    placeholder="e.g. Home Loan, Car Loan"
                    value={loanType}
                    onChange={(e) => setLoanType(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="loan-member" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Borrower / Member
                  </label>
                  <select
                    id="loan-member"
                    className="input-field"
                    value={loanMemberId}
                    onChange={(e) => setLoanMemberId(e.target.value)}
                  >
                    <option value="">Household Joint</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="loan-principal" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Original Loan Amount (INR) *
                  </label>
                  <input
                    id="loan-principal"
                    type="number"
                    required
                    min="1"
                    className="input-field"
                    placeholder="e.g. 500000"
                    value={loanPrincipal}
                    onChange={(e) => setLoanPrincipal(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="loan-outstanding" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Balance Still Left (INR)
                  </label>
                  <input
                    id="loan-outstanding"
                    type="number"
                    min="0"
                    className="input-field"
                    placeholder="Leave blank if brand new"
                    value={loanOutstanding}
                    onChange={(e) => setLoanOutstanding(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="loan-emi" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Monthly EMI (INR) *
                  </label>
                  <input
                    id="loan-emi"
                    type="number"
                    required
                    min="0"
                    className="input-field"
                    placeholder="e.g. 12500"
                    value={loanEmi}
                    onChange={(e) => setLoanEmi(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="loan-rate" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Interest Rate (% per year) *
                  </label>
                  <input
                    id="loan-rate"
                    type="number"
                    step="0.01"
                    required
                    className="input-field"
                    value={loanRate}
                    onChange={(e) => setLoanRate(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="loan-tenure" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Total Months *
                  </label>
                  <input
                    id="loan-tenure"
                    type="number"
                    required
                    min="1"
                    className="input-field"
                    value={loanTenure}
                    onChange={(e) => setLoanTenure(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="loan-remaining" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Months Remaining
                  </label>
                  <input
                    id="loan-remaining"
                    type="number"
                    min="0"
                    className="input-field"
                    placeholder="Defaults to total months"
                    value={loanRemaining}
                    onChange={(e) => setLoanRemaining(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2.5 text-sm">
                  {busy ? 'Saving...' : 'Save Loan'}
                </button>
                <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary px-4 py-2.5 text-sm">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {section === 'ious' && (
            <form onSubmit={handleCreateIou} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EE] pb-3">
                <div>
                  <h3 className="text-base font-bold text-[#0B1F3A]">Record Family IOU</h3>
                  <p className="text-xs text-[#42546D]">
                    Keep an informal reminder of money lent to or borrowed from relatives or friends.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label="Close IOU form"
                  className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DCE3EE] text-[#0B1F3A] hover:bg-[#F7F9FC]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:max-w-md" role="group" aria-label="IOU direction">
                {(['lent', 'borrowed'] as const).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => setIouDirection(dir)}
                    className={`min-h-[44px] rounded-lg border px-3 text-sm font-semibold transition ${
                      iouDirection === dir
                        ? dir === 'lent'
                          ? 'border-[#0F7A55] bg-[#0F7A55] text-[#FFFFFF]'
                          : 'border-[#0B1F3A] bg-[#0B1F3A] text-[#FFFFFF]'
                        : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A] hover:bg-[#FFFFFF]'
                    }`}
                  >
                    {dir === 'lent' ? 'We Lent (Owed to us)' : 'We Borrowed (We owe)'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="iou-person" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Person Name (Relative / Friend) *
                  </label>
                  <input
                    id="iou-person"
                    type="text"
                    required
                    className="input-field"
                    placeholder="e.g. Suresh Uncle"
                    value={iouCounterparty}
                    onChange={(e) => setIouCounterparty(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="iou-amount" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Amount (INR) *
                  </label>
                  <input
                    id="iou-amount"
                    type="number"
                    required
                    min="1"
                    className="input-field"
                    placeholder="e.g. 15000"
                    value={iouAmount}
                    onChange={(e) => setIouAmount(e.target.value)}
                  />
                </div>

                <div>
                  <label htmlFor="iou-member" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Household Member
                  </label>
                  <select
                    id="iou-member"
                    className="input-field"
                    value={iouMemberId}
                    onChange={(e) => setIouMemberId(e.target.value)}
                  >
                    <option value="">Household Shared</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="iou-due" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Expected Return Date (Optional)
                  </label>
                  <input
                    id="iou-due"
                    type="date"
                    className="input-field"
                    value={iouDueDate}
                    onChange={(e) => setIouDueDate(e.target.value)}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="iou-notes" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                    Notes (Optional)
                  </label>
                  <input
                    id="iou-notes"
                    type="text"
                    className="input-field"
                    placeholder="e.g. Medical bill help, repay after bonus"
                    value={iouNotes}
                    onChange={(e) => setIouNotes(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2.5 text-sm">
                  {busy ? 'Saving...' : 'Save Family IOU'}
                </button>
                <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary px-4 py-2.5 text-sm">
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* 6. Active Section Content */}
      {section === 'transactions' && (
        <section aria-label="Transaction history" className="card-surface p-5 sm:p-6">
          <div className="flex flex-col gap-4 border-b border-[#DCE3EE] pb-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">Transaction History</h3>
                <p className="text-xs text-[#42546D]">
                  Showing {filteredTransactions.length} of {transactions.length} recorded entries
                </p>
              </div>

              {hasActiveTxFilters && (
                <button
                  type="button"
                  onClick={resetTxFilters}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Filters</span>
                </button>
              )}
            </div>

            {/* Search & Intuitive Filters */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-12">
              <div className="relative lg:col-span-4">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#42546D]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search transactions"
                  placeholder="Search description, category, member..."
                  className="input-field !pl-10"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="flex rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-1 lg:col-span-3" role="group" aria-label="Filter by type">
                {(
                  [
                    ['all', 'All'],
                    ['expense', 'Expenses'],
                    ['income', 'Income'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFilterType(val)}
                    aria-pressed={filterType === val}
                    className={`min-h-[36px] flex-1 rounded-md px-2 text-xs font-semibold transition ${
                      filterType === val
                        ? 'bg-[#0B1F3A] text-[#FFFFFF]'
                        : 'text-[#42546D] hover:text-[#0B1F3A]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="lg:col-span-2">
                <select
                  aria-label="Filter by category"
                  className="input-field"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                >
                  <option value="all">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-2">
                <select
                  aria-label="Filter by household member"
                  className="input-field"
                  value={filterMember}
                  onChange={(e) => setFilterMember(e.target.value)}
                >
                  <option value="all">All Members</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-1">
                <select
                  aria-label="Filter by privacy"
                  className="input-field"
                  value={filterPrivacy}
                  onChange={(e) => setFilterPrivacy(e.target.value as PrivacyFilter)}
                >
                  <option value="all">Visibility: All</option>
                  <option value="shared">Shared Only</option>
                  <option value="private">Private Only</option>
                </select>
              </div>
            </div>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-8 text-center">
              <p className="text-sm font-medium text-[#0B1F3A]">No matching transactions found.</p>
              <p className="mt-1 text-xs text-[#42546D]">
                {hasActiveTxFilters
                  ? 'Try clearing your filters or search query.'
                  : 'Record your first household income or expense using the button above.'}
              </p>
              {hasActiveTxFilters && (
                <button type="button" onClick={resetTxFilters} className="btn-secondary mt-3 px-4 py-2 text-xs">
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop / Tablet Spacious Table */}
              <div className="mt-4 hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-[#DCE3EE] text-xs uppercase tracking-wide text-[#42546D]">
                      <th className="py-2.5 pr-3 font-semibold">Date</th>
                      <th className="py-2.5 pr-3 font-semibold">Details</th>
                      <th className="py-2.5 pr-3 font-semibold">Member</th>
                      <th className="py-2.5 pr-3 text-right font-semibold">Amount</th>
                      <th className="py-2.5 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3EE]">
                    {filteredTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-[#F7F9FC]/60">
                        <td className="whitespace-nowrap py-3 pr-3 text-xs text-[#42546D]">
                          {formatDateShort(tx.transaction_date)}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[#0B1F3A]">{tx.description || tx.category}</span>
                            {tx.is_private && (
                              <span className="inline-flex items-center gap-1 rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2 py-0.5 text-[11px] font-medium text-[#42546D]">
                                <Lock className="h-3 w-3" aria-hidden="true" />
                                Private
                              </span>
                            )}
                            {tx.is_recurring && (
                              <span className="inline-flex items-center gap-1 rounded border border-[#DCE3EE] bg-[#FFFFFF] px-2 py-0.5 text-[11px] text-[#42546D]">
                                <Repeat className="h-3 w-3" aria-hidden="true" />
                                Monthly
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-[#42546D]">
                            {tx.category} · {tx.payment_mode}
                          </p>
                        </td>
                        <td className="py-3 pr-3 text-xs text-[#42546D]">{tx.member_name || 'Shared'}</td>
                        <td
                          className={`whitespace-nowrap py-3 pr-3 text-right font-bold ${
                            tx.type === 'income' ? 'text-[#0F7A55]' : 'text-[#0B1F3A]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatInr(tx.amount)}
                        </td>
                        <td className="whitespace-nowrap py-3 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditTx(tx)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#0B1F3A] hover:bg-[#F7F9FC]"
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDelete({
                                  kind: 'transactions',
                                  id: tx.id,
                                  label: tx.description || tx.category,
                                })
                              }
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List (Zero Horizontal Overflow) */}
              <ul className="mt-4 space-y-3 md:hidden">
                {filteredTransactions.map((tx) => (
                  <li key={tx.id} className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC]/60 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#0B1F3A] [overflow-wrap:anywhere]">
                          {tx.description || tx.category}
                        </p>
                        <p className="mt-0.5 text-xs text-[#42546D]">
                          {formatDateShort(tx.transaction_date)} · {tx.category} · {tx.payment_mode}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-sm font-bold tabular-nums ${
                          tx.type === 'income' ? 'text-[#0F7A55]' : 'text-[#0B1F3A]'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatInr(tx.amount)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#42546D]">
                      <span className="rounded border border-[#DCE3EE] bg-[#FFFFFF] px-2 py-0.5">
                        {tx.member_name || 'Shared'}
                      </span>
                      {tx.is_private && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#DCE3EE] bg-[#FFFFFF] px-2 py-0.5 font-medium text-[#0B1F3A]">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Private
                        </span>
                      )}
                      {tx.is_recurring && (
                        <span className="inline-flex items-center gap-1 rounded border border-[#DCE3EE] bg-[#FFFFFF] px-2 py-0.5">
                          <Repeat className="h-3 w-3" aria-hidden="true" />
                          Monthly
                        </span>
                      )}
                    </div>

                    <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#DCE3EE] pt-3">
                      <button
                        type="button"
                        onClick={() => startEditTx(tx)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] text-xs font-semibold text-[#0B1F3A]"
                      >
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDelete({
                            kind: 'transactions',
                            id: tx.id,
                            label: tx.description || tx.category,
                          })
                        }
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] text-xs font-semibold text-[#B91C1C]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {section === 'bills' && (
        <section aria-label="Household bills and reminders" className="card-surface p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">Household Bills &amp; Reminders</h3>
              <p className="text-xs text-[#42546D]">
                Mark bills paid once settled so your upcoming commitments stay up to date.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#42546D] tabular-nums">
              {ledgerSummary.unpaidBillsCount} unpaid · {formatInr(ledgerSummary.unpaidBillsTotal)}
            </span>
          </div>

          {bills.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-8 text-center">
              <p className="text-sm font-medium text-[#0B1F3A]">No recurring bills recorded yet.</p>
              <p className="mt-1 text-xs text-[#42546D]">Add rent, utility, broadband, or society maintenance reminders.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {bills.map((bill) => {
                const styleMeta = BILL_STATUS_STYLE[bill.status];
                const ownerName = bill.member_id ? memberNameById.get(bill.member_id) : null;
                return (
                  <li
                    key={bill.id}
                    className={`flex flex-col justify-between gap-3 rounded-xl border bg-[#FFFFFF] p-4 sm:flex-row sm:items-center ${styleMeta.borderClass}`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-[#0B1F3A]">{bill.title}</h4>
                        <span className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${styleMeta.badgeClass}`}>
                          {styleMeta.label}
                        </span>
                        {bill.is_autopay && (
                          <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2 py-0.5 text-[11px] text-[#42546D]">
                            Auto-pay
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#42546D]">
                        {bill.category} · {bill.frequency} · Due {formatDateShort(bill.next_due_date)}
                        {ownerName ? ` · ${ownerName}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                      <span className="text-base font-bold tabular-nums text-[#0B1F3A]">
                        {formatInr(bill.amount)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleBillStatus(bill)}
                          className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                            bill.status === 'paid'
                              ? 'bg-[#0F7A55] text-[#FFFFFF] hover:bg-[#0B6143]'
                              : 'border border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A] hover:bg-[#FFFFFF]'
                          }`}
                        >
                          {bill.status === 'paid' ? 'Paid ✓' : 'Mark Paid'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPendingDelete({ kind: 'bills', id: bill.id, label: bill.title })}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {section === 'loans' && (
        <section aria-label="Active and closed loans" className="card-surface p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">Active &amp; Closed Loans</h3>
              <p className="text-xs text-[#42546D]">
                Track monthly EMIs, remaining months, and outstanding principal across household loans.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#42546D] tabular-nums">
              Active EMIs: {formatInr(ledgerSummary.activeEmiTotal)}/mo
            </span>
          </div>

          {loans.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-8 text-center">
              <p className="text-sm font-medium text-[#0B1F3A]">No loans or EMIs recorded.</p>
              <p className="mt-1 text-xs text-[#42546D]">Add home, vehicle, education, or personal loans to include their EMIs.</p>
            </div>
          ) : (
            <ul className="space-y-4">
              {loans.map((loan) => {
                const repaidAmount = Math.max(0, loan.principal_amount - loan.outstanding_principal);
                const repaidPct =
                  loan.principal_amount > 0
                    ? Math.min(100, Math.round((repaidAmount / loan.principal_amount) * 100))
                    : 0;
                const borrowerName = loan.member_id ? memberNameById.get(loan.member_id) : null;
                return (
                  <li key={loan.id} className="rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4 sm:p-5">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-bold text-[#0B1F3A]">
                            {loan.lender_name} · {loan.loan_type}
                          </h4>
                          <span
                            className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                              loan.status === 'active'
                                ? 'border-[#0B1F3A]/20 bg-[#F7F9FC] text-[#0B1F3A]'
                                : 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]'
                            }`}
                          >
                            {loan.status === 'active' ? 'Active' : 'Closed'}
                          </span>
                        </div>
                        <p className="text-xs text-[#42546D]">
                          {loan.annual_interest_rate}% interest p.a. · {loan.remaining_months} of {loan.tenure_months} months left
                          {borrowerName ? ` · ${borrowerName}` : ''}
                        </p>
                      </div>

                      <div className="tabular-nums sm:text-right">
                        <p className="text-base font-bold text-[#0B1F3A]">EMI: {formatInr(loan.emi_amount)}/mo</p>
                        <p className="text-xs text-[#42546D]">
                          Balance left: {formatInr(loan.outstanding_principal)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[#42546D] tabular-nums">
                        <span>Principal repaid ({repaidPct}%)</span>
                        <span>
                          {formatInr(repaidAmount)} of {formatInr(loan.principal_amount)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#DCE3EE]">
                        <div
                          className="h-full rounded-full bg-[#0F7A55] transition-all"
                          style={{ width: `${repaidPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleLoanStatus(loan)}
                        className="btn-secondary min-h-[44px] px-3.5 py-2 text-xs font-semibold"
                      >
                        {loan.status === 'active' ? 'Mark Closed' : 'Reopen Loan'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingDelete({ kind: 'loans', id: loan.id, label: loan.lender_name })}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {section === 'ious' && (
        <section aria-label="Family IOUs ledger" className="card-surface p-5 sm:p-6">
          <div className="mb-4 flex flex-col justify-between gap-3 border-b border-[#DCE3EE] pb-4 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">Family IOUs Ledger</h3>
              <p className="text-xs text-[#42546D]">
                Informal money lent to or borrowed from relatives and friends.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 text-xs tabular-nums">
              <span className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-3 py-1.5 font-semibold text-[#0F7A55]">
                Owed to us: {formatInr(ledgerSummary.openOwedToUs)}
              </span>
              <span className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-3 py-1.5 font-semibold text-[#B91C1C]">
                We owe: {formatInr(ledgerSummary.openWeOwe)}
              </span>
            </div>
          </div>

          {ious.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-8 text-center">
              <p className="text-sm font-medium text-[#0B1F3A]">No family IOUs recorded.</p>
              <p className="mt-1 text-xs text-[#42546D]">Record friendly loans given or received so nothing is forgotten.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {ious.map((iou) => {
                const linkedMember = iou.from_member_id ? memberNameById.get(iou.from_member_id) : null;
                return (
                  <li
                    key={iou.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold text-[#0B1F3A]">
                        {iou.direction === 'lent' ? 'Lent to ' : 'Borrowed from '}
                        {iou.counterparty_name}
                      </p>
                      <p className="text-xs text-[#42546D]">
                        {iou.due_date ? `Due ${formatDateShort(iou.due_date)}` : 'No due date'}
                        {linkedMember ? ` · ${linkedMember}` : ''}
                        {iou.notes ? ` · ${iou.notes}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                      <span
                        className={`text-base font-bold tabular-nums ${
                          iou.is_settled
                            ? 'text-[#42546D] line-through'
                            : iou.direction === 'lent'
                              ? 'text-[#0F7A55]'
                              : 'text-[#B91C1C]'
                        }`}
                      >
                        {formatInr(iou.amount)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleIouSettled(iou)}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                            iou.is_settled
                              ? 'bg-[#0F7A55] text-[#FFFFFF] hover:bg-[#0B6143]'
                              : 'border border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A] hover:bg-[#FFFFFF]'
                          }`}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{iou.is_settled ? 'Settled' : 'Mark Settled'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setPendingDelete({ kind: 'ious', id: iou.id, label: iou.counterparty_name })
                          }
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Confirm Deletion"
        message={
          pendingDelete
            ? `Are you sure you want to delete "${pendingDelete.label}"? Your household records will update right away.`
            : ''
        }
        loading={busy}
        onConfirm={executeConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
};
