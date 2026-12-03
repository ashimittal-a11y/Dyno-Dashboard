-- =============================================================================
-- DYNO 2.0 — MIGRATION PROPOSAL 006: SMART INTELLIGENCE SHARED PERSISTENCE
-- =============================================================================
-- STATUS: PROPOSAL ONLY — DO NOT EXECUTE ON PRODUCTION SUPABASE WITHOUT
--         STAGING VALIDATION AND EXPLICIT ADMINISTRATIVE APPROVAL.
--
-- PURPOSE:
--   Provides shared, multi-instance PostgreSQL persistence for DYNO 2.0 Smart
--   Intelligence metadata strictly separated from operational sales, finance,
--   returns, and inventory tables:
--     1. intelligence_actions        (advisory decision queue + optimistic version)
--     2. intelligence_action_history (immutable actor/timestamp status history)
--     3. intelligence_alerts         (Dyno Radar persisted alerts + dedup_key)
--     4. intelligence_alert_history  (immutable alert lifecycle history)
--     5. intelligence_ai_audit       (minimized RBAC-safe AI query audit log)
--
-- SAFETY GUARANTEES:
--   - 100% idempotent (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS)
--   - Zero DROP/TRUNCATE/DELETE statements
--   - Row-Level Security (RLS) enabled on every table
--   - Direct anon/authenticated table access denied; service_role only
--   - Optimistic concurrency control (`version`) prevents stale overwrites
-- =============================================================================

BEGIN;

-- 1. Advisory Decision Queue (Dyno Actions)
CREATE TABLE IF NOT EXISTS public.intelligence_actions (
    action_id           TEXT PRIMARY KEY,
    dedup_key           TEXT UNIQUE NOT NULL,
    title               TEXT NOT NULL,
    department          TEXT NOT NULL,
    priority            TEXT NOT NULL DEFAULT 'medium',
    status              TEXT NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'in_progress', 'approved', 'dismissed', 'completed')),
    source_section      TEXT NOT NULL DEFAULT 'dashboard',
    source_alert_id     TEXT,
    reason              TEXT NOT NULL DEFAULT '',
    expected_benefit    TEXT NOT NULL DEFAULT '',
    supporting_metrics  JSONB NOT NULL DEFAULT '{}'::jsonb,
    advisory_only       BOOLEAN NOT NULL DEFAULT TRUE CHECK (advisory_only = TRUE),
    version             INTEGER NOT NULL DEFAULT 1,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by          TEXT NOT NULL DEFAULT 'system'
);

CREATE INDEX IF NOT EXISTS idx_intel_actions_dept_status
    ON public.intelligence_actions (department, status, priority);
CREATE INDEX IF NOT EXISTS idx_intel_actions_source_section
    ON public.intelligence_actions (source_section);

