"""
Dyno Dashboard — Backend Authentication, RBAC Permission Store & Audit Logger.

Supports two persistence backends with identical 4-table relational schemas:
1. Isolated Local SQLite (default on localhost: data/dyno_auth_local.db) — guarantees
   local testing never modifies production Supabase records.
2. Supabase PostgreSQL REST API (auto-selected on Railway or when DYNO_AUTH_STORE=supabase)
   using the additive tables defined in migrations/001_user_management.sql.

Security properties:
- Default-deny section permissions for all newly created Reader accounts.
- Passwords hashed with Werkzeug scrypt (salted, never stored in plaintext).
- Opaque cryptographically random session tokens stored exclusively as SHA-256 hashes.
- Live DB validation on every Reader request (role, active status, must_change_password, permissions).
- Immediate server-side session revocation on deactivation, password reset, logout, or access revocation.
- Existing Administrator account (manannegi17@gmail.com) is strictly protected and verified via Supabase Auth.
"""

import hashlib
import json
import os
import re
import secrets
import sqlite3
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timedelta, timezone
from werkzeug.security import check_password_hash, generate_password_hash

# Enforce verified TLS certificate validation across all backend HTTPS calls
def _build_verified_ssl_context():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


_ssl_ctx = _build_verified_ssl_context()


def _load_env_file_once():
    """Safely populate unset os.environ keys from local .env during local development."""
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env")
    if not os.path.exists(env_path):
        return
    try:
        with open(env_path, "r", encoding="utf-8") as fh:
            for line in fh:
                stripped = line.strip()
                if not stripped or stripped.startswith("#") or "=" not in stripped:
                    continue
                k, v = stripped.split("=", 1)
                k = k.strip()
                v = v.strip().strip('"').strip("'")
                if k and k not in os.environ:
                    os.environ[k] = v
    except Exception:
        pass


_load_env_file_once()

SUPABASE_URL = os.environ.get("SUPABASE_URL", "https://vvruwxrhwppozvrprcix.supabase.co").strip().rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_KEY", "").strip()
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()


def _get_supabase_apikey():
    return (
        os.environ.get("SUPABASE_SERVICE_ROLE_KEY", SUPABASE_SERVICE_ROLE_KEY).strip()
        or os.environ.get("SUPABASE_KEY", SUPABASE_KEY).strip()
    )


def is_prod_write_blocked():
    """Guard against accidental writes to production Supabase from isolated local dev/test sessions."""
    if os.environ.get("DYNO_ISOLATED_MODE", "").strip() == "1":
        return True
    if os.environ.get("DYNO_BLOCK_PROD_WRITES", "").strip() == "1":
        return True
    is_railway = bool(os.environ.get("RAILWAY_ENVIRONMENT") or os.environ.get("RAILWAY_PROJECT_ID"))
    if not is_railway and os.environ.get("DYNO_ALLOW_PROD_WRITES", "0").strip() != "1":
        return True
    return False


_raw_admin_emails = os.environ.get("DYNO_ADMIN_EMAILS", "manannegi17@gmail.com")
ADMIN_EMAILS = frozenset(e.strip().lower() for e in _raw_admin_emails.split(",") if e.strip())
ASSIGNABLE_ROLES = frozenset({"reader", "editor"})
EDITOR_OPERATIONAL_SECTIONS = frozenset({"raw_files", "reco"})

# Canonical ordered list of all 9 existing dashboard sections (exact match to specification)
VALID_SECTIONS = (
    "dashboard",
    "finance",
    "trends",
    "insights",
    "inventory",
    "product_level",
    "goals",
    "previous_years",
    "intelli_report",
)
VALID_SECTION_SET = frozenset(VALID_SECTIONS)

# DYNO 2.0 newly introduced sections (default-deny for Readers unless explicitly authorized;
# granting an intelligence module NEVER expands underlying operational data categories)
OPTIONAL_INTELLIGENCE_SECTIONS = (
    "performance_intelligence",
    "d2c_growth",
    "dyno_pulse",
    "dyno_radar",
    "dyno_actions",
    "dyno_predict",
    "dyno_ai",
)
ALL_ASSIGNABLE_SECTIONS = VALID_SECTIONS + OPTIONAL_INTELLIGENCE_SECTIONS
READER_ELIGIBLE_SECTIONS = ALL_ASSIGNABLE_SECTIONS
READER_ELIGIBLE_SECTION_SET = frozenset(READER_ELIGIBLE_SECTIONS)
EDITOR_ELIGIBLE_SECTIONS = ALL_ASSIGNABLE_SECTIONS + ("raw_files", "reco")
EDITOR_ELIGIBLE_SECTION_SET = frozenset(EDITOR_ELIGIBLE_SECTIONS)
ALL_SECTIONS_WITH_ADMIN = EDITOR_ELIGIBLE_SECTIONS + ("user_management",)

# Strict least-privilege mapping from dashboard section -> uploaded_files categories
# Note: 'intelli_report' and 'dyno_*' intelligence sections intentionally grant NO extra raw data
# categories on their own so permissions can never expose data from unauthorized operational sections.
SECTION_DATA_CATEGORIES = {
    "dashboard": frozenset({"sales_current", "returns", "inventory"}),
    "finance": frozenset({"sales_current", "returns", "cancellations"}),
    "trends": frozenset({"sales_current", "returns"}),
    "insights": frozenset({"sales_current"}),
    "performance_intelligence": frozenset({"sales_current"}),
    "d2c_growth": frozenset({"sales_current", "returns", "cancellations", "inventory"}),
    "inventory": frozenset({"sales_current", "inventory", "launch_dates"}),
    "product_level": frozenset({"sales_current", "returns", "inventory"}),
    "goals": frozenset({"sales_current"}),
    "previous_years": frozenset({"sales_fy25", "inventory"}),
    "intelli_report": frozenset(),
    "dyno_pulse": frozenset(),
    "dyno_radar": frozenset(),
    "dyno_actions": frozenset(),
    "dyno_predict": frozenset(),
    "dyno_ai": frozenset(),
}

SESSION_TTL_HOURS = int(os.environ.get("DYNO_SESSION_TTL_HOURS", "24"))
EMAIL_REGEX = re.compile(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$")

# Short-TTL cache for verified Supabase Admin JWTs only (keyed by SHA-256 of JWT)
_admin_jwt_cache = {}
_admin_jwt_lock = threading.Lock()
_ADMIN_JWT_CACHE_TTL = 60.0

# Cached backend Supabase admin service token for server-side read-only data fetches
_backend_sb_token = {"token": None, "expires_at": 0.0}
_backend_sb_lock = threading.Lock()


def utc_now_iso():
    return datetime.now(timezone.utc).isoformat()


def normalize_email(email):
    return str(email or "").strip().lower()


def validate_email(email):
    norm = normalize_email(email)
    if not norm or len(norm) > 254 or not EMAIL_REGEX.match(norm):
        return None, "Please enter a valid email address."
    return norm, None


def validate_password_strength(password):
    if not isinstance(password, str) or len(password) < 8:
        return "Password must be at least 8 characters long."
    if len(password) > 128:
        return "Password must be at most 128 characters long."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"\d", password):
        return "Password must contain at least one letter and one number."
    return None


def hash_password(password):
    try:
        return generate_password_hash(password, method="scrypt")
    except Exception:
        return generate_password_hash(password, method="pbkdf2:sha256:600000")


def verify_password(password_hash, candidate_password):
    if not password_hash or not candidate_password:
        return False
    try:
        return check_password_hash(password_hash, candidate_password)
    except Exception:
        return False


def hash_session_token(raw_token):
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def validate_assignable_role(role):
    """Only 'reader' and 'editor' may be assigned via User Management. Admin promotion is strictly forbidden."""
    norm = str(role or "reader").strip().lower()
    if norm == "admin":
        raise PermissionError("Administrator role cannot be assigned or promoted via User Management.")
    if norm not in ASSIGNABLE_ROLES:
        raise ValueError("Role must be 'reader' (View Only) or 'editor' (Full Access).")
    return norm


def sanitize_sections(sections, role="reader"):
    """Filter section list to canonical valid keys for the given role preserving canonical order (default-deny)."""
    if not isinstance(sections, (list, tuple, set)):
        return []
    incoming = {str(s).strip() for s in sections if isinstance(s, str)}
    norm_role = str(role or "reader").strip().lower()
    if norm_role == "admin":
        allowed = ALL_SECTIONS_WITH_ADMIN
    elif norm_role == "editor":
        allowed = EDITOR_ELIGIBLE_SECTIONS
    else:
        allowed = READER_ELIGIBLE_SECTIONS
    return [s for s in allowed if s in incoming]


def sanitize_audit_details(details):
    """Defensively strip any sensitive credential fields before persisting audit records."""
    if not isinstance(details, dict):
        return {}
    blocked_substrings = ("password", "token", "secret", "hash", "credential", "authorization")
    clean = {}
    for k, v in details.items():
        key_lower = str(k).lower()
        if any(b in key_lower for b in blocked_substrings):
            continue
        clean[str(k)] = v
    return clean


def classify_uploaded_file(file_name):
    """Classify an uploaded_files record name into its strict authorization category."""
    if not file_name or not isinstance(file_name, str):
        return "excluded"
    name = file_name.strip()
    upper = name.upper()
    if upper.startswith("[DAILY_SYNC]") or "[DAILY_SYNC]" in upper:
        return "excluded"
    # Phase 2A.2: Narrowly exclude non-sales [CONFIG] archive files ONLY when feature flag is enabled
    from data_integrity import is_config_archive_file, is_exclude_config_archives_enabled
    if is_exclude_config_archives_enabled() and is_config_archive_file(name):
        return "excluded_config"
    if name.startswith("[CANCELLATION]"):
        return "cancellations"
    if name.startswith("[INVENTORY]"):
        return "inventory"
    if name.startswith("[LAUNCH_DATES]"):
        return "launch_dates"
    if name.startswith("[RETURN]"):
        if "2025" in name or "FY25" in name:
            return "sales_fy25"
        return "returns"
    if "FY25" in name:
        return "sales_fy25"
    return "sales_current"


def allowed_categories_for_permissions(permissions, section_filter=None):
    """Compute allowed file categories for a reader's active permissions (least privilege)."""
    perm_set = {p for p in (permissions or []) if p in READER_ELIGIBLE_SECTION_SET}
    if section_filter:
        if section_filter not in perm_set:
            return None  # Explicitly unauthorized section
        return set(SECTION_DATA_CATEGORIES.get(section_filter, frozenset()))
    allowed = set()
    for p in perm_set:
        allowed.update(SECTION_DATA_CATEGORIES.get(p, frozenset()))
    return allowed


