import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
  PlusCircle,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateShort, formatInr } from '../lib/format';
import type { AffordabilityResponse, EmiResponse, Goal, HouseholdMember } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';

interface GoalsTabProps {
  householdId: string;
  goals: Goal[];
  members: HouseholdMember[];
  availableMonthlyBalance: number;
  onRefresh: () => Promise<void>;
}

const GOAL_CATEGORIES = [
  'Emergency Fund',
  'Education',
  'Healthcare',
  'Home & Appliance',
  'Festival & Travel',
  'Retirement',
  'Other',
];

const PRIORITY_META: Record<Goal['priority'], { label: string; badgeClass: string }> = {
  essential: {
    label: 'Must-have',
    badgeClass: 'border-[#0B1F3A]/25 bg-[#F7F9FC] text-[#0B1F3A]',
  },
  important: {
    label: 'Important',
    badgeClass: 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]',
  },
  aspirational: {
    label: 'Nice to have',
    badgeClass: 'border-[#DCE3EE] bg-[#FFFFFF] text-[#42546D]',
  },
};

function defaultTargetDate(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 12);
  return d.toISOString().slice(0, 10);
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

  // Create / Edit Goal Panel
  const [goalFormOpen, setGoalFormOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Emergency Fund');
  const [targetAmount, setTargetAmount] = useState('');
  const [currentAmount, setCurrentAmount] = useState('0');
  const [targetDate, setTargetDate] = useState(defaultTargetDate);
  const [priority, setPriority] = useState<Goal['priority']>('important');
  const [memberId, setMemberId] = useState<string>('');
  const formPanelRef = useRef<HTMLDivElement | null>(null);

  // Active inline contribution drawer + inputs per goal
  const [activeContribGoalId, setActiveContribGoalId] = useState<string | null>(null);
  const [contribInputs, setContribInputs] = useState<Record<string, string>>({});
  const [contribMemberIds, setContribMemberIds] = useState<Record<string, string>>({});
  const [contribNotes, setContribNotes] = useState<Record<string, string>>({});
  const [expandedHistoryIds, setExpandedHistoryIds] = useState<Record<string, boolean>>({});

  // Goal deletion modal
  const [goalToDelete, setGoalToDelete] = useState<Goal | null>(null);

  // Purchase Affordability & Save-First vs EMI Comparison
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

  const memberNameById = useMemo(() => {
    const map = new Map<string, string>();
    members.forEach((m) => map.set(m.id, m.name));
    return map;
  }, [members]);

  const goalsTotals = useMemo(() => {
    const saved = goals.reduce((acc, g) => acc + g.current_amount, 0);
    const target = goals.reduce((acc, g) => acc + g.target_amount, 0);
    const remaining = goals.reduce((acc, g) => acc + g.plan.amount_remaining, 0);
    const monthlyNeededTotal = goals.reduce((acc, g) => acc + g.plan.estimated_monthly_saving_needed, 0);
    const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
    const completedCount = goals.filter((g) => g.plan.amount_remaining <= 0).length;
    return { saved, target, remaining, monthlyNeededTotal, pct, completedCount };
  }, [goals]);

  const resetGoalForm = (closePanel = true) => {
    setEditingGoalId(null);
    setTitle('');
    setCategory('Emergency Fund');
    setTargetAmount('');
    setCurrentAmount('0');
    setTargetDate(defaultTargetDate());
    setPriority('important');
    setMemberId('');
    if (closePanel) {
      setGoalFormOpen(false);
    }
  };

  const openCreateGoal = () => {
    setError(null);
    if (editingGoalId) {
      resetGoalForm(false);
      setGoalFormOpen(true);
    } else {
      setGoalFormOpen((prev) => !prev);
    }
    window.setTimeout(() => {
      formPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const startEditGoal = (goal: Goal) => {
    setError(null);
    setEditingGoalId(goal.id);
    setTitle(goal.title);
    setCategory(goal.category);
    setTargetAmount(String(goal.target_amount));
    setCurrentAmount(String(goal.current_amount));
    setTargetDate(goal.target_date.slice(0, 10));
    setPriority(goal.priority);
    setMemberId(goal.member_id || '');
    setGoalFormOpen(true);
    window.setTimeout(() => {
      formPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const handleSaveGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number(targetAmount);
    const current = Number(currentAmount || 0);
    if (!title.trim() || !Number.isFinite(target) || target <= 0 || !Number.isFinite(current) || current < 0) {
      setError('Enter a goal name, a target amount above ₹0, and a saved amount of ₹0 or more.');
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
      resetGoalForm(true);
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
      setError('Please enter a contribution amount greater than zero.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await api.addGoalContribution(householdId, goalId, {
        amount: amt,
        member_id: contribMemberIds[goalId] || null,
        note: contribNotes[goalId]?.trim() || 'Savings contribution',
      });
      setContribInputs((prev) => ({ ...prev, [goalId]: '' }));
      setContribNotes((prev) => ({ ...prev, [goalId]: '' }));
      setActiveContribGoalId(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add money to this goal.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteGoal = async () => {
    if (!goalToDelete) return;
    setError(null);
    setBusy(true);
    try {
      await api.deleteGoal(householdId, goalToDelete.id);
      if (editingGoalId === goalToDelete.id) {
        resetGoalForm(true);
      }
      if (activeContribGoalId === goalToDelete.id) {
        setActiveContribGoalId(null);
      }
      setGoalToDelete(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete savings goal.');
    } finally {
      setBusy(false);
    }
  };

  const runAffordabilityAndEmi = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = Number(purchasePrice);
    const cash = Number(upfrontCash);
    const buffer = Number(bufferMonths || 0);
    const goalAlloc = Number(plannedGoalAlloc || 0);
    const rate = Number(loanRate || 0);
    const tenure = Number(loanTenure || 12);

    if (
      !Number.isFinite(price) ||
      price <= 0 ||
      !Number.isFinite(cash) ||
      cash < 0 ||
      !Number.isFinite(buffer) ||
      buffer < 0 ||
      !Number.isFinite(goalAlloc) ||
      goalAlloc < 0 ||
      !Number.isFinite(rate) ||
      rate < 0 ||
      !Number.isFinite(tenure) ||
      tenure < 1
    ) {
      setError('Enter valid numbers for purchase price, available cash, safety buffer, rate, and loan months.');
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
          safety_buffer_months: buffer,
          planned_monthly_goal_contribution: goalAlloc,
          loan_annual_interest_rate: rate,
          loan_tenure_months: tenure,
        }),
        api.calculateEmi(householdId, {
          principal: price,
          annual_interest_rate: rate,
          tenure_months: tenure,
          monthly_saving_capacity: Math.max(1000, availableMonthlyBalance - goalAlloc),
        }),
      ]);
      setAffordabilityResult(aff);
      setEmiResult(emi);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to calculate purchase comparison.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header & Primary Action */}
      <section aria-label="Goals header" className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0F7A55]">Household Savings &amp; Planning</p>
          <h2 className="text-2xl font-bold text-[#0B1F3A]">Savings Goals &amp; Purchase Planner</h2>
          <p className="max-w-2xl text-sm text-[#42546D] sm:text-base">
            See how much you have saved, how much to set aside each month, and whether saving first beats buying on EMI.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateGoal}
          aria-expanded={goalFormOpen}
          className="btn-primary inline-flex shrink-0 items-center justify-center gap-2 px-4 py-2.5 text-sm"
        >
          {goalFormOpen && !editingGoalId ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Plus className="h-4 w-4" aria-hidden="true" />
          )}
          <span>{editingGoalId ? 'Editing Goal' : goalFormOpen ? 'Close Goal Form' : 'Create New Goal'}</span>
        </button>
      </section>

      {/* 2. Plain-Language Goals Summary Grid */}
      <section aria-label="Goals overview summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Already Saved</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F7A55]">{formatInr(goalsTotals.saved)}</p>
          <p className="mt-1 text-xs text-[#42546D]">
            Across {goals.length} {goals.length === 1 ? 'goal' : 'goals'}
            {goalsTotals.completedCount > 0 ? ` (${goalsTotals.completedCount} reached)` : ''}
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Total Target</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">{formatInr(goalsTotals.target)}</p>
          <p className="mt-1 text-xs text-[#42546D] tabular-nums">
            {formatInr(goalsTotals.remaining)} remaining overall
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Save Monthly Total</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">
            {formatInr(goalsTotals.monthlyNeededTotal)}/mo
          </p>
          <p className="mt-1 text-xs text-[#42546D] tabular-nums">Overall progress: {goalsTotals.pct}%</p>
        </div>

        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Monthly Surplus</p>
          <p
            className={`mt-1.5 text-xl font-bold tabular-nums ${
              availableMonthlyBalance < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
            }`}
          >
            {formatInr(availableMonthlyBalance)}
          </p>
          <p className="mt-1 text-xs text-[#42546D]">Available from active household data</p>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#B91C1C] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* 3. Collapsible Create / Edit Goal Form */}
      {goalFormOpen && (
        <div ref={formPanelRef} className="card-surface border-[#0B1F3A]/25 p-5 sm:p-6">
          <form onSubmit={handleSaveGoal} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE3EE] pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F7A55]/10 text-[#0F7A55]">
                  <Target className="h-4 w-4" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0B1F3A]">
                    {editingGoalId ? 'Edit Savings Goal' : 'Create a New Savings Goal'}
                  </h3>
                  <p className="text-xs text-[#42546D]">
                    We automatically calculate how much to set aside each month to reach your target date.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => resetGoalForm(true)}
                aria-label="Close goal form"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#DCE3EE] text-[#0B1F3A] hover:bg-[#F7F9FC]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-1">
                <label htmlFor="goal-title" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                  Goal Name &amp; Purpose *
                </label>
                <input
                  id="goal-title"
                  type="text"
                  required
                  className="input-field"
                  placeholder="e.g. 6-Month Emergency Fund"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="goal-category" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                  What is it for?
                </label>
                <select
                  id="goal-category"
                  className="input-field"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                >
                  {GOAL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="goal-priority" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                  Priority Level
                </label>
                <select
                  id="goal-priority"
                  className="input-field"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Goal['priority'])}
                >
                  <option value="essential">Must-have (Essential)</option>
                  <option value="important">Important</option>
                  <option value="aspirational">Nice to have (Aspirational)</option>
                </select>
              </div>

              <div>
                <label htmlFor="goal-target" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                  Target Amount (INR) *
                </label>
                <input
                  id="goal-target"
                  type="number"
                  required
                  min="1"
                  className="input-field"
                  placeholder="e.g. 200000"
                  value={targetAmount}
                  onChange={(e) => setTargetAmount(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="goal-current" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                  Amount Already Saved (INR)
                </label>
                <input
                  id="goal-current"
                  type="number"
                  min="0"
                  className="input-field"
                  value={currentAmount}
                  onChange={(e) => setCurrentAmount(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="goal-date" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                  Target Date *
                </label>
                <input
                  id="goal-date"
                  type="date"
                  required
                  className="input-field"
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="goal-member" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                  Who is this goal for?
                </label>
                <select
                  id="goal-member"
                  className="input-field"
                  value={memberId}
                  onChange={(e) => setMemberId(e.target.value)}
                >
                  <option value="">Shared Family Goal</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.relationship})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button type="submit" disabled={busy} className="btn-primary px-5 py-2.5 text-sm">
                {busy ? 'Saving...' : editingGoalId ? 'Update Goal' : 'Save Goal'}
              </button>
              <button type="button" onClick={() => resetGoalForm(true)} className="btn-secondary px-4 py-2.5 text-sm">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 4. Active Savings Goals List */}
      <section aria-label="Household savings goals" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-bold text-[#0B1F3A]">Your Household Goals ({goals.length})</h3>
            <p className="text-xs text-[#42546D]">
              Add money anytime to update progress and recalculate monthly savings needed.
            </p>
          </div>
        </div>

        {goals.length === 0 ? (
          <div className="card-surface p-8 text-center">
            <h4 className="text-base font-bold text-[#0B1F3A]">No savings goals added yet</h4>
            <p className="mx-auto mt-1 max-w-md text-sm text-[#42546D]">
              Create a goal for emergencies, school fees, festivals, or a planned home purchase to track monthly savings.
            </p>
            <button type="button" onClick={openCreateGoal} className="btn-primary mt-4 inline-flex items-center gap-2 px-5 py-2.5 text-sm">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create First Goal</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {goals.map((goal) => {
              const priorityInfo = PRIORITY_META[goal.priority];
              const ownerName = goal.member_id ? memberNameById.get(goal.member_id) : null;
              const isOverdue = goal.plan.status_label.toLowerCase().includes('overdue');
              const isCompleted = goal.plan.amount_remaining <= 0;
              const isContribOpen = activeContribGoalId === goal.id;
              const progressValue = Math.min(100, Math.max(0, goal.plan.progress_percent));
              const showAllContribs = Boolean(expandedHistoryIds[goal.id]);
              const visibleContribs = showAllContribs
                ? goal.recent_contributions
                : goal.recent_contributions.slice(0, 1);

              return (
                <article key={goal.id} className="card-surface space-y-4 p-5 sm:p-6">
                  {/* Card Header: Name, Purpose, Priority, Actions */}
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-lg font-bold text-[#0B1F3A]">{goal.title}</h4>
                        <span className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${priorityInfo.badgeClass}`}>
                          {priorityInfo.label}
                        </span>
                        {isCompleted && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-[#0F7A55]/30 bg-[#0F7A55]/10 px-2 py-0.5 text-[11px] font-semibold text-[#0F7A55]">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            Goal Reached
                          </span>
                        )}
                      </div>

                      <p className="text-sm text-[#42546D]">
                        Purpose: <strong className="font-medium text-[#0B1F3A]">{goal.category}</strong> ·{' '}
                        {ownerName ? `For ${ownerName}` : 'Shared Family Goal'}
                      </p>

                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#42546D]">
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="h-3.5 w-3.5 text-[#0B1F3A]" aria-hidden="true" />
                          Target date: <strong className="text-[#0B1F3A]">{formatDateShort(goal.target_date)}</strong>
                        </span>
                        <span>· {goal.plan.months_remaining} month(s) left</span>
                        <span className={isOverdue ? 'font-semibold text-[#B91C1C]' : 'font-medium text-[#0F7A55]'}>
                          · {goal.plan.status_label}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setActiveContribGoalId(isContribOpen ? null : goal.id);
                        }}
                        aria-expanded={isContribOpen}
                        className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
                      >
                        <PlusCircle className="h-4 w-4" aria-hidden="true" />
                        <span>{isContribOpen ? 'Close Add Money' : 'Add Money'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditGoal(goal)}
                        className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-[#0B1F3A]" aria-hidden="true" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setGoalToDelete(goal)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar & Percentage */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-medium text-[#42546D]">
                        Progress toward {formatInr(goal.target_amount)}
                      </span>
                      <span className="font-bold tabular-nums text-[#0F7A55]">{goal.plan.progress_percent}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={progressValue}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${goal.title} savings progress`}
                      className="h-3 w-full overflow-hidden rounded-full bg-[#DCE3EE]"
                    >
                      <div
                        className="h-full rounded-full bg-[#0F7A55] transition-all"
                        style={{ width: `${progressValue}%` }}
                      />
                    </div>
                  </div>

                  {/* Clear 4-Metric Grid per Goal */}
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="card-subtle p-3">
                      <p className="text-xs text-[#42546D]">Already Saved</p>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-[#0F7A55]">
                        {formatInr(goal.current_amount)}
                      </p>
                    </div>

                    <div className="card-subtle p-3">
                      <p className="text-xs text-[#42546D]">Remaining to Save</p>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-[#0B1F3A]">
                        {formatInr(goal.plan.amount_remaining)}
                      </p>
                    </div>

                    <div className="card-subtle p-3">
                      <p className="text-xs text-[#42546D]">Target Amount</p>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-[#0B1F3A]">
                        {formatInr(goal.target_amount)}
                      </p>
                    </div>

                    <div className="card-subtle p-3">
                      <p className="text-xs text-[#42546D]">Monthly Saving Needed</p>
                      <p className="mt-0.5 text-base font-bold tabular-nums text-[#0B1F3A]">
                        {isCompleted ? '₹0/mo (Done)' : `${formatInr(goal.plan.estimated_monthly_saving_needed)}/mo`}
                      </p>
                    </div>
                  </div>

                  {/* Guided Inline Contribution Drawer */}
                  {isContribOpen && (
                    <div className="rounded-xl border border-[#0F7A55]/35 bg-[#F7F9FC] p-4">
                      <p className="text-sm font-bold text-[#0B1F3A]">Add Money to “{goal.title}”</p>
                      <p className="mt-0.5 text-xs text-[#42546D]">
                        Enter the amount you put aside toward this goal. Remaining after target: {formatInr(goal.plan.amount_remaining)}.
                      </p>

                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-3">
                          <label htmlFor={`contrib-amt-${goal.id}`} className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                            Amount (INR) *
                          </label>
                          <input
                            id={`contrib-amt-${goal.id}`}
                            type="number"
                            min="1"
                            step="1"
                            className="input-field"
                            placeholder="e.g. 5000"
                            value={contribInputs[goal.id] ?? ''}
                            onChange={(e) => setContribInputs((prev) => ({ ...prev, [goal.id]: e.target.value }))}
                          />
                        </div>

                        <div className="sm:col-span-3">
                          <label htmlFor={`contrib-member-${goal.id}`} className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                            Contributed By
                          </label>
                          <select
                            id={`contrib-member-${goal.id}`}
                            className="input-field"
                            value={contribMemberIds[goal.id] ?? ''}
                            onChange={(e) => setContribMemberIds((prev) => ({ ...prev, [goal.id]: e.target.value }))}
                          >
                            <option value="">Household Shared</option>
                            {members.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-4">
                          <label htmlFor={`contrib-note-${goal.id}`} className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                            Short Note (Optional)
                          </label>
                          <input
                            id={`contrib-note-${goal.id}`}
                            type="text"
                            className="input-field"
                            placeholder="e.g. Monthly salary transfer"
                            value={contribNotes[goal.id] ?? ''}
                            onChange={(e) => setContribNotes((prev) => ({ ...prev, [goal.id]: e.target.value }))}
                          />
                        </div>

                        <div className="flex items-end sm:col-span-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleCustomContribution(goal.id)}
                            className="btn-primary w-full px-3 py-2 text-xs"
                          >
                            {busy ? 'Saving...' : 'Save Money'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Recent Contributions Log */}
                  {goal.recent_contributions.length > 0 && (
                    <div className="border-t border-[#DCE3EE] pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#42546D]">
                        <span>Recent contributions ({goal.recent_contributions.length})</span>
                        {goal.recent_contributions.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryIds((prev) => ({ ...prev, [goal.id]: !showAllContribs }))
                            }
                            className="inline-flex min-h-[32px] items-center gap-1 font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
                          >
                            <span>{showAllContribs ? 'Show latest only' : 'Show all'}</span>
                            {showAllContribs ? (
                              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                        )}
                      </div>
                      <ul className="mt-1.5 space-y-1 text-xs text-[#42546D]">
                        {visibleContribs.map((c) => (
                          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              <strong className="tabular-nums text-[#0F7A55]">+{formatInr(c.amount)}</strong> on{' '}
                              {formatDateShort(c.contribution_date)}
                              {c.note ? ` — ${c.note}` : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Plain-Language Save-First vs. Buy on EMI Calculator */}
      <section aria-label="Planned purchase affordability comparison" className="card-surface p-5 sm:p-6">
        <div className="mb-5 flex flex-col justify-between gap-3 border-b border-[#DCE3EE] pb-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-[#FFFFFF]">
              <Calculator className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A] sm:text-lg">
                Should We Save First or Buy on EMI?
              </h3>
              <p className="text-sm text-[#42546D]">
                Compare buying from savings (while protecting your emergency cushion) against paying monthly instalments with interest.
              </p>
            </div>
          </div>

          <div className="shrink-0 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-3 py-2 text-xs text-[#42546D]">
            Active monthly surplus:{' '}
            <strong className="tabular-nums text-[#0B1F3A]">{formatInr(availableMonthlyBalance)}/mo</strong>
          </div>
        </div>

        <form onSubmit={runAffordabilityAndEmi} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="calc-item" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Item You Plan to Buy
            </label>
            <input
              id="calc-item"
              className="input-field"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-price" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Item Price (INR)
            </label>
            <input
              id="calc-price"
              type="number"
              min="1"
              className="input-field"
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-cash" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Cash You Have Ready (INR)
            </label>
            <input
              id="calc-cash"
              type="number"
              min="0"
              className="input-field"
              value={upfrontCash}
              onChange={(e) => setUpfrontCash(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-buffer" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Emergency Cushion to Keep (Months)
            </label>
            <input
              id="calc-buffer"
              type="number"
              min="0"
              step="0.5"
              className="input-field"
              value={bufferMonths}
              onChange={(e) => setBufferMonths(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-goal-alloc" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Already Set Aside for Goals (INR/mo)
            </label>
            <input
              id="calc-goal-alloc"
              type="number"
              min="0"
              className="input-field"
              value={plannedGoalAlloc}
              onChange={(e) => setPlannedGoalAlloc(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-rate" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Loan Interest Rate (% per year)
            </label>
            <input
              id="calc-rate"
              type="number"
              min="0"
              step="0.1"
              className="input-field"
              value={loanRate}
              onChange={(e) => setLoanRate(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-tenure" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              EMI Duration (Months)
            </label>
            <input
              id="calc-tenure"
              type="number"
              min="1"
              className="input-field"
              value={loanTenure}
              onChange={(e) => setLoanTenure(e.target.value)}
            />
          </div>

          <div className="flex items-end">
            <button type="submit" disabled={busy} className="btn-navy w-full px-4 py-2.5 text-sm">
              {busy ? 'Calculating...' : 'Compare Options'}
            </button>
          </div>
        </form>

        {affordabilityResult && emiResult && (
          <div className="mt-6 space-y-4 border-t border-[#DCE3EE] pt-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="card-subtle space-y-2.5 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[#0B1F3A]">Option A: Save First &amp; Pay Full Price</h4>
                  <span
                    className={`rounded-md border px-2.5 py-0.5 text-xs font-semibold ${
                      affordabilityResult.can_afford_outright
                        ? 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]'
                        : 'border-[#DCE3EE] bg-[#FFFFFF] text-[#42546D]'
                    }`}
                  >
                    {affordabilityResult.can_afford_outright ? 'Affordable Now' : 'Save First'}
                  </span>
                </div>

                <p className="text-sm text-[#42546D]">
                  Cash usable after keeping {bufferMonths} month(s) emergency cushion (
                  {formatInr(affordabilityResult.recommended_safety_buffer)}):{' '}
                  <strong className="tabular-nums text-[#0B1F3A]">
                    {formatInr(affordabilityResult.usable_cash_after_buffer)}
                  </strong>
                </p>

                <p className="text-sm text-[#42546D]">
                  Extra money still needed:{' '}
                  <strong className="tabular-nums text-[#0B1F3A]">
                    {formatInr(affordabilityResult.shortfall_if_outright)}
                  </strong>
                  {affordabilityResult.months_to_save_first !== null &&
                  affordabilityResult.months_to_save_first !== undefined
                    ? ` · About ${affordabilityResult.months_to_save_first} month(s) of saving`
                    : ' · Monthly surplus after goals is too tight right now'}
                </p>

                <p className="text-sm font-semibold text-[#0F7A55] tabular-nums">
                  Total cost: {formatInr(affordabilityResult.purchase_price)} (₹0 loan interest)
                </p>
              </div>

              <div className="card-subtle space-y-2.5 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-[#0B1F3A]">Option B: Loan / Monthly EMI ({emiResult.label})</h4>
                  <span className="rounded-md border border-[#DCE3EE] bg-[#FFFFFF] px-2.5 py-0.5 text-xs font-semibold text-[#0B1F3A]">
                    Estimate
                  </span>
                </div>

                <p className="text-sm text-[#42546D]">
                  Estimated monthly EMI:{' '}
                  <strong className="tabular-nums text-[#0B1F3A]">
                    {formatInr(emiResult.estimated_monthly_emi)}/mo
                  </strong>{' '}
                  for {emiResult.tenure_months} months
                </p>

                <p className="text-sm text-[#42546D]">
                  Total paid back:{' '}
                  <strong className="tabular-nums text-[#0B1F3A]">{formatInr(emiResult.total_repayment)}</strong>{' '}
                  (includes{' '}
                  <strong className="tabular-nums text-[#B91C1C]">
                    {formatInr(emiResult.total_interest)}
                  </strong>{' '}
                  extra in interest)
                </p>

                <p className="text-sm text-[#42546D]">
                  Fits monthly budget after goals:{' '}
                  <strong
                    className={
                      affordabilityResult.emi_comparison.emi_fits_within_net_monthly_surplus
                        ? 'text-[#0F7A55]'
                        : 'text-[#B91C1C]'
                    }
                  >
                    {affordabilityResult.emi_comparison.emi_fits_within_net_monthly_surplus
                      ? 'Yes'
                      : 'No (tight monthly budget)'}
                  </strong>
                </p>
              </div>
            </div>

            <div>
              <button
                type="button"
                aria-expanded={showCompareDetails}
                onClick={() => setShowCompareDetails((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
              >
                <span>{showCompareDetails ? 'Hide calculation details' : 'See how this was calculated'}</span>
                {showCompareDetails ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {showCompareDetails && (
                <div className="mt-2 space-y-1.5 rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-4 text-xs text-[#42546D]">
                  <p>
                    <strong className="text-[#0B1F3A]">Save-first calculation:</strong>{' '}
                    {affordabilityResult.formula_breakdown}
                  </p>
                  <p>
                    <strong className="text-[#0B1F3A]">EMI formula:</strong> {emiResult.formula}
                  </p>
                  <p>
                    <strong className="text-[#0B1F3A]">Assumptions:</strong>{' '}
                    {affordabilityResult.assumptions.join(' | ')}
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(goalToDelete)}
        title="Delete Savings Goal?"
        message={
          goalToDelete
            ? `Are you sure you want to delete "${goalToDelete.title}"? Recorded contributions linked to this goal will also be removed.`
            : ''
        }
        loading={busy}
        onConfirm={handleConfirmDeleteGoal}
        onCancel={() => setGoalToDelete(null)}
      />
    </div>
  );
};
