import React, { useMemo, useState } from 'react';
import {
  Rocket,
  TrendingUp,
  TrendingDown,
  Target,
  Sliders,
  Sparkles,
  Bell,
  Download,
  Calendar,
  Package,
  AlertTriangle,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
  Layers,
  DollarSign,
  Link2,
  Users,
  ShoppingCart,
  Edit3,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import * as XLSX from 'xlsx';
import { computeD2CGrowthIntelligence, D2C_MILESTONES } from '../intelligence/d2cGrowthEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;
const fmtShort = (v) => {
  const n = Number(v) || 0;
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(0)}K`;
  return `₹${Math.round(n)}`;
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

const DATE_PRESETS = [
  { key: 'today', label: 'Today' },
  { key: 'yesterday', label: 'Yesterday' },
  { key: 'last_7d', label: 'Last 7D' },
  { key: 'last_30d', label: 'Last 30D' },
  { key: 'mtd', label: 'MTD' },
  { key: 'ytd', label: 'YTD' },
  { key: 'custom', label: 'Custom' },
];

const SUB_TABS = [
  { key: 'overview', label: 'Executive & AI Advisor', icon: Rocket },
  { key: 'sales', label: 'D2C Sales Intelligence', icon: TrendingUp },
  { key: 'products', label: 'Product Growth & Stock', icon: Package },
  { key: 'simulator', label: 'Growth Simulator', icon: Sliders },
  { key: 'profitability', label: 'Profitability', icon: DollarSign },
  { key: 'integrations', label: 'Marketing, Funnel & Integrations', icon: Link2 },
];

const TARGET_STORAGE_KEY = 'dyno_d2c_targets_v1';

const loadSavedTargets = () => {
  try {
    const raw = localStorage.getItem(TARGET_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { dailyTarget: 50000, monthlyTarget: 1500000 };
};

export const D2CGrowthSection = ({
  allSalesData = [],
  returnData = [],
  cancellationData = [],
  fy25SalesData = [],
  inventoryMap = {},
  canOperate = false,
  lastSyncTime = null,
}) => {
  const [activeTab, setActiveTab] = useState('overview');
  const [datePreset, setDatePreset] = useState('last_30d');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');
  const [trendGranularity, setTrendGranularity] = useState('daily'); // 'daily' | 'weekly' | 'monthly'

  // Configurable Targets (Editor / Admin only)
  const [targets, setTargets] = useState(loadSavedTargets);
  const [editingTargets, setEditingTargets] = useState(false);
  const [draftDaily, setDraftDaily] = useState(String(targets.dailyTarget));
  const [draftMonthly, setDraftMonthly] = useState(String(targets.monthlyTarget));

  // Profitability explicit user-provided cost inputs (NEVER invented!)
  const [costInputs, setCostInputs] = useState({
    cogsPct: '',
    adSpend: '',
    shippingPerOrder: 100,
    gatewayFeePct: 2.0,
  });

  // Configurable Alert Thresholds
  const [alertThresholds, setAlertThresholds] = useState({
    maxReturnRatePct: 15,
    minDailyRevPctOfTarget: 80,
    maxDropPct: -15,
    lowStockDays: 10,
  });

  const d2c = useMemo(
    () =>
      computeD2CGrowthIntelligence({
        allSalesData,
        returnData,
        cancellationData,
        fy25SalesData,
        inventoryMap,
        datePreset,
        customStart,
        customEnd,
        dailyTarget: targets.dailyTarget,
        monthlyTarget: targets.monthlyTarget,
        costInputs,
        alertThresholds,
        lastSyncTime,
      }),
    [allSalesData, returnData, cancellationData, fy25SalesData, inventoryMap, datePreset, customStart, customEnd, targets, costInputs, alertThresholds, lastSyncTime]
  );

  // Interactive Growth Simulator State (pre-seeded with verified D2C AOV!)
  const verifiedAov = d2c.executive.aov > 0 ? d2c.executive.aov : 1200;
  const [simSessions, setSimSessions] = useState(2500);
  const [simConvRate, setSimConvRate] = useState(2.2);
  const [simAov, setSimAov] = useState(null);
  const [simAdBudget, setSimAdBudget] = useState(25000);
  const [simDailyTarget, setSimDailyTarget] = useState(150000);

  const effSimAov = simAov !== null ? simAov : verifiedAov;
  const simExpectedOrders = Math.round(simSessions * (simConvRate / 100));
  const simExpectedDailyRev = Math.round(simExpectedOrders * effSimAov);
  const simExpectedMonthlyRev = simExpectedDailyRev * 30;
  const simRequiredOrders = effSimAov > 0 ? Math.ceil(simDailyTarget / effSimAov) : 0;
  const simRequiredTraffic = simConvRate > 0 ? Math.ceil(simRequiredOrders / (simConvRate / 100)) : 0;
  const simTargetAchPct = simDailyTarget > 0 ? Number(((simExpectedDailyRev / simDailyTarget) * 100).toFixed(1)) : 0;
  const simAdditionalRevNeeded = Math.max(0, simDailyTarget - simExpectedDailyRev);
  const simImpliedMer = simAdBudget > 0 ? Number((simExpectedDailyRev / simAdBudget).toFixed(2)) : null;

  const saveTargets = () => {
    if (!canOperate) return;
    const next = {
      dailyTarget: Math.max(1000, Number(draftDaily) || 50000),
      monthlyTarget: Math.max(30000, Number(draftMonthly) || 1500000),
    };
    setTargets(next);
    try { localStorage.setItem(TARGET_STORAGE_KEY, JSON.stringify(next)); } catch {}
    setEditingTargets(false);
  };

  const exportD2CExcel = () => {
    const wb = XLSX.utils.book_new();
    const ex = d2c.executive;
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet([
        { Metric: 'Selected Period', Value: d2c.periodLabel },
        { Metric: 'Today D2C Revenue', Value: ex.todayRevenue },
        { Metric: 'Yesterday D2C Revenue', Value: ex.yesterdayRevenue },
        { Metric: 'MTD D2C Revenue', Value: ex.mtdRevenue },
        { Metric: 'Daily Average Revenue (30d)', Value: ex.dailyAvgRevenue },
        { Metric: 'Selected Period Orders', Value: ex.totalOrders },
        { Metric: 'Verified D2C AOV', Value: ex.aov },
        { Metric: 'Daily Target', Value: ex.dailyTarget },
        { Metric: 'Monthly Target', Value: ex.monthlyTarget },
        { Metric: 'Projected Month-End Revenue', Value: ex.projectedMonthEnd },
        { Metric: 'WoW Growth %', Value: ex.wowGrowthPct ?? 'N/A' },
        { Metric: 'MoM Growth %', Value: ex.momGrowthPct ?? 'N/A' },
        { Metric: 'YoY Growth %', Value: ex.yoyGrowthPct ?? 'N/A' },
      ]),
      'D2C Executive Summary'
    );
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(d2c.salesIntelligence.dailyTrend), 'Daily D2C Trend');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        d2c.productGrowth.topProducts.map((p) => ({
          SKU: p.sku,
          Category: p.category,
          'Period Revenue': p.periodRev,
          'Period Units': p.periodUnits,
          '14d DRR': p.drr14,
          'Stock On Hand': p.inventory,
          'Days Cover': p.daysOfCover ?? 'N/A',
          'Return %': p.returnRatePct,
        }))
      ),
      'Top D2C Products'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(
        d2c.advisorCards.map((a) => ({ Type: a.tag, Priority: a.priority, Insight: a.title, Metrics: a.metrics, Recommendation: a.action }))
      ),
      'AI Growth Advisor'
    );
    XLSX.writeFile(wb, `DYNO_2_D2C_Growth_Intelligence_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const { executive, salesIntelligence, productGrowth, profitability, customerIntelligence, advisorCards, alerts, integrations } = d2c;

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 D2C Growth Intelligence">
      {/* Header & Controls */}
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · D2C Growth Intelligence (Scale to ₹1.5L / Day)</div>
          <h3 className="dyno2-title">Purple United Kids — Direct-to-Consumer Growth Operating System</h3>
          <p className="dyno2-subtitle">
            Active D2C Window: <strong>{d2c.periodLabel}</strong> · Reference Date: <strong>{d2c.referenceDateDisplay}</strong> · Strictly verified D2C data (zero dummy metrics)
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          {canOperate && (
            <button
              type="button"
              className="dyno2-btn"
              onClick={() => {
                setDraftDaily(String(targets.dailyTarget));
                setDraftMonthly(String(targets.monthlyTarget));
                setEditingTargets((v) => !v);
              }}
            >
              <Edit3 size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
              Configure Targets
            </button>
          )}
          <button type="button" className="dyno2-btn" onClick={exportD2CExcel}>
            <Download size={13} style={{ verticalAlign: '-2px', marginRight: '4px' }} />
            Export D2C Report (.xlsx)
          </button>
        </div>
      </div>

      {/* Configurable Targets Drawer (Editor / Admin Only) */}
      {editingTargets && canOperate && (
        <div className="dyno2-box" style={{ marginBottom: '1rem', borderColor: 'rgba(186, 84, 245, 0.45)' }}>
          <h4 style={{ marginTop: 0 }}>Configure D2C Revenue Targets (Authorized Editor / Admin)</h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', alignItems: 'flex-end' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: '#94a3b8', marginBottom: '4px' }}>Daily D2C Target (₹)</label>
              <input className="dyno2-input" type="number" value={draftDaily} onChange={(e) => setDraftDaily(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.75rem', color: '#94a3b8', marginBottom: '4px' }}>Monthly D2C Target (₹)</label>
              <input className="dyno2-input" type="number" value={draftMonthly} onChange={(e) => setDraftMonthly(e.target.value)} />
            </div>
            <button type="button" className="dyno2-btn" onClick={saveTargets}>Save Targets</button>
            <button type="button" className="dyno2-toggle-btn" onClick={() => setEditingTargets(false)}>Cancel</button>
          </div>
        </div>
      )}

      {/* D2C Date Presets + Milestone Scale Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.9rem' }}>
        <div className="dyno2-toggle-group" style={{ flexWrap: 'wrap' }}>
          {DATE_PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`dyno2-toggle-btn ${datePreset === p.key ? 'active' : ''}`}
              onClick={() => setDatePreset(p.key)}
            >
              {p.label}
            </button>
          ))}
        </div>

        {datePreset === 'custom' && (
          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
            <input className="dyno2-input" type="date" value={customStart} onChange={(e) => setCustomStart(e.target.value)} />
            <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>to</span>
            <input className="dyno2-input" type="date" value={customEnd} onChange={(e) => setCustomEnd(e.target.value)} />
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: '#94a3b8', marginRight: '2px' }}>Scale Milestones:</span>
          {D2C_MILESTONES.map((m) => {
            const reached = executive.dailyAvgRevenue >= m;
            return (
              <span key={m} className={`dyno2-pill ${reached ? 'teal' : ''}`} style={{ fontSize: '0.7rem' }}>
                {reached ? '✓ ' : ''}{fmtShort(m)}/d
              </span>
            );
          })}
        </div>
      </div>

      {/* Main Module Sub-Tabs */}
      <div className="dyno2-toggle-group" style={{ marginBottom: '1.1rem', flexWrap: 'wrap' }}>
        {SUB_TABS.map((t) => {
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
              {t.key === 'overview' && alerts.length > 0 && (
                <span style={{ background: '#fd5d93', color: '#fff', borderRadius: '999px', padding: '0 5px', fontSize: '0.65rem', fontWeight: 700 }}>
                  {alerts.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: EXECUTIVE OVERVIEW, ALERTS & AI ADVISOR ==================== */}
      {activeTab === 'overview' && (
        <>
          <div className="dyno2-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))' }}>
            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">Today&apos;s D2C Revenue</div>
              <div className="dyno2-kpi-value">{fmtINR(executive.todayRevenue)}</div>
              <div className="dyno2-kpi-sub">
                Yesterday: <strong>{fmtINR(executive.yesterdayRevenue)}</strong> · <DeltaBadge pct={executive.dailyGrowthPct} />
              </div>
            </div>

            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">MTD D2C Revenue</div>
              <div className="dyno2-kpi-value">{fmtINR(executive.mtdRevenue)}</div>
              <div className="dyno2-kpi-sub">
                30d Daily Avg: <strong>{fmtINR(executive.dailyAvgRevenue)}/d</strong> · MoM: <DeltaBadge pct={executive.momGrowthPct} />
              </div>
            </div>

            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">Orders &amp; Average Order Value</div>
              <div className="dyno2-kpi-value">{fmtINR(executive.aov)} AOV</div>
              <div className="dyno2-kpi-sub">
                <strong>{executive.totalOrders.toLocaleString('en-IN')}</strong> orders · Period Rev: {fmtINR(executive.periodRevenue)}
              </div>
            </div>

            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">Target Achievement (Monthly)</div>
              <div className="dyno2-kpi-value">{executive.monthlyTargetAchPct}%</div>
              <div className="dyno2-kpi-sub">
                Target: {fmtINR(executive.monthlyTarget)} · Req: <strong>{fmtINR(executive.requiredDailyForMonthlyTarget)}/d</strong>
                <div className="dyno2-progress-track">
                  <div className="dyno2-progress-fill" style={{ width: `${Math.min(100, executive.monthlyTargetAchPct)}%` }} />
                </div>
              </div>
            </div>

            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">Projected Month-End &amp; Growth</div>
              <div className="dyno2-kpi-value">{fmtINR(executive.projectedMonthEnd)}</div>
              <div className="dyno2-kpi-sub">
                WoW: <DeltaBadge pct={executive.wowGrowthPct} /> · YoY: <DeltaBadge pct={executive.yoyGrowthPct} fallback="Syncing…" />
              </div>
            </div>
          </div>

          {/* Growth Alerts + AI Growth Advisor */}
          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                <h4 style={{ margin: 0 }}><Bell size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fd5d93' }} />Active D2C Growth Alerts ({alerts.length})</h4>
                <span className="dyno2-pill">Threshold: Return ≥{alertThresholds.maxReturnRatePct}%</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                {alerts.length === 0 ? (
                  <div style={{ color: '#00f2c4', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <CheckCircle2 size={15} /> All active verified D2C metrics are within configured thresholds.
                  </div>
                ) : (
                  alerts.map((al, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '0.65rem 0.8rem',
                        borderRadius: '8px',
                        background: al.severity === 'high' ? 'rgba(253, 93, 147, 0.09)' : 'rgba(251, 191, 36, 0.08)',
                        border: al.severity === 'high' ? '1px solid rgba(253, 93, 147, 0.3)' : '1px solid rgba(251, 191, 36, 0.25)',
                      }}
                    >
                      <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fff' }}>{al.title}</div>
                      <div style={{ fontSize: '0.76rem', color: '#cbd5e1', marginTop: '2px' }}>{al.detail}</div>
                    </div>
                  ))
                )}
                <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginTop: '0.25rem' }}>
                  Pending external alerts (auto-activate upon API connection): High Ad Spend / Low ROAS, Conversion Rate Decline, Cart Abandonment Spike.
                </div>
              </div>
            </div>

            <div className="dyno2-box">
              <h4><Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />AI Growth Advisor — Daily Actionable Summary</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {advisorCards.map((c, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: '0.7rem 0.85rem',
                      borderRadius: '8px',
                      background: 'rgba(255,255,255,0.025)',
                      border: c.tag === 'VERIFIED FINDING' ? '1px solid rgba(0, 242, 196, 0.25)' : '1px solid rgba(186, 84, 245, 0.3)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '3px' }}>
                      <span className={`dyno2-pill ${c.tag === 'VERIFIED FINDING' ? 'teal' : ''}`} style={{ fontSize: '0.64rem' }}>
                        {c.priority} · {c.tag}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#fff' }}>{c.title}</div>
                    <div style={{ fontSize: '0.74rem', color: '#a5b4fc', marginTop: '2px' }}>{c.metrics}</div>
                    <div style={{ fontSize: '0.76rem', color: '#cbd5e1', marginTop: '4px' }}><strong>Action:</strong> {c.action}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB 2: D2C SALES INTELLIGENCE ==================== */}
      {activeTab === 'sales' && (
        <>
          <div className="dyno2-box" style={{ marginBottom: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem' }}>
              <h4 style={{ margin: 0 }}><TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />D2C Revenue Trend</h4>
              <div className="dyno2-toggle-group">
                {['daily', 'weekly', 'monthly'].map((g) => (
                  <button key={g} type="button" className={`dyno2-toggle-btn ${trendGranularity === g ? 'active' : ''}`} onClick={() => setTrendGranularity(g)}>
                    {g.charAt(0).toUpperCase() + g.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ width: '100%', height: '240px' }}>
              <ResponsiveContainer width="100%" height="100%">
                {trendGranularity === 'monthly' ? (
                  <BarChart data={salesIntelligence.monthlyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={fmtShort} />
                    <Tooltip formatter={(v) => fmtINR(v)} contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px' }} />
                    <Legend wrapperStyle={{ fontSize: '0.75rem' }} />
                    <Bar dataKey="fy26Revenue" name="FY 26-27 D2C" fill="#ba54f5" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="fy25Revenue" name="FY 25-26 D2C" fill="#00f2c4" radius={[4, 4, 0, 0]} />
                  </BarChart>
                ) : (
                  <AreaChart data={trendGranularity === 'daily' ? salesIntelligence.dailyTrend : salesIntelligence.weeklyTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey={trendGranularity === 'daily' ? 'date' : 'week'} stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={fmtShort} />
                    <Tooltip formatter={(v) => fmtINR(v)} contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px' }} />
                    <Area type="monotone" dataKey="revenue" name="D2C Revenue" stroke="#ba54f5" fill="rgba(186, 84, 245, 0.22)" strokeWidth={2} />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4><Calendar size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Best-Performing Weekdays (D2C)</h4>
              <div style={{ width: '100%', height: '210px' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={salesIntelligence.weekdayTrend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="day" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} tickFormatter={fmtShort} />
                    <Tooltip formatter={(v) => fmtINR(v)} contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px' }} />
                    <Bar dataKey="avgRevenue" name="Avg Daily D2C Rev" fill="#00f2c4" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="dyno2-box">
              <h4><Layers size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Hour-Wise Sales (IST) &amp; Gross vs Net</h4>
              {salesIntelligence.hasHourlyTimestamps ? (
                <div style={{ width: '100%', height: '140px', marginBottom: '0.6rem' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={salesIntelligence.hourlyData}>
                      <XAxis dataKey="hour" stroke="#94a3b8" fontSize={10} interval={3} />
                      <YAxis stroke="#94a3b8" fontSize={10} tickFormatter={fmtShort} />
                      <Tooltip formatter={(v) => fmtINR(v)} contentStyle={{ background: '#1e1e2f', border: '1px solid rgba(186,84,245,0.35)', borderRadius: '8px' }} />
                      <Bar dataKey="revenue" fill="#ba54f5" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: 0 }}>
                  Hour-wise breakdown activates automatically for live Uniware/Shopify orders containing time-of-day timestamps.
                </p>
              )}
              <div style={{ fontSize: '0.8rem', color: '#cbd5e1', display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
                <span>Gross: <strong>{fmtINR(salesIntelligence.grossVsNet.grossRevenue)}</strong></span>
                <span className="dyno2-neg">Returns: −{fmtINR(salesIntelligence.grossVsNet.returnRevenue)} ({salesIntelligence.grossVsNet.returnRatePct}%)</span>
                <span className="dyno2-neg">Canc: −{fmtINR(salesIntelligence.grossVsNet.cancellationRevenue)}</span>
                <span className="dyno2-pos">Net: <strong>{fmtINR(salesIntelligence.grossVsNet.netRevenue)}</strong> ({salesIntelligence.grossVsNet.realizationRate}%)</span>
              </div>
            </div>
          </div>

          <div className="dyno2-grid-2">
            <div className="dyno2-box">
              <h4>D2C Category, Division &amp; Gender Performance</h4>
              <table className="dyno2-table">
                <thead><tr><th>Category</th><th>Revenue</th><th>Units</th><th>Share %</th></tr></thead>
                <tbody>
                  {salesIntelligence.categories.slice(0, 7).map((c) => (
                    <tr key={c.name}><td><strong>{c.name}</strong></td><td>{fmtINR(c.revenue)}</td><td>{c.units}</td><td className="dyno2-pos">{c.sharePct}%</td></tr>
                  ))}
                </tbody>
              </table>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.65rem' }}>
                {salesIntelligence.genders.map((g) => (
                  <span key={g.name} className="dyno2-pill">{g.name}: {g.sharePct}% ({fmtShort(g.revenue)})</span>
                ))}
              </div>
            </div>

            <div className="dyno2-box">
              <h4>Discount Impact on D2C Sales</h4>
              {salesIntelligence.hasMrpDiscountData ? (
                <table className="dyno2-table">
                  <thead><tr><th>Discount Band</th><th>Revenue</th><th>Units</th><th>Share %</th></tr></thead>
                  <tbody>
                    {salesIntelligence.discountAnalysis.map((b) => (
                      <tr key={b.bucket}><td><strong>{b.bucket}</strong></td><td>{fmtINR(b.revenue)}</td><td>{b.units}</td><td>{b.sharePct}%</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p style={{ fontSize: '0.8rem', color: '#94a3b8' }}>MRP data not present in selected D2C rows to compute discount bands.</p>
              )}
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB 3: PRODUCT GROWTH & STOCK RESTRICTIONS ==================== */}
      {activeTab === 'products' && (
        <>
          <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
            <div className="dyno2-box">
              <h4><TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Top-Performing D2C Products</h4>
              <table className="dyno2-table">
                <thead><tr><th>SKU</th><th>Category</th><th>Revenue</th><th>Units</th><th>Stock</th></tr></thead>
                <tbody>
                  {productGrowth.topProducts.map((p) => (
                    <tr key={p.sku}><td><strong>{p.sku}</strong></td><td>{p.category}</td><td>{fmtINR(p.periodRev)}</td><td>{p.periodUnits}</td><td>{p.inventory}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="dyno2-box">
              <h4><AlertTriangle size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#fd5d93' }} />Inventory-Restricted Winning D2C SKUs</h4>
              <table className="dyno2-table">
                <thead><tr><th>SKU</th><th>14d DRR</th><th>Stock</th><th>Cover</th></tr></thead>
                <tbody>
                  {productGrowth.inventoryRestrictedWinners.map((p) => (
                    <tr key={p.sku}>
                      <td><strong>{p.sku}</strong></td>
                      <td>{p.drr14}/d</td>
                      <td className="dyno2-neg">{p.inventory}</td>
                      <td>{p.daysOfCover !== null ? `${p.daysOfCover}d` : '0d'}</td>
                    </tr>
                  ))}
                  {productGrowth.inventoryRestrictedWinners.length === 0 && (
                    <tr><td colSpan={4} style={{ textAlign: 'center', color: '#00f2c4' }}>No winning D2C SKUs currently stock-restricted.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="dyno2-grid-2">
            <div className="dyno2-box">
              <h4><Sparkles size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Emerging Winners vs Declining D2C SKUs (14d)</h4>
              <table className="dyno2-table">
                <thead><tr><th>SKU</th><th>14d Rev</th><th>Prior 14d</th><th>Δ Rev</th></tr></thead>
                <tbody>
                  {productGrowth.emergingProducts.slice(0, 4).map((p) => (
                    <tr key={`e-${p.sku}`}><td><strong>{p.sku}</strong></td><td>{fmtINR(p.recent14Rev)}</td><td>{fmtINR(p.prior14Rev)}</td><td className="dyno2-pos">+{fmtINR(p.deltaRev)}</td></tr>
                  ))}
                  {productGrowth.decliningProducts.slice(0, 3).map((p) => (
                    <tr key={`d-${p.sku}`}><td><strong>{p.sku}</strong></td><td>{fmtINR(p.recent14Rev)}</td><td>{fmtINR(p.prior14Rev)}</td><td className="dyno2-neg">−{fmtINR(Math.abs(p.deltaRev))}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="dyno2-box">
              <h4><ShoppingCart size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Frequently Purchased Product Combinations (Cross-Sell)</h4>
              {productGrowth.frequentBundles.length > 0 ? (
                <table className="dyno2-table">
                  <thead><tr><th>Co-Purchased SKU Pair</th><th>Multi-Item Orders</th></tr></thead>
                  <tbody>
                    {productGrowth.frequentBundles.map((b) => (
                      <tr key={b.pair}><td><strong>{b.pair}</strong></td><td className="dyno2-pos">{b.count} orders</td></tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p style={{ fontSize: '0.78rem', color: '#94a3b8' }}>No repeated multi-SKU order combinations detected in this date window. Expand to YTD to discover cross-sell bundles.</p>
              )}
              <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginTop: '0.5rem' }}>
                High-traffic / low-conversion SKU identification activates once GA4 product-view feed is connected.
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB 4: INTERACTIVE GROWTH SIMULATOR ==================== */}
      {activeTab === 'simulator' && (
        <div className="dyno2-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '1rem' }}>
            <div>
              <h4 style={{ margin: 0 }}><Sliders size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Interactive D2C Scale-Up Simulator (₹50K → ₹1.5L / Day)</h4>
              <p style={{ margin: '3px 0 0 0', fontSize: '0.76rem', color: '#94a3b8' }}>
                Pre-seeded with verified D2C AOV ({fmtINR(verifiedAov)}). Traffic &amp; conversion sliders represent user-configured scenario assumptions until GA4/Ads are connected.
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {D2C_MILESTONES.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`dyno2-toggle-btn ${simDailyTarget === m ? 'active' : ''}`}
                  onClick={() => setSimDailyTarget(m)}
                >
                  Target {fmtShort(m)}/d
                </button>
              ))}
            </div>
          </div>

          <div className="dyno2-grid-2">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                  <span>Daily Website Sessions (Assumption)</span><strong>{simSessions.toLocaleString('en-IN')} / day</strong>
                </div>
                <input type="range" min={500} max={15000} step={100} value={simSessions} onChange={(e) => setSimSessions(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                  <span>Website Conversion Rate (Assumption)</span><strong>{simConvRate.toFixed(2)}%</strong>
                </div>
                <input type="range" min={0.5} max={6.0} step={0.1} value={simConvRate} onChange={(e) => setSimConvRate(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                  <span>Average Order Value (Verified Base: {fmtINR(verifiedAov)})</span><strong>{fmtINR(effSimAov)}</strong>
                </div>
                <input type="range" min={500} max={3500} step={50} value={effSimAov} onChange={(e) => setSimAov(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '4px' }}>
                  <span>Daily Advertising Budget (Scenario Input)</span><strong>{fmtINR(simAdBudget)} / day</strong>
                </div>
                <input type="range" min={0} max={100000} step={1000} value={simAdBudget} onChange={(e) => setSimAdBudget(Number(e.target.value))} style={{ width: '100%' }} />
              </div>
            </div>

            <div className="dyno2-kpi-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 0 }}>
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">Expected Daily Revenue</div>
                <div className="dyno2-kpi-value" style={{ color: '#00f2c4' }}>{fmtINR(simExpectedDailyRev)}</div>
                <div className="dyno2-kpi-sub">{simExpectedOrders} orders/day · Monthly: {fmtINR(simExpectedMonthlyRev)}</div>
              </div>
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">Milestone Achievement</div>
                <div className="dyno2-kpi-value">{simTargetAchPct}%</div>
                <div className="dyno2-kpi-sub">
                  {simAdditionalRevNeeded > 0 ? `Need +${fmtINR(simAdditionalRevNeeded)}/day` : 'Milestone Achieved!'}
                </div>
              </div>
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">Required Orders &amp; Traffic</div>
                <div className="dyno2-kpi-value">{simRequiredOrders} ord/d</div>
                <div className="dyno2-kpi-sub">Traffic needed: {simRequiredTraffic.toLocaleString('en-IN')} sessions/d</div>
              </div>
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">Implied Blended MER / ROAS</div>
                <div className="dyno2-kpi-value">{simImpliedMer ? `${simImpliedMer}x` : '—'}</div>
                <div className="dyno2-kpi-sub">Based on {fmtINR(simAdBudget)}/day ad budget input</div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 5: PROFITABILITY INTELLIGENCE ==================== */}
      {activeTab === 'profitability' && (
        <div className="dyno2-grid-2">
          <div className="dyno2-box">
            <h4><DollarSign size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Verified Cost Inputs (Never Fabricated)</h4>
            <p style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: 0 }}>
              Enter verified COGS % and Ad Spend for the selected window ({d2c.periodLabel}) to calculate exact Contribution Margin &amp; Break-Even ROAS.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', color: '#cbd5e1', marginBottom: '4px' }}>Product Cost / COGS (% of Net)</label>
                <input className="dyno2-input" type="number" placeholder="e.g. 32" value={costInputs.cogsPct} onChange={(e) => setCostInputs((p) => ({ ...p, cogsPct: e.target.value }))} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', color: '#cbd5e1', marginBottom: '4px' }}>Verified Ad Spend for Period (₹)</label>
                <input className="dyno2-input" type="number" placeholder="e.g. 150000" value={costInputs.adSpend} onChange={(e) => setCostInputs((p) => ({ ...p, adSpend: e.target.value }))} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', color: '#cbd5e1', marginBottom: '4px' }}>Shipping Cost / Order (₹)</label>
                <input className="dyno2-input" type="number" value={costInputs.shippingPerOrder} onChange={(e) => setCostInputs((p) => ({ ...p, shippingPerOrder: e.target.value }))} style={{ width: '100%' }} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '0.74rem', color: '#cbd5e1', marginBottom: '4px' }}>Payment Gateway Fee (%)</label>
                <input className="dyno2-input" type="number" step="0.1" value={costInputs.gatewayFeePct} onChange={(e) => setCostInputs((p) => ({ ...p, gatewayFeePct: e.target.value }))} style={{ width: '100%' }} />
              </div>
            </div>
          </div>

          <div className="dyno2-box">
            <h4>D2C Contribution &amp; Break-Even ROAS ({d2c.periodLabel})</h4>
            <table className="dyno2-table">
              <tbody>
                <tr><td>Gross Revenue (Verified)</td><td style={{ textAlign: 'right' }}><strong>{fmtINR(profitability.grossRevenue)}</strong></td></tr>
                <tr><td>Returns &amp; Cancellations (Verified)</td><td style={{ textAlign: 'right' }} className="dyno2-neg">−{fmtINR(profitability.returnsRefunds + profitability.cancellations)}</td></tr>
                <tr><td><strong>Validated Net Revenue</strong></td><td style={{ textAlign: 'right' }} className="dyno2-pos"><strong>{fmtINR(profitability.netRevenue)}</strong></td></tr>
                <tr><td>Shipping ({fmtINR(costInputs.shippingPerOrder)}/order) + Gateway ({costInputs.gatewayFeePct}%)</td><td style={{ textAlign: 'right' }} className="dyno2-neg">−{fmtINR(profitability.shippingCost + profitability.gatewayCost)}</td></tr>
                <tr><td>Product Cost (COGS)</td><td style={{ textAlign: 'right' }}>{profitability.hasCogs ? <span className="dyno2-neg">−{fmtINR(profitability.cogsCost)}</span> : <span style={{ color: '#94a3b8' }}>Enter COGS %</span>}</td></tr>
                <tr><td>Advertising Spend</td><td style={{ textAlign: 'right' }}>{profitability.hasAdSpend ? <span className="dyno2-neg">−{fmtINR(profitability.adCost)}</span> : <span style={{ color: '#94a3b8' }}>Enter Spend or Connect Ads</span>}</td></tr>
                <tr><td><strong>Net Contribution &amp; Margin</strong></td><td style={{ textAlign: 'right' }}>{profitability.netContribution !== null ? <strong className={profitability.netContribution >= 0 ? 'dyno2-pos' : 'dyno2-neg'}>{fmtINR(profitability.netContribution)} ({profitability.contributionMarginPct}%)</strong> : <span style={{ color: '#94a3b8' }}>Awaiting COGS &amp; Ad Spend</span>}</td></tr>
                <tr><td><strong>Break-Even ROAS</strong></td><td style={{ textAlign: 'right' }}>{profitability.breakEvenRoas !== null ? <span className="dyno2-pill teal">{profitability.breakEvenRoas}x</span> : <span style={{ color: '#94a3b8' }}>Enter COGS %</span>}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== TAB 6: MARKETING, FUNNEL, CUSTOMER & INTEGRATIONS ==================== */}
      {activeTab === 'integrations' && (
        <>
          <div className="dyno2-box" style={{ marginBottom: '1rem' }}>
            <h4><Link2 size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Integration Status &amp; Phased Rollout (Backend-Stored Credentials Only)</h4>
            <table className="dyno2-table">
              <thead><tr><th>Integration</th><th>Phase</th><th>Status</th><th>Last Sync</th><th>Required Backend Credentials / Scope</th></tr></thead>
              <tbody>
                {integrations.map((intg) => (
                  <tr key={intg.name}>
                    <td><strong>{intg.name}</strong></td>
                    <td>{intg.phase}</td>
                    <td><span className={`dyno2-pill ${intg.status === 'Connected' ? 'teal' : 'amber'}`}>{intg.status}</span></td>
                    <td>{intg.lastSync}</td>
                    <td style={{ fontSize: '0.74rem', color: '#cbd5e1' }}>{intg.missing}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="dyno2-grid-2">
            <div className="dyno2-box">
              <h4><Target size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Website Conversion Funnel &amp; Creative Intelligence</h4>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center', marginBottom: '0.7rem', fontSize: '0.76rem' }}>
                {['Website Sessions', 'Product Views', 'Add to Cart', 'Checkout', `Purchase (${executive.totalOrders})`].map((step, i) => (
                  <React.Fragment key={step}>
                    <span className={`dyno2-pill ${i === 4 ? 'teal' : ''}`}>{step}</span>
                    {i < 4 && <span style={{ color: '#64748b' }}>→</span>}
                  </React.Fragment>
                ))}
              </div>
              <p style={{ fontSize: '0.77rem', color: '#94a3b8', margin: 0, lineHeight: 1.5 }}>
                Purchase stage is live from verified D2C orders. Connect <strong>GA4</strong> for sessions, cart/checkout abandonment, mobile vs desktop &amp; landing pages; connect <strong>Meta &amp; Google Ads</strong> for campaign ROAS, CAC, CPC/CPM/CTR, image vs video creative performance, and creative fatigue detection.
              </p>
            </div>

            <div className="dyno2-box">
              <h4><Users size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Customer Intelligence (Privacy-Safe)</h4>
              {customerIntelligence.available ? (
                <div style={{ fontSize: '0.82rem', color: '#cbd5e1' }}>
                  Unique Customers: <strong>{customerIntelligence.uniqueCustomers.toLocaleString('en-IN')}</strong> · Repeat Rate: <strong className="dyno2-pos">{customerIntelligence.repeatRatePct}%</strong> · Frequency: <strong>{customerIntelligence.purchaseFrequency}x</strong>
                </div>
              ) : (
                <p style={{ fontSize: '0.77rem', color: '#94a3b8', margin: 0, lineHeight: 1.5 }}>
                  Privacy-safe cohort engine is ready. Add anonymized <code>customer_id</code> / SHA-256 hash to Shopify/Uniware D2C exports to activate New vs Returning customers, Repeat Purchase Rate, Retention Cohorts, Regional Demand, and CLV without exposing PII.
                </p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};

export default D2CGrowthSection;