def _public_user_dict(user_row, permissions):
    """Serialize user record safely — NEVER includes password_hash or session secrets."""
    role = user_row["role"]
    if role == "admin":
        effective_perms = list(ALL_SECTIONS_WITH_ADMIN)
    elif role == "editor":
        cleaned = sanitize_sections(permissions, role="editor")
        if cleaned:
            # Preserve backward compatibility for legacy Editors created before DYNO 2.0
            # who only had the original 9 VALID_SECTIONS stored without explicit operational keys
            cleaned_set = set(cleaned)
            if set(VALID_SECTIONS).issubset(cleaned_set) and not (cleaned_set & set(OPTIONAL_INTELLIGENCE_SECTIONS)) and not (cleaned_set & EDITOR_OPERATIONAL_SECTIONS):
                effective_perms = sanitize_sections(list(cleaned_set | EDITOR_OPERATIONAL_SECTIONS), role="editor")
            else:
                effective_perms = cleaned
        else:
            effective_perms = list(EDITOR_ELIGIBLE_SECTIONS)
    else:
        effective_perms = sanitize_sections(permissions, role="reader")
    return {
        "id": user_row["id"],
        "full_name": user_row["full_name"],
        "email": user_row["email"],
        "role": role,
        "status": user_row["status"],
        "must_change_password": bool(user_row["must_change_password"]),
        "permissions": effective_perms,
        "created_by": user_row["created_by"],
        "created_at": user_row["created_at"],
        "updated_at": user_row["updated_at"],
        "last_login_at": user_row.get("last_login_at"),
    }


def _http_json(url, method="GET", headers=None, payload=None, timeout=20):
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    with urllib.request.urlopen(req, timeout=timeout, context=_ssl_ctx) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw.strip() else None


def get_backend_supabase_token():
    """Obtain a valid Supabase bearer token for server-side Supabase REST operations."""
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", SUPABASE_SERVICE_ROLE_KEY).strip()
    if service_key:
        return service_key
    now = time.time()
    with _backend_sb_lock:
        if _backend_sb_token["token"] and now < _backend_sb_token["expires_at"] - 120:
            return _backend_sb_token["token"]
    from sync_worker import get_supabase_admin_token
    tok = get_supabase_admin_token()
    with _backend_sb_lock:
        _backend_sb_token["token"] = tok
        _backend_sb_token["expires_at"] = now + 3000
    return tok


def verify_supabase_admin_token(bearer_token):
    """
    Cryptographically verify a Supabase Auth JWT by calling Supabase /auth/v1/user,
    then confirm the verified email is an authorized administrator.
    """
    if not bearer_token or len(bearer_token) < 20:
        return None
    # Reader opaque tokens have a distinct prefix 'dyno_r_' — never confuse with Supabase JWTs
    if bearer_token.startswith("dyno_r_"):
        return None
    token_key = hash_session_token(bearer_token)
    now = time.time()
    with _admin_jwt_lock:
        cached = _admin_jwt_cache.get(token_key)
        if cached and cached["exp"] > now:
            return cached["user"]

    apikey = _get_supabase_apikey()
    if not apikey:
        return None

    try:
        user_data = _http_json(
            f"{SUPABASE_URL}/auth/v1/user",
            method="GET",
            headers={
                "apikey": apikey,
                "Authorization": f"Bearer {bearer_token}",
            },
            timeout=10,
        )
        email = normalize_email((user_data or {}).get("email"))
        if not email or email not in ADMIN_EMAILS:
            return None
        admin_principal = {
            "id": user_data.get("id", "admin"),
            "full_name": "Administrator",
            "email": email,
            "role": "admin",
            "status": "active",
            "must_change_password": False,
            "permissions": list(ALL_SECTIONS_WITH_ADMIN),
        }
        with _admin_jwt_lock:
            _admin_jwt_cache[token_key] = {
                "user": admin_principal,
                "exp": now + _ADMIN_JWT_CACHE_TTL,
            }
        return admin_principal
    except Exception:
        return None


def invalidate_admin_token_cache(bearer_token):
    if not bearer_token:
        return
    token_key = hash_session_token(bearer_token)
    with _admin_jwt_lock:
        _admin_jwt_cache.pop(token_key, None)


