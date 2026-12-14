import React, { useMemo, useState } from 'react';
import { CheckCircle2, ShieldAlert, ArrowUpRight } from 'lucide-react';
import { runDynoRadarScan } from '../intelligence/dynoRadarEngine.js';
import { generateAdvisoryActionsFromRadar } from '../intelligence/dynoActionsEngine.js';
import './DynoV2Panels.css';

export const DynoActionsSection = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  uploadedFiles = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  selectedMonth = 'April',
  selectedFY = '2026',
  allowedSections = ['dashboard', 'finance', 'inventory', 'goals'],
  canOperate = false,
  onNavigate,
  isSyntheticPreview = false,
}) => {
  const [deptFilter, setDeptFilter] = useState('All');
  const [statusOverrides, setStatusOverrides] = useState({});
  const [comments, setComments] = useState({});

  const actions = useMemo(() => {
    const radar = runDynoRadarScan({
      salesData,
      returnData,
      cancellationData,
      uploadedFiles,
      inventoryMap,
      liveDatesMap,
      goals,
      selectedMonth,
      selectedFY,
      allowedSections,
    });
    return generateAdvisoryActionsFromRadar(radar).map((a) => ({
      ...a,
      status: statusOverrides[a.sourceAlertId] || a.status,
      comment: comments[a.sourceAlertId] || '',
    }));
  }, [salesData, returnData, cancellationData, uploadedFiles, inventoryMap, liveDatesMap, goals, selectedMonth, selectedFY, allowedSections, statusOverrides, comments]);

  const visibleActions = deptFilter === 'All' ? actions : actions.filter((a) => a.department === deptFilter);

  const handleStatusChange = (id, nextStatus) => {
    if (!canOperate) return;
    setStatusOverrides((prev) => ({ ...prev, [id]: nextStatus }));
  };

  return (
    <div className="dashboard-content">
      <section className="dyno2-panel" aria-label="DYNO ACTIONS Advisory Decision Queue">
        <div className="dyno2-header">
          <div>
            <div className="dyno2-eyebrow">
              DYNO ACTIONS · Turn Insights into Action. {isSyntheticPreview ? '· SYNTHETIC PRESENTATION DATA' : ''}
            </div>
            <h2 className="dyno2-title" style={{ fontSize: '1.4rem' }}>Prioritized Business Decision &amp; Action Queue</h2>
            <p className="dyno2-subtitle">
              Strictly advisory human-in-the-loop recommendations. Zero automatic POs, price changes, emails, or operational mutations.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="dyno2-pill amber">
              <ShieldAlert size={12} /> {canOperate ? 'Editor / Admin Workflow Enabled' : 'Reader View (Read-Only)'}
            </span>
            <select className="dyno2-input" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
              <option value="All">All Departments ({actions.length})</option>
              <option value="E-commerce">E-commerce</option>
              <option value="Merchandising">Merchandising</option>
              <option value="Finance">Finance</option>
              <option value="Marketing">Marketing</option>
              <option value="Operations">Operations</option>
            </select>
          </div>
        </div>

        <div className="dyno2-box">
          <table className="dyno2-table">
            <thead>
              <tr>
                <th>Priority</th>
                <th>Department</th>
                <th>Recommendation &amp; Rationale</th>
                <th>Supporting Metric</th>
                <th>Expected Benefit</th>
                <th>Status</th>
                <th>Workflow</th>
              </tr>
            </thead>
            <tbody>
              {visibleActions.length === 0 ? (
                <tr><td colSpan="7" style={{ textAlign: 'center', color: '#94a3b8', padding: '1rem' }}>No pending advisory actions for the selected department.</td></tr>
              ) : (
                visibleActions.map((a) => (
                  <tr key={a.sourceAlertId}>
                    <td>
                      <span className={`dyno2-pill ${a.priority.startsWith('P1') ? 'red' : a.priority.startsWith('P2') ? 'amber' : 'teal'}`}>
                        {a.priority}
                      </span>
                    </td>
                    <td><strong>{a.department}</strong></td>
                    <td>
                      <strong>{a.title}</strong>
                      <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.15rem' }}>{a.reason}</div>
                      <div style={{ fontSize: '0.75rem', color: '#00f2c4', marginTop: '0.15rem' }}>{a.recommendedAction}</div>
                    </td>
                    <td><code>{a.beforeMetric}</code></td>
                    <td style={{ fontSize: '0.76rem', color: '#cbd5e1' }}>{a.expectedBenefit}</td>
                    <td>
                      <span className={`dyno2-pill ${a.status === 'Resolved' ? 'teal' : ''}`}>
                        {a.status === 'Resolved' && <CheckCircle2 size={11} />} {a.status}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                        {canOperate ? (
                          <select
                            className="dyno2-input"
                            style={{ padding: '0.25rem 0.45rem', fontSize: '0.74rem' }}
                            value={a.status}
                            onChange={(e) => handleStatusChange(a.sourceAlertId, e.target.value)}
                          >
                            <option value="Open">Open</option>
                            <option value="Acknowledged">Acknowledged</option>
                            <option value="In Progress">In Progress</option>
                            <option value="Resolved">Resolved</option>
                            <option value="Dismissed">Dismissed</option>
                          </select>
                        ) : (
                          <span style={{ color: '#94a3b8', fontSize: '0.74rem' }}>Read-only</span>
                        )}
                        {onNavigate && (
                          <button type="button" className="dyno2-toggle-btn" style={{ padding: '0.2rem 0.4rem' }} onClick={() => onNavigate(a.sourceSection)} title={`Open ${a.sourceSection}`}>
                            <ArrowUpRight size={12} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
