-- ============================================================================
-- SpendWise AI - Migration 0001: Core Schema
-- Indian Household Finance Platform (Supabase PostgreSQL)
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$;

-- 1. profiles: minimal user profile (never store Aadhaar, PAN, PINs, or bank credentials)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL CHECK (char_length(trim(display_name)) > 0),
    preferred_currency TEXT NOT NULL DEFAULT 'INR' CHECK (preferred_currency = 'INR'),
    consent_financial_storage BOOLEAN NOT NULL DEFAULT FALSE,
    consent_updated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. households: household container
CREATE TABLE IF NOT EXISTS public.households (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    city TEXT,
    state TEXT,
    currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
    monthly_budget_target NUMERIC(14, 2) CHECK (monthly_budget_target IS NULL OR monthly_budget_target >= 0),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. household_members: family members & sharing consent
CREATE TABLE IF NOT EXISTS public.household_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    name TEXT NOT NULL CHECK (char_length(trim(name)) > 0),
    relationship TEXT NOT NULL DEFAULT 'Member',
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('organizer', 'member', 'viewer')),
    age_group TEXT NOT NULL DEFAULT 'adult' CHECK (age_group IN ('child', 'adult', 'senior')),
    is_earner BOOLEAN NOT NULL DEFAULT FALSE,
    share_with_household BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'invited', 'inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_household_members_unique_user
    ON public.household_members (household_id, user_id)
    WHERE user_id IS NOT NULL;

-- 4. transactions: income and expense ledger
CREATE TABLE IF NOT EXISTS public.transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    member_id UUID REFERENCES public.household_members(id) ON DELETE SET NULL,
    type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
    category TEXT NOT NULL CHECK (char_length(trim(category)) > 0),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    transaction_date DATE NOT NULL DEFAULT CURRENT_DATE,
    description TEXT NOT NULL DEFAULT '',
    payment_mode TEXT NOT NULL DEFAULT 'UPI' CHECK (payment_mode IN ('UPI', 'Bank Transfer', 'Cash', 'Debit Card', 'Credit Card', 'Auto-Debit', 'Other')),
    is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
    is_private BOOLEAN NOT NULL DEFAULT FALSE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. bills: recurring household bills & reminders
CREATE TABLE IF NOT EXISTS public.bills (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    member_id UUID REFERENCES public.household_members(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
    category TEXT NOT NULL DEFAULT 'Utilities',
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    due_day INTEGER NOT NULL DEFAULT 5 CHECK (due_day BETWEEN 1 AND 31),
    next_due_date DATE NOT NULL,
    frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (frequency IN ('monthly', 'quarterly', 'yearly', 'one_time')),
    is_autopay BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'paid', 'overdue')),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. loans: household loans & EMIs
