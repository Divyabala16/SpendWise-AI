import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  ChevronUp,
  Edit3,
  Plus,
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
    badgeClass: 'border border-[#16C79A]/30 bg-[#16C79A]/15 text-[#16C79A]',
  },
  important: {
    label: 'Important',
    badgeClass: 'border border-[#26A982]/30 bg-[#26A982]/15 text-[#26A982]',
  },
  aspirational: {
    label: 'Nice to have',
    badgeClass: 'border border-[#24372E] bg-[#172720] text-[#91A49A]',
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
  const [showPurchaseCalc, setShowPurchaseCalc] = useState(false);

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
    <div className="space-y-4">
      {/* 1. Header (My-ui.docx Page 5) */}
      <section aria-label="Goals header" className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#E7F0EA] sm:text-2xl">Goals</h2>
          <p className="text-xs text-[#91A49A]">Track savings targets, add contributions, and plan major purchases.</p>
        </div>

        <button
          type="button"
          onClick={openCreateGoal}
          aria-expanded={goalFormOpen}
          className="btn-primary inline-flex shrink-0 items-center gap-1.5 px-3.5 py-2 text-xs"
        >
          {goalFormOpen && !editingGoalId ? (
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{editingGoalId ? 'Editing goal' : goalFormOpen ? 'Close form' : 'New Goal'}</span>
        </button>
      </section>

      {/* 2. Dark 3-Card Summary Strip */}
      <section aria-label="Goals overview summary" className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Total Saved</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#16C79A]">{formatInr(goalsTotals.saved)}</p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Combined Target</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#E7F0EA]">{formatInr(goalsTotals.target)}</p>
          <p className="mt-1 text-[11px] text-[#66796F] tabular-nums">{formatInr(goalsTotals.remaining)} remaining</p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Overall Progress</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#E7F0EA]">{goalsTotals.pct}%</p>
          <p className="mt-1 text-[11px] text-[#66796F] tabular-nums">
            {goals.length} active goal(s) · Need {formatInr(goalsTotals.monthlyNeededTotal)}/mo
          </p>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 px-4 py-3 text-sm text-[#E47777]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* 3. Collapsible Create / Edit Goal Form */}
      {goalFormOpen && (
        <div ref={formPanelRef} className="card-surface border-[#16C79A]/40 p-5 sm:p-6">
          <form onSubmit={handleSaveGoal} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
              <h3 className="text-base font-semibold text-[#E7F0EA]">
                {editingGoalId ? 'Edit Goal' : 'New Savings Goal'}
              </h3>
              <button
                type="button"
                onClick={() => resetGoalForm(true)}
                aria-label="Close goal form"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#24372E] text-[#91A49A] hover:bg-[#172720] hover:text-[#E7F0EA]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-1">
                <label htmlFor="goal-title" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <label htmlFor="goal-category" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <label htmlFor="goal-priority" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <label htmlFor="goal-target" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <label htmlFor="goal-current" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <label htmlFor="goal-date" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
                <label htmlFor="goal-member" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
              <button type="submit" disabled={busy} className="btn-primary px-5 py-2 text-xs">
                {busy ? 'Saving...' : editingGoalId ? 'Update Goal' : 'Save Goal'}
              </button>
              <button type="button" onClick={() => resetGoalForm(true)} className="btn-secondary px-4 py-2 text-xs">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 4. 2-Column Goal Cards (My-ui.docx Page 5) */}
      <section aria-label="Household savings goals" className="space-y-3">
        {goals.length === 0 ? (
          <div className="card-surface p-8 text-center">
            <h4 className="text-base font-semibold text-[#E7F0EA]">No savings goals added yet</h4>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#91A49A]">
              Create a goal for emergencies, school fees, festivals, or a planned home purchase to track monthly savings.
            </p>
            <button type="button" onClick={openCreateGoal} className="btn-primary mt-4 inline-flex items-center gap-2 px-5 py-2 text-xs">
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Create First Goal</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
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
                <article key={goal.id} className="card-surface flex flex-col justify-between space-y-3.5 p-5">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="text-sm font-semibold text-[#E7F0EA]">{goal.title}</h4>
                          <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${priorityInfo.badgeClass}`}>
                            {priorityInfo.label}
                          </span>
                          {isCompleted && (
                            <span className="rounded bg-[#16C79A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#16C79A]">
                              Reached
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#91A49A]">
                          {ownerName || goal.category} ·{' '}
                          <span className={isOverdue ? 'font-semibold text-[#E47777]' : 'text-[#91A49A]'}>
                            {goal.plan.status_label}
                          </span>
                        </p>
                      </div>

                      <span className="shrink-0 text-sm font-bold tabular-nums text-[#16C79A]">
                        {goal.plan.progress_percent}%
                      </span>
                    </div>

                    {/* Slim Emerald Progress Bar */}
                    <div
                      role="progressbar"
                      aria-valuenow={progressValue}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${goal.title} savings progress`}
                      className="h-1.5 w-full overflow-hidden rounded-full bg-[#172720]"
                    >
                      <div
                        className="h-full rounded-full bg-[#16C79A] transition-all"
                        style={{ width: `${progressValue}%` }}
                      />
                    </div>

                    <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
                      <span className="text-[#91A49A]">
                        <strong className="text-[#E7F0EA]">{formatInr(goal.current_amount)}</strong> saved
                      </span>
                      <span className="text-[#66796F]">of {formatInr(goal.target_amount)}</span>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#1D2E26] pt-2.5 text-[11px] text-[#66796F]">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" aria-hidden="true" />
                        Target {formatDateShort(goal.target_date)}
                      </span>
                      <span className="tabular-nums text-[#91A49A]">
                        {isCompleted ? 'Target reached' : `${formatInr(goal.plan.estimated_monthly_saving_needed)}/mo needed`}
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons & Inline Contribution Form */}
                  <div className="space-y-3 border-t border-[#24372E] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setActiveContribGoalId(isContribOpen ? null : goal.id);
                        }}
                        aria-expanded={isContribOpen}
                        className="btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isContribOpen ? 'Close' : 'Add Money'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => startEditGoal(goal)}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs"
                      >
                        <Edit3 className="h-3.5 w-3.5 text-[#91A49A]" aria-hidden="true" />
                        <span>Edit</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setGoalToDelete(goal)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#24372E] bg-[#172720] px-2.5 py-1.5 text-xs font-medium text-[#E47777] hover:border-[#E47777]/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete</span>
                      </button>
                    </div>

                    {isContribOpen && (
                      <div className="card-subtle space-y-3 border-[#16C79A]/40 p-3.5">
                        <p className="text-xs font-semibold text-[#E7F0EA]">Add savings to “{goal.title}”</p>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <div>
                            <label htmlFor={`contrib-amt-${goal.id}`} className="mb-1 block text-[11px] font-medium text-[#91A49A]">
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

                          <div>
                            <label htmlFor={`contrib-member-${goal.id}`} className="mb-1 block text-[11px] font-medium text-[#91A49A]">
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

                          <div>
                            <label htmlFor={`contrib-note-${goal.id}`} className="mb-1 block text-[11px] font-medium text-[#91A49A]">
                              Short Note (Optional)
                            </label>
                            <input
                              id={`contrib-note-${goal.id}`}
                              type="text"
                              className="input-field"
                              placeholder="e.g. Monthly transfer"
                              value={contribNotes[goal.id] ?? ''}
                              onChange={(e) => setContribNotes((prev) => ({ ...prev, [goal.id]: e.target.value }))}
                            />
                          </div>

                          <div className="flex items-end">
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

                    {goal.recent_contributions.length > 0 && (
                      <div className="border-t border-[#1D2E26] pt-2.5">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHistoryIds((prev) => ({ ...prev, [goal.id]: !showAllContribs }))
                          }
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#91A49A] hover:text-[#16C79A]"
                        >
                          <span>Contribution history ({goal.recent_contributions.length})</span>
                          {showAllContribs ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                        {showAllContribs && (
                          <ul className="mt-1.5 space-y-1 text-xs text-[#91A49A]">
                            {visibleContribs.map((c) => (
                              <li key={c.id}>
                                <strong className="tabular-nums text-[#16C79A]">+{formatInr(c.amount)}</strong> on{' '}
                                {formatDateShort(c.contribution_date)}
                                {c.note ? ` — ${c.note}` : ''}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Collapsible Purchase Affordability & EMI Calculator (My-ui.docx Page 5) */}
      <section aria-label="Planned purchase affordability comparison" className="card-surface p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-sm font-semibold text-[#E7F0EA]">
              Purchase Affordability &amp; EMI Calculator
            </h3>
            <p className="text-xs text-[#91A49A]">
              Compare saving first vs. taking a loan (current surplus: {formatInr(availableMonthlyBalance)}/mo)
            </p>
          </div>

          <button
            type="button"
            aria-expanded={showPurchaseCalc}
            onClick={() => setShowPurchaseCalc((v) => !v)}
            className="btn-secondary inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <span>{showPurchaseCalc ? 'Hide calculator' : 'Open calculator'}</span>
            {showPurchaseCalc ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        {(showPurchaseCalc || Boolean(affordabilityResult)) && (
          <form onSubmit={runAffordabilityAndEmi} className="mt-5 grid grid-cols-1 gap-4 border-t border-[#24372E] pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="calc-item" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
            <label htmlFor="calc-price" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
            <label htmlFor="calc-cash" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
            <label htmlFor="calc-buffer" className="mb-1 block text-xs font-medium text-[#91A49A]">
              Emergency Cushion (Months)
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
            <label htmlFor="calc-goal-alloc" className="mb-1 block text-xs font-medium text-[#91A49A]">
              Goal Savings (INR/mo)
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
            <label htmlFor="calc-rate" className="mb-1 block text-xs font-medium text-[#91A49A]">
              Loan Interest Rate (% p.a.)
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
            <label htmlFor="calc-tenure" className="mb-1 block text-xs font-medium text-[#91A49A]">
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
            <button type="submit" disabled={busy} className="btn-primary w-full px-4 py-2 text-xs">
              {busy ? 'Calculating...' : 'Compare Options'}
            </button>
          </div>
          </form>
        )}

        {affordabilityResult && emiResult && (
          <div className="mt-6 space-y-4 border-t border-[#24372E] pt-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="card-subtle space-y-2.5 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-[#E7F0EA]">Option A: Save First &amp; Pay Full Price</h4>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      affordabilityResult.can_afford_outright
                        ? 'bg-[#16C79A]/15 text-[#16C79A]'
                        : 'bg-[#121E19] text-[#91A49A]'
                    }`}
                  >
                    {affordabilityResult.can_afford_outright ? 'Affordable Now' : 'Save First'}
                  </span>
                </div>

                <p className="text-xs text-[#91A49A]">
                  Cash usable after keeping {bufferMonths} month(s) emergency cushion (
                  {formatInr(affordabilityResult.recommended_safety_buffer)}):{' '}
                  <strong className="tabular-nums text-[#E7F0EA]">
                    {formatInr(affordabilityResult.usable_cash_after_buffer)}
                  </strong>
                </p>

                <p className="text-xs text-[#91A49A]">
                  Extra money still needed:{' '}
                  <strong className="tabular-nums text-[#E7F0EA]">
                    {formatInr(affordabilityResult.shortfall_if_outright)}
                  </strong>
                  {affordabilityResult.months_to_save_first !== null &&
                  affordabilityResult.months_to_save_first !== undefined
                    ? ` · About ${affordabilityResult.months_to_save_first} month(s) of saving`
                    : ' · Monthly surplus after goals is too tight right now'}
                </p>

                <p className="text-sm font-semibold text-[#16C79A] tabular-nums">
                  Total cost: {formatInr(affordabilityResult.purchase_price)} (₹0 loan interest)
                </p>
              </div>

              <div className="card-subtle space-y-2.5 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-semibold text-[#E7F0EA]">Option B: Loan / Monthly EMI ({emiResult.label})</h4>
                  <span className="rounded-full bg-[#D9B66F]/15 px-2.5 py-0.5 text-xs font-semibold text-[#D9B66F]">
                    Estimate
                  </span>
                </div>

                <p className="text-xs text-[#91A49A]">
                  Estimated monthly EMI:{' '}
                  <strong className="tabular-nums text-[#E7F0EA]">
                    {formatInr(emiResult.estimated_monthly_emi)}/mo
                  </strong>{' '}
                  for {emiResult.tenure_months} months
                </p>

                <p className="text-xs text-[#91A49A]">
                  Total paid back:{' '}
                  <strong className="tabular-nums text-[#E7F0EA]">{formatInr(emiResult.total_repayment)}</strong>{' '}
                  (includes{' '}
                  <strong className="tabular-nums text-[#E47777]">
                    {formatInr(emiResult.total_interest)}
                  </strong>{' '}
                  extra in interest)
                </p>

                <p className="text-xs text-[#91A49A]">
                  Fits monthly budget after goals:{' '}
                  <strong
                    className={
                      affordabilityResult.emi_comparison.emi_fits_within_net_monthly_surplus
                        ? 'text-[#16C79A]'
                        : 'text-[#E47777]'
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
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-[#16C79A] hover:bg-[#172720]"
              >
                <span>{showCompareDetails ? 'Hide formulas' : 'Show formulas'}</span>
                {showCompareDetails ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>

              {showCompareDetails && (
                <div className="card-subtle mt-2 space-y-1.5 p-4 text-xs text-[#91A49A]">
                  <p>
                    <strong className="text-[#E7F0EA]">Save-first calculation:</strong>{' '}
                    {affordabilityResult.formula_breakdown}
                  </p>
                  <p>
                    <strong className="text-[#E7F0EA]">EMI formula:</strong> {emiResult.formula}
                  </p>
                  <p>
                    <strong className="text-[#E7F0EA]">Assumptions:</strong>{' '}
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
