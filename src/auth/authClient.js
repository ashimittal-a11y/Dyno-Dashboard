/**
 * Dyno Dashboard — Frontend Auth, RBAC Permissions & User Management API Client
 */

import { supabase } from '../supabaseClient.js';

export const ADMIN_EMAIL = 'manannegi17@gmail.com';
export const READER_SESSION_KEY = 'dyno_reader_session';
export const ADMIN_SESSION_KEY = 'dyno_session';
export const CACHE_USER_KEY = 'dyno_cache_user_email';

export const ASSIGNABLE_ROLES = [
  { key: 'reader', label: 'Reader (View Only)', description: 'Read-only access to individually authorized sections' },
  { key: 'editor', label: 'Full Access (Editor)', description: 'Full operational access to all dashboard sections, uploads, edits, and reports (no User Management)' },
];

export function getRoleDisplayLabel(role) {
  if (role === 'admin') return 'Administrator';
  if (role === 'editor') return 'Full Access (Editor)';
  return 'Reader (View Only)';
}

// All 9 dashboard sections eligible for per-user reader authorization (default-deny)
export const DASHBOARD_SECTIONS = [
  { key: 'dashboard', label: 'Dashboard', slug: '/dashboard', description: 'Sales overview KPIs, charts, and SKU performance' },
  { key: 'finance', label: 'Finance', slug: '/finance', description: 'Gross vs Net revenue, returns, cancellations, unit economics (read-only)' },
  { key: 'trends', label: 'Trends', slug: '/trends', description: 'Daily & monthly sales and performance trends' },
  { key: 'insights', label: 'Insights', slug: '/insights', description: 'Top performers, channels, and category insights' },
  { key: 'inventory', label: 'Merchandising Corner', slug: '/merchandising-corner', description: 'Inventory health, DRR, and stock cover alerts (read-only)' },
  { key: 'product_level', label: 'Product Level', slug: '/product-level', description: 'SKU-level sales, sizes, and channel breakdown' },
  { key: 'goals', label: 'Target & Goals', slug: '/target-goals', description: 'FY 2026-27 target vs achievement tracking' },
  { key: 'previous_years', label: 'Previous Years', slug: '/previous-years', description: 'FY25 historical sales and comparison analytics' },
  { key: 'intelli_report', label: 'Get Report', slug: '/get-report', description: 'Generate & download reports for authorized sections' },
];

export const SMART_INTELLIGENCE_SECTIONS = [
  { key: 'dyno_pulse', label: 'Dyno Pulse', slug: '/dyno-pulse', description: 'Business health monitoring (default-deny for Readers unless explicitly authorized)' },
  { key: 'dyno_radar', label: 'Dyno Radar', slug: '/dyno-radar', description: '6-sector risk and opportunity detection (default-deny for Readers)' },
  { key: 'dyno_actions', label: 'Dyno Actions', slug: '/dyno-actions', description: 'Advisory decision queue (read-only for Readers; default-deny)' },
  { key: 'dyno_predict', label: 'Dyno Predict', slug: '/dyno-predict', description: 'Backtested forecasting & What-If simulator (default-deny for Readers)' },
  { key: 'dyno_ai', label: 'Dyno AI', slug: '/dyno-ai', description: 'Deterministic grounded business assistant (default-deny for Readers)' },
];

export const ADMIN_ONLY_SECTIONS = [
  { key: 'raw_files', label: 'Raw Files', slug: '/raw-files' },
  { key: 'reco', label: 'Reco Section', slug: '/reco' },
  { key: 'user_management', label: 'User Management', slug: '/user-management' },
];

