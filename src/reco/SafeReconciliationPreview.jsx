import React, { useState } from 'react';
import { ShieldCheck, AlertTriangle, RotateCcw, CheckCircle2, XCircle, Layers, Clock } from 'lucide-react';
import './SafeReconciliationPreview.css';

const fmtINR = (val) => {
  const num = Number(val) || 0;
  return `₹${num.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const fmtSignedINR = (val) => {
  const num = Number(val) || 0;
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(num).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

const fmtFY = (val) => {
  if (val === null || val === undefined || val === '') return 'FY';
  const s = String(val).trim();
  if (s.toUpperCase().startsWith('FY')) return s;
  const n = Number(s);
  if (!Number.isNaN(n) && n >= 2000) {
    return `FY${String(n).slice(-2)}-${String(n + 1).slice(-2)}`;
  }
  return `FY${s.slice(-2)}`;
};

export const SafeReconciliationPreview = ({
  preview,
  history = [],
  isActivating = false,
  isRollingBack = false,
  onConfirmActivate,
  onCancelPreview,
  onRollback,
}) => {
  const [explicitApproved, setExplicitApproved] = useState(false);

  const valid = Boolean(preview?.validation?.valid);
  const errors = preview?.validation?.errors || [];
  const warnings = preview?.validation?.warnings || [];

  return (
    <div className="safe-reco-panel">
      {preview && (
        <div className="safe-reco-card">
          <div className="safe-reco-header">
            <div>
              <h3 className="safe-reco-title">
                Safe Reconciliation Preview — {preview.target_month} {preview.target_year} ({fmtFY(preview.target_fy)})
              </h3>
              <p className="safe-reco-subtitle">
                Batch <code>{preview.batch_id}</code> · File: <strong>{preview.file_name}</strong> · Checksum: <code>{(preview.file_checksum || '').slice(0, 12)}…</code> · Active data has NOT been modified.
              </p>
            </div>
            <span className={`safe-reco-badge ${valid ? 'valid' : 'invalid'}`}>
              {valid ? <ShieldCheck size={15} /> : <XCircle size={15} />}
              {valid ? 'Staged & Validated — Ready for Approval' : 'Validation Blocked — Cannot Activate'}
            </span>
          </div>

          {errors.length > 0 && (
            <div className="safe-reco-alert-box error">
              <strong>Validation Errors (Activation Blocked):</strong>
              <ul style={{ margin: '0.4rem 0 0 1.2rem', padding: 0 }}>
                {errors.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="safe-reco-alert-box warning">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <AlertTriangle size={14} /> Advisory Warnings:
              </strong>
              <ul style={{ margin: '0.4rem 0 0 1.2rem', padding: 0 }}>
                {warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            </div>
          )}

          {/* Core KPI Comparison */}
          <div className="safe-reco-kpi-grid">
            <div className="safe-reco-kpi">
              <div className="safe-reco-kpi-label">Revenue Impact</div>
              <div className="safe-reco-kpi-value">{fmtINR(preview.corrected_revenue)}</div>
              <div className="safe-reco-kpi-sub">
                Existing: {fmtINR(preview.existing_revenue)} · Diff:{' '}
                <span className={preview.revenue_diff_inr >= 0 ? 'safe-reco-diff-pos' : 'safe-reco-diff-neg'}>
                  {fmtSignedINR(preview.revenue_diff_inr)} ({preview.revenue_diff_pct >= 0 ? '+' : ''}{preview.revenue_diff_pct}%)
                </span>
              </div>
            </div>

            <div className="safe-reco-kpi">
              <div className="safe-reco-kpi-label">Units Impact</div>
              <div className="safe-reco-kpi-value">{(preview.corrected_units || 0).toLocaleString('en-IN')}</div>
              <div className="safe-reco-kpi-sub">
                Existing: {(preview.existing_units || 0).toLocaleString('en-IN')} · Diff:{' '}
                <span className={preview.unit_diff >= 0 ? 'safe-reco-diff-pos' : 'safe-reco-diff-neg'}>
                  {preview.unit_diff >= 0 ? '+' : ''}{preview.unit_diff} units
                </span>
              </div>
            </div>

            <div className="safe-reco-kpi">
              <div className="safe-reco-kpi-label">Records & Chunks</div>
              <div className="safe-reco-kpi-value">{(preview.corrected_record_count || 0).toLocaleString('en-IN')} rows</div>
              <div className="safe-reco-kpi-sub">
                Replacing {(preview.existing_record_count || 0).toLocaleString('en-IN')} rows · {preview.validation?.received_chunks}/{preview.validation?.expected_chunks} verified chunks
              </div>
            </div>

            <div className="safe-reco-kpi">
              <div className="safe-reco-kpi-label">Data Protection Scope</div>
              <div className="safe-reco-kpi-value">{(preview.affected_files || []).length} file(s) affected</div>
              <div className="safe-reco-kpi-sub">
                Returns, Inventory, Cancellations, Launch Dates & FY25: <strong>100% Untouched</strong>
              </div>
            </div>
          </div>

          {/* Channel-wise & Category-wise Diff Tables */}
          <div className="safe-reco-tables-grid">
            <div className="safe-reco-table-wrap">
              <h4>Channel-Wise Differences</h4>
              <table className="safe-reco-table">
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th>Existing</th>
                    <th>Corrected</th>
                    <th>Diff (₹)</th>
                    <th>Unit Diff</th>
                  </tr>
                </thead>
                <tbody>
                  {(preview.channel_diffs || []).map((row) => (
                    <tr key={row.channel}>
                      <td><strong>{row.channel}</strong></td>
                      <td>{fmtINR(row.existing_revenue)}</td>
                      <td>{fmtINR(row.corrected_revenue)}</td>
                      <td className={row.revenue_diff >= 0 ? 'safe-reco-diff-pos' : 'safe-reco-diff-neg'}>
                        {fmtSignedINR(row.revenue_diff)}
                      </td>
                      <td>{row.unit_diff >= 0 ? `+${row.unit_diff}` : row.unit_diff}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="safe-reco-table-wrap">
              <h4>Category-Wise Differences</h4>
              <table className="safe-reco-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th>Existing</th>
                    <th>Corrected</th>
                    <th>Diff (₹)</th>
                    <th>Unit Diff</th>
                  </tr>
                </thead>
                <tbody>
                  {(preview.category_diffs || []).map((row) => (
                    <tr key={row.category}>
                      <td><strong>{row.category}</strong></td>
                      <td>{fmtINR(row.existing_revenue)}</td>
                      <td>{fmtINR(row.corrected_revenue)}</td>
                      <td className={row.revenue_diff >= 0 ? 'safe-reco-diff-pos' : 'safe-reco-diff-neg'}>
                        {fmtSignedINR(row.revenue_diff)}
                      </td>
                      <td>{row.unit_diff >= 0 ? `+${row.unit_diff}` : row.unit_diff}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Affected Files & Multi-Month Split Protection */}
          <div className="safe-reco-table-wrap" style={{ marginBottom: '1rem' }}>
            <h4 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Layers size={15} color="#ba54f5" /> Files & Transaction Periods Affected (Previous Version Preserved for Rollback)
            </h4>
            <table className="safe-reco-table">
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Category</th>
                  <th>Rows Replaced ({preview.target_month})</th>
                  <th>Other-Month Rows Preserved</th>
                  <th>Handling</th>
                </tr>
              </thead>
              <tbody>
                {(preview.affected_files || []).map((af) => (
                  <tr key={af.id}>
                    <td>{af.name}</td>
                    <td><code>{af.category}</code></td>
                    <td>{af.matched_rows}</td>
                    <td>{af.preserved_other_month_rows}</td>
                    <td>
                      {af.is_multi_month_split ? (
                        <span className="safe-reco-badge warn">Multi-Month Safe Split</span>
                      ) : af.is_realtime_sync ? (
                        <span className="safe-reco-badge warn">Realtime Sync Archived</span>
                      ) : (
                        <span className="safe-reco-badge valid">Archived (Recoverable)</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Explicit Approval Bar */}
          <div className="safe-reco-confirm-bar">
            <label className="safe-reco-checkbox">
              <input
                type="checkbox"
                checked={explicitApproved}
                disabled={!valid || isActivating}
                onChange={(e) => setExplicitApproved(e.target.checked)}
              />
              <span>
                I have reviewed the revenue, unit, channel, and file impact above and approve atomic activation.
              </span>
            </label>
            <div className="safe-reco-actions">
              <button
                type="button"
                className="safe-reco-btn secondary"
                disabled={isActivating}
                onClick={() => {
                  setExplicitApproved(false);
                  if (onCancelPreview) onCancelPreview();
                }}
              >
                Discard Preview
              </button>
              <button
                type="button"
                className="safe-reco-btn primary"
                disabled={!valid || !explicitApproved || isActivating}
                onClick={() => onConfirmActivate && onConfirmActivate(preview.batch_id)}
              >
                {isActivating ? 'Activating Atomically...' : 'Approve & Activate Reconciliation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reconciliation History & Rollback Table */}
      <div className="safe-reco-card">
        <div className="safe-reco-header" style={{ marginBottom: '0.85rem' }}>
          <div>
            <h3 className="safe-reco-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Clock size={18} color="#ba54f5" /> Reconciliation History & Versioned Rollback
            </h3>
            <p className="safe-reco-subtitle">
              Audit trail of staged activations with conflict-checked rollback to previous verified versions.
            </p>
          </div>
        </div>
        <div className="safe-reco-table-wrap">
          <table className="safe-reco-table">
            <thead>
              <tr>
                <th>Batch ID</th>
                <th>Period</th>
                <th>Version Transition</th>
                <th>Revenue Diff</th>
                <th>Unit Diff</th>
                <th>Authorized By</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {history.length === 0 ? (
                <tr>
                  <td colSpan="8" style={{ textAlign: 'center', color: '#94a3b8', padding: '1.25rem' }}>
                    No staged reconciliations recorded yet.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.batch_id}>
                    <td><code>{h.batch_id}</code></td>
                    <td><strong>{h.target_month} {h.target_year}</strong> ({fmtFY(h.target_fy)})</td>
                    <td><code>{h.previous_version_id}</code> → <code>{h.new_version_id}</code></td>
                    <td className={h.revenue_diff >= 0 ? 'safe-reco-diff-pos' : 'safe-reco-diff-neg'}>
                      {fmtSignedINR(h.revenue_diff)} ({h.revenue_diff_pct >= 0 ? '+' : ''}{h.revenue_diff_pct}%)
                    </td>
                    <td>{h.unit_diff >= 0 ? `+${h.unit_diff}` : h.unit_diff}</td>
                    <td>{h.authorized_user}</td>
                    <td>
                      <span className={`safe-reco-badge ${h.status === 'activated' ? 'valid' : 'warn'}`}>
                        {h.status === 'activated' && <CheckCircle2 size={12} />}
                        {h.status}
                      </span>
                    </td>
                    <td>
                      {h.status === 'activated' ? (
                        <button
                          type="button"
                          className="safe-reco-btn danger"
                          disabled={isRollingBack}
                          onClick={() => onRollback && onRollback(h.batch_id)}
                        >
                          <RotateCcw size={12} style={{ marginRight: '0.3rem', verticalAlign: '-1px' }} />
                          Rollback
                        </button>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: '0.78rem' }}>—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