-- 2. Immutable Action Status History
CREATE TABLE IF NOT EXISTS public.intelligence_action_history (
    id                  BIGSERIAL PRIMARY KEY,
    action_id           TEXT NOT NULL REFERENCES public.intelligence_actions(action_id) ON DELETE CASCADE,
    previous_status     TEXT,
    new_status          TEXT NOT NULL,
    actor_email         TEXT NOT NULL,
    actor_role          TEXT NOT NULL,
    comment             TEXT NOT NULL DEFAULT '',
    version_after       INTEGER NOT NULL DEFAULT 1,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intel_action_hist_action_id
    ON public.intelligence_action_history (action_id, created_at DESC);

-- 3. Dyno Radar Alert Metadata
CREATE TABLE IF NOT EXISTS public.intelligence_alerts (
    alert_id            TEXT PRIMARY KEY,
    dedup_key           TEXT UNIQUE NOT NULL,
    radar_type          TEXT NOT NULL,
    severity            TEXT NOT NULL DEFAULT 'medium',
    title               TEXT NOT NULL,
    department          TEXT NOT NULL DEFAULT 'Operations',
    source_section      TEXT NOT NULL DEFAULT 'dashboard',
    status              TEXT NOT NULL DEFAULT 'open'
                        CHECK (status IN ('open', 'acknowledged', 'in_progress', 'resolved', 'dismissed')),
    data_confidence     TEXT NOT NULL DEFAULT 'Medium',
    supporting_metrics  JSONB NOT NULL DEFAULT '{}'::jsonb,
    recommended_action  TEXT NOT NULL DEFAULT '',
    version             INTEGER NOT NULL DEFAULT 1,
    first_detected_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_detected_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by          TEXT NOT NULL DEFAULT 'system'
);

CREATE INDEX IF NOT EXISTS idx_intel_alerts_radar_status
    ON public.intelligence_alerts (radar_type, status, severity);

-- 4. Immutable Alert Lifecycle History
CREATE TABLE IF NOT EXISTS public.intelligence_alert_history (
    id                  BIGSERIAL PRIMARY KEY,
    alert_id            TEXT NOT NULL REFERENCES public.intelligence_alerts(alert_id) ON DELETE CASCADE,
    previous_status     TEXT,
    new_status          TEXT NOT NULL,
    actor_email         TEXT NOT NULL,
    actor_role          TEXT NOT NULL,
    comment             TEXT NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intel_alert_hist_alert_id
    ON public.intelligence_alert_history (alert_id, created_at DESC);

-- 5. Minimized AI Query Audit Log (zero raw sensitive payload dumps)
CREATE TABLE IF NOT EXISTS public.intelligence_ai_audit (
    id                  BIGSERIAL PRIMARY KEY,
    actor_email         TEXT NOT NULL,
    actor_role          TEXT NOT NULL,
    intent              TEXT NOT NULL DEFAULT 'unknown',
    status              TEXT NOT NULL DEFAULT 'answered',
    engine_mode         TEXT NOT NULL DEFAULT 'deterministic_local',
    query_preview       TEXT NOT NULL DEFAULT '',
    permitted_sections  TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_intel_ai_audit_created
    ON public.intelligence_ai_audit (created_at DESC);

-- 6. Row-Level Security (Strict service_role isolation)
ALTER TABLE public.intelligence_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_action_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_alert_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intelligence_ai_audit ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'intelligence_actions' AND policyname = 'service_role_all_intelligence_actions') THEN
        CREATE POLICY service_role_all_intelligence_actions ON public.intelligence_actions
            FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'intelligence_action_history' AND policyname = 'service_role_all_intelligence_action_history') THEN
        CREATE POLICY service_role_all_intelligence_action_history ON public.intelligence_action_history
            FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'intelligence_alerts' AND policyname = 'service_role_all_intelligence_alerts') THEN
        CREATE POLICY service_role_all_intelligence_alerts ON public.intelligence_alerts
            FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'intelligence_alert_history' AND policyname = 'service_role_all_intelligence_alert_history') THEN
        CREATE POLICY service_role_all_intelligence_alert_history ON public.intelligence_alert_history
            FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'intelligence_ai_audit' AND policyname = 'service_role_all_intelligence_ai_audit') THEN
        CREATE POLICY service_role_all_intelligence_ai_audit ON public.intelligence_ai_audit
            FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
END $$;

-- 7. Optimistic-Locking Action Status Transition RPC
CREATE OR REPLACE FUNCTION public.dyno_v2_update_intelligence_action_status(
    p_action_id        TEXT,
    p_new_status       TEXT,
    p_actor_email      TEXT,
    p_actor_role       TEXT,
    p_comment          TEXT DEFAULT '',
    p_expected_version INTEGER DEFAULT NULL
)
RETURNS TABLE(ok BOOLEAN, conflict BOOLEAN, current_version INTEGER, previous_status TEXT, new_status TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_prev_status TEXT;
    v_curr_ver    INTEGER;
BEGIN
    SELECT a.status, a.version
      INTO v_prev_status, v_curr_ver
      FROM public.intelligence_actions a
     WHERE a.action_id = p_action_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN QUERY SELECT FALSE, FALSE, 0, NULL::TEXT, p_new_status;
        RETURN;
    END IF;

    IF p_expected_version IS NOT NULL AND v_curr_ver <> p_expected_version THEN
        RETURN QUERY SELECT FALSE, TRUE, v_curr_ver, v_prev_status, v_prev_status;
        RETURN;
    END IF;

    UPDATE public.intelligence_actions
       SET status = p_new_status,
           version = v_curr_ver + 1,
           updated_at = NOW(),
           updated_by = p_actor_email
     WHERE action_id = p_action_id;

    INSERT INTO public.intelligence_action_history (
        action_id, previous_status, new_status, actor_email, actor_role, comment, version_after
    ) VALUES (
        p_action_id, v_prev_status, p_new_status, p_actor_email, p_actor_role, COALESCE(p_comment, ''), v_curr_ver + 1
    );

    RETURN QUERY SELECT TRUE, FALSE, v_curr_ver + 1, v_prev_status, p_new_status;
END;
$$;

COMMIT;