// Authoritative DYNO 2.0 Permission Registry grouped by exact sidebar category (5 groups, 18 sections)
export const DYNO_PERMISSION_GROUPS = [
  {
    key: 'business',
    title: 'Business Overview',
    sections: [
      { key: 'dashboard', label: 'Executive Dashboard', description: 'Executive Command Centre, Sales Overview KPIs, charts & SKU performance', readerEligible: true, editorEligible: true },
      { key: 'finance', label: 'Finance & Profitability', description: 'Gross vs Net revenue, validated returns, cancellations & unit economics', readerEligible: true, editorEligible: true },
      { key: 'trends', label: 'Sales Intelligence', description: 'Daily & monthly sales performance trends and WoW/MoM/YoY momentum', readerEligible: true, editorEligible: true },
      { key: 'goals', label: 'Business Planning', description: 'FY 2026-27 target vs achievement tracking & month-end pacing', readerEligible: true, editorEligible: true },
    ],
  },
  {
    key: 'product',
    title: 'Product & Operations',
    sections: [
      { key: 'inventory', label: 'Merchandising & Inventory', description: 'Inventory health, DRR, stock cover, stockout risks & PO planning', readerEligible: true, editorEligible: true },
      { key: 'product_level', label: 'Product 360°', description: 'Unified SKU-level intelligence, sizes, returns & marketplace breakdown', readerEligible: true, editorEligible: true },
      { key: 'insights', label: 'Marketplace Analytics', description: 'Top performers, normalized marketplaces & category insights', readerEligible: true, editorEligible: true },
    ],
  },
  {
    key: 'growth',
    title: 'Growth Intelligence',
    sections: [
      { key: 'performance_intelligence', label: 'Performance Intelligence', description: 'Cross-channel growth drivers, velocity leaders & category mix', readerEligible: true, editorEligible: true, isNewV2: true },
      { key: 'd2c_growth', label: 'D2C Growth Intelligence', description: 'Dedicated D2C growth OS, simulator, profitability, AI advisor & alerts', readerEligible: true, editorEligible: true, isNewV2: true },
      { key: 'previous_years', label: 'Historical Intelligence', description: 'FY25 historical sales archive & Year-over-Year comparison analytics', readerEligible: true, editorEligible: true },
    ],
  },
  {
    key: 'smart',
    title: 'Smart Intelligence',
    isSmart: true,
    sections: [
      { key: 'dyno_pulse', label: 'Dyno Pulse', description: 'Business health monitoring & executive pulse indicators (default-deny)', readerEligible: true, editorEligible: true, isNewV2: true },
      { key: 'dyno_radar', label: 'Dyno Radar', description: '6-sector anomaly, risk & opportunity detection radar (default-deny)', readerEligible: true, editorEligible: true, isNewV2: true },
      { key: 'dyno_actions', label: 'Dyno Actions', description: 'Advisory decision queue & action tracking workflow (default-deny)', readerEligible: true, editorEligible: true, isNewV2: true },
      { key: 'dyno_predict', label: 'Dyno Predict', description: 'Backtested revenue forecasting & What-If simulator (default-deny)', readerEligible: true, editorEligible: true, isNewV2: true },
      { key: 'dyno_ai', label: 'Dyno AI', description: 'Deterministic grounded business assistant (default-deny)', readerEligible: true, editorEligible: true, isNewV2: true },
    ],
  },
  {
    key: 'system',
    title: 'System & Management',
    sections: [
      { key: 'intelli_report', label: 'Intelligent Reports', description: 'Generate & download Excel reports for authorized sections', readerEligible: true, editorEligible: true },
      { key: 'raw_files', label: 'Data Management', description: 'Upload, inspect & manage raw sales, inventory and launch files', readerEligible: false, editorEligible: true, editorOnly: true },
      { key: 'reco', label: 'Reconciliation Centre', description: 'Reconcile daily live Uniware sync against actual sales uploads', readerEligible: false, editorEligible: true, editorOnly: true },
      { key: 'user_management', label: 'Admin & Access Control', description: 'Manage users, roles, permissions & audit logs (Administrator only)', readerEligible: false, editorEligible: false, adminOnly: true },
    ],
  },
];

export const ALL_PERMISSION_SECTIONS = DYNO_PERMISSION_GROUPS.flatMap((g) => g.sections);
export const READER_ELIGIBLE_KEYS = ALL_PERMISSION_SECTIONS.filter((s) => s.readerEligible).map((s) => s.key);
export const EDITOR_ELIGIBLE_KEYS = ALL_PERMISSION_SECTIONS.filter((s) => s.editorEligible).map((s) => s.key);
export const PERMISSION_LABEL_MAP = Object.fromEntries(ALL_PERMISSION_SECTIONS.map((s) => [s.key, s.label]));

export const ALL_SECTION_SLUGS = {
  ...Object.fromEntries(DASHBOARD_SECTIONS.map((s) => [s.key, s.slug])),
  performance_intelligence: '/performance-intelligence',
  d2c_growth: '/d2c-growth-intelligence',
  ...Object.fromEntries(SMART_INTELLIGENCE_SECTIONS.map((s) => [s.key, s.slug])),
  ...Object.fromEntries(ADMIN_ONLY_SECTIONS.map((s) => [s.key, s.slug])),
};

const SLUG_TO_KEY = Object.fromEntries(
  Object.entries(ALL_SECTION_SLUGS).map(([k, v]) => [v.toLowerCase(), k])
);

