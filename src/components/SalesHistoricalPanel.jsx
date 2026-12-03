import React, { useMemo } from 'react';
import { TrendingUp, AlertCircle } from 'lucide-react';
import { computeSalesHistoricalIntelligence } from '../analytics/salesHistoricalEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

export const SalesHistoricalPanel = ({ salesData = [], fy25SalesData = [], fy25ReturnData = [] }) => {
  const intel = useMemo(
    () => computeSalesHistoricalIntelligence({ salesData, fy25SalesData, fy25ReturnData }),
    [salesData, fy25SalesData, fy25ReturnData]
  );

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Sales & Historical Intelligence">
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Stage 8 Sales &amp; Historical Intelligence</div>
          <h3 className="dyno2-title">WoW / MoM / YoY Momentum, ASP Trends &amp; Emerging Bestsellers</h3>
          <p className="dyno2-subtitle">Equivalent-period historical analysis with 7-day moving averages and SKU momentum tracking.</p>
        </div>
        <span className={`dyno2-pill ${intel.yoy.historicalReturnsAvailable ? 'teal' : 'amber'}`}>
          <AlertCircle size={12} /> {intel.yoy.historicalReturnsLabel}
        </span>
      </div>

      <div className="dyno2-kpi-grid">
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Week-over-Week (WoW)</div>
          <div className="dyno2-kpi-value">
            {intel.wowGrowthPct !== null ? (
              <span className={intel.wowGrowthPct >= 0 ? 'dyno2-pos' : 'dyno2-neg'}>
                {intel.wowGrowthPct >= 0 ? '+' : ''}{intel.wowGrowthPct}%
              </span>
            ) : 'Insufficient Days'}
          </div>
          <div className="dyno2-kpi-sub">Last 7d vs prior 7d moving window</div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Month-over-Month (MoM)</div>
          <div className="dyno2-kpi-value">
            {intel.momGrowthPct !== null ? (
              <span className={intel.momGrowthPct >= 0 ? 'dyno2-pos' : 'dyno2-neg'}>
                {intel.momGrowthPct >= 0 ? '+' : ''}{intel.momGrowthPct}%
              </span>
            ) : 'Single Month Selected'}
          </div>
          <div className="dyno2-kpi-sub">Latest month vs immediately preceding month</div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Equivalent-Period YoY (FY25 vs FY26)</div>
          <div className="dyno2-kpi-value">
            {intel.yoy.available && intel.yoy.yoyGrowthPct !== null
              ? `${intel.yoy.yoyGrowthPct >= 0 ? '+' : ''}${intel.yoy.yoyGrowthPct}%`
              : 'Load FY25 Data'}
          </div>
          <div className="dyno2-kpi-sub">
            {intel.yoy.available ? `FY25 Equiv: ${fmtINR(intel.yoy.fy25EquivalentRevenue)}` : 'Matched strictly on equivalent months'}
          </div>
        </div>
      </div>

      <div className="dyno2-grid-2">
        <div className="dyno2-box">
          <h4><TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Emerging Bestsellers (Accelerating SKUs)</h4>
          <table className="dyno2-table">
            <thead><tr><th>SKU</th><th>1st Half</th><th>2nd Half</th><th>Unit Gain</th><th>Revenue</th></tr></thead>
            <tbody>
              {intel.emergingBestsellers.slice(0, 6).map((s) => (
                <tr key={s.sku}><td><strong>{s.sku}</strong></td><td>{s.firstHalfUnits}</td><td>{s.secondHalfUnits}</td><td className="dyno2-pos">+{s.deltaUnits}</td><td>{fmtINR(s.revenue)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="dyno2-box">
          <h4>Underperforming Products (Slowing Momentum)</h4>
          <table className="dyno2-table">
            <thead><tr><th>SKU</th><th>1st Half</th><th>2nd Half</th><th>Unit Drop</th><th>Revenue</th></tr></thead>
            <tbody>
              {intel.underperformingProducts.slice(0, 6).map((s) => (
                <tr key={s.sku}><td><strong>{s.sku}</strong></td><td>{s.firstHalfUnits}</td><td>{s.secondHalfUnits}</td><td className="dyno2-neg">{s.deltaUnits}</td><td>{fmtINR(s.revenue)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
