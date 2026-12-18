-- ============================================================================
-- SpendWise AI - Migration 0003: Analysis Sessions & Unified Financial Snapshots
-- Additive, non-destructive migration safe to apply after 0001 and 0002.
-- Does NOT modify existing ledger tables or load synthetic test data.
-- ============================================================================

-- 1. analysis_sessions: isolated user/household analysis sessions for manual and CSV sources
CREATE TABLE IF NOT EXISTS public.analysis_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    data_source TEXT NOT NULL CHECK (data_source IN ('manual', 'csv_upload')),
    session_name TEXT NOT NULL CHECK (char_length(trim(session_name)) > 0),
    analysis_type TEXT NOT NULL DEFAULT 'comprehensive' CHECK (
        analysis_type IN ('comprehensive', 'cashflow_and_stability', 'forecasting')
    ),
    processing_status TEXT NOT NULL DEFAULT 'uploaded_pending_mapping' CHECK (
        processing_status IN (
            'active_manual',
            'uploaded_pending_mapping',
            'preprocessed_pending_review',
            'approved_and_analyzed',
            'insufficient_data',
            'error'
        )
    ),
    is_active BOOLEAN NOT NULL DEFAULT FALSE,
    analysis_period TEXT,
    source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    column_mapping JSONB NOT NULL DEFAULT '{}'::jsonb,
    validation_report JSONB NOT NULL DEFAULT '{}'::jsonb,
    analysis_results JSONB,
    forecast_results JSONB,
    stability_assessment JSONB,
    cleaned_storage_ref TEXT,
    last_analyzed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. normalized_financial_snapshots: approved normalized member-month rows for unified analysis
CREATE TABLE IF NOT EXISTS public.normalized_financial_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.analysis_sessions(id) ON DELETE CASCADE,
    household_id UUID NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    owner_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    data_source TEXT NOT NULL CHECK (data_source IN ('manual', 'csv_upload')),
    source_row_number INTEGER,
    record_id TEXT NOT NULL,
    member_key TEXT NOT NULL,
    month TEXT NOT NULL,
    is_shared_in_household BOOLEAN,
    monthly_income_inr NUMERIC(14, 2),
    monthly_expenses_inr NUMERIC(14, 2),
    essential_expenses_inr NUMERIC(14, 2),
    discretionary_expenses_inr NUMERIC(14, 2),
    savings_balance_inr NUMERIC(14, 2),
    loan_outstanding_inr NUMERIC(14, 2),
    monthly_emi_inr NUMERIC(14, 2),
    recurring_bills_inr NUMERIC(14, 2),
    overdue_bills_inr NUMERIC(14, 2),
    iou_lent_inr NUMERIC(14, 2),
    iou_borrowed_inr NUMERIC(14, 2),
    goal_target_inr NUMERIC(14, 2),
    goal_current_inr NUMERIC(14, 2),
    goal_months_remaining INTEGER,
    needs_review BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analysis_sessions_household_owner
    ON public.analysis_sessions(household_id, owner_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analysis_sessions_active
    ON public.analysis_sessions(household_id, is_active);
CREATE INDEX IF NOT EXISTS idx_norm_snapshots_session_month
    ON public.normalized_financial_snapshots(session_id, month);
CREATE INDEX IF NOT EXISTS idx_norm_snapshots_household
    ON public.normalized_financial_snapshots(household_id);

-- Updated_at triggers (reuses public.set_updated_at from 0001)
DROP TRIGGER IF EXISTS trg_analysis_sessions_updated_at ON public.analysis_sessions;
CREATE TRIGGER trg_analysis_sessions_updated_at
    BEFORE UPDATE ON public.analysis_sessions
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_norm_snapshots_updated_at ON public.normalized_financial_snapshots;
CREATE TRIGGER trg_norm_snapshots_updated_at
    BEFORE UPDATE ON public.normalized_financial_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Immutable ownership & household_id guard (service_role only bypass, no current_user bypass)
CREATE OR REPLACE FUNCTION public.enforce_analysis_session_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF auth.role() = 'service_role' THEN
        RETURN NEW;
    END IF;
    IF NEW.household_id IS DISTINCT FROM OLD.household_id THEN
        RAISE EXCEPTION 'household_id is immutable on %', TG_TABLE_NAME USING ERRCODE = '42501';
    END IF;
    IF NEW.owner_user_id IS DISTINCT FROM OLD.owner_user_id THEN
        RAISE EXCEPTION 'owner_user_id is immutable on %', TG_TABLE_NAME USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_analysis_session_immutability() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.enforce_analysis_session_immutability() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_enforce_analysis_sessions_immutable ON public.analysis_sessions;
CREATE TRIGGER trg_enforce_analysis_sessions_immutable
    BEFORE UPDATE ON public.analysis_sessions
    FOR EACH ROW EXECUTE FUNCTION public.enforce_analysis_session_immutability();

DROP TRIGGER IF EXISTS trg_enforce_norm_snapshots_immutable ON public.normalized_financial_snapshots;
CREATE TRIGGER trg_enforce_norm_snapshots_immutable
    BEFORE UPDATE ON public.normalized_financial_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.enforce_analysis_session_immutability();

-- Enable RLS
ALTER TABLE public.analysis_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.normalized_financial_snapshots ENABLE ROW LEVEL SECURITY;

-- Policies for analysis_sessions
DROP POLICY IF EXISTS analysis_sessions_select_own ON public.analysis_sessions;
CREATE POLICY analysis_sessions_select_own ON public.analysis_sessions
    FOR SELECT TO authenticated
    USING (
        owner_user_id = auth.uid()
        AND public.is_household_member(household_id)
    );

DROP POLICY IF EXISTS analysis_sessions_insert_writer ON public.analysis_sessions;
CREATE POLICY analysis_sessions_insert_writer ON public.analysis_sessions
    FOR INSERT TO authenticated
    WITH CHECK (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    );

DROP POLICY IF EXISTS analysis_sessions_update_writer ON public.analysis_sessions;
CREATE POLICY analysis_sessions_update_writer ON public.analysis_sessions
    FOR UPDATE TO authenticated
    USING (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    )
    WITH CHECK (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    );

DROP POLICY IF EXISTS analysis_sessions_delete_writer ON public.analysis_sessions;
CREATE POLICY analysis_sessions_delete_writer ON public.analysis_sessions
    FOR DELETE TO authenticated
    USING (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    );

-- Policies for normalized_financial_snapshots
DROP POLICY IF EXISTS norm_snapshots_select_own ON public.normalized_financial_snapshots;
CREATE POLICY norm_snapshots_select_own ON public.normalized_financial_snapshots
    FOR SELECT TO authenticated
    USING (
        owner_user_id = auth.uid()
        AND public.is_household_member(household_id)
    );

DROP POLICY IF EXISTS norm_snapshots_insert_writer ON public.normalized_financial_snapshots;
CREATE POLICY norm_snapshots_insert_writer ON public.normalized_financial_snapshots
    FOR INSERT TO authenticated
    WITH CHECK (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    );

DROP POLICY IF EXISTS norm_snapshots_update_writer ON public.normalized_financial_snapshots;
CREATE POLICY norm_snapshots_update_writer ON public.normalized_financial_snapshots
    FOR UPDATE TO authenticated
    USING (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    )
    WITH CHECK (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    );

DROP POLICY IF EXISTS norm_snapshots_delete_writer ON public.normalized_financial_snapshots;
CREATE POLICY norm_snapshots_delete_writer ON public.normalized_financial_snapshots
    FOR DELETE TO authenticated
    USING (
        owner_user_id = auth.uid()
        AND public.is_household_writer(household_id)
    );