export function getPageKeyFromPath(pathname) {
  if (!pathname || pathname === '/') return null;
  const clean = pathname.replace(/\/+$/, '').toLowerCase();
  if (SLUG_TO_KEY[clean]) return SLUG_TO_KEY[clean];
  // Also accept direct key paths like /previous_years or /user_management
  const rawKey = clean.replace(/^\//, '').replace(/-/g, '_');
  if (ALL_SECTION_SLUGS[rawKey]) return rawKey;
  return null;
}

export function getPathForPageKey(pageKey) {
  return ALL_SECTION_SLUGS[pageKey] || '/dashboard';
}

export function getBackendBaseUrl() {
  if (typeof window !== 'undefined') {
    const h = window.location.hostname;
    if (h === 'localhost' || h === '127.0.0.1') {
      return 'http://localhost:5001';
    }
    // Use explicit build-time override if provided, otherwise same-origin '' so
    // frontend-server.js proxies /api -> BACKEND_URL cleanly per Railway environment.
    if (import.meta?.env?.VITE_BACKEND_URL) {
      return import.meta.env.VITE_BACKEND_URL;
    }
    return '';
  }
  return 'https://backend-production-bbaa.up.railway.app';
}

export function getSavedReaderSession() {
  try {
    const raw = localStorage.getItem(READER_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    localStorage.removeItem(READER_SESSION_KEY);
    return null;
  }
}

export function saveReaderSession(sessionObj) {
  if (sessionObj) {
    localStorage.setItem(READER_SESSION_KEY, JSON.stringify(sessionObj));
  } else {
    localStorage.removeItem(READER_SESSION_KEY);
  }
}

export function getActiveBearerToken(supabaseSession) {
  const readerSess = getSavedReaderSession();
  if (readerSess && readerSess.token) {
    return readerSess.token;
  }
  if (supabaseSession && supabaseSession.access_token) {
    return supabaseSession.access_token;
  }
  try {
    const raw = localStorage.getItem(ADMIN_SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.access_token) return parsed.access_token;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function getFreshBearerToken(supabaseSession = null, { forceRefresh = false } = {}) {
  // 1. Reader / Editor backend opaque token (never uses Supabase Auth)
  const readerSess = getSavedReaderSession();
  if (readerSess && readerSess.token) {
    return readerSess.token;
  }

  // 2. Administrator Supabase Auth JWT — always ensure fresh/non-expired token
  try {
    let activeSbSession = null;
    if (!forceRefresh) {
      const { data } = await supabase.auth.getSession();
      activeSbSession = data?.session || null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const needsRefresh =
      forceRefresh ||
      !activeSbSession?.access_token ||
      (activeSbSession.expires_at && activeSbSession.expires_at <= nowSec + 60);

    if (needsRefresh) {
      let refreshedSession = null;
      const { data: refData } = await supabase.auth.refreshSession();
      if (refData?.session?.access_token) {
        refreshedSession = refData.session;
      } else {
        // Fallback: try refresh_token stored in legacy dyno_session
        try {
          const raw = localStorage.getItem(ADMIN_SESSION_KEY);
          const parsed = raw ? JSON.parse(raw) : supabaseSession;
          if (parsed?.refresh_token) {
            const { data: ref2 } = await supabase.auth.refreshSession({
              refresh_token: parsed.refresh_token,
            });
            if (ref2?.session?.access_token) {
              refreshedSession = ref2.session;
            }
          }
        } catch {
          // ignore
        }
      }
      if (refreshedSession) {
        activeSbSession = refreshedSession;
      }
    }

    if (activeSbSession?.access_token) {
      try {
        localStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(activeSbSession));
      } catch {
        // ignore storage quota errors
      }
      return activeSbSession.access_token;
    }
  } catch {
    // Fall through to synchronous fallback
  }

  return getActiveBearerToken(supabaseSession);
}

// Stage 3 Performance Optimization: Deduplicate concurrent identical GET requests
const _inFlightGetRequests = new Map();

async function apiRequest(path, { method = 'GET', body = null, token = null } = {}) {
  const upperMethod = String(method || 'GET').toUpperCase();
  if (upperMethod === 'GET') {
    const dedupKey = `${path}::${token || ''}`;
    if (_inFlightGetRequests.has(dedupKey)) {
      return _inFlightGetRequests.get(dedupKey);
    }
    const p = _apiRequestCore(path, { method: upperMethod, body, token }).finally(() => {
      _inFlightGetRequests.delete(dedupKey);
    });
    _inFlightGetRequests.set(dedupKey, p);
    return p;
  }
  return _apiRequestCore(path, { method: upperMethod, body, token });
}

async function _apiRequestCore(path, { method = 'GET', body = null, token = null } = {}) {
  const baseUrl = getBackendBaseUrl();
  const isReaderOrEditorToken =
    (typeof token === 'string' && token.startsWith('dyno_r_')) ||
    Boolean(getSavedReaderSession()?.token);
  const isLoginPath = path === '/api/auth/login';

  let authToken = token || getActiveBearerToken();
  if (!isLoginPath && !isReaderOrEditorToken) {
    const freshAdminTok = await getFreshBearerToken();
    if (freshAdminTok) {
      authToken = freshAdminTok;
    }
  }

  const execFetch = async (bearer) => {
    const headers = { 'Content-Type': 'application/json' };
    if (bearer) {
      headers['Authorization'] = `Bearer ${bearer}`;
    }
    const resp = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    let data = null;
    try {
      data = await resp.json();
    } catch {
      data = { success: false, error: `HTTP ${resp.status}` };
    }
    return { resp, data };
  };

  let { resp, data } = await execFetch(authToken);

  // If Admin JWT expired right at request time, refresh once and retry automatically
  if (!resp.ok && resp.status === 401 && !isLoginPath && !isReaderOrEditorToken) {
    const refreshedTok = await getFreshBearerToken(null, { forceRefresh: true });
    if (refreshedTok && refreshedTok !== authToken) {
      ({ resp, data } = await execFetch(refreshedTok));
    }
    if (!resp.ok && resp.status === 401) {
      const err = new Error(
        'Your administrator session has expired. Please click Logout and sign in again under Admin Mode.'
      );
      err.status = 401;
      err.code = 'ADMIN_SESSION_EXPIRED';
      throw err;
    }
  }

  if (!resp.ok) {
    const err = new Error(data?.error || `Request failed (${resp.status})`);
    err.status = resp.status;
    err.code = data?.code || 'API_ERROR';
    throw err;
  }
  return data;
}

// =============================================================================
// AUTHENTICATION APIs
// =============================================================================
export async function loginReader(email, password) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export async function fetchCurrentAuthProfile(token = null) {
  return apiRequest('/api/auth/me', { method: 'GET', token });
}

export async function logoutBackendSession(token = null) {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST', token });
  } catch {
    // Non-blocking logout
  }
}

export async function changeReaderPassword(currentPassword, newPassword, token = null) {
  return apiRequest('/api/auth/change-password', {
    method: 'POST',
    token,
    body: {
      current_password: currentPassword,
      new_password: newPassword,
    },
  });
}

// =============================================================================
// READER PERMISSION-SCOPED DATA APIs
// =============================================================================
export async function fetchReaderFilesMetadata({ section = null, refresh = false, token = null } = {}) {
  const params = new URLSearchParams();
  if (section) params.set('section', section);
  if (refresh) params.set('refresh', 'true');
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiRequest(`/api/reader/files${qs}`, { method: 'GET', token });
}

export async function fetchReaderFilesBatch(ids, { section = null, token = null } = {}) {
  return apiRequest('/api/reader/files/batch', {
    method: 'POST',
    token,
    body: { ids, ...(section ? { section } : {}) },
  });
}

export async function checkReaderSectionAccess(sectionKey, token = null) {
  return apiRequest(`/api/reader/check-access/${encodeURIComponent(sectionKey)}`, {
    method: 'GET',
    token,
  });
}

// =============================================================================
// EDITOR & ADMIN OPERATIONAL FILE MUTATION APIs (Strictly blocks Readers)
// =============================================================================
export async function editorInsertFile({ name, record_count, data, upload_date = null }, token = null) {
  return apiRequest('/api/editor/files', {
    method: 'POST',
    token,
    body: {
      name,
      record_count,
      data,
      ...(upload_date ? { upload_date } : {}),
    },
  });
}

export async function editorDeleteFile(fileId, token = null) {
  return apiRequest(`/api/editor/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    token,
  });
}

export async function editorDeleteFilesByPrefix(prefix, token = null) {
  return apiRequest('/api/editor/files/delete-by-prefix', {
    method: 'POST',
    token,
    body: { prefix },
  });
}

// =============================================================================
// ADMIN USER MANAGEMENT APIs
// =============================================================================
export async function adminFetchUsers({ q = '', status = '', token = null } = {}) {
  const params = new URLSearchParams();
  if (q) params.set('q', q);
  if (status) params.set('status', status);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiRequest(`/api/admin/users${qs}`, { method: 'GET', token });
}

export async function adminCreateUser(payload, token = null) {
  return apiRequest('/api/admin/users', { method: 'POST', body: payload, token });
}

export async function adminUpdateUser(userId, payload, token = null) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: payload,
    token,
  });
}

export async function adminUpdateUserPermissions(userId, permissions, token = null) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/permissions`, {
    method: 'PUT',
    body: { permissions },
    token,
  });
}

export async function adminUpdateUserStatus(userId, status, token = null) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'POST',
    body: { status },
    token,
  });
}

