import React, { useState } from 'react';
import {
  Home,
  DollarSign,
  BarChart2,
  Target,
  Package,
  Layers,
  Globe,
  Star,
  Database,
  Cpu,
  FileText,
  RefreshCw,
  Users,
  ChevronDown,
  ChevronRight,
  Sparkles,
  Activity,
  Radar,
  CheckCircle2,
  TrendingUp,
} from 'lucide-react';
import './DynoSidebar.css';

const SMART_INTELLIGENCE_ITEMS = [
  { page: 'dyno_pulse', label: 'Dyno Pulse', icon: Activity },
  { page: 'dyno_radar', label: 'Dyno Radar', icon: Radar },
  { page: 'dyno_actions', label: 'Dyno Actions', icon: CheckCircle2 },
  { page: 'dyno_predict', label: 'Dyno Predict', icon: TrendingUp },
  { page: 'dyno_ai', label: 'Dyno AI', icon: Sparkles },
];

export const DynoSidebar = ({
  activePage,
  isCurrentViewDenied,
  hasSectionAccess,
  canOperate,
  userRole,
  isMobileMenuOpen,
  onNavigate,
}) => {
  const [collapsedGroups, setCollapsedGroups] = useState({});

  const toggleGroup = (key) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const groups = [
    {
      key: 'business',
      title: 'BUSINESS OVERVIEW',
      items: [
        { page: 'dashboard', label: 'Executive Dashboard', icon: Home, visible: hasSectionAccess('dashboard') },
        { page: 'finance', label: 'Finance & Profitability', icon: DollarSign, visible: hasSectionAccess('finance') },
        { page: 'trends', label: 'Sales Intelligence', icon: BarChart2, visible: hasSectionAccess('trends') },
        { page: 'goals', label: 'Business Planning', icon: Target, visible: hasSectionAccess('goals') },
      ],
    },
    {
      key: 'product',
      title: 'PRODUCT & OPERATIONS',
      items: [
        { page: 'inventory', label: 'Merchandising & Inventory', icon: Package, visible: hasSectionAccess('inventory') },
        { page: 'product_level', label: 'Product 360°', icon: Layers, visible: hasSectionAccess('product_level') },
        { page: 'insights', label: 'Marketplace Analytics', icon: Globe, visible: hasSectionAccess('insights') },
      ],
    },
    {
      key: 'growth',
      title: 'GROWTH INTELLIGENCE',
      items: [
        { page: 'insights', label: 'Performance Intelligence', icon: Star, visible: hasSectionAccess('insights'), secondary: true },
        { page: 'previous_years', label: 'Historical Intelligence', icon: Database, visible: hasSectionAccess('previous_years') },
      ],
    },
    {
      key: 'system',
      title: 'SYSTEM & MANAGEMENT',
      items: [
        { page: 'intelli_report', label: 'Intelligent Reports', icon: Cpu, visible: hasSectionAccess('intelli_report') },
        { page: 'raw_files', label: 'Data Management', icon: FileText, visible: canOperate },
        { page: 'reco', label: 'Reconciliation Centre', icon: RefreshCw, visible: canOperate },
        { page: 'user_management', label: 'Admin & Access Control', icon: Users, visible: userRole === 'admin' },
      ],
    },
  ];

  return (
    <nav className={`nav-menu dyno-v2-nav ${isMobileMenuOpen ? 'open' : ''}`} aria-label="DYNO 2.0 Navigation">
      {groups.map((grp) => {
        const visibleItems = grp.items.filter((i) => i.visible);
        if (visibleItems.length === 0) return null;
        const isCollapsed = Boolean(collapsedGroups[grp.key]);
        return (
          <div className="dyno-nav-group" key={grp.key}>
            <button
              type="button"
              className="dyno-nav-group-header"
              onClick={() => toggleGroup(grp.key)}
              aria-expanded={!isCollapsed}
            >
              <span>{grp.title}</span>
              {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
            {!isCollapsed && (
              <div className="dyno-nav-group-items">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = !isCurrentViewDenied && activePage === item.page && !item.secondary;
                  return (
                    <div
                      key={`${grp.key}-${item.page}-${item.label}`}
                      className={`nav-item dyno-v2-nav-item ${isActive ? 'active' : ''}`}
                      onClick={() => onNavigate(item.page)}
                    >
                      <Icon size={18} />
                      <span>{item.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {/* DYNO 2.0 Master Prompt 2 — Active Smart Intelligence Group */}
      {hasSectionAccess('dyno_pulse') && (
        <div className="dyno-nav-group dyno-nav-group-reserved">
          <button
            type="button"
            className="dyno-nav-group-header"
            onClick={() => toggleGroup('smart')}
            aria-expanded={!collapsedGroups.smart}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
              <Sparkles size={12} /> SMART INTELLIGENCE
            </span>
            {collapsedGroups.smart ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </button>
          {!collapsedGroups.smart && (
            <div className="dyno-nav-group-items">
              {SMART_INTELLIGENCE_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = !isCurrentViewDenied && activePage === item.page;
                return (
                  <div
                    key={item.page}
                    className={`nav-item dyno-v2-nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => onNavigate(item.page)}
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </nav>
  );
};
