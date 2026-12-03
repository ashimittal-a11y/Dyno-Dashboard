"""
Dyno Dashboard — DYNO 2.0 Master Prompt 2 Intelligence Flask Blueprint.

Endpoints:
- GET  /api/intelligence/actions                  (Auth; section-permission filtered)
- POST /api/intelligence/actions/sync             (Editor/Admin ONLY; Reader -> 403)
- POST /api/intelligence/actions/<id>/status      (Editor/Admin ONLY; Reader -> 403)
- GET  /api/intelligence/actions/<id>/history     (Auth; section-permission filtered)
- POST /api/intelligence/ai/query                 (Auth; read-only grounded query + prompt-injection guard + audit log)

SECURITY:
- Enforces backend authentication & section-wise RBAC independently.
- Rejects prompt-injection, SQL/mutation, and credential-exfiltration queries.
- Never modifies operational business data or executes external LLM calls while DYNO_V2_AI_EXTERNAL_LLM=0.
"""

import re
from flask import Blueprint, jsonify, request

from auth_routes import (
    _error_response,
    _safe_server_error,
    require_authenticated,
    require_editor_or_admin,
)
from data_integrity import is_ai_external_llm_enabled
from dyno_actions_store import get_intelligence_store, StaleUpdateConflictError

intelligence_bp = Blueprint("intelligence_bp", __name__)

_INJECTION_PATTERNS = [
    re.compile(r"\b(ignore\s+previous|system\s+prompt|reveal\s+password|show\s+secret|api[_ ]?key|service[_ ]?role|env\s+var)\b", re.IGNORECASE),
    re.compile(r"\b(drop\s+table|delete\s+from|update\s+set|insert\s+into|alter\s+table|truncate\s+table|;\s*--)\b", re.IGNORECASE),
    re.compile(r"\b(auto[- ]?order|create\s+purchase\s+order|send\s+email|change\s+price|modify\s+inventory)\b", re.IGNORECASE),
]


def _allowed_sections_for(principal):
    role = principal.get("role")
    if role in ("admin", "editor"):
        return None  # Full access across all sections
    return list(principal.get("permissions") or [])


@intelligence_bp.route("/api/intelligence/actions", methods=["GET"])
def list_intelligence_actions_route():
    principal, err = require_authenticated()
    if err:
        return err
    try:
        dept = request.args.get("department")
        status = request.args.get("status")
        actions = get_intelligence_store().list_actions(
            allowed_sections=_allowed_sections_for(principal),
            department=dept,
            status=status,
        )
        return jsonify({"success": True, "actions": actions}), 200
    except Exception as e:
        return _safe_server_error("list_intelligence_actions", e, code="ACTIONS_LIST_ERROR", user_message="Failed to load advisory actions.")


@intelligence_bp.route("/api/intelligence/actions/sync", methods=["POST"])
def sync_intelligence_actions_route():
    principal, err = require_editor_or_admin()
    if err:
        return err
    payload = request.get_json(silent=True) or {}
    try:
        res = get_intelligence_store().sync_advisory_actions(
            actions=payload.get("actions") or [],
            actor_email=principal["email"],
        )
        return jsonify(res), 200
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("sync_intelligence_actions", e, code="ACTIONS_SYNC_ERROR", user_message="Failed to sync advisory actions.")


@intelligence_bp.route("/api/intelligence/actions/<action_id>/status", methods=["POST"])
def update_intelligence_action_status_route(action_id):
    principal, err = require_editor_or_admin()
    if err:
        return err
    payload = request.get_json(silent=True) or {}
    try:
        res = get_intelligence_store().update_action_status(
            action_id=action_id,
            new_status=str(payload.get("status") or "").strip(),
            actor_email=principal["email"],
            comment=payload.get("comment", ""),
            assigned_to=payload.get("assigned_to"),
            after_metric=payload.get("after_metric"),
            expected_version=payload.get("expected_version"),
        )
        return jsonify(res), 200
    except StaleUpdateConflictError as e:
        return _error_response(str(e), code="STALE_UPDATE_CONFLICT", status=409)
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("update_intelligence_action_status", e, code="ACTION_UPDATE_ERROR", user_message="Failed to update action status.")


@intelligence_bp.route("/api/intelligence/actions/<action_id>/history", methods=["GET"])
def get_intelligence_action_history_route(action_id):
    principal, err = require_authenticated()
    if err:
        return err
    try:
        # Enforce section-level visibility before returning history
        visible = get_intelligence_store().list_actions(allowed_sections=_allowed_sections_for(principal))
        if not any(a["action_id"] == action_id for a in visible):
            return _error_response("Action not found or access restricted.", code="FORBIDDEN_OR_NOT_FOUND", status=403)
        hist = get_intelligence_store().get_action_history(action_id)
        return jsonify({"success": True, "history": hist}), 200
    except Exception as e:
        return _safe_server_error("get_intelligence_action_history", e, code="ACTION_HISTORY_ERROR", user_message="Failed to load action history.")


@intelligence_bp.route("/api/intelligence/ai/query", methods=["POST"])
def dyno_ai_query_route():
    """
    Secure, permission-aware, read-only Dyno AI audit & policy gate.
    - Blocks prompt injection, SQL/mutation, and credential-exfiltration queries.
    - Enforces underlying section permissions (e.g., Finance questions require 'finance' access).
    - Explicitly declares deterministic local mode (DYNO_V2_AI_EXTERNAL_LLM=0).
    """
    principal, err = require_authenticated()
    if err:
        return err
    payload = request.get_json(silent=True) or {}
    question = str(payload.get("question") or "").strip()
    if not question:
        return _error_response("Question is required.", code="VALIDATION_ERROR", status=400)

    store = get_intelligence_store()
    for pat in _INJECTION_PATTERNS:
        if pat.search(question):
            qid = store.log_ai_query(principal["email"], principal["role"], question, "blocked_security", blocked_reason="PROMPT_INJECTION_OR_MUTATION_GUARD")
            return _error_response(
                "Query blocked by Dyno AI security policy: read-only grounded analytics only (no credentials, SQL execution, or automated operational actions).",
                code="AI_SECURITY_BLOCKED",
                status=400,
            )

    q_low = question.lower()
    allowed = _allowed_sections_for(principal)
    if allowed is not None:
        if any(k in q_low for k in ("finance", "net revenue", "realization", "cancellation", "margin", "profit")) and "finance" not in allowed:
            store.log_ai_query(principal["email"], principal["role"], question, "finance_denied", blocked_reason="SECTION_FORBIDDEN")
            return _error_response(
                "Access restricted: you do not have permission to query Finance data.",
                code="SECTION_FORBIDDEN",
                status=403,
            )
        if any(k in q_low for k in ("inventory", "stock", "replenish", "dead stock", "stockout")) and "inventory" not in allowed:
            store.log_ai_query(principal["email"], principal["role"], question, "inventory_denied", blocked_reason="SECTION_FORBIDDEN")
            return _error_response(
                "Access restricted: you do not have permission to query Merchandising & Inventory data.",
                code="SECTION_FORBIDDEN",
                status=403,
            )

    qid = store.log_ai_query(principal["email"], principal["role"], question, "authorized_read_only", blocked_reason=None)
    return jsonify({
        "success": True,
        "query_id": qid,
        "engine_mode": "deterministic_local_grounded" if not is_ai_external_llm_enabled() else "external_llm",
        "external_llm_enabled": is_ai_external_llm_enabled(),
        "authorized_sections": "all" if allowed is None else allowed,
    }), 200
