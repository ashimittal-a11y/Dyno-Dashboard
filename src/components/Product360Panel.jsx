import React, { useMemo, useState } from 'react';
import { Search, Layers } from 'lucide-react';
import { searchProduct360Skus, buildProduct360Profile } from '../analytics/product360Engine.js';
import './DynoV2Panels.css';

const fmtINR = (v) => `₹${Math.round(Number(v) || 0).toLocaleString('en-IN')}`;

export const Product360Panel = ({
  salesData = [],
  returnData = [],
  inventoryMap = {},
  liveDatesMap = {},
  drrRange = 30,
}) => {
  const [query, setQuery] = useState('');
  const [selectedSku, setSelectedSku] = useState('');
  const [compareSku, setCompareSku] = useState('');

  const suggestions = useMemo(
    () => searchProduct360Skus(query, salesData, inventoryMap, 15),
    [query, salesData, inventoryMap]
  );

  const activeSku = selectedSku || suggestions[0] || '';
  const profile = useMemo(
    () => buildProduct360Profile(activeSku, { salesData, returnData, inventoryMap, liveDatesMap, drrWindowDays: drrRange }),
    [activeSku, salesData, returnData, inventoryMap, liveDatesMap, drrRange]
  );
  const compareProfile = useMemo(
    () => (compareSku ? buildProduct360Profile(compareSku, { salesData, returnData, inventoryMap, liveDatesMap, drrWindowDays: drrRange }) : null),
    [compareSku, salesData, returnData, inventoryMap, liveDatesMap, drrRange]
  );

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Product 360 Intelligence">
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Stage 7 Unified Product 360°</div>
          <h3 className="dyno2-title">SKU Intelligence Profile &amp; Side-by-Side Comparison</h3>
          <p className="dyno2-subtitle">Search any verified SKU for sales history, marketplace mix, size-wise sales, returns/RTO, stock cover &amp; lifecycle.</p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: '0.6rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
            <input
              className="dyno2-input"
              style={{ paddingLeft: '1.9rem', width: '210px' }}
              placeholder="Search SKU / Item Color..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <select className="dyno2-input" value={activeSku} onChange={(e) => setSelectedSku(e.target.value)}>
            {suggestions.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select className="dyno2-input" value={compareSku} onChange={(e) => setCompareSku(e.target.value)}>
            <option value="">Compare with SKU...</option>
            {suggestions.filter((s) => s !== activeSku).map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      </div>

      {profile ? (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.9rem' }}>
            <span className="dyno2-pill"><Layers size={12} /> {profile.sku}</span>
            <span className="dyno2-pill teal">{profile.lifecycle}</span>
            <span className="dyno2-pill">{profile.division} · {profile.category}</span>
            <span className="dyno2-pill">Live Date: {profile.liveDate ? (profile.liveDate instanceof Date ? profile.liveDate.toISOString().slice(0, 10) : String(profile.liveDate)) : 'Not Recorded'}</span>
          </div>

          <div className="dyno2-kpi-grid">
            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">Gross Sales &amp; Units</div>
              <div className="dyno2-kpi-value">{fmtINR(profile.grossRevenue)}</div>
              <div className="dyno2-kpi-sub">{profile.grossUnits.toLocaleString('en-IN')} units · ASP {fmtINR(profile.asp)} {profile.avgMrp ? `· MRP ${fmtINR(profile.avgMrp)}` : ''}</div>
            </div>
            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">Returns &amp; Courier RTO</div>
              <div className="dyno2-kpi-value">{profile.returns.returnRatePct}%</div>
              <div className="dyno2-kpi-sub">Customer: {profile.returns.customerReturns} · RTO: {profile.returns.rtoReturns}</div>
            </div>
            <div className="dyno2-kpi-card">
              <div className="dyno2-kpi-label">Inventory &amp; Stock Cover</div>
              <div className="dyno2-kpi-value">{profile.inventory.toLocaleString('en-IN')} u</div>
              <div className="dyno2-kpi-sub">DRR: {profile.drr}/day · Cover: {profile.daysOfCover !== null ? `${profile.daysOfCover} days` : 'N/A'}</div>
            </div>
          </div>

          <div className="dyno2-grid-2">
            <div className="dyno2-box">
              <h4>Marketplace Performance</h4>
              <table className="dyno2-table">
                <thead><tr><th>Channel</th><th>Units</th><th>Revenue</th></tr></thead>
                <tbody>
                  {profile.marketplacePerformance.map((m) => (
                    <tr key={m.channel}><td><strong>{m.channel}</strong></td><td>{m.units}</td><td>{fmtINR(m.revenue)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="dyno2-box">
              <h4>Size-Wise Sales Breakdown</h4>
              <table className="dyno2-table">
                <thead><tr><th>Size</th><th>Units</th><th>Revenue</th></tr></thead>
                <tbody>
                  {profile.sizeBreakdown.slice(0, 8).map((s) => (
                    <tr key={s.size}><td><strong>{s.size}</strong></td><td>{s.units}</td><td>{fmtINR(s.revenue)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {compareProfile && (
            <div className="dyno2-box" style={{ marginTop: '1rem', borderColor: 'rgba(0, 242, 196, 0.35)' }}>
              <h4>Side-by-Side Comparison: {profile.sku} vs {compareProfile.sku}</h4>
              <table className="dyno2-table">
                <thead><tr><th>Metric</th><th>{profile.sku}</th><th>{compareProfile.sku}</th></tr></thead>
                <tbody>
                  <tr><td>Gross Revenue</td><td>{fmtINR(profile.grossRevenue)}</td><td>{fmtINR(compareProfile.grossRevenue)}</td></tr>
                  <tr><td>Units / ASP</td><td>{profile.grossUnits} u / {fmtINR(profile.asp)}</td><td>{compareProfile.grossUnits} u / {fmtINR(compareProfile.asp)}</td></tr>
                  <tr><td>Return + RTO Rate</td><td>{profile.returns.returnRatePct}%</td><td>{compareProfile.returns.returnRatePct}%</td></tr>
                  <tr><td>Inventory / Days Cover</td><td>{profile.inventory} u / {profile.daysOfCover ?? 'N/A'}d</td><td>{compareProfile.inventory} u / {compareProfile.daysOfCover ?? 'N/A'}d</td></tr>
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <p style={{ color: '#94a3b8', margin: 0 }}>Load sales or inventory data to inspect Product 360° profiles.</p>
      )}
    </section>
  );
};