CREATE TABLE IF NOT EXISTS public.loans (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    member_id UUID REFERENCES public.household_members(id) ON DELETE SET NULL,
    lender_name TEXT NOT NULL CHECK (char_length(trim(lender_name)) > 0),
    loan_type TEXT NOT NULL DEFAULT 'Home Loan',
    principal_amount NUMERIC(14, 2) NOT NULL CHECK (principal_amount > 0),
    outstanding_principal NUMERIC(14, 2) NOT NULL CHECK (outstanding_principal >= 0),
    annual_interest_rate NUMERIC(6, 3) NOT NULL CHECK (annual_interest_rate >= 0 AND annual_interest_rate <= 60),
    emi_amount NUMERIC(14, 2) NOT NULL CHECK (emi_amount >= 0),
    tenure_months INTEGER NOT NULL CHECK (tenure_months > 0),
    remaining_months INTEGER NOT NULL CHECK (remaining_months >= 0),
    next_emi_date DATE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. ious: informal family or friend IOUs
CREATE TABLE IF NOT EXISTS public.ious (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    from_member_id UUID REFERENCES public.household_members(id) ON DELETE SET NULL,
    to_member_id UUID REFERENCES public.household_members(id) ON DELETE SET NULL,
    counterparty_name TEXT NOT NULL CHECK (char_length(trim(counterparty_name)) > 0),
    direction TEXT NOT NULL CHECK (direction IN ('lent', 'borrowed')),
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    due_date DATE,
    notes TEXT NOT NULL DEFAULT '',
    is_settled BOOLEAN NOT NULL DEFAULT FALSE,
    settled_at TIMESTAMPTZ,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. goals: household savings goals
CREATE TABLE IF NOT EXISTS public.goals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    member_id UUID REFERENCES public.household_members(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK (char_length(trim(title)) > 0),
    category TEXT NOT NULL DEFAULT 'Emergency Fund',
    target_amount NUMERIC(14, 2) NOT NULL CHECK (target_amount > 0),
    current_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (current_amount >= 0),
    target_date DATE NOT NULL,
    priority TEXT NOT NULL DEFAULT 'important' CHECK (priority IN ('essential', 'important', 'aspirational')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'paused')),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. goal_contributions: user-entered contributions to goals
CREATE TABLE IF NOT EXISTS public.goal_contributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    goal_id UUID NOT NULL REFERENCES public.goals(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    member_id UUID REFERENCES public.household_members(id) ON DELETE SET NULL,
    amount NUMERIC(14, 2) NOT NULL CHECK (amount > 0),
    contribution_date DATE NOT NULL DEFAULT CURRENT_DATE,
    note TEXT NOT NULL DEFAULT '',
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. sources: official or approved information sources for RAG & schemes
CREATE TABLE IF NOT EXISTS public.sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    authority TEXT NOT NULL,
    topic TEXT NOT NULL,
    url TEXT NOT NULL,
    summary TEXT NOT NULL,
    published_or_updated_at DATE,
    last_checked_at DATE NOT NULL DEFAULT CURRENT_DATE,
    is_official BOOLEAN NOT NULL DEFAULT TRUE,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. recommendations: transparent review prompts & scheme matches
CREATE TABLE IF NOT EXISTS public.recommendations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('expense_review', 'scheme', 'savings_product', 'resilience')),
    title TEXT NOT NULL,
    rationale TEXT NOT NULL,
    estimated_benefit_or_cost TEXT NOT NULL DEFAULT '',
    missing_details JSONB NOT NULL DEFAULT '[]'::jsonb,
    match_status TEXT NOT NULL DEFAULT 'info' CHECK (match_status IN ('review_prompt', 'may_qualify', 'needs_more_details', 'likely_does_not_match', 'info')),
    source_id UUID REFERENCES public.sources(id) ON DELETE SET NULL,
    is_dismissed BOOLEAN NOT NULL DEFAULT FALSE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. chat_sessions: household AI conversation sessions
CREATE TABLE IF NOT EXISTS public.chat_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    title TEXT NOT NULL DEFAULT 'Household Finance Assistant',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. chat_messages: messages, tool audit records, and source citations
CREATE TABLE IF NOT EXISTS public.chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.chat_sessions(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool')),
    content TEXT NOT NULL,
    tool_calls JSONB NOT NULL DEFAULT '[]'::jsonb,
    citations JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for query performance
CREATE INDEX IF NOT EXISTS idx_household_members_household_user ON public.household_members(household_id, user_id);
CREATE INDEX IF NOT EXISTS idx_transactions_household_date ON public.transactions(household_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_household_category ON public.transactions(household_id, category);
CREATE INDEX IF NOT EXISTS idx_transactions_member ON public.transactions(member_id);
CREATE INDEX IF NOT EXISTS idx_bills_household_due ON public.bills(household_id, next_due_date);
CREATE INDEX IF NOT EXISTS idx_loans_household_status ON public.loans(household_id, status);
CREATE INDEX IF NOT EXISTS idx_ious_household_settled ON public.ious(household_id, is_settled);
CREATE INDEX IF NOT EXISTS idx_goals_household_status ON public.goals(household_id, status);
CREATE INDEX IF NOT EXISTS idx_goal_contributions_goal ON public.goal_contributions(goal_id, contribution_date DESC);
CREATE INDEX IF NOT EXISTS idx_recommendations_household_kind ON public.recommendations(household_id, kind);
CREATE INDEX IF NOT EXISTS idx_sources_topic ON public.sources(topic);
CREATE INDEX IF NOT EXISTS idx_chat_sessions_household ON public.chat_sessions(household_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON public.chat_messages(session_id, created_at ASC);

-- Updated_at triggers
DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'profiles', 'households', 'household_members', 'transactions',
        'bills', 'loans', 'ious', 'goals', 'goal_contributions',
        'sources', 'recommendations', 'chat_sessions', 'chat_messages'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();',
            tbl, tbl
        );
    END LOOP;
END $$;
