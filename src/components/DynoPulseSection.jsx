import React, { useMemo } from 'react';
import { Activity, ShieldCheck, ArrowUpRight, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { computeDynoPulse } from '../intelligence/dynoPulseEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => (v === null || v === undefined ? 'Restricted / N/A' : `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`);

export const DynoPulseSection = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  allowedSections = ['dashboard', 'finance', 'inventory', 'goals'],
  officialScoreApproved = false,
  lastSyncTime = null,
  onNavigate,
  isSyntheticPreview = false,
}) => {
  const pulse = useMemo(
    () =>
      computeDynoPulse({
        salesData,
        returnData,
        cancellationData,
        fy25SalesData,
        inventoryMap,
        liveDatesMap,
        goals,
        allowedSections,
        officialScoreApproved,
        lastSyncTime,
      }),
    [salesData, returnData, cancellationData, fy25SalesData, inventoryMap, liveDatesMap, goals, allowedSections, officialScoreApproved, lastSyncTime]
  );

  const scoreVal = pulse.compositeScore ?? 0;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (circumference * Math.min(100, Math.max(0, scoreVal))) / 100;

  return (
    <div className="dashboard-content">
      <section className="dyno2-panel" aria-label="DYNO PULSE Business Health Monitoring">
        <div className="dyno2-header">
          <div>
            <div className="dyno2-eyebrow">
              DYNO PULSE · {pulse.tagline} {isSyntheticPreview ? '· SYNTHETIC PRESENTATION DATA' : ''}
            </div>
            <h2 className="dyno2-title" style={{ fontSize: '1.4rem' }}>Business Health Monitoring &amp; Executive Briefing</h2>
            <p className="dyno2-subtitle">
              Real-time verified performance synthesis · Data Confidence: <strong>{pulse.overview.dataConfidence.level}</strong> ({pulse.overview.dataConfidence.datedCoveragePct}%)
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span className="dyno2-pill amber">
              <Activity size={13} /> {pulse.officialScoreApproved ? 'Approved Official Score' : 'Proposed Score Methodology (Pending Approval)'}
            </span>
            <span className="dyno2-pill teal">
              <ShieldCheck size={13} /> Coverage: {pulse.dataCoveragePct}%
            </span>
          </div>
        </div>

        {/* Business Health Gauge + Component Breakdown */}
        <div className="dyno2-grid-2" style={{ marginBottom: '1.15rem' }}>
          <div className="dyno2-box" style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
            {pulse.fullCompanyScorePermitted && pulse.compositeScore !== null ? (
              <svg width="136" height="136" viewBox="0 0 136 136" aria-label="Business Health Score Gauge">
                <circle cx="68" cy="68" r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="12" />
                <circle
                  cx="68"
                  cy="68"
                  r={radius}
                  fill="none"
                  stroke={scoreVal >= 75 ? '#00f2c4' : scoreVal >= 55 ? '#ba54f5' : '#ff8d72'}
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  transform="rotate(-90 68 68)"
                />
                <text x="68" y="65" textAnchor="middle" fill="#ffffff" fontSize="28" fontWeight="800">{pulse.compositeScore}</text>
                <text x="68" y="85" textAnchor="middle" fill="#94a3b8" fontSize="11" fontWeight="600">/ 100 (PROPOSED)</text>
              </svg>
            ) : (
              <div style={{ padding: '1rem', borderRadius: '12px', background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.3)', maxWidth: '210px', fontSize: '0.8rem', color: '#fcd34d' }}>
                <strong>Full-Company Score Restricted</strong><br />
                Requires access to Dashboard, Finance, Inventory &amp; Goals sections.
              </div>
            )}
            <div style={{ flex: 1, minWidth: '220px' }}>
              <h4>Proposed Weighted Health Score Breakdown</h4>
              <p style={{ margin: '0 0 0.65rem 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                Missing metrics are excluded (never fabricated or scored as zero). Weights: Sales 25%, Finance 20%, Inventory 20%, Target 15%, Returns/Canc 15%, Data 5%.
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.42rem' }}>
                {pulse.components.map((c) => (
                  <div key={c.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.79rem' }}>
                    <span>
                      <strong>{c.label}</strong> <span style={{ color: '#94a3b8' }}>({c.weight}%)</span>
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                      {c.available ? (
                        <strong className={c.score >= 75 ? 'dyno2-pos' : c.score < 60 ? 'dyno2-neg' : ''}>{c.score}/100</strong>
                      ) : (
                        <span className="dyno2-warn">{c.authorized ? 'Unavailable' : 'Restricted'}</span>
                      )}
                      {onNavigate && c.authorized && (
                        <button type="button" className="dyno2-toggle-btn" style={{ padding: '0.12rem 0.35rem' }} onClick={() => onNavigate(c.sourceSection)} title={`Open ${c.sourceSection}`}>
                          <ArrowUpRight size={12} />
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Deterministic Daily Executive Summary */}
          <div className="dyno2-box">
            <h4>Daily Executive Business Summary (Data-Grounded)</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem', fontSize: '0.8rem', marginBottom: '0.65rem' }}>
              <div><span style={{ color: '#94a3b8' }}>Top Marketplace:</span><br /><strong>{pulse.dailyExecutiveSummary.bestMarketplace}</strong></div>
              <div><span style={{ color: '#94a3b8' }}>Top Category:</span><br /><strong>{pulse.dailyExecutiveSummary.bestCategory}</strong></div>
            </div>
            <div style={{ fontSize: '0.79rem', lineHeight: 1.55, color: '#e2e8f0' }}>
              {pulse.dailyExecutiveSummary.whatImproved.length > 0 && (
                <div style={{ marginBottom: '0.35rem' }}>
                  <CheckCircle2 size={13} color="#00f2c4" style={{ verticalAlign: '-2px', marginRight: '0.3rem' }} />
                  <strong>Improved:</strong> {pulse.dailyExecutiveSummary.whatImproved.join(' ')}
                </div>
              )}
              {pulse.dailyExecutiveSummary.majorRisks.length > 0 && (
                <div style={{ marginBottom: '0.35rem' }}>
                  <AlertTriangle size={13} color="#ff8d72" style={{ verticalAlign: '-2px', marginRight: '0.3rem' }} />
                  <strong>Risks:</strong> {pulse.dailyExecutiveSummary.majorRisks.join(' ')}
                </div>
              )}
              <div><strong>Inventory Status:</strong> {pulse.dailyExecutiveSummary.inventoryConcerns}</div>
            </div>
          </div>
        </div>

        {/* Executive Overview KPI Grid */}
        <div className="dyno2-kpi-grid">
          <div className="dyno2-kpi-card">
            <div className="dyno2-kpi-label">Gross Revenue</div>
            <div className="dyno2-kpi-value">{fmtINR(pulse.overview.grossRevenue)}</div>
            <div className="dyno2-kpi-sub">Units: {pulse.overview.unitsSold?.toLocaleString('en-IN') ?? 'N/A'} · ASP {fmtINR(pulse.overview.asp)}</div>
          </div>
          <div className="dyno2-kpi-card">
            <div className="dyno2-kpi-label">Validated Net Revenue</div>
            <div className="dyno2-kpi-value">{fmtINR(pulse.overview.validatedNetRevenue)}</div>
            <div className="dyno2-kpi-sub">Realization: {pulse.overview.realizationRate !== null ? `${pulse.overview.realizationRate}%` : 'Restricted'}</div>
          </div>
          <div className="dyno2-kpi-card">
            <div className="dyno2-kpi-label">Returns &amp; Cancellations</div>
            <div className="dyno2-kpi-value">{pulse.overview.returnRate !== null ? `${pulse.overview.returnRate}%` : 'Restricted'}</div>
            <div className="dyno2-kpi-sub">RTO: {pulse.overview.rtoUnits ?? '—'} u · Canc Rate: {pulse.overview.cancellationRate !== null ? `${pulse.overview.cancellationRate}%` : '—'}</div>
          </div>
          <div className="dyno2-kpi-card">
            <div className="dyno2-kpi-label">Growth Momentum</div>
            <div className="dyno2-kpi-value">
              {pulse.overview.momGrowthPct !== null ? `${pulse.overview.momGrowthPct >= 0 ? '+' : ''}${pulse.overview.momGrowthPct}% MoM` : 'Single Month'}
            </div>
            <div className="dyno2-kpi-sub">
              YoY: {pulse.overview.yoy.available && pulse.overview.yoy.revenueGrowthPct !== null ? `${pulse.overview.yoy.revenueGrowthPct}%` : 'Load FY25'}
            </div>
          </div>
        </div>

        {/* Marketplace Health Leaderboard */}
        <div className="dyno2-box">
          <h4>Marketplace Health Leaderboard</h4>
          <table className="dyno2-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Marketplace</th>
                <th>Gross Revenue</th>
                <th>Return %</th>
                <th>Canc %</th>
                <th>Realization %</th>
                <th>Health Score</th>
                <th>Explanation</th>
              </tr>
            </thead>
            <tbody>
              {pulse.marketplaceLeaderboard.slice(0, 8).map((m, i) => (
                <tr key={m.channel}>
                  <td><strong>#{i + 1}</strong></td>
                  <td><strong>{m.channel}</strong></td>
                  <td>{fmtINR(m.grossRevenue)}</td>
                  <td>{m.returnRatePct !== null ? `${m.returnRatePct}%` : 'Restricted'}</td>
                  <td>{m.cancellationRatePct !== null ? `${m.cancellationRatePct}%` : 'Restricted'}</td>
                  <td className="dyno2-pos">{m.realizationRatePct !== null ? `${m.realizationRatePct}%` : 'Restricted'}</td>
                  <td><strong>{m.healthScore !== null ? `${m.healthScore}/100` : 'N/A'}</strong></td>
                  <td style={{ color: '#94a3b8', fontSize: '0.75rem' }}>{m.explanation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
