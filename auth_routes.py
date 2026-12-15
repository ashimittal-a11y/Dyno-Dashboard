"""
Dyno Dashboard — Flask Blueprint for Authentication, Admin User Management,
Audit Logging, and Permission-Scoped Reader Data APIs.
"""

import os
import time
import threading
from collections import deque
from flask import Blueprint, jsonify, request
from auth_store import (
    EDITOR_ELIGIBLE_SECTIONS,
    EDITOR_ELIGIBLE_SECTION_SET,
    EDITOR_OPERATIONAL_SECTIONS,
    READER_ELIGIBLE_SECTIONS,
    READER_ELIGIBLE_SECTION_SET,
    VALID_SECTIONS,
    VALID_SECTION_SET,
    allowed_categories_for_permissions,
    authenticate_request,
    classify_uploaded_file,
    delete_supabase_uploaded_file_by_id,
    delete_supabase_uploaded_files_by_prefix,
    extract_bearer_token,
    fetch_supabase_files_data_by_ids,
    fetch_supabase_files_metadata,
    get_auth_store,
    insert_supabase_uploaded_file,
    invalidate_admin_token_cache,
)

auth_bp = Blueprint("auth_bp", __name__)

# Short-lived server-side cache of raw uploaded_files metadata ONLY (never per-user!)
# Filtered freshly against live DB permissions on every single request.
_meta_cache = {"items": None, "exp": 0.0}
_meta_cache_lock = threading.Lock()
_META_CACHE_TTL = 15.0


def invalidate_files_metadata_cache():
    with _meta_cache_lock:
        _meta_cache["items"] = None
        _meta_cache["exp"] = 0.0


def _get_cached_files_metadata(force_refresh=False):
    now = time.time()
    if not force_refresh:
        with _meta_cache_lock:
            if _meta_cache["items"] is not None and _meta_cache["exp"] > now:
                return _meta_cache["items"]
    items = fetch_supabase_files_metadata()
    with _meta_cache_lock:
        _meta_cache["items"] = items
        _meta_cache["exp"] = now + _META_CACHE_TTL
    return items


# Intelligent bounded LRU cache for immutable historical file payloads keyed by (file_id, upload_date).
# Live [REALTIME_SYNC] files use a short TTL (30s) and are invalidated immediately after sync.
_payload_cache_lock = threading.Lock()
_payload_cache = {}  # file_id -> {"upload_date": str, "row": dict, "exp": float, "ts": float}
_PAYLOAD_CACHE_MAX_ITEMS = int(os.environ.get("DYNO_PAYLOAD_CACHE_MAX", "200"))
_PAYLOAD_HIST_TTL = int(os.environ.get("DYNO_HIST_CACHE_TTL", "900"))  # 15 min for immutable historical files
_PAYLOAD_LIVE_TTL = int(os.environ.get("DYNO_LIVE_CACHE_TTL", "30"))   # 30 sec for live [REALTIME_SYNC]


def invalidate_files_cache(realtime_only=False):
    """Invalidate cached metadata and file payloads immediately after sync or upload."""
    with _meta_cache_lock:
        _meta_cache["items"] = None
        _meta_cache["exp"] = 0
    with _payload_cache_lock:
        if realtime_only:
            to_del = [
                fid for fid, entry in _payload_cache.items()
                if str((entry.get("row") or {}).get("name") or "").startswith("[REALTIME_SYNC]")
            ]
            for fid in to_del:
                _payload_cache.pop(fid, None)
        else:
            _payload_cache.clear()