export async function adminResetUserPassword(userId, newPassword, token = null) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/reset-password`, {
    method: 'POST',
    body: { new_password: newPassword },
    token,
  });
}

export async function adminRevokeUserAccess(userId, deactivate = true, token = null) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/revoke`, {
    method: 'POST',
    body: { deactivate },
    token,
  });
}

export async function adminFetchAuditLogs(limit = 100, token = null) {
  return apiRequest(`/api/admin/audit-logs?limit=${encodeURIComponent(limit)}`, {
    method: 'GET',
    token,
  });
}

// ---------------------------------------------------------------------------
// Phase 2A.3: Authoritative Backend Feature Flags & Safe Operations API
// ---------------------------------------------------------------------------
export async function fetchFeatureFlags(token = null) {
  return apiRequest('/api/features', {
    method: 'GET',
    token,
  });
}

export async function safeRecoStage(payload, token = null) {
  return apiRequest('/api/safe-reco/stage', {
    method: 'POST',
    body: payload,
    token,
  });
}

export async function safeRecoActivate(batchId, payload = {}, token = null) {
  return apiRequest(`/api/safe-reco/${encodeURIComponent(batchId)}/activate`, {
    method: 'POST',
    body: payload,
    token,
  });
}

export async function safeRecoHistory(limit = 50, token = null) {
  return apiRequest(`/api/safe-reco/history?limit=${encodeURIComponent(limit)}`, {
    method: 'GET',
    token,
  });
}

