import React, { useMemo, useState } from 'react';
import { ShieldCheck, TrendingUp, Target, Layers, Calendar, ArrowUpRight, ArrowDownRight, CheckCircle2, AlertCircle, ChevronDown } from 'lucide-react';
import { computeExecutiveIntelligence } from '../analytics/executiveIntelligence.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

const GrowthBadge = ({ pct, fallback = 'No prior data' }) => {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return <span style={{ color: '#94a3b8' }}>{fallback}</span>;
  }
  const isPos = pct >= 0;
  return (
    <span className={isPos ? 'dyno2-pos' : 'dyno2-neg'} style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', fontWeight: 700 }}>
      {isPos ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {isPos ? '+' : ''}{pct}%
    </span>
  );
};

export const ExecutiveDashboardPanel = ({
  salesData = [],
  allSalesData = null,
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  goals = {},
  referenceDate = null,
  selectedPeriodLabel = '',
  lastSyncTime = null,
  isFy25Loading = false,
  canAccessFy25 = true,
}) => {
  const [isExpanded, setIsExpanded] = useState(false); // Collapsed by default on load & refresh
  const [revenueMode, setRevenueMode] = useState('gross'); // 'gross' | 'net'
  const [drilldownKey, setDrilldownKey] = useState(null);
  const [showConfidenceDetails, setShowConfidenceDetails] = useState(false);

  // Skip heavy aggregation while collapsed so initial dashboard load & filter changes stay instant
  const intel = useMemo(
    () => {
      if (!isExpanded) return null;
      return computeExecutiveIntelligence({
        salesData,
        allSalesData,
        returnData,
        cancellationData,
        fy25SalesData,
        goals,
        referenceDate,
        selectedPeriodLabel,
        lastSyncTime,
        isFy25Loading,
        canAccessFy25,
      });
    },
    [isExpanded, salesData, allSalesData, returnData, cancellationData, fy25SalesData, goals, referenceDate, selectedPeriodLabel, lastSyncTime, isFy25Loading, canAccessFy25]
  );

  const activeDrilldown = isExpanded && intel && drilldownKey ? intel.drilldowns?.[drilldownKey] : null;
  const confTone = intel ? (intel.dataConfidence.level === 'High' ? 'teal' : intel.dataConfidence.level === 'Moderate' ? 'amber' : 'red') : 'teal';

  return (
    <section
      className={`dyno2-panel dyno2-accordion ${isExpanded ? 'expanded' : 'collapsed'}`}
      aria-label="DYNO 2.0 Executive Command Centre"
    >
      <button
        type="button"
        className="dyno2-accordion-trigger"
        onClick={() => setIsExpanded((v) => !v)}
        aria-expanded={isExpanded}
        aria-controls="dyno2-executive-accordion-body"
      >
        <div className="dyno2-accordion-heading">
          <div className="dyno2-eyebrow">DYNO 2.0 · Executive Command Centre</div>
          <h3 className="dyno2-title">Executive Performance &amp; Revenue Drivers</h3>
        </div>
        <span
          className="dyno2-accordion-chevron"
          aria-hidden="true"
          title={isExpanded ? 'Collapse Executive Performance & Revenue Drivers' : 'Expand Executive Performance & Revenue Drivers'}
        >
          <ChevronDown
            size={18}
            className={`dyno2-accordion-chevron-icon ${isExpanded ? 'rotated' : ''}`}
          />
        </span>
      </button>

      <div
        id="dyno2-executive-accordion-body"
        className={`dyno2-accordion-body ${isExpanded ? 'open' : ''}`}
        aria-hidden={!isExpanded}
      >
        <div className="dyno2-accordion-inner">
          {intel && (
          <div className="dyno2-accordion-content">
            <div className="dyno2-accordion-toolbar">
              <p className="dyno2-subtitle" style={{ margin: 0 }}>
                Reporting Date: <strong>{intel.referenceDateDisplay}</strong> · Selected Scope: <strong>{intel.selectedPeriodLabel}</strong> · Click any card for reconciled drill-down
              </p>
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
                <button
                  type="button"
                  className={`dyno2-pill ${confTone}`}
                  style={{ cursor: 'pointer', border: 'none' }}
                  onClick={() => setShowConfidenceDetails((v) => !v)}
                  title="Click to view actual data validation checks"
                >
                  <ShieldCheck size={13} /> Data Confidence: {intel.dataConfidence.level} ({intel.dataConfidence.scorePct}%)
                </button>
              </div>
            </div>

      {showConfidenceDetails && (
        <div className="dyno2-box" style={{ marginBottom: '1rem', borderColor: 'rgba(0, 242, 196, 0.35)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
            <h4 style={{ margin: 0 }}>Data Validation Breakdown ({intel.dataConfidence.scorePct}% — {intel.dataConfidence.level})</h4>
            <button type="button" className="dyno2-toggle-btn active" onClick={() => setShowConfidenceDetails(false)}>Close</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.5rem' }}>
            {intel.dataConfidence.checks.map((chk) => (
              <div key={chk.label} style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: '#cbd5e1' }}>
                {chk.passed ? <CheckCircle2 size={14} color="#00f2c4" /> : <AlertCircle size={14} color="#fbbf24" />}
                <span>{chk.label}: <strong>{chk.value}</strong></span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 6 Independent, Crystal-Clear Executive KPI Cards */}
      <div className="dyno2-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        {/* 1. Today Revenue (Daily) */}
        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('today')}>
          <div className="dyno2-kpi-label">Today Revenue (Daily)</div>
          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Calendar size={11} /> {intel.todayVsYesterday.todayLabel}
          </div>
          <div className="dyno2-kpi-value">{fmtINR(intel.todayVsYesterday.todayRevenue)}</div>
          <div className="dyno2-kpi-sub">
            Yesterday ({intel.todayVsYesterday.yesterdayLabel}): <strong>{fmtINR(intel.todayVsYesterday.yesterdayRevenue)}</strong> ·{' '}
            <GrowthBadge pct={intel.todayVsYesterday.revenueDeltaPct} fallback="No prior day" />
          </div>
        </div>

        {/* 2. MTD Revenue (Monthly Cumulative) */}
        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('mtd')}>
          <div className="dyno2-kpi-label">MTD Revenue (Month-to-Date)</div>
          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Calendar size={11} /> {intel.periodComparison.mtdLabel}
          </div>
          <div className="dyno2-kpi-value">{fmtINR(intel.periodComparison.mtdRevenue)}</div>
          <div className="dyno2-kpi-sub">
            Prior MTD: <strong>{fmtINR(intel.periodComparison.prevMtdRevenue)}</strong> ·{' '}
            <GrowthBadge pct={intel.periodComparison.mtdDeltaPct} fallback="No prior MTD" />
          </div>
        </div>

        {/* 3. YTD Revenue (Financial Year Cumulative) */}
        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('ytd')}>
          <div className="dyno2-kpi-label">YTD Revenue ({intel.fyLabel})</div>
          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Calendar size={11} /> {intel.periodComparison.ytdLabel}
          </div>
          <div className="dyno2-kpi-value">{fmtINR(intel.periodComparison.ytdRevenue)}</div>
          <div className="dyno2-kpi-sub">
            <strong>{intel.periodComparison.ytdUnits.toLocaleString('en-IN')}</strong> cumulative units since 01 Apr
          </div>
        </div>

        {/* 4. Gross / Validated Net Revenue (Selected Period) */}
        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('revenue')}>
          <div className="dyno2-kpi-label">
            {revenueMode === 'gross' ? 'Gross Revenue (Selected Period)' : 'Validated Net Revenue (Selected Period)'}
          </div>
          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Calendar size={11} /> {intel.revenueViews.periodLabel}
          </div>
          <div className="dyno2-kpi-value">
            {fmtINR(revenueMode === 'gross' ? intel.revenueViews.grossRevenue : intel.revenueViews.netRevenue)}
          </div>
          <div className="dyno2-kpi-sub">
            Realization: <span className="dyno2-pos">{intel.revenueViews.realizationRate}%</span> ·{' '}
            {(revenueMode === 'gross' ? intel.revenueViews.grossUnits : intel.revenueViews.netUnits).toLocaleString('en-IN')} units
          </div>
        </div>

        {/* 5. Monthly Target Achievement */}
        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('target')}>
          <div className="dyno2-kpi-label">Monthly Target Achievement</div>
          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Calendar size={11} /> {intel.target.monthName} ({intel.target.periodLabel})
          </div>
          <div className="dyno2-kpi-value">{intel.target.achievementPct}%</div>
          <div className="dyno2-kpi-sub">
            MTD {fmtINR(intel.target.achievedRevenue)} / {fmtINR(intel.target.targetRevenue)}
            <div className="dyno2-progress-track">
              <div className="dyno2-progress-fill" style={{ width: `${Math.min(100, intel.target.achievementPct)}%` }} />
            </div>
          </div>
        </div>

        {/* 6. Year-over-Year Growth (Automatic Equivalent Period) */}
        <div className="dyno2-kpi-card clickable" onClick={() => setDrilldownKey('yoy')}>
          <div className="dyno2-kpi-label">Year-over-Year Growth (Equiv. YTD)</div>
          <div style={{ fontSize: '0.72rem', color: '#94a3b8', marginBottom: '0.2rem', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Calendar size={11} /> vs {intel.yoy.periodLabel}
          </div>
          <div className="dyno2-kpi-value">
            {intel.yoy.available && intel.yoy.revenueGrowthPct !== null ? (
              <GrowthBadge pct={intel.yoy.revenueGrowthPct} />
            ) : intel.yoy.isLoading ? (
              <span style={{ fontSize: '1.1rem', color: '#c4b5fd' }}>Syncing FY25…</span>
            ) : !intel.yoy.canAccess ? (
              <span style={{ fontSize: '1.1rem', color: '#94a3b8' }}>Restricted</span>
            ) : (
              <span style={{ fontSize: '1.1rem', color: '#94a3b8' }}>No FY25 Match</span>
            )}
          </div>
          <div className="dyno2-kpi-sub">
            {intel.yoy.available
              ? `FY25 Equiv: ${fmtINR(intel.yoy.fy25Revenue)} (${intel.yoy.fy25Units.toLocaleString('en-IN')} u)`
              : intel.yoy.isLoading
                ? 'Automatically loading historical FY25 comparison…'
                : 'Equivalent prior-year period comparison'}
          </div>
        </div>
      </div>

      {/* Reconciled KPI Drill-Down */}
      {activeDrilldown && (
        <div className="dyno2-box" style={{ marginBottom: '1rem', borderColor: 'rgba(186, 84, 245, 0.45)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.55rem' }}>
            <div>
              <h4 style={{ margin: 0 }}>
                <TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
                Reconciled Drill-Down: {activeDrilldown.title}
              </h4>
              <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: '2px' }}>
                Period: {activeDrilldown.period} · Reconciled Total: <strong style={{ color: '#fff' }}>{fmtINR(activeDrilldown.revenue)}</strong> ({activeDrilldown.units.toLocaleString('en-IN')} units)
              </div>
            </div>
            <button type="button" className="dyno2-toggle-btn active" onClick={() => setDrilldownKey(null)}>
              Close
            </button>
          </div>
          <p style={{ margin: '0 0 0.55rem 0', fontSize: '0.8rem', color: '#cbd5e1' }}>
            Apparel: <strong>{fmtINR(activeDrilldown.divisions.APPAREL.revenue)}</strong> ({activeDrilldown.divisions.APPAREL.units.toLocaleString('en-IN')} u) ·
            Footwear: <strong>{fmtINR(activeDrilldown.divisions.FOOTWEAR.revenue)}</strong> ({activeDrilldown.divisions.FOOTWEAR.units.toLocaleString('en-IN')} u)
            {activeDrilldown.divisions.OTHER.units > 0 && (
              <> · Other: <strong>{fmtINR(activeDrilldown.divisions.OTHER.revenue)}</strong> ({activeDrilldown.divisions.OTHER.units.toLocaleString('en-IN')} u)</>
            )}
          </p>
          <p style={{ margin: '0 0 0.6rem 0', fontSize: '0.78rem', color: '#a5b4fc' }}>
            {activeDrilldown.comparisonNote}
          </p>
          {activeDrilldown.channels.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              {activeDrilldown.channels.slice(0, 8).map((ch) => (
                <span key={ch.name} className="dyno2-pill">
                  {ch.name}: <strong>{fmtINR(ch.revenue)}</strong> ({ch.sharePct}%)
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="dyno2-grid-2">
        <div className="dyno2-box">
          <h4>
            <Target size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
            Marketplace Contribution ({intel.selectedPeriodLabel})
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
              {intel.marketplaceContribution.length === 0 ? (
                <tr><td colSpan="4" style={{ textAlign: 'center', color: '#94a3b8' }}>No sales records for the selected filters.</td></tr>
              ) : (
                intel.marketplaceContribution.slice(0, 6).map((m) => (
                  <tr key={m.name}>
                    <td><strong>{m.name}</strong></td>
                    <td>{fmtINR(m.revenue)}</td>
                    <td>{m.units.toLocaleString('en-IN')}</td>
                    <td className="dyno2-pos">{m.sharePct}%</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="dyno2-box">
          <h4>
            <Layers size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />
            Top Revenue Growth Drivers ({intel.selectedPeriodLabel})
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
              {intel.categoryDrivers.length === 0 ? (
                <tr><td colSpan="4" style={{ textAlign: 'center', color: '#94a3b8' }}>No category records for the selected filters.</td></tr>
              ) : (
                intel.categoryDrivers.slice(0, 6).map((c) => (
                  <tr key={c.name}>
                    <td><strong>{c.name}</strong></td>
                    <td>{fmtINR(c.revenue)}</td>
                    <td>{c.units.toLocaleString('en-IN')}</td>
                    <td>{c.sharePct}%</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
          </div>
          )}
        </div>
      </div>
    </section>
  );
};
