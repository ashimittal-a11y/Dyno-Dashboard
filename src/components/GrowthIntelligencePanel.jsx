import React, { useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Users,
  Globe,
  Lock,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
  AlertTriangle,
  Sparkles,
  Calendar,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { computeGrowthIntelligence } from '../intelligence/growthIntelligenceEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const fmtCr = (v) => {
  const n = Number(v) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
};

const GrowthBadge = ({ pct, fallback = '—' }) => {
  if (pct === null || pct === undefined || Number.isNaN(pct)) {
    return <span style={{ color: '#64748b' }}>{fallback}</span>;
  }
  const isPos = pct >= 0;
  return (
    <span
      className={isPos ? 'dyno2-pos' : 'dyno2-neg'}
      style={{ display: 'inline-flex', alignItems: 'center', gap: '2px', fontWeight: 700 }}
    >
      {isPos ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
      {isPos ? '+' : ''}{pct}%
    </span>
  );
};

export const GrowthIntelligencePanel = ({
  salesData = [],
  allSalesData = null,
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  referenceDate = null,
  selectedPeriodLabel = '',
}) => {
  const growth = useMemo(
    () =>
      computeGrowthIntelligence({
        salesData,
        allSalesData,
        returnData,
        cancellationData,
        fy25SalesData,
        referenceDate,
        selectedPeriodLabel,
      }),
    [salesData, allSalesData, returnData, cancellationData, fy25SalesData, referenceDate, selectedPeriodLabel]
  );

  const { summary, revenueImpact, marketingIntelligence } = growth;

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Performance & Growth Intelligence">
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Stage 6 Performance &amp; Growth Intelligence</div>
          <h3 className="dyno2-title">Marketplace Growth, Category Momentum &amp; Revenue Leakage</h3>
          <p className="dyno2-subtitle">
            Selected Scope: <strong>{growth.selectedPeriodLabel}</strong> · All metrics computed strictly from verified sales, returns, Excel cancellations &amp; FY25 records.
          </p>
        </div>
        <span className="dyno2-pill teal">
          <Calendar size={12} /> {growth.selectedPeriodLabel}
        </span>
      </div>

      {/* Top 5 Verified Growth KPIs */}
      <div className="dyno2-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))' }}>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Selected Period Revenue</div>
          <div className="dyno2-kpi-value">{fmtINR(summary.selectedRevenue)}</div>
          <div className="dyno2-kpi-sub">
            {summary.selectedUnits.toLocaleString('en-IN')} units · ASP <strong>{fmtINR(summary.selectedAsp)}</strong>
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Month-on-Month (MoM) Growth</div>
          <div className="dyno2-kpi-value">
            <GrowthBadge pct={summary.momGrowthPct} fallback="No Prior MTD" />
          </div>
          <div className="dyno2-kpi-sub">
            MTD {fmtINR(summary.mtdRevenue)} vs {fmtINR(summary.prevMtdRevenue)}
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Year-over-Year (YoY) Growth</div>
          <div className="dyno2-kpi-value">
            <GrowthBadge pct={summary.yoyGrowthPct} fallback="Syncing FY25…" />
          </div>
          <div className="dyno2-kpi-sub">
            {summary.fy25YtdRevenue > 0
              ? `FY26 YTD vs FY25 Equiv (${fmtINR(summary.fy25YtdRevenue)})`
              : summary.yoyPeriodLabel}
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Validated Net Revenue</div>
          <div className="dyno2-kpi-value">{fmtINR(revenueImpact.netRevenue)}</div>
          <div className="dyno2-kpi-sub">
            Realization: <span className="dyno2-pos">{revenueImpact.realizationRate}%</span> ({revenueImpact.netUnits.toLocaleString('en-IN')} net u)
          </div>
        </div>

        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Returns &amp; Cancellation Impact</div>
          <div className="dyno2-kpi-value dyno2-neg">−{fmtINR(revenueImpact.totalLeakageRevenue)}</div>
          <div className="dyno2-kpi-sub">
            Ret: {fmtINR(revenueImpact.returnRevenue)} ({revenueImpact.returnRatePct}%) · Canc: {fmtINR(revenueImpact.cancellationRevenue)} ({revenueImpact.cancellationRatePct}%)
          </div>
        </div>
      </div>

      {/* Full Marketplace Performance & Growth Matrix */}
      <div className="dyno2-box" style={{ marginBottom: '1rem' }}>
        <h4>
          <TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />
          Marketplace-Wise Performance, Contribution, ASP &amp; Growth ({growth.selectedPeriodLabel})
        </h4>
        <div style={{ overflowX: 'auto' }}>
          <table className="dyno2-table">
            <thead>
              <tr>
                <th>Marketplace</th>
                <th>Revenue</th>
                <th>Share %</th>
                <th>Units</th>
                <th>ASP</th>
                <th>MoM %</th>
                <th>YoY %</th>
                <th>Return %</th>
              </tr>
            </thead>
            <tbody>
              {marketingIntelligence.marketplaceGrowth.map((m) => (
                <tr key={m.name}>
                  <td><strong>{m.name}</strong></td>
                  <td>{fmtINR(m.revenue)}</td>
                  <td className="dyno2-pos">{m.sharePct}%</td>
                  <td>{m.units.toLocaleString('en-IN')}</td>
                  <td>{fmtINR(m.asp)}</td>
                  <td><GrowthBadge pct={m.momGrowthPct} /></td>
                  <td><GrowthBadge pct={m.yoyGrowthPct} /></td>
                  <td style={{ color: m.returnRatePct >= 20 ? '#fd5d93' : '#cbd5e1' }}>{m.returnRatePct}%</td>
                </tr>
              ))}
              {marketingIntelligence.marketplaceGrowth.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ color: '#94a3b8', textAlign: 'center', padding: '1rem' }}>
                    No marketplace records match the selected date and filter criteria.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Top-Performing vs Declining Marketplaces */}
      <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
        <div className="dyno2-box">
          <h4>
            <TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />
            Top-Performing Marketplaces
          </h4>
          {marketingIntelligence.topPerformingMarketplaces.length === 0 ? (
            <p style={{ color: '#94a3b8', fontSize: '0.8rem', margin: 0 }}>No positive-growth marketplaces in the current comparison window.</p>
          ) : (
            <table className="dyno2-table">
              <thead><tr><th>Marketplace</th><th>Revenue</th><th>ASP</th><th>MoM %</th><th>YoY %</th></tr></thead>
              <tbody>
                {marketingIntelligence.topPerformingMarketplaces.map((m) => (
                  <tr key={m.name}>
                    <td><strong>{m.name}</strong></td>
                    <td>{fmtINR(m.revenue)}</td>
                    <td>{fmtINR(m.asp)}</td>
                    <td><GrowthBadge pct={m.momGrowthPct} /></td>
                    <td><GrowthBadge pct={m.yoyGrowthPct} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="dyno2-box">
          <h4>
            <TrendingDown size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fd5d93' }} />
            Declining Marketplaces (MoM Watchlist)
          </h4>
          {marketingIntelligence.decliningMarketplaces.length === 0 ? (
            <p style={{ color: '#94a3b8', fontSize: '0.8rem', margin: 0 }}>No declining marketplaces detected vs prior MTD.</p>
          ) : (
            <table className="dyno2-table">
              <thead><tr><th>Marketplace</th><th>Curr MTD</th><th>Prior MTD</th><th>MoM %</th><th>Return %</th></tr></thead>
              <tbody>
                {marketingIntelligence.decliningMarketplaces.map((m) => (
                  <tr key={m.name}>
                    <td><strong>{m.name}</strong></td>
                    <td>{fmtINR(m.mtdRevenue)}</td>
                    <td>{fmtINR(m.prevMtdRevenue)}</td>
                    <td><GrowthBadge pct={m.momGrowthPct} /></td>
                    <td>{m.returnRatePct}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Monthly Sales Trend Chart (FY26 vs FY25) + Data-Backed Growth Opportunities */}
      <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
        <div className="dyno2-box">
          <h4>
            <TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
            Monthly Sales Trend (FY 2026-27 vs FY 2025-26)
          </h4>
          {marketingIntelligence.monthlyTrend.length > 0 ? (
            <div style={{ width: '100%', height: '240px' }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={marketingIntelligence.monthlyTrend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={fmtCr} />
                  <Tooltip
                    formatter={(val) => fmtINR(val)}
                    contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px', fontSize: '0.8rem' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                  <Bar dataKey="fy26Revenue" name="FY 26-27 Revenue" fill="#ba54f5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="fy25Revenue" name="FY 25-26 Revenue" fill="#00f2c4" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p style={{ color: '#94a3b8', fontSize: '0.8rem', margin: 0 }}>No monthly trend records available for active filters.</p>
          )}
        </div>

        <div className="dyno2-box">
          <h4>
            <Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />
            Verified Growth Opportunities &amp; Leakage Alerts
          </h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            {marketingIntelligence.growthOpportunities.length === 0 ? (
              <p style={{ color: '#94a3b8', fontSize: '0.8rem', margin: 0 }}>Select a broader date scope to evaluate multi-period opportunities.</p>
            ) : (
              marketingIntelligence.growthOpportunities.map((op, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '0.65rem 0.8rem',
                    borderRadius: '8px',
                    background: op.type === 'recovery' || op.type === 'leakage' ? 'rgba(253, 93, 147, 0.08)' : 'rgba(0, 242, 196, 0.07)',
                    border: op.type === 'recovery' || op.type === 'leakage' ? '1px solid rgba(253, 93, 147, 0.25)' : '1px solid rgba(0, 242, 196, 0.22)',
                  }}
                >
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fff', marginBottom: '2px' }}>{op.title}</div>
                  <div style={{ fontSize: '0.76rem', color: '#cbd5e1', lineHeight: 1.45 }}>{op.detail}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Category-Wise Growth Table */}
      <div className="dyno2-box" style={{ marginBottom: '1rem' }}>
        <h4>
          <Layers size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />
          Category-Wise Revenue, Contribution, ASP &amp; Growth ({growth.selectedPeriodLabel})
        </h4>
        <div style={{ overflowX: 'auto' }}>
          <table className="dyno2-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Revenue</th>
                <th>Share %</th>
                <th>Units</th>
                <th>ASP</th>
                <th>MoM %</th>
                <th>YoY %</th>
              </tr>
            </thead>
            <tbody>
              {marketingIntelligence.categoryGrowth.map((c) => (
                <tr key={c.name}>
                  <td><strong>{c.name}</strong></td>
                  <td>{fmtINR(c.revenue)}</td>
                  <td className="dyno2-pos">{c.sharePct}%</td>
                  <td>{c.units.toLocaleString('en-IN')}</td>
                  <td>{fmtINR(c.asp)}</td>
                  <td><GrowthBadge pct={c.momGrowthPct} /></td>
                  <td><GrowthBadge pct={c.yoyGrowthPct} /></td>
                </tr>
              ))}
              {marketingIntelligence.categoryGrowth.length === 0 && (
                <tr><td colSpan={7} style={{ color: '#94a3b8', textAlign: 'center' }}>No category records match the active filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Transparent External Integration Readiness (Zero Fabricated Metrics) */}
      <div className="dyno2-box" style={{ borderColor: 'rgba(251, 191, 36, 0.25)' }}>
        <h4>
          <AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fbbf24' }} />
          External Integrations Pending (Not Fabricated)
        </h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '0.75rem', fontSize: '0.77rem', color: '#cbd5e1', lineHeight: 1.5 }}>
          <div>
            <strong style={{ color: '#fde68a' }}>ROAS, CAC &amp; Creative Performance:</strong>{' '}
            {marketingIntelligence.roas.status}
          </div>
          <div>
            <strong style={{ color: '#fde68a' }}><Users size={12} style={{ verticalAlign: '-2px', marginRight: '3px' }} />Customer Retention &amp; CLV:</strong>{' '}
            {growth.customerIntelligence.available
              ? `${growth.customerIntelligence.uniqueCustomerCount} anonymized customers · Repeat Rate ${growth.customerIntelligence.repeatPurchaseRatePct}%`
              : growth.customerIntelligence.status}
          </div>
          <div>
            <strong style={{ color: '#fde68a' }}><Globe size={12} style={{ verticalAlign: '-2px', marginRight: '3px' }} />Competitor Intelligence:</strong>{' '}
            <span className="dyno2-pill" style={{ marginLeft: '2px' }}><Lock size={10} /> Manual / Authorized Feeds Only</span>{' '}
            Zero scraping. Connect authorized price/assortment uploads or licensed feeds.
          </div>
        </div>
      </div>
    </section>
  );
};