# =============================================================================
# 1. ISOLATED LOCAL SQLITE STORE (Localhost Testing & Isolated Environment)
# =============================================================================
class SqliteAuthStore:
    def __init__(self, db_path):
        self.db_path = db_path
        os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=15, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_schema(self):
        with self._lock:
            conn = self._connect()
            try:
                conn.executescript(
                    """
                    PRAGMA journal_mode = WAL;
                    CREATE TABLE IF NOT EXISTS dashboard_users (
                        id TEXT PRIMARY KEY,
                        full_name TEXT NOT NULL,
                        email TEXT NOT NULL UNIQUE,
                        password_hash TEXT NOT NULL,
                        role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('admin', 'editor', 'reader')),
                        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
                        must_change_password INTEGER NOT NULL DEFAULT 1,
                        created_by TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        last_login_at TEXT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_sqlite_users_email ON dashboard_users(email);

                    CREATE TABLE IF NOT EXISTS user_section_permissions (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        section_key TEXT NOT NULL,
                        granted_by TEXT NOT NULL,
                        granted_at TEXT NOT NULL,
                        UNIQUE(user_id, section_key),
                        FOREIGN KEY (user_id) REFERENCES dashboard_users(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_sqlite_perms_user ON user_section_permissions(user_id);

                    CREATE TABLE IF NOT EXISTS user_sessions (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        token_hash TEXT NOT NULL UNIQUE,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL,
                        revoked INTEGER NOT NULL DEFAULT 0,
                        FOREIGN KEY (user_id) REFERENCES dashboard_users(id) ON DELETE CASCADE
                    );
                    CREATE INDEX IF NOT EXISTS idx_sqlite_sessions_token ON user_sessions(token_hash);

                    CREATE TABLE IF NOT EXISTS user_audit_logs (
                        id TEXT PRIMARY KEY,
                        admin_email TEXT NOT NULL,
                        target_user_id TEXT NULL,
                        target_user_email TEXT NOT NULL,
                        action TEXT NOT NULL,
                        details TEXT NOT NULL DEFAULT '{}',
                        created_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS idx_sqlite_audit_created ON user_audit_logs(created_at DESC);
                    """
                )
                # Non-destructive migration if existing SQLite table had older CHECK constraint without 'editor'
                ddl_row = conn.execute(
                    "SELECT sql FROM sqlite_master WHERE type='table' AND name='dashboard_users'"
                ).fetchone()
                if ddl_row and ddl_row["sql"] and "'editor'" not in ddl_row["sql"]:
                    conn.execute("PRAGMA foreign_keys = OFF;")
                    conn.executescript(
                        """
                        BEGIN TRANSACTION;
                        CREATE TABLE dashboard_users_new (
                            id TEXT PRIMARY KEY,
                            full_name TEXT NOT NULL,
                            email TEXT NOT NULL UNIQUE,
                            password_hash TEXT NOT NULL,
                            role TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('admin', 'editor', 'reader')),
                            status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
                            must_change_password INTEGER NOT NULL DEFAULT 1,
                            created_by TEXT NOT NULL,
                            created_at TEXT NOT NULL,
                            updated_at TEXT NOT NULL,
                            last_login_at TEXT NULL
                        );
                        INSERT INTO dashboard_users_new SELECT * FROM dashboard_users;
                        DROP TABLE dashboard_users;
                        ALTER TABLE dashboard_users_new RENAME TO dashboard_users;
                        CREATE INDEX IF NOT EXISTS idx_sqlite_users_email ON dashboard_users(email);
                        COMMIT;
                        """
                    )
                    conn.execute("PRAGMA foreign_keys = ON;")
                conn.commit()
            finally:
                conn.close()

    def _get_permissions_locked(self, conn, user_id, role="editor"):
        rows = conn.execute(
            "SELECT section_key FROM user_section_permissions WHERE user_id = ?",
            (user_id,),
        ).fetchall()
        return sanitize_sections([r["section_key"] for r in rows], role=role)

    def _replace_permissions_locked(self, conn, user_id, permissions, admin_email, role="reader"):
        clean_perms = sanitize_sections(permissions, role=role)
        now = utc_now_iso()
        conn.execute("DELETE FROM user_section_permissions WHERE user_id = ?", (user_id,))
        for section_key in clean_perms:
            conn.execute(
                """
                INSERT INTO user_section_permissions (id, user_id, section_key, granted_by, granted_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (str(uuid.uuid4()), user_id, section_key, admin_email, now),
            )
        return clean_perms

    def _log_audit_locked(self, conn, admin_email, target_user_id, target_user_email, action, details=None):
        conn.execute(
            """
            INSERT INTO user_audit_logs (id, admin_email, target_user_id, target_user_email, action, details, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                str(uuid.uuid4()),
                normalize_email(admin_email),
                target_user_id,
                normalize_email(target_user_email),
                action,
                json.dumps(sanitize_audit_details(details or {})),
                utc_now_iso(),
            ),
        )

    def _revoke_user_sessions_locked(self, conn, user_id):
        conn.execute("UPDATE user_sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0", (user_id,))

    def list_users(self, search_query="", status_filter="", role_filter=""):
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute("SELECT * FROM dashboard_users ORDER BY created_at DESC").fetchall()
                perm_rows = conn.execute("SELECT user_id, section_key FROM user_section_permissions").fetchall()
                perms_by_user = {}
                for pr in perm_rows:
                    perms_by_user.setdefault(pr["user_id"], []).append(pr["section_key"])

                q = (search_query or "").strip().lower()
                st = (status_filter or "").strip().lower()
                rf = (role_filter or "").strip().lower()
                result = []
                for r in rows:
                    u = _public_user_dict(dict(r), perms_by_user.get(r["id"], []))
                    if st in ("active", "inactive") and u["status"] != st:
                        continue
                    if rf in ("reader", "editor", "admin") and u["role"] != rf:
                        continue
                    if q:
                        haystack = f"{u['full_name']} {u['email']} {u['role']} {u['status']} {' '.join(u['permissions'])}".lower()
                        if q not in haystack:
                            continue
                    result.append(u)
                return result
            finally:
                conn.close()

    def get_user_by_id(self, user_id):
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                if not row:
                    return None
                perms = self._get_permissions_locked(conn, user_id)
                return _public_user_dict(dict(row), perms)
            finally:
                conn.close()

    def create_user(self, full_name, email, password, status, permissions, admin_email, role="reader"):
        full_name = str(full_name or "").strip()
        if not full_name:
            raise ValueError("Full name is required.")
        norm_email, email_err = validate_email(email)
        if email_err:
            raise ValueError(email_err)
        if norm_email in ADMIN_EMAILS:
            raise FileExistsError("Cannot create an account with an administrator email.")
        pw_err = validate_password_strength(password)
        if pw_err:
            raise ValueError(pw_err)
        norm_role = validate_assignable_role(role)
        norm_status = "inactive" if str(status or "active").strip().lower() == "inactive" else "active"
        # Editor receives explicitly assigned sections (or all eligible sections if none specified); Reader uses strict default-deny
        if norm_role == "editor":
            explicit_ed = sanitize_sections(permissions, role="editor")
            clean_perms = explicit_ed if explicit_ed else list(EDITOR_ELIGIBLE_SECTIONS)
        else:
            clean_perms = sanitize_sections(permissions, role="reader")

        now = utc_now_iso()
        user_id = str(uuid.uuid4())
        pw_hash = hash_password(password)

        with self._lock:
            conn = self._connect()
            try:
                existing = conn.execute(
                    "SELECT id FROM dashboard_users WHERE LOWER(email) = ?", (norm_email,)
                ).fetchone()
                if existing:
                    raise FileExistsError("A user with this email / login ID already exists.")

                conn.execute(
                    """
                    INSERT INTO dashboard_users
                        (id, full_name, email, password_hash, role, status, must_change_password, created_by, created_at, updated_at, last_login_at)
                    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, NULL)
                    """,
                    (user_id, full_name, norm_email, pw_hash, norm_role, norm_status, normalize_email(admin_email), now, now),
                )
                self._replace_permissions_locked(conn, user_id, clean_perms, normalize_email(admin_email), role=norm_role)
                self._log_audit_locked(
                    conn,
                    admin_email,
                    user_id,
                    norm_email,
                    "USER_CREATED",
                    {"full_name": full_name, "role": norm_role, "status": norm_status, "permissions": clean_perms},
                )
                conn.commit()
                row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                return _public_user_dict(dict(row), clean_perms)
            finally:
                conn.close()

    def update_user(self, user_id, updates, admin_email):
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                if not row:
                    raise KeyError("User not found.")
                if row["email"].lower() in ADMIN_EMAILS or row["role"] == "admin":
                    raise PermissionError("Administrator account cannot be modified here.")

                old_user = dict(row)
                old_perms = self._get_permissions_locked(conn, user_id)

                new_full_name = str(updates.get("full_name", old_user["full_name"]) or "").strip()
                if not new_full_name:
                    raise ValueError("Full name cannot be empty.")

                new_email = old_user["email"]
                if "email" in updates and updates["email"] is not None:
                    norm_email, email_err = validate_email(updates["email"])
                    if email_err:
                        raise ValueError(email_err)
                    if norm_email in ADMIN_EMAILS:
                        raise FileExistsError("Cannot assign an administrator email to this account.")
                    if norm_email != old_user["email"]:
                        dup = conn.execute(
                            "SELECT id FROM dashboard_users WHERE LOWER(email) = ? AND id != ?",
                            (norm_email, user_id),
                        ).fetchone()
                        if dup:
                            raise FileExistsError("Another user with this email / login ID already exists.")
                        new_email = norm_email

                new_role = old_user["role"]
                if "role" in updates and updates["role"] is not None:
                    new_role = validate_assignable_role(updates["role"])

                new_status = old_user["status"]
                if "status" in updates and updates["status"] is not None:
                    st_val = str(updates["status"]).strip().lower()
                    if st_val not in ("active", "inactive"):
                        raise ValueError("Status must be 'active' or 'inactive'.")
                    new_status = st_val

                # Role-aware section permission assignment:
                # - Editor can have explicit custom sections (from EDITOR_ELIGIBLE_SECTIONS) or default to all eligible sections when promoted
                # - Downgrading Editor -> Reader requires explicit permission selection (no silent inheritance)
                # - Reader updates apply explicit sanitized permission list (READER_ELIGIBLE_SECTIONS only)
                if new_role == "editor":
                    if "permissions" in updates and isinstance(updates["permissions"], list):
                        target_perms = sanitize_sections(updates["permissions"], role="editor")
                        should_update_perms = True
                    elif old_user["role"] != "editor":
                        target_perms = list(EDITOR_ELIGIBLE_SECTIONS)
                        should_update_perms = True
                    else:
                        target_perms = old_perms
                        should_update_perms = False
                elif old_user["role"] == "editor" and new_role == "reader":
                    if "permissions" not in updates or not isinstance(updates["permissions"], list):
                        raise ValueError("When switching from Editor to Reader, you must explicitly select permitted sections.")
                    target_perms = sanitize_sections(updates["permissions"], role="reader")
                    should_update_perms = True
                elif "permissions" in updates and updates["permissions"] is not None:
                    target_perms = sanitize_sections(updates["permissions"], role="reader")
                    should_update_perms = True
                else:
                    target_perms = old_perms
                    should_update_perms = False

                now = utc_now_iso()
                conn.execute(
                    """
                    UPDATE dashboard_users
                    SET full_name = ?, email = ?, role = ?, status = ?, updated_at = ?
                    WHERE id = ?
                    """,
                    (new_full_name, new_email, new_role, new_status, now, user_id),
                )

                new_perms = old_perms
                if should_update_perms:
                    new_perms = self._replace_permissions_locked(conn, user_id, target_perms, normalize_email(admin_email), role=new_role)

                if new_status == "inactive":
                    self._revoke_user_sessions_locked(conn, user_id)

                if new_role != old_user["role"]:
                    self._log_audit_locked(
                        conn,
                        admin_email,
                        user_id,
                        new_email,
                        "ROLE_UPDATED",
                        {"previous_role": old_user["role"], "new_role": new_role},
                    )
                if new_status != old_user["status"]:
                    self._log_audit_locked(
                        conn,
                        admin_email,
                        user_id,
                        new_email,
                        "USER_DEACTIVATED" if new_status == "inactive" else "USER_ACTIVATED",
                        {"previous_status": old_user["status"], "new_status": new_status},
                    )
                if new_perms != old_perms:
                    self._log_audit_locked(
                        conn,
                        admin_email,
                        user_id,
                        new_email,
                        "PERMISSIONS_UPDATED",
                        {
                            "added": [p for p in new_perms if p not in old_perms],
                            "removed": [p for p in old_perms if p not in new_perms],
                            "permissions": new_perms,
                        },
                    )
                if new_full_name != old_user["full_name"] or new_email != old_user["email"]:
                    self._log_audit_locked(
                        conn,
                        admin_email,
                        user_id,
                        new_email,
                        "USER_UPDATED",
                        {"full_name": new_full_name, "email": new_email},
                    )

                conn.commit()
                updated_row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                return _public_user_dict(dict(updated_row), new_perms)
            finally:
                conn.close()

    def set_permissions(self, user_id, permissions, admin_email):
        return self.update_user(user_id, {"permissions": permissions}, admin_email)

    def set_status(self, user_id, status, admin_email):
        return self.update_user(user_id, {"status": status}, admin_email)

    def reset_password(self, user_id, new_password, admin_email):
        pw_err = validate_password_strength(new_password)
        if pw_err:
            raise ValueError(pw_err)
        pw_hash = hash_password(new_password)
        now = utc_now_iso()

        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                if not row:
                    raise KeyError("User not found.")
                if row["email"].lower() in ADMIN_EMAILS or row["role"] == "admin":
                    raise PermissionError("Administrator password cannot be reset via reader management.")

                conn.execute(
                    """
                    UPDATE dashboard_users
                    SET password_hash = ?, must_change_password = 1, updated_at = ?
                    WHERE id = ?
                    """,
                    (pw_hash, now, user_id),
                )
                self._revoke_user_sessions_locked(conn, user_id)
                self._log_audit_locked(
                    conn,
                    admin_email,
                    user_id,
                    row["email"],
                    "PASSWORD_RESET",
                    {"must_change_password": True, "sessions_revoked": True},
                )
                conn.commit()
                perms = self._get_permissions_locked(conn, user_id)
                updated_row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                return _public_user_dict(dict(updated_row), perms)
            finally:
                conn.close()

    def revoke_access(self, user_id, admin_email, deactivate=True):
        now = utc_now_iso()
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                if not row:
                    raise KeyError("User not found.")
                if row["email"].lower() in ADMIN_EMAILS or row["role"] == "admin":
                    raise PermissionError("Cannot revoke administrator access.")

                old_perms = self._get_permissions_locked(conn, user_id)
                self._replace_permissions_locked(conn, user_id, [], normalize_email(admin_email))
                self._revoke_user_sessions_locked(conn, user_id)
                new_status = "inactive" if deactivate else row["status"]
                conn.execute(
                    "UPDATE dashboard_users SET role = 'reader', status = ?, updated_at = ? WHERE id = ?",
                    (new_status, now, user_id),
                )
                self._log_audit_locked(
                    conn,
                    admin_email,
                    user_id,
                    row["email"],
                    "ACCESS_REVOKED",
                    {"removed_permissions": old_perms, "status": new_status, "sessions_revoked": True},
                )
                conn.commit()
                updated_row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                return _public_user_dict(dict(updated_row), [])
            finally:
                conn.close()

    def delete_user(self, user_id, admin_email):
        """Used only for isolated test cleanup or explicit admin removal."""
        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                if not row:
                    raise KeyError("User not found.")
                if row["email"].lower() in ADMIN_EMAILS or row["role"] == "admin":
                    raise PermissionError("Cannot delete administrator account.")
                conn.execute("DELETE FROM dashboard_users WHERE id = ?", (user_id,))
                self._log_audit_locked(
                    conn,
                    admin_email,
                    user_id,
                    row["email"],
                    "USER_DELETED",
                    {"full_name": row["full_name"]},
                )
                conn.commit()
                return True
            finally:
                conn.close()

    def authenticate_reader_login(self, email, password):
        norm_email = normalize_email(email)
        if not norm_email or not password:
            return None, "Invalid credentials. Please check your ID and password.", 401

        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute(
                    "SELECT * FROM dashboard_users WHERE LOWER(email) = ?", (norm_email,)
                ).fetchone()
                if not row or not verify_password(row["password_hash"], password):
                    return None, "Invalid credentials. Please check your ID and password.", 401
                if row["status"] != "active":
                    self._revoke_user_sessions_locked(conn, row["id"])
                    conn.commit()
                    return None, "Your account is inactive. Please contact the administrator.", 403

                raw_token = "dyno_r_" + secrets.token_urlsafe(48)
                tok_hash = hash_session_token(raw_token)
                now_dt = datetime.now(timezone.utc)
                expires_dt = now_dt + timedelta(hours=SESSION_TTL_HOURS)
                now_iso = now_dt.isoformat()

                conn.execute(
                    """
                    INSERT INTO user_sessions (id, user_id, token_hash, created_at, expires_at, revoked)
                    VALUES (?, ?, ?, ?, ?, 0)
                    """,
                    (str(uuid.uuid4()), row["id"], tok_hash, now_iso, expires_dt.isoformat()),
                )
                conn.execute(
                    "UPDATE dashboard_users SET last_login_at = ? WHERE id = ?",
                    (now_iso, row["id"]),
                )
                conn.commit()

                perms = self._get_permissions_locked(conn, row["id"])
                updated_row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (row["id"],)).fetchone()
                return {
                    "token": raw_token,
                    "expires_at": expires_dt.isoformat(),
                    "user": _public_user_dict(dict(updated_row), perms),
                }, None, 200
            finally:
                conn.close()

    def validate_reader_session(self, raw_token):
        if not raw_token or not raw_token.startswith("dyno_r_"):
            return None, "INVALID_TOKEN", 401
        tok_hash = hash_session_token(raw_token)
        now_dt = datetime.now(timezone.utc)

        with self._lock:
            conn = self._connect()
            try:
                sess = conn.execute(
                    "SELECT * FROM user_sessions WHERE token_hash = ?", (tok_hash,)
                ).fetchone()
                if not sess or sess["revoked"]:
                    return None, "SESSION_REVOKED", 401
                try:
                    exp_dt = datetime.fromisoformat(sess["expires_at"])
                    if exp_dt.tzinfo is None:
                        exp_dt = exp_dt.replace(tzinfo=timezone.utc)
                    if exp_dt <= now_dt:
                        conn.execute("UPDATE user_sessions SET revoked = 1 WHERE id = ?", (sess["id"],))
                        conn.commit()
                        return None, "SESSION_EXPIRED", 401
                except Exception:
                    return None, "SESSION_INVALID", 401

                user_row = conn.execute(
                    "SELECT * FROM dashboard_users WHERE id = ?", (sess["user_id"],)
                ).fetchone()
                if not user_row:
                    return None, "USER_NOT_FOUND", 401
                if user_row["status"] != "active":
                    self._revoke_user_sessions_locked(conn, user_row["id"])
                    conn.commit()
                    return None, "ACCOUNT_DEACTIVATED", 403

                perms = self._get_permissions_locked(conn, user_row["id"])
                return _public_user_dict(dict(user_row), perms), None, 200
            finally:
                conn.close()

    def change_reader_password(self, raw_token, current_password, new_password):
        user, err_code, status_code = self.validate_reader_session(raw_token)
        if not user:
            return None, err_code, status_code
        pw_err = validate_password_strength(new_password)
        if pw_err:
            return None, pw_err, 400
        if current_password == new_password:
            return None, "New password must be different from your current password.", 400

        with self._lock:
            conn = self._connect()
            try:
                row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user["id"],)).fetchone()
                if not row or not verify_password(row["password_hash"], current_password):
                    return None, "Current password is incorrect.", 400

                new_hash = hash_password(new_password)
                now_dt = datetime.now(timezone.utc)
                now_iso = now_dt.isoformat()
                conn.execute(
                    """
                    UPDATE dashboard_users
                    SET password_hash = ?, must_change_password = 0, updated_at = ?
                    WHERE id = ?
                    """,
                    (new_hash, now_iso, user["id"]),
                )
                # Rotate session token cleanly on password change
                self._revoke_user_sessions_locked(conn, user["id"])
                new_token = "dyno_r_" + secrets.token_urlsafe(48)
                expires_dt = now_dt + timedelta(hours=SESSION_TTL_HOURS)
                conn.execute(
                    """
                    INSERT INTO user_sessions (id, user_id, token_hash, created_at, expires_at, revoked)
                    VALUES (?, ?, ?, ?, ?, 0)
                    """,
                    (str(uuid.uuid4()), user["id"], hash_session_token(new_token), now_iso, expires_dt.isoformat()),
                )
                conn.commit()
                perms = self._get_permissions_locked(conn, user["id"])
                updated_row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user["id"],)).fetchone()
                return {
                    "token": new_token,
                    "expires_at": expires_dt.isoformat(),
                    "user": _public_user_dict(dict(updated_row), perms),
                }, None, 200
            finally:
                conn.close()

    def revoke_session_token(self, raw_token):
        if not raw_token or not raw_token.startswith("dyno_r_"):
            return
        tok_hash = hash_session_token(raw_token)
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("UPDATE user_sessions SET revoked = 1 WHERE token_hash = ?", (tok_hash,))
                conn.commit()
            finally:
                conn.close()

    def list_audit_logs(self, limit=100):
        limit = max(1, min(int(limit or 100), 500))
        with self._lock:
            conn = self._connect()
            try:
                rows = conn.execute(
                    "SELECT * FROM user_audit_logs ORDER BY created_at DESC LIMIT ?", (limit,)
                ).fetchall()
                logs = []
                for r in rows:
                    try:
                        parsed_details = json.loads(r["details"]) if r["details"] else {}
                    except Exception:
                        parsed_details = {}
                    logs.append(
                        {
                            "id": r["id"],
                            "admin_email": r["admin_email"],
                            "target_user_id": r["target_user_id"],
                            "target_user_email": r["target_user_email"],
                            "action": r["action"],
                            "details": sanitize_audit_details(parsed_details),
                            "created_at": r["created_at"],
                        }
                    )
                return logs
            finally:
                conn.close()


