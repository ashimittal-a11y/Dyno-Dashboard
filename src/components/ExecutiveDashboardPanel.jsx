import React, { useMemo, useState } from 'react';
import { ShieldCheck, TrendingUp, Target, Layers } from 'lucide-react';
import { computeExecutiveIntelligence } from '../analytics/executiveIntelligence.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

export const ExecutiveDashboardPanel = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  goals = {},
  lastSyncTime = null,
}) => {
  const [revenueMode, setRevenueMode] = useState('gross'); // 'gross' | 'net'
  const [drilldownKey, setDrilldownKey] = useState(null);

  const intel = useMemo(
    () =>
      computeExecutiveIntelligence({
        salesData,
        returnData,
        cancellationData,
        fy25SalesData,
        goals,
        lastSyncTime,
      }),
    [salesData, returnData, cancellationData, fy25SalesData, goals, lastSyncTime]
  );

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Executive Intelligence">
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Executive Command Centre</div>
          <h3 className="dyno2-title">Executive Performance &amp; Revenue Drivers</h3>
          <p className="dyno2-subtitle">
            Reference Date: <strong>{intel.referenceDateKey}</strong> · Click any KPI card for instant drill-down
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.6rem' }}>
          <div className="dyno2-toggle-group">
            <button
              type="button"
              className={`dyno2-toggle-btn ${revenueMode === 'gross' ? 'active' : ''}`}
              onClick={() => setRevenueMode('gross')}
            >
              Gross View
            </button>
            <button
              type="button"
              className={`dyno2-toggle-btn ${revenueMode === 'net' ? 'active' : ''}`}
              onClick={() => setRevenueMode('net')}
            >
              Validated Net View
            </button>
          </div>
          <span className="dyno2-pill teal">
            <ShieldCheck size={13} /> Data Confidence: {intel.dataConfidence.level} ({intel.dataConfidence.datedCoveragePct}%)
          </span>
        </div>
      </div>

      <div className="dyno2-kpi-grid">
        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('today')}>
          <div className="dyno2-kpi-label">Today vs Comparable Yesterday</div>
          <div className="dyno2-kpi-value">{fmtINR(intel.todayVsYesterday.todayRevenue)}</div>
          <div className="dyno2-kpi-sub">
            Yesterday: {fmtINR(intel.todayVsYesterday.yesterdayRevenue)} ·{' '}
            {intel.todayVsYesterday.revenueDeltaPct !== null ? (
              <span className={intel.todayVsYesterday.revenueDeltaPct >= 0 ? 'dyno2-pos' : 'dyno2-neg'}>
                {intel.todayVsYesterday.revenueDeltaPct >= 0 ? '+' : ''}
                {intel.todayVsYesterday.revenueDeltaPct}%
              </span>
            ) : (
              <span>No comparable prior day</span>
            )}
          </div>
        </div>

        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('mtd')}>
          <div className="dyno2-kpi-label">MTD vs Prior Period &amp; YTD</div>
          <div className="dyno2-kpi-value">{fmtINR(intel.periodComparison.mtdRevenue)}</div>
          <div className="dyno2-kpi-sub">
            YTD: {fmtINR(intel.periodComparison.ytdRevenue)} ({intel.periodComparison.ytdUnits.toLocaleString('en-IN')} units)
          </div>
        </div>

        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('revenue')}>
          <div className="dyno2-kpi-label">{revenueMode === 'gross' ? 'Gross Revenue (Selected Scope)' : 'Validated Net Revenue'}</div>
          <div className="dyno2-kpi-value">
            {fmtINR(revenueMode === 'gross' ? intel.revenueViews.grossRevenue : intel.revenueViews.netRevenue)}
          </div>
          <div className="dyno2-kpi-sub">
            Realization: <span className="dyno2-pos">{intel.revenueViews.realizationRate}%</span> ·{' '}
            {(revenueMode === 'gross' ? intel.revenueViews.grossUnits : intel.revenueViews.netUnits).toLocaleString('en-IN')} units
          </div>
        </div>

        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('target')}>
          <div className="dyno2-kpi-label">Target Achievement ({intel.target.monthName})</div>
          <div className="dyno2-kpi-value">{intel.target.achievementPct}%</div>
          <div className="dyno2-kpi-sub">
            {fmtINR(intel.target.achievedRevenue)} / {fmtINR(intel.target.targetRevenue)}
            <div className="dyno2-progress-track">
              <div className="dyno2-progress-fill" style={{ width: `${Math.min(100, intel.target.achievementPct)}%` }} />
            </div>
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Year-over-Year (FY25 vs FY26)</div>
          <div className="dyno2-kpi-value">
            {intel.yoy.available && intel.yoy.revenueGrowthPct !== null
              ? `${intel.yoy.revenueGrowthPct >= 0 ? '+' : ''}${intel.yoy.revenueGrowthPct}%`
              : 'Load FY25'}
          </div>
          <div className="dyno2-kpi-sub">
            {intel.yoy.available ? `FY25 Baseline: ${fmtINR(intel.yoy.fy25Revenue)}` : 'Open Historical Intelligence to compare YoY'}
          </div>
        </div>
      </div>

      {drilldownKey && (
        <div className="dyno2-box" style={{ marginBottom: '1rem', borderColor: 'rgba(186, 84, 245, 0.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
            <h4 style={{ margin: 0 }}>
              <TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem' }} />
              KPI Drill-Down: {drilldownKey.toUpperCase()}
            </h4>
            <button type="button" className="dyno2-toggle-btn active" onClick={() => setDrilldownKey(null)}>
              Close
            </button>
          </div>
          <p style={{ margin: 0, fontSize: '0.8rem', color: '#cbd5e1' }}>
            Apparel Revenue: <strong>{fmtINR(intel.divisionMix.APPAREL.revenue)}</strong> ({intel.divisionMix.APPAREL.units.toLocaleString('en-IN')} u) ·
            Footwear Revenue: <strong>{fmtINR(intel.divisionMix.FOOTWEAR.revenue)}</strong> ({intel.divisionMix.FOOTWEAR.units.toLocaleString('en-IN')} u) ·
            Active Marketplaces: <strong>{intel.marketplaceContribution.length}</strong>
          </p>
        </div>
      )}

      <div className="dyno2-grid-2">
        <div className="dyno2-box">
          <h4>
            <Target size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
            Marketplace Contribution
          </h4>
          <table className="dyno2-table">
            <thead>
              <tr>
                <th>Marketplace</th>
                <th>Revenue</th>
                <th>Units</th>
                <th>Share %</th>
              </tr>
            </thead>
            <tbody>
              {intel.marketplaceContribution.slice(0, 6).map((m) => (
                <tr key={m.name}>
                  <td><strong>{m.name}</strong></td>
                  <td>{fmtINR(m.revenue)}</td>
                  <td>{m.units.toLocaleString('en-IN')}</td>
                  <td className="dyno2-pos">{m.sharePct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="dyno2-box">
          <h4>
            <Layers size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />
            Top Revenue Growth Drivers (Categories)
          </h4>
          <table className="dyno2-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Revenue</th>
                <th>Units</th>
                <th>Share %</th>
              </tr>
            </thead>
            <tbody>
              {intel.categoryDrivers.slice(0, 6).map((c) => (
                <tr key={c.name}>
                  <td><strong>{c.name}</strong></td>
                  <td>{fmtINR(c.revenue)}</td>
                  <td>{c.units.toLocaleString('en-IN')}</td>
                  <td>{c.sharePct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
