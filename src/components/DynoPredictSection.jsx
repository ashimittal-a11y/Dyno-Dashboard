import React, { useMemo, useState } from 'react';
import { TrendingUp, AlertCircle, ShieldCheck } from 'lucide-react';
import { computeDynoPredict } from '../intelligence/dynoPredictEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

export const DynoPredictSection = ({
  salesData = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  selectedMonth = 'April',
  isSyntheticPreview = false,
}) => {
  const [horizonDays, setHorizonDays] = useState(14);
  const [velocityDeltaPct, setVelocityDeltaPct] = useState(0);

  const predict = useMemo(
    () => computeDynoPredict({ salesData, inventoryMap, liveDatesMap, goals, targetMonth: selectedMonth, horizonDays }),
    [salesData, inventoryMap, liveDatesMap, goals, selectedMonth, horizonDays]
  );

  const simulated30d = predict.available
    ? Math.round(predict.projected30DayRevenue * (1 + velocityDeltaPct / 100))
    : 0;

  return (
    <div className="dashboard-content">
      <section className="dyno2-panel" aria-label="DYNO PREDICT Forecasting & Planning">
        <div className="dyno2-header">
          <div>
            <div className="dyno2-eyebrow">
              DYNO PREDICT · {predict.tagline} {isSyntheticPreview ? '· SYNTHETIC PRESENTATION DATA' : ''}
            </div>
            <h2 className="dyno2-title" style={{ fontSize: '1.4rem' }}>Backtested Revenue Forecasting &amp; Stockout Planning</h2>
            <p className="dyno2-subtitle">
              Transparent statistical baseline (WMA-7 + damped trend) validated via walk-forward backtesting against Naive baseline.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="dyno2-toggle-group">
              {[7, 14, 30].map((h) => (
                <button key={h} type="button" className={`dyno2-toggle-btn ${horizonDays === h ? 'active' : ''}`} onClick={() => setHorizonDays(h)}>
                  {h}d Horizon
                </button>
              ))}
            </div>
            {predict.available && (
              <span className="dyno2-pill teal">
                <ShieldCheck size={12} /> Confidence: {predict.confidenceLabel} (WAPE {predict.backtest.modelWAPE}%)
              </span>
            )}
          </div>
        </div>

        {!predict.available ? (
          <div className="dyno2-box" style={{ borderColor: 'rgba(245, 158, 11, 0.4)', color: '#fcd34d' }}>
            <AlertCircle size={16} style={{ verticalAlign: '-3px', marginRight: '0.4rem' }} />
            <strong>Forecast Suppressed:</strong> {predict.suppressedReason}
          </div>
        ) : (
          <>
            <div className="dyno2-kpi-grid">
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">{horizonDays}-Day Forecast Revenue</div>
                <div className="dyno2-kpi-value">{fmtINR(predict.projectedHorizonRevenue)}</div>
                <div className="dyno2-kpi-sub">Band: ±{fmtINR(predict.sigma)}/day · {predict.historicalDaysCount} history days</div>
              </div>
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">30-Day Monthly Run-Rate Projection</div>
                <div className="dyno2-kpi-value">{fmtINR(predict.projected30DayRevenue)}</div>
                <div className="dyno2-kpi-sub">
                  Target Forecast: {predict.forecastTargetAchievementPct !== null ? `${predict.forecastTargetAchievementPct}%` : 'No Target'}
                </div>
              </div>
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">Walk-Forward Backtest Accuracy</div>
                <div className="dyno2-kpi-value dyno2-pos">{predict.backtest.modelWAPE}% WAPE</div>
                <div className="dyno2-kpi-sub">
                  MAE: {fmtINR(predict.backtest.modelMAE)} vs Naive {predict.backtest.naiveWAPE}% ({predict.backtest.beatsNaive ? 'Outperforms Naive' : 'Matches Baseline'})
                </div>
              </div>
              <div className="dyno2-kpi-card">
                <div className="dyno2-kpi-label">What-If Velocity Lever ({velocityDeltaPct >= 0 ? `+${velocityDeltaPct}` : velocityDeltaPct}%)</div>
                <div className="dyno2-kpi-value">{fmtINR(simulated30d)}</div>
                <div className="dyno2-kpi-sub">
                  <input
                    type="range"
                    min="-20"
                    max="30"
                    step="5"
                    value={velocityDeltaPct}
                    onChange={(e) => setVelocityDeltaPct(Number(e.target.value))}
                    style={{ width: '100%', accentColor: '#ba54f5' }}
                  />
                </div>
              </div>
            </div>

            <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
              <div className="dyno2-box">
                <h4><TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Forward Daily Forecast Schedule (Clearly Separated from Actuals)</h4>
                <table className="dyno2-table">
                  <thead><tr><th>Forecast Date</th><th>Projected Rev</th><th>Lower (−1σ)</th><th>Upper (+1σ)</th></tr></thead>
                  <tbody>
                    {predict.forecastSeries.slice(0, 7).map((f) => (
                      <tr key={f.date}>
                        <td><code>{f.date}</code></td>
                        <td className="dyno2-pos">{fmtINR(f.forecastRevenue)}</td>
                        <td style={{ color: '#94a3b8' }}>{fmtINR(f.lowerBound)}</td>
                        <td style={{ color: '#94a3b8' }}>{fmtINR(f.upperBound)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="dyno2-box">
                <h4>Marketplace Demand Projections &amp; Stockout Horizon</h4>
                <table className="dyno2-table">
                  <thead><tr><th>Marketplace</th><th>Share %</th><th>{horizonDays}d Forecast</th></tr></thead>
                  <tbody>
                    {predict.marketplaceProjections.slice(0, 6).map((m) => (
                      <tr key={m.channel}>
                        <td><strong>{m.channel}</strong></td>
                        <td>{m.sharePct}%</td>
                        <td>{fmtINR(m.projectedRevenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dyno2-box">
              <h4>Model Assumptions &amp; Limitations</h4>
              <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.78rem', color: '#cbd5e1', lineHeight: 1.55 }}>
                {predict.assumptions.map((a, i) => <li key={i}>{a}</li>)}
              </ul>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
