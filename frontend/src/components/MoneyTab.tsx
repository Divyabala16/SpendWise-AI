import React, { useMemo, useState } from 'react';
import { CheckCircle2, Edit3, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateShort, formatInr } from '../lib/format';
import type { Bill, HouseholdMember, Iou, Loan, Transaction } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';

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
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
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
            className={`rounded-lg border px-4 py-2 text-sm font-semibold ${
              section === key
                ? 'border-[#0F7A55] bg-[#0F7A55] text-white'
                : 'border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-lg border border-[#B91C1C] bg-[#FFFFFF] px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {/* TRANSACTIONS */}
      {section === 'transactions' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form onSubmit={handleSaveTransaction} className="card-surface space-y-3 p-5">
            <h3 className="text-base font-semibold text-[#0B1F3A]">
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
                  className={`rounded-lg border py-2 text-xs font-semibold capitalize ${
                    txType === t
                      ? 'border-[#0F7A55] bg-[#0F7A55] text-white'
                      : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Family Member</label>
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
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Category</label>
                <select className="input-field" value={txCategory} onChange={(e) => setTxCategory(e.target.value)}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Amount (INR)</label>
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
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Date</label>
                <input type="date" required className="input-field" value={txDate} onChange={(e) => setTxDate(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Payment Mode</label>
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
              <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Description</label>
              <input
                type="text"
                className="input-field"
                value={txDesc}
                onChange={(e) => setTxDesc(e.target.value)}
                placeholder="e.g. Weekly vegetables, BESCOM bill"
              />
            </div>
            <div className="flex flex-col gap-2 pt-1 text-xs text-[#0B1F3A]">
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
              <h3 className="text-base font-semibold text-[#0B1F3A]">Transaction History</h3>
              <div className="flex flex-wrap gap-2">
                <input
                  type="text"
                  placeholder="Search description..."
                  className="input-field w-44"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
                <select className="input-field w-32" value={filterType} onChange={(e) => setFilterType(e.target.value)}>
                  <option value="all">All Types</option>
                  <option value="income">Income</option>
                  <option value="expense">Expense</option>
                </select>
                <select className="input-field w-40" value={filterCategory} onChange={(e) => setFilterCategory(e.target.value)}>
                  <option value="all">All Categories</option>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select className="input-field w-36" value={filterMember} onChange={(e) => setFilterMember(e.target.value)}>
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
              <div className="rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-8 text-center text-sm text-[#0B1F3A]/70">
                No matching transactions found. Add an entry using the form on the left.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#DCE3EE] text-xs uppercase text-[#0B1F3A]/60">
                      <th className="py-2 pr-2">Date</th>
                      <th className="py-2 pr-2">Details</th>
                      <th className="py-2 pr-2">Member</th>
                      <th className="py-2 pr-2 text-right">Amount</th>
                      <th className="py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCE3EE]">
                    {filteredTransactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5 pr-2 text-xs text-[#0B1F3A]/70">{formatDateShort(tx.transaction_date)}</td>
                        <td className="py-2.5 pr-2">
                          <p className="font-medium text-[#0B1F3A]">{tx.description || tx.category}</p>
                          <p className="text-xs text-[#0B1F3A]/60">
                            {tx.category} · {tx.payment_mode}
                            {tx.is_private ? ' · Private (excluded)' : ''}
                          </p>
                        </td>
                        <td className="py-2.5 pr-2 text-xs text-[#0B1F3A]/80">{tx.member_name || 'Shared'}</td>
                        <td
                          className={`py-2.5 pr-2 text-right font-semibold ${
                            tx.type === 'income' ? 'text-[#0F7A55]' : 'text-[#0B1F3A]'
                          }`}
                        >
                          {tx.type === 'income' ? '+' : '-'}
                          {formatInr(tx.amount)}
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="inline-flex gap-2">
                            <button
                              type="button"
                              onClick={() => startEditTx(tx)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#0B1F3A] hover:bg-[#F7F9FC]"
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
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#F7F9FC]"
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
          <form onSubmit={handleCreateBill} className="card-surface space-y-3 p-5">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Add Recurring Bill</h3>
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
            <label className="inline-flex items-center gap-2 text-xs text-[#0B1F3A]">
              <input type="checkbox" checked={billAutopay} onChange={(e) => setBillAutopay(e.target.checked)} />
              Auto-pay / mandate enabled
            </label>
            <button type="submit" disabled={busy} className="btn-primary w-full py-2 text-sm">
              <Plus className="mr-1 inline h-4 w-4" />
              Add Bill
            </button>
          </form>

          <div className="card-surface p-5 lg:col-span-2">
            <h3 className="mb-4 text-base font-semibold text-[#0B1F3A]">Household Bills & Reminders</h3>
            {bills.length === 0 ? (
              <p className="text-sm text-[#0B1F3A]/70">No recurring bills recorded yet.</p>
            ) : (
              <div className="space-y-3">
                {bills.map((bill) => (
                  <div
                    key={bill.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DCE3EE] p-3.5"
                  >
                    <div>
                      <p className="font-semibold text-[#0B1F3A]">{bill.title}</p>
                      <p className="text-xs text-[#0B1F3A]/70">
                        {bill.category} · {bill.frequency} · Due {formatDateShort(bill.next_due_date)}
                        {bill.is_autopay ? ' · Auto-pay' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold text-[#0B1F3A]">{formatInr(bill.amount)}</span>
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
                            ? 'border-[#0F7A55] bg-[#0F7A55] text-white'
                            : bill.status === 'overdue'
                              ? 'border-[#B91C1C] text-[#B91C1C]'
                              : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]'
                        }`}
                      >
                        {bill.status === 'paid' ? 'Paid' : 'Mark Paid'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete({ kind: 'bills', id: bill.id, label: bill.title })}
                        className="text-xs font-medium text-[#B91C1C] hover:underline"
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
          <form onSubmit={handleCreateLoan} className="card-surface space-y-3 p-5">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Add Loan & EMI</h3>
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
            <h3 className="mb-4 text-base font-semibold text-[#0B1F3A]">Active & Closed Loans</h3>
            {loans.length === 0 ? (
              <p className="text-sm text-[#0B1F3A]/70">No loans or EMIs recorded.</p>
            ) : (
              <div className="space-y-3">
                {loans.map((loan) => (
                  <div key={loan.id} className="rounded-lg border border-[#DCE3EE] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="font-semibold text-[#0B1F3A]">
                          {loan.lender_name} · {loan.loan_type}
                        </h4>
                        <p className="text-xs text-[#0B1F3A]/70">
                          Interest: {loan.annual_interest_rate}% p.a. · {loan.remaining_months}/{loan.tenure_months} months left
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-[#0B1F3A]">EMI: {formatInr(loan.emi_amount)}/mo</p>
                        <p className="text-xs text-[#0B1F3A]/70">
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
                        className="text-xs font-medium text-[#B91C1C] hover:underline"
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
          <form onSubmit={handleCreateIou} className="card-surface space-y-3 p-5">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Record Family IOU</h3>
            <div className="grid grid-cols-2 gap-2">
              {(['lent', 'borrowed'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setIouDirection(dir)}
                  className={`rounded-lg border py-2 text-xs font-semibold capitalize ${
                    iouDirection === dir
                      ? 'border-[#0F7A55] bg-[#0F7A55] text-white'
                      : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]'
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
            <h3 className="mb-4 text-base font-semibold text-[#0B1F3A]">Family IOUs Ledger</h3>
            {ious.length === 0 ? (
              <p className="text-sm text-[#0B1F3A]/70">No family IOUs recorded.</p>
            ) : (
              <div className="space-y-3">
                {ious.map((iou) => (
                  <div
                    key={iou.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#DCE3EE] p-3.5"
                  >
                    <div>
                      <p className="font-semibold text-[#0B1F3A]">
                        {iou.direction === 'lent' ? 'Lent to ' : 'Borrowed from '}
                        {iou.counterparty_name}
                      </p>
                      <p className="text-xs text-[#0B1F3A]/70">
                        {iou.due_date ? `Due ${formatDateShort(iou.due_date)}` : 'No due date'}
                        {iou.notes ? ` · ${iou.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-bold ${
                          iou.is_settled
                            ? 'text-[#0B1F3A]/50 line-through'
                            : iou.direction === 'lent'
                              ? 'text-[#0F7A55]'
                              : 'text-[#B91C1C]'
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
                            ? 'border-[#0F7A55] bg-[#0F7A55] text-white'
                            : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]'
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
                        className="text-xs font-medium text-[#B91C1C] hover:underline"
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
