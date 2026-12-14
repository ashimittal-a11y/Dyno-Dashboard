import React, { useState } from 'react';
import { Sparkles, Send, ShieldCheck, ArrowUpRight } from 'lucide-react';
import { answerDynoAiQuestion, SUGGESTED_AI_QUESTIONS } from '../intelligence/dynoAiEngine.js';
import './DynoV2Panels.css';

export const DynoAiSection = ({
  salesData = [],
  returnData = [],
  cancellationData = [],
  uploadedFiles = [],
  fy25SalesData = [],
  inventoryMap = {},
  liveDatesMap = {},
  goals = {},
  selectedMonth = 'April',
  selectedFY = '2026',
  allowedSections = ['dashboard', 'finance', 'inventory', 'goals'],
  lastSyncTime = null,
  onNavigate,
  isSyntheticPreview = false,
  initialQuestion = '',
}) => {
  const ctx = {
    salesData, returnData, cancellationData, uploadedFiles, fy25SalesData,
    inventoryMap, liveDatesMap, goals, selectedMonth, selectedFY, allowedSections, lastSyncTime,
  };
  const [input, setInput] = useState('');
  const [history, setHistory] = useState(() => {
    if (initialQuestion) {
      return [{ q: initialQuestion, res: answerDynoAiQuestion(initialQuestion, ctx) }];
    }
    return [];
  });

  const handleAsk = (qText) => {
    const clean = String(qText || input).trim();
    if (!clean) return;
    const res = answerDynoAiQuestion(clean, ctx);
    setHistory((prev) => [{ q: clean, res }, ...prev].slice(0, 12));
    setInput('');
  };

  return (
    <div className="dashboard-content">
      <section className="dyno2-panel" aria-label="DYNO AI Business Intelligence Assistant">
        <div className="dyno2-header">
          <div>
            <div className="dyno2-eyebrow">
              DYNO AI · Ask Your Business. {isSyntheticPreview ? '· SYNTHETIC PRESENTATION DATA' : ''}
            </div>
            <h2 className="dyno2-title" style={{ fontSize: '1.4rem' }}>Permission-Aware Grounded Business Assistant</h2>
            <p className="dyno2-subtitle">
              Deterministic read-only query engine grounded strictly in verified Dyno metrics. External LLM disabled (`DYNO_V2_AI_EXTERNAL_LLM=0`) — zero external data transfer.
            </p>
          </div>
          <span className="dyno2-pill teal">
            <ShieldCheck size={13} /> Read-Only · Prompt-Injection Guard Active
          </span>
        </div>

        {/* Suggested Department Questions */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginBottom: '1rem' }}>
          {SUGGESTED_AI_QUESTIONS.map((s) => (
            <button
              key={s.q}
              type="button"
              className="dyno2-pill"
              style={{ cursor: 'pointer' }}
              onClick={() => handleAsk(s.q)}
            >
              <Sparkles size={11} /> <strong>{s.dept}:</strong> {s.q}
            </button>
          ))}
        </div>

        {/* Query Input */}
        <form
          onSubmit={(e) => { e.preventDefault(); handleAsk(input); }}
          style={{ display: 'flex', gap: '0.6rem', marginBottom: '1.15rem' }}
        >
          <input
            className="dyno2-input"
            style={{ flex: 1, padding: '0.65rem 0.9rem', fontSize: '0.9rem' }}
            placeholder="Ask about sales performance, stockout risks, returns, targets, or marketplace leaders..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <button type="submit" className="dyno2-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', padding: '0.65rem 1.2rem' }}>
            <Send size={14} /> Ask Dyno AI
          </button>
        </form>

        {/* Grounded Responses */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {history.length === 0 ? (
            <div className="dyno2-box" style={{ color: '#94a3b8', textAlign: 'center', padding: '1.5rem' }}>
              Select a suggested executive question above or ask your own question to receive a grounded, permission-checked answer.
            </div>
          ) : (
            history.map((item, idx) => (
              <div
                key={idx}
                className="dyno2-box"
                style={{
                  borderColor: item.res.blockedBySecurity || item.res.blockedByPermission
                    ? 'rgba(239, 68, 68, 0.45)'
                    : 'rgba(186, 84, 245, 0.32)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <strong style={{ color: '#e9d5ff' }}>Q: {item.q}</strong>
                  <span className="dyno2-pill">{item.res.reportingPeriod}</span>
                </div>
                <p style={{ margin: '0 0 0.75rem 0', fontSize: '0.88rem', color: '#f8fafc', lineHeight: 1.55 }}>{item.res.answer}</p>
                {item.res.metrics.length > 0 && (
                  <div className="dyno2-kpi-grid" style={{ marginBottom: '0.65rem' }}>
                    {item.res.metrics.map((m) => (
                      <div key={m.label} className="dyno2-kpi-card" style={{ padding: '0.65rem 0.8rem' }}>
                        <div className="dyno2-kpi-label">{m.label}</div>
                        <div className="dyno2-kpi-value" style={{ fontSize: '1.08rem' }}>{m.value}</div>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: '#94a3b8', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '0.5rem' }}>
                  <span><strong>Source:</strong> {item.res.dataSource} · <strong>Limitations:</strong> {item.res.missingDataLimitations}</span>
                  {onNavigate && item.res.sourceSection && (
                    <button type="button" className="dyno2-toggle-btn active" onClick={() => onNavigate(item.res.sourceSection)}>
                      Open {item.res.sourceSection} <ArrowUpRight size={12} style={{ verticalAlign: '-2px' }} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
