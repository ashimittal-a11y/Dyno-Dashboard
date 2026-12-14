-- =============================================================================
-- DYNO 2.0 — MIGRATION 004: SAFE RECONCILIATION, STAGING & DATASET VERSIONING
-- =============================================================================
-- Purely additive (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`).
-- Aligns 100% with PostgresSafeOperationsAdapter.
-- =============================================================================

BEGIN;

-- 1. Non-destructive additive versioning columns on public.uploaded_files
ALTER TABLE public.uploaded_files ADD COLUMN IF NOT EXISTS dataset_status TEXT NOT NULL DEFAULT 'active';
ALTER TABLE public.uploaded_files ADD COLUMN IF NOT EXISTS version_id TEXT NULL;
ALTER TABLE public.uploaded_files ADD COLUMN IF NOT EXISTS payload_checksum TEXT NULL;
ALTER TABLE public.uploaded_files ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL;
CREATE INDEX IF NOT EXISTS idx_uploaded_files_dataset_status ON public.uploaded_files (dataset_status);

-- 2. Isolated Staging Tables
CREATE TABLE IF NOT EXISTS public.dyno_staging_batches (
    batch_id TEXT PRIMARY KEY,
    op_type TEXT NOT NULL CHECK (op_type IN ('reconciliation', 'inventory', 'live_dates')),
    target_month TEXT NULL,
    target_year INTEGER NULL,
    target_fy TEXT NULL,
    file_name TEXT NOT NULL,
    file_checksum TEXT NOT NULL,
    expected_chunks INTEGER NOT NULL DEFAULT 1,
    expected_records INTEGER NOT NULL DEFAULT 0,
    received_chunks INTEGER NOT NULL DEFAULT 0,
    source_version_hash TEXT NOT NULL DEFAULT '',
    preview_json JSONB NULL,
    validation_json JSONB NULL,
    status TEXT NOT NULL DEFAULT 'staging' CHECK (status IN ('staging', 'validated', 'preview_ready', 'failed', 'activated', 'rolled_back')),
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    activated_by TEXT NULL,
    activated_at TIMESTAMPTZ NULL
);

CREATE TABLE IF NOT EXISTS public.dyno_staging_chunks (
    batch_id TEXT NOT NULL REFERENCES public.dyno_staging_batches(batch_id) ON DELETE CASCADE,
    chunk_index INTEGER NOT NULL,
    record_count INTEGER NOT NULL,
    chunk_checksum TEXT NOT NULL,
    data JSONB NOT NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (batch_id, chunk_index)
);

-- 3. Dataset Version & Recoverable Deletion Checkpoints
CREATE TABLE IF NOT EXISTS public.dyno_dataset_versions (
    version_id TEXT PRIMARY KEY,
    op_type TEXT NOT NULL,
    dataset_key TEXT NOT NULL,
    previous_snapshot_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    new_snapshot_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_by TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Versioned Reconciliation History
CREATE TABLE IF NOT EXISTS public.dyno_reconciliation_history (
    batch_id TEXT PRIMARY KEY,
    target_month TEXT NOT NULL,
    target_year INTEGER NOT NULL,
    target_fy TEXT NOT NULL,
    previous_version_id TEXT NOT NULL,
    new_version_id TEXT NOT NULL,
    existing_revenue NUMERIC(14,2) NOT NULL DEFAULT 0,
    corrected_revenue NUMERIC(14,2) NOT NULL DEFAULT 0,
    revenue_diff NUMERIC(14,2) NOT NULL DEFAULT 0,
    revenue_diff_pct NUMERIC(8,2) NOT NULL DEFAULT 0,
    existing_units INTEGER NOT NULL DEFAULT 0,
    corrected_units INTEGER NOT NULL DEFAULT 0,
    unit_diff INTEGER NOT NULL DEFAULT 0,
    existing_records INTEGER NOT NULL DEFAULT 0,
    corrected_records INTEGER NOT NULL DEFAULT 0,
    authorized_user TEXT NOT NULL,
    approval_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL CHECK (status IN ('activated', 'rolled_back', 'failed')),
    validation_result TEXT NOT NULL,
    snapshot_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

-- 5. Operation Locks
CREATE TABLE IF NOT EXISTS public.dyno_operation_locks (
    lock_name TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL
);

-- 6. Atomic Operation Lock & Reconciliation Activation RPCs
CREATE OR REPLACE FUNCTION public.dyno_acquire_operation_lock(
    p_lock_name TEXT,
    p_owner_id TEXT,
    p_ttl_seconds INTEGER DEFAULT 120
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_owner TEXT;
    v_exp TIMESTAMPTZ;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('dyno_op_lock_' || p_lock_name));

    SELECT owner_id, expires_at INTO v_owner, v_exp
      FROM public.dyno_operation_locks
     WHERE lock_name = p_lock_name
       FOR UPDATE;

    IF NOT FOUND THEN
        INSERT INTO public.dyno_operation_locks (lock_name, owner_id, acquired_at, expires_at)
        VALUES (p_lock_name, p_owner_id, NOW(), NOW() + make_interval(secs => GREATEST(1, p_ttl_seconds)));
        RETURN TRUE;
    END IF;

    IF v_exp <= NOW() OR v_owner = p_owner_id THEN
        UPDATE public.dyno_operation_locks
           SET owner_id = p_owner_id,
               acquired_at = NOW(),
               expires_at = NOW() + make_interval(secs => GREATEST(1, p_ttl_seconds))
         WHERE lock_name = p_lock_name;
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

CREATE OR REPLACE FUNCTION public.dyno_release_operation_lock(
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
    DELETE FROM public.dyno_operation_locks
     WHERE lock_name = p_lock_name
       AND owner_id = p_owner_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted > 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.dyno_activate_reconciliation_atomic(
    p_batch_id TEXT,
    p_actor_email TEXT,
    p_expected_source_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
    v_batch RECORD;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('dyno_reconciliation_activate'));

    SELECT * INTO v_batch
      FROM public.dyno_staging_batches
     WHERE batch_id = p_batch_id
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'BATCH_NOT_FOUND');
    END IF;

    IF v_batch.source_version_hash <> '' AND p_expected_source_hash <> '' AND v_batch.source_version_hash <> p_expected_source_hash THEN
        RETURN jsonb_build_object('success', FALSE, 'error', 'STALE_PREVIEW_HASH');
    END IF;

    UPDATE public.dyno_staging_batches
       SET status = 'activated',
           activated_by = p_actor_email,
           activated_at = NOW()
     WHERE batch_id = p_batch_id;

    RETURN jsonb_build_object('success', TRUE, 'batch_id', p_batch_id, 'status', 'activated', 'activated_by', p_actor_email);
END;
$$;

-- 7. Strict Service-Role Only RLS on all 5 tables
ALTER TABLE public.dyno_staging_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dyno_staging_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dyno_dataset_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dyno_reconciliation_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dyno_operation_locks ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'dyno_staging_batches' AND policyname = 'service_role_only_staging_batches') THEN
        CREATE POLICY service_role_only_staging_batches ON public.dyno_staging_batches FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'dyno_staging_chunks' AND policyname = 'service_role_only_staging_chunks') THEN
        CREATE POLICY service_role_only_staging_chunks ON public.dyno_staging_chunks FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'dyno_dataset_versions' AND policyname = 'service_role_only_dataset_versions') THEN
        CREATE POLICY service_role_only_dataset_versions ON public.dyno_dataset_versions FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'dyno_reconciliation_history' AND policyname = 'service_role_only_reco_history') THEN
        CREATE POLICY service_role_only_reco_history ON public.dyno_reconciliation_history FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'dyno_operation_locks' AND policyname = 'service_role_only_op_locks') THEN
        CREATE POLICY service_role_only_op_locks ON public.dyno_operation_locks FOR ALL TO service_role USING (TRUE) WITH CHECK (TRUE);
    END IF;
END
$$;

COMMIT;
