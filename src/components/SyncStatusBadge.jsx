import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, XCircle, Clock, Database } from 'lucide-react';

function formatISTTime(isoOrDate) {
  if (!isoOrDate) return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }) + ' IST';
}

function formatFreshness(seconds) {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return 'Unknown';
  if (seconds < 60) return `${seconds}s ago`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ${seconds % 60}s ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m ago`;
}

export const SyncStatusBadge = ({
  syncStatus = null,
  frontendRefreshTime = null,
  isSyncing = false,
  syncError = null,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const inProgress = Boolean(isSyncing || syncStatus?.in_progress);
  const latestFailed = Boolean(syncError || syncStatus?.latest_failed || syncStatus?.health === 'failed');
  const health = inProgress
    ? 'syncing'
    : latestFailed
      ? 'failed'
      : syncStatus?.health === 'healthy'
        ? 'healthy'
        : 'delayed';

  const toneMap = {
    healthy: {
      dot: '#00f2c4',
      bg: 'rgba(0, 242, 196, 0.10)',
      border: 'rgba(0, 242, 196, 0.35)',
      text: '#a7f3d0',
      label: 'Live',
      Icon: CheckCircle2,
    },
    syncing: {
      dot: '#ba54f5',
      bg: 'rgba(186, 84, 245, 0.16)',
      border: 'rgba(186, 84, 245, 0.45)',
      text: '#e9d5ff',
      label: 'Syncing',
      Icon: RefreshCw,
    },
    delayed: {
      dot: '#fbbf24',
      bg: 'rgba(245, 158, 11, 0.12)',
      border: 'rgba(245, 158, 11, 0.38)',
      text: '#fde68a',
      label: 'Delayed',
      Icon: AlertTriangle,
    },
    failed: {
      dot: '#f87171',
      bg: 'rgba(239, 68, 68, 0.14)',
      border: 'rgba(239, 68, 68, 0.45)',
      text: '#fecaca',
      label: 'Sync Failed',
      Icon: XCircle,
    },
  };

  const t = toneMap[health];
  const lastUniwareSync = syncStatus?.last_success_at || null;
  const freshnessLabel = syncStatus?.freshness_seconds !== undefined && syncStatus?.freshness_seconds !== null
    ? formatFreshness(syncStatus.freshness_seconds)
    : (frontendRefreshTime ? formatISTTime(frontendRefreshTime) : 'Pending');

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Click for live Uniware synchronization status & freshness details"
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.45rem',
          padding: '0.4rem 0.75rem',
          background: t.bg,
          border: `1px solid ${t.border}`,
          borderRadius: '8px',
          color: t.text,
          fontSize: '0.78rem',
          fontWeight: 600,
          cursor: 'pointer',
          whiteSpace: 'nowrap',
          transition: 'all 0.2s ease',
        }}
      >
        <span
          style={{
            width: '8px',
            height: '8px',
            borderRadius: '999px',
            background: t.dot,
            boxShadow: `0 0 8px ${t.dot}`,
            flexShrink: 0,
          }}
        />
        <span>{t.label}</span>
        <span style={{ opacity: 0.78, fontWeight: 500, fontSize: '0.74rem' }}>
          · {inProgress ? 'Updating…' : freshnessLabel}
        </span>
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 8px)',
            right: 0,
            width: '320px',
            zIndex: 9999,
            background: 'linear-gradient(155deg, rgba(31, 33, 52, 0.99), rgba(22, 23, 38, 0.99))',
            border: '1px solid rgba(186, 84, 245, 0.42)',
            borderRadius: '12px',
            padding: '0.9rem 1rem',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.55)',
            color: '#e2e8f0',
            fontSize: '0.78rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.65rem', paddingBottom: '0.5rem', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
            <span style={{ fontWeight: 700, color: '#fff', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Database size={13} color="#ba54f5" /> Live Sync Status
            </span>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, color: t.dot, textTransform: 'uppercase' }}>
              {health}
            </span>
          </div>

          <div style={{ display: 'grid', gap: '0.45rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#94a3b8' }}>Uniware Connection</span>
              <strong style={{ color: syncStatus?.uniware_connected ? '#00f2c4' : latestFailed ? '#f87171' : '#fbbf24' }}>
                {syncStatus?.uniware_connected ? 'Connected' : syncStatus?.uniware_configured === false ? 'Not Configured' : latestFailed ? 'Error' : 'Standby'}
              </strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#94a3b8' }}>Last Uniware Sync</span>
              <strong style={{ color: '#fff' }}>{formatISTTime(lastUniwareSync)}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#94a3b8' }}>Dashboard Refresh</span>
              <strong style={{ color: '#cbd5e1' }}>{formatISTTime(frontendRefreshTime)}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#94a3b8' }}>Data Freshness</span>
              <strong>{inProgress ? 'Syncing now…' : formatFreshness(syncStatus?.freshness_seconds)}</strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#94a3b8' }}>Records Processed</span>
              <strong>
                {(syncStatus?.orders_processed ?? 0).toLocaleString('en-IN')} orders · {(syncStatus?.rows_processed ?? 0).toLocaleString('en-IN')} items
              </strong>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span style={{ color: '#94a3b8' }}>Sync Mode / Cycle</span>
              <strong>
                {syncStatus?.last_mode || 'incremental'} · {Math.round((syncStatus?.interval_seconds || 120) / 60)}m
              </strong>
            </div>

            {syncStatus?.next_scheduled_at && (
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Clock size={11} /> Next Scheduled
                </span>
                <strong>{formatISTTime(syncStatus.next_scheduled_at)}</strong>
              </div>
            )}

            {(syncError || syncStatus?.last_failure) && (
              <div style={{
                marginTop: '0.35rem',
                padding: '0.5rem 0.6rem',
                borderRadius: '8px',
                background: 'rgba(239, 68, 68, 0.12)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#fecaca',
                fontSize: '0.73rem',
              }}>
                <div style={{ fontWeight: 700, marginBottom: '2px' }}>
                  Last Sync Failure {syncStatus?.last_failure?.at ? `(${formatISTTime(syncStatus.last_failure.at)})` : ''}
                </div>
                <div style={{ opacity: 0.9 }}>
                  {syncError || syncStatus?.last_failure?.message || syncStatus?.last_failure?.error_type || 'Synchronization error'}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
