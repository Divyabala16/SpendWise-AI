-- ============================================================================
-- SpendWise AI - Migration 0002: Hardened Row Level Security (RLS) & Policies
-- Safe & repeatable to run after 0001_initial_schema.sql.
--
-- Security guarantees:
-- 1. RLS enabled on all 13 tables in public schema.
-- 2. Strict household isolation via active membership checks.
-- 3. Immutable household_members (household_id, user_id, role, status) for
--    non-organizers, and immutable household_id/user_id for all callers via
--    BEFORE UPDATE trigger (prevents cross-household moves & self-promotion).
-- 4. Viewer role ('viewer') enforced as read-only on household records.
-- 5. Private transactions visible/editable only by owner/creator; created_by
--    enforced as auth.uid() on insert and immutable on update.
-- 6. Cross-household goal_id references blocked on goal_contributions.
-- 7. Helper function EXECUTE privileges restricted to authenticated/service_role.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Helper Functions (SECURITY DEFINER + fixed search_path)
-- ----------------------------------------------------------------------------

-- Any active household member (organizer, member, or viewer) - used for SELECT
CREATE OR REPLACE FUNCTION public.is_household_member(target_household_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.household_members hm
        WHERE hm.household_id = target_household_id
          AND hm.user_id = auth.uid()
          AND hm.status = 'active'
    );
$$;

-- Active household writer (organizer or member; excludes read-only viewer)
CREATE OR REPLACE FUNCTION public.is_household_writer(target_household_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.household_members hm
        WHERE hm.household_id = target_household_id
          AND hm.user_id = auth.uid()
          AND hm.status = 'active'
          AND hm.role IN ('organizer', 'member')
    );
$$;

-- Active household organizer
CREATE OR REPLACE FUNCTION public.is_household_organizer(target_household_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.household_members hm
        WHERE hm.household_id = target_household_id
          AND hm.user_id = auth.uid()
          AND hm.status = 'active'
          AND hm.role = 'organizer'
    );
$$;

-- Unclaimed household creator bootstrap check (only when household has zero members yet)
CREATE OR REPLACE FUNCTION public.is_household_unclaimed_creator(target_household_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.households h
        WHERE h.id = target_household_id
          AND h.created_by = auth.uid()
    )
    AND NOT EXISTS (
        SELECT 1
        FROM public.household_members hm
        WHERE hm.household_id = target_household_id
    );
$$;

