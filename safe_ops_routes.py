"""
Dyno Dashboard — DYNO 2.0 Phase 2A.3 Flask Blueprint for Safe Reconciliation,
Staged Inventory Replacement, Safe Live-Date Validation, Safe Raw-File Deletion,
and Authoritative Feature Flag Delivery.

SECURITY:
- Every operational mutation, preview, activation, and rollback endpoint
  independently enforces `require_editor_or_admin()` (Readers -> 403, Unauth -> 401).
- Disabled-by-default feature flags (`DYNO_V2_SAFE_RECO`, `DYNO_V2_STAGED_INVENTORY`,
  `DYNO_V2_SAFE_LIVE_DATES`) are enforced server-side and exposed via `GET /api/features`.
- Never leaks internal exception details in HTTP 500 responses.
"""

from flask import Blueprint, jsonify, request

from auth_routes import (
    _error_response,
    _safe_server_error,
    require_authenticated,
    require_editor_or_admin,
)
from data_integrity import (
    get_all_feature_flags,
    is_safe_live_dates_enabled,
    is_safe_reco_enabled,
    is_staged_inventory_enabled,
)
from safe_operations import get_safe_operations_store

safe_ops_bp = Blueprint("safe_ops_bp", __name__)


def _flag_disabled_error(flag_name):
    return _error_response(
        f"Feature '{flag_name}' is currently disabled.",
        code="FEATURE_DISABLED",
        status=403,
    )


# =============================================================================
# AUTHORITATIVE FEATURE FLAGS (Single Source of Truth for Backend & Frontend)
# =============================================================================
@safe_ops_bp.route("/api/features", methods=["GET"])
def get_features_route():
    _, err_resp = require_authenticated(allow_password_change_pending=True)
    if err_resp:
        return err_resp
    return jsonify({"success": True, "features": get_all_feature_flags()}), 200


# =============================================================================
# SAFE STAGED RECONCILIATION & ROLLBACK ENDPOINTS (DYNO_V2_SAFE_RECO)
# =============================================================================
@safe_ops_bp.route("/api/safe-reco/stage", methods=["POST"])
def safe_reco_stage_route():
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_safe_reco_enabled():
        return _flag_disabled_error("DYNO_V2_SAFE_RECO")

    payload = request.get_json(silent=True) or {}
    try:
        preview = get_safe_operations_store().stage_reconciliation_batch(
            file_name=str(payload.get("file_name") or "").strip(),
            file_checksum=str(payload.get("file_checksum") or "").strip(),
            target_month=payload.get("target_month"),
            target_year=payload.get("target_year"),
            chunks=payload.get("chunks") or [],
            expected_chunks=payload.get("expected_chunks", 0),
            expected_records=payload.get("expected_records", 0),
            actor_email=principal["email"],
        )
        return jsonify({"success": True, "preview": preview}), 200
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("safe_reco_stage", e, code="RECO_STAGE_ERROR", user_message="Failed to stage reconciliation batch.")


@safe_ops_bp.route("/api/safe-reco/<batch_id>/activate", methods=["POST"])
def safe_reco_activate_route(batch_id):
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_safe_reco_enabled():
        return _flag_disabled_error("DYNO_V2_SAFE_RECO")

    payload = request.get_json(silent=True) or {}
    if not payload.get("confirmed"):
        return _error_response("Explicit confirmation ('confirmed': true) is required to activate reconciliation.", code="CONFIRMATION_REQUIRED", status=400)

    try:
        res = get_safe_operations_store().activate_reconciliation_batch(
            batch_id=batch_id,
            actor_email=principal["email"],
        )
        return jsonify(res), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except RuntimeError as e:
        msg = str(e)
        code = msg.split(":", 1)[0] if ":" in msg else "CONFLICT"
        return _error_response(msg, code=code, status=409)
    except Exception as e:
        return _safe_server_error("safe_reco_activate", e, code="RECO_ACTIVATE_ERROR", user_message="Reconciliation activation failed; previous active data preserved.")


