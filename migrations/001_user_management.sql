-- =============================================================================
-- Dyno Dashboard — Additive, Non-Destructive User Management & RBAC Migration
-- Version: 001
-- Target: Supabase PostgreSQL (public schema)
-- Safety: Purely additive (CREATE TABLE IF NOT EXISTS). Does NOT alter, reset,
--         truncate, or modify existing tables (e.g. uploaded_files) or auth.users.
-- =============================================================================

-- 1. Registered Dashboard Users (Readers managed by Administrator)
CREATE TABLE IF NOT EXISTS public.dashboard_users (
    id UUID PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('admin', 'editor', 'reader')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at TIMESTAMPTZ NULL
);

-- Idempotent additive upgrade if dashboard_users existed prior to adding 'editor' role
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'dashboard_users_role_check'
          AND conrelid = 'public.dashboard_users'::regclass
    ) THEN
        ALTER TABLE public.dashboard_users DROP CONSTRAINT dashboard_users_role_check;
        ALTER TABLE public.dashboard_users
            ADD CONSTRAINT dashboard_users_role_check CHECK (role IN ('admin', 'editor', 'reader'));
    END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_dashboard_users_email ON public.dashboard_users (LOWER(email));
CREATE INDEX IF NOT EXISTS idx_dashboard_users_status ON public.dashboard_users (status);

-- 2. Individual Section Permissions (Default-Deny: only explicitly granted rows exist)
CREATE TABLE IF NOT EXISTS public.user_section_permissions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES public.dashboard_users(id) ON DELETE CASCADE,
    section_key TEXT NOT NULL,
    granted_by TEXT NOT NULL,
    granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, section_key)
);

CREATE INDEX IF NOT EXISTS idx_user_section_permissions_user_id ON public.user_section_permissions (user_id);

-- 3. Server-Validated Reader Sessions (Opaque tokens stored as SHA-256 hashes only)
CREATE TABLE IF NOT EXISTS public.user_sessions (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES public.dashboard_users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash ON public.user_sessions (token_hash);
CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON public.user_sessions (user_id);

-- 4. Administrative Audit Log (Never stores passwords, hashes, or session tokens)
CREATE TABLE IF NOT EXISTS public.user_audit_logs (
    id UUID PRIMARY KEY,
    admin_email TEXT NOT NULL,
    target_user_id UUID NULL,
    target_user_email TEXT NOT NULL,
    action TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_audit_logs_created_at ON public.user_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_audit_logs_target_user ON public.user_audit_logs (target_user_id);

-- =============================================================================
-- Row Level Security (RLS) — Strictly Admin-Only Direct Access
-- Anonymous clients and non-admin Supabase JWTs receive ZERO rows & ZERO write access.
-- =============================================================================
ALTER TABLE public.dashboard_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_section_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'dashboard_users' AND policyname = 'admin_only_dashboard_users'
    ) THEN
        CREATE POLICY admin_only_dashboard_users ON public.dashboard_users
            FOR ALL TO authenticated
            USING (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com')
            WITH CHECK (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_section_permissions' AND policyname = 'admin_only_user_section_permissions'
    ) THEN
        CREATE POLICY admin_only_user_section_permissions ON public.user_section_permissions
            FOR ALL TO authenticated
            USING (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com')
            WITH CHECK (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_sessions' AND policyname = 'admin_only_user_sessions'
    ) THEN
        CREATE POLICY admin_only_user_sessions ON public.user_sessions
            FOR ALL TO authenticated
            USING (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com')
            WITH CHECK (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com');
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_audit_logs' AND policyname = 'admin_only_user_audit_logs'
    ) THEN
        CREATE POLICY admin_only_user_audit_logs ON public.user_audit_logs
            FOR ALL TO authenticated
            USING (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com')
            WITH CHECK (LOWER(auth.jwt() ->> 'email') = 'manannegi17@gmail.com');
    END IF;
END
$$;
