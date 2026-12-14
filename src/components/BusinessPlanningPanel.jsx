import React, { useMemo } from 'react';
import { Target, Clock } from 'lucide-react';
import { computeBusinessPlanningMetrics } from '../analytics/businessPlanningEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

export const BusinessPlanningPanel = ({ salesData = [], goals = {}, selectedMonth = [] }) => {
  const targetMonth = useMemo(() => {
    if (Array.isArray(selectedMonth) && selectedMonth.length > 0 && selectedMonth[0] !== 'All' && selectedMonth[0] !== 'All Months') {
      return selectedMonth[0];
    }
    return new Date().toLocaleString('en-US', { month: 'long' });
  }, [selectedMonth]);

  const plan = useMemo(
    () => computeBusinessPlanningMetrics({ salesData, goals, targetMonth }),
    [salesData, goals, targetMonth]
  );

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Business Planning & Targets">
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Stage 9 Business Planning &amp; Target Pacing</div>
          <h3 className="dyno2-title">Run-Rate Pacing, Month-End Projection &amp; Recovery Plan ({plan.targetMonth})</h3>
          <p className="dyno2-subtitle">{plan.recoveryPlan}</p>
        </div>
        <span className="dyno2-pill teal">
          <Target size={13} /> FY26-27 Progress: {plan.fy.achievementPct}%
        </span>
      </div>

      <div className="dyno2-kpi-grid">
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Remaining Monthly Target</div>
          <div className="dyno2-kpi-value">{fmtINR(plan.monthly.remainingTarget)}</div>
          <div className="dyno2-kpi-sub">
            Achieved: {fmtINR(plan.monthly.achievedRevenue)} ({plan.monthly.achievementPct}%)
            <div className="dyno2-progress-track">
              <div className="dyno2-progress-fill" style={{ width: `${Math.min(100, plan.monthly.achievementPct)}%` }} />
            </div>
          </div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Required Daily Run Rate (RDRR)</div>
          <div className="dyno2-kpi-value">{fmtINR(plan.monthly.requiredDailyRunRate)}/day</div>
          <div className="dyno2-kpi-sub">Current Pace: {fmtINR(plan.monthly.currentDailyPace)}/day ({plan.daysElapsed}/{plan.totalDays} days)</div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Projected Month-End</div>
          <div className="dyno2-kpi-value">{fmtINR(plan.monthly.projectedMonthEnd)}</div>
          <div className="dyno2-kpi-sub">
            Variance:{' '}
            <span className={plan.monthly.varianceINR >= 0 ? 'dyno2-pos' : 'dyno2-neg'}>
              {plan.monthly.varianceINR >= 0 ? '+' : ''}{fmtINR(plan.monthly.varianceINR)} ({plan.monthly.variancePct >= 0 ? '+' : ''}{plan.monthly.variancePct}%)
            </span>
          </div>
        </div>
      </div>

      <div className="dyno2-box">
        <h4><Clock size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Target Version History (Read-Only Prototype)</h4>
        <table className="dyno2-table">
          <thead><tr><th>Version</th><th>FY</th><th>Annual Target</th><th>Status</th><th>Governance Note</th></tr></thead>
          <tbody>
            {plan.targetVersionHistoryPrototype.map((v) => (
              <tr key={v.version}>
                <td><strong>{v.version}</strong></td>
                <td>{v.effectiveFY}</td>
                <td>{fmtINR(v.annualRevenueTarget)}</td>
                <td><span className="dyno2-pill teal">{v.status}</span></td>
                <td style={{ color: '#94a3b8' }}>{v.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
