import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Users,
  UserPlus,
  Search,
  Shield,
  KeyRound,
  UserCheck,
  UserX,
  Ban,
  Edit3,
  X,
  Eye,
  EyeOff,
  Copy,
  Check,
  RefreshCw,
  Clock,
  FileText
} from 'lucide-react';
import {
  ASSIGNABLE_ROLES,
  DASHBOARD_SECTIONS,
  DYNO_PERMISSION_GROUPS,
  EDITOR_ELIGIBLE_KEYS,
  PERMISSION_LABEL_MAP,
  READER_ELIGIBLE_KEYS,
  adminCreateUser,
  adminFetchAuditLogs,
  adminFetchUsers,
  adminResetUserPassword,
  adminRevokeUserAccess,
  adminUpdateUser,
  adminUpdateUserStatus,
  generateStrongPassword,
  getRoleDisplayLabel
} from '../auth/authClient';
import './UserManagementSection.css';

const SECTION_LABEL_MAP = PERMISSION_LABEL_MAP;
const getEligibleKeysForRole = (role) => (role === 'editor' ? EDITOR_ELIGIBLE_KEYS : READER_ELIGIBLE_KEYS);
const isSectionEligibleForRole = (sec, role) => (role === 'editor' ? Boolean(sec.editorEligible) : Boolean(sec.readerEligible));