-- Restrict helper function execution away from PUBLIC/anon
REVOKE ALL ON FUNCTION public.is_household_member(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_household_writer(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_household_organizer(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_household_unclaimed_creator(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.is_household_member(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_household_writer(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_household_organizer(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_household_unclaimed_creator(UUID) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. Database-Level Immutability & Ownership Triggers (SECURITY INVOKER)
-- Trigger functions intentionally run as SECURITY INVOKER with fixed search_path
-- so current_user reflects the actual caller (never elevated to function owner).
-- ----------------------------------------------------------------------------

-- Enforce immutable fields on household_members updates
CREATE OR REPLACE FUNCTION public.enforce_household_members_update_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    -- Bypass ONLY for genuine Supabase service_role or direct DBA session
    IF (current_user = 'service_role' AND auth.role() = 'service_role')
       OR (current_user IN ('postgres', 'supabase_admin') AND session_user IN ('postgres', 'supabase_admin')) THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Permission denied: authentication required.'
            USING ERRCODE = '42501';
    END IF;

    -- Never allow moving a membership row to another household or reassigning user_id
    IF NEW.household_id IS DISTINCT FROM OLD.household_id THEN
        RAISE EXCEPTION 'Permission denied: household_id cannot be changed on an existing membership.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
        RAISE EXCEPTION 'Permission denied: user_id cannot be changed on an existing membership.'
            USING ERRCODE = '42501';
    END IF;

    -- Only an active organizer of OLD.household_id can change role or status
    IF NOT public.is_household_organizer(OLD.household_id) THEN
        IF OLD.user_id IS DISTINCT FROM auth.uid() THEN
            RAISE EXCEPTION 'Permission denied: only household organizers can update other members.'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.role IS DISTINCT FROM OLD.role THEN
            RAISE EXCEPTION 'Permission denied: only household organizers can change member roles.'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.status IS DISTINCT FROM OLD.status THEN
            RAISE EXCEPTION 'Permission denied: only household organizers can change member status.'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_household_members_update_rules() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_household_members_update_rules() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_household_members_enforce_update ON public.household_members;
CREATE TRIGGER trg_household_members_enforce_update
    BEFORE UPDATE ON public.household_members
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_household_members_update_rules();

-- Enforce immutable ownership and authorized privacy changes on transactions updates
CREATE OR REPLACE FUNCTION public.enforce_transactions_update_rules()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    IF (current_user = 'service_role' AND auth.role() = 'service_role')
       OR (current_user IN ('postgres', 'supabase_admin') AND session_user IN ('postgres', 'supabase_admin')) THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Permission denied: authentication required.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.household_id IS DISTINCT FROM OLD.household_id THEN
        RAISE EXCEPTION 'Permission denied: cannot move transaction to another household.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.created_by IS DISTINCT FROM OLD.created_by THEN
        RAISE EXCEPTION 'Permission denied: cannot reassign transaction ownership (created_by).'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.is_private IS DISTINCT FROM OLD.is_private
       AND OLD.created_by IS DISTINCT FROM auth.uid() THEN
        RAISE EXCEPTION 'Permission denied: only the transaction creator can change is_private.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_transactions_update_rules() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_transactions_update_rules() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_transactions_enforce_update ON public.transactions;
CREATE TRIGGER trg_transactions_enforce_update
    BEFORE UPDATE ON public.transactions
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_transactions_update_rules();

-- Enforce immutable household_id across all remaining household-scoped tables
CREATE OR REPLACE FUNCTION public.enforce_immutable_household_id()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
    IF (current_user = 'service_role' AND auth.role() = 'service_role')
       OR (current_user IN ('postgres', 'supabase_admin') AND session_user IN ('postgres', 'supabase_admin')) THEN
        RETURN NEW;
    END IF;

    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Permission denied: authentication required.'
            USING ERRCODE = '42501';
    END IF;

    IF NEW.household_id IS DISTINCT FROM OLD.household_id THEN
        RAISE EXCEPTION 'Permission denied: household_id cannot be changed on existing % records.', TG_TABLE_NAME
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_immutable_household_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_immutable_household_id() TO authenticated, service_role;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'bills', 'loans', 'ious', 'goals',
        'goal_contributions', 'recommendations', 'chat_sessions', 'chat_messages'
    ]
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_immutable_household_id ON public.%I;', tbl, tbl);
        EXECUTE format(
            'CREATE TRIGGER trg_%I_immutable_household_id BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.enforce_immutable_household_id();',
            tbl, tbl
        );
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Enable RLS on All 13 SpendWise AI Tables
-- ----------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ious ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goal_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- 4. Repeatable Policy Definitions (Drop if exists, then Create)
-- ----------------------------------------------------------------------------

-- === 1. profiles (strictly own profile) ===
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_delete_own" ON public.profiles;

CREATE POLICY "profiles_select_own" ON public.profiles
    FOR SELECT USING (auth.uid() = id);
CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_delete_own" ON public.profiles
    FOR DELETE USING (auth.uid() = id);

-- === 2. households (active members read; authenticated create; organizer modify/delete) ===
DROP POLICY IF EXISTS "households_select_member" ON public.households;
DROP POLICY IF EXISTS "households_insert_authenticated" ON public.households;
DROP POLICY IF EXISTS "households_update_organizer" ON public.households;
DROP POLICY IF EXISTS "households_delete_organizer" ON public.households;

CREATE POLICY "households_select_member" ON public.households
    FOR SELECT USING (public.is_household_member(id) OR created_by = auth.uid());
CREATE POLICY "households_insert_authenticated" ON public.households
    FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND created_by = auth.uid());
CREATE POLICY "households_update_organizer" ON public.households
    FOR UPDATE USING (public.is_household_organizer(id))
    WITH CHECK (public.is_household_organizer(id));
CREATE POLICY "households_delete_organizer" ON public.households
    FOR DELETE USING (public.is_household_organizer(id));

-- === 3. household_members (roster read; organizer/bootstrap insert; guarded update; organizer delete) ===
DROP POLICY IF EXISTS "members_select_member" ON public.household_members;
DROP POLICY IF EXISTS "members_insert_organizer_or_creator" ON public.household_members;
DROP POLICY IF EXISTS "members_update_organizer_or_self" ON public.household_members;
DROP POLICY IF EXISTS "members_update_organizer" ON public.household_members;
DROP POLICY IF EXISTS "members_update_self" ON public.household_members;
DROP POLICY IF EXISTS "members_delete_organizer" ON public.household_members;

CREATE POLICY "members_select_member" ON public.household_members
    FOR SELECT USING (public.is_household_member(household_id));

-- Organizers can add members to their household; initial household creator can bootstrap self as organizer once
CREATE POLICY "members_insert_organizer_or_creator" ON public.household_members
    FOR INSERT WITH CHECK (
        public.is_household_organizer(household_id)
        OR (
            user_id = auth.uid()
            AND role = 'organizer'
            AND status = 'active'
            AND public.is_household_unclaimed_creator(household_id)
        )
    );

-- Organizers can update members in their own household (household_id/user_id immutability enforced by trigger)
CREATE POLICY "members_update_organizer" ON public.household_members
    FOR UPDATE USING (public.is_household_organizer(household_id))
    WITH CHECK (public.is_household_organizer(household_id));

-- Active members can update only their own permitted profile/sharing preferences (trigger blocks role/status/household_id/user_id changes)
CREATE POLICY "members_update_self" ON public.household_members
    FOR UPDATE USING (
        user_id = auth.uid()
        AND status = 'active'
        AND public.is_household_member(household_id)
    )
    WITH CHECK (
        user_id = auth.uid()
        AND status = 'active'
        AND public.is_household_member(household_id)
    );

CREATE POLICY "members_delete_organizer" ON public.household_members
    FOR DELETE USING (public.is_household_organizer(household_id));

-- === 4. transactions (viewers read shared; writers create/edit/delete; private restricted to owner) ===
DROP POLICY IF EXISTS "transactions_select_member_and_privacy" ON public.transactions;
DROP POLICY IF EXISTS "transactions_insert_member" ON public.transactions;
DROP POLICY IF EXISTS "transactions_update_member" ON public.transactions;
DROP POLICY IF EXISTS "transactions_delete_member" ON public.transactions;
DROP POLICY IF EXISTS "transactions_insert_writer" ON public.transactions;
DROP POLICY IF EXISTS "transactions_update_writer" ON public.transactions;
DROP POLICY IF EXISTS "transactions_delete_writer" ON public.transactions;

CREATE POLICY "transactions_select_member_and_privacy" ON public.transactions
    FOR SELECT USING (
        public.is_household_member(household_id)
        AND (
            is_private = FALSE
            OR created_by = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.household_members hm
                WHERE hm.id = transactions.member_id AND hm.user_id = auth.uid()
            )
        )
    );

CREATE POLICY "transactions_insert_writer" ON public.transactions
    FOR INSERT WITH CHECK (
        public.is_household_writer(household_id)
        AND created_by = auth.uid()
        AND (
            member_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.household_members hm
                WHERE hm.id = transactions.member_id AND hm.household_id = transactions.household_id
            )
        )
    );

CREATE POLICY "transactions_update_writer" ON public.transactions
    FOR UPDATE USING (
        public.is_household_writer(household_id)
        AND (
            is_private = FALSE
            OR created_by = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.household_members hm
                WHERE hm.id = transactions.member_id AND hm.user_id = auth.uid()
            )
        )
    )
    WITH CHECK (
        public.is_household_writer(household_id)
        AND (
            member_id IS NULL
            OR EXISTS (
                SELECT 1 FROM public.household_members hm
                WHERE hm.id = transactions.member_id AND hm.household_id = transactions.household_id
            )
        )
    );

CREATE POLICY "transactions_delete_writer" ON public.transactions
    FOR DELETE USING (
        public.is_household_writer(household_id)
        AND (
            is_private = FALSE
            OR created_by = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.household_members hm
                WHERE hm.id = transactions.member_id AND hm.user_id = auth.uid()
            )
        )
    );

-- === 5. bills (viewers read-only; writers insert/update/delete) ===
DROP POLICY IF EXISTS "bills_all_member" ON public.bills;
DROP POLICY IF EXISTS "bills_select_member" ON public.bills;
DROP POLICY IF EXISTS "bills_insert_writer" ON public.bills;
DROP POLICY IF EXISTS "bills_update_writer" ON public.bills;
DROP POLICY IF EXISTS "bills_delete_writer" ON public.bills;

CREATE POLICY "bills_select_member" ON public.bills
    FOR SELECT USING (public.is_household_member(household_id));
CREATE POLICY "bills_insert_writer" ON public.bills
    FOR INSERT WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "bills_update_writer" ON public.bills
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "bills_delete_writer" ON public.bills
    FOR DELETE USING (public.is_household_writer(household_id));

-- === 6. loans (viewers read-only; writers insert/update/delete) ===
DROP POLICY IF EXISTS "loans_all_member" ON public.loans;
DROP POLICY IF EXISTS "loans_select_member" ON public.loans;
DROP POLICY IF EXISTS "loans_insert_writer" ON public.loans;
DROP POLICY IF EXISTS "loans_update_writer" ON public.loans;
DROP POLICY IF EXISTS "loans_delete_writer" ON public.loans;

CREATE POLICY "loans_select_member" ON public.loans
    FOR SELECT USING (public.is_household_member(household_id));
CREATE POLICY "loans_insert_writer" ON public.loans
    FOR INSERT WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "loans_update_writer" ON public.loans
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "loans_delete_writer" ON public.loans
    FOR DELETE USING (public.is_household_writer(household_id));

-- === 7. ious (viewers read-only; writers insert/update/delete) ===
DROP POLICY IF EXISTS "ious_all_member" ON public.ious;
DROP POLICY IF EXISTS "ious_select_member" ON public.ious;
DROP POLICY IF EXISTS "ious_insert_writer" ON public.ious;
DROP POLICY IF EXISTS "ious_update_writer" ON public.ious;
DROP POLICY IF EXISTS "ious_delete_writer" ON public.ious;

CREATE POLICY "ious_select_member" ON public.ious
    FOR SELECT USING (public.is_household_member(household_id));
CREATE POLICY "ious_insert_writer" ON public.ious
    FOR INSERT WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "ious_update_writer" ON public.ious
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "ious_delete_writer" ON public.ious
    FOR DELETE USING (public.is_household_writer(household_id));

-- === 8. goals (viewers read-only; writers insert/update/delete) ===
DROP POLICY IF EXISTS "goals_all_member" ON public.goals;
DROP POLICY IF EXISTS "goals_select_member" ON public.goals;
DROP POLICY IF EXISTS "goals_insert_writer" ON public.goals;
DROP POLICY IF EXISTS "goals_update_writer" ON public.goals;
DROP POLICY IF EXISTS "goals_delete_writer" ON public.goals;

CREATE POLICY "goals_select_member" ON public.goals
    FOR SELECT USING (public.is_household_member(household_id));
CREATE POLICY "goals_insert_writer" ON public.goals
    FOR INSERT WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "goals_update_writer" ON public.goals
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "goals_delete_writer" ON public.goals
    FOR DELETE USING (public.is_household_writer(household_id));

-- === 9. goal_contributions (viewers read-only; writers insert/update/delete; goal_id must belong to household_id) ===
DROP POLICY IF EXISTS "goal_contributions_all_member" ON public.goal_contributions;
DROP POLICY IF EXISTS "goal_contributions_select_member" ON public.goal_contributions;
DROP POLICY IF EXISTS "goal_contributions_insert_writer" ON public.goal_contributions;
DROP POLICY IF EXISTS "goal_contributions_update_writer" ON public.goal_contributions;
DROP POLICY IF EXISTS "goal_contributions_delete_writer" ON public.goal_contributions;

CREATE POLICY "goal_contributions_select_member" ON public.goal_contributions
    FOR SELECT USING (public.is_household_member(household_id));

CREATE POLICY "goal_contributions_insert_writer" ON public.goal_contributions
    FOR INSERT WITH CHECK (
        public.is_household_writer(household_id)
        AND EXISTS (
            SELECT 1 FROM public.goals g
            WHERE g.id = goal_contributions.goal_id
              AND g.household_id = goal_contributions.household_id
        )
    );

CREATE POLICY "goal_contributions_update_writer" ON public.goal_contributions
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (
        public.is_household_writer(household_id)
        AND EXISTS (
            SELECT 1 FROM public.goals g
            WHERE g.id = goal_contributions.goal_id
              AND g.household_id = goal_contributions.household_id
        )
    );

CREATE POLICY "goal_contributions_delete_writer" ON public.goal_contributions
    FOR DELETE USING (public.is_household_writer(household_id));

-- === 10. sources (authenticated read-only; managed via service_role/migrations) ===
DROP POLICY IF EXISTS "sources_select_authenticated" ON public.sources;

CREATE POLICY "sources_select_authenticated" ON public.sources
    FOR SELECT USING (auth.uid() IS NOT NULL);

-- === 11. recommendations (viewers read-only; writers insert/update/delete) ===
DROP POLICY IF EXISTS "recommendations_all_member" ON public.recommendations;
DROP POLICY IF EXISTS "recommendations_select_member" ON public.recommendations;
DROP POLICY IF EXISTS "recommendations_insert_writer" ON public.recommendations;
DROP POLICY IF EXISTS "recommendations_update_writer" ON public.recommendations;
DROP POLICY IF EXISTS "recommendations_delete_writer" ON public.recommendations;

CREATE POLICY "recommendations_select_member" ON public.recommendations
    FOR SELECT USING (public.is_household_member(household_id));
CREATE POLICY "recommendations_insert_writer" ON public.recommendations
    FOR INSERT WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "recommendations_update_writer" ON public.recommendations
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "recommendations_delete_writer" ON public.recommendations
    FOR DELETE USING (public.is_household_writer(household_id));

-- === 12. chat_sessions (viewers read-only; writers insert/update/delete) ===
DROP POLICY IF EXISTS "chat_sessions_all_member" ON public.chat_sessions;
DROP POLICY IF EXISTS "chat_sessions_select_member" ON public.chat_sessions;
DROP POLICY IF EXISTS "chat_sessions_insert_writer" ON public.chat_sessions;
DROP POLICY IF EXISTS "chat_sessions_update_writer" ON public.chat_sessions;
DROP POLICY IF EXISTS "chat_sessions_delete_writer" ON public.chat_sessions;

CREATE POLICY "chat_sessions_select_member" ON public.chat_sessions
    FOR SELECT USING (public.is_household_member(household_id));
CREATE POLICY "chat_sessions_insert_writer" ON public.chat_sessions
    FOR INSERT WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "chat_sessions_update_writer" ON public.chat_sessions
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (public.is_household_writer(household_id));
CREATE POLICY "chat_sessions_delete_writer" ON public.chat_sessions
    FOR DELETE USING (public.is_household_writer(household_id));

-- === 13. chat_messages (viewers read-only; writers insert/update/delete; session_id must match household_id) ===
DROP POLICY IF EXISTS "chat_messages_all_member" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_select_member" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_insert_writer" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_update_writer" ON public.chat_messages;
DROP POLICY IF EXISTS "chat_messages_delete_writer" ON public.chat_messages;

CREATE POLICY "chat_messages_select_member" ON public.chat_messages
    FOR SELECT USING (public.is_household_member(household_id));
CREATE POLICY "chat_messages_insert_writer" ON public.chat_messages
    FOR INSERT WITH CHECK (
        public.is_household_writer(household_id)
        AND EXISTS (
            SELECT 1 FROM public.chat_sessions cs
            WHERE cs.id = chat_messages.session_id
              AND cs.household_id = chat_messages.household_id
        )
    );
CREATE POLICY "chat_messages_update_writer" ON public.chat_messages
    FOR UPDATE USING (public.is_household_writer(household_id))
    WITH CHECK (
        public.is_household_writer(household_id)
        AND EXISTS (
            SELECT 1 FROM public.chat_sessions cs
            WHERE cs.id = chat_messages.session_id
              AND cs.household_id = chat_messages.household_id
        )
    );
CREATE POLICY "chat_messages_delete_writer" ON public.chat_messages
    FOR DELETE USING (public.is_household_writer(household_id));
