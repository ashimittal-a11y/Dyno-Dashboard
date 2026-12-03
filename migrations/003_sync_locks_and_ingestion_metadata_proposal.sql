-- =============================================================================
-- DYNO 2.0 — MIGRATION 003: DISTRIBUTED SYNC LOCKS & INGESTION METADATA
-- =============================================================================
-- Purely additive (`CREATE TABLE IF NOT EXISTS`). Provides cross-instance
-- PostgreSQL distributed sync lease tables and atomic lease RPCs consumed by
-- PostgresSyncLeaseAdapter (`dyno_acquire_sync_lease`, `dyno_release_sync_lease`).
-- =============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.dyno_sync_locks (
    lock_name TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.sync_runs (
    run_id UUID PRIMARY KEY,
    lock_name TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'skipped')),
    payload_checksum TEXT NULL,
    orders_count INTEGER NOT NULL DEFAULT 0,
    rows_count INTEGER NOT NULL DEFAULT 0,
    duplicates_removed INTEGER NOT NULL DEFAULT 0,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ NULL,
    error_type TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_sync_runs_lock_finished
    ON public.sync_runs (lock_name, finished_at DESC);

CREATE TABLE IF NOT EXISTS public.upload_checksums (
    id UUID PRIMARY KEY,
    upload_type TEXT NOT NULL CHECK (upload_type IN ('sales', 'returns', 'inventory', 'cancellations', 'launch_dates')),
    file_name TEXT NOT NULL,
    file_checksum TEXT NOT NULL,
    payload_checksum TEXT NULL,
    row_count INTEGER NOT NULL DEFAULT 0,
    date_start DATE NULL,
    date_end DATE NULL,
    uploaded_by TEXT NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_upload_checksums_file_hash
    ON public.upload_checksums (file_checksum);

-- Atomic cross-instance distributed sync lease acquisition / renewal
CREATE OR REPLACE FUNCTION public.dyno_acquire_sync_lease(
    p_lock_name TEXT,
    p_owner_id TEXT,
    p_ttl_seconds INTEGER DEFAULT 300
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_existing_owner TEXT;
    v_existing_exp TIMESTAMPTZ;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('dyno_sync_lease_' || p_lock_name));

    SELECT owner_id, expires_at
      INTO v_existing_owner, v_existing_exp
      FROM public.dyno_sync_locks
     WHERE lock_name = p_lock_name
       FOR UPDATE;

    IF NOT FOUND THEN
        INSERT INTO public.dyno_sync_locks (lock_name, owner_id, acquired_at, expires_at)
        VALUES (p_lock_name, p_owner_id, NOW(), NOW() + make_interval(secs => GREATEST(1, p_ttl_seconds)));
        RETURN TRUE;
    END IF;

    IF v_existing_exp <= NOW() OR v_existing_owner = p_owner_id THEN
        UPDATE public.dyno_sync_locks
           SET owner_id = p_owner_id,
               acquired_at = NOW(),
               expires_at = NOW() + make_interval(secs => GREATEST(1, p_ttl_seconds))
         WHERE lock_name = p_lock_name;
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

-- Atomic owner-verified lease release
CREATE OR REPLACE FUNCTION public.dyno_release_sync_lease(
    p_lock_name TEXT,
    p_owner_id TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_deleted INTEGER;
BEGIN
    DELETE FROM public.dyno_sync_locks
     WHERE lock_name = p_lock_name
       AND owner_id = p_owner_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted > 0;
END;
$$;

-- Strict Service-Role Only RLS on all 3 operational tables
ALTER TABLE public.dyno_sync_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upload_checksums ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'dyno_sync_locks' AND policyname = 'service_role_only_sync_locks') THEN
        CREATE POLICY service_role_only_sync_locks ON public.dyno_sync_locks FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'sync_runs' AND policyname = 'service_role_only_sync_runs') THEN
        CREATE POLICY service_role_only_sync_runs ON public.sync_runs FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'upload_checksums' AND policyname = 'service_role_only_upload_checksums') THEN
        CREATE POLICY service_role_only_upload_checksums ON public.upload_checksums FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
END
$$;

COMMIT;