export async function safeRecoRollback(batchId, payload = {}, token = null) {
  return apiRequest(`/api/safe-reco/${encodeURIComponent(batchId)}/rollback`, {
    method: 'POST',
    body: payload,
    token,
  });
}

export async function safeFileDeletePreview(fileId, token = null) {
  return apiRequest('/api/safe-files/delete-preview', {
    method: 'POST',
    body: { file_id: fileId },
    token,
  });
}

export async function safeFileDelete(fileId, { confirmed = true, deleteChunkGroup = true } = {}, token = null) {
  return apiRequest('/api/safe-files/delete', {
    method: 'POST',
    body: {
      file_id: fileId,
      confirmed,
      delete_chunk_group: deleteChunkGroup,
    },
    token,
  });
}

// ---------------------------------------------------------------------------
// Phase 2A.4: Shared Finance Rules API (Gated behind DYNO_V2_SHARED_FINANCE_RULES)
// ---------------------------------------------------------------------------
export async function fetchSharedFinanceRules(year = 2026, channel = null, token = null) {
  const qs = new URLSearchParams({ year: String(year) });
  if (channel) qs.set('channel', channel);
  return apiRequest(`/api/finance/rules?${qs.toString()}`, { method: 'GET', token });
}

export async function fetchSharedFinanceRulesHistory(ruleId = null, limit = 100, token = null) {
  const qs = new URLSearchParams({ limit: String(limit) });
  if (ruleId) qs.set('rule_id', ruleId);
  return apiRequest(`/api/finance/rules/history?${qs.toString()}`, { method: 'GET', token });
}

export async function createSharedFinanceRuleDraft(payload, token = null) {
  return apiRequest('/api/finance/rules/draft', { method: 'POST', body: payload, token });
}

export async function activateSharedFinanceRule(ruleId, versionId, token = null) {
  return apiRequest(`/api/finance/rules/${encodeURIComponent(ruleId)}/activate`, {
    method: 'POST',
    body: { version_id: versionId, confirmed: true },
    token,
  });
}

export async function rollbackSharedFinanceRule(ruleId, targetVersionNumber, reason = 'Manual rollback', token = null) {
  return apiRequest(`/api/finance/rules/${encodeURIComponent(ruleId)}/rollback`, {
    method: 'POST',
    body: { target_version_number: targetVersionNumber, reason, confirmed: true },
    token,
  });
}

export async function compareLocalFinanceRules(localRules, effectiveYear = 2026, token = null) {
  return apiRequest('/api/finance/rules/compare-local', {
    method: 'POST',
    body: { local_rules: localRules, effective_year: effectiveYear },
    token,
  });
}

export function generateStrongPassword(length = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!';
  const all = upper + lower + digits + symbols;
  const pick = (chars) => {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    return chars[buf[0] % chars.length];
  };
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < length) {
    chars.push(pick(all));
  }
  for (let i = chars.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    window.crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}