# =============================================================================
# 2. SUPABASE POSTGRESQL STORE (Persistent Production Storage across Railway)
# =============================================================================
class SupabaseAuthStore:
    def _headers(self, prefer=None):
        tok = get_backend_supabase_token()
        apikey = _get_supabase_apikey() or tok
        h = {
            "apikey": apikey,
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
        }
        if prefer:
            h["Prefer"] = prefer
        return h

    def _rest(self, path, method="GET", payload=None, prefer=None):
        if method.upper() != "GET" and is_prod_write_blocked():
            raise PermissionError("Production Supabase RBAC writes are blocked in isolated local development mode.")
        url = f"{SUPABASE_URL}/rest/v1/{path}"
        return _http_json(url, method=method, headers=self._headers(prefer=prefer), payload=payload, timeout=20)

    def _get_permissions(self, user_id, role="editor"):
        rows = self._rest(f"user_section_permissions?user_id=eq.{urllib.parse.quote(user_id)}&select=section_key") or []
        return sanitize_sections([r["section_key"] for r in rows], role=role)

    def _replace_permissions(self, user_id, permissions, admin_email, role="reader"):
        clean_perms = sanitize_sections(permissions, role=role)
        self._rest(f"user_section_permissions?user_id=eq.{urllib.parse.quote(user_id)}", method="DELETE")
        if clean_perms:
            now = utc_now_iso()
            records = [
                {
                    "id": str(uuid.uuid4()),
                    "user_id": user_id,
                    "section_key": s,
                    "granted_by": normalize_email(admin_email),
                    "granted_at": now,
                }
                for s in clean_perms
            ]
            self._rest("user_section_permissions", method="POST", payload=records)
        return clean_perms

    def _log_audit(self, admin_email, target_user_id, target_user_email, action, details=None):
        try:
            self._rest(
                "user_audit_logs",
                method="POST",
                payload=[
                    {
                        "id": str(uuid.uuid4()),
                        "admin_email": normalize_email(admin_email),
                        "target_user_id": target_user_id,
                        "target_user_email": normalize_email(target_user_email),
                        "action": action,
                        "details": sanitize_audit_details(details or {}),
                        "created_at": utc_now_iso(),
                    }
                ],
            )
        except Exception as e:
            print(f"[Audit Log Warning] Could not persist audit log: {e}")

    def _revoke_user_sessions(self, user_id):
        self._rest(
            f"user_sessions?user_id=eq.{urllib.parse.quote(user_id)}&revoked=eq.false",
            method="PATCH",
            payload={"revoked": True},
        )

    def list_users(self, search_query="", status_filter="", role_filter=""):
        users = self._rest("dashboard_users?select=*&order=created_at.desc") or []
        perm_rows = self._rest("user_section_permissions?select=user_id,section_key") or []
        perms_by_user = {}
        for pr in perm_rows:
            perms_by_user.setdefault(pr["user_id"], []).append(pr["section_key"])

        q = (search_query or "").strip().lower()
        st = (status_filter or "").strip().lower()
        rf = (role_filter or "").strip().lower()
        result = []
        for r in users:
            u = _public_user_dict(r, perms_by_user.get(r["id"], []))
            if st in ("active", "inactive") and u["status"] != st:
                continue
            if rf in ("reader", "editor", "admin") and u["role"] != rf:
                continue
            if q:
                haystack = f"{u['full_name']} {u['email']} {u['role']} {u['status']} {' '.join(u['permissions'])}".lower()
                if q not in haystack:
                    continue
            result.append(u)
        return result

    def get_user_by_id(self, user_id):
        rows = self._rest(f"dashboard_users?id=eq.{urllib.parse.quote(user_id)}&select=*") or []
        if not rows:
            return None
        return _public_user_dict(rows[0], self._get_permissions(user_id))

    def create_user(self, full_name, email, password, status, permissions, admin_email, role="reader"):
        full_name = str(full_name or "").strip()
        if not full_name:
            raise ValueError("Full name is required.")
        norm_email, email_err = validate_email(email)
        if email_err:
            raise ValueError(email_err)
        if norm_email in ADMIN_EMAILS:
            raise FileExistsError("Cannot create an account with an administrator email.")
        pw_err = validate_password_strength(password)
        if pw_err:
            raise ValueError(pw_err)
        norm_role = validate_assignable_role(role)
        norm_status = "inactive" if str(status or "active").strip().lower() == "inactive" else "active"
        if norm_role == "editor":
            explicit_ed = sanitize_sections(permissions, role="editor")
            clean_perms = explicit_ed if explicit_ed else list(EDITOR_ELIGIBLE_SECTIONS)
        else:
            clean_perms = sanitize_sections(permissions, role="reader")

        existing = self._rest(f"dashboard_users?email=eq.{urllib.parse.quote(norm_email)}&select=id") or []
        if existing:
            raise FileExistsError("A user with this email / login ID already exists.")

        now = utc_now_iso()
        user_id = str(uuid.uuid4())
        entry = {
            "id": user_id,
            "full_name": full_name,
            "email": norm_email,
            "password_hash": hash_password(password),
            "role": norm_role,
            "status": norm_status,
            "must_change_password": True,
            "created_by": normalize_email(admin_email),
            "created_at": now,
            "updated_at": now,
            "last_login_at": None,
        }
        self._rest("dashboard_users", method="POST", payload=[entry])
        self._replace_permissions(user_id, clean_perms, admin_email, role=norm_role)
        self._log_audit(
            admin_email,
            user_id,
            norm_email,
            "USER_CREATED",
            {"full_name": full_name, "role": norm_role, "status": norm_status, "permissions": clean_perms},
        )
        return _public_user_dict(entry, clean_perms)

    def update_user(self, user_id, updates, admin_email):
        rows = self._rest(f"dashboard_users?id=eq.{urllib.parse.quote(user_id)}&select=*") or []
        if not rows:
            raise KeyError("User not found.")
        old_user = rows[0]
        if old_user["email"].lower() in ADMIN_EMAILS or old_user["role"] == "admin":
            raise PermissionError("Administrator account cannot be modified here.")

        old_perms = self._get_permissions(user_id)
        new_full_name = str(updates.get("full_name", old_user["full_name"]) or "").strip()
        if not new_full_name:
            raise ValueError("Full name cannot be empty.")

        new_email = old_user["email"]
        if "email" in updates and updates["email"] is not None:
            norm_email, email_err = validate_email(updates["email"])
            if email_err:
                raise ValueError(email_err)
            if norm_email in ADMIN_EMAILS:
                raise FileExistsError("Cannot assign an administrator email to this account.")
            if norm_email != old_user["email"]:
                dup = self._rest(f"dashboard_users?email=eq.{urllib.parse.quote(norm_email)}&select=id") or []
                if dup and dup[0]["id"] != user_id:
                    raise FileExistsError("Another user with this email / login ID already exists.")
                new_email = norm_email

        new_role = old_user["role"]
        if "role" in updates and updates["role"] is not None:
            new_role = validate_assignable_role(updates["role"])

        new_status = old_user["status"]
        if "status" in updates and updates["status"] is not None:
            st_val = str(updates["status"]).strip().lower()
            if st_val not in ("active", "inactive"):
                raise ValueError("Status must be 'active' or 'inactive'.")
            new_status = st_val

        if new_role == "editor":
            if "permissions" in updates and isinstance(updates["permissions"], list):
                target_perms = sanitize_sections(updates["permissions"], role="editor")
                should_update_perms = True
            elif old_user["role"] != "editor":
                target_perms = list(EDITOR_ELIGIBLE_SECTIONS)
                should_update_perms = True
            else:
                target_perms = old_perms
                should_update_perms = False
        elif old_user["role"] == "editor" and new_role == "reader":
            if "permissions" not in updates or not isinstance(updates["permissions"], list):
                raise ValueError("When switching from Editor to Reader, you must explicitly select permitted sections.")
            target_perms = sanitize_sections(updates["permissions"], role="reader")
            should_update_perms = True
        elif "permissions" in updates and updates["permissions"] is not None:
            target_perms = sanitize_sections(updates["permissions"], role="reader")
            should_update_perms = True
        else:
            target_perms = old_perms
            should_update_perms = False

        now = utc_now_iso()
        self._rest(
            f"dashboard_users?id=eq.{urllib.parse.quote(user_id)}",
            method="PATCH",
            payload={"full_name": new_full_name, "email": new_email, "role": new_role, "status": new_status, "updated_at": now},
        )

        new_perms = old_perms
        if should_update_perms:
            new_perms = self._replace_permissions(user_id, target_perms, admin_email, role=new_role)

        if new_status == "inactive":
            self._revoke_user_sessions(user_id)

        if new_role != old_user["role"]:
            self._log_audit(
                admin_email,
                user_id,
                new_email,
                "ROLE_UPDATED",
                {"previous_role": old_user["role"], "new_role": new_role},
            )
        if new_status != old_user["status"]:
            self._log_audit(
                admin_email,
                user_id,
                new_email,
                "USER_DEACTIVATED" if new_status == "inactive" else "USER_ACTIVATED",
                {"previous_status": old_user["status"], "new_status": new_status},
            )
        if new_perms != old_perms:
            self._log_audit(
                admin_email,
                user_id,
                new_email,
                "PERMISSIONS_UPDATED",
                {
                    "added": [p for p in new_perms if p not in old_perms],
                    "removed": [p for p in old_perms if p not in new_perms],
                    "permissions": new_perms,
                },
            )
        if new_full_name != old_user["full_name"] or new_email != old_user["email"]:
            self._log_audit(
                admin_email,
                user_id,
                new_email,
                "USER_UPDATED",
                {"full_name": new_full_name, "email": new_email},
            )
        return self.get_user_by_id(user_id)

    def set_permissions(self, user_id, permissions, admin_email):
        return self.update_user(user_id, {"permissions": permissions}, admin_email)

    def set_status(self, user_id, status, admin_email):
        return self.update_user(user_id, {"status": status}, admin_email)

    def reset_password(self, user_id, new_password, admin_email):
        pw_err = validate_password_strength(new_password)
        if pw_err:
            raise ValueError(pw_err)
        rows = self._rest(f"dashboard_users?id=eq.{urllib.parse.quote(user_id)}&select=*") or []
        if not rows:
            raise KeyError("User not found.")
        row = rows[0]
        if row["email"].lower() in ADMIN_EMAILS or row["role"] == "admin":
            raise PermissionError("Administrator password cannot be reset via reader management.")

        self._rest(
            f"dashboard_users?id=eq.{urllib.parse.quote(user_id)}",
            method="PATCH",
            payload={
                "password_hash": hash_password(new_password),
                "must_change_password": True,
                "updated_at": utc_now_iso(),
            },
        )
        self._revoke_user_sessions(user_id)
        self._log_audit(
            admin_email,
            user_id,
            row["email"],
            "PASSWORD_RESET",
            {"must_change_password": True, "sessions_revoked": True},
        )
        return self.get_user_by_id(user_id)

    def revoke_access(self, user_id, admin_email, deactivate=True):
        rows = self._rest(f"dashboard_users?id=eq.{urllib.parse.quote(user_id)}&select=*") or []
        if not rows:
            raise KeyError("User not found.")
        row = rows[0]
        if row["email"].lower() in ADMIN_EMAILS or row["role"] == "admin":
            raise PermissionError("Cannot revoke administrator access.")

        old_perms = self._get_permissions(user_id)
        self._replace_permissions(user_id, [], admin_email)
        self._revoke_user_sessions(user_id)
        new_status = "inactive" if deactivate else row["status"]
        self._rest(
            f"dashboard_users?id=eq.{urllib.parse.quote(user_id)}",
            method="PATCH",
            payload={"role": "reader", "status": new_status, "updated_at": utc_now_iso()},
        )
        self._log_audit(
            admin_email,
            user_id,
            row["email"],
            "ACCESS_REVOKED",
            {"removed_permissions": old_perms, "status": new_status, "sessions_revoked": True},
        )
        return self.get_user_by_id(user_id)

    def authenticate_reader_login(self, email, password):
        norm_email = normalize_email(email)
        if not norm_email or not password:
            return None, "Invalid credentials. Please check your ID and password.", 401
        rows = self._rest(f"dashboard_users?email=eq.{urllib.parse.quote(norm_email)}&select=*") or []
        if not rows or not verify_password(rows[0]["password_hash"], password):
            return None, "Invalid credentials. Please check your ID and password.", 401
        row = rows[0]
        if row["status"] != "active":
            self._revoke_user_sessions(row["id"])
            return None, "Your account is inactive. Please contact the administrator.", 403

        raw_token = "dyno_r_" + secrets.token_urlsafe(48)
        now_dt = datetime.now(timezone.utc)
        expires_dt = now_dt + timedelta(hours=SESSION_TTL_HOURS)
        now_iso = now_dt.isoformat()
        self._rest(
            "user_sessions",
            method="POST",
            payload=[
                {
                    "id": str(uuid.uuid4()),
                    "user_id": row["id"],
                    "token_hash": hash_session_token(raw_token),
                    "created_at": now_iso,
                    "expires_at": expires_dt.isoformat(),
                    "revoked": False,
                }
            ],
        )
        self._rest(
            f"dashboard_users?id=eq.{urllib.parse.quote(row['id'])}",
            method="PATCH",
            payload={"last_login_at": now_iso},
        )
        row["last_login_at"] = now_iso
        perms = self._get_permissions(row["id"])
        return {
            "token": raw_token,
            "expires_at": expires_dt.isoformat(),
            "user": _public_user_dict(row, perms),
        }, None, 200

    def validate_reader_session(self, raw_token):
        if not raw_token or not raw_token.startswith("dyno_r_"):
            return None, "INVALID_TOKEN", 401
        tok_hash = hash_session_token(raw_token)
        sess_rows = self._rest(f"user_sessions?token_hash=eq.{tok_hash}&select=*") or []
        if not sess_rows or sess_rows[0].get("revoked"):
            return None, "SESSION_REVOKED", 401
        sess = sess_rows[0]
        try:
            exp_dt = datetime.fromisoformat(sess["expires_at"].replace("Z", "+00:00"))
            if exp_dt <= datetime.now(timezone.utc):
                self._rest(f"user_sessions?id=eq.{sess['id']}", method="PATCH", payload={"revoked": True})
                return None, "SESSION_EXPIRED", 401
        except Exception:
            return None, "SESSION_INVALID", 401

        user_rows = self._rest(f"dashboard_users?id=eq.{urllib.parse.quote(sess['user_id'])}&select=*") or []
        if not user_rows:
            return None, "USER_NOT_FOUND", 401
        user_row = user_rows[0]
        if user_row["status"] != "active":
            self._revoke_user_sessions(user_row["id"])
            return None, "ACCOUNT_DEACTIVATED", 403
        perms = self._get_permissions(user_row["id"])
        return _public_user_dict(user_row, perms), None, 200

    def change_reader_password(self, raw_token, current_password, new_password):
        user, err_code, status_code = self.validate_reader_session(raw_token)
        if not user:
            return None, err_code, status_code
        pw_err = validate_password_strength(new_password)
        if pw_err:
            return None, pw_err, 400
        if current_password == new_password:
            return None, "New password must be different from your current password.", 400
        rows = self._rest(f"dashboard_users?id=eq.{urllib.parse.quote(user['id'])}&select=*") or []
        if not rows or not verify_password(rows[0]["password_hash"], current_password):
            return None, "Current password is incorrect.", 400

        now_dt = datetime.now(timezone.utc)
        now_iso = now_dt.isoformat()
        self._rest(
            f"dashboard_users?id=eq.{urllib.parse.quote(user['id'])}",
            method="PATCH",
            payload={
                "password_hash": hash_password(new_password),
                "must_change_password": False,
                "updated_at": now_iso,
            },
        )
        self._revoke_user_sessions(user["id"])
        new_token = "dyno_r_" + secrets.token_urlsafe(48)
        expires_dt = now_dt + timedelta(hours=SESSION_TTL_HOURS)
        self._rest(
            "user_sessions",
            method="POST",
            payload=[
                {
                    "id": str(uuid.uuid4()),
                    "user_id": user["id"],
                    "token_hash": hash_session_token(new_token),
                    "created_at": now_iso,
                    "expires_at": expires_dt.isoformat(),
                    "revoked": False,
                }
            ],
        )
        return {
            "token": new_token,
            "expires_at": expires_dt.isoformat(),
            "user": self.get_user_by_id(user["id"]),
        }, None, 200

    def revoke_session_token(self, raw_token):
        if not raw_token or not raw_token.startswith("dyno_r_"):
            return
        tok_hash = hash_session_token(raw_token)
        try:
            self._rest(f"user_sessions?token_hash=eq.{tok_hash}", method="PATCH", payload={"revoked": True})
        except Exception:
            pass

    def list_audit_logs(self, limit=100):
        limit = max(1, min(int(limit or 100), 500))
        rows = self._rest(f"user_audit_logs?select=*&order=created_at.desc&limit={limit}") or []
        return [
            {
                "id": r["id"],
                "admin_email": r["admin_email"],
                "target_user_id": r.get("target_user_id"),
                "target_user_email": r["target_user_email"],
                "action": r["action"],
                "details": sanitize_audit_details(r.get("details") or {}),
                "created_at": r["created_at"],
            }
            for r in rows
        ]