def _get_cached_files_data_by_ids(authorized_ids, meta_by_id):
    now = time.time()
    hits = {}
    missing = []
    with _payload_cache_lock:
        for fid in authorized_ids:
            meta = meta_by_id.get(fid) or {}
            target_ud = str(meta.get("upload_date") or "")
            entry = _payload_cache.get(fid)
            if entry and entry["exp"] > now and entry["upload_date"] == target_ud:
                entry["ts"] = now
                hits[fid] = entry["row"]
            else:
                missing.append(fid)

    if missing:
        fetched_rows = fetch_supabase_files_data_by_ids(missing)
        with _payload_cache_lock:
            for r in fetched_rows:
                fid = str(r["id"])
                name = str(r.get("name") or "")
                ttl = _PAYLOAD_LIVE_TTL if name.startswith("[REALTIME_SYNC]") else _PAYLOAD_HIST_TTL
                _payload_cache[fid] = {
                    "upload_date": str(r.get("upload_date") or ""),
                    "row": r,
                    "exp": now + ttl,
                    "ts": now,
                }
                hits[fid] = r
            if len(_payload_cache) > _PAYLOAD_CACHE_MAX_ITEMS:
                oldest = sorted(_payload_cache.items(), key=lambda kv: kv[1]["ts"])
                for fid, _ in oldest[: len(_payload_cache) - _PAYLOAD_CACHE_MAX_ITEMS]:
                    _payload_cache.pop(fid, None)

    return [hits[fid] for fid in authorized_ids if fid in hits]


def _error_response(message, code="ERROR", status=400):
    return jsonify({"success": False, "error": message, "code": code}), status


def _safe_server_error(context, exc, code="INTERNAL_ERROR", user_message="An internal server error occurred. Please try again."):
    """Log exception type server-side without leaking sensitive details to API clients."""
    print(f"[Security/Error] {context}: {type(exc).__name__}")
    return _error_response(user_message, code=code, status=500)


