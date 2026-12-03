"""
Dyno Dashboard — DYNO 2.0 Phase 2A.4 Shared Finance Rules Flask Blueprint.

SECURITY & RBAC:
- All endpoints gated behind disabled-by-default DYNO_V2_SHARED_FINANCE_RULES flag.
- Read endpoints (GET /api/finance/rules, GET /api/finance/rules/history) require
  Editor/Admin OR Reader with explicit 'finance' section permission (403 otherwise).
- Mutation & migration preview endpoints (draft, activate, rollback, compare-local)
  strictly enforce require_editor_or_admin() (Readers -> 403, Unauth -> 401).
- Optimistic concurrency conflicts return HTTP 409 RULE_EDIT_CONFLICT.
"""

from flask import Blueprint, jsonify, request

from auth_routes import (
    _error_response,
    _safe_server_error,
    require_authenticated,
    require_editor_or_admin,
)
from data_integrity import is_shared_finance_rules_enabled
from finance_rules_store import get_finance_rules_store

finance_bp = Blueprint("finance_bp", __name__)


def _flag_disabled():
    return _error_response(
        "Feature 'DYNO_V2_SHARED_FINANCE_RULES' is currently disabled.",
        code="FEATURE_DISABLED",
        status=403,
    )


def _require_finance_read_access():
    principal, err = require_authenticated()
    if err:
        return None, err
    role = principal.get("role")
    if role in ("admin", "editor"):
        return principal, None
    perms = principal.get("permissions") or []
    if "finance" not in perms:
        return None, _error_response(
            "You do not have permission to view Finance data.",
            code="SECTION_FORBIDDEN",
            status=403,
        )
    return principal, None


@finance_bp.route("/api/finance/rules", methods=["GET"])
def get_finance_rules_route():
    _, err = _require_finance_read_access()
    if err:
        return err
    if not is_shared_finance_rules_enabled():
        return _flag_disabled()
    try:
        year = int(request.args.get("year", 2026))
        channel = request.args.get("channel")
        data = get_finance_rules_store().list_active_rules(effective_year=year, channel_key=channel)
        return jsonify({"success": True, **data}), 200
    except Exception as e:
        return _safe_server_error("get_finance_rules", e, code="FINANCE_RULES_ERROR", user_message="Failed to load shared finance rules.")


@finance_bp.route("/api/finance/rules/history", methods=["GET"])
def get_finance_rules_history_route():
    _, err = _require_finance_read_access()
    if err:
        return err
    if not is_shared_finance_rules_enabled():
        return _flag_disabled()
    try:
        rule_id = request.args.get("rule_id")
        limit = min(200, max(1, int(request.args.get("limit", 100))))
        history = get_finance_rules_store().get_rule_history(rule_id=rule_id, limit=limit)
        return jsonify({"success": True, "history": history}), 200
    except Exception as e:
        return _safe_server_error("get_finance_rules_history", e, code="FINANCE_RULES_HISTORY_ERROR", user_message="Failed to load finance rule history.")


@finance_bp.route("/api/finance/rules/draft", methods=["POST"])
def create_finance_rule_draft_route():
    principal, err = require_editor_or_admin()
    if err:
        return err
    if not is_shared_finance_rules_enabled():
        return _flag_disabled()
    payload = request.get_json(silent=True) or {}
    try:
        draft = get_finance_rules_store().create_rule_draft(
            channel_key=payload.get("channel_key"),
            effective_month=payload.get("effective_month"),
            effective_year=payload.get("effective_year", 2026),
            new_value=payload.get("new_value"),
            expected_version_number=payload.get("expected_version_number"),
            actor_email=principal["email"],
            change_reason=payload.get("change_reason", ""),
        )
        return jsonify({"success": True, "draft": draft}), 201
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except RuntimeError as e:
        msg = str(e)
        code = msg.split(":", 1)[0] if ":" in msg else "RULE_EDIT_CONFLICT"
        return _error_response(msg, code=code, status=409)
    except Exception as e:
        return _safe_server_error("create_finance_rule_draft", e, code="FINANCE_RULE_DRAFT_ERROR", user_message="Failed to stage finance rule draft.")


@finance_bp.route("/api/finance/rules/<rule_id>/activate", methods=["POST"])
def activate_finance_rule_route(rule_id):
    principal, err = require_editor_or_admin()
    if err:
        return err
    if not is_shared_finance_rules_enabled():
        return _flag_disabled()
    payload = request.get_json(silent=True) or {}
    if not payload.get("confirmed"):
        return _error_response("Explicit confirmation ('confirmed': true) is required to activate a finance rule.", code="CONFIRMATION_REQUIRED", status=400)
    version_id = str(payload.get("version_id") or "").strip()
    if not version_id:
        return _error_response("version_id is required.", code="VALIDATION_ERROR", status=400)
    try:
        res = get_finance_rules_store().activate_rule_version(
            rule_id=rule_id,
            version_id=version_id,
            actor_email=principal["email"],
        )
        return jsonify(res), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except RuntimeError as e:
        msg = str(e)
        code = msg.split(":", 1)[0] if ":" in msg else "RULE_EDIT_CONFLICT"
        return _error_response(msg, code=code, status=409)
    except Exception as e:
        return _safe_server_error("activate_finance_rule", e, code="FINANCE_RULE_ACTIVATE_ERROR", user_message="Failed to activate finance rule.")


@finance_bp.route("/api/finance/rules/<rule_id>/rollback", methods=["POST"])
def rollback_finance_rule_route(rule_id):
    principal, err = require_editor_or_admin()
    if err:
        return err
    if not is_shared_finance_rules_enabled():
        return _flag_disabled()
    payload = request.get_json(silent=True) or {}
    if not payload.get("confirmed"):
        return _error_response("Explicit confirmation ('confirmed': true) is required to roll back a finance rule.", code="CONFIRMATION_REQUIRED", status=400)
    if payload.get("target_version_number") is None:
        return _error_response("target_version_number is required.", code="VALIDATION_ERROR", status=400)
    try:
        res = get_finance_rules_store().rollback_rule_version(
            rule_id=rule_id,
            target_version_number=payload.get("target_version_number"),
            actor_email=principal["email"],
            reason=str(payload.get("reason") or "Manual rollback"),
        )
        return jsonify(res), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("rollback_finance_rule", e, code="FINANCE_RULE_ROLLBACK_ERROR", user_message="Failed to roll back finance rule.")


@finance_bp.route("/api/finance/rules/compare-local", methods=["POST"])
def compare_local_finance_rules_route():
    _, err = require_editor_or_admin()
    if err:
        return err
    if not is_shared_finance_rules_enabled():
        return _flag_disabled()
    payload = request.get_json(silent=True) or {}
    try:
        preview = get_finance_rules_store().compare_local_rules(
            local_rules=payload.get("local_rules"),
            effective_year=payload.get("effective_year", 2026),
        )
        return jsonify({"success": True, "preview": preview}), 200
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("compare_local_finance_rules", e, code="FINANCE_RULE_COMPARE_ERROR", user_message="Failed to compare local finance rules.")
