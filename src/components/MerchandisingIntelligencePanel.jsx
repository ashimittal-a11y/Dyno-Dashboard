import React, { useMemo, useState } from 'react';
import { Package, AlertTriangle, Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import { computeMerchandisingIntelligence } from '../analytics/merchandisingIntelligence.js';
import './DynoV2Panels.css';

export const MerchandisingIntelligencePanel = ({
  salesData = [],
  inventoryMap = {},
  liveDatesMap = {},
  drrRange = 30,
}) => {
  const [activeTab, setActiveTab] = useState('stockouts');

  const intel = useMemo(
    () =>
      computeMerchandisingIntelligence({
        salesData,
        inventoryMap,
        liveDatesMap,
        drrWindowDays: drrRange,
      }),
    [salesData, inventoryMap, liveDatesMap, drrRange]
  );

  const exportInventoryHealthExcel = () => {
    const wb = XLSX.utils.book_new();
    const toRows = (arr) =>
      arr.map((i) => ({
        SKU: i.sku,
        Category: i.category,
        Division: i.division,
        'Inventory On Hand': i.inventory,
        'DRR (Units/Day)': i.drr,
        'Days of Cover': i.daysOfCover ?? 'N/A',
        'Est. Stockout Date': i.estStockoutDate || 'N/A',
        'Live Date': i.liveDate || 'Missing',
        'Health Status': i.healthStatus,
        'Advisory Explanation (Read-Only)': i.advisoryExplanation,
      }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toRows(intel.items.slice(0, 2000))), 'Inventory Intelligence');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toRows(intel.bestsellerStockouts)), 'Bestseller Stockouts');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(toRows(intel.deadStock)), 'Dead & Inventory-Only');
    XLSX.writeFile(wb, `DYNO_2_Inventory_Intelligence_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const tableRows =
    activeTab === 'stockouts'
      ? intel.bestsellerStockouts
      : activeTab === 'low'
        ? intel.lowStock
        : activeTab === 'excess'
          ? intel.excessInventory
          : intel.deadStock;

  return (
    <section className="dyno2-panel" aria-label="DYNO 2.0 Merchandising & Inventory Intelligence">
      <div className="dyno2-header">
        <div>
          <div className="dyno2-eyebrow">DYNO 2.0 · Stage 6 Merchandising &amp; Inventory Intelligence</div>
          <h3 className="dyno2-title">Stock Cover, Stockout Risk &amp; Product Opportunity Matrix</h3>
          <p className="dyno2-subtitle">{intel.advisoryNotice}</p>
        </div>
        <button type="button" className="dyno2-btn" onClick={exportInventoryHealthExcel}>
          <Download size={14} style={{ verticalAlign: '-2px', marginRight: '0.35rem' }} />
          Export Inventory Health (.xlsx)
        </button>
      </div>

      <div className="dyno2-kpi-grid">
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Bestseller Stockout Risks</div>
          <div className="dyno2-kpi-value dyno2-neg">{intel.summary.bestsellerStockoutCount}</div>
          <div className="dyno2-kpi-sub">DRR ≥ 1.0 u/day &amp; ≤ 10 days cover</div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Low-Stock SKUs (≤15d)</div>
          <div className="dyno2-kpi-value dyno2-warn">{intel.summary.lowStockCount}</div>
          <div className="dyno2-kpi-sub">Active sellers needing stock watch</div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Excess / Slow-Moving (&gt;120d)</div>
          <div className="dyno2-kpi-value">{intel.summary.excessInventoryCount}</div>
          <div className="dyno2-kpi-sub">Slow-moving subset: {intel.summary.slowMovingCount} SKUs</div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">Dead / Inventory-Only SKUs</div>
          <div className="dyno2-kpi-value">{intel.summary.inventoryOnlyCount}</div>
          <div className="dyno2-kpi-sub">On-hand stock with 0 window sales</div>
        </div>
        <div className="dyno2-kpi-card">
          <div className="dyno2-kpi-label">New Launches &amp; Missing Live Dates</div>
          <div className="dyno2-kpi-value">{intel.summary.newLaunchCount}</div>
          <div className="dyno2-kpi-sub">Missing live dates: <span className="dyno2-warn">{intel.summary.missingLiveDateCount}</span></div>
        </div>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', marginBottom: '0.85rem' }}>
        <div className="dyno2-toggle-group">
          <button type="button" className={`dyno2-toggle-btn ${activeTab === 'stockouts' ? 'active' : ''}`} onClick={() => setActiveTab('stockouts')}>
            Bestseller Stockouts ({intel.summary.bestsellerStockoutCount})
          </button>
          <button type="button" className={`dyno2-toggle-btn ${activeTab === 'low' ? 'active' : ''}`} onClick={() => setActiveTab('low')}>
            Low Stock ({intel.summary.lowStockCount})
          </button>
          <button type="button" className={`dyno2-toggle-btn ${activeTab === 'excess' ? 'active' : ''}`} onClick={() => setActiveTab('excess')}>
            Excess ({intel.summary.excessInventoryCount})
          </button>
          <button type="button" className={`dyno2-toggle-btn ${activeTab === 'dead' ? 'active' : ''}`} onClick={() => setActiveTab('dead')}>
            Dead / Inv-Only ({intel.summary.deadStockCount})
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
          <span className="dyno2-pill red"><AlertTriangle size={12} /> Protect Stock: {intel.opportunityMatrixCounts.starProtectStock}</span>
          <span className="dyno2-pill teal"><Package size={12} /> Star Healthy: {intel.opportunityMatrixCounts.starHealthy}</span>
          <span className="dyno2-pill amber">Liquidate: {intel.opportunityMatrixCounts.slowLiquidate}</span>
        </div>
      </div>

      <div className="dyno2-box">
        <table className="dyno2-table">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Category</th>
              <th>Stock</th>
              <th>DRR</th>
              <th>Days Cover</th>
              <th>Est. Stockout</th>
              <th>Live Date</th>
              <th>Read-Only PO / Merchandising Explanation</th>
            </tr>
          </thead>
          <tbody>
            {tableRows.length === 0 ? (
              <tr>
                <td colSpan="8" style={{ textAlign: 'center', color: '#94a3b8', padding: '1rem' }}>
                  No SKUs flagged in this category for the selected filters.
                </td>
              </tr>
            ) : (
              tableRows.slice(0, 12).map((row) => (
                <tr key={row.sku}>
                  <td><strong>{row.sku}</strong></td>
                  <td>{row.category}</td>
                  <td>{Number(row.inventory || 0).toLocaleString('en-IN')}</td>
                  <td>{row.drr}</td>
                  <td>{row.daysOfCover !== null && row.daysOfCover !== undefined ? `${row.daysOfCover}d` : '—'}</td>
                  <td>{row.estStockoutDate ? String(row.estStockoutDate) : '—'}</td>
                  <td>{row.liveDate ? (row.liveDate instanceof Date ? row.liveDate.toISOString().slice(0, 10) : String(row.liveDate)) : <span className="dyno2-warn">Missing</span>}</td>
                  <td style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>{row.advisoryExplanation}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};