class _SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter for auth endpoints."""

    def __init__(self, max_attempts=10, window_seconds=300):
        self.max_attempts = max(1, int(max_attempts))
        self.window_seconds = max(10, int(window_seconds))
        self._lock = threading.Lock()
        self._buckets = {}

    def _prune_locked(self, key, now):
        q = self._buckets.get(key)
        if not q:
            return None
        cutoff = now - self.window_seconds
        while q and q[0] <= cutoff:
            q.popleft()
        if not q:
            self._buckets.pop(key, None)
            return None
        return q

    def check_allowed(self, keys):
        now = time.time()
        with self._lock:
            retry_after = 0
            for key in keys:
                if not key:
                    continue
                q = self._prune_locked(key, now)
                if q and len(q) >= self.max_attempts:
                    wait_sec = max(1, int(self.window_seconds - (now - q[0])))
                    retry_after = max(retry_after, wait_sec)
            return retry_after == 0, retry_after

    def record_attempt(self, keys):
        now = time.time()
        with self._lock:
            for key in keys:
                if not key:
                    continue
                q = self._prune_locked(key, now)
                if q is None:
                    q = deque()
                    self._buckets[key] = q
                q.append(now)

    def reset_key(self, key):
        if not key:
            return
        with self._lock:
            self._buckets.pop(key, None)


_login_rate_limiter = _SlidingWindowRateLimiter(
    max_attempts=int(os.environ.get("DYNO_LOGIN_RATE_LIMIT_MAX", "10")),
    window_seconds=int(os.environ.get("DYNO_LOGIN_RATE_LIMIT_WINDOW_SEC", "300")),
)
_pw_change_rate_limiter = _SlidingWindowRateLimiter(
    max_attempts=int(os.environ.get("DYNO_PW_CHANGE_RATE_LIMIT_MAX", "10")),
    window_seconds=int(os.environ.get("DYNO_PW_CHANGE_RATE_LIMIT_WINDOW_SEC", "300")),
)


def _get_client_ip():
    forwarded = request.headers.get("X-Forwarded-For", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.remote_addr or "unknown"


def require_authenticated(allow_password_change_pending=False):
    principal, err_msg, err_code, status = authenticate_request(
        request.headers.get("Authorization"),
        allow_password_change_pending=allow_password_change_pending,
    )
    if not principal:
        return None, _error_response(err_msg, code=err_code or "UNAUTHORIZED", status=status)
    return principal, None


def require_admin():
    principal, err_resp = require_authenticated(allow_password_change_pending=False)
    if err_resp:
        return None, err_resp
    if principal.get("role") != "admin":
        return None, _error_response(
            "Administrator privileges are required for this operation.",
            code="ADMIN_REQUIRED",
            status=403,
        )
    return principal, None


def require_editor_or_admin():
    """Allow Administrator or Full Access (Editor). Strictly blocks Reader accounts."""
    principal, err_resp = require_authenticated(allow_password_change_pending=False)
    if err_resp:
        return None, err_resp
    if principal.get("role") not in ("admin", "editor"):
        return None, _error_response(
            "Full Access (Editor) or Administrator privileges are required for this operation.",
            code="EDITOR_REQUIRED",
            status=403,
        )
    return principal, None


def require_report_permission(report_kind, requested_year="2026"):
    """
    Enforce Section 9 (Reports and Data Export Permissions) on the backend:
    - Admin and Full Access (Editor): always allowed.
    - Reader: must be active, password changed, have 'intelli_report', AND have
      permission for the underlying dashboard section(s) included in the report.
    """
    principal, err_resp = require_authenticated(allow_password_change_pending=False)
    if err_resp:
        return None, err_resp

    if principal.get("role") in ("admin", "editor"):
        return principal, None

    perms = set(principal.get("permissions") or [])
    if "intelli_report" not in perms:
        return None, _error_response(
            "You do not have permission to generate or download reports.",
            code="REPORT_PERMISSION_DENIED",
            status=403,
        )

    year_str = str(requested_year or "").upper()
    if "FY25" in year_str or year_str == "2025":
        if "previous_years" not in perms:
            return None, _error_response(
                "You are not authorized to download Previous Years (FY25) report data.",
                code="SECTION_PERMISSION_DENIED",
                status=403,
            )

    if report_kind == "inventory":
        if "inventory" not in perms:
            return None, _error_response(
                "Intelli Inventory Report requires Merchandising Corner section access.",
                code="SECTION_PERMISSION_DENIED",
                status=403,
            )
    elif report_kind == "weekly_business":
        if not (perms & {"dashboard", "finance", "trends"}):
            return None, _error_response(
                "Weekly Business Report requires Dashboard, Finance, or Trends section access.",
                code="SECTION_PERMISSION_DENIED",
                status=403,
            )

    return principal, None


@auth_bp.after_app_request
def apply_security_headers(response):
    path = request.path or ""
    if path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, private"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "no-referrer"
    return response


# =============================================================================
# AUTHENTICATION ENDPOINTS
# =============================================================================
@auth_bp.route("/api/auth/login", methods=["POST"])
def auth_login():
    payload = request.get_json(silent=True) or {}
    email = str(payload.get("email") or "").strip().lower()
    password = payload.get("password", "")
    ip_key = f"ip:{_get_client_ip()}"
    email_key = f"email:{email}" if email else None

    allowed, retry_after = _login_rate_limiter.check_allowed([ip_key, email_key])
    if not allowed:
        resp = jsonify({
            "success": False,
            "error": "Too many login attempts. Please wait before trying again.",
            "code": "RATE_LIMITED",
            "retry_after_seconds": retry_after,
        })
        resp.status_code = 429
        resp.headers["Retry-After"] = str(retry_after)
        return resp

    store = get_auth_store()
    result, err_msg, status = store.authenticate_reader_login(email, password)
    if not result:
        _login_rate_limiter.record_attempt([ip_key, email_key])
        return _error_response(
            err_msg,
            code="ACCOUNT_DEACTIVATED" if status == 403 else "INVALID_CREDENTIALS",
            status=status,
        )
    if email_key:
        _login_rate_limiter.reset_key(email_key)
    return jsonify({"success": True, **result}), 200


@auth_bp.route("/api/auth/me", methods=["GET"])
def auth_me():
    principal, err_resp = require_authenticated(allow_password_change_pending=True)
    if err_resp:
        return err_resp
    from data_integrity import get_all_feature_flags
    return jsonify({"success": True, "user": principal, "features": get_all_feature_flags()}), 200


@auth_bp.route("/api/auth/logout", methods=["POST"])
def auth_logout():
    token = extract_bearer_token(request.headers.get("Authorization"))
    if token:
        if token.startswith("dyno_r_"):
            get_auth_store().revoke_session_token(token)
        else:
            invalidate_admin_token_cache(token)
    return jsonify({"success": True, "message": "Signed out successfully."}), 200


@auth_bp.route("/api/auth/change-password", methods=["POST"])
def auth_change_password():
    token = extract_bearer_token(request.headers.get("Authorization"))
    if not token or not token.startswith("dyno_r_"):
        return _error_response("Valid reader session required.", code="UNAUTHORIZED", status=401)
    ip_key = f"pw_ip:{_get_client_ip()}"
    allowed, retry_after = _pw_change_rate_limiter.check_allowed([ip_key])
    if not allowed:
        resp = jsonify({
            "success": False,
            "error": "Too many password change attempts. Please try again later.",
            "code": "RATE_LIMITED",
            "retry_after_seconds": retry_after,
        })
        resp.status_code = 429
        resp.headers["Retry-After"] = str(retry_after)
        return resp
    payload = request.get_json(silent=True) or {}
    current_password = payload.get("current_password", "")
    new_password = payload.get("new_password", "")
    result, err_msg, status = get_auth_store().change_reader_password(token, current_password, new_password)
    if not result:
        _pw_change_rate_limiter.record_attempt([ip_key])
        return _error_response(err_msg, code="PASSWORD_CHANGE_FAILED", status=status)
    return jsonify({"success": True, **result}), 200


# =============================================================================
# ADMIN-ONLY USER MANAGEMENT & AUDIT ENDPOINTS
# =============================================================================
@auth_bp.route("/api/admin/users", methods=["GET"])
def admin_list_users():
    _, err_resp = require_admin()
    if err_resp:
        return err_resp
    q = request.args.get("q", "")
    status_filter = request.args.get("status", "")
    role_filter = request.args.get("role", "")
    try:
        users = get_auth_store().list_users(search_query=q, status_filter=status_filter, role_filter=role_filter)
        return jsonify({
            "success": True,
            "users": users,
            "valid_sections": list(VALID_SECTIONS),
            "assignable_sections": list(READER_ELIGIBLE_SECTIONS),
            "editor_eligible_sections": list(EDITOR_ELIGIBLE_SECTIONS),
        }), 200
    except Exception as e:
        return _safe_server_error("admin_list_users", e, code="STORE_ERROR", user_message="Failed to load users.")


@auth_bp.route("/api/admin/users", methods=["POST"])
def admin_create_user():
    admin, err_resp = require_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    try:
        created = get_auth_store().create_user(
            full_name=payload.get("full_name"),
            email=payload.get("email"),
            password=payload.get("password"),
            status=payload.get("status", "active"),
            permissions=payload.get("permissions", []),  # Default-deny for readers; auto-all for editor
            admin_email=admin["email"],
            role=payload.get("role", "reader"),
        )
        return jsonify({"success": True, "user": created}), 201
    except FileExistsError as e:
        return _error_response(str(e), code="DUPLICATE_EMAIL", status=409)
    except PermissionError as e:
        return _error_response(str(e), code="FORBIDDEN", status=403)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("admin_create_user", e, code="STORE_ERROR", user_message="Failed to create user.")


@auth_bp.route("/api/admin/users/<user_id>", methods=["PATCH"])
def admin_update_user(user_id):
    admin, err_resp = require_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    try:
        updated = get_auth_store().update_user(user_id, payload, admin["email"])
        return jsonify({"success": True, "user": updated}), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except FileExistsError as e:
        return _error_response(str(e), code="DUPLICATE_EMAIL", status=409)
    except PermissionError as e:
        return _error_response(str(e), code="FORBIDDEN", status=403)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("admin_update_user", e, code="STORE_ERROR", user_message="Failed to update user.")


@auth_bp.route("/api/admin/users/<user_id>/permissions", methods=["PUT"])
def admin_update_permissions(user_id):
    admin, err_resp = require_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    if "permissions" not in payload or not isinstance(payload["permissions"], list):
        return _error_response("A 'permissions' list is required.", code="VALIDATION_ERROR", status=400)
    try:
        updated = get_auth_store().set_permissions(user_id, payload["permissions"], admin["email"])
        return jsonify({"success": True, "user": updated}), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except PermissionError as e:
        return _error_response(str(e), code="FORBIDDEN", status=403)
    except Exception as e:
        return _safe_server_error("admin_update_permissions", e, code="STORE_ERROR", user_message="Failed to update permissions.")


@auth_bp.route("/api/admin/users/<user_id>/status", methods=["POST"])
def admin_update_status(user_id):
    admin, err_resp = require_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    new_status = payload.get("status")
    try:
        updated = get_auth_store().set_status(user_id, new_status, admin["email"])
        return jsonify({"success": True, "user": updated}), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except PermissionError as e:
        return _error_response(str(e), code="FORBIDDEN", status=403)
    except Exception as e:
        return _safe_server_error("admin_update_status", e, code="STORE_ERROR", user_message="Failed to update account status.")


@auth_bp.route("/api/admin/users/<user_id>/reset-password", methods=["POST"])
def admin_reset_password(user_id):
    admin, err_resp = require_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    new_password = payload.get("new_password", "")
    try:
        updated = get_auth_store().reset_password(user_id, new_password, admin["email"])
        return jsonify({"success": True, "user": updated, "message": "Password reset successfully. User must change password on next login."}), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except PermissionError as e:
        return _error_response(str(e), code="FORBIDDEN", status=403)
    except Exception as e:
        return _safe_server_error("admin_reset_password", e, code="STORE_ERROR", user_message="Failed to reset password.")


@auth_bp.route("/api/admin/users/<user_id>/revoke", methods=["POST"])
def admin_revoke_access(user_id):
    admin, err_resp = require_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    deactivate = bool(payload.get("deactivate", True))
    try:
        updated = get_auth_store().revoke_access(user_id, admin["email"], deactivate=deactivate)
        return jsonify({"success": True, "user": updated, "message": "User access and active sessions have been revoked."}), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except PermissionError as e:
        return _error_response(str(e), code="FORBIDDEN", status=403)
    except Exception as e:
        return _safe_server_error("admin_revoke_access", e, code="STORE_ERROR", user_message="Failed to revoke access.")


@auth_bp.route("/api/admin/users/<user_id>", methods=["DELETE"])
def admin_delete_user(user_id):
    admin, err_resp = require_admin()
    if err_resp:
        return err_resp
    store = get_auth_store()
    if not hasattr(store, "delete_user"):
        return _error_response("Permanent deletion not supported on this store; use revoke/deactivate.", code="NOT_SUPPORTED", status=400)
    try:
        store.delete_user(user_id, admin["email"])
        return jsonify({"success": True}), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except PermissionError as e:
        return _error_response(str(e), code="FORBIDDEN", status=403)


@auth_bp.route("/api/admin/audit-logs", methods=["GET"])
def admin_list_audit_logs():
    _, err_resp = require_admin()
    if err_resp:
        return err_resp
    limit = request.args.get("limit", 100)
    try:
        logs = get_auth_store().list_audit_logs(limit=limit)
        return jsonify({"success": True, "logs": logs}), 200
    except Exception as e:
        return _safe_server_error("admin_list_audit_logs", e, code="STORE_ERROR", user_message="Failed to load audit logs.")


# =============================================================================
# READER PERMISSION-SCOPED DATA ENDPOINTS (Strictly Enforced Server-Side)
# =============================================================================
@auth_bp.route("/api/reader/check-access/<section_key>", methods=["GET"])
def reader_check_access(section_key):
    principal, err_resp = require_authenticated(allow_password_change_pending=False)
    if err_resp:
        return err_resp
    if principal["role"] == "admin":
        return jsonify({"success": True, "authorized": True, "role": "admin"}), 200
    perms = set(principal.get("permissions") or [])
    if principal["role"] == "editor":
        if section_key == "user_management":
            return _error_response(
                f"Administrator privileges are required to access '{section_key}'.",
                code="ADMIN_REQUIRED",
                status=403,
            )
        if section_key in EDITOR_ELIGIBLE_SECTION_SET and section_key in perms:
            return jsonify({"success": True, "authorized": True, "role": "editor", "section": section_key}), 200
        return _error_response(
            f"Access denied to section '{section_key}'.",
            code="SECTION_PERMISSION_DENIED",
            status=403,
        )
    if section_key not in READER_ELIGIBLE_SECTION_SET or section_key not in perms:
        return _error_response(
            f"Access denied to section '{section_key}'.",
            code="SECTION_PERMISSION_DENIED",
            status=403,
        )
    return jsonify({"success": True, "authorized": True, "role": "reader", "section": section_key}), 200


@auth_bp.route("/api/reader/files", methods=["GET"])
def reader_list_files():
    principal, err_resp = require_authenticated(allow_password_change_pending=False)
    if err_resp:
        return err_resp

    section_filter = (request.args.get("section") or "").strip() or None
    force_refresh = (request.args.get("refresh") or "").lower() == "true"

    if principal["role"] == "admin":
        allowed_cats = {"sales_current", "returns", "cancellations", "inventory", "launch_dates", "sales_fy25"}
    elif principal["role"] == "editor":
        if section_filter and section_filter not in VALID_SECTION_SET and section_filter not in EDITOR_OPERATIONAL_SECTIONS:
            return _error_response(
                f"Administrator privileges are required to access '{section_filter}'.",
                code="ADMIN_REQUIRED",
                status=403,
            )
        allowed_cats = {"sales_current", "returns", "cancellations", "inventory", "launch_dates", "sales_fy25"}
    else:
        perms = principal.get("permissions") or []
        if not perms:
            return _error_response(
                "No dashboard sections are authorized for your account.",
                code="NO_SECTIONS_AUTHORIZED",
                status=403,
            )
        if section_filter and section_filter not in READER_ELIGIBLE_SECTION_SET:
            return _error_response("Invalid or restricted section requested.", code="SECTION_PERMISSION_DENIED", status=403)
        allowed_cats = allowed_categories_for_permissions(perms, section_filter=section_filter)
        if allowed_cats is None:
            return _error_response(
                f"Access denied to section '{section_filter}'.",
                code="SECTION_PERMISSION_DENIED",
                status=403,
            )

    try:
        all_meta = _get_cached_files_metadata(force_refresh=force_refresh)
        filtered = []
        for f in all_meta:
            cat = classify_uploaded_file(f.get("name", ""))
            if cat in allowed_cats:
                filtered.append(
                    {
                        "id": f["id"],
                        "name": f["name"],
                        "upload_date": f["upload_date"],
                        "record_count": f["record_count"],
                        "category": cat,
                    }
                )
        return jsonify({
            "success": True,
            "files": filtered,
            "role": principal.get("role"),
            "permissions": principal.get("permissions", []),
        }), 200
    except Exception as e:
        return _safe_server_error("reader_list_files", e, code="DATA_FETCH_ERROR", user_message="Failed to retrieve authorized files.")


@auth_bp.route("/api/reader/files/batch", methods=["POST"])
def reader_fetch_files_batch():
    principal, err_resp = require_authenticated(allow_password_change_pending=False)
    if err_resp:
        return err_resp

    payload = request.get_json(silent=True) or {}
    requested_ids = payload.get("ids") or []
    section_filter = (payload.get("section") or "").strip() or None

    if not isinstance(requested_ids, list) or len(requested_ids) == 0:
        return _error_response("A non-empty 'ids' list is required.", code="VALIDATION_ERROR", status=400)
    if len(requested_ids) > 50:
        return _error_response("Batch size limited to 50 files per request.", code="VALIDATION_ERROR", status=400)

    if principal["role"] == "admin":
        allowed_cats = {"sales_current", "returns", "cancellations", "inventory", "launch_dates", "sales_fy25"}
    elif principal["role"] == "editor":
        if section_filter and section_filter not in VALID_SECTION_SET and section_filter not in EDITOR_OPERATIONAL_SECTIONS:
            return _error_response(
                f"Administrator privileges are required to access '{section_filter}'.",
                code="ADMIN_REQUIRED",
                status=403,
            )
        allowed_cats = {"sales_current", "returns", "cancellations", "inventory", "launch_dates", "sales_fy25"}
    else:
        perms = principal.get("permissions") or []
        if not perms:
            return _error_response(
                "No dashboard sections are authorized for your account.",
                code="NO_SECTIONS_AUTHORIZED",
                status=403,
            )
        if section_filter and section_filter not in READER_ELIGIBLE_SECTION_SET:
            return _error_response("Invalid or restricted section requested.", code="SECTION_PERMISSION_DENIED", status=403)
        allowed_cats = allowed_categories_for_permissions(perms, section_filter=section_filter)
        if allowed_cats is None:
            return _error_response(
                f"Access denied to section '{section_filter}'.",
                code="SECTION_PERMISSION_DENIED",
                status=403,
            )

    try:
        # Validate EVERY requested ID against server-side metadata BEFORE reading its data
        all_meta = _get_cached_files_metadata(force_refresh=False)
        meta_by_id = {str(f["id"]): f for f in all_meta}

        authorized_ids = []
        for fid in requested_ids:
            fid_str = str(fid)
            meta = meta_by_id.get(fid_str)
            if not meta:
                # Refresh metadata once in case file was recently uploaded
                all_meta = _get_cached_files_metadata(force_refresh=True)
                meta_by_id = {str(f["id"]): f for f in all_meta}
                meta = meta_by_id.get(fid_str)
            if not meta:
                continue
            cat = classify_uploaded_file(meta.get("name", ""))
            if cat not in allowed_cats:
                return _error_response(
                    f"Access denied to restricted file category '{cat}'.",
                    code="PERMISSION_DENIED",
                    status=403,
                )
            authorized_ids.append(fid_str)

        rows = _get_cached_files_data_by_ids(authorized_ids, meta_by_id)
        # Double-verify returned rows' categories before returning
        safe_rows = []
        for r in rows:
            cat = classify_uploaded_file(r.get("name", ""))
            if cat in allowed_cats:
                safe_rows.append(
                    {
                        "id": r["id"],
                        "name": r["name"],
                        "upload_date": r["upload_date"],
                        "record_count": r["record_count"],
                        "data": r.get("data") or [],
                    }
                )
        return jsonify({"success": True, "files": safe_rows}), 200
    except Exception as e:
        return _safe_server_error("reader_fetch_files_batch", e, code="DATA_FETCH_ERROR", user_message="Failed to fetch authorized file batch.")


# =============================================================================
# EDITOR & ADMIN OPERATIONAL FILE MUTATION ENDPOINTS (Strictly blocks Readers)
# =============================================================================
@auth_bp.route("/api/editor/files", methods=["POST"])
def editor_insert_file():
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp

    payload = request.get_json(silent=True) or {}
    name = str(payload.get("name") or "").strip()
    data_rows = payload.get("data")
    record_count = payload.get("record_count")
    upload_date = payload.get("upload_date")

    if not name:
        return _error_response("File name is required.", code="VALIDATION_ERROR", status=400)
    if classify_uploaded_file(name) == "excluded":
        return _error_response("Excluded [DAILY_SYNC] files cannot be uploaded.", code="EXCLUDED_FILE", status=400)
    if not isinstance(data_rows, list):
        return _error_response("File 'data' must be a list of records.", code="VALIDATION_ERROR", status=400)

    try:
        inserted = insert_supabase_uploaded_file(
            name=name,
            record_count=record_count if record_count is not None else len(data_rows),
            data_rows=data_rows,
            upload_date=upload_date,
        )
        invalidate_files_metadata_cache()
        row = inserted[0] if isinstance(inserted, list) and inserted else inserted
        return jsonify({"success": True, "file": {"id": (row or {}).get("id"), "name": name}}), 201
    except PermissionError as e:
        return _error_response(str(e), code="ISOLATED_MODE", status=403)
    except Exception as e:
        return _safe_server_error("editor_insert_file", e, code="UPLOAD_ERROR", user_message="Failed to upload file.")


@auth_bp.route("/api/editor/files/<file_id>", methods=["DELETE"])
def editor_delete_file(file_id):
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    try:
        delete_supabase_uploaded_file_by_id(file_id)
        invalidate_files_metadata_cache()
        return jsonify({"success": True, "deleted_id": file_id}), 200
    except PermissionError as e:
        return _error_response(str(e), code="ISOLATED_MODE", status=403)
    except Exception as e:
        return _safe_server_error("editor_delete_file", e, code="DELETE_ERROR", user_message="Failed to delete file.")


@auth_bp.route("/api/editor/files/delete-by-prefix", methods=["POST"])
def editor_delete_files_by_prefix():
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    prefix = str(payload.get("prefix") or "").strip()
    allowed_prefixes = ("[CANCELLATION] ", "[INVENTORY]", "[LAUNCH_DATES]", "[REALTIME_SYNC] ")
    if not prefix or not any(prefix.startswith(ap) for ap in allowed_prefixes):
        return _error_response("A valid operational file prefix is required.", code="VALIDATION_ERROR", status=400)
    try:
        delete_supabase_uploaded_files_by_prefix(prefix)
        invalidate_files_metadata_cache()
        return jsonify({"success": True, "prefix": prefix}), 200
    except PermissionError as e:
        return _error_response(str(e), code="ISOLATED_MODE", status=403)
    except Exception as e:
        return _safe_server_error("editor_delete_files_by_prefix", e, code="DELETE_ERROR", user_message="Failed to clean files by prefix.")


# Explicit read-only mutation guard for Finance cancellation upload attempts
@auth_bp.route("/api/finance/cancellations", methods=["POST", "PUT", "PATCH", "DELETE"])
def finance_cancellations_mutation_guard():
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    return _error_response("Use /api/editor/files for authorized cancellation uploads.", code="METHOD_NOT_ALLOWED", status=405)


# Backend-only Uniware integration status (never returns credentials, tokens, or upstream URLs)
@auth_bp.route("/api/uniware/status", methods=["GET"])
def uniware_integration_status():
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    try:
        from sync_worker import is_uniware_configured, is_isolated_local_mode
        from data_integrity import is_exclude_config_archives_enabled, is_sync_reliability_enabled
        return jsonify({
            "success": True,
            "backend_only": True,
            "configured": bool(is_uniware_configured()),
            "isolated_mode": bool(is_isolated_local_mode()),
            "cancellation_sync_enabled": False,
            "feature_flags": {
                "exclude_config_archives": bool(is_exclude_config_archives_enabled()),
                "sync_reliability": bool(is_sync_reliability_enabled()),
            },
        }), 200
    except Exception as e:
        return _safe_server_error("uniware_integration_status", e, code="INTERNAL_ERROR", user_message="Failed to inspect integration status.")


# Read-only duplicate upload preview endpoint for Sales & Returns uploads (Admin & Editor only)
@auth_bp.route("/api/editor/uploads/check-duplicate", methods=["POST"])
def editor_check_upload_duplicate():
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    file_name = str(payload.get("file_name") or "").strip()
    file_checksum = str(payload.get("file_checksum") or "").strip()
    upload_type = str(payload.get("upload_type") or "sales").strip().lower()
    candidate_rows = payload.get("rows")
    existing_files_meta = payload.get("existing_files_meta")
    existing_rows = payload.get("existing_rows")

    if not file_name:
        return _error_response("File name is required.", code="VALIDATION_ERROR", status=400)
    if upload_type not in ("sales", "returns"):
        return _error_response("upload_type must be 'sales' or 'returns'.", code="VALIDATION_ERROR", status=400)
    if not isinstance(candidate_rows, list):
        return _error_response("rows must be a list.", code="VALIDATION_ERROR", status=400)

    try:
        from data_integrity import check_upload_duplicates
        report = check_upload_duplicates(
            file_name=file_name,
            file_checksum=file_checksum,
            candidate_rows=candidate_rows,
            existing_files_meta=existing_files_meta if isinstance(existing_files_meta, list) else [],
            existing_rows=existing_rows if isinstance(existing_rows, list) else [],
            upload_type=upload_type,
        )
        return jsonify({"success": True, "report": report}), 200
    except Exception as e:
        return _safe_server_error("editor_check_upload_duplicate", e, code="VALIDATION_ERROR", user_message="Failed to analyze upload duplicates.")


# Explicitly reject any legacy browser-proxy Uniware paths if routed to backend
@auth_bp.route("/api/uniware/<path:subpath>", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def block_legacy_uniware_proxy(subpath):
    return _error_response(
        "Direct Uniware proxy access is disabled. Use authenticated backend endpoints (/api/sync).",
        code="PROXY_DISABLED",
        status=403,
    )