@safe_ops_bp.route("/api/safe-reco/history", methods=["GET"])
def safe_reco_history_route():
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_safe_reco_enabled():
        return _flag_disabled_error("DYNO_V2_SAFE_RECO")

    try:
        limit = min(200, max(1, int(request.args.get("limit", 50))))
        history = get_safe_operations_store().list_reconciliation_history(limit=limit)
        return jsonify({"success": True, "history": history}), 200
    except Exception as e:
        return _safe_server_error("safe_reco_history", e, code="RECO_HISTORY_ERROR", user_message="Failed to load reconciliation history.")


@safe_ops_bp.route("/api/safe-reco/<batch_id>/rollback", methods=["POST"])
def safe_reco_rollback_route(batch_id):
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_safe_reco_enabled():
        return _flag_disabled_error("DYNO_V2_SAFE_RECO")

    payload = request.get_json(silent=True) or {}
    if not payload.get("confirmed"):
        return _error_response("Explicit confirmation ('confirmed': true) is required for rollback.", code="CONFIRMATION_REQUIRED", status=400)

    try:
        res = get_safe_operations_store().rollback_reconciliation(
            batch_id=batch_id,
            actor_email=principal["email"],
            force_conflict_override=bool(payload.get("force_conflict_override", False)),
        )
        return jsonify(res), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except RuntimeError as e:
        msg = str(e)
        code = msg.split(":", 1)[0] if ":" in msg else "ROLLBACK_CONFLICT"
        return _error_response(msg, code=code, status=409)
    except Exception as e:
        return _safe_server_error("safe_reco_rollback", e, code="RECO_ROLLBACK_ERROR", user_message="Reconciliation rollback failed; current state preserved.")


# =============================================================================
# STAGED ATOMIC INVENTORY REPLACEMENT ENDPOINTS (DYNO_V2_STAGED_INVENTORY)
# =============================================================================
@safe_ops_bp.route("/api/safe-inventory/stage", methods=["POST"])
def safe_inventory_stage_route():
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_staged_inventory_enabled():
        return _flag_disabled_error("DYNO_V2_STAGED_INVENTORY")

    payload = request.get_json(silent=True) or {}
    try:
        res = get_safe_operations_store().start_staged_inventory(
            file_name=str(payload.get("file_name") or "").strip(),
            file_checksum=str(payload.get("file_checksum") or "").strip(),
            expected_chunks=payload.get("expected_chunks", 0),
            expected_records=payload.get("expected_records", 0),
            actor_email=principal["email"],
        )
        return jsonify({"success": True, **res}), 201
    except RuntimeError as e:
        return _error_response(str(e), code="CONCURRENT_INVENTORY_UPLOAD", status=409)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("safe_inventory_stage", e, code="INVENTORY_STAGE_ERROR", user_message="Failed to start staged inventory replacement.")


@safe_ops_bp.route("/api/safe-inventory/<batch_id>/chunk", methods=["POST"])
def safe_inventory_chunk_route(batch_id):
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_staged_inventory_enabled():
        return _flag_disabled_error("DYNO_V2_STAGED_INVENTORY")

    payload = request.get_json(silent=True) or {}
    try:
        res = get_safe_operations_store().upload_inventory_chunk(
            batch_id=batch_id,
            chunk_index=payload.get("chunk_index", 0),
            rows=payload.get("rows"),
            declared_record_count=payload.get("record_count", 0),
            declared_checksum=payload.get("chunk_checksum"),
        )
        return jsonify({"success": True, **res}), 200
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("safe_inventory_chunk", e, code="INVENTORY_CHUNK_ERROR", user_message="Failed to upload inventory chunk.")


