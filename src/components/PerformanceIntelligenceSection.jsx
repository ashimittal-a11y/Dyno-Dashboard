import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  ShieldAlert,
  Sparkles,
  Target,
  Activity,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Compass,
  Link2,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  BarChart,
  Cell,
} from 'recharts';
import { computePerformanceIntelligence } from '../intelligence/performanceIntelligenceEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const fmtCr = (v) => {
  const n = Number(v) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
};

const DeltaBadge = ({ pct, fallback = '—' }) => {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return <span style={{ color: '#64748b' }}>{fallback}</span>;
  }
  const pos = pct >= 0;
  return (
    <span className={pos ? 'dyno2-pos' : 'dyno2-neg'} style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', fontWeight: 700 }}>
      {pos ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {pos ? '+' : ''}{pct}%
    </span>
  );
};

const TABS = [
  { key: 'overview', label: 'Executive Synthesis', icon: Sparkles },
  { key: 'growth', label: 'Growth & Momentum', icon: TrendingUp },
  { key: 'forecast', label: 'Predictive Forecast', icon: Activity },
  { key: 'risks', label: 'Risk Radar', icon: ShieldAlert },
  { key: 'opportunities', label: 'Growth Opportunities', icon: Compass },
];

export const PerformanceIntelligenceSection = ({
  salesData = [],
  allSalesData = null,
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  goals = {},
  referenceDate = null,
  selectedPeriodLabel = '',
}) => {
  const [activeTab, setActiveTab] = useState('overview');

  const intel = useMemo(
    () =>
      computePerformanceIntelligence({
        salesData,
        allSalesData,
        returnData,
        cancellationData,
        fy25SalesData,
        goals,
        referenceDate,
        selectedPeriodLabel,
      }),
    [salesData, allSalesData, returnData, cancellationData, fy25SalesData, goals, referenceDate, selectedPeriodLabel]
  );

  const { growth, predictive, risks, opportunities, automatedInsights, marketingReadiness } = intel;
  const riskTone = risks.dependencyRiskLevel === 'High' ? 'red' : risks.dependencyRiskLevel === 'Moderate' ? 'amber' : 'teal';

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Performance Intelligence Decision Cockpit">
      {/* Header */}
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Decision Intelligence Cockpit</div>
          <h3 className="dyno2-title">Performance Intelligence — Growth, Forecast, Risk &amp; Opportunity Engine</h3>
          <p className="dyno2-subtitle">
            Reference Date: <strong>{intel.referenceDateDisplay}</strong> · Selected Scope: <strong>{intel.selectedPeriodLabel}</strong> · Historical actuals are strictly separated from model forecasts.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <span className="dyno2-pill teal"><Calendar size={12} /> {intel.selectedPeriodLabel}</span>
          <span className={`dyno2-pill ${riskTone}`}>
            <ShieldAlert size={12} /> Channel Risk: {risks.dependencyRiskLevel} ({risks.top1Share}%)
          </span>
        </div>
      </div>

      {/* Focused Sub-Navigation Tabs */}
      <div className="dyno2-toggle-group" style={{ marginBottom: '1.1rem', flexWrap: 'wrap' }}>
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              className={`dyno2-toggle-btn ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => setActiveTab(t.key)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
            >
              <Icon size={13} />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Top Decision KPI Strip (Always Visible) */}
      <div className="dyno2-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))' }}>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Growth Velocity (WoW / MoM)</div>
          <div className="dyno2-kpi-value">
            <DeltaBadge pct={growth.momGrowthPct} fallback="—" />
          </div>
          <div className="dyno2-kpi-sub">
            WoW (7d): <DeltaBadge pct={growth.wowGrowthPct} /> · YoY: <DeltaBadge pct={growth.yoyGrowthPct} fallback="Syncing…" />
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">
            Month-End Projection <span className="dyno2-pill" style={{ marginLeft: '4px', fontSize: '0.62rem' }}>FORECAST</span>
          </div>
          <div className="dyno2-kpi-value">{fmtINR(predictive.monthEnd.projectedRevenue)}</div>
          <div className="dyno2-kpi-sub">
            {predictive.monthEnd.projectedTargetAchievementPct !== null
              ? `${predictive.monthEnd.projectedTargetAchievementPct}% of ${predictive.monthEnd.monthName} Target (${predictive.monthEnd.remainingDays}d left)`
              : `${predictive.monthEnd.projectedUnits.toLocaleString('en-IN')} projected units`}
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">
            30-Day Revenue Forecast <span className="dyno2-pill" style={{ marginLeft: '4px', fontSize: '0.62rem' }}>FORECAST</span>
          </div>
          <div className="dyno2-kpi-value">{fmtINR(predictive.forecast30d.projectedRevenue)}</div>
          <div className="dyno2-kpi-sub">
            ~{predictive.forecast30d.expectedUnits.toLocaleString('en-IN')} units · Trajectory: <strong>{predictive.trajectoryStatus}</strong>
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Revenue Leakage Risk (Actual)</div>
          <div className="dyno2-kpi-value dyno2-neg">{risks.leakage.totalLeakagePct}%</div>
          <div className="dyno2-kpi-sub">
            −{fmtINR(risks.leakage.totalLeakageRevenue)} · Net Realization: <span className="dyno2-pos">{risks.leakage.realizationRate}%</span>
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Actionable Opportunities</div>
          <div className="dyno2-kpi-value" style={{ color: '#00f2c4' }}>
            {opportunities.highPotentialMarketplaces.length + opportunities.crossMarketplaceSkus.length}
          </div>
          <div className="dyno2-kpi-sub">
            {opportunities.highPotentialMarketplaces.length} scaling channels · {opportunities.crossMarketplaceSkus.length} cross-list SKUs
          </div>
        </div>
      </div>

      {/* ==================== TAB 1: EXECUTIVE SYNTHESIS ==================== */}
      {activeTab === 'overview' && (
        <>
          {/* Automated Business Insights */}
          <div className="dyno2-box" style={{ marginBottom: '1rem' }}>
            <h4>
              <Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
              Automated Executive Decisions &amp; Contributing Factors
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '0.75rem' }}>
              {automatedInsights.map((ins, i) => {
                const borderCol =
                  ins.severity === 'critical'
                    ? 'rgba(253, 93, 147, 0.4)'
                    : ins.severity === 'warning'
                      ? 'rgba(251, 191, 36, 0.35)'
                      : ins.severity === 'opportunity'
                        ? 'rgba(186, 84, 245, 0.4)'
                        : 'rgba(0, 242, 196, 0.35)';
                return (
                  <div
                    key={i}
                    style={{
                      padding: '0.85rem',
                      borderRadius: '10px',
                      background: 'rgba(255,255,255,0.025)',
                      border: `1px solid ${borderCol}`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.68rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#c4b5fd' }}>
                        {ins.category}
                      </span>
                      {ins.severity === 'positive' ? <CheckCircle2 size={14} color="#00f2c4" /> : <AlertTriangle size={14} color={ins.severity === 'critical' ? '#fd5d93' : '#fbbf24'} />}
                    </div>
                    <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#fff' }}>{ins.headline}</div>
                    <div style={{ fontSize: '0.76rem', color: '#a5b4fc', fontWeight: 600 }}>{ins.figures}</div>
                    <div style={{ fontSize: '0.76rem', color: '#94a3b8', lineHeight: 1.45 }}>{ins.factors}</div>
                    <div style={{ fontSize: '0.78rem', color: '#e2e8f0', marginTop: '0.2rem', paddingTop: '0.35rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                      <strong>Action:</strong> {ins.recommendation}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Forecast Trajectory + Top Risk & Opportunity Summary */}
          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4>
                <Activity size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />
                Historical Actuals vs 3-Month Forecast Trajectory
              </h4>
              <div style={{ width: '100%', height: '240px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={predictive.forecastChartSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={fmtCr} />
                    <Tooltip
                      formatter={(val) => (val ? fmtINR(val) : '—')}
                      contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px', fontSize: '0.8rem' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                    <Bar dataKey="actualRevenue" name="Historical Actual" fill="#ba54f5" radius={[4, 4, 0, 0]} />
                    <Line type="monotone" dataKey="forecastRevenue" name="Model Projection (Forecast)" stroke="#00f2c4" strokeWidth={2.5} strokeDasharray="5 4" dot={{ r: 4, fill: '#00f2c4' }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="dyno2-box">
              <h4>
                <Target size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
                Marketplace Growth Momentum Ranking
              </h4>
              <table className="dyno2-table">
                <thead>
                  <tr><th>#</th><th>Marketplace</th><th>Share %</th><th>WoW %</th><th>MoM %</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {growth.marketplaceRanking.slice(0, 6).map((m) => (
                    <tr key={m.name}>
                      <td><strong>#{m.rank}</strong></td>
                      <td><strong>{m.name}</strong></td>
                      <td>{m.sharePct}%</td>
                      <td><DeltaBadge pct={m.wowGrowthPct} /></td>
                      <td><DeltaBadge pct={m.momGrowthPct} /></td>
                      <td>
                        <span className={`dyno2-pill ${m.trajectory === 'Accelerating' ? 'teal' : m.trajectory === 'Declining' ? 'red' : ''}`}>
                          {m.trajectory}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB 2: GROWTH & MOMENTUM ==================== */}
      {activeTab === 'growth' && (
        <>
          <div className="dyno2-box" style={{ marginBottom: '1rem' }}>
            <h4><TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Marketplace Growth Ranking (Momentum-Ordered)</h4>
            <div style={{ overflowX: 'auto' }}>
              <table className="dyno2-table">
                <thead>
                  <tr><th>Rank</th><th>Marketplace</th><th>Selected Rev</th><th>Share %</th><th>ASP</th><th>WoW %</th><th>MoM %</th><th>YoY %</th><th>Trajectory</th></tr>
                </thead>
                <tbody>
                  {growth.marketplaceRanking.map((m) => (
                    <tr key={m.name}>
                      <td><strong>#{m.rank}</strong></td>
                      <td><strong>{m.name}</strong></td>
                      <td>{fmtINR(m.revenue)}</td>
                      <td>{m.sharePct}%</td>
                      <td>{fmtINR(m.asp)}</td>
                      <td><DeltaBadge pct={m.wowGrowthPct} /></td>
                      <td><DeltaBadge pct={m.momGrowthPct} /></td>
                      <td><DeltaBadge pct={m.yoyGrowthPct} /></td>
                      <td><span className={`dyno2-pill ${m.trajectory === 'Accelerating' ? 'teal' : m.trajectory === 'Declining' ? 'red' : ''}`}>{m.trajectory}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4><Layers size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Division Growth Analysis (MTD vs Prior MTD)</h4>
              <table className="dyno2-table">
                <thead><tr><th>Division</th><th>MTD Revenue</th><th>Share %</th><th>Prior MTD</th><th>MoM %</th></tr></thead>
                <tbody>
                  {growth.divisionGrowth.map((d) => (
                    <tr key={d.division}>
                      <td><strong>{d.division}</strong></td>
                      <td>{fmtINR(d.mtdRevenue)}</td>
                      <td>{d.sharePct}%</td>
                      <td>{fmtINR(d.prevMtdRevenue)}</td>
                      <td><DeltaBadge pct={d.momGrowthPct} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="dyno2-box">
              <h4><Layers size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Category Growth Analysis</h4>
              <table className="dyno2-table">
                <thead><tr><th>Category</th><th>Revenue</th><th>Share %</th><th>MoM %</th><th>YoY %</th></tr></thead>
                <tbody>
                  {growth.categoryAnalysis.slice(0, 7).map((c) => (
                    <tr key={c.name}>
                      <td><strong>{c.name}</strong></td>
                      <td>{fmtINR(c.revenue)}</td>
                      <td>{c.sharePct}%</td>
                      <td><DeltaBadge pct={c.momGrowthPct} /></td>
                      <td><DeltaBadge pct={c.yoyGrowthPct} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4><TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Fastest Growing Products (14d vs Prior 14d)</h4>
              <table className="dyno2-table">
                <thead><tr><th>SKU</th><th>Category</th><th>Recent 14d</th><th>Prior 14d</th><th>Δ Rev</th></tr></thead>
                <tbody>
                  {growth.growingProducts.map((p) => (
                    <tr key={p.sku}>
                      <td><strong>{p.sku}</strong></td>
                      <td>{p.category}</td>
                      <td>{fmtINR(p.recent14Rev)} ({p.recent14Units}u)</td>
                      <td>{fmtINR(p.prior14Rev)} ({p.prior14Units}u)</td>
                      <td className="dyno2-pos">+{fmtINR(p.deltaRev)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="dyno2-box">
              <h4><TrendingDown size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fd5d93' }} />Declining Products Watchlist (14d vs Prior 14d)</h4>
              <table className="dyno2-table">
                <thead><tr><th>SKU</th><th>Category</th><th>Recent 14d</th><th>Prior 14d</th><th>Δ Rev</th></tr></thead>
                <tbody>
                  {growth.decliningProducts.map((p) => (
                    <tr key={p.sku}>
                      <td><strong>{p.sku}</strong></td>
                      <td>{p.category}</td>
                      <td>{fmtINR(p.recent14Rev)} ({p.recent14Units}u)</td>
                      <td>{fmtINR(p.prior14Rev)} ({p.prior14Units}u)</td>
                      <td className="dyno2-neg">−{fmtINR(Math.abs(p.deltaRev))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB 3: PREDICTIVE FORECAST ==================== */}
      {activeTab === 'forecast' && (
        <>
          <div className="dyno2-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', marginBottom: '1rem' }}>
            {[predictive.forecast30d, predictive.forecast60d, predictive.forecast90d].map((fc) => (
              <div key={fc.days} className="dyno2-kpi-card" style={{ borderColor: 'rgba(0, 242, 196, 0.25)' }}>
                <div className="dyno2-kpi-label">
                  Next {fc.days}-Day Forecast <span className="dyno2-pill teal" style={{ marginLeft: '4px', fontSize: '0.62rem' }}>MODEL</span>
                </div>
                <div className="dyno2-kpi-value">{fmtINR(fc.projectedRevenue)}</div>
                <div className="dyno2-kpi-sub">
                  Expected: <strong>{fc.expectedUnits.toLocaleString('en-IN')}</strong> units · Range: {fmtCr(fc.lowRevenue)} – {fmtCr(fc.highRevenue)} (±{predictive.confidenceBandPct}%)
                </div>
              </div>
            ))}
          </div>

          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4>
                <Activity size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />
                Actual Monthly Revenue vs Projected Next 3 Months
              </h4>
              <div style={{ width: '100%', height: '250px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={predictive.forecastChartSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={fmtCr} />
                    <Tooltip
                      formatter={(val) => (val ? fmtINR(val) : '—')}
                      contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px', fontSize: '0.8rem' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                    <Bar dataKey="actualRevenue" name="Historical Actual" fill="#ba54f5" radius={[4, 4, 0, 0]} />
                    <Line type="monotone" dataKey="forecastRevenue" name="Projected Forecast" stroke="#00f2c4" strokeWidth={2.5} strokeDasharray="5 4" dot={{ r: 4, fill: '#00f2c4' }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <p style={{ fontSize: '0.73rem', color: '#94a3b8', margin: '0.5rem 0 0 0' }}>
                Methodology: Weighted trailing daily run rate ({fmtINR(predictive.weightedDailyRev)}/day: 65% 14d + 35% 45d) adjusted by historical FY25/FY26 monthly seasonality.
              </p>
            </div>

            <div className="dyno2-box">
              <h4>
                <Calendar size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
                Seasonal Demand Index (1.00 = Yearly Average)
              </h4>
              <div style={{ width: '100%', height: '250px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={predictive.seasonalDemand} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} domain={[0, 'auto']} />
                    <Tooltip
                      formatter={(val) => [`${val}x`, 'Seasonal Index']}
                      contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px', fontSize: '0.8rem' }}
                    />
                    <Bar dataKey="seasonalIndex" radius={[4, 4, 0, 0]}>
                      {predictive.seasonalDemand.map((entry, idx) => (
                        <Cell
                          key={idx}
                          fill={entry.seasonalIndex >= 1.15 ? '#00f2c4' : entry.seasonalIndex <= 0.85 ? '#fd5d93' : '#ba54f5'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB 4: RISK RADAR ==================== */}
      {activeTab === 'risks' && (
        <>
          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4><ShieldAlert size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fd5d93' }} />Marketplace Dependency &amp; Concentration Risk</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.82rem', color: '#cbd5e1' }}>
                <div>
                  Top Channel: <strong>{risks.topChannelName}</strong> ({risks.top1Share}% of selected revenue) · Top-2 Combined: <strong>{risks.top2Share}%</strong>
                </div>
                <div>
                  Concentration Index (HHI): <strong>{risks.hhi}</strong> · Risk Rating:{' '}
                  <span className={`dyno2-pill ${riskTone}`}>{risks.dependencyRiskLevel}</span>
                </div>
                <div className="dyno2-progress-track" style={{ height: '8px' }}>
                  <div
                    className="dyno2-progress-fill"
                    style={{
                      width: `${Math.min(100, risks.top1Share)}%`,
                      background: risks.dependencyRiskLevel === 'High' ? '#fd5d93' : '#ba54f5',
                    }}
                  />
                </div>
                <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                  Single-channel share above 50% creates high platform dependency risk; diversify via secondary channels &amp; D2C.
                </div>
              </div>
            </div>

            <div className="dyno2-box">
              <h4><AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fbbf24' }} />Gross-to-Net Revenue Leakage Analysis</h4>
              <table className="dyno2-table">
                <tbody>
                  <tr><td>Gross Revenue (Selected Scope)</td><td style={{ textAlign: 'right' }}><strong>{fmtINR(risks.leakage.grossRevenue)}</strong></td></tr>
                  <tr><td>Return Impact ({risks.portfolioReturnPct}%)</td><td style={{ textAlign: 'right' }} className="dyno2-neg">−{fmtINR(risks.leakage.returnRevenue)}</td></tr>
                  <tr><td>Validated Excel Cancellations ({risks.portfolioCancPct}%)</td><td style={{ textAlign: 'right' }} className="dyno2-neg">−{fmtINR(risks.leakage.cancellationRevenue)}</td></tr>
                  <tr><td><strong>Validated Net Revenue ({risks.leakage.realizationRate}% Realization)</strong></td><td style={{ textAlign: 'right' }} className="dyno2-pos"><strong>{fmtINR(risks.leakage.netRevenue)}</strong></td></tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4><AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fd5d93' }} />Abnormal Return Rate &amp; Declining Channel Flags</h4>
              <table className="dyno2-table">
                <thead><tr><th>Marketplace</th><th>MoM %</th><th>WoW %</th><th>Return %</th><th>Flag</th></tr></thead>
                <tbody>
                  {[...new Map([...risks.decliningChannels, ...risks.abnormalReturnChannels].map((m) => [m.name, m])).values()].map((m) => (
                    <tr key={m.name}>
                      <td><strong>{m.name}</strong></td>
                      <td><DeltaBadge pct={m.momGrowthPct} /></td>
                      <td><DeltaBadge pct={m.wowGrowthPct} /></td>
                      <td style={{ color: m.returnRatePct >= 25 ? '#fd5d93' : '#cbd5e1' }}>{m.returnRatePct}%</td>
                      <td>
                        <span className="dyno2-pill red">
                          {m.returnRatePct >= 25 ? 'High Returns' : 'Sales Decline'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {risks.decliningChannels.length === 0 && risks.abnormalReturnChannels.length === 0 && (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: '#00f2c4' }}>No abnormal channel risks flagged in current scope.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="dyno2-box">
              <h4><TrendingDown size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fd5d93' }} />Underperforming Categories</h4>
              <table className="dyno2-table">
                <thead><tr><th>Category</th><th>Revenue</th><th>MoM %</th><th>Return %</th></tr></thead>
                <tbody>
                  {risks.underperformingCategories.map((c) => (
                    <tr key={c.name}>
                      <td><strong>{c.name}</strong></td>
                      <td>{fmtINR(c.revenue)}</td>
                      <td><DeltaBadge pct={c.momGrowthPct} /></td>
                      <td style={{ color: c.returnRatePct >= 25 ? '#fd5d93' : '#cbd5e1' }}>{c.returnRatePct}%</td>
                    </tr>
                  ))}
                  {risks.underperformingCategories.length === 0 && (
                    <tr><td colSpan={4} style={{ textAlign: 'center', color: '#00f2c4' }}>No underperforming categories flagged.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB 5: GROWTH OPPORTUNITIES ==================== */}
      {activeTab === 'opportunities' && (
        <>
          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4><Compass size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />High-Potential Marketplaces (Scaling Headroom)</h4>
              <table className="dyno2-table">
                <thead><tr><th>Marketplace</th><th>Share %</th><th>ASP</th><th>MoM %</th><th>YoY %</th></tr></thead>
                <tbody>
                  {opportunities.highPotentialMarketplaces.map((m) => (
                    <tr key={m.name}>
                      <td><strong>{m.name}</strong></td>
                      <td>{m.sharePct}%</td>
                      <td>{fmtINR(m.asp)}</td>
                      <td><DeltaBadge pct={m.momGrowthPct} /></td>
                      <td><DeltaBadge pct={m.yoyGrowthPct} /></td>
                    </tr>
                  ))}
                  {opportunities.highPotentialMarketplaces.length === 0 && (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8' }}>No secondary channels with positive momentum in current scope.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="dyno2-box">
              <h4><Layers size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Underexplored High-ASP Categories (&lt;10% Share)</h4>
              <table className="dyno2-table">
                <thead><tr><th>Category</th><th>ASP</th><th>Share %</th><th>Revenue</th><th>MoM %</th></tr></thead>
                <tbody>
                  {opportunities.underexploredCategories.map((c) => (
                    <tr key={c.name}>
                      <td><strong>{c.name}</strong></td>
                      <td className="dyno2-pos">{fmtINR(c.asp)}</td>
                      <td>{c.sharePct}%</td>
                      <td>{fmtINR(c.revenue)}</td>
                      <td><DeltaBadge pct={c.momGrowthPct} /></td>
                    </tr>
                  ))}
                  {opportunities.underexploredCategories.length === 0 && (
                    <tr><td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8' }}>No underexplored high-ASP categories matched current filters.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="dyno2-box" style={{ marginBottom: '1rem' }}>
            <h4><Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Cross-Marketplace SKU Expansion Opportunities (Single-Channel Bestsellers)</h4>
            <table className="dyno2-table">
              <thead><tr><th>SKU</th><th>Category</th><th>Exclusive Channel</th><th>Units Sold</th><th>Revenue</th><th>Expansion Action</th></tr></thead>
              <tbody>
                {opportunities.crossMarketplaceSkus.map((s) => (
                  <tr key={s.sku}>
                    <td><strong>{s.sku}</strong></td>
                    <td>{s.category}</td>
                    <td><span className="dyno2-pill">{s.primaryChannel}</span></td>
                    <td>{s.totalUnits.toLocaleString('en-IN')}</td>
                    <td>{fmtINR(s.totalRev)}</td>
                    <td style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>{s.opportunityNote}</td>
                  </tr>
                ))}
                {opportunities.crossMarketplaceSkus.length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: 'center', color: '#94a3b8' }}>Top-selling SKUs are already distributed across multiple marketplaces.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Compact Marketing & Customer Intelligence Readiness Strip (No empty boxes / zero fabricated metrics) */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          padding: '0.7rem 0.9rem',
          borderRadius: '10px',
          background: 'rgba(255, 255, 255, 0.02)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          fontSize: '0.76rem',
          color: '#94a3b8',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <Link2 size={13} color="#ba54f5" />
          <span>
            <strong style={{ color: '#e2e8f0' }}>Marketing &amp; Ad Attribution (ROAS/CAC):</strong> {marketingReadiness.adNote}
          </span>
        </div>
        <div>
          <strong style={{ color: '#e2e8f0' }}>Customer Retention &amp; CLV:</strong>{' '}
          {marketingReadiness.customerDataAvailable
            ? `${marketingReadiness.uniqueCustomers.toLocaleString('en-IN')} anonymized customers · Repeat Rate ${marketingReadiness.repeatRatePct}%`
            : marketingReadiness.customerNote}
        </div>
      </div>
    </section>
  );
};

export default PerformanceIntelligenceSection;
