-- ============================================================================
-- DYNO 2.0 — PHASE 2A.4 MIGRATION PROPOSAL (NOT EXECUTED)
-- Centralized Versioned Finance Rules & Reliable Cancellation Metadata Schema
--
-- STATUS: PROPOSAL ONLY — DO NOT EXECUTE AGAINST PRODUCTION WITHOUT EXPLICIT
--         TEAM REVIEW, STAGING VALIDATION, AND BUSINESS APPROVAL.
-- ============================================================================

-- 1. Centralized Active Channel Finance Rules (effective month + calendar year)
CREATE TABLE IF NOT EXISTS public.dyno_finance_rules (
  rule_id TEXT PRIMARY KEY,
  channel_key TEXT NOT NULL,
  effective_month TEXT NOT NULL,
  effective_year INTEGER NOT NULL,
  active_version_number INTEGER NOT NULL DEFAULT 1,
  active_value_json JSONB NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_dyno_finance_rule_period UNIQUE (channel_key, effective_month, effective_year)
);

-- 2. Immutable Finance Rule Version History (drafts, activations, rollbacks)
CREATE TABLE IF NOT EXISTS public.dyno_finance_rule_versions (
  version_id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL REFERENCES public.dyno_finance_rules(rule_id) ON DELETE RESTRICT,
  channel_key TEXT NOT NULL,
  effective_month TEXT NOT NULL,
  effective_year INTEGER NOT NULL,
  version_number INTEGER NOT NULL,
  base_version_number INTEGER NOT NULL,
  previous_value_json JSONB,
  new_value_json JSONB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'superseded', 'rolled_back')),
  change_reason TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  activated_by TEXT,
  activated_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_dyno_frv_rule_ver
  ON public.dyno_finance_rule_versions (rule_id, version_number DESC);

-- 3. Finance Rule Audit Trail
CREATE TABLE IF NOT EXISTS public.dyno_finance_rule_audit (
  event_id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL,
  version_id TEXT,
  action TEXT NOT NULL,
  actor_email TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Cancellation Metadata & Explicit Availability States
CREATE TABLE IF NOT EXISTS public.dyno_cancellation_batches (
  batch_id TEXT PRIMARY KEY,
  month_name TEXT NOT NULL,
  calendar_year INTEGER NOT NULL,
  indian_fy TEXT NOT NULL,
  availability_state TEXT NOT NULL CHECK (
    availability_state IN (
      'DATA_AVAILABLE',
      'CONFIRMED_ZERO',
      'MISSING_SOURCE_FILE',
      'INCOMPLETE_UPLOAD',
      'INVALID_SOURCE_FILE',
      'APPROVED_BUSINESS_EXCEPTION'
    )
  ),
  is_manual_upload BOOLEAN NOT NULL DEFAULT TRUE,
  source_file_name TEXT,
  file_checksum TEXT,
  record_count INTEGER NOT NULL DEFAULT 0,
  total_units NUMERIC NOT NULL DEFAULT 0,
  total_revenue NUMERIC NOT NULL DEFAULT 0,
  exception_reason TEXT,
  uploaded_by TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_dyno_canc_period UNIQUE (month_name, calendar_year)
);

-- 5. Strict Row-Level Security (Backend service_role only; zero direct anon writes)
ALTER TABLE public.dyno_finance_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dyno_finance_rule_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dyno_finance_rule_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dyno_cancellation_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_all_finance_rules" ON public.dyno_finance_rules;
CREATE POLICY "service_role_all_finance_rules" ON public.dyno_finance_rules
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "service_role_all_finance_rule_versions" ON public.dyno_finance_rule_versions;
CREATE POLICY "service_role_all_finance_rule_versions" ON public.dyno_finance_rule_versions
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "service_role_all_finance_rule_audit" ON public.dyno_finance_rule_audit;
CREATE POLICY "service_role_all_finance_rule_audit" ON public.dyno_finance_rule_audit
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

DROP POLICY IF EXISTS "service_role_all_cancellation_batches" ON public.dyno_cancellation_batches;
CREATE POLICY "service_role_all_cancellation_batches" ON public.dyno_cancellation_batches
  FOR ALL USING (auth.role() = 'service_role') WITH CHECK (auth.role() = 'service_role');

-- 6. Proposed Atomic Optimistic-Lock Activation RPC (PL/pgSQL)
CREATE OR REPLACE FUNCTION public.dyno_activate_finance_rule_atomic(
  p_rule_id TEXT,
  p_version_id TEXT,
  p_actor_email TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_rule public.dyno_finance_rules%ROWTYPE;
  v_ver  public.dyno_finance_rule_versions%ROWTYPE;
BEGIN
  SELECT * INTO v_rule FROM public.dyno_finance_rules WHERE rule_id = p_rule_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_FOUND: Finance rule % not found.', p_rule_id;
  END IF;

  SELECT * INTO v_ver FROM public.dyno_finance_rule_versions
   WHERE version_id = p_version_id AND rule_id = p_rule_id FOR UPDATE;
  IF NOT FOUND OR v_ver.status <> 'draft' THEN
    RAISE EXCEPTION 'VALIDATION_ERROR: Draft version % not found or not in draft state.', p_version_id;
  END IF;

  IF v_ver.base_version_number <> v_rule.active_version_number THEN
    RAISE EXCEPTION 'RULE_EDIT_CONFLICT: Rule % updated concurrently by % (active v%, draft base v%).',
      p_rule_id, v_rule.updated_by, v_rule.active_version_number, v_ver.base_version_number;
  END IF;

  UPDATE public.dyno_finance_rule_versions
     SET status = 'superseded'
   WHERE rule_id = p_rule_id AND status = 'active';

  UPDATE public.dyno_finance_rule_versions
     SET status = 'active', activated_by = p_actor_email, activated_at = NOW()
   WHERE version_id = p_version_id;

  UPDATE public.dyno_finance_rules
     SET active_version_number = v_ver.version_number,
         active_value_json = v_ver.new_value_json,
         updated_by = p_actor_email,
         updated_at = NOW()
   WHERE rule_id = p_rule_id;

  RETURN jsonb_build_object(
    'success', TRUE,
    'rule_id', p_rule_id,
    'active_version_number', v_ver.version_number,
    'activated_by', p_actor_email
  );
END;
$$;
