import React, { useMemo, useState } from 'react';
import { CheckCircle2, Edit3, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateShort, formatInr } from '../lib/format';
import type { Bill, HouseholdMember, Iou, Loan, Transaction } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';

interface MoneyTabProps {
  householdId: string;
  members: HouseholdMember[];
  transactions: Transaction[];
  bills: Bill[];
  loans: Loan[];
  ious: Iou[];
  onRefresh: () => Promise<void>;
}

type MoneySection = 'transactions' | 'bills' | 'loans' | 'ious';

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

export const MoneyTab: React.FC<MoneyTabProps> = ({
  householdId,
  members,
  transactions,
  bills,
  loans,
  ious,
  onRefresh,
}) => {
  const [section, setSection] = useState<MoneySection>('transactions');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters
  const [filterType, setFilterType] = useState<string>('all');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [filterMember, setFilterMember] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Transaction Create/Edit form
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

  // Bill Form
  const [billTitle, setBillTitle] = useState('');
  const [billCategory, setBillCategory] = useState('Utilities');
  const [billAmount, setBillAmount] = useState('');
  const [billDueDate, setBillDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [billFrequency, setBillFrequency] = useState<Bill['frequency']>('monthly');
  const [billAutopay, setBillAutopay] = useState(false);

  // Loan Form
  const [lenderName, setLenderName] = useState('');
  const [loanType, setLoanType] = useState('Home Loan');
  const [loanPrincipal, setLoanPrincipal] = useState('');
  const [loanOutstanding, setLoanOutstanding] = useState('');
  const [loanRate, setLoanRate] = useState('8.5');
  const [loanEmi, setLoanEmi] = useState('');
  const [loanTenure, setLoanTenure] = useState('60');

  // IOU Form
  const [iouCounterparty, setIouCounterparty] = useState('');
  const [iouDirection, setIouDirection] = useState<'lent' | 'borrowed'>('lent');
  const [iouAmount, setIouAmount] = useState('');
  const [iouDueDate, setIouDueDate] = useState('');
  const [iouMemberId, setIouMemberId] = useState<string>(members[0]?.id || '');
  const [iouNotes, setIouNotes] = useState('');

  // Confirm delete state
  const [pendingDelete, setPendingDelete] = useState<{ kind: MoneySection; id: string; label: string } | null>(null);

  const ledgerSummary = useMemo(() => {
    const sharedIncome = transactions
      .filter((t) => t.type === 'income' && t.included_in_household_totals)
      .reduce((acc, t) => acc + t.amount, 0);
    const sharedExpenses = transactions
      .filter((t) => t.type === 'expense' && t.included_in_household_totals)
      .reduce((acc, t) => acc + t.amount, 0);
    const unpaidBillsTotal = bills.filter((b) => b.status !== 'paid').reduce((acc, b) => acc + b.amount, 0);
    const activeEmiTotal = loans.filter((l) => l.status === 'active').reduce((acc, l) => acc + l.emi_amount, 0);
    return { sharedIncome, sharedExpenses, unpaidBillsTotal, activeEmiTotal };
  }, [transactions, bills, loans]);

  const filteredTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (filterType !== 'all' && tx.type !== filterType) return false;
      if (filterCategory !== 'all' && tx.category !== filterCategory) return false;
      if (filterMember !== 'all' && (tx.member_id || '') !== filterMember) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (!tx.description.toLowerCase().includes(q) && !tx.category.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [transactions, filterType, filterCategory, filterMember, searchQuery]);

  const resetTxForm = () => {
    setEditingTxId(null);
    setTxAmount('');
    setTxDesc('');
    setTxRecurring(false);
    setTxPrivate(false);
  };

  const startEditTx = (tx: Transaction) => {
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
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Please enter a valid positive amount.');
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
      resetTxForm();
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
      setError('Enter a bill title and valid positive amount.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.createBill(householdId, {
        member_id: txMemberId || null,
        title: billTitle.trim(),
        category: billCategory,
        amount: amt,
        due_day: new Date(billDueDate).getDate() || 5,
        next_due_date: billDueDate,
        frequency: billFrequency,
        is_autopay: billAutopay,
        status: 'upcoming',
      });
      setBillTitle('');
      setBillAmount('');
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
    const out = Number(loanOutstanding || loanPrincipal);
    const r = Number(loanRate);
    const emi = Number(loanEmi);
    const tenure = Number(loanTenure);
    if (!lenderName.trim() || p <= 0 || emi < 0 || tenure <= 0) {
      setError('Please enter valid loan details.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.createLoan(householdId, {
        member_id: txMemberId || null,
        lender_name: lenderName.trim(),
        loan_type: loanType,
        principal_amount: p,
        outstanding_principal: out,
        annual_interest_rate: r,
        emi_amount: emi,
        tenure_months: tenure,
        remaining_months: tenure,
        next_emi_date: new Date().toISOString().slice(0, 10),
        status: 'active',
      });
      setLenderName('');
      setLoanPrincipal('');
      setLoanOutstanding('');
      setLoanEmi('');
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
    if (!iouCounterparty.trim() || amt <= 0) {
      setError('Enter counterparty name and a valid IOU amount.');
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
      setIouNotes('');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add family IOU.');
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
      setPendingDelete(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Horizontal Ledger Summary */}
      <div className="hero-header-wash space-y-4 p-5">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] sm:text-xl">Money Management</h2>
          <p className="text-xs text-[#475569]">
            Record shared or private transactions, track recurring bills, manage active loan EMIs, and settle family IOUs.
          </p>
        </div>

        <HorizontalScrollStrip ariaLabel="Money ledger summary" itemGapClass="gap-3">
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Shared Income</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-[#059669]">{formatInr(ledgerSummary.sharedIncome)}</p>
          </div>
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Shared Expenses</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-[#0F172A]">{formatInr(ledgerSummary.sharedExpenses)}</p>
          </div>
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Unpaid Bills</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-[#4F46E5]">{formatInr(ledgerSummary.unpaidBillsTotal)}</p>
          </div>
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Monthly Loan EMIs</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-[#0F172A]">{formatInr(ledgerSummary.activeEmiTotal)}</p>
          </div>
        </HorizontalScrollStrip>
      </div>

      {/* Horizontal Sub-Navigation Pills */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ['transactions', `Transactions (${transactions.length})`],
            ['bills', `Bills & Recurring (${bills.length})`],
            ['loans', `Loans & EMIs (${loans.length})`],
            ['ious', `Family IOUs (${ious.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSection(key)}
            className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition ${
              section === key
                ? 'bg-[#4F46E5] text-white shadow-sm'
                : 'border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {/* TRANSACTIONS */}
      {section === 'transactions' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form onSubmit={handleSaveTransaction} className="card-surface h-fit space-y-3 p-5">
            <h3 className="text-base font-bold text-[#0F172A]">
              {editingTxId ? 'Edit Transaction' : 'Add Income or Expense'}
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {(['expense', 'income'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTxType(t);
                    if (t === 'income') setTxCategory('Salary');
                  }}
                  className={`rounded-xl border py-2 text-xs font-semibold capitalize transition ${
                    txType === t
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0F172A]">Family Member</label>
              <select className="input-field" value={txMemberId} onChange={(e) => setTxMemberId(e.target.value)}>
                <option value="">Household Shared</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.relationship})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Category</label>
                <select className="input-field" value={txCategory} onChange={(e) => setTxCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Amount (INR)</label>
                <input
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
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Date</label>
                <input type="date" required className="input-field" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Payment Mode</label>
                <select
                  className="input-field"
                  value={txMode}
                  onChange={(e) => setTxMode(e.target.value as Transaction['payment_mode'])}
                >
                  {['UPI', 'Bank Transfer', 'Cash', 'Debit Card', 'Credit Card', 'Auto-Debit', 'Other'].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0F172A]">Description</label>
              <input
                type="text"
                className="input-field"
                value={txDesc}
                onChange={(e) => setTxDesc(e.target.value)}
                placeholder="e.g. Weekly vegetables, BESCOM bill"
              />
            </div>
            <div className="flex flex-col gap-2 pt-1 text-xs text-[#475569]">
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={txRecurring} onChange={(e) => setTxRecurring(e.target.checked)} />
                Recurring monthly entry
              </label>
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={txPrivate} onChange={(e) => setTxPrivate(e.target.checked)} />
                Keep private (exclude from shared household totals)
              </label>
            </div>
            <div className="flex gap-2 pt-2">
              <button type="submit" disabled={busy} className="btn-primary flex-1 py-2 text-sm">
                {editingTxId ? 'Update Entry' : 'Save Transaction'}
              </button>
              {editingTxId && (
                <button type="button" onClick={resetTxForm} className="btn-secondary px-3 py-2 text-sm">
                  Cancel
                </button>
              )}
            </div>
          </form>

          <div className="card-surface p-5 lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-bold text-[#0F172A]">Transaction History</h3>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="Search description..."
                  className="input-field w-40 sm:w-44"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <select className="input-field w-28" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
                  <option value="all">All Types</option>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
                <select className="input-field w-36" value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)}>
                  <option value="all">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select className="input-field w-32" value={filterMember} onChange={(e) => setFilterMember(e.target.value)}>
                  <option value="all">All Members</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-8 text-center text-sm text-[#475569]">
                No matching transactions found. Add an entry using the form.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm tabular-nums">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-xs uppercase text-[#64748B]">
                      <th className="py-2 pr-2">Date</th>
                      <th className="py-2 pr-2">Details</th>
                      <th className="py-2 pr-2">Member</th>
                      <th className="py-2 pr-2 text-right">Amount</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {filteredTransactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5 pr-2 text-xs text-[#64748B]">{formatDateShort(tx.transaction_date)}</td>
                        <td className="py-2.5 pr-2">
                          <p className="font-semibold text-[#0F172A]">{tx.description || tx.category}</p>
                          <p className="text-xs text-[#64748B]">
                            {tx.category} · {tx.payment_mode}
                            {tx.is_private ? ' · Private (excluded)' : ''}
                          </p>
                        </td>
                        <td className="py-2.5 pr-2 text-xs text-[#475569]">{tx.member_name || 'Shared'}</td>
                        <td
                          className={`py-2.5 pr-2 text-right font-bold ${
                            tx.type === 'income' ? 'text-[#059669]' : 'text-[#0F172A]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatInr(tx.amount)}
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => startEditTx(tx)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#4F46E5] hover:bg-[#EEF2FF]"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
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
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* BILLS */}
      {section === 'bills' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateBill} className="card-surface h-fit space-y-3 p-5">
            <h3 className="text-base font-bold text-[#0F172A]">Add Recurring Bill</h3>
            <input
              type="text"
              required
              className="input-field"
              placeholder="Bill title (e.g. Gas Cylinder / Wi-Fi)"
              value={billTitle}
              onChange={(e) => setBillTitle(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                required
                min="1"
                className="input-field"
                placeholder="Amount (INR)"
                value={billAmount}
                onChange={(e) => setBillAmount(e.target.value)}
              />
              <select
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
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                className="input-field"
                placeholder="Category"
                value={billCategory}
                onChange={(e) => setBillCategory(e.target.value)}
              />
              <input
                type="date"
                required
                className="input-field"
                value={billDueDate}
                onChange={(e) => setBillDueDate(e.target.value)}
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-[#475569]">
              <input type="checkbox" checked={billAutopay} onChange={(e) => setBillAutopay(e.target.checked)} />
              Auto-pay / mandate enabled
            </label>
            <button type="submit" disabled={busy} className="btn-primary w-full py-2 text-sm">
              <Plus className="mr-1 inline h-4 w-4" />
              Add Bill
            </button>
          </form>

          <div className="card-surface p-5 lg:col-span-2">
            <h3 className="mb-4 text-base font-bold text-[#0F172A]">Household Bills &amp; Reminders</h3>
            {bills.length === 0 ? (
              <p className="text-sm text-[#475569]">No recurring bills recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {bills.map((bill) => (
                  <div
                    key={bill.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] p-4"
                  >
                    <div>
                      <p className="font-semibold text-[#0F172A]">{bill.title}</p>
                      <p className="text-xs text-[#64748B]">
                        {bill.category} · {bill.frequency} · Due {formatDateShort(bill.next_due_date)}
                        {bill.is_autopay ? ' · Auto-pay' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span className="font-bold text-[#0F172A]">{formatInr(bill.amount)}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateBill(householdId, bill.id, {
                            status: bill.status === 'paid' ? 'upcoming' : 'paid',
                          });
                          await onRefresh();
                        }}
                        className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          bill.status === 'paid'
                            ? 'border-[#059669] bg-[#059669] text-white'
                            : bill.status === 'overdue'
                              ? 'border-[#FECACA] bg-[#FEF2F2] text-[#DC2626]'
                              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A]'
                        }`}
                      >
                        {bill.status === 'paid' ? 'Paid' : 'Mark Paid'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete({ kind: 'bills', id: bill.id, label: bill.title })}
                        className="text-xs font-medium text-[#DC2626] hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* LOANS */}
      {section === 'loans' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateLoan} className="card-surface h-fit space-y-3 p-5">
            <h3 className="text-base font-bold text-[#0F172A]">Add Loan &amp; EMI</h3>
            <input
              type="text"
              required
              className="input-field"
              placeholder="Lender name"
              value={lenderName}
              onChange={(e) => setLenderName(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                className="input-field"
                placeholder="Loan type"
                value={loanType}
                onChange={(e) => setLoanType(e.target.value)}
              />
              <input
                type="number"
                step="0.01"
                required
                className="input-field"
                placeholder="Interest % p.a."
                value={loanRate}
                onChange={(e) => setLoanRate(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                required
                min="1"
                className="input-field"
                placeholder="Original Principal"
                value={loanPrincipal}
                onChange={(e) => setLoanPrincipal(e.target.value)}
              />
              <input
                type="number"
                min="0"
                className="input-field"
                placeholder="Outstanding"
                value={loanOutstanding}
                onChange={(e) => setLoanOutstanding(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                required
                min="0"
                className="input-field"
                placeholder="Monthly EMI (INR)"
                value={loanEmi}
                onChange={(e) => setLoanEmi(e.target.value)}
              />
              <input
                type="number"
                required
                min="1"
                className="input-field"
                placeholder="Tenure (months)"
                value={loanTenure}
                onChange={(e) => setLoanTenure(e.target.value)}
              />
            </div>
            <button type="submit" disabled={busy} className="btn-primary w-full py-2 text-sm">
              Add Loan
            </button>
          </form>

          <div className="card-surface p-5 lg:col-span-2">
            <h3 className="mb-4 text-base font-bold text-[#0F172A]">Active &amp; Closed Loans</h3>
            {loans.length === 0 ? (
              <p className="text-sm text-[#475569]">No loans or EMIs recorded.</p>
            ) : (
              <div className="space-y-3">
                {loans.map((loan) => (
                  <div key={loan.id} className="rounded-xl border border-[#E2E8F0] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="font-semibold text-[#0F172A]">
                          {loan.lender_name} · {loan.loan_type}
                        </h4>
                        <p className="text-xs text-[#64748B]">
                          Interest: {loan.annual_interest_rate}% p.a. · {loan.remaining_months}/{loan.tenure_months} months left
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="text-sm font-bold text-[#0F172A]">EMI: {formatInr(loan.emi_amount)}/mo</p>
                        <p className="text-xs text-[#64748B]">
                          Outstanding: {formatInr(loan.outstanding_principal)}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 flex justify-end gap-3">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateLoan(householdId, loan.id, {
                            status: loan.status === 'active' ? 'closed' : 'active',
                          });
                          await onRefresh();
                        }}
                        className="btn-secondary px-3 py-1 text-xs"
                      >
                        {loan.status === 'active' ? 'Mark Closed' : 'Reopen'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete({ kind: 'loans', id: loan.id, label: loan.lender_name })}
                        className="text-xs font-medium text-[#DC2626] hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* FAMILY IOUs */}
      {section === 'ious' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form onSubmit={handleCreateIou} className="card-surface h-fit space-y-3 p-5">
            <h3 className="text-base font-bold text-[#0F172A]">Record Family IOU</h3>
            <div className="grid grid-cols-2 gap-2">
              {(['lent', 'borrowed'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setIouDirection(dir)}
                  className={`rounded-xl border py-2 text-xs font-semibold capitalize ${
                    iouDirection === dir
                      ? 'border-[#4F46E5] bg-[#4F46E5] text-white'
                      : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569]'
                  }`}
                >
                  {dir === 'lent' ? 'We Lent' : 'We Borrowed'}
                </button>
              ))}
            </div>
            <select className="input-field" value={iouMemberId} onChange={(e) => setIouMemberId(e.target.value)}>
              <option value="">Household Member (Optional)</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              className="input-field"
              placeholder="Relative / Friend name"
              value={iouCounterparty}
              onChange={(e) => setIouCounterparty(e.target.value)}
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                required
                min="1"
                className="input-field"
                placeholder="Amount (INR)"
                value={iouAmount}
                onChange={(e) => setIouAmount(e.target.value)}
              />
              <input
                type="date"
                className="input-field"
                value={iouDueDate}
                onChange={(e) => setIouDueDate(e.target.value)}
              />
            </div>
            <input
              type="text"
              className="input-field"
              placeholder="Notes (optional)"
              value={iouNotes}
              onChange={(e) => setIouNotes(e.target.value)}
            />
            <button type="submit" disabled={busy} className="btn-primary w-full py-2 text-sm">
              Save Family IOU
            </button>
          </form>

          <div className="card-surface p-5 lg:col-span-2">
            <h3 className="mb-4 text-base font-bold text-[#0F172A]">Family IOUs Ledger</h3>
            {ious.length === 0 ? (
              <p className="text-sm text-[#475569]">No family IOUs recorded.</p>
            ) : (
              <div className="space-y-3">
                {ious.map((iou) => (
                  <div
                    key={iou.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] p-4"
                  >
                    <div>
                      <p className="font-semibold text-[#0F172A]">
                        {iou.direction === 'lent' ? 'Lent to ' : 'Borrowed from '}
                        {iou.counterparty_name}
                      </p>
                      <p className="text-xs text-[#64748B]">
                        {iou.due_date ? `Due ${formatDateShort(iou.due_date)}` : 'No due date'}
                        {iou.notes ? ` · ${iou.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 tabular-nums">
                      <span
                        className={`font-bold ${
                          iou.is_settled
                            ? 'text-[#94A3B8] line-through'
                            : iou.direction === 'lent'
                              ? 'text-[#059669]'
                              : 'text-[#DC2626]'
                        }`}
                      >
                        {formatInr(iou.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.updateIou(householdId, iou.id, { is_settled: !iou.is_settled });
                          await onRefresh();
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                          iou.is_settled
                            ? 'border-[#059669] bg-[#059669] text-white'
                            : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A]'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {iou.is_settled ? 'Settled' : 'Mark Settled'}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDelete({ kind: 'ious', id: iou.id, label: iou.counterparty_name })
                        }
                        className="text-xs font-medium text-[#DC2626] hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Confirm Deletion"
        message={
          pendingDelete
            ? `Are you sure you want to delete "${pendingDelete.label}"? This action updates your household records immediately.`
            : ''
        }
        loading={busy}
        onConfirm={executeConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
};
