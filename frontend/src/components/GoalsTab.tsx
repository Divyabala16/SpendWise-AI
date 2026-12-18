import React, { useMemo, useState } from 'react';
import { Calculator, ChevronDown, ChevronUp, Edit3, Plus, Target, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateShort, formatInr } from '../lib/format';
import type { AffordabilityResponse, EmiResponse, Goal, HouseholdMember } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';

interface GoalsTabProps {
  householdId: string;
  goals: Goal[];
  members: HouseholdMember[];
  availableMonthlyBalance: number;
  onRefresh: () => Promise<void>;
}

export const GoalsTab: React.FC<GoalsTabProps> = ({
  householdId,
  goals,
  members,
  availableMonthlyBalance,
  onRefresh,
}) => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Create / Edit Goal Form
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Emergency Fund');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('0');
  const [targetDate, setTargetDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 12);
    return d.toISOString().slice(0, 10);
  });
  const [priority, setPriority] = useState<Goal['priority']>('important');
  const [memberId, setMemberId] = useState<string>('');

  // Per-goal custom user contribution amount map
  const [contribInputs, setContribInputs] = useState<Record<string, string>>({});
  const [contribNotes, setContribNotes] = useState<Record<string, string>>({});

  // Goal delete confirmation
  const [goalToDelete, setGoalToDelete] = useState<Goal | null>(null);

  // Purchase Affordability & Save-First vs Loan/EMI Comparison
  const [itemName, setItemName] = useState('Family Refrigerator');
  const [purchasePrice, setPurchasePrice] = useState('45000');
  const [upfrontCash, setUpfrontCash] = useState('60000');
  const [bufferMonths, setBufferMonths] = useState('1');
  const [plannedGoalAlloc, setPlannedGoalAlloc] = useState('10000');
  const [loanRate, setLoanRate] = useState('13.5');
  const [loanTenure, setLoanTenure] = useState('12');
  const [affordabilityResult, setAffordabilityResult] = useState<AffordabilityResponse | null>(null);
  const [emiResult, setEmiResult] = useState<EmiResponse | null>(null);
  const [showCompareDetails, setShowCompareDetails] = useState(false);

  const goalsTotals = useMemo(() => {
    const saved = goals.reduce((acc, g) => acc + g.current_amount, 0);
    const target = goals.reduce((acc, g) => acc + g.target_amount, 0);
    const pct = target > 0 ? Math.round((saved / target) * 100) : 0;
    return { saved, target, pct };
  }, [goals]);

  const resetGoalForm = () => {
    setEditingGoalId(null);
    setTitle('');
    setTargetAmount('');
    setCurrentAmount('0');
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(targetAmount);
    const current = Number(currentAmount || 0);
    if (!title.trim() || !Number.isFinite(target) || target <= 0 || current < 0) {
      setError('Enter a valid goal title, positive target amount, and non-negative current savings.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const payload = {
        member_id: memberId || null,
        title: title.trim(),
        category,
        target_amount: target,
        current_amount: current,
        target_date: targetDate,
        priority,
      };
      if (editingGoalId) {
        await api.updateGoal(householdId, editingGoalId, payload);
      } else {
        await api.createGoal(householdId, payload);
      }
      resetGoalForm();
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save goal.');
    } finally {
      setBusy(false);
    }
  };

  const handleCustomContribution = async (goalId: string) => {
    const raw = contribInputs[goalId];
    const amt = Number(raw);
    if (!raw || !Number.isFinite(amt) || amt <= 0) {
      setError('Please enter your own custom contribution amount greater than zero.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.addGoalContribution(householdId, goalId, {
        amount: amt,
        note: contribNotes[goalId]?.trim() || 'User contribution',
      });
      setContribInputs((prev) => ({ ...prev, [goalId]: '' }));
      setContribNotes((prev) => ({ ...prev, [goalId]: '' }));
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply contribution.');
    } finally {
      setBusy(false);
    }
  };

  const runAffordabilityAndEmi = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(purchasePrice);
    const cash = Number(upfrontCash);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(cash) || cash < 0) {
      setError('Enter a valid purchase price and available cash.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const [aff, emi] = await Promise.all([
        api.calculateAffordability(householdId, {
          item_name: itemName.trim() || 'Planned Purchase',
          purchase_price: price,
          upfront_cash_available: cash,
          safety_buffer_months: Number(bufferMonths || 1),
          planned_monthly_goal_contribution: Number(plannedGoalAlloc || 0),
          loan_annual_interest_rate: Number(loanRate || 0),
          loan_tenure_months: Number(loanTenure || 12),
        }),
        api.calculateEmi(householdId, {
          principal: price,
          annual_interest_rate: Number(loanRate || 0),
          tenure_months: Number(loanTenure || 12),
          monthly_saving_capacity: Math.max(1000, availableMonthlyBalance - Number(plannedGoalAlloc || 0)),
        }),
      ]);
      setAffordabilityResult(aff);
      setEmiResult(emi);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Calculation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Horizontal Goals Overview */}
      <div className="hero-header-wash space-y-4 p-5">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] sm:text-xl">Financial Goals &amp; Purchase Planning</h2>
          <p className="text-xs text-[#475569]">
            Track household goals, log custom contributions, and compare saving first vs. borrowing on EMI.
          </p>
        </div>
        <HorizontalScrollStrip ariaLabel="Goals overview metrics" itemGapClass="gap-3">
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Total Saved</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-[#059669]">{formatInr(goalsTotals.saved)}</p>
          </div>
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Target Total</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-[#0F172A]">{formatInr(goalsTotals.target)}</p>
          </div>
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Overall Progress</p>
            <p className="mt-1 text-lg font-bold tabular-nums text-[#4F46E5]">{goalsTotals.pct}%</p>
          </div>
          <div className="card-surface min-w-[190px] flex-1 snap-start p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Monthly Surplus</p>
            <p
              className={`mt-1 text-lg font-bold tabular-nums ${
                availableMonthlyBalance < 0 ? 'text-[#DC2626]' : 'text-[#059669]'
              }`}
            >
              {formatInr(availableMonthlyBalance)}
            </p>
          </div>
        </HorizontalScrollStrip>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {/* Goals Creation & Active Goals */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <form onSubmit={handleSaveGoal} className="card-surface h-fit space-y-3 p-5">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#059669]">
              <Target className="h-4 w-4" />
            </div>
            <h3 className="text-base font-bold text-[#0F172A]">
              {editingGoalId ? 'Edit Savings Goal' : 'Create Savings Goal'}
            </h3>
          </div>
          <input
            type="text"
            required
            className="input-field"
            placeholder="Goal title (e.g. Emergency Fund)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <select className="input-field" value={category} onChange={(e) => setCategory(e.target.value)}>
              {['Emergency Fund', 'Education', 'Healthcare', 'Home & Appliance', 'Festival & Travel', 'Retirement', 'Other'].map(
                (c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                )
              )}
            </select>
            <select
              className="input-field"
              value={priority}
              onChange={(e) => setPriority(e.target.value as Goal['priority'])}
            >
              <option value="essential">Essential</option>
              <option value="important">Important</option>
              <option value="aspirational">Aspirational</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0F172A]">Target Amount (INR)</label>
              <input
                type="number"
                required
                min="1"
                className="input-field"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                placeholder="e.g. 200000"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0F172A]">Current Savings (INR)</label>
              <input
                type="number"
                min="0"
                className="input-field"
                value={currentAmount}
                onChange={(e) => setCurrentAmount(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0F172A]">Target Date</label>
              <input
                type="date"
                required
                className="input-field"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#0F172A]">Family Member</label>
              <select className="input-field" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
                <option value="">Household Shared</option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex gap-2 pt-2">
            <button type="submit" disabled={busy} className="btn-primary flex-1 py-2 text-sm">
              <Plus className="mr-1 inline h-4 w-4" />
              {editingGoalId ? 'Update Goal' : 'Create Goal'}
            </button>
            {editingGoalId && (
              <button type="button" onClick={resetGoalForm} className="btn-secondary px-3 py-2 text-sm">
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="space-y-4 lg:col-span-2">
          {goals.length === 0 ? (
            <div className="card-surface p-8 text-center">
              <h3 className="text-base font-bold text-[#0F172A]">No savings goals yet</h3>
              <p className="mt-1 text-sm text-[#475569]">
                Create a goal on the left to calculate monthly savings needed and record custom contributions.
              </p>
            </div>
          ) : (
            goals.map((goal) => (
              <div key={goal.id} className="card-surface space-y-4 p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="text-base font-bold text-[#0F172A]">{goal.title}</h4>
                      <span className="rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3730A3]">
                        {goal.category}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#64748B]">
                      Target Date: {formatDateShort(goal.target_date)} ({goal.plan.months_remaining} month(s) remaining) ·{' '}
                      <span className={goal.plan.status_label.includes('Overdue') ? 'font-semibold text-[#DC2626]' : ''}>
                        {goal.plan.status_label}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingGoalId(goal.id);
                        setTitle(goal.title);
                        setCategory(goal.category);
                        setTargetAmount(String(goal.target_amount));
                        setCurrentAmount(String(goal.current_amount));
                        setTargetDate(goal.target_date.slice(0, 10));
                        setPriority(goal.priority);
                        setMemberId(goal.member_id || '');
                      }}
                      className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#4F46E5]" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setGoalToDelete(goal)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2.5 py-1 text-xs font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex justify-between text-sm tabular-nums">
                    <span className="font-semibold text-[#0F172A]">
                      {formatInr(goal.current_amount)} saved of {formatInr(goal.target_amount)}
                    </span>
                    <span className="font-bold text-[#059669]">{goal.plan.progress_percent}%</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                    <div
                      className="h-full rounded-full bg-[#059669] transition-all"
                      style={{ width: `${Math.min(100, goal.plan.progress_percent)}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap justify-between gap-2 text-xs text-[#475569] tabular-nums">
                    <span>Remaining: {formatInr(goal.plan.amount_remaining)}</span>
                    <span>
                      Monthly saving needed: <strong className="text-[#4F46E5]">{formatInr(goal.plan.estimated_monthly_saving_needed)}/mo</strong>
                    </span>
                  </div>
                </div>

                {/* Custom Contribution Input */}
                <div className="card-subtle p-3.5">
                  <p className="mb-2 text-xs font-semibold text-[#0F172A]">Add Custom Contribution</p>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="number"
                      min="1"
                      step="1"
                      className="input-field sm:w-44"
                      placeholder="Enter amount (INR)"
                      value={contribInputs[goal.id] ?? ''}
                      onChange={(e) => setContribInputs((prev) => ({ ...prev, [goal.id]: e.target.value }))}
                      aria-label={`Custom contribution amount for ${goal.title}`}
                    />
                    <input
                      type="text"
                      className="input-field flex-1"
                      placeholder="Note (optional)"
                      value={contribNotes[goal.id] ?? ''}
                      onChange={(e) => setContribNotes((prev) => ({ ...prev, [goal.id]: e.target.value }))}
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleCustomContribution(goal.id)}
                      className="btn-primary shrink-0 px-4 py-2 text-xs"
                    >
                      Add Contribution
                    </button>
                  </div>
                  {goal.recent_contributions.length > 0 && (
                    <p className="mt-2 text-[11px] text-[#64748B]">
                      Latest: {formatInr(goal.recent_contributions[0].amount)} on{' '}
                      {formatDateShort(goal.recent_contributions[0].contribution_date)}
                      {goal.recent_contributions[0].note ? ` (${goal.recent_contributions[0].note})` : ''}
                    </p>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Purchase Affordability & Save-First vs Loan/EMI Comparison */}
      <div className="card-surface p-6">
        <div className="mb-4 flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
            <Calculator className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">
              Purchase Affordability &amp; Save-First vs. Loan/EMI Comparison
            </h3>
            <p className="text-xs text-[#475569]">
              Uses your household&apos;s confirmed shared cash flow (current surplus:{' '}
              <strong className="text-[#0F172A]">{formatInr(availableMonthlyBalance)}/mo</strong>).
            </p>
          </div>
        </div>

        <form onSubmit={runAffordabilityAndEmi} className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Planned Purchase</label>
            <input className="input-field" value={itemName} onChange={(e) => setItemName(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Purchase Price (INR)</label>
            <input
              type="number"
              min="1"
              className="input-field"
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Available Cash Saved (INR)</label>
            <input
              type="number"
              min="0"
              className="input-field"
              value={upfrontCash}
              onChange={(e) => setUpfrontCash(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Safety Buffer (Months)</label>
            <input
              type="number"
              min="0"
              step="0.5"
              className="input-field"
              value={bufferMonths}
              onChange={(e) => setBufferMonths(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Monthly Goal Allocation (INR)</label>
            <input
              type="number"
              min="0"
              className="input-field"
              value={plannedGoalAlloc}
              onChange={(e) => setPlannedGoalAlloc(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Assumed Loan Rate (% p.a.)</label>
            <input
              type="number"
              min="0"
              step="0.1"
              className="input-field"
              value={loanRate}
              onChange={(e) => setLoanRate(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Loan Tenure (Months)</label>
            <input
              type="number"
              min="1"
              className="input-field"
              value={loanTenure}
              onChange={(e) => setLoanTenure(e.target.value)}
            />
          </div>
          <div className="flex items-end">
            <button type="submit" disabled={busy} className="btn-indigo w-full py-2 text-sm">
              Compare Options
            </button>
          </div>
        </form>

        {affordabilityResult && emiResult && (
          <div className="mt-6 space-y-4 border-t border-[#E2E8F0] pt-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="card-subtle space-y-2 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[#0F172A]">Option A: Save First / Buy Outright</h4>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      affordabilityResult.can_afford_outright
                        ? 'bg-[#ECFDF5] text-[#059669]'
                        : 'bg-[#FFFFFF] text-[#475569] ring-1 ring-[#E2E8F0]'
                    }`}
                  >
                    {affordabilityResult.can_afford_outright ? 'Affordable After Buffer' : 'Save First'}
                  </span>
                </div>
                <p className="text-xs text-[#475569]">
                  Usable cash after keeping {bufferMonths} month(s) buffer ({formatInr(affordabilityResult.recommended_safety_buffer)}):{' '}
                  <strong className="text-[#0F172A]">{formatInr(affordabilityResult.usable_cash_after_buffer)}</strong>
                </p>
                <p className="text-xs text-[#475569]">
                  Outright shortfall: <strong className="text-[#0F172A]">{formatInr(affordabilityResult.shortfall_if_outright)}</strong>
                  {affordabilityResult.months_to_save_first !== null && affordabilityResult.months_to_save_first !== undefined
                    ? ` · Est. ${affordabilityResult.months_to_save_first} month(s) to save`
                    : ' · Surplus is not positive enough to save automatically'}
                </p>
                <p className="text-xs font-semibold text-[#059669]">
                  Total paid: {formatInr(affordabilityResult.purchase_price)} (Rs 0 interest)
                </p>
              </div>

              <div className="card-subtle space-y-2 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[#0F172A]">Option B: Loan / EMI ({emiResult.label})</h4>
                  <span className="rounded-full bg-[#FFFFFF] px-2.5 py-0.5 text-xs font-semibold text-[#4F46E5] ring-1 ring-[#DDE5F4]">
                    Estimate
                  </span>
                </div>
                <p className="text-xs text-[#475569]">
                  Estimated Monthly EMI: <strong className="text-[#0F172A]">{formatInr(emiResult.estimated_monthly_emi)}/mo</strong> for {emiResult.tenure_months} months
                </p>
                <p className="text-xs text-[#475569]">
                  Total Repayment: <strong className="text-[#0F172A]">{formatInr(emiResult.total_repayment)}</strong> (includes{' '}
                  <strong className="text-[#DC2626]">{formatInr(emiResult.total_interest)}</strong> estimated interest)
                </p>
                <p className="text-xs text-[#475569]">
                  Fits within net surplus after goals:{' '}
                  <strong className="text-[#0F172A]">
                    {affordabilityResult.emi_comparison.emi_fits_within_net_monthly_surplus ? 'Yes' : 'No (tight cash flow)'}
                  </strong>
                </p>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowCompareDetails((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
              >
                {showCompareDetails ? 'Hide formulas & assumptions' : 'View formulas & assumptions'}
                {showCompareDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {showCompareDetails && (
                <div className="mt-2 space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#475569]">
                  <p>
                    <strong className="text-[#0F172A]">Outright Breakdown:</strong> {affordabilityResult.formula_breakdown}
                  </p>
                  <p>
                    <strong className="text-[#0F172A]">EMI Formula:</strong> {emiResult.formula}
                  </p>
                  <p>
                    <strong className="text-[#0F172A]">Assumptions:</strong> {affordabilityResult.assumptions.join(' | ')}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(goalToDelete)}
        title="Delete Savings Goal?"
        message={
          goalToDelete
            ? `Are you sure you want to delete "${goalToDelete.title}"? Recorded contributions linked to this goal will also be removed.`
            : ''
        }
        loading={busy}
        onConfirm={async () => {
          if (!goalToDelete) return;
          setBusy(true);
          try {
            await api.deleteGoal(householdId, goalToDelete.id);
            setGoalToDelete(null);
            await onRefresh();
          } finally {
            setBusy(false);
          }
        }}
        onCancel={() => setGoalToDelete(null)}
      />
    </div>
  );
};
