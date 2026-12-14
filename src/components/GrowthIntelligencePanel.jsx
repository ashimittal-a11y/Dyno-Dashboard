import React, { useMemo } from 'react';
import { TrendingUp, Users, Globe, Lock } from 'lucide-react';
import { computeGrowthIntelligence } from '../intelligence/growthIntelligenceEngine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

export const GrowthIntelligencePanel = ({ salesData = [], fy25SalesData = [] }) => {
  const growth = useMemo(
    () => computeGrowthIntelligence({ salesData, fy25SalesData }),
    [salesData, fy25SalesData]
  );

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Growth Intelligence">
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Stage 6 Growth Intelligence</div>
          <h3 className="dyno2-title">Marketing, Customer &amp; Controlled Competitor Intelligence</h3>
          <p className="dyno2-subtitle">Grounded strictly in verified data — unavailable ad, customer, and competitor feeds are explicitly marked pending.</p>
        </div>
      </div>

      <div className="dyno2-grid-2" style={{ marginBottom: '1rem' }}>
        <div className="dyno2-box">
          <h4><TrendingUp size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#00f2c4' }} />Marketing Intelligence (Verified Growth)</h4>
          <table className="dyno2-table" style={{ marginBottom: '0.65rem' }}>
            <thead><tr><th>Marketplace</th><th>Units</th><th>Revenue</th></tr></thead>
            <tbody>
              {growth.marketingIntelligence.marketplaceGrowth.map((m) => (
                <tr key={m.name}><td><strong>{m.name}</strong></td><td>{m.units.toLocaleString('en-IN')}</td><td>{fmtINR(m.revenue)}</td></tr>
              ))}
              {growth.marketingIntelligence.marketplaceGrowth.length === 0 && (
                <tr><td colSpan={3} style={{ color: '#94a3b8', textAlign: 'center' }}>No marketplace records match the active filters.</td></tr>
              )}
            </tbody>
          </table>
          <div style={{ fontSize: '0.75rem', color: '#fcd34d', lineHeight: 1.5 }}>
            <strong>ROAS / CAC / Creative Performance:</strong> {growth.marketingIntelligence.roas.status}
          </div>
        </div>

        <div className="dyno2-box">
          <h4><Users size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem', color: '#ba54f5' }} />Customer &amp; Competitor Intelligence Readiness</h4>
          <div style={{ fontSize: '0.8rem', lineHeight: 1.55, marginBottom: '0.75rem' }}>
            <div style={{ marginBottom: '0.45rem' }}>
              <strong>Customer Cohorts (Privacy-Safe):</strong>{' '}
              {growth.customerIntelligence.available ? (
                <span className="dyno2-pos">{growth.customerIntelligence.uniqueCustomerCount} anonymized customers · Repeat Rate {growth.customerIntelligence.repeatPurchaseRatePct}%</span>
              ) : (
                <span className="dyno2-warn">{growth.customerIntelligence.status}</span>
              )}
            </div>
            <div>
              <strong><Globe size={13} style={{ verticalAlign: '-2px', marginRight: '0.25rem' }} />Competitor Benchmarking:</strong>{' '}
              <span className="dyno2-pill" style={{ marginLeft: '0.25rem' }}><Lock size={10} /> Manual / Authorized Feeds Only</span>
              <div style={{ color: '#94a3b8', fontSize: '0.75rem', marginTop: '0.3rem' }}>
                Zero web scraping. Supported dimensions: {growth.competitorIntelligence.supportedDimensions.join(', ')}.
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