@safe_ops_bp.route("/api/safe-inventory/<batch_id>/activate", methods=["POST"])
def safe_inventory_activate_route(batch_id):
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_staged_inventory_enabled():
        return _flag_disabled_error("DYNO_V2_STAGED_INVENTORY")

    try:
        res = get_safe_operations_store().activate_staged_inventory(
            batch_id=batch_id,
            actor_email=principal["email"],
        )
        return jsonify(res), 200
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("safe_inventory_activate", e, code="INVENTORY_ACTIVATE_ERROR", user_message="Inventory activation failed; existing active inventory preserved.")


# =============================================================================
# SAFE APPEND-ONLY SKU LIVE DATES ENDPOINTS (DYNO_V2_SAFE_LIVE_DATES)
# =============================================================================
@safe_ops_bp.route("/api/safe-live-dates/preview", methods=["POST"])
def safe_live_dates_preview_route():
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_safe_live_dates_enabled():
        return _flag_disabled_error("DYNO_V2_SAFE_LIVE_DATES")

    payload = request.get_json(silent=True) or {}
    try:
        preview = get_safe_operations_store().stage_and_preview_live_dates(
            file_name=str(payload.get("file_name") or "").strip(),
            file_checksum=str(payload.get("file_checksum") or "").strip(),
            candidate_rows=payload.get("rows") or [],
            actor_email=principal["email"],
        )
        return jsonify({"success": True, "preview": preview}), 200
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("safe_live_dates_preview", e, code="LIVE_DATES_ERROR", user_message="Failed to validate live dates upload.")


@safe_ops_bp.route("/api/safe-live-dates/<batch_id>/activate", methods=["POST"])
def safe_live_dates_activate_route(batch_id):
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    if not is_safe_live_dates_enabled():
        return _flag_disabled_error("DYNO_V2_SAFE_LIVE_DATES")

    try:
        res = get_safe_operations_store().activate_live_dates_batch(
            batch_id=batch_id,
            actor_email=principal["email"],
        )
        return jsonify(res), 200
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("safe_live_dates_activate", e, code="LIVE_DATES_ACTIVATE_ERROR", user_message="Failed to activate live dates upload.")


# =============================================================================
# SAFE RAW FILE DELETION PREVIEW & CHECKPOINTED EXECUTION
# =============================================================================
@safe_ops_bp.route("/api/safe-files/delete-preview", methods=["POST"])
def safe_file_delete_preview_route():
    _, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    file_id = str(payload.get("file_id") or "").strip()
    if not file_id:
        return _error_response("file_id is required.", code="VALIDATION_ERROR", status=400)
    try:
        preview = get_safe_operations_store().preview_raw_file_deletion(file_id)
        return jsonify({"success": True, "preview": preview}), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except Exception as e:
        return _safe_server_error("safe_file_delete_preview", e, code="DELETE_PREVIEW_ERROR", user_message="Failed to generate deletion impact preview.")


@safe_ops_bp.route("/api/safe-files/delete", methods=["POST"])
def safe_file_delete_route():
    principal, err_resp = require_editor_or_admin()
    if err_resp:
        return err_resp
    payload = request.get_json(silent=True) or {}
    file_id = str(payload.get("file_id") or "").strip()
    if not file_id:
        return _error_response("file_id is required.", code="VALIDATION_ERROR", status=400)
    if not payload.get("confirmed"):
        return _error_response("Explicit confirmation ('confirmed': true) is required.", code="CONFIRMATION_REQUIRED", status=400)
    try:
        res = get_safe_operations_store().execute_safe_raw_file_deletion(
            file_id=file_id,
            actor_email=principal["email"],
            delete_full_group=bool(payload.get("delete_full_group", True)),
        )
        return jsonify(res), 200
    except KeyError as e:
        return _error_response(str(e), code="NOT_FOUND", status=404)
    except ValueError as e:
        return _error_response(str(e), code="VALIDATION_ERROR", status=400)
    except Exception as e:
        return _safe_server_error("safe_file_delete", e, code="DELETE_ERROR", user_message="Failed to safely delete file.")
