-- =============================================================================
-- DYNO 2.0 — MIGRATION 002: RLS HARDENING FOR public.uploaded_files
-- =============================================================================
-- Idempotent, non-destructive RLS hardening:
--   - Ensures RLS is enabled on public.uploaded_files
--   - Removes permissive legacy policies (including "Enable all access for authenticated users")
--   - Grants strict admin-only authenticated access and service_role backend access
-- =============================================================================

BEGIN;

ALTER TABLE public.uploaded_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable all access for authenticated users" ON public.uploaded_files;
DROP POLICY IF EXISTS "Enable read access for all users" ON public.uploaded_files;
DROP POLICY IF EXISTS "Enable insert for all users" ON public.uploaded_files;
DROP POLICY IF EXISTS "Enable update for all users" ON public.uploaded_files;
DROP POLICY IF EXISTS "Enable delete for all users" ON public.uploaded_files;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'uploaded_files'
          AND policyname = 'admin_only_uploaded_files'
    ) THEN
        CREATE POLICY admin_only_uploaded_files ON public.uploaded_files
            FOR ALL TO authenticated
            USING (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com')
            WITH CHECK (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'uploaded_files'
          AND policyname = 'service_role_all_uploaded_files'
    ) THEN
        CREATE POLICY service_role_all_uploaded_files ON public.uploaded_files
            FOR ALL TO service_role
            USING (TRUE)
            WITH CHECK (TRUE);
    END IF;
END
$$;

COMMIT;
