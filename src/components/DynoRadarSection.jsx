import React, { useMemo, useState } from 'react';
import { Radar, AlertTriangle, Sparkles, ArrowUpRight, Search } from 'lucide-react';
import { runDynoRadarScan } from '../intelligence/dynoRadarEngine.js';
import './DynoV2Panels.css';

export const DynoRadarSection = ({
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
  lastSyncTime = null,
  onNavigate,
  isSyntheticPreview = false,
}) => {
  const [severityFilter, setSeverityFilter] = useState('All');
  const [deptFilter, setDeptFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedAlert, setSelectedAlert] = useState(null);

  const radar = useMemo(
    () =>
      runDynoRadarScan({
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
        lastSyncTime,
      }),
    [salesData, returnData, cancellationData, uploadedFiles, inventoryMap, liveDatesMap, goals, selectedMonth, selectedFY, allowedSections, lastSyncTime]
  );

  const filteredAlerts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return radar.alerts.filter((a) => {
      if (severityFilter !== 'All' && a.severity !== severityFilter) return false;
      if (deptFilter !== 'All' && a.department !== deptFilter) return false;
      if (q && !`${a.entity} ${a.category} ${a.explanation}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [radar.alerts, severityFilter, deptFilter, search]);

  // Data-driven radar plot (each sector's dot radius corresponds strictly to actual alert count)
  const cx = 110, cy = 110, maxR = 82;
  const maxCount = Math.max(1, ...radar.sectors.map((s) => s.total));

  return (
    <div className="dashboard-content">
      <section className="dyno2-panel" aria-label="DYNO RADAR Risk & Opportunity Detection">
        <div className="dyno2-header">
          <div>
            <div className="dyno2-eyebrow">
              DYNO RADAR · {radar.tagline} {isSyntheticPreview ? '· SYNTHETIC PRESENTATION DATA' : ''}
            </div>
            <h2 className="dyno2-title" style={{ fontSize: '1.4rem' }}>Risk, Anomaly &amp; Opportunity Detection Centre</h2>
            <p className="dyno2-subtitle">
              Thresholds are configurable proposals (not yet approved company policy). November 2026 zero cancellations are recognized as an approved exception.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <span className="dyno2-pill red"><AlertTriangle size={12} /> Critical: {radar.summary.critical}</span>
            <span className="dyno2-pill amber">Warning: {radar.summary.warning}</span>
            <span className="dyno2-pill teal"><Sparkles size={12} /> Opportunity: {radar.summary.opportunity}</span>
          </div>
        </div>

        {/* Real Data-Driven Radar Visualization + Sector Breakdown */}
        <div className="dyno2-grid-2" style={{ marginBottom: '1.15rem' }}>
          <div className="dyno2-box" style={{ display: 'flex', alignItems: 'center', gap: '1.25rem', flexWrap: 'wrap' }}>
            <svg width="220" height="220" viewBox="0 0 220 220" aria-label="Data-Driven Radar Sector Plot">
              {[28, 55, 82].map((r) => (
                <circle key={r} cx={cx} cy={cy} r={r} fill="none" stroke="rgba(186,84,245,0.22)" strokeDasharray="3 3" />
              ))}
              {radar.sectors.map((s, idx) => {
                const angle = (Math.PI * 2 * idx) / radar.sectors.length - Math.PI / 2;
                const x2 = cx + Math.cos(angle) * maxR;
                const y2 = cy + Math.sin(angle) * maxR;
                const dist = s.total > 0 ? Math.max(24, (s.total / maxCount) * maxR) : 10;
                const px = cx + Math.cos(angle) * dist;
                const py = cy + Math.sin(angle) * dist;
                const dotColor = s.critical > 0 ? '#ef4444' : s.warning > 0 ? '#f59e0b' : s.opportunity > 0 ? '#00f2c4' : '#64748b';
                return (
                  <g key={s.sector}>
                    <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="rgba(255,255,255,0.08)" />
                    <circle cx={px} cy={py} r={s.total > 0 ? 6 : 3.5} fill={dotColor} />
                  </g>
                );
              })}
              <circle cx={cx} cy={cy} r="4" fill="#ba54f5" />
            </svg>
            <div style={{ flex: 1, minWidth: '180px' }}>
              <h4><Radar size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Signals by Radar Sector</h4>
              <table className="dyno2-table">
                <thead><tr><th>Sector</th><th>Crit</th><th>Warn</th><th>Opp</th></tr></thead>
                <tbody>
                  {radar.sectors.map((s) => (
                    <tr key={s.sector}>
                      <td><strong>{s.sector}</strong></td>
                      <td className={s.critical > 0 ? 'dyno2-neg' : ''}>{s.critical}</td>
                      <td className={s.warning > 0 ? 'dyno2-warn' : ''}>{s.warning}</td>
                      <td className={s.opportunity > 0 ? 'dyno2-pos' : ''}>{s.opportunity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="dyno2-box">
            <h4>Alert Detail Inspector</h4>
            {selectedAlert ? (
              <div style={{ fontSize: '0.8rem', lineHeight: 1.55 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.45rem' }}>
                  <strong>{selectedAlert.entity}</strong>
                  <span className={`dyno2-pill ${selectedAlert.severity === 'Critical' ? 'red' : selectedAlert.severity === 'Warning' ? 'amber' : 'teal'}`}>
                    {selectedAlert.severity}
                  </span>
                </div>
                <div><strong>Alert ID:</strong> <code>{selectedAlert.alertId}</code> · <strong>Dept:</strong> {selectedAlert.department}</div>
                <div><strong>Detected:</strong> {selectedAlert.actualMetric} · <strong>Threshold:</strong> {selectedAlert.thresholdUsed}</div>
                <p style={{ margin: '0.5rem 0', color: '#e2e8f0' }}>{selectedAlert.explanation}</p>
                <p style={{ margin: '0 0 0.65rem 0', color: '#00f2c4' }}><strong>Next Step:</strong> {selectedAlert.recommendedNextStep}</p>
                {onNavigate && (
                  <button type="button" className="dyno2-btn" onClick={() => onNavigate(selectedAlert.sourceSection)}>
                    Open Source Section ({selectedAlert.sourceSection}) <ArrowUpRight size={13} style={{ verticalAlign: '-2px' }} />
                  </button>
                )}
              </div>
            ) : (
              <p style={{ color: '#94a3b8', fontSize: '0.82rem', margin: 0 }}>
                Select any alert row below to inspect supporting evidence, threshold rules, and jump directly to the source section.
              </p>
            )}
          </div>
        </div>

        {/* Filters */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.85rem', alignItems: 'center' }}>
          <div style={{ position: 'relative' }}>
            <Search size={13} style={{ position: 'absolute', left: '0.6rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input className="dyno2-input" style={{ paddingLeft: '1.8rem' }} placeholder="Search alerts..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="dyno2-input" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
            <option value="All">All Severities</option>
            <option value="Critical">Critical</option>
            <option value="Warning">Warning</option>
            <option value="Opportunity">Opportunity</option>
          </select>
          <select className="dyno2-input" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
            <option value="All">All Departments</option>
            <option value="E-commerce">E-commerce</option>
            <option value="Merchandising">Merchandising</option>
            <option value="Finance">Finance</option>
            <option value="Marketing">Marketing</option>
            <option value="Operations">Operations</option>
          </select>
        </div>

        {/* Prioritized Alert Table */}
        <div className="dyno2-box">
          <table className="dyno2-table">
            <thead>
              <tr>
                <th>Severity</th>
                <th>Radar Sector</th>
                <th>Affected Entity</th>
                <th>Detected Metric</th>
                <th>Department</th>
                <th>Status</th>
                <th>Recommended Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredAlerts.length === 0 ? (
                <tr><td colSpan="7" style={{ textAlign: 'center', color: '#94a3b8', padding: '1rem' }}>No alerts matching current filters.</td></tr>
              ) : (
                filteredAlerts.map((a) => (
                  <tr key={a.alertId} onClick={() => setSelectedAlert(a)} style={{ cursor: 'pointer' }}>
                    <td>
                      <span className={`dyno2-pill ${a.severity === 'Critical' ? 'red' : a.severity === 'Warning' ? 'amber' : 'teal'}`}>
                        {a.severity}
                      </span>
                    </td>
                    <td>{a.category}</td>
                    <td><strong>{a.entity}</strong></td>
                    <td>{a.actualMetric}</td>
                    <td>{a.department}</td>
                    <td><code>{a.status}</code></td>
                    <td style={{ fontSize: '0.76rem', color: '#cbd5e1' }}>{a.recommendedNextStep}</td>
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