const GroupedPermissionPicker = ({ role, selectedPermissions, onChangePermissions }) => {
  const eligibleKeys = getEligibleKeysForRole(role);
  const selectedEligibleCount = selectedPermissions.filter((k) => eligibleKeys.includes(k)).length;

  const toggleSingle = (key) => {
    if (!eligibleKeys.includes(key)) return;
    if (selectedPermissions.includes(key)) {
      onChangePermissions(selectedPermissions.filter((p) => p !== key));
    } else {
      onChangePermissions([...selectedPermissions, key]);
    }
  };

  const toggleCategory = (group) => {
    const groupEligible = group.sections.filter((s) => isSectionEligibleForRole(s, role)).map((s) => s.key);
    if (groupEligible.length === 0) return;
    const allSelected = groupEligible.every((k) => selectedPermissions.includes(k));
    if (allSelected) {
      onChangePermissions(selectedPermissions.filter((k) => !groupEligible.includes(k)));
    } else {
      const next = new Set(selectedPermissions);
      groupEligible.forEach((k) => next.add(k));
      onChangePermissions(Array.from(next));
    }
  };

  return (
    <div>
      <div className="um-perm-header" style={{ marginBottom: '0.75rem' }}>
        <label style={{ margin: 0 }}>
          Authorized DYNO 2.0 Sections ({selectedEligibleCount} / {eligibleKeys.length} eligible selected)
        </label>
        <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="um-secondary-btn"
            onClick={() => onChangePermissions([...eligibleKeys])}
          >
            Select All Eligible Sections
          </button>
          <button
            type="button"
            className="um-secondary-btn"
            onClick={() => onChangePermissions([])}
          >
            Clear All
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        {DYNO_PERMISSION_GROUPS.map((group) => {
          const groupEligible = group.sections.filter((s) => isSectionEligibleForRole(s, role)).map((s) => s.key);
          const groupSelectedCount = groupEligible.filter((k) => selectedPermissions.includes(k)).length;
          const allGroupSelected = groupEligible.length > 0 && groupSelectedCount === groupEligible.length;

          return (
            <div
              key={group.key}
              style={{
                border: group.isSmart ? '1px solid rgba(186, 84, 245, 0.35)' : '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '10px',
                padding: '0.75rem',
                background: group.isSmart ? 'rgba(186, 84, 245, 0.05)' : 'rgba(255, 255, 255, 0.015)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem', gap: '0.5rem' }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: group.isSmart ? '#d8b4fe' : '#e2e8f0' }}>
                  {group.title}{' '}
                  <span style={{ fontWeight: 500, color: '#94a3b8' }}>
                    ({groupSelectedCount}/{groupEligible.length} eligible)
                  </span>
                </div>
                {groupEligible.length > 0 && (
                  <button
                    type="button"
                    className="um-secondary-btn"
                    style={{ padding: '0.2rem 0.6rem', fontSize: '0.72rem' }}
                    onClick={() => toggleCategory(group)}
                  >
                    {allGroupSelected ? 'Clear Category' : 'Select Category'}
                  </button>
                )}
              </div>

              <div className="um-perm-grid">
                {group.sections.map((sec) => {
                  const eligible = isSectionEligibleForRole(sec, role);
                  const checked = eligible && selectedPermissions.includes(sec.key);
                  return (
                    <label
                      key={sec.key}
                      className={`um-perm-item ${checked ? 'checked' : ''} ${!eligible ? 'locked' : ''}`}
                      style={!eligible ? { opacity: 0.52, cursor: 'not-allowed' } : undefined}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!eligible}
                        onChange={() => toggleSingle(sec.key)}
                      />
                      <div>
                        <div className="um-perm-label" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                          <span>{sec.label}</span>
                          {sec.isNewV2 && (
                            <span style={{ fontSize: '0.64rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(186, 84, 245, 0.22)', color: '#e9d5ff' }}>
                              DYNO 2.0
                            </span>
                          )}
                          {sec.adminOnly && (
                            <span style={{ fontSize: '0.64rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(253, 93, 147, 0.18)', color: '#fda4af' }}>
                              Admin Only
                            </span>
                          )}
                          {sec.editorOnly && !eligible && (
                            <span style={{ fontSize: '0.64rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(251, 191, 36, 0.16)', color: '#fde68a' }}>
                              Editor / Admin Only
                            </span>
                          )}
                        </div>
                        <div className="um-perm-desc">{sec.description}</div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const formatDateTime = (iso) => {
  if (!iso) return 'Never';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return 'Never';
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return 'Never';
  }
};

export const UserManagementSection = ({ adminToken }) => {
  const [activeSubTab, setActiveSubTab] = useState('users'); // 'users' | 'audit'
  const [users, setUsers] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [banner, setBanner] = useState(null); // { type: 'success' | 'error', message }

  // Create User Modal State (Default-deny permissions: [] for Reader; auto-all for Full Access Editor)
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role: 'reader',
    status: 'active',
    permissions: []
  });
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);

  // Edit User & Permissions Modal State
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({
    full_name: '',
    email: '',
    role: 'reader',
    status: 'active',
    permissions: []
  });
  const [switchedFromEditorToReader, setSwitchedFromEditorToReader] = useState(false);

  // Reset Password Modal State
  const [resetTarget, setResetTarget] = useState(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [copiedResetPassword, setCopiedResetPassword] = useState(false);

  // Revoke Confirmation State
  const [revokeTarget, setRevokeTarget] = useState(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const showToast = (type, message) => {
    setBanner({ type, message });
    setTimeout(() => {
      setBanner((prev) => (prev && prev.message === message ? null : prev));
    }, 6000);
  };

  const loadUsers = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await adminFetchUsers({ token: adminToken });
      setUsers(res.users || []);
    } catch (err) {
      showToast('error', err.message || 'Failed to load users.');
    } finally {
      setIsLoading(false);
    }
  }, [adminToken]);

  const loadAuditLogs = useCallback(async () => {
    try {
      const res = await adminFetchAuditLogs(150, adminToken);
      setAuditLogs(res.logs || []);
    } catch (err) {
      showToast('error', err.message || 'Failed to load audit logs.');
    }
  }, [adminToken]);

  useEffect(() => {
    loadUsers();
    loadAuditLogs();
  }, [loadUsers, loadAuditLogs]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (!q) return true;
      const permLabels = (u.permissions || []).map((k) => SECTION_LABEL_MAP[k] || k).join(' ');
      const roleLabel = getRoleDisplayLabel(u.role);
      const haystack = `${u.full_name} ${u.email} ${u.role} ${roleLabel} ${u.status} ${permLabels}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [users, searchQuery, statusFilter, roleFilter]);

  const stats = useMemo(() => {
    const total = users.length;
    const editors = users.filter((u) => u.role === 'editor').length;
    const active = users.filter((u) => u.status === 'active').length;
    const inactive = total - active;
    return { total, editors, active, inactive, auditCount: auditLogs.length };
  }, [users, auditLogs]);

  // --- CREATE USER ---
  const openCreateModal = () => {
    setModalError('');
    setCopiedPassword(false);
    setShowCreatePassword(false);
    setCreateForm({
      full_name: '',
      email: '',
      password: generateStrongPassword(12),
      role: 'reader',
      status: 'active',
      permissions: [] // Strict default-deny for Reader
    });
    setIsCreateOpen(true);
  };

  const handleCreateRoleChange = (nextRole) => {
    setCreateForm((prev) => ({
      ...prev,
      role: nextRole,
      // Default Editor to all eligible sections (customizable); reset Reader to strict default-deny
      permissions: nextRole === 'editor' ? [...EDITOR_ELIGIBLE_KEYS] : []
    }));
  };

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setModalError('');
    setIsSubmitting(true);
    try {
      const eligible = getEligibleKeysForRole(createForm.role);
      const payload = {
        ...createForm,
        permissions: createForm.permissions.filter((k) => eligible.includes(k))
      };
      const res = await adminCreateUser(payload, adminToken);
      setIsCreateOpen(false);
      showToast(
        'success',
        `${getRoleDisplayLabel(res.user.role)} account created for ${res.user.full_name} (${res.user.email}). First-login password change is enforced.`
      );
      await Promise.all([loadUsers(), loadAuditLogs()]);
    } catch (err) {
      setModalError(err.message || 'Could not create user.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- EDIT USER & PERMISSIONS ---
  const openEditModal = (u) => {
    setModalError('');
    setEditingUser(u);
    setSwitchedFromEditorToReader(false);
    const normRole = u.role === 'editor' ? 'editor' : 'reader';
    const eligible = getEligibleKeysForRole(normRole);
    const existingPerms = Array.isArray(u.permissions) ? u.permissions.filter((k) => eligible.includes(k)) : [];
    setEditForm({
      full_name: u.full_name,
      email: u.email,
      role: normRole,
      status: u.status,
      permissions: existingPerms
    });
  };

  const handleEditRoleChange = (nextRole) => {
    setModalError('');
    if (nextRole === 'editor') {
      setSwitchedFromEditorToReader(false);
      setEditForm((prev) => ({
        ...prev,
        role: 'editor',
        permissions: prev.permissions.length > 0 ? prev.permissions : [...EDITOR_ELIGIBLE_KEYS]
      }));
    } else {
      const wasEditor = editingUser?.role === 'editor' || editForm.role === 'editor';
      if (wasEditor) {
        setSwitchedFromEditorToReader(true);
        // Require explicit section selection when switching from Editor to Reader
        setEditForm((prev) => ({
          ...prev,
          role: 'reader',
          permissions: []
        }));
      } else {
        setEditForm((prev) => ({
          ...prev,
          role: 'reader',
          permissions: prev.permissions.filter((k) => READER_ELIGIBLE_KEYS.includes(k))
        }));
      }
    }
  };

  const handleEditSubmit = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    setModalError('');
    setIsSubmitting(true);
    try {
      const eligible = getEligibleKeysForRole(editForm.role);
      const payload = {
        ...editForm,
        permissions: editForm.permissions.filter((k) => eligible.includes(k))
      };
      await adminUpdateUser(editingUser.id, payload, adminToken);
      setEditingUser(null);
      setSwitchedFromEditorToReader(false);
      showToast(
        'success',
        `Updated role (${getRoleDisplayLabel(payload.role)}) and permissions for ${editForm.email}. Changes apply immediately.`
      );
      await Promise.all([loadUsers(), loadAuditLogs()]);
    } catch (err) {
      setModalError(err.message || 'Could not update user.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- ACTIVATE / DEACTIVATE ---
  const handleToggleStatus = async (u) => {
    const nextStatus = u.status === 'active' ? 'inactive' : 'active';
    try {
      await adminUpdateUserStatus(u.id, nextStatus, adminToken);
      showToast(
        'success',
        nextStatus === 'inactive'
          ? `Deactivated ${u.email} and terminated all active sessions.`
          : `Activated ${u.email}.`
      );
      await Promise.all([loadUsers(), loadAuditLogs()]);
    } catch (err) {
      showToast('error', err.message || 'Could not update status.');
    }
  };

  // --- RESET PASSWORD ---
  const openResetModal = (u) => {
    setModalError('');
    setCopiedResetPassword(false);
    setShowResetPassword(false);
    setResetPasswordVal(generateStrongPassword(12));
    setResetTarget(u);
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    if (!resetTarget) return;
    setModalError('');
    setIsSubmitting(true);
    try {
      await adminResetUserPassword(resetTarget.id, resetPasswordVal, adminToken);
      const emailLabel = resetTarget.email;
      setResetTarget(null);
      setResetPasswordVal('');
      showToast('success', `Password reset for ${emailLabel}. Existing sessions were revoked and password change is required on next login.`);
      await Promise.all([loadUsers(), loadAuditLogs()]);
    } catch (err) {
      setModalError(err.message || 'Could not reset password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // --- REVOKE ACCESS ---
  const handleConfirmRevoke = async () => {
    if (!revokeTarget) return;
    setIsSubmitting(true);
    setModalError('');
    try {
      await adminRevokeUserAccess(revokeTarget.id, true, adminToken);
      const emailLabel = revokeTarget.email;
      setRevokeTarget(null);
      showToast('success', `Revoked all permissions, deactivated account, and terminated active sessions for ${emailLabel}.`);
      await Promise.all([loadUsers(), loadAuditLogs()]);
    } catch (err) {
      setModalError(err.message || 'Could not revoke access.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const copyToClipboard = async (text, setter) => {
    try {
      await navigator.clipboard.writeText(text);
      setter(true);
      setTimeout(() => setter(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="um-container">
      {/* KPI Strip */}
      <div className="um-kpi-grid">
        <div className="um-kpi-card">
          <div>
            <div className="um-kpi-label">Registered Users</div>
            <div className="um-kpi-value">{stats.total}</div>
            <div style={{ fontSize: '0.73rem', color: '#94a3b8', marginTop: '2px' }}>
              {stats.editors} Editor{stats.editors === 1 ? '' : 's'} • {stats.total - stats.editors} Reader{(stats.total - stats.editors) === 1 ? '' : 's'}
            </div>
          </div>
          <div className="um-kpi-icon" style={{ background: 'rgba(186, 84, 245, 0.14)', color: '#ba54f5' }}>
            <Users size={22} />
          </div>
        </div>
        <div className="um-kpi-card">
          <div>
            <div className="um-kpi-label">Active Accounts</div>
            <div className="um-kpi-value" style={{ color: '#00f2c4' }}>{stats.active}</div>
          </div>
          <div className="um-kpi-icon" style={{ background: 'rgba(0, 242, 196, 0.12)', color: '#00f2c4' }}>
            <UserCheck size={22} />
          </div>
        </div>
        <div className="um-kpi-card">
          <div>
            <div className="um-kpi-label">Inactive / Revoked</div>
            <div className="um-kpi-value" style={{ color: '#fd5d93' }}>{stats.inactive}</div>
          </div>
          <div className="um-kpi-icon" style={{ background: 'rgba(253, 93, 147, 0.12)', color: '#fd5d93' }}>
            <UserX size={22} />
          </div>
        </div>
        <div className="um-kpi-card">
          <div>
            <div className="um-kpi-label">Audit Events</div>
            <div className="um-kpi-value" style={{ color: '#60a5fa' }}>{stats.auditCount}</div>
          </div>
          <div className="um-kpi-icon" style={{ background: 'rgba(29, 140, 248, 0.14)', color: '#60a5fa' }}>
            <Shield size={22} />
          </div>
        </div>
      </div>

      {/* Notification Banner */}
      {banner && (
        <div className={`um-banner ${banner.type}`}>
          <span>{banner.message}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="um-toolbar">
        <div className="um-toolbar-left">
          <div className="um-tab-group">
            <button
              type="button"
              className={`um-tab-btn ${activeSubTab === 'users' ? 'active' : ''}`}
              onClick={() => setActiveSubTab('users')}
            >
              <Users size={15} />
              Registered Users ({users.length})
            </button>
            <button
              type="button"
              className={`um-tab-btn ${activeSubTab === 'audit' ? 'active' : ''}`}
              onClick={() => {
                setActiveSubTab('audit');
                loadAuditLogs();
              }}
            >
              <FileText size={15} />
              Audit Log ({auditLogs.length})
            </button>
          </div>

          {activeSubTab === 'users' && (
            <>
              <div className="um-search-wrap">
                <Search size={15} className="um-search-icon" />
                <input
                  type="text"
                  className="um-search-input"
                  placeholder="Search by name, email, or section..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <select
                className="um-select"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="all">All Roles</option>
                <option value="editor">Full Access (Editor)</option>
                <option value="reader">Reader (View Only)</option>
              </select>
              <select
                className="um-select"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Statuses</option>
                <option value="active">Active Only</option>
                <option value="inactive">Inactive Only</option>
              </select>
            </>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
          <button
            type="button"
            className="um-secondary-btn"
            onClick={() => {
              loadUsers();
              loadAuditLogs();
            }}
            title="Refresh user list"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          <button type="button" className="um-primary-btn" onClick={openCreateModal}>
            <UserPlus size={16} />
            Create User
          </button>
        </div>
      </div>

      {/* USERS TABLE */}
      {activeSubTab === 'users' ? (
        <div className="um-table-card">
          <div className="um-table-scroll">
            <table className="um-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Assigned Sections</th>
                  <th>Created</th>
                  <th>Last Login</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#9a9a9a' }}>
                      Loading registered users...
                    </td>
                  </tr>
                ) : filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ textAlign: 'center', padding: '2.5rem', color: '#9a9a9a' }}>
                      {users.length === 0
                        ? 'No users created yet. Click "Create User" to add a Reader or Full Access (Editor) account.'
                        : 'No users match your current search filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <div className="um-user-name">{u.full_name}</div>
                        <div className="um-user-email">{u.email}</div>
                      </td>
                      <td>
                        <span className={`um-badge ${u.role === 'editor' ? 'um-badge-editor' : 'um-badge-role'}`}>
                          {getRoleDisplayLabel(u.role)}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                          <span className={`um-badge ${u.status === 'active' ? 'um-badge-active' : 'um-badge-inactive'}`}>
                            {u.status === 'active' ? 'Active' : 'Inactive'}
                          </span>
                          {u.must_change_password && (
                            <span className="um-badge um-badge-warn">Password Reset Pending</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="um-section-pills">
                          {u.permissions && u.permissions.length > 0 ? (
                            u.permissions.map((perm) => (
                              <span key={perm} className={u.role === 'editor' ? 'um-section-pill-editor' : 'um-section-pill'}>
                                {SECTION_LABEL_MAP[perm] || perm}
                              </span>
                            ))
                          ) : (
                            <span className="um-section-pill-none">No Sections Assigned</span>
                          )}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem', color: '#94a3b8' }}>
                        {formatDateTime(u.created_at)}
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem', color: '#94a3b8' }}>
                        {formatDateTime(u.last_login_at)}
                      </td>
                      <td>
                        <div className="um-actions-row">
                          <button
                            type="button"
                            className="um-icon-btn"
                            onClick={() => openEditModal(u)}
                            title="Edit user details and section permissions"
                          >
                            <Edit3 size={13} />
                            Permissions
                          </button>
                          <button
                            type="button"
                            className="um-icon-btn"
                            onClick={() => openResetModal(u)}
                            title="Reset user password"
                          >
                            <KeyRound size={13} />
                            Reset Password
                          </button>
                          <button
                            type="button"
                            className={`um-icon-btn ${u.status === 'active' ? 'danger' : 'success'}`}
                            onClick={() => handleToggleStatus(u)}
                            title={u.status === 'active' ? 'Deactivate user account' : 'Activate user account'}
                          >
                            {u.status === 'active' ? <UserX size={13} /> : <UserCheck size={13} />}
                            {u.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            className="um-icon-btn danger"
                            onClick={() => {
                              setModalError('');
                              setRevokeTarget(u);
                            }}
                            title="Revoke all permissions and active sessions"
                          >
                            <Ban size={13} />
                            Revoke
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* AUDIT LOG TABLE */
        <div className="um-table-card">
          <div className="um-table-scroll">
            <table className="um-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Administrator</th>
                  <th>Affected User</th>
                  <th>Action</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan="5" style={{ textAlign: 'center', padding: '2.5rem', color: '#9a9a9a' }}>
                      No audit events recorded yet.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: '0.8rem', color: '#94a3b8' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                          <Clock size={13} />
                          {formatDateTime(log.created_at)}
                        </span>
                      </td>
                      <td style={{ fontSize: '0.83rem', color: '#e2e8f0' }}>{log.admin_email}</td>
                      <td style={{ fontSize: '0.83rem', color: '#ffffff', fontWeight: 600 }}>{log.target_user_email}</td>
                      <td>
                        <span className="um-audit-action">{log.action}</span>
                      </td>
                      <td style={{ fontSize: '0.78rem', color: '#94a3b8', maxWidth: '340px' }}>
                        {log.details && Object.keys(log.details).length > 0
                          ? Object.entries(log.details)
                              .map(([k, v]) => `${k}: ${Array.isArray(v) ? (v.length ? v.map((s) => SECTION_LABEL_MAP[s] || s).join(', ') : 'None') : String(v)}`)
                              .join(' • ')
                          : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== CREATE USER MODAL ==================== */}
      {isCreateOpen && (
        <div className="um-modal-overlay" onClick={() => !isSubmitting && setIsCreateOpen(false)}>
          <div className="um-modal" onClick={(e) => e.stopPropagation()}>
            <div className="um-modal-header">
              <h3>Create Dashboard User</h3>
              <button type="button" className="um-close-btn" onClick={() => setIsCreateOpen(false)}>
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div className="um-banner error" style={{ marginBottom: '1rem' }}>
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleCreateSubmit}>
              <div className="um-form-grid">
                <div className="um-field">
                  <label>Full Name *</label>
                  <input
                    type="text"
                    className="um-input"
                    required
                    placeholder="e.g. Priya Sharma"
                    value={createForm.full_name}
                    onChange={(e) => setCreateForm((p) => ({ ...p, full_name: e.target.value }))}
                  />
                </div>
                <div className="um-field">
                  <label>Email Address / Login ID *</label>
                  <input
                    type="email"
                    className="um-input"
                    required
                    placeholder="e.g. priya@purpleunited.in"
                    value={createForm.email}
                    onChange={(e) => setCreateForm((p) => ({ ...p, email: e.target.value }))}
                  />
                </div>
                <div className="um-field full">
                  <label>Initial Temporary Password * (User must change on first login)</label>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <div style={{ position: 'relative', flex: 1 }}>
                      <input
                        type={showCreatePassword ? 'text' : 'password'}
                        className="um-input"
                        required
                        minLength={8}
                        value={createForm.password}
                        onChange={(e) => setCreateForm((p) => ({ ...p, password: e.target.value }))}
                        style={{ paddingRight: '2.4rem' }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowCreatePassword((v) => !v)}
                        style={{
                          position: 'absolute', right: '0.7rem', top: '50%', transform: 'translateY(-50%)',
                          background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer'
                        }}
                      >
                        {showCreatePassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                    <button
                      type="button"
                      className="um-secondary-btn"
                      onClick={() => setCreateForm((p) => ({ ...p, password: generateStrongPassword(12) }))}
                    >
                      Generate
                    </button>
                    <button
                      type="button"
                      className="um-secondary-btn"
                      onClick={() => copyToClipboard(createForm.password, setCopiedPassword)}
                      title="Copy temporary password"
                    >
                      {copiedPassword ? <Check size={14} color="#00f2c4" /> : <Copy size={14} />}
                    </button>
                  </div>
                </div>
                <div className="um-field">
                  <label>Role *</label>
                  <select
                    className="um-select"
                    value={createForm.role}
                    onChange={(e) => handleCreateRoleChange(e.target.value)}
                  >
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r.key} value={r.key}>{r.label}</option>
                    ))}
                  </select>
                </div>
                <div className="um-field">
                  <label>Account Status</label>
                  <select
                    className="um-select"
                    value={createForm.status}
                    onChange={(e) => setCreateForm((p) => ({ ...p, status: e.target.value }))}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>

                {/* Section Permissions */}
                <div className="um-field full" style={{ marginTop: '0.5rem' }}>
                  {createForm.role === 'editor' && (
                    <div className="um-role-notice editor-info">
                      <strong>Full Access (Editor):</strong> Automatically grants all dashboard sections, Excel uploads, Finance cancellation uploads, data editing, and report downloads. <strong>User Management remains Administrator-only.</strong>
                    </div>
                  )}
                  <GroupedPermissionPicker
                    role={createForm.role}
                    selectedPermissions={createForm.permissions}
                    onChangePermissions={(next) => setCreateForm((p) => ({ ...p, permissions: next }))}
                  />
                </div>
              </div>

              <div className="um-modal-footer">
                <button type="button" className="um-secondary-btn" onClick={() => setIsCreateOpen(false)} disabled={isSubmitting}>
                  Cancel
                </button>
                <button type="submit" className="um-primary-btn" disabled={isSubmitting}>
                  <UserPlus size={15} />
                  {isSubmitting ? 'Creating...' : createForm.role === 'editor' ? 'Create Editor User' : 'Create Reader User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== EDIT USER & PERMISSIONS MODAL ==================== */}
      {editingUser && (
        <div className="um-modal-overlay" onClick={() => !isSubmitting && setEditingUser(null)}>
          <div className="um-modal" onClick={(e) => e.stopPropagation()}>
            <div className="um-modal-header">
              <h3>Edit User &amp; Permissions — {editingUser.full_name}</h3>
              <button type="button" className="um-close-btn" onClick={() => setEditingUser(null)}>
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div className="um-banner error" style={{ marginBottom: '1rem' }}>
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleEditSubmit}>
              <div className="um-form-grid">
                <div className="um-field">
                  <label>Full Name *</label>
                  <input
                    type="text"
                    className="um-input"
                    required
                    value={editForm.full_name}
                    onChange={(e) => setEditForm((p) => ({ ...p, full_name: e.target.value }))}
                  />
                </div>
                <div className="um-field">
                  <label>Email Address / Login ID *</label>
                  <input
                    type="email"
                    className="um-input"
                    required
                    value={editForm.email}
                    onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))}
                  />
                </div>
                <div className="um-field">
                  <label>Role *</label>
                  <select
                    className="um-select"
                    value={editForm.role}
                    onChange={(e) => handleEditRoleChange(e.target.value)}
                  >
                    {ASSIGNABLE_ROLES.map((r) => (
                      <option key={r.key} value={r.key}>{r.label}</option>
                    ))}
                  </select>
                </div>
                <div className="um-field">
                  <label>Account Status</label>
                  <select
                    className="um-select"
                    value={editForm.status}
                    onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value }))}
                  >
                    <option value="active">Active</option>
                    <option value="inactive">Inactive</option>
                  </select>
                </div>

                <div className="um-field full" style={{ marginTop: '0.5rem' }}>
                  {editForm.role === 'editor' && (
                    <div className="um-role-notice editor-info">
                      <strong>Full Access (Editor):</strong> Grants full operational access to all dashboard sections, Excel uploads, data editing, and reports. <strong>User Management remains Administrator-only.</strong>
                    </div>
                  )}
                  {switchedFromEditorToReader && editForm.role === 'reader' && (
                    <div className="um-role-notice downgrade-warn">
                      <strong>Switching from Editor to Reader:</strong> All editing, upload, and operational write privileges will be immediately revoked upon saving. Please explicitly select the read-only sections this Reader is allowed to view below.
                    </div>
                  )}
                  <GroupedPermissionPicker
                    role={editForm.role}
                    selectedPermissions={editForm.permissions}
                    onChangePermissions={(next) => setEditForm((p) => ({ ...p, permissions: next }))}
                  />
                </div>
              </div>

              <div className="um-modal-footer">
                <button type="button" className="um-secondary-btn" onClick={() => setEditingUser(null)} disabled={isSubmitting}>
                  Cancel
                </button>
                <button type="submit" className="um-primary-btn" disabled={isSubmitting}>
                  {isSubmitting ? 'Saving...' : 'Save Permissions'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== RESET PASSWORD MODAL ==================== */}
      {resetTarget && (
        <div className="um-modal-overlay" onClick={() => !isSubmitting && setResetTarget(null)}>
          <div className="um-modal" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
            <div className="um-modal-header">
              <h3>Reset Password</h3>
              <button type="button" className="um-close-btn" onClick={() => setResetTarget(null)}>
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div className="um-banner error" style={{ marginBottom: '1rem' }}>
                <span>{modalError}</span>
              </div>
            )}

            <p style={{ fontSize: '0.86rem', color: '#cbd5e1', marginTop: 0, lineHeight: 1.5 }}>
              Resetting password for <strong>{resetTarget.full_name}</strong> ({resetTarget.email}). All active sessions will be terminated immediately and the user will be required to set a new password upon next login.
            </p>

            <form onSubmit={handleResetSubmit}>
              <div className="um-field">
                <label>New Temporary Password *</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <div style={{ position: 'relative', flex: 1 }}>
                    <input
                      type={showResetPassword ? 'text' : 'password'}
                      className="um-input"
                      required
                      minLength={8}
                      value={resetPasswordVal}
                      onChange={(e) => setResetPasswordVal(e.target.value)}
                      style={{ paddingRight: '2.4rem' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPassword((v) => !v)}
                      style={{
                        position: 'absolute', right: '0.7rem', top: '50%', transform: 'translateY(-50%)',
                        background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer'
                      }}
                    >
                      {showResetPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="um-secondary-btn"
                    onClick={() => setResetPasswordVal(generateStrongPassword(12))}
                  >
                    Generate
                  </button>
                  <button
                    type="button"
                    className="um-secondary-btn"
                    onClick={() => copyToClipboard(resetPasswordVal, setCopiedResetPassword)}
                  >
                    {copiedResetPassword ? <Check size={14} color="#00f2c4" /> : <Copy size={14} />}
                  </button>
                </div>
              </div>

              <div className="um-modal-footer">
                <button type="button" className="um-secondary-btn" onClick={() => setResetTarget(null)} disabled={isSubmitting}>
                  Cancel
                </button>
                <button type="submit" className="um-primary-btn" disabled={isSubmitting}>
                  <KeyRound size={15} />
                  {isSubmitting ? 'Resetting...' : 'Confirm Password Reset'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== REVOKE ACCESS CONFIRMATION ==================== */}
      {revokeTarget && (
        <div className="um-modal-overlay" onClick={() => !isSubmitting && setRevokeTarget(null)}>
          <div className="um-modal" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className="um-modal-header">
              <h3>Revoke User Access</h3>
              <button type="button" className="um-close-btn" onClick={() => setRevokeTarget(null)}>
                <X size={16} />
              </button>
            </div>

            {modalError && (
              <div className="um-banner error" style={{ marginBottom: '1rem' }}>
                <span>{modalError}</span>
              </div>
            )}

            <p style={{ fontSize: '0.88rem', color: '#cbd5e1', marginTop: 0, lineHeight: 1.55 }}>
              Are you sure you want to revoke all access for <strong>{revokeTarget.full_name}</strong> ({revokeTarget.email})?
              This will immediately clear all assigned dashboard sections, deactivate the account, and terminate any active sessions.
            </p>

            <div className="um-modal-footer">
              <button type="button" className="um-secondary-btn" onClick={() => setRevokeTarget(null)} disabled={isSubmitting}>
                Cancel
              </button>
              <button
                type="button"
                className="um-primary-btn"
                style={{ background: 'linear-gradient(135deg, #ef4444 0%, #fd5d93 100%)', boxShadow: '0 4px 14px rgba(239, 68, 68, 0.3)' }}
                onClick={handleConfirmRevoke}
                disabled={isSubmitting}
              >
                <Ban size={15} />
                {isSubmitting ? 'Revoking...' : 'Revoke All Access'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