# =============================================================================
# 3. SUPABASE READ-ONLY DIRECTORY + ISOLATED SQLITE OVERLAY (DYNO 2.0 Preview)
# =============================================================================
def _latest_iso(iso_a, iso_b):
    if not iso_a:
        return iso_b
    if not iso_b:
        return iso_a
    try:
        dt_a = datetime.fromisoformat(str(iso_a).replace("Z", "+00:00"))
        dt_b = datetime.fromisoformat(str(iso_b).replace("Z", "+00:00"))
        return iso_a if dt_a >= dt_b else iso_b
    except Exception:
        return iso_a if str(iso_a) >= str(iso_b) else iso_b


class SupabaseReadIsolatedWriteAuthStore:
    """
    Hybrid auth store for isolated DYNO 2.0 environments:
    - Strictly READ-ONLY against production Supabase (dashboard_users,
      user_section_permissions, user_audit_logs). NEVER issues POST/PATCH/DELETE
      to production Supabase.
    - Existing production users appear automatically with preserved roles,
      statuses, section permissions, creation dates, last login details,
      and existing password hashes for login verification.
    - All DYNO 2.0 sessions, login timestamps, new test users, preview edits,
      and preview audit events are stored exclusively in an isolated local
      SQLite overlay database so production authentication and live Dyno
      remain 100% untouched.
    """

    def __init__(self, db_path, remote_store=None):
        self.db_path = db_path
        self._remote = remote_store or SupabaseAuthStore()
        self._local = SqliteAuthStore(db_path)
        self._lock = threading.RLock()
        self._init_overlay_schema()

    def _connect(self):
        conn = sqlite3.connect(self.db_path, timeout=15, check_same_thread=False)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        return conn

    def _init_overlay_schema(self):
        with self._lock:
            conn = self._connect()
            try:
                conn.executescript(
                    """
                    PRAGMA journal_mode = WAL;
                    CREATE TABLE IF NOT EXISTS overlay_sessions (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        token_hash TEXT NOT NULL UNIQUE,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL,
                        revoked INTEGER NOT NULL DEFAULT 0
                    );
                    CREATE INDEX IF NOT EXISTS idx_overlay_sessions_token ON overlay_sessions(token_hash);
                    CREATE INDEX IF NOT EXISTS idx_overlay_sessions_user ON overlay_sessions(user_id);

                    CREATE TABLE IF NOT EXISTS overlay_login_meta (
                        user_id TEXT PRIMARY KEY,
                        last_login_at TEXT NOT NULL
                    );

                    CREATE TABLE IF NOT EXISTS overlay_user_overrides (
                        user_id TEXT PRIMARY KEY,
                        full_name TEXT NULL,
                        email TEXT NULL,
                        password_hash TEXT NULL,
                        role TEXT NULL,
                        status TEXT NULL,
                        must_change_password INTEGER NULL,
                        permissions_json TEXT NULL,
                        updated_at TEXT NULL
                    );
                    """
                )
                conn.commit()
            finally:
                conn.close()

    def _remote_get(self, path):
        """Strictly GET-only wrapper over production Supabase REST API."""
        return self._remote._rest(path, method="GET")

    def _get_remote_user_row(self, user_id):
        rows = self._remote_get(f"dashboard_users?id=eq.{urllib.parse.quote(str(user_id))}&select=*") or []
        return rows[0] if rows else None

    def _get_remote_user_by_email(self, norm_email):
        rows = self._remote_get(f"dashboard_users?email=eq.{urllib.parse.quote(norm_email)}&select=*") or []
        return rows[0] if rows else None

    def _get_remote_permissions(self, user_id, role="editor"):
        rows = self._remote_get(
            f"user_section_permissions?user_id=eq.{urllib.parse.quote(str(user_id))}&select=section_key"
        ) or []
        return sanitize_sections([r["section_key"] for r in rows], role=role)

    def _revoke_overlay_sessions(self, user_id):
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    "UPDATE overlay_sessions SET revoked = 1 WHERE user_id = ? AND revoked = 0",
                    (user_id,),
                )
                conn.commit()
            finally:
                conn.close()

    def _create_overlay_session(self, user_id):
        raw_token = "dyno_r_" + secrets.token_urlsafe(48)
        now_dt = datetime.now(timezone.utc)
        expires_dt = now_dt + timedelta(hours=SESSION_TTL_HOURS)
        now_iso = now_dt.isoformat()
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO overlay_sessions (id, user_id, token_hash, created_at, expires_at, revoked)
                    VALUES (?, ?, ?, ?, ?, 0)
                    """,
                    (str(uuid.uuid4()), user_id, hash_session_token(raw_token), now_iso, expires_dt.isoformat()),
                )
                conn.execute(
                    """
                    INSERT INTO overlay_login_meta (user_id, last_login_at)
                    VALUES (?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET last_login_at = excluded.last_login_at
                    """,
                    (user_id, now_iso),
                )
                conn.commit()
            finally:
                conn.close()
        return raw_token, now_iso, expires_dt.isoformat()

    def _apply_overlay(self, remote_row, remote_perms, override_row, login_meta_iso):
        merged = dict(remote_row)
        perms = list(remote_perms or [])
        if override_row:
            ov = dict(override_row)
            if ov.get("full_name") is not None:
                merged["full_name"] = ov["full_name"]
            if ov.get("email") is not None:
                merged["email"] = ov["email"]
            if ov.get("password_hash") is not None:
                merged["password_hash"] = ov["password_hash"]
            if ov.get("role") is not None:
                merged["role"] = ov["role"]
            if ov.get("status") is not None:
                merged["status"] = ov["status"]
            if ov.get("must_change_password") is not None:
                merged["must_change_password"] = bool(ov["must_change_password"])
            if ov.get("updated_at") is not None:
                merged["updated_at"] = ov["updated_at"]
            if ov.get("permissions_json") is not None:
                try:
                    perms = sanitize_sections(json.loads(ov["permissions_json"]), role=merged.get("role", "reader"))
                except Exception:
                    perms = []
        merged["last_login_at"] = _latest_iso(merged.get("last_login_at"), login_meta_iso)
        return merged, perms

    def _log_local_audit(self, admin_email, target_user_id, target_user_email, action, details=None):
        with self._local._lock:
            conn = self._local._connect()
            try:
                self._local._log_audit_locked(conn, admin_email, target_user_id, target_user_email, action, details or {})
                conn.commit()
            finally:
                conn.close()

    def _is_local_user(self, user_id):
        return self._local.get_user_by_id(user_id) is not None

    def list_users(self, search_query="", status_filter="", role_filter=""):
        remote_users = self._remote_get("dashboard_users?select=*&order=created_at.desc") or []
        remote_perm_rows = self._remote_get("user_section_permissions?select=user_id,section_key") or []
        perms_by_user = {}
        for pr in remote_perm_rows:
            perms_by_user.setdefault(pr["user_id"], []).append(pr["section_key"])

        with self._lock:
            conn = self._connect()
            try:
                ov_rows = conn.execute("SELECT * FROM overlay_user_overrides").fetchall()
                overrides = {r["user_id"]: r for r in ov_rows}
                lm_rows = conn.execute("SELECT user_id, last_login_at FROM overlay_login_meta").fetchall()
                login_meta = {r["user_id"]: r["last_login_at"] for r in lm_rows}
            finally:
                conn.close()

        combined = []
        seen_ids = set()
        seen_emails = set()

        for r in remote_users:
            uid = r["id"]
            merged_row, merged_perms = self._apply_overlay(
                r, perms_by_user.get(uid, []), overrides.get(uid), login_meta.get(uid)
            )
            pub = _public_user_dict(merged_row, merged_perms)
            seen_ids.add(uid)
            seen_emails.add(pub["email"].lower())
            combined.append(pub)

        for lu in self._local.list_users():
            if lu["id"] in seen_ids or lu["email"].lower() in seen_emails:
                continue
            lu["last_login_at"] = _latest_iso(lu.get("last_login_at"), login_meta.get(lu["id"]))
            seen_ids.add(lu["id"])
            seen_emails.add(lu["email"].lower())
            combined.append(lu)

        combined.sort(key=lambda u: str(u.get("created_at") or ""), reverse=True)

        q = (search_query or "").strip().lower()
        st = (status_filter or "").strip().lower()
        rf = (role_filter or "").strip().lower()
        result = []
        for u in combined:
            if st in ("active", "inactive") and u["status"] != st:
                continue
            if rf in ("reader", "editor", "admin") and u["role"] != rf:
                continue
            if q:
                haystack = f"{u['full_name']} {u['email']} {u['role']} {u['status']} {' '.join(u['permissions'])}".lower()
                if q not in haystack:
                    continue
            result.append(u)
        return result

    def get_user_by_id(self, user_id):
        local_user = self._local.get_user_by_id(user_id)
        if local_user is not None:
            with self._lock:
                conn = self._connect()
                try:
                    lm = conn.execute("SELECT last_login_at FROM overlay_login_meta WHERE user_id = ?", (user_id,)).fetchone()
                finally:
                    conn.close()
            if lm:
                local_user["last_login_at"] = _latest_iso(local_user.get("last_login_at"), lm["last_login_at"])
            return local_user

        remote_row = self._get_remote_user_row(user_id)
        if not remote_row:
            return None
        remote_perms = self._get_remote_permissions(user_id)
        with self._lock:
            conn = self._connect()
            try:
                ov = conn.execute("SELECT * FROM overlay_user_overrides WHERE user_id = ?", (user_id,)).fetchone()
                lm = conn.execute("SELECT last_login_at FROM overlay_login_meta WHERE user_id = ?", (user_id,)).fetchone()
            finally:
                conn.close()
        merged_row, merged_perms = self._apply_overlay(
            remote_row, remote_perms, ov, lm["last_login_at"] if lm else None
        )
        return _public_user_dict(merged_row, merged_perms)

    def create_user(self, full_name, email, password, status, permissions, admin_email, role="reader"):
        norm_email, email_err = validate_email(email)
        if email_err:
            raise ValueError(email_err)
        if self._get_remote_user_by_email(norm_email):
            raise FileExistsError("A user with this email / login ID already exists.")
        with self._lock:
            conn = self._connect()
            try:
                dup_ov = conn.execute(
                    "SELECT user_id FROM overlay_user_overrides WHERE lower(email) = ?", (norm_email,)
                ).fetchone()
                if dup_ov:
                    raise FileExistsError("A user with this email / login ID already exists.")
            finally:
                conn.close()
        return self._local.create_user(full_name, email, password, status, permissions, admin_email, role=role)

    def update_user(self, user_id, updates, admin_email):
        if self._is_local_user(user_id):
            if "email" in updates and updates["email"] is not None:
                norm_email, email_err = validate_email(updates["email"])
                if email_err:
                    raise ValueError(email_err)
                if self._get_remote_user_by_email(norm_email):
                    raise FileExistsError("Another user with this email / login ID already exists.")
            updated = self._local.update_user(user_id, updates, admin_email)
            if updated["status"] == "inactive":
                self._revoke_overlay_sessions(user_id)
            return updated

        remote_row = self._get_remote_user_row(user_id)
        if not remote_row:
            raise KeyError("User not found.")
        remote_perms = self._get_remote_permissions(user_id)
        with self._lock:
            conn = self._connect()
            try:
                ov = conn.execute("SELECT * FROM overlay_user_overrides WHERE user_id = ?", (user_id,)).fetchone()
            finally:
                conn.close()
        old_user, old_perms = self._apply_overlay(remote_row, remote_perms, ov, None)
        if old_user["email"].lower() in ADMIN_EMAILS or old_user["role"] == "admin":
            raise PermissionError("Administrator account cannot be modified here.")

        new_full_name = str(updates.get("full_name", old_user["full_name"]) or "").strip()
        if not new_full_name:
            raise ValueError("Full name cannot be empty.")

        new_email = old_user["email"]
        if "email" in updates and updates["email"] is not None:
            norm_email, email_err = validate_email(updates["email"])
            if email_err:
                raise ValueError(email_err)
            if norm_email in ADMIN_EMAILS:
                raise FileExistsError("Cannot assign an administrator email to this account.")
            if norm_email != old_user["email"]:
                dup_r = self._get_remote_user_by_email(norm_email)
                if dup_r and dup_r["id"] != user_id:
                    raise FileExistsError("Another user with this email / login ID already exists.")
                new_email = norm_email

        new_role = old_user["role"]
        if "role" in updates and updates["role"] is not None:
            new_role = validate_assignable_role(updates["role"])

        new_status = old_user["status"]
        if "status" in updates and updates["status"] is not None:
            st_val = str(updates["status"]).strip().lower()
            if st_val not in ("active", "inactive"):
                raise ValueError("Status must be 'active' or 'inactive'.")
            new_status = st_val

        if new_role == "editor":
            if "permissions" in updates and isinstance(updates["permissions"], list):
                target_perms = sanitize_sections(updates["permissions"], role="editor")
                should_update_perms = True
            elif old_user["role"] != "editor":
                target_perms = list(EDITOR_ELIGIBLE_SECTIONS)
                should_update_perms = True
            else:
                target_perms = old_perms
                should_update_perms = False
        elif old_user["role"] == "editor" and new_role == "reader":
            if "permissions" not in updates or not isinstance(updates["permissions"], list):
                raise ValueError("When switching from Editor to Reader, you must explicitly select permitted sections.")
            target_perms = sanitize_sections(updates["permissions"], role="reader")
            should_update_perms = True
        elif "permissions" in updates and updates["permissions"] is not None:
            target_perms = sanitize_sections(updates["permissions"], role="reader")
            should_update_perms = True
        else:
            target_perms = old_perms
            should_update_perms = False

        now = utc_now_iso()
        perms_json = json.dumps(target_perms) if should_update_perms else (ov["permissions_json"] if ov else None)
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO overlay_user_overrides
                        (user_id, full_name, email, password_hash, role, status, must_change_password, permissions_json, updated_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        full_name = excluded.full_name,
                        email = excluded.email,
                        role = excluded.role,
                        status = excluded.status,
                        permissions_json = excluded.permissions_json,
                        updated_at = excluded.updated_at
                    """,
                    (
                        user_id,
                        new_full_name,
                        new_email,
                        ov["password_hash"] if ov else None,
                        new_role,
                        new_status,
                        ov["must_change_password"] if ov else None,
                        perms_json,
                        now,
                    ),
                )
                conn.commit()
            finally:
                conn.close()

        if new_status == "inactive":
            self._revoke_overlay_sessions(user_id)

        if new_role != old_user["role"]:
            self._log_local_audit(
                admin_email, user_id, new_email, "ROLE_UPDATED",
                {"previous_role": old_user["role"], "new_role": new_role, "isolated_preview": True},
            )
        if new_status != old_user["status"]:
            self._log_local_audit(
                admin_email, user_id, new_email,
                "USER_DEACTIVATED" if new_status == "inactive" else "USER_ACTIVATED",
                {"previous_status": old_user["status"], "new_status": new_status, "isolated_preview": True},
            )
        if target_perms != old_perms:
            self._log_local_audit(
                admin_email, user_id, new_email, "PERMISSIONS_UPDATED",
                {
                    "added": [p for p in target_perms if p not in old_perms],
                    "removed": [p for p in old_perms if p not in target_perms],
                    "permissions": target_perms,
                    "isolated_preview": True,
                },
            )
        if new_full_name != old_user["full_name"] or new_email != old_user["email"]:
            self._log_local_audit(
                admin_email, user_id, new_email, "USER_UPDATED",
                {"full_name": new_full_name, "email": new_email, "isolated_preview": True},
            )
        return self.get_user_by_id(user_id)

    def set_permissions(self, user_id, permissions, admin_email):
        return self.update_user(user_id, {"permissions": permissions}, admin_email)

    def set_status(self, user_id, status, admin_email):
        return self.update_user(user_id, {"status": status}, admin_email)

    def reset_password(self, user_id, new_password, admin_email):
        if self._is_local_user(user_id):
            updated = self._local.reset_password(user_id, new_password, admin_email)
            self._revoke_overlay_sessions(user_id)
            return updated

        pw_err = validate_password_strength(new_password)
        if pw_err:
            raise ValueError(pw_err)
        remote_row = self._get_remote_user_row(user_id)
        if not remote_row:
            raise KeyError("User not found.")
        if remote_row["email"].lower() in ADMIN_EMAILS or remote_row["role"] == "admin":
            raise PermissionError("Administrator password cannot be reset via reader management.")

        now = utc_now_iso()
        pw_hash = hash_password(new_password)
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO overlay_user_overrides (user_id, password_hash, must_change_password, updated_at)
                    VALUES (?, ?, 1, ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        password_hash = excluded.password_hash,
                        must_change_password = 1,
                        updated_at = excluded.updated_at
                    """,
                    (user_id, pw_hash, now),
                )
                conn.commit()
            finally:
                conn.close()
        self._revoke_overlay_sessions(user_id)
        self._log_local_audit(
            admin_email, user_id, remote_row["email"], "PASSWORD_RESET",
            {"must_change_password": True, "sessions_revoked": True, "isolated_preview": True},
        )
        return self.get_user_by_id(user_id)

    def revoke_access(self, user_id, admin_email, deactivate=True):
        if self._is_local_user(user_id):
            updated = self._local.revoke_access(user_id, admin_email, deactivate=deactivate)
            self._revoke_overlay_sessions(user_id)
            return updated

        remote_row = self._get_remote_user_row(user_id)
        if not remote_row:
            raise KeyError("User not found.")
        if remote_row["email"].lower() in ADMIN_EMAILS or remote_row["role"] == "admin":
            raise PermissionError("Cannot revoke administrator access.")

        old_user = self.get_user_by_id(user_id)
        old_perms = old_user["permissions"] if old_user else []
        new_status = "inactive" if deactivate else (old_user["status"] if old_user else remote_row["status"])
        now = utc_now_iso()
        with self._lock:
            conn = self._connect()
            try:
                conn.execute(
                    """
                    INSERT INTO overlay_user_overrides (user_id, role, status, permissions_json, updated_at)
                    VALUES (?, 'reader', ?, '[]', ?)
                    ON CONFLICT(user_id) DO UPDATE SET
                        role = 'reader',
                        status = excluded.status,
                        permissions_json = '[]',
                        updated_at = excluded.updated_at
                    """,
                    (user_id, new_status, now),
                )
                conn.commit()
            finally:
                conn.close()
        self._revoke_overlay_sessions(user_id)
        self._log_local_audit(
            admin_email, user_id, remote_row["email"], "ACCESS_REVOKED",
            {"removed_permissions": old_perms, "status": new_status, "sessions_revoked": True, "isolated_preview": True},
        )
        return self.get_user_by_id(user_id)

    def delete_user(self, user_id, admin_email):
        """Allow deleting ONLY isolated local preview test users; never deletes production users."""
        if not self._is_local_user(user_id):
            raise PermissionError("Existing production users cannot be deleted in isolated preview mode.")
        self._revoke_overlay_sessions(user_id)
        with self._local._lock:
            conn = self._local._connect()
            try:
                conn.execute("DELETE FROM dashboard_users WHERE id = ?", (user_id,))
                conn.execute("DELETE FROM user_audit_logs WHERE target_user_id = ?", (user_id,))
                conn.commit()
            finally:
                conn.close()
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("DELETE FROM overlay_sessions WHERE user_id = ?", (user_id,))
                conn.execute("DELETE FROM overlay_login_meta WHERE user_id = ?", (user_id,))
                conn.commit()
            finally:
                conn.close()

    def authenticate_reader_login(self, email, password):
        norm_email = normalize_email(email)
        if not norm_email or not password:
            return None, "Invalid credentials. Please check your ID and password.", 401

        # 1. Check isolated local test users first
        with self._local._lock:
            conn = self._local._connect()
            try:
                local_row = conn.execute("SELECT * FROM dashboard_users WHERE email = ?", (norm_email,)).fetchone()
                local_perms = self._local._get_permissions_locked(conn, local_row["id"]) if local_row else []
            finally:
                conn.close()

        if local_row is not None:
            if not verify_password(local_row["password_hash"], password):
                return None, "Invalid credentials. Please check your ID and password.", 401
            if local_row["status"] != "active":
                self._revoke_overlay_sessions(local_row["id"])
                return None, "Your account is inactive. Please contact the administrator.", 403
            raw_token, now_iso, exp_iso = self._create_overlay_session(local_row["id"])
            with self._local._lock:
                conn = self._local._connect()
                try:
                    conn.execute("UPDATE dashboard_users SET last_login_at = ? WHERE id = ?", (now_iso, local_row["id"]))
                    conn.commit()
                finally:
                    conn.close()
            row_dict = dict(local_row)
            row_dict["last_login_at"] = now_iso
            return {
                "token": raw_token,
                "expires_at": exp_iso,
                "user": _public_user_dict(row_dict, local_perms),
            }, None, 200

        # 2. Check existing production Supabase user (STRICTLY READ-ONLY)
        remote_row = self._get_remote_user_by_email(norm_email)
        ov_row = None
        if remote_row:
            with self._lock:
                conn = self._connect()
                try:
                    ov_row = conn.execute(
                        "SELECT * FROM overlay_user_overrides WHERE user_id = ?", (remote_row["id"],)
                    ).fetchone()
                finally:
                    conn.close()
        else:
            with self._lock:
                conn = self._connect()
                try:
                    ov_row = conn.execute(
                        "SELECT * FROM overlay_user_overrides WHERE lower(email) = ?", (norm_email,)
                    ).fetchone()
                finally:
                    conn.close()
            if ov_row:
                remote_row = self._get_remote_user_row(ov_row["user_id"])

        if not remote_row:
            return None, "Invalid credentials. Please check your ID and password.", 401

        remote_perms = self._get_remote_permissions(remote_row["id"])
        merged_row, merged_perms = self._apply_overlay(remote_row, remote_perms, ov_row, None)

        if not verify_password(merged_row.get("password_hash"), password):
            return None, "Invalid credentials. Please check your ID and password.", 401
        if merged_row["status"] != "active":
            self._revoke_overlay_sessions(merged_row["id"])
            return None, "Your account is inactive. Please contact the administrator.", 403

        raw_token, now_iso, exp_iso = self._create_overlay_session(merged_row["id"])
        merged_row["last_login_at"] = _latest_iso(merged_row.get("last_login_at"), now_iso)
        return {
            "token": raw_token,
            "expires_at": exp_iso,
            "user": _public_user_dict(merged_row, merged_perms),
        }, None, 200

    def validate_reader_session(self, raw_token):
        if not raw_token or not raw_token.startswith("dyno_r_"):
            return None, "INVALID_TOKEN", 401
        tok_hash = hash_session_token(raw_token)
        with self._lock:
            conn = self._connect()
            try:
                sess = conn.execute("SELECT * FROM overlay_sessions WHERE token_hash = ?", (tok_hash,)).fetchone()
                if not sess or sess["revoked"]:
                    return None, "SESSION_REVOKED", 401
                try:
                    exp_dt = datetime.fromisoformat(sess["expires_at"].replace("Z", "+00:00"))
                    if exp_dt <= datetime.now(timezone.utc):
                        conn.execute("UPDATE overlay_sessions SET revoked = 1 WHERE id = ?", (sess["id"],))
                        conn.commit()
                        return None, "SESSION_EXPIRED", 401
                except Exception:
                    return None, "SESSION_INVALID", 401
                user_id = sess["user_id"]
            finally:
                conn.close()

        user = self.get_user_by_id(user_id)
        if not user:
            return None, "USER_NOT_FOUND", 401
        if user["status"] != "active":
            self._revoke_overlay_sessions(user_id)
            return None, "ACCOUNT_DEACTIVATED", 403
        return user, None, 200

    def change_reader_password(self, raw_token, current_password, new_password):
        user, err_code, status_code = self.validate_reader_session(raw_token)
        if not user:
            return None, err_code, status_code
        pw_err = validate_password_strength(new_password)
        if pw_err:
            return None, pw_err, 400
        if current_password == new_password:
            return None, "New password must be different from your current password.", 400

        user_id = user["id"]
        if self._is_local_user(user_id):
            with self._local._lock:
                conn = self._local._connect()
                try:
                    row = conn.execute("SELECT * FROM dashboard_users WHERE id = ?", (user_id,)).fetchone()
                    if not row or not verify_password(row["password_hash"], current_password):
                        return None, "Current password is incorrect.", 400
                    conn.execute(
                        "UPDATE dashboard_users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?",
                        (hash_password(new_password), utc_now_iso(), user_id),
                    )
                    conn.commit()
                finally:
                    conn.close()
        else:
            remote_row = self._get_remote_user_row(user_id)
            if not remote_row:
                return None, "User not found.", 401
            with self._lock:
                conn = self._connect()
                try:
                    ov = conn.execute("SELECT * FROM overlay_user_overrides WHERE user_id = ?", (user_id,)).fetchone()
                finally:
                    conn.close()
            effective_hash = (ov["password_hash"] if (ov and ov["password_hash"]) else remote_row["password_hash"])
            if not verify_password(effective_hash, current_password):
                return None, "Current password is incorrect.", 400
            with self._lock:
                conn = self._connect()
                try:
                    conn.execute(
                        """
                        INSERT INTO overlay_user_overrides (user_id, password_hash, must_change_password, updated_at)
                        VALUES (?, ?, 0, ?)
                        ON CONFLICT(user_id) DO UPDATE SET
                            password_hash = excluded.password_hash,
                            must_change_password = 0,
                            updated_at = excluded.updated_at
                        """,
                        (user_id, hash_password(new_password), utc_now_iso()),
                    )
                    conn.commit()
                finally:
                    conn.close()

        self._revoke_overlay_sessions(user_id)
        new_token, _, exp_iso = self._create_overlay_session(user_id)
        return {
            "token": new_token,
            "expires_at": exp_iso,
            "user": self.get_user_by_id(user_id),
        }, None, 200

    def revoke_session_token(self, raw_token):
        if not raw_token or not raw_token.startswith("dyno_r_"):
            return
        tok_hash = hash_session_token(raw_token)
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("UPDATE overlay_sessions SET revoked = 1 WHERE token_hash = ?", (tok_hash,))
                conn.commit()
            finally:
                conn.close()

    def list_audit_logs(self, limit=100):
        limit = max(1, min(int(limit or 100), 500))
        remote_logs = self._remote.list_audit_logs(limit=limit)
        local_logs = self._local.list_audit_logs(limit=limit)
        by_id = {}
        for item in remote_logs + local_logs:
            by_id[item["id"]] = item
        merged = sorted(by_id.values(), key=lambda x: str(x.get("created_at") or ""), reverse=True)
        return merged[:limit]


# =============================================================================
# STORE FACTORY & UNIFIED REQUEST AUTHENTICATOR
# =============================================================================
_auth_store_instance = None
_auth_store_lock = threading.Lock()


def get_auth_store():
    """
    Selects:
    - Isolated SQLite store on localhost by default (zero impact on production Supabase)
    - Supabase read-only directory + isolated SQLite overlay when DYNO_AUTH_STORE=supabase_isolated
      or when DYNO_AUTH_STORE=supabase (or Railway default) with production writes blocked
    - Full Supabase PostgreSQL store on production Railway when writes are enabled
    """
    global _auth_store_instance
    if _auth_store_instance is not None:
        return _auth_store_instance
    with _auth_store_lock:
        if _auth_store_instance is not None:
            return _auth_store_instance
        explicit = os.environ.get("DYNO_AUTH_STORE", "").strip().lower()
        is_railway = bool(os.environ.get("RAILWAY_ENVIRONMENT") or os.environ.get("RAILWAY_PROJECT_ID"))
        mode = explicit if explicit in ("sqlite", "supabase", "supabase_isolated") else ("supabase" if is_railway else "sqlite")
        if mode == "supabase_isolated" or (mode == "supabase" and is_prod_write_blocked()):
            default_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "dyno_auth_isolated_overlay.db")
            db_path = os.environ.get("DYNO_AUTH_SQLITE_PATH", default_path)
            print(f"[AuthStore] Using Supabase read-only directory with isolated SQLite overlay: {db_path}")
            _auth_store_instance = SupabaseReadIsolatedWriteAuthStore(db_path)
        elif mode == "supabase":
            print("[AuthStore] Using Supabase PostgreSQL persistent auth store.")
            _auth_store_instance = SupabaseAuthStore()
        else:
            default_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "dyno_auth_local.db")
            db_path = os.environ.get("DYNO_AUTH_SQLITE_PATH", default_path)
            print(f"[AuthStore] Using isolated local SQLite auth store: {db_path}")
            _auth_store_instance = SqliteAuthStore(db_path)
        return _auth_store_instance


def extract_bearer_token(auth_header):
    if not auth_header or not isinstance(auth_header, str):
        return None
    parts = auth_header.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return None


def authenticate_request(auth_header, allow_password_change_pending=False):
    """
    Validate an incoming HTTP Authorization header for either Admin (Supabase JWT)
    or Reader (server-validated opaque session token).

    Returns: (principal_dict_or_None, error_message_or_None, error_code_or_None, http_status)
    """
    token = extract_bearer_token(auth_header)
    if not token:
        return None, "Authentication required.", "UNAUTHORIZED", 401

    if token.startswith("dyno_r_"):
        store = get_auth_store()
        user, err_code, status = store.validate_reader_session(token)
        if not user:
            msg_map = {
                "ACCOUNT_DEACTIVATED": "Your account has been deactivated. Contact the administrator.",
                "SESSION_REVOKED": "Your session has been revoked. Please sign in again.",
                "SESSION_EXPIRED": "Your session has expired. Please sign in again.",
            }
            return None, msg_map.get(err_code, "Invalid or expired session."), err_code, status
        if user.get("must_change_password") and not allow_password_change_pending:
            return None, "You must change your initial password before accessing the dashboard.", "PASSWORD_CHANGE_REQUIRED", 403
        return user, None, None, 200

    admin = verify_supabase_admin_token(token)
    if admin:
        return admin, None, None, 200

    return None, "Invalid or unauthorized authentication token.", "UNAUTHORIZED", 401


def fetch_supabase_files_metadata():
    """Server-side read-only fetch of uploaded_files metadata from Supabase."""
    tok = get_backend_supabase_token()
    apikey = _get_supabase_apikey() or tok
    rows = _http_json(
        f"{SUPABASE_URL}/rest/v1/uploaded_files?select=id,name,upload_date,record_count&order=upload_date.desc",
        method="GET",
        headers={"apikey": apikey, "Authorization": f"Bearer {tok}"},
        timeout=30,
    )
    return rows or []


def fetch_supabase_files_data_by_ids(file_ids):
    """Server-side read-only fetch of uploaded_files data rows for a specific list of IDs."""
    if not file_ids:
        return []
    tok = get_backend_supabase_token()
    apikey = _get_supabase_apikey() or tok
    safe_ids = ",".join(urllib.parse.quote(str(fid)) for fid in file_ids)
    rows = _http_json(
        f"{SUPABASE_URL}/rest/v1/uploaded_files?id=in.({safe_ids})&select=id,name,upload_date,record_count,data",
        method="GET",
        headers={"apikey": apikey, "Authorization": f"Bearer {tok}"},
        timeout=60,
    )
    return rows or []


def insert_supabase_uploaded_file(name, record_count, data_rows, upload_date=None):
    """Server-side insert into uploaded_files for authorized Editor/Admin accounts."""
    if is_prod_write_blocked():
        raise PermissionError("Production database writes are blocked in isolated local development mode.")
    tok = get_backend_supabase_token()
    apikey = _get_supabase_apikey() or tok
    entry = {
        "name": str(name),
        "record_count": int(record_count),
        "data": data_rows if isinstance(data_rows, list) else [],
        "upload_date": upload_date or utc_now_iso(),
    }
    return _http_json(
        f"{SUPABASE_URL}/rest/v1/uploaded_files",
        method="POST",
        headers={
            "apikey": apikey,
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        },
        payload=[entry],
        timeout=60,
    )


def delete_supabase_uploaded_file_by_id(file_id):
    """Server-side delete from uploaded_files by ID for authorized Editor/Admin accounts."""
    if is_prod_write_blocked():
        raise PermissionError("Production database writes are blocked in isolated local development mode.")
    tok = get_backend_supabase_token()
    apikey = _get_supabase_apikey() or tok
    return _http_json(
        f"{SUPABASE_URL}/rest/v1/uploaded_files?id=eq.{urllib.parse.quote(str(file_id))}",
        method="DELETE",
        headers={"apikey": apikey, "Authorization": f"Bearer {tok}"},
        timeout=30,
    )


def delete_supabase_uploaded_files_by_prefix(prefix):
    """Server-side delete from uploaded_files matching a prefix (e.g. [CANCELLATION] July 2026)."""
    if is_prod_write_blocked():
        raise PermissionError("Production database writes are blocked in isolated local development mode.")
    tok = get_backend_supabase_token()
    apikey = _get_supabase_apikey() or tok
    safe_prefix = str(prefix).replace("*", "").replace("%", "")
    pattern = f"{safe_prefix}*"
    return _http_json(
        f"{SUPABASE_URL}/rest/v1/uploaded_files?name=ilike.{urllib.parse.quote(pattern)}",
        method="DELETE",
        headers={"apikey": apikey, "Authorization": f"Bearer {tok}"},
        timeout=30,
    )
