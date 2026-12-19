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
  SlidersHorizontal,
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
    badgeClass: 'border border-[#E47777]/30 bg-[#E47777]/15 text-[#E47777]',
    borderClass: 'border-[#E47777]/40',
  },
  upcoming: {
    label: 'Upcoming',
    badgeClass: 'border border-[#D9B66F]/30 bg-[#D9B66F]/15 text-[#D9B66F]',
    borderClass: 'border-[#24372E]',
  },
  paid: {
    label: 'Paid',
    badgeClass: 'border border-[#16C79A]/30 bg-[#16C79A]/15 text-[#16C79A]',
    borderClass: 'border-[#24372E]',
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
  const [filtersOpen, setFiltersOpen] = useState(false);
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

    const expenseByCat = new Map<string, number>();
    for (const tx of transactions) {
      if (tx.type === 'expense' && tx.included_in_household_totals) {
        expenseByCat.set(tx.category, (expenseByCat.get(tx.category) || 0) + tx.amount);
      }
    }
    const categoryBreakdown = Array.from(expenseByCat.entries())
      .map(([category, amount]) => ({
        category,
        amount,
        sharePct: sharedExpenses > 0 ? Math.round((amount / sharedExpenses) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      sharedIncome,
      sharedExpenses,
      netBalance: sharedIncome - sharedExpenses - activeEmiTotal - unpaidBillsTotal,
      privateCount,
      unpaidBillsTotal,
      unpaidBillsCount: unpaidBills.length,
      overdueBillsCount,
      activeEmiTotal,
      activeLoansCount: activeLoans.length,
      openOwedToUs,
      openWeOwe,
      categoryBreakdown,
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
    transactions: editingTxId ? 'Editing entry' : formOpen ? 'Close form' : 'Add Transaction',
    bills: formOpen ? 'Close form' : 'Add Bill',
    loans: formOpen ? 'Close form' : 'Add Loan',
    ious: formOpen ? 'Close form' : 'Add IOU',
  };

  return (
    <div className="space-y-4">
      {/* 1. Header & Actions (My-ui.docx Page 6) */}
      <section aria-label="Money header" className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#E7F0EA] sm:text-2xl">Money</h2>
          <p className="text-xs text-[#91A49A]">
            {isCsvActive
              ? 'Manual Household Ledger (kept separate from active CSV)'
              : 'Track shared income, expenses, recurring bills, loans, and family IOUs.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {onOpenInputHub && (
            <button
              type="button"
              onClick={() => onOpenInputHub('upload')}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
            >
              <Upload className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
              <span>Upload CSV</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openAddFormForSection(section)}
            aria-expanded={formOpen}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            {formOpen && !editingTxId ? (
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{primaryCtaLabel[section]}</span>
          </button>
        </div>
      </section>

      {/* 2. Clear Separation Banner when an Uploaded CSV Dataset is Active */}
      {isCsvActive && unifiedAnalysis && csvSummary && (
        <section
          aria-label="Uploaded CSV notice"
          className="card-surface border-[#16C79A]/35 p-5"
        >
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#16C79A]">
                <FileSpreadsheet className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Uploaded CSV Active: {unifiedAnalysis.session.session_name}</span>
              </div>
              <p className="text-xs text-[#91A49A] [overflow-wrap:anywhere]">
                Dashboard metrics use this CSV ({unifiedAnalysis.session.analysis_period || 'uploaded'}). Entries below stay separate in your Manual Ledger.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setCsvPreviewOpen((prev) => !prev)}
              aria-expanded={csvPreviewOpen}
              className="btn-secondary inline-flex shrink-0 items-center justify-center gap-1.5 px-3 py-2 text-xs"
            >
              <span>{csvPreviewOpen ? 'Hide CSV totals' : 'View CSV totals'}</span>
              {csvPreviewOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2.5 border-t border-[#24372E] pt-3 sm:grid-cols-3">
            <div className="card-subtle px-3.5 py-2.5">
              <p className="text-[11px] text-[#91A49A]">CSV Monthly Income</p>
              <p className="text-base font-bold tabular-nums text-[#16C79A]">
                {formatInr(csvSummary.cashflow.confirmed_income)}
              </p>
            </div>
            <div className="card-subtle px-3.5 py-2.5">
              <p className="text-[11px] text-[#91A49A]">CSV Monthly Expenses</p>
              <p className="text-base font-bold tabular-nums text-[#E47777]">
                {formatInr(csvSummary.cashflow.recorded_expenses)}
              </p>
            </div>
            <div className="card-subtle px-3.5 py-2.5">
              <p className="text-[11px] text-[#91A49A]">CSV Available Surplus</p>
              <p
                className={`text-base font-bold tabular-nums ${
                  csvSummary.cashflow.available_balance < 0 ? 'text-[#E47777]' : 'text-[#16C79A]'
                }`}
              >
                {formatInr(csvSummary.cashflow.available_balance)}
              </p>
            </div>
          </div>

          {csvPreviewOpen && csvSummary.monthly_series.length > 0 && (
            <div className="mt-3 overflow-x-auto border-t border-[#24372E] pt-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#91A49A]">
                Uploaded CSV Monthly Totals ({csvSummary.monthly_series.length} months)
              </p>
              <table className="w-full min-w-[460px] text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#24372E] text-[#66796F]">
                    <th className="py-1.5 pr-3 font-medium">Month</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Income</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Expenses</th>
                    <th className="py-1.5 pr-3 text-right font-medium">Repayments</th>
                    <th className="py-1.5 text-right font-medium">Monthly Surplus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2E26]">
                  {csvSummary.monthly_series.map((row) => {
                    const netSurplus = row.income - row.expenses - row.repayments;
                    return (
                      <tr key={row.month}>
                        <td className="py-1.5 pr-3 font-semibold text-[#E7F0EA]">{row.month}</td>
                        <td className="py-1.5 pr-3 text-right text-[#16C79A]">{formatInr(row.income)}</td>
                        <td className="py-1.5 pr-3 text-right text-[#E47777]">{formatInr(row.expenses)}</td>
                        <td className="py-1.5 pr-3 text-right text-[#91A49A]">{formatInr(row.repayments)}</td>
                        <td
                          className={`py-1.5 text-right font-semibold ${
                            netSurplus < 0 ? 'text-[#E47777]' : 'text-[#16C79A]'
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

      {/* 3. Dark 3-Card Summary KPIs */}
      <section aria-label="Manual household ledger totals" className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Shared Income</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#16C79A]">
            {formatInr(ledgerSummary.sharedIncome)}
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Shared Expenses</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#E47777]">
            {formatInr(ledgerSummary.sharedExpenses)}
          </p>
          {ledgerSummary.privateCount > 0 && (
            <p className="mt-1 text-[11px] text-[#66796F]">{ledgerSummary.privateCount} private excluded</p>
          )}
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Net Balance</p>
          <p
            className={`mt-1 text-2xl font-bold tabular-nums ${
              ledgerSummary.netBalance < 0 ? 'text-[#E47777]' : 'text-[#E7F0EA]'
            }`}
          >
            {formatInr(ledgerSummary.netBalance)}
          </p>
          <p className="mt-1 text-[11px] text-[#66796F] tabular-nums">
            Bills: {formatInr(ledgerSummary.unpaidBillsTotal)} · EMIs: {formatInr(ledgerSummary.activeEmiTotal)}/mo
          </p>
        </div>
      </section>

      {/* 4. Money Sub-Section Tabs */}
      <div
        role="tablist"
        aria-label="Money sections"
        className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-[#24372E] bg-[#121E19] p-1"
      >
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
              className={`inline-flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#142921] text-[#16C79A]'
                  : 'text-[#91A49A] hover:text-[#E7F0EA]'
              }`}
            >
              <span>{label}</span>
              {key === 'bills' && ledgerSummary.overdueBillsCount > 0 && (
                <span className="rounded bg-[#E47777]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#E47777]">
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
          className="flex items-start gap-2 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 px-4 py-3 text-sm text-[#E47777]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* 5. Guided Contextual Entry / Edit Panel */}
      {formOpen && (
        <div ref={formPanelRef} className="card-surface border-[#16C79A]/40 p-5 sm:p-6">
          {section === 'transactions' && (
            <form onSubmit={handleSaveTransaction} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
                <h3 className="text-base font-semibold text-[#E7F0EA]">
                  {editingTxId ? 'Edit entry' : 'New income or expense'}
                </h3>
                <button
                  type="button"
                  onClick={() => resetTxForm(false)}
                  aria-label="Close transaction form"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#24372E] text-[#91A49A] hover:bg-[#172720] hover:text-[#E7F0EA]"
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
                    className={`rounded-lg border py-2 text-xs font-semibold transition-colors ${
                      txType === t
                        ? t === 'income'
                          ? 'border-[#16C79A] bg-[#16C79A] text-[#06140F]'
                          : 'border-[#E47777] bg-[#E47777] text-[#06140F]'
                        : 'border-[#24372E] bg-[#172720] text-[#91A49A] hover:text-[#E7F0EA]'
                    }`}
                  >
                    {t === 'income' ? 'Income (+)' : 'Expense (-)'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="tx-amount" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="tx-category" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="tx-date" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="tx-member" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="tx-mode" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="tx-desc" className="mb-1 block text-xs font-medium text-[#91A49A]">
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

              <div className="flex flex-col gap-3 rounded-lg border border-[#24372E] bg-[#172720] p-3.5 sm:flex-row sm:items-center sm:gap-6">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#91A49A]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#16C79A]"
                    checked={txRecurring}
                    onChange={(e) => setTxRecurring(e.target.checked)}
                  />
                  <span>Repeats every month</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#91A49A]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-[#16C79A]"
                    checked={txPrivate}
                    onChange={(e) => setTxPrivate(e.target.checked)}
                  />
                  <span>Private entry (exclude from shared household totals)</span>
                </label>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2 text-xs">
                  {busy ? 'Saving...' : editingTxId ? 'Update Entry' : 'Save Transaction'}
                </button>
                <button type="button" onClick={() => resetTxForm(false)} className="btn-secondary px-4 py-2 text-xs">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {section === 'bills' && (
            <form onSubmit={handleCreateBill} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
                <h3 className="text-base font-semibold text-[#E7F0EA]">New recurring bill</h3>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label="Close bill form"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#24372E] text-[#91A49A] hover:bg-[#172720]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="bill-title" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="bill-amount" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="bill-due" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="bill-frequency" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="bill-category" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="bill-member" className="mb-1 block text-xs font-medium text-[#91A49A]">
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

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#91A49A]">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#16C79A]"
                  checked={billAutopay}
                  onChange={(e) => setBillAutopay(e.target.checked)}
                />
                <span>Auto-pay / UPI Autopay mandate enabled</span>
              </label>

              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2 text-xs">
                  {busy ? 'Saving...' : 'Save Bill'}
                </button>
                <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary px-4 py-2 text-xs">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {section === 'loans' && (
            <form onSubmit={handleCreateLoan} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
                <h3 className="text-base font-semibold text-[#E7F0EA]">New loan &amp; EMI</h3>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label="Close loan form"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#24372E] text-[#91A49A] hover:bg-[#172720]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="loan-lender" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-type" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-member" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-principal" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-outstanding" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-emi" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-rate" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-tenure" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="loan-remaining" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2 text-xs">
                  {busy ? 'Saving...' : 'Save Loan'}
                </button>
                <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary px-4 py-2 text-xs">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {section === 'ious' && (
            <form onSubmit={handleCreateIou} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
                <h3 className="text-base font-semibold text-[#E7F0EA]">New family IOU</h3>
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  aria-label="Close IOU form"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#24372E] text-[#91A49A] hover:bg-[#172720]"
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
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      iouDirection === dir
                        ? dir === 'lent'
                          ? 'border-[#16C79A] bg-[#16C79A] text-[#06140F]'
                          : 'border-[#E47777] bg-[#E47777] text-[#06140F]'
                        : 'border-[#24372E] bg-[#172720] text-[#91A49A] hover:text-[#E7F0EA]'
                    }`}
                  >
                    {dir === 'lent' ? 'We Lent (Owed to us)' : 'We Borrowed (We owe)'}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label htmlFor="iou-person" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="iou-amount" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="iou-member" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="iou-due" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                  <label htmlFor="iou-notes" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <button type="submit" disabled={busy} className="btn-primary px-5 py-2 text-xs">
                  {busy ? 'Saving...' : 'Save Family IOU'}
                </button>
                <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary px-4 py-2 text-xs">
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* 6. Active Section Content */}
      {section === 'transactions' && (
        <>
          <section aria-label="Transaction history" className="card-surface p-5">
            <div className="flex flex-col gap-3 border-b border-[#24372E] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#E7F0EA]">Transactions</h3>
                  <p className="text-[11px] text-[#66796F]">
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

              {/* Search & Inline Filter Strip (My-ui.docx Page 6) */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66796F]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search transactions"
                    placeholder="Search description or category..."
                    className="input-field !pl-9"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                <div className="flex shrink-0 rounded-lg border border-[#24372E] bg-[#172720] p-0.5" role="group" aria-label="Filter by type">
                  {(
                    [
                      ['all', 'All Type'],
                      ['expense', 'Expenses'],
                      ['income', 'Income'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setFilterType(val)}
                      aria-pressed={filterType === val}
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                        filterType === val
                          ? 'bg-[#121E19] text-[#16C79A]'
                          : 'text-[#91A49A] hover:text-[#E7F0EA]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((v) => !v)}
                  className={`btn-secondary inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs ${
                    filterCategory !== 'all' || filterMember !== 'all' || filterPrivacy !== 'all'
                      ? 'border-[#16C79A]/50 text-[#16C79A]'
                      : ''
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filters</span>
                </button>
              </div>

              {filtersOpen && (
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-[#24372E] bg-[#172720] p-3 sm:grid-cols-3">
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
              )}
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="mt-4 rounded-lg border border-dashed border-[#24372E] bg-[#172720] p-8 text-center">
                <p className="text-sm font-medium text-[#E7F0EA]">No matching transactions found.</p>
                <p className="mt-1 text-xs text-[#91A49A]">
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
                {/* Desktop / Tablet Clean Transaction Table (My-ui.docx Page 6) */}
                <div className="mt-3 hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#24372E] text-[10px] uppercase tracking-wider text-[#66796F]">
                        <th className="py-2.5 pr-3 font-medium">Transaction</th>
                        <th className="py-2.5 pr-3 font-medium">Category</th>
                        <th className="py-2.5 pr-3 font-medium">Date</th>
                        <th className="py-2.5 pr-3 text-right font-medium">Amount</th>
                        <th className="py-2.5 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D2E26]">
                      {filteredTransactions.map((tx) => (
                        <tr key={tx.id} className="transition-colors hover:bg-[#172720]/60">
                          <td className="py-3 pr-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-[#E7F0EA]">{tx.description || tx.category}</span>
                              {tx.is_private && (
                                <span className="inline-flex items-center gap-1 rounded bg-[#172720] px-1.5 py-0.5 text-[10px] font-medium text-[#91A49A]">
                                  <Lock className="h-3 w-3" aria-hidden="true" />
                                  Private
                                </span>
                              )}
                              {tx.is_recurring && (
                                <span className="inline-flex items-center gap-1 rounded bg-[#142921] px-1.5 py-0.5 text-[10px] font-medium text-[#16C79A]">
                                  <Repeat className="h-3 w-3" aria-hidden="true" />
                                  Monthly
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-[#66796F]">
                              {tx.payment_mode} · {tx.member_name || 'Shared'}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            <span className="inline-block rounded-full border border-[#24372E] bg-[#172720] px-2.5 py-0.5 text-[11px] text-[#91A49A]">
                              {tx.category}
                            </span>
                          </td>
                          <td className="whitespace-nowrap py-3 pr-3 text-[#91A49A]">
                            {formatDateShort(tx.transaction_date)}
                          </td>
                          <td
                            className={`whitespace-nowrap py-3 pr-3 text-right font-semibold ${
                              tx.type === 'income' ? 'text-[#16C79A]' : 'text-[#E47777]'
                            }`}
                          >
                            {tx.type === 'income' ? '+' : '-'}
                            {formatInr(tx.amount)}
                          </td>
                          <td className="whitespace-nowrap py-3 text-right">
                            <div className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => startEditTx(tx)}
                                aria-label={`Edit ${tx.description || tx.category}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#91A49A] hover:bg-[#172720] hover:text-[#E7F0EA]"
                              >
                                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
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
                                aria-label={`Delete ${tx.description || tx.category}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#E47777] hover:bg-[#E47777]/15"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Card List */}
                <ul className="mt-4 space-y-3 md:hidden">
                  {filteredTransactions.map((tx) => (
                    <li key={tx.id} className="card-subtle p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-[#E7F0EA] [overflow-wrap:anywhere]">
                            {tx.description || tx.category}
                          </p>
                          <p className="mt-0.5 text-xs text-[#66796F]">
                            {formatDateShort(tx.transaction_date)} · {tx.category} · {tx.payment_mode}
                          </p>
                        </div>
                        <span
                          className={`shrink-0 text-sm font-bold tabular-nums ${
                            tx.type === 'income' ? 'text-[#16C79A]' : 'text-[#E47777]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatInr(tx.amount)}
                        </span>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#91A49A]">
                        <span className="rounded-full border border-[#24372E] bg-[#121E19] px-2.5 py-0.5">
                          {tx.member_name || 'Shared'}
                        </span>
                        {tx.is_private && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#24372E] bg-[#121E19] px-2.5 py-0.5 font-medium text-[#E7F0EA]">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            Private
                          </span>
                        )}
                        {tx.is_recurring && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#142921] px-2.5 py-0.5 font-medium text-[#16C79A]">
                            <Repeat className="h-3 w-3" aria-hidden="true" />
                            Monthly
                          </span>
                        )}
                      </div>

                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#24372E] pt-3">
                        <button
                          type="button"
                          onClick={() => startEditTx(tx)}
                          className="btn-secondary inline-flex min-h-[38px] items-center justify-center gap-1.5 text-xs"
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
                          className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#24372E] bg-[#121E19] text-xs font-semibold text-[#E47777] hover:border-[#E47777]/50"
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

          {/* Spending Breakdown Category Cards (My-ui.docx Page 6) */}
          {ledgerSummary.categoryBreakdown.length > 0 && (
            <section aria-label="Spending breakdown by category" className="card-surface space-y-4 p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#E7F0EA]">Spending Breakdown</h3>
                <span className="text-[11px] text-[#66796F]">
                  {ledgerSummary.categoryBreakdown.length} categories
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {ledgerSummary.categoryBreakdown.map((item) => (
                  <div key={item.category} className="card-subtle space-y-2 p-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#E7F0EA]">{item.category}</span>
                      <span className="shrink-0 tabular-nums text-[#91A49A]">
                        <strong className="text-[#E7F0EA]">{formatInr(item.amount)}</strong>{' '}
                        <span className="text-[10px] text-[#66796F]">{item.sharePct}%</span>
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[#121E19]">
                      <div
                        className="h-full rounded-full bg-[#16C79A]"
                        style={{ width: `${Math.min(100, Math.max(4, item.sharePct))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {section === 'bills' && (
        <section aria-label="Household bills and reminders" className="card-surface p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Household Bills</h3>
            <span className="rounded-full border border-[#24372E] bg-[#172720] px-2.5 py-0.5 text-xs font-semibold text-[#91A49A] tabular-nums">
              {ledgerSummary.unpaidBillsCount} unpaid · {formatInr(ledgerSummary.unpaidBillsTotal)}
            </span>
          </div>

          {bills.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#24372E] bg-[#172720] p-8 text-center">
              <p className="text-sm font-medium text-[#E7F0EA]">No recurring bills recorded yet.</p>
              <p className="mt-1 text-xs text-[#91A49A]">Add rent, utility, broadband, or society maintenance reminders.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {bills.map((bill) => {
                const styleMeta = BILL_STATUS_STYLE[bill.status];
                const ownerName = bill.member_id ? memberNameById.get(bill.member_id) : null;
                return (
                  <li
                    key={bill.id}
                    className={`flex flex-col justify-between gap-3 rounded-lg border bg-[#172720] p-4 sm:flex-row sm:items-center ${styleMeta.borderClass}`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-semibold text-[#E7F0EA]">{bill.title}</h4>
                        <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${styleMeta.badgeClass}`}>
                          {styleMeta.label}
                        </span>
                        {bill.is_autopay && (
                          <span className="rounded bg-[#121E19] px-2 py-0.5 text-[11px] text-[#91A49A]">
                            Auto-pay
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#66796F]">
                        {bill.category} · {bill.frequency} · Due {formatDateShort(bill.next_due_date)}
                        {ownerName ? ` · ${ownerName}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                      <span className="text-base font-bold tabular-nums text-[#E7F0EA]">
                        {formatInr(bill.amount)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleBillStatus(bill)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            bill.status === 'paid'
                              ? 'border border-[#16C79A]/30 bg-[#16C79A]/15 text-[#16C79A]'
                              : 'btn-secondary'
                          }`}
                        >
                          {bill.status === 'paid' ? 'Paid ✓' : 'Mark Paid'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setPendingDelete({ kind: 'bills', id: bill.id, label: bill.title })}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#24372E] bg-[#121E19] px-3 py-1.5 text-xs font-medium text-[#E47777] hover:border-[#E47777]/50"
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
        <section aria-label="Active and closed loans" className="card-surface p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Loans &amp; EMIs</h3>
            <span className="rounded-full border border-[#16C79A]/30 bg-[#16C79A]/15 px-2.5 py-0.5 text-xs font-semibold text-[#16C79A] tabular-nums">
              Active EMIs: {formatInr(ledgerSummary.activeEmiTotal)}/mo
            </span>
          </div>

          {loans.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#24372E] bg-[#172720] p-8 text-center">
              <p className="text-sm font-medium text-[#E7F0EA]">No loans or EMIs recorded.</p>
              <p className="mt-1 text-xs text-[#91A49A]">Add home, vehicle, education, or personal loans to include their EMIs.</p>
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
                  <li key={loan.id} className="card-subtle p-5">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-semibold text-[#E7F0EA]">
                            {loan.lender_name} · {loan.loan_type}
                          </h4>
                          <span
                            className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                              loan.status === 'active'
                                ? 'bg-[#D9B66F]/15 text-[#D9B66F]'
                                : 'bg-[#16C79A]/15 text-[#16C79A]'
                            }`}
                          >
                            {loan.status === 'active' ? 'Active' : 'Closed'}
                          </span>
                        </div>
                        <p className="text-xs text-[#91A49A]">
                          {loan.annual_interest_rate}% interest p.a. · {loan.remaining_months} of {loan.tenure_months} months left
                          {borrowerName ? ` · ${borrowerName}` : ''}
                        </p>
                      </div>

                      <div className="tabular-nums sm:text-right">
                        <p className="text-base font-bold text-[#E7F0EA]">EMI: {formatInr(loan.emi_amount)}/mo</p>
                        <p className="text-xs text-[#91A49A]">
                          Balance left: {formatInr(loan.outstanding_principal)}
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 space-y-1.5">
                      <div className="flex items-center justify-between text-xs text-[#91A49A] tabular-nums">
                        <span>Principal repaid ({repaidPct}%)</span>
                        <span>
                          {formatInr(repaidAmount)} of {formatInr(loan.principal_amount)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#121E19]">
                        <div
                          className="h-full rounded-full bg-[#16C79A] transition-all"
                          style={{ width: `${repaidPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleLoanStatus(loan)}
                        className="btn-secondary px-3 py-1.5 text-xs font-semibold"
                      >
                        {loan.status === 'active' ? 'Mark Closed' : 'Reopen Loan'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingDelete({ kind: 'loans', id: loan.id, label: loan.lender_name })}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#24372E] bg-[#121E19] px-3 py-1.5 text-xs font-medium text-[#E47777] hover:border-[#E47777]/50"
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
        <section aria-label="Family IOUs ledger" className="card-surface p-5">
          <div className="mb-4 flex flex-col justify-between gap-3 border-b border-[#24372E] pb-4 sm:flex-row sm:items-center">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Family IOUs</h3>
            <div className="flex flex-wrap gap-2 text-xs tabular-nums">
              <span className="rounded border border-[#16C79A]/30 bg-[#16C79A]/15 px-3 py-1 font-semibold text-[#16C79A]">
                Owed to us: {formatInr(ledgerSummary.openOwedToUs)}
              </span>
              <span className="rounded border border-[#E47777]/30 bg-[#E47777]/15 px-3 py-1 font-semibold text-[#E47777]">
                We owe: {formatInr(ledgerSummary.openWeOwe)}
              </span>
            </div>
          </div>

          {ious.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#24372E] bg-[#172720] p-8 text-center">
              <p className="text-sm font-medium text-[#E7F0EA]">No family IOUs recorded.</p>
              <p className="mt-1 text-xs text-[#91A49A]">Record friendly loans given or received so nothing is forgotten.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {ious.map((iou) => {
                const linkedMember = iou.from_member_id ? memberNameById.get(iou.from_member_id) : null;
                return (
                  <li
                    key={iou.id}
                    className="card-subtle flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="font-semibold text-[#E7F0EA]">
                        {iou.direction === 'lent' ? 'Lent to ' : 'Borrowed from '}
                        {iou.counterparty_name}
                      </p>
                      <p className="text-xs text-[#91A49A]">
                        {iou.due_date ? `Due ${formatDateShort(iou.due_date)}` : 'No due date'}
                        {linkedMember ? ` · ${linkedMember}` : ''}
                        {iou.notes ? ` · ${iou.notes}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                      <span
                        className={`text-base font-bold tabular-nums ${
                          iou.is_settled
                            ? 'text-[#66796F] line-through'
                            : iou.direction === 'lent'
                              ? 'text-[#16C79A]'
                              : 'text-[#E47777]'
                        }`}
                      >
                        {formatInr(iou.amount)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggleIouSettled(iou)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            iou.is_settled
                              ? 'border border-[#16C79A]/30 bg-[#16C79A]/15 text-[#16C79A]'
                              : 'btn-secondary'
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
                          className="inline-flex items-center gap-1 rounded-lg border border-[#24372E] bg-[#121E19] px-3 py-1.5 text-xs font-medium text-[#E47777] hover:border-[#E47777]/50"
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
