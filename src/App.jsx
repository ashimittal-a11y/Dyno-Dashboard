// Dyno Dashboard v2.0 - with MN branding & Stage 3 lazy-loaded sections
import { useState, useMemo, useEffect, useRef, memo, lazy, Suspense } from 'react';
import * as XLSX from 'xlsx';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  LineChart, Line, PieChart, Pie, Cell, Sector
} from 'recharts';
import { UploadCloud, TrendingUp, TrendingDown, ShoppingBag, DollarSign, Layers, BarChart2, Home, Star, Activity, FileText, Trash2, LogOut, ChevronDown, Eye, EyeOff, Target, Menu, Search, X, PieChart as PieChartIcon, Database, Globe, Cpu, RefreshCw, Package, Calendar, FileSpreadsheet, Users, ShieldAlert, Lock, ArrowDown } from 'lucide-react';
import { supabase } from './supabaseClient';
import { SectionErrorBoundary } from './components/SectionErrorBoundary.jsx';
import { isExcludedDailySyncFile, isExcludedConfigArchiveFile, isExcludeConfigArchivesEnabled, getLastSyncTime, getCooldownRemainingSeconds, purgeRealtimeSyncForManualFile, purgeObsoleteRealtimeSync, syncRealtimeSalesToSupabase, getTodayRealtimeFileName, fetchLiveSyncStatus } from './sync/supabaseSync.js';
import { SyncStatusBadge } from './components/SyncStatusBadge.jsx';
import { analyzeUploadDuplicates, computeFileChecksum, recordUploadedFileChecksum } from './sync/uploadDuplicateDetector.js';
import { ensureItemDirectoryLoaded, updateItemDirectoryEntry, lookupItem, deduceCategoryAndDivisionFromCode, normalizeCategory } from './sales/itemDirectory.js';
import { exportCompleteSalesReport, formatDateToYYYYMMDD } from './sales/excelExport.js';
import { getCachedFiles, saveFilesToCache, pruneOldCache, clearFileCache } from './sync/dbCache.js';
import { ForcePasswordChangeModal } from './auth/ForcePasswordChangeModal.jsx';
import { DynoSidebar } from './components/DynoSidebar.jsx';

const FinanceSection = lazy(() => import('./finance/FinanceSection').then(m => ({ default: m.FinanceSection })));
const UserManagementSection = lazy(() => import('./admin/UserManagementSection.jsx').then(m => ({ default: m.UserManagementSection })));
const SafeReconciliationPreview = lazy(() => import('./reco/SafeReconciliationPreview.jsx').then(m => ({ default: m.SafeReconciliationPreview })));
const ExecutiveDashboardPanel = lazy(() => import('./components/ExecutiveDashboardPanel.jsx').then(m => ({ default: m.ExecutiveDashboardPanel })));
const MerchandisingIntelligencePanel = lazy(() => import('./components/MerchandisingIntelligencePanel.jsx').then(m => ({ default: m.MerchandisingIntelligencePanel })));
const Product360Panel = lazy(() => import('./components/Product360Panel.jsx').then(m => ({ default: m.Product360Panel })));
const SalesHistoricalPanel = lazy(() => import('./components/SalesHistoricalPanel.jsx').then(m => ({ default: m.SalesHistoricalPanel })));
const BusinessPlanningPanel = lazy(() => import('./components/BusinessPlanningPanel.jsx').then(m => ({ default: m.BusinessPlanningPanel })));
const DynoPulseSection = lazy(() => import('./components/DynoPulseSection.jsx').then(m => ({ default: m.DynoPulseSection })));
const DynoRadarSection = lazy(() => import('./components/DynoRadarSection.jsx').then(m => ({ default: m.DynoRadarSection })));
const DynoActionsSection = lazy(() => import('./components/DynoActionsSection.jsx').then(m => ({ default: m.DynoActionsSection })));
const DynoPredictSection = lazy(() => import('./components/DynoPredictSection.jsx').then(m => ({ default: m.DynoPredictSection })));
const DynoAiSection = lazy(() => import('./components/DynoAiSection.jsx').then(m => ({ default: m.DynoAiSection })));
const GrowthIntelligencePanel = lazy(() => import('./components/GrowthIntelligencePanel.jsx').then(m => ({ default: m.GrowthIntelligencePanel })));
const PerformanceIntelligenceSection = lazy(() => import('./components/PerformanceIntelligenceSection.jsx').then(m => ({ default: m.PerformanceIntelligenceSection })));
const D2CGrowthSection = lazy(() => import('./components/D2CGrowthSection.jsx').then(m => ({ default: m.D2CGrowthSection })));
import { exportDyno2IntelligentReport } from './sales/intelligentReportsExport.js';
import {
  ADMIN_EMAIL,
  CACHE_USER_KEY,
  DASHBOARD_SECTIONS,
  getPageKeyFromPath,
  getPathForPageKey,
  getSavedReaderSession,
  saveReaderSession,
  getActiveBearerToken,
  getFreshBearerToken,
  loginReader,
  fetchCurrentAuthProfile,
  logoutBackendSession,
  fetchReaderFilesMetadata,
  fetchReaderFilesBatch,
  editorInsertFile,
  editorDeleteFile,
  editorDeleteFilesByPrefix,
  fetchFeatureFlags,
  safeRecoStage,
  safeRecoActivate,
  safeRecoHistory,
  safeRecoRollback
} from './auth/authClient.js';

const GlowingLogoIcon = memo(({ size = 36, white = false }) => {
  return (
    <div 
      className={`glowing-logo-init ${white ? 'white-logo' : ''}`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
      }}
    >
      <img 
        src="/logo-icon.png" 
        alt="Purple United Kids" 
        style={{
          maxWidth: '100%',
          maxHeight: '100%',
          objectFit: 'contain',
          pointerEvents: 'none',
          display: 'block',
          filter: white ? 'brightness(0) invert(1)' : 'none',
          transition: 'all 0.3s ease'
        }} 
      />
    </div>
  );
});

const COLORS = ['#ba54f5', '#1d8cf8', '#00f2c4', '#ff8d72', '#fd5d93', '#8965e0'];
const GOALS = {
  "April": { revenue: 23100000, asp: 800, units: 28875, apparel: 17325, footwear: 11550 },
  "May": { revenue: 25410000, asp: 800, units: 31763, apparel: 19058, footwear: 12705 },
  "June": { revenue: 27951000, asp: 800, units: 34939, apparel: 20963, footwear: 13976 },
  "July": { revenue: 27671490, asp: 800, units: 34589, apparel: 20754, footwear: 13836 },
  "August": { revenue: 29608494, asp: 800, units: 37011, apparel: 22206, footwear: 14804 },
  "September": { revenue: 31088919, asp: 800, units: 38861, apparel: 23317, footwear: 15544 },
  "October": { revenue: 41970040, asp: 900, units: 46633, apparel: 27980, footwear: 18653 },
  "November": { revenue: 43648842, asp: 900, units: 48499, apparel: 29099, footwear: 19399 },
  "December": { revenue: 44521819, asp: 900, units: 49469, apparel: 29681, footwear: 19787 },
  "January": { revenue: 39179200, asp: 900, units: 43532, apparel: 26119, footwear: 17413 },
  "February": { revenue: 35261280, asp: 900, units: 39179, apparel: 23508, footwear: 15672 },
  "March": { revenue: 34919073, asp: 900, units: 38799, apparel: 23279, footwear: 15520 },
  "All": { revenue: 404330160.87, asp: 850, units: 475683, apparel: 283289, footwear: 188860 }
};

const normalizeChannelName = (rawName) => {
  if (!rawName) return null;
  const name = rawName.toString().trim();
  if (!name) return null;
  const upper = name.toUpperCase();

  // Skip junk / catch-all values from Uniware
  if (upper === 'OTHER' || upper === 'OTHERS' || upper === 'UNKNOWN' || upper === 'N/A' || upper === 'NA' || upper === '-') {
    return null;
  }

  if (upper.includes('MYNTRA_ONLINE') || upper.includes('MYNTRA_ONL') || upper === 'PUSPL _MYNTRA_ONL' || upper === 'PUSPL__MYNTRA_ONLINE') {
    return 'MYNTRA';
  }
  if (upper === 'FIRSTCRY') {
    return 'FIRSTCRY';
  }
  if (upper.includes('SHOPIFY') || upper.includes('D2C') || upper === 'D2C_SHOPIFY' || upper === 'D2C SHOPIFY' || upper === 'SHOPIFY' || upper === 'D2C') {
    return 'D2C';
  }
  if (upper.includes('COCOBLU_ONLINE') || upper.includes('COCOBLU_ON') || upper === 'PUSPL _COCOBLU_ON' || upper === 'AMAZON_COCOBLU' || upper === 'COCOBLU') {
    return 'AMAZON_COCOBLU';
  }
  if (upper === 'AMAZON_FLEX_API' || upper === 'AMAZON_IN_API' || upper === 'AMAZON') {
    return 'AMAZON';
  }
  if (upper === 'AJIO_DROPSHIP' || upper === 'AJIO DROPSHIP' || upper === 'AJIO_DRPSHP' || upper === 'AJIO') {
    return 'AJIO';
  }
  if (upper.includes('FLIPKART_ONLINE') || upper.includes('FLIPKART_ON') || upper === 'PUSPL _FLIPKART_ON' || upper === 'FLIPKART') {
    return 'FLIPKART';
  }
  // Nykaa Fashion and all Nykaa variants map to NYKAA
  if (upper.includes('NYKAA_FASHION') || upper.includes('NYKAA FASHION') || upper.includes('NYKAA_ONLINE') || upper.includes('NYKAA_ONLIN') || upper === 'PUSPL _NYKAA_ONLIN' || upper === 'NYKAA') {
    return 'NYKAA';
  }
  if (upper === 'AMAZON_FBA') {
    return 'AMAZON_FBA';
  }
  if (upper === 'MYNTRA_SJIT' || upper.includes('MYNTRA_SJIT') || upper.includes('MYNTRA SJIT') || upper === 'SJIT') {
    return 'MYNTRA_SJIT';
  }
  if (upper === 'MYNTRA_MNOW' || upper.includes('MYNTRA_MNOW') || upper.includes('MYNTRA MNOW') || upper === 'MNOW' || upper.includes('M_NOW')) {
    return 'MYNTRA_MNOW';
  }

  return name;
};

const isFY25File = (name) => {
  if (!name) return false;
  if (name.startsWith('[INVENTORY]')) return false;
  if (!name.startsWith('[RETURN]') && name.includes('FY25')) {
    return true;
  }
  if (name.startsWith('[RETURN]') && (name.includes('2025') || name.includes('FY25'))) {
    return true;
  }
  return false;
};

const getChannelColor = (channelName) => {
  if (!channelName) return COLORS[0];
  const name = channelName.toLowerCase();
  
  // Return consistent monochromatic neon green scale based on name hash
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return COLORS[Math.abs(hash) % COLORS.length];
};

const formatLUDate = (date) => {
  if (!date) return 'N/A';
  const d = new Date(date);
  const day = d.getDate().toString().padStart(2, '0');
  const month = (d.getMonth() + 1).toString().padStart(2, '0');
  const year = d.getFullYear().toString().slice(-2);
  return `${day}/${month}/${year}`;
};

const CustomSelect = memo(({ value, options, onChange, placeholder }) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="custom-select-wrapper" ref={dropdownRef}>
      <div 
        className={`custom-select-trigger ${isOpen ? 'open' : ''}`}
        onClick={() => setIsOpen(!isOpen)}
      >
        <span>{value === 'All' ? placeholder : value}</span>
        <ChevronDown size={16} />
      </div>
      
      {isOpen && (
        <div className="custom-select-options">
          <div 
            className={`custom-select-option ${value === 'All' ? 'selected' : ''}`}
            onClick={() => { onChange('All'); setIsOpen(false); }}
          >
            {placeholder}
          </div>
          {options.map(opt => (
            <div 
              key={opt}
              className={`custom-select-option ${value === opt ? 'selected' : ''}`}
              onClick={() => { onChange(opt); setIsOpen(false); }}
            >
              {opt}
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

const CustomMultiSelect = memo(({ values = [], options = [], onChange, placeholder }) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleToggleOption = (opt) => {
    if (values.includes(opt)) {
      onChange(values.filter(v => v !== opt));
    } else {
      onChange([...values, opt]);
    }
  };

  const isAllSelected = !values || values.length === 0;

  const displayValue = isAllSelected 
    ? placeholder 
    : values.length === 1 
      ? values[0] 
      : `${values.length} Selected`;

  return (
    <div className="custom-select-wrapper" ref={dropdownRef}>
      <div 
        className={`custom-select-trigger ${isOpen ? 'open' : ''}`}
        onClick={() => setIsOpen(!isOpen)}
      >
        <span style={{ 
          whiteSpace: 'nowrap', 
          overflow: 'hidden', 
          textOverflow: 'ellipsis', 
          maxWidth: '180px',
          display: 'block' 
        }}>
          {displayValue}
        </span>
        <ChevronDown size={16} />
      </div>
      
      {isOpen && (
        <div className="custom-select-options" style={{ maxHeight: '250px', overflowY: 'auto' }}>
          <div 
            className={`custom-select-option ${isAllSelected ? 'selected' : ''}`}
            onClick={() => { onChange([]); }}
            style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <input 
              type="checkbox" 
              checked={isAllSelected} 
              readOnly 
            />
            <span>{placeholder}</span>
          </div>
          {options.map(opt => {
            const isSelected = values.includes(opt);
            return (
              <div 
                key={opt}
                className={`custom-select-option ${isSelected ? 'selected' : ''}`}
                onClick={() => { handleToggleOption(opt); }}
                style={{ display: 'flex', alignItems: 'center', gap: '8px' }}
              >
                <input 
                  type="checkbox" 
                  checked={isSelected} 
                  readOnly 
                />
                <span style={{ fontSize: '0.9rem' }}>{opt}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});

const correctParsedDate = (dateObj, fy) => {
  if (!dateObj || isNaN(dateObj.getTime())) return dateObj;
  const year = dateObj.getTime() ? dateObj.getFullYear() : 2026;
  if (year < 2024) {
    const month = dateObj.getMonth();
    const targetFy = parseInt(fy) || 2026;
    const correctedYear = month >= 3 ? targetFy : targetFy + 1;
    dateObj.setFullYear(correctedYear);
  }
  return dateObj;
};

const MONTH_INDEX_MAP = {
  'january': '01', 'february': '02', 'march': '03', 'april': '04',
  'may': '05', 'june': '06', 'july': '07', 'august': '08',
  'september': '09', 'october': '10', 'november': '11', 'december': '12'
};

const getIstDateString = (dateVal) => {
  if (!dateVal) return null;
  const d = dateVal instanceof Date ? dateVal : new Date(dateVal);
  if (isNaN(d.getTime())) return null;
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istDate = new Date(d.getTime() + istOffsetMs);
  const y = istDate.getUTCFullYear();
  const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istDate.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatHourLabel = (hour) => {
  const h = Number(hour);
  if (h === 0) return '12 AM';
  if (h < 12) return `${h} AM`;
  if (h === 12) return '12 PM';
  return `${h - 12} PM`;
};

const formatHourRangeLabel = (hour) => `${formatHourLabel(hour)} - ${formatHourLabel((hour + 1) % 24)}`;

const extractOrderTimeInfo = (rawVal) => {
  if (rawVal === undefined || rawVal === null || rawVal === '') {
    return { orderDateTime: null, orderHour: null };
  }
  if (rawVal instanceof Date) {
    if (isNaN(rawVal.getTime())) return { orderDateTime: null, orderHour: null };
    const dd = String(rawVal.getDate()).padStart(2, '0');
    const mm = String(rawVal.getMonth() + 1).padStart(2, '0');
    const yyyy = rawVal.getFullYear();
    const hh = rawVal.getHours();
    const mi = String(rawVal.getMinutes()).padStart(2, '0');
    const ss = String(rawVal.getSeconds()).padStart(2, '0');
    return {
      orderDateTime: `${dd}/${mm}/${yyyy} ${String(hh).padStart(2, '0')}:${mi}:${ss}`,
      orderHour: hh
    };
  }
  if (typeof rawVal === 'number' && !isNaN(rawVal) && rawVal > 1) {
    const frac = rawVal - Math.floor(rawVal);
    const totalSecs = Math.round(frac * 86400) % 86400;
    const hh = Math.floor(totalSecs / 3600);
    const mi = Math.floor((totalSecs % 3600) / 60);
    const ss = totalSecs % 60;
    const excelDate = new Date(Math.round((rawVal - 25569) * 86400 * 1000));
    const dd = String(excelDate.getUTCDate()).padStart(2, '0');
    const mm = String(excelDate.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = excelDate.getUTCFullYear();
    return {
      orderDateTime: `${dd}/${mm}/${yyyy} ${String(hh).padStart(2, '0')}:${String(mi).padStart(2, '0')}:${String(ss).padStart(2, '0')}`,
      orderHour: hh
    };
  }
  const str = String(rawVal).trim();
  if (!str) return { orderDateTime: null, orderHour: null };

  // ISO timestamp with explicit timezone (e.g. from realtime sync) -> convert to IST
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const istDate = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
      const dd = String(istDate.getUTCDate()).padStart(2, '0');
      const mm = String(istDate.getUTCMonth() + 1).padStart(2, '0');
      const yyyy = istDate.getUTCFullYear();
      const hh = istDate.getUTCHours();
      const mi = String(istDate.getUTCMinutes()).padStart(2, '0');
      const ss = String(istDate.getUTCSeconds()).padStart(2, '0');
      return {
        orderDateTime: `${dd}/${mm}/${yyyy} ${String(hh).padStart(2, '0')}:${mi}:${ss}`,
        orderHour: hh
      };
    }
  }

  // Match dd/mm/yyyy hh:MM:ss, dd-mm-yyyy hh:MM:ss, yyyy-mm-dd hh:MM:ss (optional AM/PM)
  const timeMatch = str.match(/(?:^|[\sT])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?/i);
  if (timeMatch) {
    let hh = parseInt(timeMatch[1], 10);
    const meridiem = timeMatch[4] ? timeMatch[4].toUpperCase() : null;
    if (meridiem === 'PM' && hh < 12) hh += 12;
    if (meridiem === 'AM' && hh === 12) hh = 0;
    if (hh >= 0 && hh <= 23) {
      return { orderDateTime: str, orderHour: hh };
    }
  }

  return { orderDateTime: null, orderHour: null };
};

const extractOrderTimeFromNormalizedRow = (normalizedRow) => {
  if (!normalizedRow || typeof normalizedRow !== 'object') {
    return { orderDateTime: null, orderHour: null };
  }
  const exactKey = 'order_date_as_dd/mm/yyyy_hh:mm:ss';
  let rawVal = normalizedRow[exactKey];
  if (rawVal === undefined) {
    const matchKey = Object.keys(normalizedRow).find(
      k => k.startsWith('order_date_as_') || k === 'orderdatetime' || k === 'order_date_time' || k === 'order_date'
    );
    if (matchKey) rawVal = normalizedRow[matchKey];
  }
  return extractOrderTimeInfo(rawVal);
};

const resolveOrderHourFromRow = (row) => {
  if (!row || typeof row !== 'object') return null;
  if (typeof row.orderHour === 'number' && row.orderHour >= 0 && row.orderHour <= 23) {
    return row.orderHour;
  }
  const explicitRaw =
    row.orderDateTime ??
    row['order_date_as_dd/mm/yyyy_hh:mm:ss'] ??
    row['Order Date as dd/mm/yyyy hh:MM:ss'] ??
    row.order_date;
  if (explicitRaw !== undefined && explicitRaw !== null && explicitRaw !== '') {
    const parsed = extractOrderTimeInfo(explicitRaw);
    if (parsed.orderHour !== null) return parsed.orderHour;
  }
  if (row.parsedDate) {
    const d = row.parsedDate instanceof Date ? row.parsedDate : new Date(row.parsedDate);
    if (!isNaN(d.getTime())) {
      const istDate = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
      const istH = istDate.getUTCHours();
      const istM = istDate.getUTCMinutes();
      const istS = istDate.getUTCSeconds();
      if (!(istH === 0 && istM === 0 && istS === 0) || row.orderCode || row.orderItemCode) {
        return istH;
      }
    }
  }
  return null;
};

const getRowDateIso = (row) => {
  if (!row) return null;
  if (row.parsedDate) {
    const s = getIstDateString(row.parsedDate);
    if (s) return s;
  }
  if (row.formattedDate && row.formattedDate !== 'Unknown') {
    const parts = row.formattedDate.trim().split(/\s+/);
    if (parts.length >= 2) {
      const day = parts[0].padStart(2, '0');
      const monthStr = parts[1].toLowerCase();
      const monthNum = MONTH_INDEX_MAP[monthStr];
      if (monthNum) {
        const fyNum = parseInt(row.fy, 10) || 2026;
        const year = (parseInt(monthNum, 10) >= 4) ? fyNum : fyNum + 1;
        return `${year}-${monthNum}-${day}`;
      }
    }
  }
  return null;
};

const CALENDAR_MONTHS_LIST = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

const sortMonthsChronologicalDescending = (monthList, selectedYear) => {
  if (!Array.isArray(monthList)) return [];

  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const actualCurrentYear = istNow.getUTCFullYear();
  const actualCurrentMonthIdx = istNow.getUTCMonth(); // 0 for Jan, 10 for Nov

  let targetTopMonthIdx = actualCurrentMonthIdx;

  if (selectedYear && selectedYear !== 'All') {
    const match = String(selectedYear).match(/\d{4}|\d{2}/);
    if (match) {
      let yearNum = parseInt(match[0], 10);
      if (yearNum < 100) yearNum += 2000;
      if (yearNum < actualCurrentYear) {
        // For past completed years, December is the latest month
        targetTopMonthIdx = 11;
      } else if (yearNum === actualCurrentYear) {
        targetTopMonthIdx = actualCurrentMonthIdx;
      }
    }
  }

  return [...monthList].sort((a, b) => {
    if (a === 'Unknown') return 1;
    if (b === 'Unknown') return -1;
    const idxA = CALENDAR_MONTHS_LIST.indexOf(a);
    const idxB = CALENDAR_MONTHS_LIST.indexOf(b);
    if (idxA === -1 && idxB === -1) return 0;
    if (idxA === -1) return 1;
    if (idxB === -1) return -1;

    const rankA = (targetTopMonthIdx - idxA + 12) % 12;
    const rankB = (targetTopMonthIdx - idxB + 12) % 12;
    return rankA - rankB;
  });
};

const getGenderFromItemColor = (itemColor) => {
  if (!itemColor) return 'Unisex';
  const clean = String(itemColor).trim().toUpperCase();
  if (clean.length < 4) return 'Unisex';
  
  // 1. Check 2nd letter (index 1)
  const secondLetter = clean.charAt(1);
  if (secondLetter === 'B') return 'Boys';
  if (secondLetter === 'G') return 'Girls';
  if (secondLetter === 'U') return 'Unisex';
  
  // 2. Check 4th letter (index 3)
  const fourthLetter = clean.charAt(3);
  if (fourthLetter === 'B') return 'Boys';
  if (fourthLetter === 'G') return 'Girls';
  if (fourthLetter === 'U') return 'Unisex';
  
  return 'Unisex';
};

const getGenderColor = (genderName) => {
  if (genderName === 'Girls') return '#e14eca'; // Bright neon magenta
  if (genderName === 'Boys') return '#1d8cf8';  // Bright blue
  return '#ba54f5'; // Vibrant purple for Unisex
};

const getDivisionColor = (divisionName) => {
  if (!divisionName) return '#1d8cf8';
  const name = String(divisionName).trim().toUpperCase();
  if (name.includes('FOOTWEAR')) return '#00f2c4'; // Bright neon cyan / teal
  if (name.includes('APPAREL')) return '#ba54f5';  // Vibrant purple
  if (name.includes('ACCESSORIES')) return '#ff8d72'; // Coral / orange
  if (name.includes('SPORT') || name.includes('HARD GOODS')) return '#ffd600'; // Amber yellow
  return '#1d8cf8'; // Bright blue
};

const resolveDivision = (rowDivision, sku, itemColor) => {
  const code = itemColor || sku || '';
  if (rowDivision && typeof rowDivision === 'string') {
    const clean = rowDivision.trim().toUpperCase();
    if (clean === 'FOOTWEAR' || clean === 'ACCESSORIES') {
      return clean;
    }
    // If tagged as APPAREL or Unknown, verify against Item Directory in case it is Footwear or Accessories
    if (clean === 'APPAREL') {
      const enrichment = lookupItem(sku, itemColor);
      if (enrichment && enrichment.division && enrichment.division !== 'Unknown') {
        return enrichment.division.trim().toUpperCase();
      }
      const deduced = deduceCategoryAndDivisionFromCode(code);
      if (deduced && deduced.division && deduced.division !== 'Unknown') {
        return deduced.division.trim().toUpperCase();
      }
      return 'APPAREL';
    }
    if (clean !== 'UNKNOWN' && clean !== '') {
      return clean;
    }
  }
  const enrichment = lookupItem(sku, itemColor);
  if (enrichment && enrichment.division && enrichment.division !== 'Unknown') {
    return enrichment.division.trim().toUpperCase();
  }
  const deduced = deduceCategoryAndDivisionFromCode(code);
  if (deduced && deduced.division && deduced.division !== 'Unknown') {
    return deduced.division.trim().toUpperCase();
  }
  return 'APPAREL';
};

const resolveCategory = (rowCategory, sku, itemColor) => {
  const code = itemColor || sku || '';
  if (rowCategory && typeof rowCategory === 'string') {
    const clean = rowCategory.trim();
    const upper = clean.toUpperCase();
    if (upper !== 'UNKNOWN' && upper !== 'APPAREL' && upper !== 'FOOTWEAR' && upper !== 'ACCESSORIES' && upper !== '') {
      return normalizeCategory(clean, null, code);
    }
  }
  const enrichment = lookupItem(sku, itemColor);
  if (enrichment && enrichment.categories && enrichment.categories !== 'Unknown') {
    return normalizeCategory(enrichment.categories, null, code);
  }
  const deduced = deduceCategoryAndDivisionFromCode(code);
  if (deduced && deduced.categories && deduced.categories !== 'Unknown') {
    return normalizeCategory(deduced.categories, null, code);
  }
  return 'Unknown';
};

const getTierStyle = (tier) => {
  if (tier === 'golden') {
    return {
      background: '#3d3000',
      borderLeft: '5px solid #f59e0b'
    };
  } else if (tier === 'green') {
    return {
      background: '#0c3522',
      borderLeft: '5px solid #10b981'
    };
  } else {
    return {
      background: '#3b1414',
      borderLeft: '5px solid #ef4444'
    };
  }
};

// Determine role from email — only the admin email gets admin access
const getRoleFromEmail = (email) => {
  return (email || '').trim().toLowerCase() === ADMIN_EMAIL ? 'admin' : 'reader';
};

const ALL_DASHBOARD_SECTION_KEYS = DASHBOARD_SECTIONS.map((s) => s.key);

function App() {
  const [isMobile, setIsMobile] = useState(false);
  
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 768);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const [session, setSession] = useState(() => {
    const readerSaved = getSavedReaderSession();
    if (readerSaved && readerSaved.token && readerSaved.user) {
      return { isReader: true, token: readerSaved.token, user: readerSaved.user };
    }
    const saved = localStorage.getItem('dyno_session');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        localStorage.removeItem('dyno_session');
      }
    }
    return null;
  });
  const [userRole, setUserRole] = useState(() => {
    const readerSaved = getSavedReaderSession();
    if (readerSaved && readerSaved.token) {
      return readerSaved.user?.role === 'editor' ? 'editor' : 'reader';
    }
    const saved = localStorage.getItem('dyno_session');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return getRoleFromEmail(parsed.user?.email || '');
      } catch {
        return 'reader';
      }
    }
    return 'reader';
  });
  const [userPermissions, setUserPermissions] = useState(() => {
    const readerSaved = getSavedReaderSession();
    if (readerSaved && readerSaved.token) {
      return []; // Strictly default-deny until verified live with backend /api/auth/me
    }
    const saved = localStorage.getItem('dyno_session');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (getRoleFromEmail(parsed.user?.email || '') === 'admin') {
          return ALL_DASHBOARD_SECTION_KEYS;
        }
      } catch {
        // ignore
      }
    }
    return [];
  });
  const [authProfile, setAuthProfile] = useState(() => {
    const readerSaved = getSavedReaderSession();
    if (readerSaved && readerSaved.user) return readerSaved.user;
    return null;
  });
  const [isAuthVerifying, setIsAuthVerifying] = useState(() => {
    const readerSaved = getSavedReaderSession();
    return !!(readerSaved && readerSaved.token);
  });
  const [accessDeniedSection, setAccessDeniedSection] = useState(null);

  const [loginRole, setLoginRole] = useState('user'); // 'admin' or 'user'
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState({ active: false, current: 0, total: 0 });

  // App State
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [insightType, setInsightType] = useState('revenue');
  const [activePage, setActivePage] = useState(() => {
    const fromUrl = typeof window !== 'undefined' ? getPageKeyFromPath(window.location.pathname) : null;
    return fromUrl || 'dashboard';
  });

  // Operational access helper: Administrator and Full Access (Editor) can perform operational dashboard tasks
  // Administrator-only actions (User Management) strictly require userRole === 'admin'
  const canOperate = userRole === 'admin' || userRole === 'editor';

  const SMART_INTELLIGENCE_KEYS = ['dyno_pulse', 'dyno_radar', 'dyno_actions', 'dyno_predict', 'dyno_ai'];

  // Strict permission check helper (default-deny for readers; full operational for editor; full system for admin)
  const hasSectionAccess = (sectionKey) => {
    if (userRole === 'admin') return true;
    if (!sectionKey) return false;
    if (sectionKey === 'user_management') {
      return false; // Strictly Administrator-only
    }
    if (userRole === 'editor') {
      if (Array.isArray(userPermissions) && userPermissions.length > 0) {
        return userPermissions.includes(sectionKey);
      }
      return ALL_DASHBOARD_SECTION_KEYS.includes(sectionKey) || sectionKey === 'raw_files' || sectionKey === 'reco';
    }
    if (sectionKey === 'raw_files' || sectionKey === 'reco') {
      return false;
    }
    return Array.isArray(userPermissions) && userPermissions.includes(sectionKey);
  };

  // Helper to navigate safely and update browser URL without leaking unauthorized pages
  const navigateToSection = (sectionKey, { replace = false } = {}) => {
    if (!hasSectionAccess(sectionKey)) {
      setAccessDeniedSection(sectionKey);
      return;
    }
    setAccessDeniedSection(null);
    setActivePage(sectionKey);
    if (sectionKey === 'finance' && (!selectedMonth || selectedMonth.length === 0)) {
      setSelectedMonth(['July']);
    }
    if (typeof window !== 'undefined') {
      const targetPath = getPathForPageKey(sectionKey);
      if (window.location.pathname !== targetPath) {
        if (replace) {
          window.history.replaceState({ page: sectionKey }, '', targetPath);
        } else {
          window.history.pushState({ page: sectionKey }, '', targetPath);
        }
      }
    }
  };

  // Authorized operational file write/delete helpers (routes Editor through backend-verified APIs)
  const insertFileEntryAuthorized = async (newFileEntry) => {
    if (!canOperate) {
      return { error: { message: 'Unauthorized: Editor or Administrator privileges required.' } };
    }
    const backendTok = getSavedReaderSession()?.token;
    if (backendTok) {
      try {
        await editorInsertFile(newFileEntry, backendTok);
        return { error: null };
      } catch (err) {
        if (err.status === 401 || err.code === 'ACCOUNT_DEACTIVATED') {
          await forceLogoutWithMessage(err.message);
        }
        return { error: { message: err.message || 'Upload denied.' } };
      }
    }
    return supabase.from('uploaded_files').insert([newFileEntry]);
  };

  const deleteFilesAuthorized = async ({ id = null, ids = null, prefix = null }) => {
    if (!canOperate) {
      return { error: { message: 'Unauthorized: Editor or Administrator privileges required.' } };
    }
    const backendTok = getSavedReaderSession()?.token;
    if (backendTok) {
      try {
        if (prefix) {
          await editorDeleteFilesByPrefix(prefix, backendTok);
        } else if (Array.isArray(ids)) {
          for (const fid of ids) {
            await editorDeleteFile(fid, backendTok);
          }
        } else if (id) {
          await editorDeleteFile(id, backendTok);
        }
        return { error: null };
      } catch (err) {
        if (err.status === 401 || err.code === 'ACCOUNT_DEACTIVATED') {
          await forceLogoutWithMessage(err.message);
        }
        return { error: { message: err.message || 'Delete denied.' } };
      }
    }
    if (prefix) {
      return supabase.from('uploaded_files').delete().like('name', `${prefix}%`);
    }
    if (Array.isArray(ids)) {
      return supabase.from('uploaded_files').delete().in('id', ids);
    }
    return supabase.from('uploaded_files').delete().eq('id', id);
  };

  // Ensure local browser cache (IndexedDB + inventory cache) is strictly scoped per user
  const ensureCacheScopedToUser = async (email) => {
    const normEmail = (email || '').trim().toLowerCase();
    const prevEmail = localStorage.getItem(CACHE_USER_KEY);
    if (prevEmail && prevEmail !== normEmail) {
      localStorage.removeItem('dyno_inventory_cache');
      await clearFileCache();
    }
    if (normEmail) {
      localStorage.setItem(CACHE_USER_KEY, normEmail);
    }
  };
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [skuSearchQuery, setSkuSearchQuery] = useState('');
  const [skuSearchQueryPrev, setSkuSearchQueryPrev] = useState('');

  // Intelli Report State
  const [selectedReportFY, setSelectedReportFY] = useState('2026');
  const [reportStartMonth, setReportStartMonth] = useState('April');
  const [reportEndMonth, setReportEndMonth] = useState('May');
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportError, setReportError] = useState('');
  const [isInventoryLoading, setIsInventoryLoading] = useState(false);
  const [reportType, setReportType] = useState('inventory'); // 'inventory' or 'business'
  const [selectedReportMonth, setSelectedReportMonth] = useState('June');
  const [saleReportStartDate, setSaleReportStartDate] = useState('');
  const [saleReportEndDate, setSaleReportEndDate] = useState('');

  // Reconciliation State
  const [recoMonth, setRecoMonth] = useState('April');
  const [recoYear, setRecoYear] = useState('2026');
  const [recoFile, setRecoFile] = useState(null);
  const [isReconciling, setIsReconciling] = useState(false);
  const [recoError, setRecoError] = useState('');
  const [recoSuccess, setRecoSuccess] = useState('');

  // Validation Dialog Modal State
  const [validationModal, setValidationModal] = useState({
    isOpen: false,
    missingColumns: [],
    onConfirm: null,
    onCancel: null
  });

  // Phase 2A.2: Sales & Returns Upload Duplicate Preview Modal State
  const [duplicateUploadModal, setDuplicateUploadModal] = useState({
    isOpen: false,
    report: null,
    onConfirm: null,
    onCancel: null
  });

  // Phase 2A.3: Authoritative Backend Feature Flags (all disabled by default until backend enables)
  const [backendFeatures, setBackendFeatures] = useState({
    DYNO_EXCLUDE_CONFIG_ARCHIVES: false,
    DYNO_SYNC_RELIABILITY_ENABLED: false,
    DYNO_V2_SAFE_RECO: false,
    DYNO_V2_STAGED_INVENTORY: false,
    DYNO_V2_SAFE_LIVE_DATES: false,
  });
  const [safeRecoPreview, setSafeRecoPreview] = useState(null);
  const [safeRecoHistoryList, setSafeRecoHistoryList] = useState([]);
  const [isActivatingSafeReco, setIsActivatingSafeReco] = useState(false);
  const [isRollingBackSafeReco, setIsRollingBackSafeReco] = useState(false);

  // Phase 2A.3: Safe Raw File Deletion Confirmation Modal State
  const [deleteFileModal, setDeleteFileModal] = useState({
    isOpen: false,
    file: null,
    chunkGroup: [],
    category: 'Sales',
    totalRecords: 0,
    dateRange: 'Unknown',
    isDeleting: false,
  });

  useEffect(() => {
    // Stage 3: Warm lazy-loaded 11MB item directory asynchronously after initial paint
    const t = setTimeout(() => { ensureItemDirectoryLoaded(); }, 150);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    const loadFeatures = async () => {
      try {
        const token = getActiveBearerToken(session);
        const res = await fetchFeatureFlags(token);
        if (!cancelled && res && res.features) {
          setBackendFeatures(prev => ({ ...prev, ...res.features }));
        }
      } catch {
        // Keep safe defaults (all Phase 2A.3 flags disabled) if backend is unreachable
      }
    };
    loadFeatures();
    return () => { cancelled = true; };
  }, [session]);

  useEffect(() => {
    if (!session || !canOperate || activePage !== 'reco' || !backendFeatures.DYNO_V2_SAFE_RECO) return;
    let cancelled = false;
    const loadHistory = async () => {
      try {
        const token = getActiveBearerToken(session);
        const res = await safeRecoHistory(25, token);
        if (!cancelled && res && Array.isArray(res.history)) {
          setSafeRecoHistoryList(res.history);
        }
      } catch {
        // Non-fatal in local preview mode
      }
    };
    loadHistory();
    return () => { cancelled = true; };
  }, [session, canOperate, activePage, backendFeatures.DYNO_V2_SAFE_RECO]);

  const [skuSortField, setSkuSortField] = useState('units'); // 'units' or 'returns'
  const [skuSortDirection, setSkuSortDirection] = useState('desc'); // 'asc' or 'desc'
  const [activeTableFilterDropdown, setActiveTableFilterDropdown] = useState(null); // 'units' or 'returns' or null

  // Inventory DRR and Live Dates States
  const [selectedDrrRange, setSelectedDrrRange] = useState(30);
  const [isRangeDropdownOpen, setIsRangeDropdownOpen] = useState(false);
  const drrDropdownRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (drrDropdownRef.current && !drrDropdownRef.current.contains(event.target)) {
        setIsRangeDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [activePoItem, setActivePoItem] = useState(null);
  const [poMailRecipient, setPoMailRecipient] = useState('purchasing@dyno.com');
  const [poMailSubject, setPoMailSubject] = useState('');
  const [poMailBody, setPoMailBody] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailSuccess, setEmailSuccess] = useState('');

  useEffect(() => {
    if (activePoItem) {
      setEmailError('');
      setEmailSuccess('');
      setPoMailSubject(`[PO ORDER] Purchase Order Recommendation for SKU: ${activePoItem.sku}`);
      setPoMailBody(
`Hello,

Please initiate a Purchase Order for the following SKU:

Product SKU: ${activePoItem.sku}
Recommended PO Quantity: ${activePoItem.poRecommendation} units
Units Sold (Past ${selectedDrrRange} Days): ${activePoItem.unitsSold} units
Daily Run Rate (DRR): ${activePoItem.drr.toFixed(2)}
Current Inventory: ${activePoItem.inventoryQty} units

Please confirm once the PO has been raised.

Best regards,
Dyno Dashboard Auto-Mail`
      );
    }
  }, [activePoItem, selectedDrrRange]);

  const handleSendPoEmail = async () => {
    if (!canOperate) {
      setEmailError('Full Access (Editor) or Administrator privileges are required to send PO emails.');
      return;
    }
    setIsSendingEmail(true);
    setEmailError('');
    setEmailSuccess('');
    try {
      const endpoint = window.location.hostname === 'localhost'
        ? 'http://localhost:5001/api/send_po_email'
        : 'https://backend-production-bbaa.up.railway.app/api/send_po_email';
      const token = await getFreshBearerToken(session);

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify({
          recipient: poMailRecipient,
          subject: poMailSubject,
          body: poMailBody
        })
      });

      const resData = await response.json();
      if (!response.ok) {
        throw new Error(resData.error || 'Failed to send email.');
      }

      setEmailSuccess('Email sent successfully!');
      setTimeout(() => {
        setActivePoItem(null);
      }, 1500);
    } catch (err) {
      setEmailError(err.message || 'An error occurred.');
    } finally {
      setIsSendingEmail(false);
    }
  };

  const [isUploadingLiveDates, setIsUploadingLiveDates] = useState(false);
  const [liveDatesError, setLiveDatesError] = useState('');
  const [liveDatesSuccess, setLiveDatesSuccess] = useState('');
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryTab, setInventoryTab] = useState('all'); // 'all', 'alerts', 'new_launches'
  const [inventoryPage, setInventoryPage] = useState(1);
  const [topSellingPage, setTopSellingPage] = useState(1);
  const [prevTopSellingPage, setPrevTopSellingPage] = useState(1);
  const [skuTierFilter, setSkuTierFilter] = useState('all');
  const [prevSkuTierFilter, setPrevSkuTierFilter] = useState('all');
  const [selectedTopSellingSku, setSelectedTopSellingSku] = useState(null);

  // Second Product Returns Search States
  const [productSearchReturn, setProductSearchReturn] = useState('');
  const [selectedProductReturn, setSelectedProductReturn] = useState(null);

  // Previous Years Lazy Loading States
  const [isFY25Loaded, setIsFY25Loaded] = useState(false);
  const [isFY25Loading, setIsFY25Loading] = useState(false);
  const [fy25Progress, setFy25Progress] = useState({ active: false, current: 0, total: 0 });

  // Previous Years Filter States
  const [selectedMonthPrev, setSelectedMonthPrev] = useState([]);
  const [selectedDatePrev, setSelectedDatePrev] = useState('All');
  const [selectedDivisionPrev, setSelectedDivisionPrev] = useState('All');
  const [selectedChannelsPrev, setSelectedChannelsPrev] = useState([]);
  const [selectedCategoriesPrev, setSelectedCategoriesPrev] = useState([]);
  const [selectedGendersPrev, setSelectedGendersPrev] = useState([]);

  // Dashboard SKU Calculative Column Filter States
  const [skuMinUnitsFilter, setSkuMinUnitsFilter] = useState(0);
  const [skuMinReturnPctFilter, setSkuMinReturnPctFilter] = useState(0);
  const [skuInventoryStockFilter, setSkuInventoryStockFilter] = useState('all');

  // Previous Years SKU Sorting & Calculative Column Filter States
  const [skuSortFieldPrev, setSkuSortFieldPrev] = useState('units');
  const [skuSortDirectionPrev, setSkuSortDirectionPrev] = useState('desc');
  const [activeTableFilterDropdownPrev, setActiveTableFilterDropdownPrev] = useState(null);
  const [skuMinUnitsFilterPrev, setSkuMinUnitsFilterPrev] = useState(0);
  const [skuMinReturnPctFilterPrev, setSkuMinReturnPctFilterPrev] = useState(0);
  const [skuInventoryStockFilterPrev, setSkuInventoryStockFilterPrev] = useState('all');

  // Filters State
  const [selectedMonth, setSelectedMonth] = useState([]);
  const [selectedDate, setSelectedDate] = useState('All');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedDivision, setSelectedDivision] = useState('All');
  const [selectedChannels, setSelectedChannels] = useState([]);
  const [selectedCategories, setSelectedCategories] = useState([]);
  const [selectedGenders, setSelectedGenders] = useState([]);
  const [selectedFY, setSelectedFY] = useState('2026');
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportSuccess, setExportSuccess] = useState('');

  // Real-time Uniware Sync State
  const [isSyncing, setIsSyncing] = useState(false);
  const [hasPendingUpdate, setHasPendingUpdate] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState(() => getLastSyncTime());
  const [cooldownSeconds, setCooldownSeconds] = useState(() => getCooldownRemainingSeconds());

  // Item Directory Upload State
  const [isUploadingDirectory, setIsUploadingDirectory] = useState(false);
  const [directorySuccess, setDirectorySuccess] = useState(null);
  const [directoryError, setDirectoryError] = useState(null);

  // Guard: ensures fetchData is called at most once per session lifecycle
  const hasFetchedRef = useRef(false);

  // 1-second ticker for 5-minute cooldown countdown & time display
  useEffect(() => {
    const calcRemaining = () => {
      const saved = getLastSyncTime();
      if (!saved) return 0;
      const elapsed = Date.now() - saved.getTime();
      const COOLDOWN_MS = 60 * 1000;
      if (elapsed >= COOLDOWN_MS) return 0;
      return Math.ceil((COOLDOWN_MS - elapsed) / 1000);
    };

    const saved = getLastSyncTime();
    if (saved) {
      setLastSyncTime(saved);
      setCooldownSeconds(calcRemaining());
    }

    const timer = setInterval(() => {
      setCooldownSeconds(calcRemaining());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const [liveSyncStatus, setLiveSyncStatus] = useState(null);
  const [syncError, setSyncError] = useState(null);
  const [frontendRefreshTime, setFrontendRefreshTime] = useState(null);
  const fetchInFlightRef = useRef(null);
  const uploadedFilesRef = useRef([]);
  useEffect(() => {
    uploadedFilesRef.current = uploadedFiles;
  }, [uploadedFiles]);

  const refreshLiveSyncStatus = async (explicitToken = null) => {
    try {
      const token = explicitToken || (await getFreshBearerToken(session));
      if (!token) return;
      const st = await fetchLiveSyncStatus(token);
      if (st && st.success) {
        setLiveSyncStatus(st);
        if (st.last_success_at) {
          setLastSyncTime(new Date(st.last_success_at));
        }
        if (!st.latest_failed) {
          setSyncError(null);
        }
      }
    } catch {
      // Non-blocking status poll
    }
  };

  useEffect(() => {
    if (!session && !getSavedReaderSession()?.token) return;
    refreshLiveSyncStatus();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshLiveSyncStatus();
      }
    }, 60 * 1000);
    return () => clearInterval(timer);
  }, [session, userRole]);

  // Optimized Manual Refresh: runs incremental Uniware sync (1-3s), fetches ONLY delta files,
  // preserves all selected filters & existing data on failure, and surfaces sync errors clearly.
  const handleTriggerSync = async () => {
    if (!canOperate) return;
    if (isSyncing) return;
    setIsSyncing(true);
    setSyncError(null);
    try {
      const token = await getFreshBearerToken(session);
      let syncSucceeded = false;
      try {
        const res = await syncRealtimeSalesToSupabase({ force: true, token });
        if (res && res.success === false) {
          setSyncError(res.error || 'Live Uniware synchronization failed.');
        } else {
          syncSucceeded = true;
        }
      } catch (beErr) {
        console.warn('Backend sync notice:', beErr.message);
        setSyncError(beErr.message || 'Live Uniware synchronization failed.');
      }

      // Fetch ONLY changed files (delta) without wiping in-memory data or resetting filters
      if (typeof fetchData === 'function') {
        await fetchData();
      }

      const finalNow = new Date();
      setFrontendRefreshTime(finalNow);
      if (syncSucceeded) {
        setLastSyncTime(finalNow);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('dyno_last_sync_time', finalNow.toISOString());
        }
        setCooldownSeconds(60);
        setHasPendingUpdate(false);
      }
      await refreshLiveSyncStatus(token);
    } catch (err) {
      console.error('Refresh error:', err);
      setSyncError(err?.message || 'Refresh failed.');
    } finally {
      setIsSyncing(false);
    }
  };

  const getTodayInfo = () => {
    const now = new Date();
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const istNow = new Date(now.getTime() + istOffsetMs);
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const currentMonth = monthNames[istNow.getUTCMonth()];
    const day = istNow.getUTCDate().toString().padStart(2, '0');
    const formattedToday = `${day} ${currentMonth}`;

    const currentYear = istNow.getUTCFullYear();
    const currentMonthIdx = istNow.getUTCMonth();
    const currentFY = String(currentMonthIdx >= 3 ? currentYear : currentYear - 1);
    return { currentMonth, formattedToday, currentFY };
  };

  // Quick filter: toggle select/deselect today's live date
  const handleSelectToday = () => {
    const { currentMonth, formattedToday, currentFY } = getTodayInfo();
    const isCurrentlyToday = selectedMonth.length === 1 && selectedMonth[0] === currentMonth && selectedDate === formattedToday && selectedFY === currentFY;

    if (isCurrentlyToday) {
      // Toggle OFF: Reset back to All Months & All Dates
      setSelectedMonth([]);
      setSelectedDate('All');
      setStartDate('');
      setEndDate('');
    } else {
      // Toggle ON: Select today
      setSelectedFY(currentFY);
      setSelectedMonth([currentMonth]);
      setSelectedDate(formattedToday);
      const todayIso = formatDateToYYYYMMDD(new Date());
      setStartDate(todayIso);
      setEndDate(todayIso);
      setSelectedDivision('All');
      setSelectedChannels([]);
      setSelectedCategories([]);
      setSelectedGenders([]);
    }
  };

  const handleItemDirectoryUpload = (e) => {
    if (!canOperate) return;
    const file = e.target.files[0];
    if (!file) return;

    setIsUploadingDirectory(true);
    setDirectorySuccess(null);
    setDirectoryError(null);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const bstr = event.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const parsedData = XLSX.utils.sheet_to_json(ws);

        let count = 0;
        for (const row of parsedData) {
          const sku = row['ITEM CODE'] || row['Item Code'] || row['SKU'] || row['sku'] || row['Barcode'] || row['BARCODE'];
          const itemColor = row['ITEM COLOR'] || row['Item Color'] || row['item_color'] || row['COLOR'] || row['Color'];
          const cat = row['CATEGORY'] || row['Category'] || row['categories'];
          const subCat = row['SUB CATEGORY'] || row['Sub Category'] || row['sub_category'];
          const div = row['DIVISION'] || row['Division'] || row['division'];
          const size = row['SIZE'] || row['Size'] || row['size'];
          const brand = row['BRAND'] || row['Brand'] || row['brand'] || 'PURPLE UNITED KIDS';

          if (sku || itemColor) {
            updateItemDirectoryEntry({
              sku: sku ? String(sku).trim() : undefined,
              itemColor: itemColor ? String(itemColor).trim() : undefined,
              categories: cat ? String(cat).trim() : undefined,
              division: div ? String(div).trim() : undefined,
              size: size !== undefined ? size : undefined,
              brand: brand ? String(brand).trim() : undefined
            });
            count++;
          }
        }

        setDirectorySuccess(`Successfully processed ${count} item directory entries!`);
        setIsUploadingDirectory(false);
        e.target.value = null;
      } catch (err) {
        console.error('Failed to parse Item Directory file:', err);
        setDirectoryError(`Upload failed: ${err.message}`);
        setIsUploadingDirectory(false);
        e.target.value = null;
      }
    };

    reader.readAsBinaryString(file);
  };


  useEffect(() => {
    const handleGlobalClick = () => {
      setActiveTableFilterDropdown(null);
      setActiveTableFilterDropdownPrev(null);
    };
    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, []);

  // Force-logout helper when reader session is revoked or deactivated on backend
  const forceLogoutWithMessage = async (message) => {
    hasFetchedRef.current = false;
    setSession(null);
    setAuthProfile(null);
    setUserPermissions([]);
    setUserRole('reader');
    setAccessDeniedSection(null);
    setUploadedFiles([]);
    setIsAuthVerifying(false);
    saveReaderSession(null);
    localStorage.removeItem('dyno_session');
    localStorage.removeItem('dyno_inventory_cache');
    localStorage.removeItem(CACHE_USER_KEY);
    await clearFileCache();
    if (message) {
      setAuthError(message);
    }
  };

  // Helper to apply verified backend user profile (Editor or Reader) and enforce URL routing
  const applyVerifiedReaderProfile = (backendUser, { preserveUrlDenial = true } = {}) => {
    const liveRole = backendUser?.role === 'editor' ? 'editor' : 'reader';
    const perms = liveRole === 'editor'
      ? [...ALL_DASHBOARD_SECTION_KEYS]
      : (Array.isArray(backendUser?.permissions) ? backendUser.permissions : []);

    setUserRole(liveRole);
    setAuthProfile(backendUser);
    setUserPermissions(perms);

    // Sync cached metadata cleanly (without trusting it over live backend verification)
    const saved = getSavedReaderSession();
    if (saved && saved.token) {
      saveReaderSession({ ...saved, user: backendUser });
    }

    const urlPage = typeof window !== 'undefined' ? getPageKeyFromPath(window.location.pathname) : null;

    if (liveRole === 'editor') {
      if (urlPage === 'user_management' && preserveUrlDenial) {
        setAccessDeniedSection('user_management');
        return;
      }
      const editorAllowed = new Set([...ALL_DASHBOARD_SECTION_KEYS, 'performance_intelligence', ...SMART_INTELLIGENCE_KEYS, 'raw_files', 'reco']);
      const targetPage = (urlPage && editorAllowed.has(urlPage)) ? urlPage : 'dashboard';
      setAccessDeniedSection(null);
      setActivePage(targetPage);
      if (typeof window !== 'undefined') {
        const targetPath = getPathForPageKey(targetPage);
        if (window.location.pathname !== targetPath) {
          window.history.replaceState({ page: targetPage }, '', targetPath);
        }
      }
      return;
    }

    if (perms.length === 0) {
      setAccessDeniedSection(null);
      return;
    }

    if (urlPage && !perms.includes(urlPage) && preserveUrlDenial) {
      // Reader attempted to open an unauthorized URL directly -> show Access Denied!
      setAccessDeniedSection(urlPage);
      return;
    }

    if (urlPage && perms.includes(urlPage)) {
      setAccessDeniedSection(null);
      setActivePage(urlPage);
      return;
    }

    // Redirect reader to their first authorized section
    setAccessDeniedSection(null);
    const firstSection = perms[0];
    setActivePage(firstSection);
    if (firstSection === 'finance') {
      setSelectedMonth((prev) => (prev && prev.length > 0 ? prev : ['July']));
    }
    if (typeof window !== 'undefined') {
      const targetPath = getPathForPageKey(firstSection);
      if (window.location.pathname !== targetPath) {
        window.history.replaceState({ page: firstSection }, '', targetPath);
      }
    }
  };

  // Guard activePage whenever userRole or live userPermissions change
  useEffect(() => {
    if (isAuthVerifying || !session) return;
    if (userRole === 'admin') {
      setAccessDeniedSection(null);
      return;
    }
    if (userRole === 'editor') {
      if (activePage === 'user_management') {
        setAccessDeniedSection('user_management');
      }
      return;
    }
    if (userPermissions.length === 0) {
      return;
    }
    if (!accessDeniedSection && !hasSectionAccess(activePage)) {
      const firstAllowed = userPermissions[0];
      setActivePage(firstAllowed);
      if (typeof window !== 'undefined') {
        window.history.replaceState({ page: firstAllowed }, '', getPathForPageKey(firstAllowed));
      }
    }
  }, [userRole, userPermissions, activePage, isAuthVerifying, session, accessDeniedSection]);

  // Listen for browser back/forward URL navigation to enforce route permissions
  useEffect(() => {
    const handlePopState = () => {
      const pageFromUrl = getPageKeyFromPath(window.location.pathname);
      if (!pageFromUrl) return;
      if (hasSectionAccess(pageFromUrl)) {
        setAccessDeniedSection(null);
        setActivePage(pageFromUrl);
      } else {
        setAccessDeniedSection(pageFromUrl);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [userRole, userPermissions]);

  useEffect(() => {
    // 1A. Check for saved Reader session first — verify LIVE with backend before rendering any content
    const readerSaved = getSavedReaderSession();
    if (readerSaved && readerSaved.token) {
      setIsAuthVerifying(true);
      (async () => {
        try {
          const meRes = await fetchCurrentAuthProfile(readerSaved.token);
          const liveUser = meRes.user;
          await ensureCacheScopedToUser(liveUser.email);
          setSession({ isReader: true, token: readerSaved.token, user: liveUser });
          applyVerifiedReaderProfile(liveUser, { preserveUrlDenial: true });
          setIsAuthVerifying(false);
          if (!liveUser.must_change_password && (liveUser.permissions || []).length > 0 && !hasFetchedRef.current) {
            hasFetchedRef.current = true;
            fetchData({ readerToken: readerSaved.token, livePermissions: liveUser.permissions });
          }
        } catch (err) {
          console.warn('[Auth] Reader session verification failed:', err.message);
          await forceLogoutWithMessage(
            err.code === 'ACCOUNT_DEACTIVATED'
              ? 'Your account has been deactivated. Contact the administrator.'
              : 'Your session has expired or been revoked. Please sign in again.'
          );
        }
      })();
      return;
    }

    // 1B. Initialize existing Admin Supabase session from localStorage & proactively refresh expired JWT
    const savedSession = localStorage.getItem('dyno_session');
    if (savedSession) {
      try {
        const parsed = JSON.parse(savedSession);
        const role = getRoleFromEmail(parsed.user?.email || '');
        if (role === 'admin') {
          setSession(parsed);
          setUserRole('admin');
          setUserPermissions(ALL_DASHBOARD_SECTION_KEYS);
          // Proactively sync/refresh Supabase JWT so backend API calls never fail with expired cached token
          (async () => {
            try {
              const { data: liveData } = await supabase.auth.getSession();
              let liveSb = liveData?.session || null;
              const nowSec = Math.floor(Date.now() / 1000);
              if (!liveSb?.access_token || (liveSb.expires_at && liveSb.expires_at <= nowSec + 60)) {
                const { data: refData } = liveSb?.refresh_token
                  ? await supabase.auth.refreshSession()
                  : (parsed?.refresh_token
                      ? await supabase.auth.refreshSession({ refresh_token: parsed.refresh_token })
                      : { data: null });
                if (refData?.session?.access_token) {
                  liveSb = refData.session;
                }
              }
              if (liveSb?.access_token && getRoleFromEmail(liveSb.user?.email || '') === 'admin') {
                setSession(liveSb);
                localStorage.setItem('dyno_session', JSON.stringify(liveSb));
              }
            } catch (refreshErr) {
              console.warn('[Auth] Admin session silent refresh warning:', refreshErr);
            }
          })();
          ensureCacheScopedToUser(parsed.user?.email || '').then(() => {
            if (!hasFetchedRef.current) {
              hasFetchedRef.current = true;
              fetchData();
            }
          });
        } else {
          // Legacy non-admin Supabase session is no longer permitted directly
          localStorage.removeItem('dyno_session');
          supabase.auth.signOut();
          setSession(null);
        }
      } catch (e) {
        console.error("Failed to parse saved session", e);
        localStorage.removeItem('dyno_session');
      }
    }

    // 2. Listen for Supabase Auth changes (Admin session only)
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, sbSession) => {
      if (getSavedReaderSession()?.token) {
        return; // Reader sessions are managed by backend auth, never Supabase Auth
      }
      if (sbSession) {
        const role = getRoleFromEmail(sbSession.user?.email || '');
        if (role === 'admin') {
          setSession(sbSession);
          localStorage.setItem('dyno_session', JSON.stringify(sbSession));
          setUserRole('admin');
          setUserPermissions(ALL_DASHBOARD_SECTION_KEYS);
        }
      } else if (event === 'SIGNED_OUT') {
        hasFetchedRef.current = false;
        setSession(null);
        localStorage.removeItem('dyno_session');
        setUploadedFiles([]);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const fetchBatchFromAuthorizedSource = async (ids, explicitReaderToken = null) => {
    const readerToken = explicitReaderToken || getSavedReaderSession()?.token;
    if (readerToken) {
      try {
        const res = await fetchReaderFilesBatch(ids, { token: readerToken });
        return { data: res.files || [], error: null };
      } catch (err) {
        if (err.status === 401 || err.code === 'ACCOUNT_DEACTIVATED' || err.code === 'SESSION_REVOKED') {
          await forceLogoutWithMessage(err.message);
        }
        return { data: null, error: err };
      }
    }
    return supabase
      .from('uploaded_files')
      .select('id, data')
      .in('id', ids);
  };

  const downloadInventorySilently = async (inventoryFiles, explicitReaderToken = null) => {
    if (inventoryFiles.length === 0) {
      setIsInventoryLoading(false);
      return;
    }
    setIsInventoryLoading(true);
    try {
      // Load cache
      let cache = {};
      const cachedRaw = localStorage.getItem('dyno_inventory_cache');
      if (cachedRaw) {
        try {
          cache = JSON.parse(cachedRaw);
        } catch (e) {
          console.error("Failed to parse inventory cache", e);
        }
      }

      const updates = {};
      const missingIds = [];

      // Check which file data is in cache
      inventoryFiles.forEach(file => {
        if (cache[file.id]) {
          updates[file.id] = cache[file.id];
        } else {
          missingIds.push(file.id);
        }
      });

      // Fetch missing files from authorized source (Backend for Reader, Supabase for Admin)
      if (missingIds.length > 0) {
        const batchSize = 15;
        const batches = [];
        for (let i = 0; i < missingIds.length; i += batchSize) {
          batches.push(missingIds.slice(i, i + batchSize));
        }

        for (const batch of batches) {
          const { data, error } = await fetchBatchFromAuthorizedSource(batch, explicitReaderToken);

          if (!error && data) {
            data.forEach(item => {
              if (!item.data) return;
              const formattedRows = item.data.map(row => ({
                item_color: row.item_color || 'Unknown',
                total_inventory: parseFloat(row.total_inventory || row.totalinventory || 0) || 0,
                is_inventory: true
              }));
              updates[item.id] = formattedRows;
              cache[item.id] = formattedRows; // Add to cache
            });
          } else if (error) {
            console.error("Error fetching inventory batch silently:", error);
          }
        }

        // Save updated cache
        try {
          localStorage.setItem('dyno_inventory_cache', JSON.stringify(cache));
        } catch (e) {
          console.error("Failed to write to inventory cache", e);
        }
      }

      // Prune old entries from cache that are no longer in active metadata
      try {
        const activeIds = new Set(inventoryFiles.map(f => f.id));
        let pruned = false;
        Object.keys(cache).forEach(id => {
          if (!activeIds.has(id)) {
            delete cache[id];
            pruned = true;
          }
        });
        if (pruned) {
          localStorage.setItem('dyno_inventory_cache', JSON.stringify(cache));
        }
      } catch (e) {
        console.error("Failed to prune inventory cache", e);
      }

      // Update local state
      setUploadedFiles(prev => prev.map(f => updates[f.id] ? { ...f, data: updates[f.id] } : f));
    } catch (err) {
      console.error("Silent inventory download caught error:", err);
    } finally {
      setIsInventoryLoading(false);
    }
  };

  const downloadLaunchDatesSilently = async (launchDateFiles, explicitReaderToken = null) => {
    if (launchDateFiles.length === 0) return;
    try {
      const ids = launchDateFiles.map(f => f.id);
      const { data, error } = await fetchBatchFromAuthorizedSource(ids, explicitReaderToken);

      if (!error && data) {
        const updates = {};
        data.forEach(item => {
          if (!item.data) return;
          updates[item.id] = item.data.map(row => ({
            sku: row.sku || row.item_color || row.barcode || row.itemcolor || 'Unknown',
            live_date: row.live_date || row.launch_date || row.date || row.livedate || row.launchdate || null
          }));
        });
        setUploadedFiles(prev => prev.map(f => updates[f.id] ? { ...f, data: updates[f.id] } : f));
      } else if (error) {
        console.error("Error fetching launch dates silently:", error);
      }
    } catch (err) {
      console.error("Silent launch dates download caught error:", err);
    }
  };

  const fetchData = async (options = {}) => {
    // Request deduplication: coalesce overlapping fetchData() calls instead of duplicating queries
    if (fetchInFlightRef.current && !options?.forceNew) {
      return fetchInFlightRef.current;
    }
    const runPromise = _fetchDataInternal(options).finally(() => {
      fetchInFlightRef.current = null;
    });
    fetchInFlightRef.current = runPromise;
    return runPromise;
  };

  const _mergePreservingLoadedData = (formatted) => {
    const prevMap = new Map((uploadedFilesRef.current || []).map(p => [p.id, p]));
    return formatted.map(f => {
      const existing = prevMap.get(f.id);
      const existingIso = existing?.uploadDate instanceof Date ? existing.uploadDate.toISOString() : '';
      const nextIso = f.uploadDate instanceof Date ? f.uploadDate.toISOString() : '';
      if (existing && Array.isArray(existing.data) && existing.data.length > 0 && existingIso === nextIso) {
        return { ...f, data: existing.data };
      }
      return f;
    });
  };

  const _fetchDataInternal = async (options = {}) => {
    const readerToken = options?.readerToken || getSavedReaderSession()?.token;

    // BACKEND-AUTHENTICATED PATH (Editor or Reader): Strictly server-validated & permission-scoped data loading
    if (readerToken) {
      try {
        const meRes = await fetchCurrentAuthProfile(readerToken);
        const liveUser = meRes.user;
        const liveRole = liveUser?.role === 'editor' ? 'editor' : 'reader';
        const livePerms = liveRole === 'editor' ? [...ALL_DASHBOARD_SECTION_KEYS] : (liveUser?.permissions || []);
        setUserRole(liveRole);
        setAuthProfile(liveUser);
        setUserPermissions(livePerms);

        if (liveUser.must_change_password) {
          setUploadedFiles([]);
          return;
        }
        if (liveRole !== 'editor' && livePerms.length === 0) {
          setUploadedFiles([]);
          await clearFileCache();
          localStorage.removeItem('dyno_inventory_cache');
          return;
        }

        const metaRes = await fetchReaderFilesMetadata({ token: readerToken });
        const eligibleSourceFiles = (metaRes.files || []).filter(f => !isExcludedDailySyncFile(f.name));

        const formattedRaw = eligibleSourceFiles.map(f => ({
          id: f.id,
          name: f.name,
          uploadDate: new Date(f.upload_date),
          recordCount: f.record_count,
          data: []
        }));
        const formatted = _mergePreservingLoadedData(formattedRaw);
        setUploadedFiles(formatted);
        setFrontendRefreshTime(new Date());

        // Prune IndexedDB ONCE with the complete authorized file ID list (prevents cache thrashing)
        pruneOldCache(formatted.map(f => f.id)).catch(() => {});

        const todayFileName = getTodayRealtimeFileName();
        const realtimeFile = formatted.find(f => f.name === todayFileName);
        if (realtimeFile && realtimeFile.uploadDate) {
          setLastSyncTime(realtimeFile.uploadDate);
        } else if (formatted.length > 0 && formatted[0].uploadDate) {
          setLastSyncTime(formatted[0].uploadDate);
        }

        if (formatted.length > 0) {
          const mainFiles = formatted.filter(f =>
            !isFY25File(f.name) &&
            !(f.name || '').startsWith('[INVENTORY]') &&
            !(f.name || '').startsWith('[LAUNCH_DATES]')
          );
          startBackgroundDownload(mainFiles, readerToken);

          const inventoryFiles = formatted.filter(f => (f.name || '').startsWith('[INVENTORY]'));
          downloadInventorySilently(inventoryFiles, readerToken);

          const launchDateFiles = formatted.filter(f => (f.name || '').startsWith('[LAUNCH_DATES]'));
          downloadLaunchDatesSilently(launchDateFiles, readerToken);
        }
      } catch (err) {
        if (err.status === 401 || err.code === 'ACCOUNT_DEACTIVATED' || err.code === 'SESSION_REVOKED') {
          await forceLogoutWithMessage(err.message);
        } else if (err.code === 'NO_SECTIONS_AUTHORIZED') {
          setUploadedFiles([]);
        } else {
          console.error('[Reader Data Fetch] Error:', err);
        }
      }
      return;
    }

    // ADMIN PATH: Preserved high-speed direct Supabase fetch (unchanged)
    const { data, error } = await supabase.from('uploaded_files').select('id, name, upload_date, record_count').order('upload_date', { ascending: false });
    
    if (!error && data) {
      // Automatic removal: check if any [DAILY_SYNC] files exist and purge them from database
      const excludedFiles = data.filter(f => isExcludedDailySyncFile(f.name));
      if (excludedFiles.length > 0) {
        const excludedIds = excludedFiles.map(f => f.id);
        supabase.from('uploaded_files').delete().in('id', excludedIds).then(({ error: delErr }) => {
          if (delErr) {
            console.error("Error auto-purging excluded [DAILY_SYNC] files:", delErr);
          } else {
            console.log(`Auto-purged ${excludedIds.length} [DAILY_SYNC] file(s) from Supabase.`);
          }
        });
      }

      // Auto-purge any [REALTIME_SYNC] files whose dates are already covered by uploaded manual files
      purgeObsoleteRealtimeSync(data);

      // Source-level filter: completely exclude [DAILY_SYNC] files before synchronization or state insertion
      const eligibleSourceFiles = data.filter(f => !isExcludedDailySyncFile(f.name));

      const formattedRaw = eligibleSourceFiles.map(f => ({
        id: f.id,
        name: f.name,
        uploadDate: new Date(f.upload_date),
        recordCount: f.record_count,
        data: [] // Initially empty only for files not already loaded in memory
      }));
      const formatted = _mergePreservingLoadedData(formattedRaw);
      setUploadedFiles(formatted);
      setFrontendRefreshTime(new Date());
      pruneOldCache(formatted.map(f => f.id)).catch(() => {});

      // Set lastSyncTime from today's [REALTIME_SYNC] file or latest file
      const todayFileName = getTodayRealtimeFileName();
      const realtimeFile = formatted.find(f => f.name === todayFileName);
      if (realtimeFile && realtimeFile.uploadDate) {
        setLastSyncTime(realtimeFile.uploadDate);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('dyno_last_sync_time', realtimeFile.uploadDate.toISOString());
        }
      } else if (formatted.length > 0 && formatted[0].uploadDate) {
        setLastSyncTime(formatted[0].uploadDate);
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem('dyno_last_sync_time', formatted[0].uploadDate.toISOString());
        }
      }
      
      // 2. Start background download
      if (formatted.length > 0) {
        const mainFiles = formatted.filter(f => 
          !isFY25File(f.name) && 
          !(f.name || '').startsWith('[INVENTORY]') &&
          !(f.name || '').startsWith('[LAUNCH_DATES]')
        );
        startBackgroundDownload(mainFiles);
        
        const inventoryFiles = formatted.filter(f => (f.name || '').startsWith('[INVENTORY]'));
        downloadInventorySilently(inventoryFiles);

        const launchDateFiles = formatted.filter(f => (f.name || '').startsWith('[LAUNCH_DATES]'));
        downloadLaunchDatesSilently(launchDateFiles);
      }
    } else if (error) {
      console.error("Error fetching metadata.", error);
    }
  };

  // Smart Auto-Refresh when user returns to tab / unlocks phone / after inactivity
  useEffect(() => {
    let lastActiveTime = Date.now();

    const handleVisibilityOrFocus = async () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        const elapsedMinutes = (now - lastActiveTime) / 60000;
        const readerToken = getSavedReaderSession()?.token;

        // For backend-authenticated users (Editor or Reader), always re-validate live role, permissions & deactivation status on tab focus
        if (readerToken) {
          try {
            const meRes = await fetchCurrentAuthProfile(readerToken);
            if (meRes && meRes.user) {
              const nextRole = meRes.user.role === 'editor' ? 'editor' : 'reader';
              const nextPermsList = nextRole === 'editor' ? [...ALL_DASHBOARD_SECTION_KEYS] : (meRes.user.permissions || []);
              const prevPerms = JSON.stringify(userPermissions);
              const nextPerms = JSON.stringify(nextPermsList);
              const roleChanged = nextRole !== userRole;
              setUserRole(nextRole);
              setAuthProfile(meRes.user);
              setUserPermissions(nextPermsList);
              if (roleChanged || prevPerms !== nextPerms) {
                if (roleChanged && nextRole === 'reader') {
                  localStorage.removeItem('dyno_inventory_cache');
                  await clearFileCache();
                }
                await fetchData({ readerToken });
              }
            }
          } catch (err) {
            if (err.status === 401 || err.code === 'ACCOUNT_DEACTIVATED' || err.code === 'SESSION_REVOKED') {
              await forceLogoutWithMessage(err.message);
            }
          }
        }
        
        // If tab was in background for > 2 minutes (or overnight)
        if (elapsedMinutes >= 2 && (readerToken || localStorage.getItem('dyno_session'))) {
          console.log(`[Auto-Refresh] Tab focused after ${elapsedMinutes.toFixed(1)} mins inactivity. Refreshing data silently...`);
          try {
            await fetchData();
          } catch (e) {
            console.warn('[Auto-Refresh] Failed to refresh:', e.message);
          }
        }
        lastActiveTime = now;
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    
    // Periodic silent refresh every 3 minutes while page is open
    const periodicTimer = setInterval(async () => {
      if (document.visibilityState === 'visible' && (getSavedReaderSession()?.token || localStorage.getItem('dyno_session'))) {
        try {
          await fetchData();
        } catch {}
      }
    }, 3 * 60 * 1000);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      clearInterval(periodicTimer);
    };
  }, [userPermissions, userRole]);

  const downloadFilesData = async (files, setProgress, explicitReaderToken = null) => {
    // Filter BEFORE downloading/importing, and skip files already up-to-date in memory
    const eligibleFiles = (files || []).filter(
      f => !isExcludedDailySyncFile(f.name) && !(Array.isArray(f.data) && f.data.length > 0)
    );
    if (eligibleFiles.length === 0) {
      if (typeof setProgress === 'function') {
        setProgress({ active: false, current: 0, total: 0 });
      }
      return;
    }

    let missingFiles = eligibleFiles;

    // Fast local cache check from IndexedDB (no partial pruneOldCache here so other categories stay cached!)
    try {
      const { cachedMap, missingFiles: uncached } = await getCachedFiles(eligibleFiles);
      const cachedIds = Object.keys(cachedMap);

      if (cachedIds.length > 0) {
        setUploadedFiles(prev => prev.map(f => cachedMap[f.id] ? { ...f, data: cachedMap[f.id] } : f));
      }

      missingFiles = uncached;
    } catch (cacheErr) {
      console.warn('[dbCache] Cache load notice:', cacheErr);
      missingFiles = eligibleFiles;
    }

    if (missingFiles.length === 0) {
      if (typeof setProgress === 'function') {
        setProgress({ active: false, current: 0, total: 0 });
      }
      return;
    }

    // Prioritize today's [REALTIME_SYNC] and newest files FIRST so visible KPI cards populate immediately
    missingFiles = [...missingFiles].sort((a, b) => {
      const aRt = (a.name || '').startsWith('[REALTIME_SYNC]') ? 0 : 1;
      const bRt = (b.name || '').startsWith('[REALTIME_SYNC]') ? 0 : 1;
      if (aRt !== bRt) return aRt - bRt;
      const aTime = a.uploadDate instanceof Date ? a.uploadDate.getTime() : 0;
      const bTime = b.uploadDate instanceof Date ? b.uploadDate.getTime() : 0;
      return bTime - aTime;
    });

    if (typeof setProgress === 'function') {
      setProgress({ active: true, current: 0, total: missingFiles.length });
    }
    let completedCount = 0;

    // Priority Wave 1: first 8 newest files (fast KPI paint), then batches of 15 with bounded concurrency (3)
    const batches = [];
    if (missingFiles.length > 0) {
      batches.push(missingFiles.slice(0, 8));
      for (let i = 8; i < missingFiles.length; i += 15) {
        batches.push(missingFiles.slice(i, i + 15));
      }
    }

    const processBatch = async (batch) => {
      const batchUpdates = {};
      const batchToCache = [];
      const batchIds = batch.map(f => f.id);
      try {
        const { data, error } = await fetchBatchFromAuthorizedSource(batchIds, explicitReaderToken);
          
        if (!error && data) {
          data.forEach(item => {
            const file = batch.find(f => f.id === item.id);
            if (!file || !item.data || isExcludedDailySyncFile(file.name)) return;
            
            const isRet = (file.name || '').startsWith('[RETURN]');
            const isInv = (file.name || '').startsWith('[INVENTORY]');
            const isCanc = (file.name || '').startsWith('[CANCELLATION]');
            const parsedRows = item.data.map(row => {
              if (isInv) {
                return {
                  item_color: row.item_color || 'Unknown',
                  total_inventory: parseFloat(row.total_inventory || row.totalinventory || 0) || 0,
                  is_inventory: true
                };
              }
              if (isCanc || row.is_cancellation) {
                let dateObj = null;
                if (row.parsedDate) {
                  dateObj = new Date(row.parsedDate);
                }
                const sku = row.item_sku || row.itemSku || row.barcode || '';
                const itemColor = row.item_color || row.itemcolor || row.itemName || 'Unknown';
                const units = parseFloat(row.units || row.cancelledQuantity || row.quantity || 1) || 1;
                const price = parseFloat(row.price || row.new_sp || row.priceVal || row.sellingPrice || row.totalPrice || 0) || 0;
                return {
                  order_code: row.order_code || row.orderCode || row.displayOrderCode || '',
                  order_item_code: row.order_item_code || row.orderItemCode || row.code || '',
                  parsedDate: dateObj,
                  cancellation_date: row.cancellation_date || row.parsedDate,
                  monthName: row.monthName || row.month || 'Unknown',
                  formattedDate: row.formattedDate || 'Unknown',
                  month: row.month || row.monthName || 'Unknown',
                  fy: String(row.fy || row.year || '2026'),
                  year: String(row.year || row.fy || '2026'),
                  channel_name: normalizeChannelName(row.channel_name || row.channel || row.raw_channel),
                  raw_channel: row.raw_channel || row.channel_name || '',
                  item_color: itemColor,
                  item_sku: sku,
                  units: units,
                  price: price,
                  new_sp: price,
                  priceVal: price,
                  status: 'CANCELLED',
                  division: resolveDivision(row.division, sku, itemColor),
                  categories: resolveCategory(row.categories || row.category, sku, itemColor),
                  is_cancellation: true,
                  is_manual_upload: row.is_manual_upload === true,
                  is_confirmed_zero: row.is_confirmed_zero === true,
                  source_file_name: row.source_file_name || file.name || '',
                  upload_source: row.upload_source || (row.is_manual_upload === true ? 'manual_excel' : 'legacy_hydrated')
                };
              }
              if (isRet || row.is_return) {
                let dateObj = null;
                if (row.parsedDate) {
                  const fyVal = row.fy || '2026';
                  dateObj = correctParsedDate(new Date(row.parsedDate), fyVal);
                }
                return {
                  parsedDate: dateObj,
                  monthName: row.monthName || 'Unknown',
                  formattedDate: row.formattedDate || 'Unknown',
                  fy: row.fy || '2026',
                  channel_name: normalizeChannelName(row.channel_name),
                  item_color: row.item_color || 'Unknown',
                  return_qty: parseFloat(row.return_qty) || 0,
                    division: resolveDivision(row.division, row.itemSku || row.barcode, row.item_color || row.itemcolor),
                    categories: resolveCategory(row.categories || row.category, row.itemSku || row.barcode, row.item_color || row.itemcolor),
                    total: parseFloat(row.total || row.price || 0) || 0,
                    return_type: row.return_type || row.returntype || '',
                    price: parseFloat(row.price || row.total || row.unit_price || 0) || 0,
                  is_return: true
                };
              }

              let dateObj = null;
              const rawYear = row.year;
              if (row.parsedDate) {
                dateObj = new Date(row.parsedDate);
                if (rawYear && !isNaN(rawYear)) {
                  dateObj.setFullYear(parseInt(rawYear));
                }
              } else {
                let rawDateVal = undefined;
                const dayKey = Object.keys(row).find(k => k === 'day');
                if (dayKey) {
                  rawDateVal = row[dayKey];
                }
                if (rawDateVal === undefined) {
                  rawDateVal = row.date;
                }
                if (rawDateVal === undefined) {
                  const dateKey = Object.keys(row).find(k => k.includes('date') && k !== 'parseddate' && k !== 'formatteddate' && k !== 'dispatch_date');
                  if (dateKey) {
                    rawDateVal = row[dateKey];
                  }
                }
                if (rawDateVal) {
                  try {
                    let dateStr = rawDateVal.toString().trim();
                    if (rawYear && !isNaN(rawYear)) {
                      const yearStr = rawYear.toString().trim();
                      if (!dateStr.includes(yearStr)) {
                        dateStr = `${dateStr} ${yearStr}`;
                      }
                    }
                    dateObj = new Date(dateStr);
                  } catch {
                    dateObj = null;
                  }
                }
              }
              if (dateObj && isNaN(dateObj.getTime())) {
                dateObj = null;
              }

              let monthName = row.monthName;
              let formattedDate = row.formattedDate;
              if (dateObj && (!monthName || monthName === 'Unknown')) {
                const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
                monthName = monthNames[dateObj.getMonth()];
                const day = dateObj.getDate().toString().padStart(2, '0');
                formattedDate = `${day} ${monthNames[dateObj.getMonth()]}`;
              }

              let fyVal = '2026';
              if (row.fy) {
                fyVal = row.fy;
              } else if (dateObj) {
                const year = dateObj.getFullYear();
                const month = dateObj.getMonth();
                if (year < 2024) {
                  fyVal = '2026';
                } else {
                  const fyStartYear = month >= 3 ? year : year - 1;
                  if (fyStartYear === 2025) {
                    fyVal = '2025';
                  } else {
                    fyVal = '2026';
                  }
                }
              }

              if (dateObj) {
                dateObj = correctParsedDate(dateObj, fyVal);
              }

              const priceVal = row.priceVal ?? row.new_sp ?? row.newsp ?? row.total_selling_price ?? row.totalsellingprice ?? row.price ?? 0;
              const parsedPriceVal = parseFloat(priceVal) || 0;

              return {
                parsedDate: dateObj,
                monthName: monthName || 'Unknown',
                formattedDate: formattedDate || 'Unknown',
                fy: fyVal,
                priceVal: parsedPriceVal,
                division: resolveDivision(row.division, row.itemSku || row.barcode, row.item_color || row.itemcolor),
                channel_name: normalizeChannelName(row.channel_name || row.channelname || row.channel),
                categories: resolveCategory(row.categories || row.category, row.itemSku || row.barcode, row.item_color || row.itemcolor),
                item_color: row.item_color || row.itemcolor || row.barcode || 'Unknown',
                item_type_size: row.item_type_size || row.itemtypesize || row.size || 'Unknown',
                orderDateTime: row.orderDateTime || row['order_date_as_dd/mm/yyyy_hh:mm:ss'] || row['Order Date as dd/mm/yyyy hh:MM:ss'] || null,
                orderHour: resolveOrderHourFromRow(row)
              };
            });
            
            batchUpdates[item.id] = parsedRows;
            batchToCache.push({
              id: item.id,
              name: file.name,
              uploadDate: file.uploadDate,
              upload_date: file.uploadDate ? file.uploadDate.toISOString() : (file.upload_date || ''),
              data: parsedRows
            });
          });
        } else if (error) {
          console.error(`Error fetching batch:`, error);
        }
      } catch (err) {
        console.error(`Caught error fetching batch:`, err);
      } finally {
        completedCount += batch.length;
        if (Object.keys(batchUpdates).length > 0) {
          setUploadedFiles(prev => prev.map(f => batchUpdates[f.id] ? { ...f, data: batchUpdates[f.id] } : f));
          saveFilesToCache(batchToCache).catch(() => {});
        }
        if (typeof setProgress === 'function') {
          setProgress(prev => ({ ...prev, current: completedCount }));
        }
      }
    };

    // Execute Wave 1 immediately for fast KPI paint, then remaining batches with bounded concurrency = 3
    if (batches.length > 0) {
      await processBatch(batches[0]);
    }
    const remaining = batches.slice(1);
    const MAX_CONCURRENT = 3;
    for (let i = 0; i < remaining.length; i += MAX_CONCURRENT) {
      await Promise.all(remaining.slice(i, i + MAX_CONCURRENT).map(processBatch));
    }

    if (typeof setProgress === 'function') {
      setProgress({ active: false, current: 0, total: 0 });
    }
  };

  const startBackgroundDownload = async (files, explicitReaderToken = null) => {
    await downloadFilesData(files, setDownloadProgress, explicitReaderToken);
  };

  const loadFY25Data = async () => {
    if (!hasSectionAccess('previous_years')) {
      setReportError('You do not have permission to access Previous Years (FY25) data.');
      return;
    }
    setIsFY25Loading(true);
    const fy25Files = uploadedFiles.filter(f => isFY25File(f.name) && f.data.length === 0);
    
    if (fy25Files.length > 0) {
      await downloadFilesData(fy25Files, setFy25Progress, getSavedReaderSession()?.token || null);
    }
    setIsFY25Loaded(true);
    setIsFY25Loading(false);
  };

  const validateConsecutiveMonths = (fromMonth, toMonth) => {
    const months = [
      "April", "May", "June", "July", "August", "September", "October", "November", "December",
      "January", "February", "March"
    ];
    const fromIdx = months.indexOf(fromMonth);
    const toIdx = months.indexOf(toMonth);
    if (fromIdx === -1 || toIdx === -1) return false;
    return toIdx === (fromIdx + 1) % 12;
  };

  const monthsList = [
    "April", "May", "June", "July", "August", "September", "October", "November", "December",
    "January", "February", "March"
  ];

  const yearsList = ["2024", "2025", "2026", "2027", "2028", "2029", "2030"];

  const downloadIntelliReport = async () => {
    setReportError('');
    if (!hasSectionAccess('intelli_report') || !hasSectionAccess('inventory')) {
      setReportError('You do not have authorization to download the Intelli Inventory Report.');
      return;
    }
    if (selectedReportFY === 'FY25' && !hasSectionAccess('previous_years')) {
      setReportError('You do not have authorization to export Previous Years (FY25) data.');
      return;
    }
    setIsGeneratingReport(true);

    try {
      const fromIdx = monthsList.indexOf(reportStartMonth);
      const toIdx = monthsList.indexOf(reportEndMonth);
      if (fromIdx === -1 || toIdx === -1 || toIdx !== (fromIdx + 1) % 12) {
        setReportError("Please select exactly 2 consecutive months (e.g. April to May).");
        setIsGeneratingReport(false);
        return;
      }

      const yearStr = selectedReportFY === 'FY25' ? '2025' : '2026';
      
      const filteredSales = data.filter(row => {
        const fy = row.fy || '2026';
        const m = row.monthName || 'Unknown';
        return fy === yearStr && (m === reportStartMonth || m === reportEndMonth);
      });

      const payload = {
        sales_data: filteredSales.map(row => ({
          item_color: row.item_color || 'Unknown',
          priceVal: row.priceVal || 0,
          monthName: row.monthName || 'Unknown',
          division: row.division || 'Unknown',
          categories: row.categories || 'Unknown'
        })),
        inventory_data: latestInventoryData.map,
        start_month: reportStartMonth,
        end_month: reportEndMonth,
        year: yearStr
      };

      const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const apiEndpoint = isLocal 
        ? 'http://localhost:5001/api/generate_report'
        : 'https://backend-production-bbaa.up.railway.app/api/generate_report';
      const token = await getFreshBearerToken(session);

      const response = await fetch(apiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        if (response.status === 401 || errJson.code === 'ACCOUNT_DEACTIVATED') {
          await forceLogoutWithMessage(errJson.error);
          return;
        }
        throw new Error(errJson.error || `HTTP error ${response.status}`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Intelli_Inventory_Report_${selectedReportFY}_${reportStartMonth}_${reportEndMonth}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

    } catch (err) {
      console.error(err);
      setReportError(err.message || "Failed to generate report. Make sure local Python server is running.");
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const downloadWeeklyBusinessReport = async () => {
    setReportError('');
    if (!hasSectionAccess('intelli_report') || !(hasSectionAccess('dashboard') || hasSectionAccess('finance') || hasSectionAccess('trends'))) {
      setReportError('You do not have authorization to download the Weekly Business Report.');
      return;
    }
    if (selectedReportFY === 'FY25' && !hasSectionAccess('previous_years')) {
      setReportError('You do not have authorization to export Previous Years (FY25) data.');
      return;
    }
    setIsGeneratingReport(true);

    try {
      const yearStr = selectedReportFY === 'FY25' ? '2025' : '2026';
      
      const filteredSales = data.filter(row => {
        const fy = row.fy || '2026';
        const m = row.monthName || 'Unknown';
        return fy === yearStr && m === selectedReportMonth;
      });

      const filteredReturns = returnData.filter(row => {
        const fy = row.fy || '2026';
        const m = row.monthName || 'Unknown';
        return fy === yearStr && m === selectedReportMonth;
      });

      const payload = {
        sales_data: filteredSales.map(row => ({
          parsedDate: row.parsedDate,
          priceVal: row.priceVal || 0,
          channel_name: normalizeChannelName(row.channel_name) || 'OTHER'
        })),
        returns_data: filteredReturns.map(row => ({
          parsedDate: row.parsedDate,
          return_qty: row.return_qty || 0,
          channel_name: normalizeChannelName(row.channel_name) || 'OTHER'
        })),
        month: selectedReportMonth,
        year: yearStr
      };

      const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      const apiEndpoint = isLocal 
        ? 'http://localhost:5001/api/generate_weekly_business_report'
        : 'https://backend-production-bbaa.up.railway.app/api/generate_weekly_business_report';
      const token = await getFreshBearerToken(session);

      const response = await fetch(apiEndpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { 'Authorization': `Bearer ${token}` } : {})
        },
        body: JSON.stringify(payload)
      });

      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        if (response.status === 401 || errJson.code === 'ACCOUNT_DEACTIVATED') {
          await forceLogoutWithMessage(errJson.error);
          return;
        }
        throw new Error(errJson.error || `HTTP error ${response.status}`);
      }

      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Weekly_Business_Report_${selectedReportFY}_${selectedReportMonth}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

    } catch (err) {
      console.error(err);
      setReportError(err.message || "Failed to generate report. Make sure local Python server is running.");
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const downloadSaleReport = async () => {
    try {
      if (!hasSectionAccess('intelli_report') || !(hasSectionAccess('dashboard') || hasSectionAccess('trends') || hasSectionAccess('product_level'))) {
        setReportError('You do not have authorization to download the Sale Report.');
        return;
      }
      if (!saleReportStartDate || !saleReportEndDate) {
        setReportError('Please select both Start Date and End Date.');
        return;
      }

      const start = new Date(saleReportStartDate);
      start.setHours(0, 0, 0, 0);
      const end = new Date(saleReportEndDate);
      end.setHours(23, 59, 59, 999);

      if (start > end) {
        setReportError('Start Date cannot be after End Date.');
        return;
      }

      setIsGeneratingReport(true);
      setReportError('');

      // Filter sales data in the date range with inclusive boundaries
      const filteredSalesForReport = data.filter(row => {
        const rowDateStr = getRowDateIso(row);
        if (!rowDateStr) return false;
        return rowDateStr >= saleReportStartDate && rowDateStr <= saleReportEndDate;
      });

      if (filteredSalesForReport.length === 0) {
        setReportError('No sales data found in the selected date range.');
        setIsGeneratingReport(false);
        return;
      }

      const matchingReturns = returnData.filter(row => {
        const rowDateStr = getRowDateIso(row);
        if (!rowDateStr) return false;
        return rowDateStr >= saleReportStartDate && rowDateStr <= saleReportEndDate;
      });

      await exportCompleteSalesReport({
        salesData: filteredSalesForReport,
        returnRows: matchingReturns,
        filterMeta: {
          startDate: saleReportStartDate,
          endDate: saleReportEndDate,
          selectedFY: selectedReportFY || '2026'
        }
      });

      setIsGeneratingReport(false);
    } catch (e) {
      console.error(e);
      setReportError('Failed to generate sales report: ' + (e.message || 'Please try again.'));
      setIsGeneratingReport(false);
    }
  };

  // Main Dashboard Excel Export Handler (requires Get Report permission or Admin)
  const handleDownloadExcelReport = async () => {
    try {
      setExportError('');
      setExportSuccess('');

      if (!hasSectionAccess('intelli_report')) {
        setExportError('Report download is restricted. Ask your administrator for Get Report access.');
        return;
      }

      if (!filteredData || filteredData.length === 0) {
        setExportError('No sales records exist for the selected date range and filters.');
        return;
      }

      setIsExportingExcel(true);

      // Resolve effective start and end dates for report naming and metadata
      let effectiveStart = startDate;
      let effectiveEnd = endDate;

      if (!effectiveStart || !effectiveEnd) {
        if (selectedDate && selectedDate !== 'All') {
          const match = filteredData.find(r => r.formattedDate === selectedDate);
          if (match) {
            const d = getRowDateIso(match) || (match.parsedDate ? formatDateToYYYYMMDD(match.parsedDate) : '');
            if (d) {
              effectiveStart = d;
              effectiveEnd = d;
            }
          }
        }
      }

      if (!effectiveStart || !effectiveEnd) {
        let minDateStr = null;
        let maxDateStr = null;
        filteredData.forEach(r => {
          const dStr = getRowDateIso(r);
          if (dStr) {
            if (!minDateStr || dStr < minDateStr) minDateStr = dStr;
            if (!maxDateStr || dStr > maxDateStr) maxDateStr = dStr;
          }
        });
        if (minDateStr && maxDateStr) {
          effectiveStart = minDateStr;
          effectiveEnd = maxDateStr;
        } else {
          const todayStr = formatDateToYYYYMMDD(new Date());
          effectiveStart = todayStr;
          effectiveEnd = todayStr;
        }
      }

      const result = await exportCompleteSalesReport({
        salesData: filteredData,
        returnRows: filteredReturnData,
        filterMeta: {
          startDate: effectiveStart,
          endDate: effectiveEnd,
          selectedFY,
          selectedMonth,
          selectedDate,
          selectedDivision,
          selectedChannels,
          selectedCategories,
          selectedGenders
        }
      });

      setExportSuccess(`Excel report successfully downloaded: ${result.fileName}`);
      setTimeout(() => setExportSuccess(''), 7000);
    } catch (err) {
      console.error('Failed to export Excel report:', err);
      setExportError(err.message || 'Failed to generate Excel report. Please try again.');
    } finally {
      setIsExportingExcel(false);
    }
  };

  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthError('');
    setIsLoading(true);

    const emailToUse = authEmail.trim().toLowerCase();

    // Enforce admin vs user credentials selection check
    const calculatedRole = getRoleFromEmail(emailToUse);
    if (loginRole === 'admin' && calculatedRole !== 'admin') {
      setAuthError('Under Admin Mode, you cannot login with User credentials.');
      setIsLoading(false);
      return;
    }
    if (loginRole === 'user' && calculatedRole === 'admin') {
      setAuthError('Under User Mode, you cannot login with Admin credentials.');
      setIsLoading(false);
      return;
    }

    // 1. READER LOGIN FLOW (Backend RBAC Authentication — never issues Supabase Auth JWT)
    if (loginRole === 'user') {
      try {
        const res = await loginReader(emailToUse, authPassword);
        await ensureCacheScopedToUser(res.user.email);
        // Ensure any leftover Supabase admin session is cleared
        localStorage.removeItem('dyno_session');
        await supabase.auth.signOut().catch(() => {});

        const readerSessionObj = { isReader: true, token: res.token, expires_at: res.expires_at, user: res.user };
        saveReaderSession({ token: res.token, expires_at: res.expires_at, user: res.user });
        setSession(readerSessionObj);
        applyVerifiedReaderProfile(res.user, { preserveUrlDenial: false });
        setIsAuthVerifying(false);

        if (!res.user.must_change_password && (res.user.role === 'editor' || (res.user.permissions || []).length > 0)) {
          hasFetchedRef.current = true;
          fetchData({ readerToken: res.token, livePermissions: res.user.permissions });
        } else {
          setUploadedFiles([]);
        }
      } catch (err) {
        setAuthError(err.message || 'Invalid credentials. Please check your ID and password.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    // 2. ADMINISTRATOR LOGIN FLOW (Existing Supabase Auth preserved 100%)
    const { data: authData, error } = await supabase.auth.signInWithPassword({
      email: emailToUse,
      password: authPassword,
    });

    if (error) {
      console.error('Supabase Auth Error:', error);
      setAuthError('Invalid credentials. Please check your ID and password.');
      setIsLoading(false);
      return;
    }

    if (authData.session) {
      await ensureCacheScopedToUser(authData.session.user?.email || '');
      saveReaderSession(null);
      setSession(authData.session);
      localStorage.setItem('dyno_session', JSON.stringify(authData.session));
      setUserRole('admin');
      setAuthProfile({
        full_name: 'Administrator',
        email: authData.session.user?.email || ADMIN_EMAIL,
        role: 'admin',
        status: 'active',
        must_change_password: false
      });
      setUserPermissions(ALL_DASHBOARD_SECTION_KEYS);
      setAccessDeniedSection(null);
      setIsAuthVerifying(false);
      hasFetchedRef.current = true;
      fetchData();
    }
    setIsLoading(false);
  };

  const handleLogout = async () => {
    const activeTok = getActiveBearerToken(session);
    if (activeTok) {
      logoutBackendSession(activeTok);
    }
    hasFetchedRef.current = false;
    setSession(null);
    setAuthProfile(null);
    setUserPermissions([]);
    setUserRole('reader');
    setAccessDeniedSection(null);
    setUploadedFiles([]);
    saveReaderSession(null);
    localStorage.removeItem('dyno_session');
    localStorage.removeItem('dyno_inventory_cache');
    localStorage.removeItem(CACHE_USER_KEY);
    await clearFileCache();
    supabase.auth.signOut().catch(() => {});
    setAuthEmail('');
    setAuthPassword('');
    setAuthError('');
    if (typeof window !== 'undefined' && window.location.pathname !== '/') {
      window.history.replaceState({}, '', '/');
    }
  };

  const data = useMemo(() => {
    const excludeConfigArchives = isExcludeConfigArchivesEnabled();
    return uploadedFiles
      .filter(file => 
        !isExcludedDailySyncFile(file.name) &&
        !(excludeConfigArchives && isExcludedConfigArchiveFile(file.name)) &&
        !(file.name || '').startsWith('[RETURN]') && 
        !(file.name || '').startsWith('[INVENTORY]') &&
        !(file.name || '').startsWith('[LAUNCH_DATES]') &&
        !(file.name || '').startsWith('[CANCELLATION]')
      )
      .flatMap(file => file.data);
  }, [uploadedFiles]);

  const returnData = useMemo(() => {
    return uploadedFiles
      .filter(file => (file.name || '').startsWith('[RETURN]'))
      .flatMap(file => file.data);
  }, [uploadedFiles]);

  const cancellationData = useMemo(() => {
    return uploadedFiles
      .filter(file => (file.name || '').startsWith('[CANCELLATION]'))
      .flatMap(file => file.data || []);
  }, [uploadedFiles]);

  const latestInventoryData = useMemo(() => {
    const invFiles = uploadedFiles.filter(f => (f.name || '').startsWith('[INVENTORY]') && f.data && f.data.length > 0);
    if (invFiles.length === 0) return { date: null, map: {} };
    
    const sorted = [...invFiles].sort((a, b) => b.uploadDate - a.uploadDate);
    const latestFile = sorted[0];
    
    // Extract base name, e.g. "Current Inventory.xlsx" from "[INVENTORY] Current Inventory.xlsx (Part 1/10)"
    const getBaseName = (name) => {
      if (!name) return "";
      let base = name.replace(/^\[INVENTORY\]\s*/i, "");
      base = base.replace(/\s*\(Part\s+\d+\/\d+\)$/i, "");
      return base.trim();
    };
    
    const latestBase = getBaseName(latestFile.name);
    const group = sorted.filter(f => getBaseName(f.name) === latestBase);
    
    const map = {};
    group.forEach(file => {
      if (file.data) {
        file.data.forEach(row => {
          const sku = row.item_color || 'Unknown';
          if (!map[sku]) {
            map[sku] = 0;
          }
          map[sku] += row.total_inventory || 0;
        });
      }
    });
    
    return {
      date: latestFile.uploadDate,
      map
    };
  }, [uploadedFiles]);

  const skuLiveDatesMap = useMemo(() => {
    const launchDateFile = uploadedFiles.find(f => (f.name || '').startsWith('[LAUNCH_DATES]'));
    const map = {};
    if (launchDateFile && launchDateFile.data) {
      launchDateFile.data.forEach(row => {
        const rawSku = row.sku || row.item_color || row.barcode || row.itemcolor;
        const rawDate = row.live_date || row.launch_date || row.date || row.livedate || row.launchdate;
        if (rawSku && rawDate) {
          const skuStr = String(rawSku).trim().toUpperCase();
          let dateObj = null;
          if (rawDate instanceof Date) {
            dateObj = rawDate;
          } else {
            const parsed = new Date(rawDate);
            if (!isNaN(parsed.getTime())) {
              dateObj = parsed;
            }
          }
          if (dateObj) {
            map[skuStr] = dateObj;
          }
        }
      });
    }
    return map;
  }, [uploadedFiles]);

  const inventoryDrrData = useMemo(() => {
    if (activePage !== 'inventory') return [];
    const today = new Date();
    const rangeStart = new Date(today);
    rangeStart.setDate(today.getDate() - selectedDrrRange);

    // Filter sales to range
    const rangeSales = data.filter(item => {
      if (!item.parsedDate) return false;
      const d = new Date(item.parsedDate);
      return d >= rangeStart && d <= today;
    });

    // Count sales per SKU
    const salesCountMap = {};
    rangeSales.forEach(item => {
      const sku = String(item.item_color || '').trim().toUpperCase();
      if (sku && sku !== 'UNKNOWN') {
        salesCountMap[sku] = (salesCountMap[sku] || 0) + 1;
      }
    });

    // Get list of unique SKUs that have ever been sold or have a launch date
    const uniqueSkus = new Set([
      ...Object.keys(salesCountMap),
      ...Object.keys(skuLiveDatesMap)
    ]);

    // Calculate DRR and PO recommendations
    const list = Array.from(uniqueSkus).map(sku => {
      const launchDate = skuLiveDatesMap[sku] || null;
      let activeDays = selectedDrrRange;
      let ageDays = null;

      if (launchDate) {
        const diffTime = today - launchDate;
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        ageDays = diffDays >= 0 ? diffDays : 0;
        
        if (diffDays < 0) {
          activeDays = 0;
        } else {
          activeDays = Math.max(1, Math.min(selectedDrrRange, diffDays));
        }
      }

      const unitsSold = salesCountMap[sku] || 0;
      const drr = activeDays > 0 ? unitsSold / activeDays : 0;

      // Identify if it's a "New Launch" (launched in the last 90 days)
      const isNewLaunch = ageDays !== null && ageDays <= 90;

      // PO Qty Recommendation based on DRR thresholds for New Launches
      let poRecommendation = 0;
      let alertLevel = 'normal'; // 'normal', 'yellow', 'orange', 'red', 'danger'
      let alarmMessage = 'Normal / No Action';

      if (isNewLaunch) {
        if (drr >= 2.0) {
          poRecommendation = 1000;
          alertLevel = 'danger';
          alarmMessage = 'Raise 1000 Qty PO';
        } else if (drr >= 1.5) {
          poRecommendation = 800;
          alertLevel = 'red';
          alarmMessage = 'Raise 800 Qty PO';
        } else if (drr >= 1.0) {
          poRecommendation = 600;
          alertLevel = 'orange';
          alarmMessage = 'Raise 600 Qty PO';
        } else if (drr >= 0.8) {
          poRecommendation = 400;
          alertLevel = 'yellow';
          alarmMessage = 'Raise 400 Qty PO';
        }
      }

      const inventoryQty = latestInventoryData && latestInventoryData.map ? (latestInventoryData.map[sku] || 0) : 0;

      return {
        sku,
        launchDate,
        ageDays,
        unitsSold,
        activeDays,
        drr,
        isNewLaunch,
        poRecommendation,
        alertLevel,
        alarmMessage,
        inventoryQty
      };
    });

    return list;
  }, [activePage, data, skuLiveDatesMap, selectedDrrRange, latestInventoryData]);

  const [inventorySortField, setInventorySortField] = useState('drr');
  const [inventorySortOrder, setInventorySortOrder] = useState('desc');

  useEffect(() => {
    setInventoryPage(1);
  }, [inventorySearch, inventoryTab, selectedDrrRange]);

  const filteredInventory = useMemo(() => {
    return inventoryDrrData.filter(item => {
      // Search filter
      const matchesSearch = item.sku.toLowerCase().includes(inventorySearch.toLowerCase());
      if (!matchesSearch) return false;

      // Tab filter
      if (inventoryTab === 'alerts') {
        return item.poRecommendation > 0;
      }
      if (inventoryTab === 'new_launches') {
        return item.isNewLaunch;
      }
      return true;
    });
  }, [inventoryDrrData, inventorySearch, inventoryTab]);

  const sortedInventory = useMemo(() => {
    return [...filteredInventory].sort((a, b) => {
      let valA = a[inventorySortField];
      let valB = b[inventorySortField];

      // Handle nulls
      if (valA === null || valA === undefined) return 1;
      if (valB === null || valB === undefined) return -1;

      if (valA < valB) return inventorySortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return inventorySortOrder === 'asc' ? 1 : -1;
      return 0;
    });
  }, [filteredInventory, inventorySortField, inventorySortOrder]);

  const paginatedInventory = useMemo(() => {
    const startIdx = (inventoryPage - 1) * 50;
    return sortedInventory.slice(startIdx, startIdx + 50);
  }, [sortedInventory, inventoryPage]);

  const totalInventoryPages = Math.ceil(sortedInventory.length / 50) || 1;

  const validateSalesData = (parsedData) => {
    if (!parsedData || parsedData.length === 0) return [];
    
    const missingColumns = new Set();
    
    parsedData.forEach(row => {
      // Skip empty rows
      const isEmptyRow = Object.values(row).every(v => v === undefined || v === null || String(v).trim() === '');
      if (isEmptyRow) return;

      // Create a normalized key version of the raw row for this scan
      const normRow = {};
      for (const k in row) {
        const normKey = k.trim().toLowerCase().replace(/\s+/g, '_');
        normRow[normKey] = row[k];
      }

      // 1. Date check
      const dayKey = Object.keys(normRow).find(k => k === 'day');
      const dateKey = Object.keys(normRow).find(k => k === 'date');
      const dynamicDateKey = Object.keys(normRow).find(k => k.includes('date') && k !== 'parseddate' && k !== 'formatteddate' && k !== 'dispatch_date');
      const matchedDateKey = dayKey || dateKey || dynamicDateKey;
      
      const dateVal = matchedDateKey !== undefined ? normRow[matchedDateKey] : undefined;
      if (dateVal === undefined || dateVal === null || String(dateVal).trim() === '') {
        missingColumns.add('Date');
      }

      // 2. Size check
      const matchedSizeKey = Object.keys(normRow).find(k => k === 'size' || k === 'item_type_size' || k === 'itemtypesize');
      const sizeVal = matchedSizeKey !== undefined ? normRow[matchedSizeKey] : undefined;
      if (sizeVal === undefined || sizeVal === null || String(sizeVal).trim() === '') {
        missingColumns.add('Size');
      }

      // 3. Item Color check
      const matchedColorKey = Object.keys(normRow).find(k => k === 'item_color' || k === 'itemcolor' || k === 'barcode');
      const colorVal = matchedColorKey !== undefined ? normRow[matchedColorKey] : undefined;
      if (colorVal === undefined || colorVal === null || String(colorVal).trim() === '') {
        missingColumns.add('Item Color');
      }

      // 4. Category check
      const matchedCatKey = Object.keys(normRow).find(k => k === 'categories' || k === 'category');
      const catVal = matchedCatKey !== undefined ? normRow[matchedCatKey] : undefined;
      if (catVal === undefined || catVal === null || String(catVal).trim() === '') {
        missingColumns.add('Category');
      }

      // 5. Division check
      const divVal = normRow.division;
      if (divVal === undefined || divVal === null || String(divVal).trim() === '') {
        missingColumns.add('Division');
      }

      // 6. Price check (New SP only - blank only, 0 is allowed!)
      const matchedPriceKey = Object.keys(normRow).find(k => k === 'new_sp' || k === 'newsp');
      const priceVal = matchedPriceKey !== undefined ? normRow[matchedPriceKey] : undefined;
      if (priceVal === undefined || priceVal === null || String(priceVal).trim() === '') {
        missingColumns.add('New SP');
      }

      // 7. Channel check
      const matchedChannelKey = Object.keys(normRow).find(k => k === 'channel_name' || k === 'channelname' || k === 'channel');
      const channelVal = matchedChannelKey !== undefined ? normRow[matchedChannelKey] : undefined;
      if (channelVal === undefined || channelVal === null || String(channelVal).trim() === '') {
        missingColumns.add('Channel');
      }
    });

    return Array.from(missingColumns);
  };

  const saveSalesDataToDb = async (normalizedData, file, targetElement) => {
    if (isExcludedDailySyncFile(file.name)) {
      alert(`File "${file.name}" is excluded by the [DAILY_SYNC] exclusion rule and cannot be uploaded.`);
      return;
    }
    const chunkSize = 1000;
    const chunks = [];
    for (let i = 0; i < normalizedData.length; i += chunkSize) {
      chunks.push(normalizedData.slice(i, i + chunkSize));
    }

    setIsLoading(true);
    let success = true;
    let errorMessage = "";

    for (let i = 0; i < chunks.length; i++) {
      const chunk = chunks[i];
      const newFileEntry = {
        name: chunks.length > 1 ? `${file.name} (Part ${i + 1}/${chunks.length})` : file.name,
        record_count: chunk.length,
        data: chunk
      };

      const { error } = await insertFileEntryAuthorized(newFileEntry);
      if (error) {
        console.error("Upload chunk error:", error);
        success = false;
        errorMessage = error.message;
        break;
      }
      
      if (i < chunks.length - 1) {
        await new Promise(resolve => setTimeout(resolve, 300));
      }
    }

    setIsLoading(false);
    if (targetElement) {
      targetElement.value = null;
    }

    if (success) {
      await purgeRealtimeSyncForManualFile(file, normalizedData);
      fetchData();
    } else {
      alert(`Error saving file to database: ${errorMessage}. If the file is too large, it partially uploaded.`);
    }
  };

  const handleFileUpload = (e) => {
    if (!canOperate) return;
    const file = e.target.files[0];
    if (!file) return;
    if (isExcludedDailySyncFile(file.name)) {
      alert(`The file "${file.name}" follows the [DAILY_SYNC] naming convention and is excluded from being synced, processed, or uploaded.`);
      e.target.value = null;
      return;
    }
    const targetElement = e.target;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const bstr = event.target.result;
      const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const parsedData = XLSX.utils.sheet_to_json(ws);
      
      const normalizedData = parsedData.map(row => {
        const normalizedRow = {};
        for (const key in row) {
          const newKey = key.trim().toLowerCase().replace(/\s+/g, '_');
          normalizedRow[newKey] = row[key];
        }

        // Find the date field by searching for keys dynamically, giving absolute priority to "day"
        let rawDate = undefined;
        const dayKey = Object.keys(normalizedRow).find(k => k === 'day');
        if (dayKey) {
          rawDate = normalizedRow[dayKey];
        }
        if (rawDate === undefined) {
          rawDate = normalizedRow.date;
        }
        if (rawDate === undefined) {
          const dateKey = Object.keys(normalizedRow).find(k => k.includes('date') && k !== 'parseddate' && k !== 'formatteddate' && k !== 'dispatch_date');
          if (dateKey) {
            rawDate = normalizedRow[dateKey];
          }
        }
        const rawYear = normalizedRow.year; // Check for a separate 'year' column
         
        let dateObj = null;
        if (rawDate) {
          if (rawDate instanceof Date) {
            dateObj = new Date(rawDate);
            if (rawYear && !isNaN(rawYear)) {
              dateObj.setFullYear(parseInt(rawYear));
            }
          } else {
            try {
              let dateStr = rawDate.toString().trim();
              if (rawYear && !isNaN(rawYear)) {
                const yearStr = rawYear.toString().trim();
                if (!dateStr.includes(yearStr)) {
                  dateStr = `${dateStr} ${yearStr}`;
                }
              }
              dateObj = new Date(dateStr);
              if (isNaN(dateObj.getTime())) dateObj = null;
            } catch {
              dateObj = null;
            }
          }
        }

        let monthName = 'Unknown';
        let formattedDate = 'Unknown';
        let fyVal = '2026';

        if (dateObj) {
          const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
          monthName = monthNames[dateObj.getMonth()];
          const day = dateObj.getDate().toString().padStart(2, '0');
          formattedDate = `${day} ${monthNames[dateObj.getMonth()]}`;
          
          const year = dateObj.getFullYear();
          const month = dateObj.getMonth();
          if (year < 2024) {
            fyVal = '2026';
          } else {
            const fyStartYear = month >= 3 ? year : year - 1;
            fyVal = fyStartYear.toString();
          }
          dateObj = correctParsedDate(dateObj, fyVal);
        }

        const priceVal = normalizedRow.new_sp || normalizedRow.newsp || normalizedRow.total_selling_price || normalizedRow.totalsellingprice || normalizedRow.price || 0;
        const parsedPriceVal = parseFloat(priceVal) || 0;

        const orderItemCodeVal = normalizedRow.order_item_code || normalizedRow.sale_order_item_code || normalizedRow.orderitemcode || null;
        const orderTimeInfo = extractOrderTimeFromNormalizedRow(normalizedRow);

        return {
          parsedDate: dateObj ? dateObj.toISOString() : null,
          monthName,
          formattedDate,
          fy: fyVal,
          priceVal: parsedPriceVal,
          new_sp: normalizedRow.new_sp ?? normalizedRow.newsp ?? null,
          division: normalizedRow.division || 'Unknown',
          channel_name: normalizeChannelName(normalizedRow.channel_name || normalizedRow.channelname || normalizedRow.channel),
          categories: resolveCategory(normalizedRow.categories || normalizedRow.category, normalizedRow.item_color || normalizedRow.barcode, normalizedRow.item_color || normalizedRow.itemcolor),
          item_color: normalizedRow.item_color || normalizedRow.itemcolor || normalizedRow.barcode || 'Unknown',
          item_type_size: normalizedRow.item_type_size || normalizedRow.itemtypesize || normalizedRow.size || 'Unknown',
          ...(orderItemCodeVal ? { orderItemCode: String(orderItemCodeVal).trim() } : {}),
          ...(orderTimeInfo.orderDateTime ? { orderDateTime: orderTimeInfo.orderDateTime } : {}),
          ...(orderTimeInfo.orderHour !== null ? { orderHour: orderTimeInfo.orderHour } : {})
        };
      });

      const missingColumns = validateSalesData(parsedData);

      const proceedWithDuplicatePreview = async () => {
        const fileChecksum = await computeFileChecksum(file);
        const dupReport = analyzeUploadDuplicates({
          fileName: file.name,
          fileChecksum,
          candidateRows: normalizedData,
          existingFiles: uploadedFiles,
          existingRows: data,
          uploadType: 'sales'
        });

        const executeSave = async () => {
          await saveSalesDataToDb(normalizedData, file, targetElement);
          recordUploadedFileChecksum({
            checksum: fileChecksum,
            fileName: file.name,
            uploadType: 'sales',
            rowCount: normalizedData.length
          });
        };

        if (dupReport.hasPotentialDuplicates) {
          setDuplicateUploadModal({
            isOpen: true,
            report: dupReport,
            onConfirm: () => {
              setDuplicateUploadModal(prev => ({ ...prev, isOpen: false }));
              executeSave();
            },
            onCancel: () => {
              targetElement.value = null;
              setDuplicateUploadModal(prev => ({ ...prev, isOpen: false }));
            }
          });
          return;
        }
        await executeSave();
      };

      if (missingColumns.length > 0) {
        setValidationModal({
          isOpen: true,
          missingColumns,
          onConfirm: () => {
            setValidationModal(prev => ({ ...prev, isOpen: false }));
            proceedWithDuplicatePreview();
          },
          onCancel: () => {
            targetElement.value = null;
            setValidationModal(prev => ({ ...prev, isOpen: false }));
          }
        });
        return;
      }

      await proceedWithDuplicatePreview();
    };
    reader.readAsBinaryString(file);
  };

  const handleLiveDatesUpload = async (e) => {
    if (!canOperate) return;
    const file = e.target.files[0];
    if (!file) return;
    const targetElement = e.target;

    setIsUploadingLiveDates(true);
    setLiveDatesError('');
    setLiveDatesSuccess('');

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const bstr = event.target.result;
        const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const parsedData = XLSX.utils.sheet_to_json(ws);

        if (parsedData.length === 0) {
          throw new Error("The selected file is empty.");
        }

        // Verify structure
        const firstRow = parsedData[0];
        const normalizedKeys = Object.keys(firstRow).map(k => k.trim().toLowerCase().replace(/\s+/g, '_'));
        const hasSku = normalizedKeys.some(k => 
          k.includes('sku') || 
          k.includes('item_color') || 
          k.includes('barcode') || 
          k.includes('itemcolor') ||
          k.includes('item_name') ||
          k.includes('style_id')
        );
        const hasDate = normalizedKeys.some(k => k.includes('date') || k.includes('live') || k.includes('launch'));

        if (!hasSku || !hasDate) {
          throw new Error("Invalid file format. The file must contain at least one product column (SKU/Item Color/Barcode) and a launch date column (Live Date/Launch Date).");
        }

        // Custom date string parser for formats like "dd mmm yyyy"
        const parseCustomDateString = (str) => {
          if (!str) return null;
          const s = String(str).trim();
          
          // Try standard Date parsing
          const parsed = new Date(s);
          if (!isNaN(parsed.getTime())) {
            return parsed;
          }
          
          // Match "dd mmm yyyy" (e.g., "14 Jul 2026") or "dd-mmm-yyyy"
          const match = s.match(/^(\d{1,2})[\s\-]+([a-zA-Z]{3,9})[\s\-]+(\d{4})$/);
          if (match) {
            const day = parseInt(match[1], 10);
            const monthStr = match[2].toLowerCase().substring(0, 3);
            const year = parseInt(match[3], 10);
            
            const months = {
              jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
              jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
            };
            
            if (months[monthStr] !== undefined) {
              const date = new Date(year, months[monthStr], day);
              if (!isNaN(date.getTime())) {
                return date;
              }
            }
          }
          return null;
        };

        // Fetch existing launch date files to merge (Admin via Supabase, Editor via verified backend API)
        let launchDateFiles = [];
        if (userRole === 'editor') {
          const token = getActiveBearerToken(session);
          const metaRes = await fetchReaderFilesMetadata({ token });
          const launchMeta = (metaRes.files || []).filter(f => (f.name || '').startsWith('[LAUNCH_DATES]'));
          if (launchMeta.length > 0) {
            const batchRes = await fetchReaderFilesBatch(launchMeta.map(f => f.id), { token });
            launchDateFiles = batchRes.files || [];
          }
        } else {
          const { data: existingFiles, error: fetchError } = await supabase
            .from('uploaded_files')
            .select('id, name, data');
          if (fetchError) throw fetchError;
          launchDateFiles = existingFiles.filter(f => (f.name || '').startsWith('[LAUNCH_DATES]'));
        }

        // Build existing mapping from existing [LAUNCH_DATES] files in database
        const existingMap = {};
        
        launchDateFiles.forEach(f => {
          if (f.data && Array.isArray(f.data)) {
            f.data.forEach(row => {
              const sku = row.sku || row.item_color || row.barcode || row.itemcolor;
              const date = row.live_date || row.launch_date || row.date || row.livedate || row.launchdate;
              if (sku && date) {
                existingMap[String(sku).trim().toUpperCase()] = date;
              }
            });
          }
        });

        let newRecordsCount = 0;

        // Process newly uploaded rows
        const newlyUploadedRows = parsedData.map(row => {
          const norm = {};
          for (const key in row) {
            norm[key.trim().toLowerCase().replace(/\s+/g, '_')] = row[key];
          }
          const sku = norm.sku || norm.item_color || norm.barcode || norm.itemcolor || norm['item_name-color'] || norm.item_name_color || norm.style_id || norm.item_name;
          const liveDateVal = norm.live_date || norm.launch_date || norm.date || norm.livedate || norm.launchdate;

          let formattedDate = null;
          if (liveDateVal) {
            const dateObj = parseCustomDateString(liveDateVal);
            if (dateObj) {
              formattedDate = dateObj.toISOString();
            }
          }

          return {
            sku: sku ? String(sku).trim().toUpperCase() : 'Unknown',
            live_date: formattedDate
          };
        }).filter(r => r.sku !== 'Unknown' && r.live_date !== null);

        // Merge: keep database's existing date if there is a match, else insert the new one
        const mergedData = [];
        const seenSkus = new Set();

        // Add existing ones first to ensure their dates are preserved
        Object.keys(existingMap).forEach(sku => {
          mergedData.push({
            sku,
            live_date: existingMap[sku]
          });
          seenSkus.add(sku);
        });

        // Add newly uploaded ones only if they don't exist yet
        newlyUploadedRows.forEach(row => {
          if (!seenSkus.has(row.sku)) {
            mergedData.push(row);
            seenSkus.add(row.sku);
            newRecordsCount++;
          }
        });

        if (mergedData.length === 0) {
          throw new Error("No launch date records were parsed.");
        }

        // Delete all old launch date files from database to replace with merged data
        const fileIdsToDelete = launchDateFiles.map(f => f.id);
        if (fileIdsToDelete.length > 0) {
          const { error: deleteError } = await deleteFilesAuthorized({ ids: fileIdsToDelete });

          if (deleteError) throw deleteError;
        }

        // Upload merged file
        const newFileEntry = {
          name: `[LAUNCH_DATES] SKU Live Dates.xlsx`,
          record_count: mergedData.length,
          data: mergedData
        };

        const { error: insertError } = await insertFileEntryAuthorized(newFileEntry);

        if (insertError) throw insertError;

        setLiveDatesSuccess(`Uploaded. Added ${newRecordsCount} new SKUs. Total SKUs: ${mergedData.length}.`);
        fetchData(); // Reload metadata and data
      } catch (err) {
        console.error(err);
        setLiveDatesError(err.message || "An error occurred while uploading live dates.");
      } finally {
        setIsUploadingLiveDates(false);
        if (targetElement) {
          targetElement.value = null;
        }
      }
    };
    reader.readAsBinaryString(file);
  };

  const saveReconciliationDataToDb = async (normalizedData, targetMonth, targetYear) => {
    try {
      setIsReconciling(true);
      setRecoError('');
      setRecoSuccess('');

      // Map months to their common abbreviation
      const monthAbbrs = {
        'January': 'jan',
        'February': 'feb',
        'March': 'mar',
        'April': 'apr',
        'May': 'may',
        'June': 'jun',
        'July': 'jul',
        'August': 'aug',
        'September': 'sep',
        'October': 'oct',
        'November': 'nov',
        'December': 'dec'
      };

      const targetMonthLower = targetMonth.toLowerCase();
      const targetAbbr = monthAbbrs[targetMonth];

      // 1. Fetch existing files to filter matches (Admin via Supabase, Editor via verified backend API)
      let dbFiles = [];
      if (userRole === 'editor') {
        const token = getActiveBearerToken(session);
        const metaRes = await fetchReaderFilesMetadata({ token });
        const candidateMeta = (metaRes.files || []).filter(f => {
          const name = f.name || '';
          if (name.startsWith('[RETURN]') || name.startsWith('[INVENTORY]') || name.startsWith('[CANCELLATION]') || name.startsWith('[LAUNCH_DATES]')) return false;
          const lowerName = name.toLowerCase();
          return lowerName.includes(targetMonthLower) || (targetAbbr && lowerName.includes(targetAbbr));
        });
        for (let i = 0; i < candidateMeta.length; i += 10) {
          const sliceIds = candidateMeta.slice(i, i + 10).map(f => f.id);
          const batchRes = await fetchReaderFilesBatch(sliceIds, { token });
          dbFiles.push(...(batchRes.files || []));
        }
      } else {
        const { data: fetchedFiles, error: fetchError } = await supabase
          .from('uploaded_files')
          .select('id, name, data');

        if (fetchError) throw fetchError;
        dbFiles = fetchedFiles || [];
      }

      // Filter file records to delete
      const filesToDelete = dbFiles.filter(f => {
        const name = f.name || '';
        // Skip return, inventory, cancellation, and launch dates files
        if (name.startsWith('[RETURN]') || name.startsWith('[INVENTORY]') || name.startsWith('[CANCELLATION]') || name.startsWith('[LAUNCH_DATES]')) return false;

        const lowerName = name.toLowerCase();
        const matchesMonth = lowerName.includes(targetMonthLower) || (targetAbbr && lowerName.includes(targetAbbr));
        if (!matchesMonth) return false;

        // Verify that at least one row in the file belongs to the target year
        if (f.data && Array.isArray(f.data) && f.data.length > 0) {
          const firstRow = f.data[0];
          
          // Check financial year property first
          const rowFy = firstRow.fy || firstRow.FY;
          if (rowFy && rowFy.toString() === targetYear) {
            return true;
          }

          // Fallback to date parsing
          const dateStr = firstRow.parsedDate || firstRow.parseddate || firstRow.date || firstRow.day;
          if (dateStr) {
            const dateObj = new Date(dateStr);
            if (!isNaN(dateObj.getTime())) {
              const rowYear = dateObj.getFullYear();
              if (rowYear.toString() === targetYear) return true;
              // Fallback for legacy 2001 parser bug: if targetYear is 2026, also match any year < 2024
              if (targetYear === '2026' && rowYear < 2024) return true;
            }
          }
        }
        return false;
      });

      const fileIdsToDelete = filesToDelete.map(f => f.id);
      const deletedFileNames = filesToDelete.map(f => f.name);

      console.log(`Reconciliation: deleting files for ${targetMonth} ${targetYear}:`, deletedFileNames);

      // 2. Delete matched files from Supabase
      if (fileIdsToDelete.length > 0) {
        const { error: deleteError } = await deleteFilesAuthorized({ ids: fileIdsToDelete });

        if (deleteError) throw deleteError;
      }

      // 3. Upload new reconciled file in chunks
      const chunkSize = 1000;
      const chunks = [];
      for (let i = 0; i < normalizedData.length; i += chunkSize) {
        chunks.push(normalizedData.slice(i, i + chunkSize));
      }

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const newFileEntry = {
          name: chunks.length > 1 
            ? `[RECO] ${targetMonth} ${targetYear} Reconciled Sales (Part ${i + 1}/${chunks.length})`
            : `[RECO] ${targetMonth} ${targetYear} Reconciled Sales`,
          record_count: chunk.length,
          data: chunk
        };

        const { error: insertError } = await insertFileEntryAuthorized(newFileEntry);

        if (insertError) throw insertError;

        if (i < chunks.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 300));
        }
      }

      // Success!
      setRecoSuccess(`Successfully reconciled ${targetMonth} ${targetYear}. Deleted ${fileIdsToDelete.length} old sales file(s) and uploaded new reconciled sales records.`);
      setRecoFile(null);
      
      // Reset file input element if found
      const fileInput = document.getElementById('reco-file-input');
      if (fileInput) fileInput.value = '';

      // Refresh dashboard data
      fetchData();

    } catch (err) {
      console.error(err);
      setRecoError(err.message || 'An error occurred during reconciliation.');
    } finally {
      setIsReconciling(false);
    }
  };

  const handleReconciliationUpload = () => {
    if (!canOperate) return;
    if (!recoFile) {
      setRecoError('Please choose a file to upload.');
      return;
    }
    if (!recoMonth) {
      setRecoError('Please select a month.');
      return;
    }

    setRecoError('');
    setRecoSuccess('');
    setIsReconciling(true);

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const bstr = event.target.result;
        const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const parsedData = XLSX.utils.sheet_to_json(ws);

        if (parsedData.length === 0) {
          throw new Error("The selected file is empty.");
        }

        const normalizedData = parsedData.map(row => {
          const normalizedRow = {};
          for (const key in row) {
            const newKey = key.trim().toLowerCase().replace(/\s+/g, '_');
            normalizedRow[newKey] = row[key];
          }

          let rawDate = undefined;
          const dayKey = Object.keys(normalizedRow).find(k => k === 'day');
          if (dayKey) {
            rawDate = normalizedRow[dayKey];
          }
          if (rawDate === undefined) {
            rawDate = normalizedRow.date;
          }
          if (rawDate === undefined) {
            const dateKey = Object.keys(normalizedRow).find(k => k.includes('date') && k !== 'parseddate' && k !== 'formatteddate' && k !== 'dispatch_date');
            if (dateKey) {
              rawDate = normalizedRow[dateKey];
            }
          }
          const rawYear = normalizedRow.year;

          let dateObj = null;
          if (rawDate) {
            if (rawDate instanceof Date) {
              dateObj = new Date(rawDate);
              if (rawYear && !isNaN(rawYear)) {
                dateObj.setFullYear(parseInt(rawYear));
              }
            } else {
              try {
                let dateStr = rawDate.toString().trim();
                if (rawYear && !isNaN(rawYear)) {
                  const yearStr = rawYear.toString().trim();
                  if (!dateStr.includes(yearStr)) {
                    dateStr = `${dateStr} ${yearStr}`;
                  }
                }
                dateObj = new Date(dateStr);
                if (isNaN(dateObj.getTime())) dateObj = null;
              } catch {
                dateObj = null;
              }
            }
          }

          let monthName = 'Unknown';
          let formattedDate = 'Unknown';
          let fyVal = '2026';

          if (dateObj) {
            const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
            monthName = monthNames[dateObj.getMonth()];
            const day = dateObj.getDate().toString().padStart(2, '0');
            formattedDate = `${day} ${monthNames[dateObj.getMonth()]}`;

            const year = dateObj.getFullYear();
            const month = dateObj.getMonth();
            if (year < 2024) {
              fyVal = '2026';
            } else {
              const fyStartYear = month >= 3 ? year : year - 1;
              fyVal = fyStartYear.toString();
            }
            dateObj = correctParsedDate(dateObj, fyVal);
          }

          const priceVal = normalizedRow.new_sp || normalizedRow.newsp || normalizedRow.total_selling_price || normalizedRow.totalsellingprice || normalizedRow.price || 0;
          const parsedPriceVal = parseFloat(priceVal) || 0;

          return {
            parsedDate: dateObj ? dateObj.toISOString() : null,
            monthName,
            formattedDate,
            fy: fyVal,
            priceVal: parsedPriceVal,
            new_sp: normalizedRow.new_sp ?? normalizedRow.newsp ?? null,
            division: normalizedRow.division || 'Unknown',
            channel_name: normalizeChannelName(normalizedRow.channel_name || normalizedRow.channelname || normalizedRow.channel),
            categories: normalizedRow.categories || normalizedRow.category || 'Unknown',
            item_color: normalizedRow.item_color || normalizedRow.itemcolor || normalizedRow.barcode || 'Unknown',
            item_type_size: normalizedRow.item_type_size || normalizedRow.itemtypesize || normalizedRow.size || 'Unknown',
            ...(() => {
              const info = extractOrderTimeFromNormalizedRow(normalizedRow);
              return {
                ...(info.orderDateTime ? { orderDateTime: info.orderDateTime } : {}),
                ...(info.orderHour !== null ? { orderHour: info.orderHour } : {})
              };
            })()
          };
        });

        const missingColumns = validateSalesData(parsedData);

        const runRecoDispatch = async () => {
          if (backendFeatures.DYNO_V2_SAFE_RECO) {
            try {
              const token = getActiveBearerToken(session);
              const chunkSize = 1000;
              const chunks = [];
              for (let i = 0; i < normalizedData.length; i += chunkSize) {
                const slice = normalizedData.slice(i, i + chunkSize);
                chunks.push({
                  chunk_index: chunks.length,
                  rows: slice,
                  record_count: slice.length,
                });
              }
              const fileChecksum = await computeFileChecksum(normalizedData);
              const res = await safeRecoStage({
                target_month: recoMonth,
                target_year: Number(recoYear),
                file_name: recoFile ? recoFile.name : `Reconciled_${recoMonth}_${recoYear}.xlsx`,
                file_checksum: fileChecksum,
                chunks,
                expected_chunks: chunks.length,
                expected_records: normalizedData.length,
              }, token);
              setSafeRecoPreview(res.preview || null);
              setRecoError('');
              setRecoSuccess('');
              setIsReconciling(false);
            } catch (stageErr) {
              setRecoError(stageErr.message || 'Safe reconciliation staging failed. Active data was not modified.');
              setIsReconciling(false);
            }
          } else {
            saveReconciliationDataToDb(normalizedData, recoMonth, recoYear);
          }
        };

        if (missingColumns.length > 0 && !backendFeatures.DYNO_V2_SAFE_RECO) {
          setValidationModal({
            isOpen: true,
            missingColumns,
            onConfirm: () => {
              runRecoDispatch();
              setValidationModal(prev => ({ ...prev, isOpen: false }));
            },
            onCancel: () => {
              setIsReconciling(false);
              const fileInput = document.getElementById('reco-file-input');
              if (fileInput) fileInput.value = '';
              setRecoFile(null);
              setValidationModal(prev => ({ ...prev, isOpen: false }));
            }
          });
          return;
        }

        runRecoDispatch();

      } catch (err) {
        console.error(err);
        setRecoError(err.message || 'An error occurred during reconciliation.');
        setIsReconciling(false);
      }
    };
    reader.readAsBinaryString(recoFile);
  };

  // Phase 2A.3: Safe Reconciliation Activate & Rollback Handlers (active only when DYNO_V2_SAFE_RECO is enabled)
  const handleActivateSafeReco = async (batchId) => {
    if (!canOperate || !batchId) return;
    setIsActivatingSafeReco(true);
    setRecoError('');
    try {
      const token = getActiveBearerToken(session);
      const res = await safeRecoActivate(batchId, {
        confirmed: true,
        expected_source_version_hash: safeRecoPreview?.source_version_hash || '',
      }, token);
      setSafeRecoPreview(null);
      setRecoSuccess(`Atomic reconciliation activated for ${res.target_month} ${res.target_year} (${res.new_records} records). Previous snapshot preserved for rollback.`);
      const hist = await safeRecoHistory(25, token);
      if (hist && Array.isArray(hist.history)) setSafeRecoHistoryList(hist.history);
    } catch (err) {
      setRecoError(err.message || 'Atomic activation failed — previous data remains intact.');
    } finally {
      setIsActivatingSafeReco(false);
    }
  };

  const handleRollbackSafeReco = async (batchId, forceConflictOverride = false) => {
    if (!canOperate || !batchId) return;
    setIsRollingBackSafeReco(true);
    setRecoError('');
    try {
      const token = getActiveBearerToken(session);
      const res = await safeRecoRollback(batchId, {
        confirmed: true,
        force_conflict_override: forceConflictOverride,
      }, token);
      setRecoSuccess(`Rollback complete for ${res.target_month} ${res.target_year} (restored ${res.restored_files} prior file snapshots).`);
      const hist = await safeRecoHistory(25, token);
      if (hist && Array.isArray(hist.history)) setSafeRecoHistoryList(hist.history);
    } catch (err) {
      setRecoError(err.message || 'Rollback failed — active data unchanged.');
    } finally {
      setIsRollingBackSafeReco(false);
    }
  };

  const handleReturnUpload = (e) => {
    if (!canOperate) return;
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const bstr = event.target.result;
      const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const parsedData = XLSX.utils.sheet_to_json(ws);
      
      const normalizedData = parsedData.map(row => {
        const normalizedRow = {};
        for (const key in row) {
          const newKey = key.trim().toLowerCase().replace(/\s+/g, '_');
          normalizedRow[newKey] = row[key];
        }

        let rawDate = normalizedRow.date_1; // check yellow-marked date column first
        if (rawDate === undefined) {
          rawDate = normalizedRow.date;
        }
        if (rawDate === undefined) {
          const dayKey = Object.keys(normalizedRow).find(k => k === 'day');
          if (dayKey) {
            rawDate = normalizedRow[dayKey];
          }
        }
        if (rawDate === undefined) {
          const dateKey = Object.keys(normalizedRow).find(k => k.includes('date') && k !== 'parseddate' && k !== 'formatteddate' && k !== 'dispatch_date');
          if (dateKey) {
            rawDate = normalizedRow[dateKey];
          }
        }

        const rawYear = normalizedRow.year;
         
        let dateObj = null;
        if (rawDate) {
          if (rawDate instanceof Date) {
            dateObj = new Date(rawDate);
            if (rawYear && !isNaN(rawYear)) {
              dateObj.setFullYear(parseInt(rawYear));
            }
          } else {
            try {
              let dateStr = rawDate.toString().trim();
              if (rawYear && !isNaN(rawYear)) {
                const yearStr = rawYear.toString().trim();
                if (!dateStr.includes(yearStr)) {
                  dateStr = `${dateStr} ${yearStr}`;
                }
              }
              
              if (!isNaN(dateStr) && parseFloat(dateStr) > 40000) {
                dateObj = new Date((parseFloat(dateStr) - 25569) * 86400 * 1000);
              } else {
                dateObj = new Date(dateStr);
              }
              if (isNaN(dateObj.getTime())) dateObj = null;
            } catch {
              dateObj = null;
            }
          }
        }

        let monthName = normalizedRow.month || 'Unknown';
        let formattedDate = 'Unknown';
        let fyVal = '2026';

        if (dateObj) {
          const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
          monthName = monthNames[dateObj.getMonth()];
          const day = dateObj.getDate().toString().padStart(2, '0');
          formattedDate = `${day} ${monthNames[dateObj.getMonth()]}`;
          
          const year = dateObj.getFullYear();
          const month = dateObj.getMonth();
          if (year < 2024) {
            fyVal = '2026';
          } else {
            const fyStartYear = month >= 3 ? year : year - 1;
            if (fyStartYear === 2025) {
              fyVal = '2025';
            } else {
              fyVal = '2026';
            }
          }
          dateObj = correctParsedDate(dateObj, fyVal);
        } else if (typeof monthName === 'string') {
          const monthClean = monthName.trim().toLowerCase();
          const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
          const idx = monthNames.indexOf(monthClean);
          if (idx !== -1) {
            monthName = monthNames[idx].charAt(0).toUpperCase() + monthNames[idx].slice(1);
          }
        }

        const returnQty = parseFloat(normalizedRow.qty || normalizedRow.return_qty || normalizedRow.returnqty || 1) || 1;
        const rawChannel = normalizedRow.channel_entry || normalizedRow.channel_ledger || normalizedRow.channel || 'Unknown';
        const channelName = normalizeChannelName(rawChannel);
        const itemColor = normalizedRow.item_color || normalizedRow.product_sku_code || normalizedRow.sku || 'Unknown';
        const divisionVal = normalizedRow.division || 'Unknown';
        const categoryVal = normalizedRow.category || normalizedRow.categories || 'Unknown';
          const returnTypeVal = normalizedRow.return_type || normalizedRow.returntype || 'Customer Return';
          const returnPriceVal = parseFloat(normalizedRow.total || normalizedRow.unit_price || normalizedRow.sales || normalizedRow.price || 0) || 0;
          const returnTotalVal = parseFloat(normalizedRow.total || returnPriceVal || 0) || 0;

        const returnOrderItemCode = normalizedRow.order_item_code || normalizedRow.sale_order_item_code || normalizedRow.orderitemcode || null;

        return {
          parsedDate: dateObj ? dateObj.toISOString() : null,
          monthName,
          formattedDate,
          fy: fyVal,
          channel_name: channelName,
          item_color: itemColor,
          return_qty: returnQty,
          division: divisionVal,
          categories: categoryVal,
            return_type: returnTypeVal,
            price: returnPriceVal,
            total: returnTotalVal,
            is_return: true,
            ...(returnOrderItemCode ? { orderItemCode: String(returnOrderItemCode).trim() } : {})
        };
      });

      const executeReturnUpload = async (fileChecksum) => {
        const chunkSize = 1000;
        const chunks = [];
        for (let i = 0; i < normalizedData.length; i += chunkSize) {
          chunks.push(normalizedData.slice(i, i + chunkSize));
        }

        setIsLoading(true);
        let success = true;
        let errorMessage = "";

        for (let i = 0; i < chunks.length; i++) {
          const chunk = chunks[i];
          const newFileEntry = {
            name: chunks.length > 1 ? `[RETURN] ${file.name} (Part ${i + 1}/${chunks.length})` : `[RETURN] ${file.name}`,
            record_count: chunk.length,
            data: chunk
          };

          const { error } = await insertFileEntryAuthorized(newFileEntry);
          if (error) {
            console.error("Upload chunk error:", error);
            success = false;
            errorMessage = error.message;
            break;
          }
          
          if (i < chunks.length - 1) {
            await new Promise(resolve => setTimeout(resolve, 300));
          }
        }

        setIsLoading(false);
        e.target.value = null;

        if (success) {
          recordUploadedFileChecksum({
            checksum: fileChecksum,
            fileName: file.name,
            uploadType: 'returns',
            rowCount: normalizedData.length
          });
          fetchData();
        } else {
          alert(`Error saving file to database: ${errorMessage}`);
        }
      };

      const fileChecksum = await computeFileChecksum(file);
      const dupReport = analyzeUploadDuplicates({
        fileName: file.name,
        fileChecksum,
        candidateRows: normalizedData,
        existingFiles: uploadedFiles,
        existingRows: returnData,
        uploadType: 'returns'
      });

      if (dupReport.hasPotentialDuplicates) {
        setDuplicateUploadModal({
          isOpen: true,
          report: dupReport,
          onConfirm: () => {
            setDuplicateUploadModal(prev => ({ ...prev, isOpen: false }));
            executeReturnUpload(fileChecksum);
          },
          onCancel: () => {
            e.target.value = null;
            setDuplicateUploadModal(prev => ({ ...prev, isOpen: false }));
          }
        });
        return;
      }

      await executeReturnUpload(fileChecksum);
    };
    reader.readAsBinaryString(file);
  };

  const handleInventoryUpload = (e) => {
    if (!canOperate) return;
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      const bstr = event.target.result;
      const wb = XLSX.read(bstr, { type: 'binary', cellDates: true });
      const wsname = wb.SheetNames[0];
      const ws = wb.Sheets[wsname];
      const parsedData = XLSX.utils.sheet_to_json(ws);
      
      const normalizedData = parsedData.map(row => {
        const normalizedRow = {};
        for (const key in row) {
          const newKey = key.trim().toLowerCase().replace(/\s+/g, '_');
          normalizedRow[newKey] = row[key];
        }

        const itemColor = normalizedRow.item_color || normalizedRow.itemcolor || normalizedRow.sku || normalizedRow.barcode || 'Unknown';
        const totalInventory = parseFloat(normalizedRow.total_inventory || normalizedRow.totalinventory || normalizedRow.uniware || normalizedRow.qty || normalizedRow.quantity || 0) || 0;

        return {
          item_color: itemColor,
          total_inventory: totalInventory,
          is_inventory: true
        };
      });

      const chunkSize = 1000;
      const chunks = [];
      for (let i = 0; i < normalizedData.length; i += chunkSize) {
        chunks.push(normalizedData.slice(i, i + chunkSize));
      }

      setIsLoading(true);
      
      // Clear local state of old inventory files immediately
      setUploadedFiles(prev => prev.filter(f => !(f.name || '').startsWith('[INVENTORY]')));
      
      // Automatically clear out any old inventory files from database first
      const { error: deleteError } = await deleteFilesAuthorized({ prefix: '[INVENTORY]' });
        
      if (deleteError) {
        console.error("Error clearing old inventory files:", deleteError);
        alert(`Failed to delete previous inventory data: ${deleteError.message}`);
        setIsLoading(false);
        return;
      }

      let success = true;
      let errorMessage = "";

      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const newFileEntry = {
          name: chunks.length > 1 ? `[INVENTORY] ${file.name} (Part ${i + 1}/${chunks.length})` : `[INVENTORY] ${file.name}`,
          record_count: chunk.length,
          data: chunk
        };

        const { error } = await insertFileEntryAuthorized(newFileEntry);
        if (error) {
          console.error("Upload inventory chunk error:", error);
          success = false;
          errorMessage = error.message;
          break;
        }
        
        if (i < chunks.length - 1) {
          await new Promise(resolve => setTimeout(resolve, 300));
        }
      }

      setIsLoading(false);
      e.target.value = null;

      if (success) {
        fetchData();
      } else {
        alert(`Error saving inventory file to database: ${errorMessage}`);
      }
    };
    reader.readAsBinaryString(file);
  };

  const handleDeleteFile = async (fileId) => {
    if (!canOperate) return;
    const { error } = await deleteFilesAuthorized({ id: fileId });
    if (!error) {
      setUploadedFiles(prev => prev.filter(f => f.id !== fileId));
    } else {
      alert("Error deleting file.");
    }
  };

  // Phase 2A.3: Safe Raw File Deletion with Impact Preview & Chunk-Group Protection
  const openSafeDeleteModal = (file) => {
    if (!canOperate || !file) return;
    const name = file.name || '';
    let category = 'Sales';
    if (name.startsWith('[RETURN]')) category = 'Returns';
    else if (name.startsWith('[INVENTORY]')) category = 'Inventory';
    else if (name.startsWith('[CANCELLATION]')) category = 'Cancellations';
    else if (name.startsWith('[LAUNCH_DATES]')) category = 'SKU Live Dates';
    else if (name.startsWith('[RECO]')) category = 'Reconciled Sales';
    else if (name.startsWith('[REALTIME_SYNC]')) category = 'Realtime Sync';
    else if (name.startsWith('[CONFIG]')) category = 'Config / Archive';

    const chunkMatch = name.match(/^(.*)\s+\(Part\s+\d+\/\d+\)\s*$/i);
    let chunkGroup = [file];
    if (chunkMatch) {
      const baseName = chunkMatch[1].trim();
      chunkGroup = uploadedFiles.filter(f => {
        const m = (f.name || '').match(/^(.*)\s+\(Part\s+\d+\/\d+\)\s*$/i);
        return m && m[1].trim() === baseName;
      });
      if (!chunkGroup.length) chunkGroup = [file];
    }

    const totalRecords = chunkGroup.reduce((acc, f) => acc + (Number(f.recordCount) || (Array.isArray(f.data) ? f.data.length : 0)), 0);
    const dates = [];
    chunkGroup.forEach(f => {
      (Array.isArray(f.data) ? f.data : []).forEach(r => {
        const d = r?.formattedDate || r?.order_date || r?.date || r?.sale_order_date;
        if (d) dates.push(String(d).slice(0, 10));
      });
    });
    dates.sort();
    const dateRange = dates.length > 0 ? `${dates[0]} to ${dates[dates.length - 1]}` : 'Not date-scoped / metadata-only';

    setDeleteFileModal({
      isOpen: true,
      file,
      chunkGroup,
      category,
      totalRecords,
      dateRange,
      isDeleting: false,
    });
  };

  const confirmSafeDeleteFile = async () => {
    if (!canOperate || !deleteFileModal.isOpen || deleteFileModal.isDeleting) return;
    setDeleteFileModal(prev => ({ ...prev, isDeleting: true }));
    const targetIds = (deleteFileModal.chunkGroup || []).map(f => f.id).filter(Boolean);
    const failed = [];
    for (const id of targetIds) {
      const { error } = await deleteFilesAuthorized({ id });
      if (error) failed.push(id);
    }
    if (failed.length === 0) {
      const removedSet = new Set(targetIds);
      setUploadedFiles(prev => prev.filter(f => !removedSet.has(f.id)));
      setDeleteFileModal({ isOpen: false, file: null, chunkGroup: [], category: 'Sales', totalRecords: 0, dateRange: 'Unknown', isDeleting: false });
    } else {
      alert(`Error deleting ${failed.length} file(s). Please retry.`);
      setDeleteFileModal(prev => ({ ...prev, isDeleting: false }));
    }
  };

  const filterOptions = useMemo(() => {
    if (!data.length) return { months: [], dates: [], divisions: [], channels: [], categories: [] };
    
    const months = new Set();
    const dates = new Set();
    const divisions = new Set();
    const channels = new Set();
    const categories = new Set();
    const dateMap = new Map();

    const hasSelectedMonth = selectedMonth.length > 0 && !selectedMonth.includes('All') && !selectedMonth.includes('All Months');
    const selMonthSet = hasSelectedMonth ? new Set(selectedMonth) : null;

    data.forEach(row => {
      // Dynamic cascading based on Financial Year
      const rowFY = row.fy || 'FY26-27';
      if (selectedFY !== 'All' && rowFY !== selectedFY) return;

      const m = row.monthName || 'Unknown';
      months.add(m);
      
      // Cascading logic: Only add dates that match the selected months
      if (!selMonthSet || selMonthSet.has(m)) {
        const d = row.formattedDate || 'Unknown';
        dates.add(d);
        if (d !== 'Unknown' && !dateMap.has(d)) {
          let t = 0;
          if (row.parsedDate) {
            t = (row.parsedDate instanceof Date ? row.parsedDate : new Date(row.parsedDate)).getTime();
          }
          if (!isNaN(t) && t > 0) {
            dateMap.set(d, t);
          }
        }
      }

      divisions.add(row.division || 'Unknown');
      if (row.channel_name) channels.add(row.channel_name);
      categories.add(row.categories || row.category || 'Unknown');
    });

    const sortedDates = Array.from(dates).sort((a,b) => {
      if (a === 'Unknown') return 1;
      if (b === 'Unknown') return -1;
      return (dateMap.get(a) || 0) - (dateMap.get(b) || 0);
    });

    return {
      months: sortMonthsChronologicalDescending(Array.from(months), selectedFY),
      dates: sortedDates,
      divisions: Array.from(divisions).sort(),
      channels: Array.from(channels).sort(),
      categories: Array.from(categories).sort()
    };
  }, [data, selectedMonth, selectedFY]);

  const goalsMonths = useMemo(() => {
    return sortMonthsChronologicalDescending(CALENDAR_MONTHS_LIST, selectedFY);
  }, [selectedFY]);

  const filteredData = useMemo(() => {
    let effectiveStart = startDate;
    let effectiveEnd = endDate;
    if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
      [effectiveStart, effectiveEnd] = [effectiveEnd, effectiveStart];
    }
    const hasCustomRange = Boolean(effectiveStart || effectiveEnd);
    const hasMonthFilter = selectedMonth.length > 0 && !selectedMonth.includes('All') && !selectedMonth.includes('All Months');
    const selMonthsSet = hasMonthFilter ? new Set(selectedMonth) : null;
    const hasChannelFilter = selectedChannels.length > 0 && !selectedChannels.includes('All') && !selectedChannels.includes('All Channels');
    const selChannelsSet = hasChannelFilter ? new Set(selectedChannels) : null;
    const hasCategoryFilter = selectedCategories.length > 0;
    const selCategoriesSet = hasCategoryFilter ? new Set(selectedCategories) : null;
    const hasGenderFilter = selectedGenders.length > 0;
    const selGendersSet = hasGenderFilter ? new Set(selectedGenders) : null;

    return data.filter(row => {
      const fy = row.fy || 'FY26-27';
      if (selectedFY !== 'All' && fy !== selectedFY) return false;

      const month = row.monthName || 'Unknown';
      if (hasMonthFilter && !selMonthsSet.has(month)) return false;

      if (hasCustomRange) {
        const rowDateStr = getRowDateIso(row);
        if (effectiveStart && rowDateStr && rowDateStr < effectiveStart) return false;
        if (effectiveEnd && rowDateStr && rowDateStr > effectiveEnd) return false;
        if ((effectiveStart || effectiveEnd) && !rowDateStr) return false;
      } else {
        const date = row.formattedDate || 'Unknown';
        if (selectedDate !== 'All' && date !== selectedDate) return false;
      }

      const division = row.division || 'Unknown';
      if (selectedDivision !== 'All' && division !== selectedDivision) return false;

      const channel = row.channel_name || 'OTHER';
      if (hasChannelFilter && !selChannelsSet.has(channel)) return false;

      const category = row.categories || row.category || 'Unknown';
      if (hasCategoryFilter && !selCategoriesSet.has(category)) return false;

      if (hasGenderFilter) {
        const sku = row.item_color || row.itemcolor || row.barcode || '';
        const gender = getGenderFromItemColor(sku);
        if (!selGendersSet.has(gender)) return false;
      }

      return true;
    });
  }, [data, selectedMonth, selectedDate, selectedDivision, selectedChannels, selectedCategories, selectedGenders, selectedFY, startDate, endDate]);

  // Non-date-filtered sales pool (respects Marketplace, Division, Category, Gender filters ONLY)
  // so Today, Yesterday, MTD, YTD, and Monthly Target Achievement are NEVER corrupted by single-day filters.
  const nonDateFilteredSalesData = useMemo(() => {
    const hasChannelFilter = selectedChannels.length > 0 && !selectedChannels.includes('All') && !selectedChannels.includes('All Channels');
    const selChannelsSet = hasChannelFilter ? new Set(selectedChannels) : null;
    const hasCategoryFilter = selectedCategories.length > 0;
    const selCategoriesSet = hasCategoryFilter ? new Set(selectedCategories) : null;
    const hasGenderFilter = selectedGenders.length > 0;
    const selGendersSet = hasGenderFilter ? new Set(selectedGenders) : null;

    return data.filter(row => {
      const division = row.division || 'Unknown';
      if (selectedDivision !== 'All' && division !== selectedDivision) return false;

      const channel = row.channel_name || 'OTHER';
      if (hasChannelFilter && !selChannelsSet.has(channel)) return false;

      const category = row.categories || row.category || 'Unknown';
      if (hasCategoryFilter && !selCategoriesSet.has(category)) return false;

      if (hasGenderFilter) {
        const sku = row.item_color || row.itemcolor || row.barcode || '';
        const gender = getGenderFromItemColor(sku);
        if (!selGendersSet.has(gender)) return false;
      }

      return true;
    });
  }, [data, selectedDivision, selectedChannels, selectedCategories, selectedGenders]);

  // Non-date-filtered FY25 historical sales pool available on ALL pages for automatic YoY comparison
  const nonDateFilteredFy25Data = useMemo(() => {
    const hasChannelFilter = selectedChannels.length > 0 && !selectedChannels.includes('All') && !selectedChannels.includes('All Channels');
    const selChannelsSet = hasChannelFilter ? new Set(selectedChannels) : null;
    const hasCategoryFilter = selectedCategories.length > 0;
    const selCategoriesSet = hasCategoryFilter ? new Set(selectedCategories) : null;
    const hasGenderFilter = selectedGenders.length > 0;
    const selGendersSet = hasGenderFilter ? new Set(selectedGenders) : null;

    const fy25Raw = uploadedFiles
      .filter(file => !isExcludedDailySyncFile(file.name) && !file.name.startsWith('[RETURN]') && !file.name.startsWith('[CANCELLATION]') && !file.name.startsWith('[INVENTORY]') && !file.name.startsWith('[LAUNCH_DATES]') && Array.isArray(file.data) && file.data.length > 0)
      .flatMap(file => file.data)
      .filter(row => row.fy === '2025');

    if (fy25Raw.length === 0) return [];
    return fy25Raw.filter(row => {
      const division = row.division || 'Unknown';
      if (selectedDivision !== 'All' && division !== selectedDivision) return false;

      const channel = normalizeChannelName(row.channel_name) || 'OTHER';
      if (hasChannelFilter && !selChannelsSet.has(channel)) return false;

      const category = row.categories || row.category || 'Unknown';
      if (hasCategoryFilter && !selCategoriesSet.has(category)) return false;

      if (hasGenderFilter) {
        const sku = row.item_color || row.itemcolor || row.barcode || '';
        const gender = getGenderFromItemColor(sku);
        if (!selGendersSet.has(gender)) return false;
      }

      return true;
    });
  }, [uploadedFiles, selectedDivision, selectedChannels, selectedCategories, selectedGenders]);

  // Resolve exact reporting referenceDate & human-readable selectedPeriodLabel across all filter modes
  const { executiveReferenceDate, selectedPeriodLabel } = useMemo(() => {
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const SHORT_M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fmtIso = (iso) => {
      if (!iso) return '';
      const d = new Date(`${iso}T12:00:00`);
      return Number.isNaN(d.getTime()) ? iso : `${String(d.getDate()).padStart(2, '0')} ${SHORT_M[d.getMonth()]} ${d.getFullYear()}`;
    };

    let effStart = startDate;
    let effEnd = endDate;
    if (effStart && effEnd && effStart > effEnd) [effStart, effEnd] = [effEnd, effStart];

    // 1. Custom Date Range
    if (effStart || effEnd) {
      const refIso = effEnd || effStart;
      const refDt = new Date(`${refIso}T12:00:00`);
      const label = effStart && effEnd
        ? (effStart === effEnd ? fmtIso(effStart) : `${fmtIso(effStart)} – ${fmtIso(effEnd)}`)
        : effStart ? `From ${fmtIso(effStart)}` : `Up to ${fmtIso(effEnd)}`;
      return { executiveReferenceDate: Number.isNaN(refDt.getTime()) ? null : refDt, selectedPeriodLabel: label };
    }

    // 2. Single Specific Date selected (e.g. "14 December" or "13 December")
    if (selectedDate && selectedDate !== 'All') {
      const matchedRow = filteredData.find(r => r.parsedDate) || data.find(r => r.formattedDate === selectedDate && r.parsedDate);
      if (matchedRow && matchedRow.parsedDate) {
        const d = new Date(matchedRow.parsedDate);
        if (!Number.isNaN(d.getTime())) {
          return {
            executiveReferenceDate: d,
            selectedPeriodLabel: `${String(d.getDate()).padStart(2, '0')} ${SHORT_M[d.getMonth()]} ${d.getFullYear()}`,
          };
        }
      }
      const parts = String(selectedDate).trim().split(/\s+/);
      const dayNum = parseInt(parts[0], 10);
      const monthIdx = MONTHS.findIndex(m => m.toLowerCase() === (parts[1] || '').toLowerCase());
      const yrNum = selectedFY && selectedFY !== 'All' ? parseInt(selectedFY, 10) : new Date().getFullYear();
      if (!Number.isNaN(dayNum) && monthIdx >= 0 && !Number.isNaN(yrNum)) {
        const d = new Date(yrNum, monthIdx, dayNum, 12, 0, 0);
        return {
          executiveReferenceDate: d,
          selectedPeriodLabel: `${String(d.getDate()).padStart(2, '0')} ${SHORT_M[d.getMonth()]} ${d.getFullYear()}`,
        };
      }
    }

    // 3. One or more Months selected
    const cleanMonths = (selectedMonth || []).filter(m => m && m !== 'All' && m !== 'All Months');
    if (cleanMonths.length > 0) {
      let maxDt = null;
      filteredData.forEach(r => {
        if (!r.parsedDate) return;
        const d = new Date(r.parsedDate);
        if (!Number.isNaN(d.getTime()) && (!maxDt || d > maxDt)) maxDt = d;
      });
      const yrLabel = selectedFY && selectedFY !== 'All' ? selectedFY : (maxDt ? maxDt.getFullYear() : new Date().getFullYear());
      const label = cleanMonths.length === 1
        ? `${cleanMonths[0]} ${yrLabel}`
        : `${cleanMonths.map(m => m.slice(0, 3)).join(', ')} ${yrLabel}`;
      return { executiveReferenceDate: maxDt, selectedPeriodLabel: label };
    }

    // 4. Show All / Entire FY
    let maxAll = null;
    nonDateFilteredSalesData.forEach(r => {
      if (!r.parsedDate) return;
      const d = new Date(r.parsedDate);
      if (!Number.isNaN(d.getTime()) && (!maxAll || d > maxAll)) maxAll = d;
    });
    const fyTag = selectedFY && selectedFY !== 'All' ? `FY ${selectedFY}` : 'All Dates';
    return { executiveReferenceDate: maxAll, selectedPeriodLabel: `${fyTag} (All Dates)` };
  }, [startDate, endDate, selectedDate, selectedMonth, selectedFY, filteredData, data, nonDateFilteredSalesData]);

  // Automatically hydrate FY25 historical data in the background after primary FY26 data loads
  // so Executive YoY Growth and Historical Comparisons populate without manual clicks.
  useEffect(() => {
    if (!session || isFY25Loaded || isFY25Loading || downloadProgress.active) return;
    if (!hasSectionAccess('previous_years')) return;
    if (!uploadedFiles || uploadedFiles.length === 0 || data.length === 0) return;
    const unloadedFy25 = uploadedFiles.filter(f => isFY25File(f.name) && (!f.data || f.data.length === 0));
    if (unloadedFy25.length === 0) {
      setIsFY25Loaded(true);
      return;
    }
    const timer = setTimeout(() => {
      loadFY25Data().catch(() => {});
    }, 1200);
    return () => clearTimeout(timer);
  }, [session, isFY25Loaded, isFY25Loading, downloadProgress.active, uploadedFiles, data.length]);

  const filteredReturnData = useMemo(() => {
    let effectiveStart = startDate;
    let effectiveEnd = endDate;
    if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
      [effectiveStart, effectiveEnd] = [effectiveEnd, effectiveStart];
    }
    const hasCustomRange = Boolean(effectiveStart || effectiveEnd);
    const hasMonthFilter = selectedMonth.length > 0 && !selectedMonth.includes('All') && !selectedMonth.includes('All Months');
    const selMonthsSet = hasMonthFilter ? new Set(selectedMonth) : null;
    const hasChannelFilter = selectedChannels.length > 0 && !selectedChannels.includes('All') && !selectedChannels.includes('All Channels');
    const selChannelsSet = hasChannelFilter ? new Set(selectedChannels) : null;
    const hasCategoryFilter = selectedCategories.length > 0;
    const selCategoriesSet = hasCategoryFilter ? new Set(selectedCategories) : null;
    const hasGenderFilter = selectedGenders.length > 0;
    const selGendersSet = hasGenderFilter ? new Set(selectedGenders) : null;

    return returnData.filter(row => {
      const fy = row.fy || '2026';
      if (selectedFY !== 'All' && fy !== selectedFY) return false;

      const month = row.monthName || 'Unknown';
      if (hasMonthFilter && !selMonthsSet.has(month)) return false;

      if (hasCustomRange) {
        const rowDateStr = getRowDateIso(row);
        if (effectiveStart && rowDateStr && rowDateStr < effectiveStart) return false;
        if (effectiveEnd && rowDateStr && rowDateStr > effectiveEnd) return false;
        if ((effectiveStart || effectiveEnd) && !rowDateStr) return false;
      } else {
        const date = row.formattedDate || 'Unknown';
        if (selectedDate !== 'All' && date !== selectedDate) return false;
      }

      const division = row.division || 'Unknown';
      if (selectedDivision !== 'All' && division !== selectedDivision) return false;

      const channel = row.channel_name || 'OTHER';
      if (hasChannelFilter && !selChannelsSet.has(channel)) return false;

      const category = row.categories || row.category || 'Unknown';
      if (hasCategoryFilter && !selCategoriesSet.has(category)) return false;
      
      if (hasGenderFilter) {
        const sku = row.item_color || row.itemcolor || row.barcode || '';
        const gender = getGenderFromItemColor(sku);
        if (!selGendersSet.has(gender)) return false;
      }

      return true;
    });
  }, [returnData, selectedMonth, selectedDate, selectedDivision, selectedChannels, selectedCategories, selectedGenders, selectedFY, startDate, endDate]);

  const filteredCancellationData = useMemo(() => {
    const seenItems = new Set();

    return cancellationData.filter(row => {
      const month = row.monthName || row.month || 'Unknown';
      const channel = normalizeChannelName(row.channel_name || row.channel || row.raw_channel) || 'OTHER';
      const fy = String(row.fy || row.year || '2026');

      // November 2026 fixed-zero lock removed: display uploaded November 2026 cancellation data normally.

      const itemCode = row.order_item_code || row.orderItemCode || row.code;
      if (itemCode) {
        const k = `${fy}_${month}_${itemCode}`;
        if (seenItems.has(k)) return false;
        seenItems.add(k);
      }

      if (selectedFY !== 'All' && fy !== selectedFY) return false;
      if (selectedChannels.length > 0 && !selectedChannels.includes('All') && !selectedChannels.includes('All Channels') && !selectedChannels.includes(channel)) return false;

      const selMonthsLower = (Array.isArray(selectedMonth) ? selectedMonth : [selectedMonth]).filter(Boolean).map(m => String(m).toLowerCase());
      if (selMonthsLower.length > 0 && !selMonthsLower.includes('all') && !selMonthsLower.includes('all months') && !selMonthsLower.includes(String(month).toLowerCase())) {
        return false;
      }

      return true;
    });
  }, [cancellationData, selectedMonth, selectedChannels, selectedFY]);

  const prevFilteredData = useMemo(() => {
    if (activePage !== 'previous_years') return [];
    const fy25Data = uploadedFiles
      .filter(file => !isExcludedDailySyncFile(file.name) && !file.name.startsWith('[RETURN]') && !file.name.startsWith('[CANCELLATION]'))
      .flatMap(file => file.data)
      .filter(row => row.fy === '2025');

    return fy25Data.filter(row => {
      const month = row.monthName || 'Unknown';
      const date = row.formattedDate || 'Unknown';
      const division = row.division || 'Unknown';
      const channel = normalizeChannelName(row.channel_name) || 'OTHER';
      const category = row.categories || row.category || 'Unknown';
      const sku = row.item_color || row.itemcolor || row.barcode || '';

      if (selectedMonthPrev.length > 0 && !selectedMonthPrev.includes(month)) return false;
      if (selectedDatePrev !== 'All' && date !== selectedDatePrev) return false;
      if (selectedDivisionPrev !== 'All' && division !== selectedDivisionPrev) return false;
      if (selectedChannelsPrev.length > 0 && !selectedChannelsPrev.includes(channel)) return false;
      if (selectedCategoriesPrev.length > 0 && !selectedCategoriesPrev.includes(category)) return false;
      
      const gender = getGenderFromItemColor(sku);
      if (selectedGendersPrev.length > 0 && !selectedGendersPrev.includes(gender)) return false;
      
      return true;
    });
  }, [activePage, uploadedFiles, selectedMonthPrev, selectedDatePrev, selectedDivisionPrev, selectedChannelsPrev, selectedCategoriesPrev, selectedGendersPrev]);

  const prevFilteredReturnData = useMemo(() => {
    if (activePage !== 'previous_years') return [];
    const fy25Return = uploadedFiles
      .filter(file => file.name.startsWith('[RETURN]'))
      .flatMap(file => file.data)
      .filter(row => row.fy === '2025');

    return fy25Return.filter(row => {
      const month = row.monthName || 'Unknown';
      const date = row.formattedDate || 'Unknown';
      const channel = normalizeChannelName(row.channel_name) || 'OTHER';
      const sku = row.item_color || row.itemcolor || row.barcode || '';
      const division = resolveDivision(row.division, row.itemSku || row.barcode || sku, sku);
      const category = row.categories || row.category || 'Unknown';

      if (selectedMonthPrev.length > 0 && !selectedMonthPrev.includes(month)) return false;
      if (selectedDatePrev !== 'All' && date !== selectedDatePrev) return false;
      if (selectedChannelsPrev.length > 0 && !selectedChannelsPrev.includes(channel)) return false;
      if (selectedDivisionPrev !== 'All' && division !== selectedDivisionPrev) return false;
      if (selectedCategoriesPrev.length > 0 && !selectedCategoriesPrev.includes(category)) return false;
      
      const gender = getGenderFromItemColor(sku);
      if (selectedGendersPrev.length > 0 && !selectedGendersPrev.includes(gender)) return false;
      
      return true;
    });
  }, [activePage, uploadedFiles, selectedMonthPrev, selectedDatePrev, selectedChannelsPrev, selectedDivisionPrev, selectedCategoriesPrev, selectedGendersPrev]);

  const prevFilterOptions = useMemo(() => {
    if (activePage !== 'previous_years') return { months: [], dates: [], divisions: [], channels: [], categories: [] };
    const fy25Data = uploadedFiles
      .filter(file => !isExcludedDailySyncFile(file.name) && !file.name.startsWith('[RETURN]'))
      .flatMap(file => file.data)
      .filter(row => row.fy === '2025');

    if (!fy25Data.length) return { months: [], dates: [], divisions: [], channels: [], categories: [] };
    
    const months = new Set();
    const dates = new Set();
    const divisions = new Set();
    const channels = new Set();
    const categories = new Set();

    fy25Data.forEach(row => {
      months.add(row.monthName || 'Unknown');
      
      if (selectedMonthPrev.length === 0 || selectedMonthPrev.includes(row.monthName)) {
        dates.add(row.formattedDate || 'Unknown');
      }

      divisions.add(row.division || 'Unknown');
      { const _ch = normalizeChannelName(row.channel_name); if (_ch) channels.add(_ch); };
      categories.add(row.categories || 'Unknown');
    });

    const monthOrder = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    
    const dateMap = new Map();
    fy25Data.forEach(row => {
      if (row.formattedDate && row.formattedDate !== 'Unknown') {
        let t = 0;
        if (row.parsedDate) {
          t = (row.parsedDate instanceof Date ? row.parsedDate : new Date(row.parsedDate)).getTime();
        }
        if (!dateMap.has(row.formattedDate) && !isNaN(t) && t > 0) {
          dateMap.set(row.formattedDate, t);
        }
      }
    });

    const sortedDates = Array.from(dates).sort((a,b) => {
      if (a === 'Unknown') return 1;
      if (b === 'Unknown') return -1;
      return (dateMap.get(a) || 0) - (dateMap.get(b) || 0);
    });

    return {
      months: sortMonthsChronologicalDescending(Array.from(months), '2025'),
      dates: sortedDates,
      divisions: Array.from(divisions).sort(),
      channels: Array.from(channels).sort(),
      categories: Array.from(categories).sort()
    };
  }, [activePage, uploadedFiles, selectedMonthPrev]);

  const prevMetrics = useMemo(() => {
    if (activePage !== 'previous_years') return { totalSales: 0, totalUnits: 0, uniqueChannels: 0, uniqueCategories: 0, totalReturns: 0, overallReturnPct: 0 };
    if (!prevFilteredData.length) return { totalSales: 0, totalUnits: 0, uniqueChannels: 0, uniqueCategories: 0, totalReturns: 0, overallReturnPct: 0 };

    let totalSales = 0;
    let totalUnits = prevFilteredData.length;
    let channels = new Set();
    let categories = new Set();

    prevFilteredData.forEach(row => {
      totalSales += row.priceVal;
      { const _ch = normalizeChannelName(row.channel_name); if (_ch) channels.add(_ch); };
      categories.add(row.categories || 'Unknown');
    });

    let totalReturns = 0;
    prevFilteredReturnData.forEach(row => {
      totalReturns += row.return_qty;
    });

    const overallReturnPct = totalUnits > 0 ? (totalReturns / totalUnits) * 100 : 0;

    return {
      totalSales: totalSales.toFixed(2),
      totalUnits,
      uniqueChannels: channels.size,
      uniqueCategories: categories.size,
      totalReturns,
      overallReturnPct
    };
  }, [activePage, prevFilteredData, prevFilteredReturnData]);

  const prevChartsData = useMemo(() => {
    if (activePage !== 'previous_years') return null;
    if (!prevFilteredData.length) return null;

    const salesByDate = {};
    const salesByChannel = {};
    const salesByDivision = {};
    const salesByCategory = {};

    prevFilteredData.forEach(row => {
      const val = row.priceVal;

      const dateKey = row.formattedDate || 'Unknown';
      const channel = normalizeChannelName(row.channel_name) || 'OTHER';
      const sku = row.item_color || row.itemcolor || row.barcode || '';
      const division = resolveDivision(row.division, row.itemSku || row.barcode || sku, sku);
      const category = row.categories || 'Unknown';

      if (!salesByDate[dateKey]) salesByDate[dateKey] = { sales: 0, units: 0, parsedDate: row.parsedDate };
      salesByDate[dateKey].sales += val;
      salesByDate[dateKey].units += 1;

      if (!salesByChannel[channel]) salesByChannel[channel] = { sales: 0, units: 0 };
      salesByChannel[channel].sales += val;
      salesByChannel[channel].units += 1;

      if (!salesByDivision[division]) salesByDivision[division] = { sales: 0, units: 0 };
      salesByDivision[division].sales += val;
      salesByDivision[division].units += 1;

      if (!salesByCategory[category]) salesByCategory[category] = { sales: 0, units: 0 };
      salesByCategory[category].sales += val;
      salesByCategory[category].units += 1;
    });

    const formatChart = (obj) => Object.entries(obj)
      .map(([name, dataObj]) => ({ name, sales: Math.round(dataObj.sales), units: dataObj.units, value: insightType === 'revenue' ? Math.round(dataObj.sales) : dataObj.units }))
      .sort((a, b) => b.value - a.value);
    
    const dateData = Object.entries(salesByDate)
      .map(([date, dataObj]) => ({ 
        date, 
        sales: Math.round(dataObj.sales), 
        units: dataObj.units, 
        asp: dataObj.units > 0 ? Math.round(dataObj.sales / dataObj.units) : 0,
        timestamp: dataObj.parsedDate ? dataObj.parsedDate.getTime() : 0,
        value: insightType === 'revenue' ? Math.round(dataObj.sales) : dataObj.units 
      }))
      .sort((a, b) => a.timestamp - b.timestamp);

    return {
      dateData,
      channelData: formatChart(salesByChannel).slice(0, 5),
      divisionData: formatChart(salesByDivision).filter(entry => entry.value > 0),
      categoryData: formatChart(salesByCategory).slice(0, 5)
    };
  }, [activePage, prevFilteredData, insightType]);

  const basePrevSkuAnalysis = useMemo(() => {
    if (activePage !== 'previous_years') return [];
    if (!prevFilteredData.length) return [];
    
    const returnMap = {};
    prevFilteredReturnData.forEach(row => {
      const sku = row.item_color || 'Unknown';
      returnMap[sku] = (returnMap[sku] || 0) + row.return_qty;
    });

    const skuMap = {};
    prevFilteredData.forEach(row => {
      const val = row.priceVal;
      const sku = row.item_color || row.itemcolor || row.barcode || 'Unknown';
      
      if (!skuMap[sku]) {
        skuMap[sku] = { 
          sku, 
          units: 0, 
          revenue: 0, 
          division: row.division || '-', 
          category: row.categories || row.category || '-' 
        };
      }
      skuMap[sku].units += 1;
      skuMap[sku].revenue += val;
    });
    
    const result = Object.values(skuMap)
      .map(item => {
        const returns = returnMap[item.sku] || 0;
        const returnPct = item.units > 0 ? (returns / item.units) * 100 : 0;
        const inventoryVal = latestInventoryData.map[item.sku] || 0;
        return {
          ...item,
          returns,
          returnPct,
          inventory: inventoryVal
        };
      });

    const totalUnitsAll = result.reduce((sum, item) => sum + item.units, 0);
    const sortedByVolume = [...result].sort((a, b) => b.units - a.units);
    
    const tierMap = {};
    let cumUnits = 0;
    
    sortedByVolume.forEach(item => {
      const prevPct = totalUnitsAll > 0 ? (cumUnits / totalUnitsAll) * 100 : 0;
      cumUnits += item.units;
      
      let tier = 'red';
      if (prevPct < 50) {
        tier = 'golden';
      } else if (prevPct < 80) {
        tier = 'green';
      } else {
        tier = 'red';
      }
      tierMap[item.sku] = tier;
    });

    return result.map(item => ({
      ...item,
      tier: tierMap[item.sku] || 'red'
    }));
  }, [activePage, prevFilteredData, prevFilteredReturnData, latestInventoryData]);

  const prevSkuAnalysisData = useMemo(() => {
    if (activePage !== 'previous_years') return [];
    let result = basePrevSkuAnalysis;
    if (!result.length) return [];

    if (prevSkuTierFilter && prevSkuTierFilter !== 'all') {
      result = result.filter(item => item.tier === prevSkuTierFilter);
    }

    if (skuSearchQueryPrev.trim()) {
      const q = skuSearchQueryPrev.toLowerCase().trim();
      result = result.filter(item => item.sku.toLowerCase().includes(q));
    }

    if (skuMinUnitsFilterPrev > 0) {
      result = result.filter(item => item.units >= skuMinUnitsFilterPrev);
    }

    if (skuMinReturnPctFilterPrev > 0) {
      result = result.filter(item => item.returnPct >= skuMinReturnPctFilterPrev);
    }

    if (skuInventoryStockFilterPrev === 'in_stock') {
      result = result.filter(item => item.inventory > 0);
    } else if (skuInventoryStockFilterPrev === 'out_of_stock') {
      result = result.filter(item => item.inventory === 0);
    } else if (skuInventoryStockFilterPrev === 'min_100') {
      result = result.filter(item => item.inventory >= 100);
    }

    return [...result].sort((a, b) => {
      if (skuSortFieldPrev === 'returns') {
        return skuSortDirectionPrev === 'desc' ? b.returnPct - a.returnPct : a.returnPct - b.returnPct;
      } else if (skuSortFieldPrev === 'inventory') {
        return skuSortDirectionPrev === 'desc' ? b.inventory - a.inventory : a.inventory - b.inventory;
      } else {
        return skuSortDirectionPrev === 'desc' ? b.units - a.units : a.units - b.units;
      }
    });
  }, [activePage, basePrevSkuAnalysis, skuSortFieldPrev, skuSortDirectionPrev, skuSearchQueryPrev, prevSkuTierFilter, skuMinUnitsFilterPrev, skuMinReturnPctFilterPrev, skuInventoryStockFilterPrev]);

  useEffect(() => {
    setPrevTopSellingPage(1);
  }, [skuSearchQueryPrev, skuSortFieldPrev, skuSortDirectionPrev, prevSkuTierFilter, skuMinUnitsFilterPrev, skuMinReturnPctFilterPrev, skuInventoryStockFilterPrev, selectedMonthPrev, selectedDatePrev, selectedDivisionPrev, selectedChannelsPrev, selectedCategoriesPrev, selectedGendersPrev]);

  const totalPrevTopSellingPages = Math.ceil(prevSkuAnalysisData.length / 50) || 1;
  const paginatedPrevSkuAnalysisData = useMemo(() => {
    if (activePage !== 'previous_years') return [];
    const startIdx = (prevTopSellingPage - 1) * 50;
    return prevSkuAnalysisData.slice(startIdx, startIdx + 50);
  }, [activePage, prevSkuAnalysisData, prevTopSellingPage]);

  const metrics = useMemo(() => {
    if (!filteredData.length) return { totalSales: 0, totalUnits: 0, uniqueChannels: 0, uniqueCategories: 0, totalReturns: 0, overallReturnPct: 0 };

    let totalSales = 0;
    let totalUnits = filteredData.length;
    let channels = new Set();
    let categories = new Set();

    filteredData.forEach(row => {
      totalSales += row.priceVal;
      { const _ch = normalizeChannelName(row.channel_name || row.channelname || row.channel); if (_ch) channels.add(_ch); };
      categories.add(row.categories || row.category || 'Unknown');
    });

    let totalReturns = 0;
    filteredReturnData.forEach(row => {
      totalReturns += row.return_qty;
    });

    const overallReturnPct = totalUnits > 0 ? (totalReturns / totalUnits) * 100 : 0;

    return {
      totalSales: totalSales.toFixed(2),
      totalUnits,
      uniqueChannels: channels.size,
      uniqueCategories: categories.size,
      totalReturns,
      overallReturnPct
    };
  }, [filteredData, filteredReturnData]);

  const chartsData = useMemo(() => {
    if (activePage !== 'dashboard' && activePage !== 'trends') return null;
    if (!filteredData.length) return null;

    const salesByDate = {};
    const salesByChannel = {};
    const salesByDivision = {};
    const salesByCategory = {};
    const salesByGender = { 'Girls': { sales: 0, units: 0 }, 'Boys': { sales: 0, units: 0 }, 'Unisex': { sales: 0, units: 0 } };
    const ordersByHour = Array.from({ length: 24 }, (_, hour) => ({
      hour,
      timeLabel: formatHourLabel(hour),
      timeRange: formatHourRangeLabel(hour),
      orders: 0,
      sales: 0
    }));
    let hasHourlyOrdersData = false;
    const todayIstStr = getIstDateString(new Date());
    const currentIstHour = new Date(Date.now() + 5.5 * 60 * 60 * 1000).getUTCHours();
    let hasTodayData = false;
    let hasNonTodayData = false;

    filteredData.forEach(row => {
      const val = row.priceVal;

      const dateKey = row.formattedDate || 'Unknown';
      const channel = row.channel_name || normalizeChannelName(row.channelname || row.channel) || 'OTHER';
      const sku = row.item_color || row.itemcolor || row.barcode || '';
      const division = row.division || resolveDivision(row.division, row.itemSku || row.barcode || sku, sku);
      const category = row.categories || row.category || 'Unknown';

      if (!salesByDate[dateKey]) salesByDate[dateKey] = { sales: 0, units: 0, parsedDate: row.parsedDate };
      salesByDate[dateKey].sales += val;
      salesByDate[dateKey].units += 1;

      if (!salesByChannel[channel]) salesByChannel[channel] = { sales: 0, units: 0 };
      salesByChannel[channel].sales += val;
      salesByChannel[channel].units += 1;

      if (!salesByDivision[division]) salesByDivision[division] = { sales: 0, units: 0 };
      salesByDivision[division].sales += val;
      salesByDivision[division].units += 1;

      if (!salesByCategory[category]) salesByCategory[category] = { sales: 0, units: 0 };
      salesByCategory[category].sales += val;
      salesByCategory[category].units += 1;

      const gender = getGenderFromItemColor(sku);
      salesByGender[gender].sales += val;
      salesByGender[gender].units += 1;

      const rowIsoDate = getRowDateIso(row);
      if (rowIsoDate === todayIstStr) {
        hasTodayData = true;
      } else if (rowIsoDate) {
        hasNonTodayData = true;
      }

      const orderHour = resolveOrderHourFromRow(row);
      if (orderHour !== null && orderHour >= 0 && orderHour <= 23) {
        ordersByHour[orderHour].orders += 1;
        ordersByHour[orderHour].sales += val;
        hasHourlyOrdersData = true;
      }
    });

    const formatChart = (obj) => Object.entries(obj)
      .map(([name, dataObj]) => ({ name, sales: Math.round(dataObj.sales), units: dataObj.units, value: insightType === 'revenue' ? Math.round(dataObj.sales) : dataObj.units }))
      .sort((a, b) => b.value - a.value);
    
    const dateData = Object.entries(salesByDate)
      .map(([date, dataObj]) => ({ 
        date, 
        sales: Math.round(dataObj.sales), 
        units: dataObj.units, 
        asp: dataObj.units > 0 ? Math.round(dataObj.sales / dataObj.units) : 0,
        timestamp: dataObj.parsedDate ? dataObj.parsedDate.getTime() : 0,
        value: insightType === 'revenue' ? Math.round(dataObj.sales) : dataObj.units 
      }))
      .sort((a, b) => a.timestamp - b.timestamp);

    return {
      dateData,
      channelData: formatChart(salesByChannel).slice(0, 5),
      divisionData: formatChart(salesByDivision).filter(entry => entry.value > 0),
      categoryData: formatChart(salesByCategory).slice(0, 5),
      hourlyOrdersData: (hasTodayData && !hasNonTodayData
        ? ordersByHour.slice(0, currentIstHour + 1)
        : ordersByHour
      ).map(bucket => ({
        ...bucket,
        sales: Math.round(bucket.sales)
      })),
      hasHourlyOrdersData,
      genderData: Object.entries(salesByGender)
        .map(([name, dataObj]) => ({ 
          name, 
          sales: Math.round(dataObj.sales), 
          units: dataObj.units, 
          value: insightType === 'revenue' ? Math.round(dataObj.sales) : dataObj.units 
        }))
        .filter(entry => entry.value > 0)
    };
  }, [activePage, filteredData, insightType]);

  const baseSkuAnalysis = useMemo(() => {
    if (activePage !== 'dashboard') return [];
    if (!filteredData.length) return [];
    
    const returnMap = {};
    filteredReturnData.forEach(row => {
      const sku = row.item_color || 'Unknown';
      returnMap[sku] = (returnMap[sku] || 0) + row.return_qty;
    });

    const skuMap = {};
    filteredData.forEach(row => {
      const val = row.priceVal;
      const sku = row.item_color || row.itemcolor || row.barcode || 'Unknown';
      
      if (!skuMap[sku]) {
        skuMap[sku] = { 
          sku, 
          units: 0, 
          revenue: 0, 
          division: row.division || '-', 
          category: row.categories || row.category || '-' 
        };
      }
      skuMap[sku].units += 1;
      skuMap[sku].revenue += val;
    });
    
    const result = Object.values(skuMap)
      .map(item => {
        const returns = returnMap[item.sku] || 0;
        const returnPct = item.units > 0 ? (returns / item.units) * 100 : 0;
        const inventoryVal = latestInventoryData.map[item.sku] || 0;
        return {
          ...item,
          returns,
          returnPct,
          inventory: inventoryVal
        };
      });

    const totalUnitsAll = result.reduce((sum, item) => sum + item.units, 0);
    const sortedByVolume = [...result].sort((a, b) => b.units - a.units);
    
    const tierMap = {};
    let cumUnits = 0;
    
    sortedByVolume.forEach(item => {
      const prevPct = totalUnitsAll > 0 ? (cumUnits / totalUnitsAll) * 100 : 0;
      cumUnits += item.units;
      
      let tier = 'red';
      if (prevPct < 50) {
        tier = 'golden';
      } else if (prevPct < 80) {
        tier = 'green';
      } else {
        tier = 'red';
      }
      tierMap[item.sku] = tier;
    });

    return result.map(item => ({
      ...item,
      tier: tierMap[item.sku] || 'red'
    }));
  }, [activePage, filteredData, filteredReturnData, latestInventoryData]);

  const skuAnalysisData = useMemo(() => {
    if (activePage !== 'dashboard') return [];
    let result = baseSkuAnalysis;
    if (!result.length) return [];

    if (skuTierFilter && skuTierFilter !== 'all') {
      result = result.filter(item => item.tier === skuTierFilter);
    }

    if (skuSearchQuery.trim()) {
      const q = skuSearchQuery.toLowerCase().trim();
      result = result.filter(item => item.sku.toLowerCase().includes(q));
    }

    if (skuMinUnitsFilter > 0) {
      result = result.filter(item => item.units >= skuMinUnitsFilter);
    }

    if (skuMinReturnPctFilter > 0) {
      result = result.filter(item => item.returnPct >= skuMinReturnPctFilter);
    }

    if (skuInventoryStockFilter === 'in_stock') {
      result = result.filter(item => item.inventory > 0);
    } else if (skuInventoryStockFilter === 'out_of_stock') {
      result = result.filter(item => item.inventory === 0);
    } else if (skuInventoryStockFilter === 'min_100') {
      result = result.filter(item => item.inventory >= 100);
    }

    return [...result].sort((a, b) => {
      if (skuSortField === 'returns') {
        return skuSortDirection === 'desc' ? b.returnPct - a.returnPct : a.returnPct - b.returnPct;
      } else if (skuSortField === 'inventory') {
        return skuSortDirection === 'desc' ? b.inventory - a.inventory : a.inventory - b.inventory;
      } else {
        return skuSortDirection === 'desc' ? b.units - a.units : a.units - b.units;
      }
    });
  }, [activePage, baseSkuAnalysis, skuSortField, skuSortDirection, skuSearchQuery, skuTierFilter, skuMinUnitsFilter, skuMinReturnPctFilter, skuInventoryStockFilter]);

  useEffect(() => {
    setTopSellingPage(1);
  }, [skuSearchQuery, skuSortField, skuSortDirection, skuTierFilter, skuMinUnitsFilter, skuMinReturnPctFilter, skuInventoryStockFilter, selectedMonth, selectedDate, selectedDivision, selectedChannels, selectedCategories, selectedGenders, selectedFY, startDate, endDate]);

  // Safety guard: If selectedDate is set but does not exist in the available dates for current selection, reset it to 'All'
  useEffect(() => {
    if (selectedDate !== 'All' && filterOptions.dates.length > 0 && !filterOptions.dates.includes(selectedDate)) {
      setSelectedDate('All');
    }
  }, [filterOptions.dates, selectedDate]);

  const totalTopSellingPages = Math.ceil(skuAnalysisData.length / 50) || 1;
  const paginatedSkuAnalysisData = useMemo(() => {
    if (activePage !== 'dashboard') return [];
    const startIdx = (topSellingPage - 1) * 50;
    return skuAnalysisData.slice(startIdx, startIdx + 50);
  }, [activePage, skuAnalysisData, topSellingPage]);

  // Read-only on-demand Excel export for Top Selling Items (respects all active filters & RBAC)
  const handleDownloadTopSellingItems = () => {
    if (!hasSectionAccess('dashboard')) return;
    if (!skuAnalysisData || skuAnalysisData.length === 0) return;
    const selectedItem = selectedTopSellingSku
      ? skuAnalysisData.find((item) => item.sku === selectedTopSellingSku)
      : null;
    const exportItems = selectedItem ? [selectedItem] : skuAnalysisData;
    const rows = exportItems.map((item) => ({
      'Item Color (SKU)': item.sku,
      'Units Sold': item.units,
      'Returns': item.returns,
      'Return Percentage': `${item.returnPct.toFixed(0)}%`,
      'Total Revenue': Math.round(item.revenue),
      'Average Selling Price': item.units > 0 ? Math.round(item.revenue / item.units) : 0,
      'Inventory': latestInventoryData.map[item.sku] || 0,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Top Selling Items');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const suffix = selectedItem ? `_${String(selectedItem.sku).replace(/[^a-zA-Z0-9_-]/g, '_')}` : '';
    XLSX.writeFile(wb, `Top_Selling_Items${suffix}_${dateStamp}.xlsx`);
  };

  const topInsights = useMemo(() => {
    if (activePage !== 'insights') return null;
    if (!filteredData.length) return null;

    const categoryMap = {};
    const skuMap = {};

    filteredData.forEach(row => {
      const val = row.priceVal;
      const units = 1;
      const category = row.categories || row.category || 'Unknown';
      const sku = row.item_color || row.itemcolor || row.barcode || 'Unknown';

      if (!categoryMap[category]) categoryMap[category] = { revenue: 0, units: 0, name: category };
      categoryMap[category].revenue += val;
      categoryMap[category].units += units;

      if (!skuMap[sku]) skuMap[sku] = { revenue: 0, units: 0, name: sku };
      skuMap[sku].revenue += val;
      skuMap[sku].units += units;
    });

    const categories = Object.values(categoryMap);
    const skus = Object.values(skuMap);

    const topCategories = categories.sort((a, b) => b.units - a.units).slice(0, 5);
    const topSkusByUnits = skus.sort((a, b) => b.units - a.units).slice(0, 5);
    const topSkusByRevenue = [...skus].sort((a, b) => b.revenue - a.revenue).slice(0, 5);
    
    const skusWithASP = skus.map(s => ({ ...s, asp: s.units > 0 ? s.revenue / s.units : 0 }));
    const topSkusByASP = [...skusWithASP].sort((a, b) => b.asp - a.asp).slice(0, 5);

    return {
      topCategories,
      topSkusByUnits,
      topSkusByRevenue,
      topSkusByASP
    };
  }, [activePage, filteredData]);

  const momData = useMemo(() => {
    if (activePage !== 'trends') return null;
    if (!data.length) return null;
    
    const monthlyStats = {};
    const monthOrder = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    
    data.forEach(row => {
      const month = row.monthName;
      if (!month || month === 'Unknown') return;
      
      if (!monthlyStats[month]) {
        monthlyStats[month] = { revenue: 0, units: 0, channels: {} };
      }
      
      const val = row.priceVal;
      const channel = normalizeChannelName(row.channel_name || row.channelname || row.channel) || 'OTHER';
      
      monthlyStats[month].revenue += val;
      monthlyStats[month].units += 1;
      
      if (!monthlyStats[month].channels[channel]) {
        monthlyStats[month].channels[channel] = { revenue: 0, units: 0 };
      }
      monthlyStats[month].channels[channel].revenue += val;
      monthlyStats[month].channels[channel].units += 1;
    });

    const availableMonths = Object.keys(monthlyStats).sort((a,b) => monthOrder.indexOf(a) - monthOrder.indexOf(b));
    if (availableMonths.length < 2) return null; 
    
    let currentMonthStr = (selectedMonth.length === 1 && availableMonths.includes(selectedMonth[0])) ? selectedMonth[0] : availableMonths[availableMonths.length - 1];
    let currentIdx = monthOrder.indexOf(currentMonthStr);
    
    let prevMonthStr = null;
    for (let i = availableMonths.length - 1; i >= 0; i--) {
      if (monthOrder.indexOf(availableMonths[i]) < currentIdx) {
        prevMonthStr = availableMonths[i];
        break;
      }
    }
    
    if (!prevMonthStr) return null; 
    
    const current = monthlyStats[currentMonthStr];
    const prev = monthlyStats[prevMonthStr];
    
    const calcGrowth = (curr, pr) => pr > 0 ? ((curr - pr) / pr) * 100 : 0;
    
    const revGrowth = calcGrowth(current.revenue, prev.revenue);
    const currAsp = current.units > 0 ? current.revenue / current.units : 0;
    const prevAsp = prev.units > 0 ? prev.revenue / prev.units : 0;
    const aspGrowth = calcGrowth(currAsp, prevAsp);
    
    const allChannels = new Set([...Object.keys(current.channels), ...Object.keys(prev.channels)]);
    const channelGrowth = Array.from(allChannels).map(ch => {
      const cRev = current.channels[ch]?.revenue || 0;
      const pRev = prev.channels[ch]?.revenue || 0;
      const cUnits = current.channels[ch]?.units || 0;
      const pUnits = prev.channels[ch]?.units || 0;
      
      const cAsp = cUnits > 0 ? cRev / cUnits : 0;
      const pAsp = pUnits > 0 ? pRev / pUnits : 0;
      
      return {
        channel: ch,
        currentRevenue: cRev,
        prevRevenue: pRev,
        revenueGrowth: calcGrowth(cRev, pRev),
        currentAsp: cAsp,
        prevAsp: pAsp,
        aspGrowth: calcGrowth(cAsp, pAsp)
      };
    }).sort((a,b) => b.currentRevenue - a.currentRevenue);
    
    return {
      currentMonth: currentMonthStr,
      prevMonth: prevMonthStr,
      revenue: { current: current.revenue, prev: prev.revenue, growth: revGrowth },
      asp: { current: currAsp, prev: prevAsp, growth: aspGrowth },
      channelGrowth
    };
  }, [activePage, data, selectedMonth]);

  const productList = useMemo(() => {
    if (activePage !== 'product_level') return [];
    if (!data.length) return [];
    let effectiveStart = startDate;
    let effectiveEnd = endDate;
    if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
      [effectiveStart, effectiveEnd] = [effectiveEnd, effectiveStart];
    }
    const hasCustomRange = Boolean(effectiveStart || effectiveEnd);
    
    // Filter data by selected month, date, and channels first if applicable
    const filteredForList = data.filter(row => {
      if (hasCustomRange) {
        const rowDateStr = getRowDateIso(row);
        if (effectiveStart && rowDateStr && rowDateStr < effectiveStart) return false;
        if (effectiveEnd && rowDateStr && rowDateStr > effectiveEnd) return false;
        if ((effectiveStart || effectiveEnd) && !rowDateStr) return false;
      } else {
        if (selectedMonth.length > 0 && !selectedMonth.includes(row.monthName)) return false;
        if (selectedDate !== 'All' && row.formattedDate !== selectedDate) return false;
      }
      if (selectedChannels.length > 0) {
        const channel = normalizeChannelName(row.channel_name || row.channelname || row.channel) || 'OTHER';
        if (!selectedChannels.includes(channel)) return false;
      }
      return true;
    });

    const products = new Set();
    filteredForList.forEach(row => {
      const p = row.item_color || row.itemcolor || row.barcode;
      if (p) products.add(p);
    });
    return Array.from(products).sort();
  }, [activePage, data, selectedMonth, selectedDate, selectedChannels, startDate, endDate]);

  const productSizeData = useMemo(() => {
    if (activePage !== 'product_level') return null;
    if (!selectedProduct || !data.length) return null;
    let effectiveStart = startDate;
    let effectiveEnd = endDate;
    if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
      [effectiveStart, effectiveEnd] = [effectiveEnd, effectiveStart];
    }
    const hasCustomRange = Boolean(effectiveStart || effectiveEnd);
    
    const sizeMap = {};
    let totalUnits = 0;

    data.forEach(row => {
      if (hasCustomRange) {
        const rowDateStr = getRowDateIso(row);
        if (effectiveStart && rowDateStr && rowDateStr < effectiveStart) return;
        if (effectiveEnd && rowDateStr && rowDateStr > effectiveEnd) return;
        if ((effectiveStart || effectiveEnd) && !rowDateStr) return;
      } else {
        if (selectedMonth.length > 0 && !selectedMonth.includes(row.monthName)) return;
        if (selectedDate !== 'All' && row.formattedDate !== selectedDate) return;
      }
      if (selectedChannels.length > 0) {
        const channel = normalizeChannelName(row.channel_name || row.channelname || row.channel) || 'OTHER';
        if (!selectedChannels.includes(channel)) return;
      }

      const p = row.item_color || row.itemcolor || row.barcode;
      if (p === selectedProduct) {
        const size = row.item_type_size || row.itemtypesize || row.size || 'Unknown';
        const val = row.priceVal;
        
        if (!sizeMap[size]) sizeMap[size] = { size, revenue: 0, units: 0 };
        sizeMap[size].revenue += val;
        sizeMap[size].units += 1;
        totalUnits += 1;
      }
    });
    
    const sortedData = Object.values(sizeMap).sort((a, b) => b.revenue - a.revenue);
    const topSize = sortedData.length > 0 ? sortedData.sort((a,b) => b.units - a.units)[0].size : 'N/A';

    return {
      sizes: Object.values(sizeMap).sort((a, b) => b.revenue - a.revenue),
      totalUnits,
      topSize
    };
  }, [activePage, selectedProduct, data, selectedMonth, selectedDate, selectedChannels, startDate, endDate]);

  const productChannelReturnData = useMemo(() => {
    if (activePage !== 'product_level') return null;
    if (!selectedProductReturn || !data.length) return null;
    let effectiveStart = startDate;
    let effectiveEnd = endDate;
    if (effectiveStart && effectiveEnd && effectiveStart > effectiveEnd) {
      [effectiveStart, effectiveEnd] = [effectiveEnd, effectiveStart];
    }
    const hasCustomRange = Boolean(effectiveStart || effectiveEnd);
    
    const channelMap = {};
    let totalUnits = 0;
    let totalReturns = 0;

    data.forEach(row => {
      if (hasCustomRange) {
        const rowDateStr = getRowDateIso(row);
        if (effectiveStart && rowDateStr && rowDateStr < effectiveStart) return;
        if (effectiveEnd && rowDateStr && rowDateStr > effectiveEnd) return;
        if ((effectiveStart || effectiveEnd) && !rowDateStr) return;
      } else {
        if (selectedMonth.length > 0 && !selectedMonth.includes(row.monthName)) return;
        if (selectedDate !== 'All' && row.formattedDate !== selectedDate) return;
      }
      if (selectedChannels.length > 0) {
        const channel = normalizeChannelName(row.channel_name || row.channelname || row.channel) || 'OTHER';
        if (!selectedChannels.includes(channel)) return;
      }

      const p = row.item_color || row.itemcolor || row.barcode;
      if (p === selectedProductReturn) {
        const channel = normalizeChannelName(row.channel_name || row.channelname || row.channel) || 'OTHER';
        if (!channelMap[channel]) channelMap[channel] = { channel, units: 0, returns: 0 };
        channelMap[channel].units += 1;
        totalUnits += 1;
      }
    });

    filteredReturnData.forEach(row => {
      const p = row.item_color || 'Unknown';
      if (p === selectedProductReturn) {
        const channel = normalizeChannelName(row.channel_name) || 'OTHER';
        const qty = row.return_qty || 1;
        if (!channelMap[channel]) channelMap[channel] = { channel, units: 0, returns: 0 };
        channelMap[channel].returns += qty;
        totalReturns += qty;
      }
    });

    const channels = Object.values(channelMap)
      .map(item => {
        const returnPct = item.units > 0 ? (item.returns / item.units) * 100 : 0;
        return {
          ...item,
          value: item.returns,
          returnPct
        };
      })
      .sort((a, b) => b.returns - a.returns);

    const overallReturnPct = totalUnits > 0 ? (totalReturns / totalUnits) * 100 : 0;

    return {
      channels,
      totalUnits,
      totalReturns,
      overallReturnPct
    };
  }, [activePage, selectedProductReturn, data, filteredReturnData, selectedMonth, selectedDate, selectedChannels, startDate, endDate]);

  const goalMetrics = useMemo(() => {
    if (activePage !== 'goals') return null;
    if (!data.length) return null;

    let target = null;
    if (selectedMonth.length === 0) {
      target = GOALS["All"];
    } else if (selectedMonth.length === 1) {
      target = GOALS[selectedMonth[0]];
    } else {
      target = {
        revenue: 0,
        units: 0,
        apparel: 0,
        footwear: 0,
        asp: 0
      };
      selectedMonth.forEach(m => {
        const g = GOALS[m];
        if (g) {
          target.revenue += g.revenue;
          target.units += g.units;
          target.apparel += g.apparel;
          target.footwear += g.footwear;
        }
      });
      target.asp = target.units > 0 ? target.revenue / target.units : 850;
    }
    if (!target) return null;

    let actualRevenue = 0;
    let actualUnits = 0;
    let actualApparel = 0;
    let actualFootwear = 0;
    
    const monthData = data.filter(row => {
      if (row.fy !== '2026') return false;
      if (selectedMonth.length > 0 && !selectedMonth.includes(row.monthName)) return false;
      return true;
    });

    monthData.forEach(row => {
      const val = row.priceVal;
      actualRevenue += val;
      actualUnits += 1;
      
      const divStr = (row.division || '').toLowerCase();
      const catStr = (row.categories || row.category || '').toLowerCase();
      
      const isFootwear = ['sandal', 'mould', 'flip flop', 'ballerina', 'shoe', 'sneaker', 'footwear', 'heel', 'flat', 'boot', 'slipper'].some(v => catStr.includes(v) || divStr.includes(v));
      if (isFootwear) {
        actualFootwear += 1;
      } else {
        actualApparel += 1;
      }
    });

    const actualAsp = actualUnits > 0 ? actualRevenue / actualUnits : 0;

    return {
      target,
      actual: {
        revenue: actualRevenue,
        units: actualUnits,
        asp: actualAsp,
        apparel: actualApparel,
        footwear: actualFootwear
      }
    };
  }, [activePage, data, selectedMonth]);


  const formatCurrency = (value) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(value);
  const formatNumber = (value) => new Intl.NumberFormat('en-IN').format(value);
  
  const formatShortCurrency = (value) => {
    const val = Number(value) || 0;
    if (val >= 10000000) return `₹${(val / 10000000).toFixed(2)} Cr`;
    if (val >= 100000) return `₹${(val / 100000).toFixed(1)} L`;
    if (val >= 1000) return `₹${(val / 1000).toFixed(1)} K`;
    return formatCurrency(val);
  };

  const formatShortNumber = (value) => {
    const val = Number(value) || 0;
    if (val >= 10000000) return `${(val / 10000000).toFixed(2)} Cr`;
    if (val >= 100000) return `${(val / 100000).toFixed(1)} L`;
    if (val >= 1000) return `${(val / 1000).toFixed(1)} K`;
    return formatNumber(val);
  };

  const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      const isRevenue = insightType === 'revenue' && payload[0].dataKey !== 'asp';
      const val = payload[0].payload.value || payload[0].value;
      
      const title = label || payload[0]?.name || payload[0]?.payload?.name || '';
      
      return (
        <div className="custom-tooltip">
          {title && <p className="label">{title}</p>}
          <p className="value" style={{ color: payload[0].color || 'var(--accent-color)' }}>
            {payload[0].dataKey === 'asp' 
              ? `ASP: ${formatCurrency(val)}`
              : isRevenue ? formatCurrency(val) : `${formatNumber(val)} Units`}
          </p>
          {payload[0].payload.units !== undefined && payload[0].dataKey !== 'asp' && (
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.25rem' }}>
              {isRevenue 
                ? `${formatNumber(payload[0].payload.units)} Units` 
                : `Revenue: ${formatCurrency(payload[0].payload.sales)}`}
            </p>
          )}
        </div>
      );
    }
    return null;
  };

  const OrdersByTimeTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      const item = payload[0].payload || {};
      return (
        <div className="custom-tooltip">
          <p className="label">{item.timeRange || item.timeLabel}</p>
          <p className="value" style={{ color: payload[0].color || 'var(--accent-color)' }}>
            {formatNumber(item.orders || 0)} Orders
          </p>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.25rem' }}>
            Revenue: {formatCurrency(item.sales || 0)}
          </p>
        </div>
      );
    }
    return null;
  };

  const ReturnsCustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
      const returns = payload[0].payload.returns || 0;
      const units = payload[0].payload.units || 0;
      const returnPct = payload[0].payload.returnPct || 0;
      
      return (
        <div className="custom-tooltip">
          <p className="label">Size {label}</p>
          <p className="value" style={{ color: payload[0].color || 'var(--accent-color)' }}>
            {returns} Returns ({returnPct.toFixed(0)}%)
          </p>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', marginTop: '0.25rem' }}>
            Total Units Sold: {units}
          </p>
        </div>
      );
    }
    return null;
  };

  const renderActiveShape = (props) => {
  const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } = props;
  return (
    <g>
      <Sector
        cx={cx}
        cy={cy}
        innerRadius={innerRadius}
        outerRadius={outerRadius + 8}
        startAngle={startAngle}
        endAngle={endAngle}
        fill={fill}
        style={{ filter: `drop-shadow(0 0 8px ${fill})` }}
      />
    </g>
  );
};

const renderCustomizedLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent, name }) => {
  const RADIAN = Math.PI / 180;
  // Position label 25px outside the outer radius for clear alignment
  const radius = outerRadius + 25;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);

  const textAnchor = x > cx ? 'start' : 'end';

  if (percent < 0.01) return null;

  return (
    <text 
      x={x} 
      y={y} 
      fill="var(--text-primary)" 
      textAnchor={textAnchor} 
      dominantBaseline="central" 
      fontSize="12" 
      fontWeight="700"
    >
      {`${name.toUpperCase()}: ${(percent * 100).toFixed(1)}%`}
    </text>
  );
};

  if (!session) {
    return (
      <div className="auth-container">
        {/* Floating Background Elements */}
        <div className="auth-bg-shapes">
          <div className="floating-icon" style={{ top: '15%', left: '10%', animationDelay: '0s' }}>
            <BarChart2 size={48} />
          </div>
          <div className="floating-icon" style={{ top: '65%', left: '15%', animationDelay: '-5s' }}>
            <TrendingUp size={64} />
          </div>
          <div className="floating-icon" style={{ top: '25%', left: '85%', animationDelay: '-10s' }}>
            <Activity size={56} />
          </div>
          <div className="floating-icon" style={{ top: '75%', left: '80%', animationDelay: '-15s' }}>
            <BarChart size={40} />
          </div>
          <div className="floating-icon" style={{ top: '40%', left: '50%', animationDelay: '-2s' }}>
            <Layers size={32} />
          </div>
          <div className="floating-icon" style={{ top: '10%', left: '60%', animationDelay: '-8s' }}>
            <ShoppingBag size={44} />
          </div>
          <div className="floating-icon" style={{ top: '85%', left: '40%', animationDelay: '-12s' }}>
            <DollarSign size={50} />
          </div>
          <div className="floating-icon" style={{ top: '30%', left: '25%', animationDelay: '-3s' }}>
            <PieChartIcon size={38} />
          </div>
          <div className="floating-icon" style={{ top: '50%', left: '85%', animationDelay: '-9s' }}>
            <Database size={42} />
          </div>
          <div className="floating-icon" style={{ top: '10%', left: '35%', animationDelay: '-1s' }}>
            <Globe size={30} />
          </div>
          <div className="floating-icon" style={{ top: '80%', left: '65%', animationDelay: '-6s' }}>
            <Cpu size={36} />
          </div>
          <div className="floating-icon" style={{ top: '45%', left: '5%', animationDelay: '-7s' }}>
            <Search size={40} />
          </div>
          <div className="floating-icon" style={{ top: '20%', left: '45%', animationDelay: '-4s' }}>
            <Target size={52} />
          </div>
          <div className="floating-icon" style={{ top: '85%', left: '15%', animationDelay: '-11s' }}>
            <TrendingDown size={34} />
          </div>
          <div className="floating-icon" style={{ top: '60%', left: '92%', animationDelay: '-14s' }}>
            <Activity size={48} />
          </div>
        </div>

        {/* Purple United Kids Logo - Top Left */}
        <div className="login-brand-left-mobile-hide" style={{ 
          position: 'absolute', 
          top: '1.5rem', 
          left: '1.5rem', 
          display: 'flex', 
          alignItems: 'center', 
          gap: '0.75rem',
          zIndex: 100
        }}>
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '42px',
            height: '42px',
            borderRadius: '10px',
            background: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid rgba(255, 255, 255, 0.07)',
            boxShadow: '0 4px 15px rgba(0, 0, 0, 0.2)'
          }}>
            <GlowingLogoIcon size={28} />
          </div>
          <div style={{ textAlign: 'left' }}>
            <div style={{ 
              fontWeight: 800, 
              fontSize: '1.1rem',
              letterSpacing: '0.03em',
              color: 'var(--text-primary)',
              lineHeight: 1.2
            }}>
              Purple United <span style={{ color: 'var(--accent-color)' }}>Kids</span>
            </div>
          </div>
        </div>
        
        {/* Glowing Logo MN - Top Right */}
        <div 
          onClick={() => window.location.reload()}
          className="login-brand-wrapper right"
        >
          <span>MN</span>
          <div className="brand-icon-box">
            <Activity size={22} color="#fff" style={{ display: 'block', transform: 'translateY(1px)' }} />
          </div>
        </div>
        <div className="auth-card">
          <div className="auth-graphic" style={{
            flexDirection: 'column',
            justifyContent: 'center',
            padding: '3.5rem 3rem',
            color: '#ffffff',
            position: 'relative',
            overflow: 'hidden'
          }}>
            {/* Ambient Background Glows */}
            <div style={{
              position: 'absolute',
              top: '-20%',
              left: '-20%',
              width: '60%',
              height: '60%',
              background: 'radial-gradient(circle, rgba(255,255,255,0.2) 0%, transparent 70%)',
              pointerEvents: 'none'
            }} />
            
            {/* Tech grid overlay */}
            <div style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundImage: `
                linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px),
                linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px)
              `,
              backgroundSize: '24px 24px',
              opacity: 0.85,
              pointerEvents: 'none'
            }} />

            {/* Glowing Analytical Dashboard Mockup */}
            <div style={{ position: 'relative', zIndex: 2, display: 'flex', flexDirection: 'column', gap: '2rem', width: '100%' }}>
              
              {/* Modern Glass Dashboard Card 1 */}
              <div style={{
                background: 'rgba(255, 255, 255, 0.07)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                borderRadius: '16px',
                padding: '1.75rem',
                boxShadow: '0 20px 40px rgba(0,0,0,0.25), inset 0 0 20px rgba(255,255,255,0.05)',
                transform: 'perspective(1000px) rotateY(-4deg) rotateX(4deg)',
                transition: 'all 0.3s ease'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                  <div>
                    <span style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', opacity: 0.85 }}>Live Analytics</span>
                    <h4 style={{ fontSize: '1.5rem', fontWeight: 800, margin: '2px 0 0 0', textShadow: '0 0 10px rgba(255,255,255,0.3)', color: '#fff' }}>$142,850.40</h4>
                  </div>
                  <div style={{
                    background: 'rgba(255, 255, 255, 0.15)',
                    padding: '0.4rem 0.8rem',
                    borderRadius: '20px',
                    fontSize: '0.75rem',
                    fontWeight: 700,
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                    boxShadow: '0 4px 10px rgba(0,0,0,0.1)'
                  }}>
                    <TrendingUp size={12} color="#fff" />
                    +42.5%
                  </div>
                </div>

                {/* Glowing SVG Mini Sparkline chart */}
                <div style={{ height: '70px', width: '100%', marginTop: '1.5rem', position: 'relative' }}>
                  <svg viewBox="0 0 300 70" width="100%" height="100%" style={{ overflow: 'visible' }}>
                    <defs>
                      <linearGradient id="sparklineGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="rgba(255, 255, 255, 0.4)" />
                        <stop offset="100%" stopColor="rgba(255, 255, 255, 0)" />
                      </linearGradient>
                      <filter id="neonGlowSpark" x="-20%" y="-20%" width="140%" height="140%">
                        <feGaussianBlur stdDeviation="3" result="blur" />
                        <feComposite in="SourceGraphic" in2="blur" operator="over" />
                      </filter>
                    </defs>
                    {/* Area under the line */}
                    <path 
                      d="M0,70 L0,55 Q30,35 60,45 Q90,55 120,25 Q150,-5 180,35 Q210,75 240,20 Q270,-35 300,10 L300,70 Z" 
                      fill="url(#sparklineGrad)" 
                    />
                    {/* Line */}
                    <path 
                      d="M0,55 Q30,35 60,45 Q90,55 120,25 Q150,-5 180,35 Q210,75 240,20 Q270,-35 300,10" 
                      fill="none" 
                      stroke="#ffffff" 
                      strokeWidth="3.5" 
                      strokeLinecap="round"
                      filter="url(#neonGlowSpark)"
                    />
                    {/* Pulsing glow dots */}
                    <circle cx="150" cy="15" r="5" fill="#ffffff" filter="url(#neonGlowSpark)" />
                    <circle cx="300" cy="10" r="5" fill="#ffffff" filter="url(#neonGlowSpark)" />
                  </svg>
                </div>
              </div>

              {/* Modern Glass Dashboard Card 2 */}
              <div style={{
                display: 'flex',
                gap: '1.25rem',
                transform: 'perspective(1000px) rotateY(-4deg) rotateX(4deg) translateZ(20px)'
              }}>
                {/* Metric 1 */}
                <div style={{
                  flex: 1,
                  background: 'rgba(255, 255, 255, 0.05)',
                  backdropFilter: 'blur(10px)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  borderRadius: '16px',
                  padding: '1.25rem',
                  boxShadow: '0 15px 30px rgba(0,0,0,0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '1rem'
                }}>
                  <div style={{ position: 'relative', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    {/* Radial progress ring SVG */}
                    <svg width="48" height="48" viewBox="0 0 36 36" style={{ overflow: 'visible' }}>
                      <circle cx="18" cy="18" r="15.915" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="3" />
                      <circle cx="18" cy="18" r="15.915" fill="none" stroke="#ffffff" strokeWidth="3" 
                        strokeDasharray="80 20" strokeDashoffset="25" strokeLinecap="round"
                        filter="url(#neonGlowSpark)"
                      />
                    </svg>
                    <span style={{ position: 'absolute', fontSize: '0.75rem', fontWeight: 800 }}>80%</span>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.7rem', fontWeight: 600, opacity: 0.75, textTransform: 'uppercase', display: 'block' }}>Target</span>
                    <span style={{ fontSize: '0.95rem', fontWeight: 800 }}>Completed</span>
                  </div>
                </div>

                {/* Metric 2 */}
                <div style={{
                  flex: 1,
                  background: 'rgba(255, 255, 255, 0.05)',
                  backdropFilter: 'blur(10px)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  borderRadius: '16px',
                  padding: '1.25rem',
                  boxShadow: '0 15px 30px rgba(0,0,0,0.2)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '1rem'
                }}>
                  <div style={{ position: 'relative', width: '48px', height: '48px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg width="48" height="48" viewBox="0 0 36 36" style={{ overflow: 'visible' }}>
                      <circle cx="18" cy="18" r="15.915" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="3" />
                      <circle cx="18" cy="18" r="15.915" fill="none" stroke="#ffffff" strokeWidth="3" 
                        strokeDasharray="64 36" strokeDashoffset="25" strokeLinecap="round"
                        filter="url(#neonGlowSpark)"
                      />
                    </svg>
                    <span style={{ position: 'absolute', fontSize: '0.75rem', fontWeight: 800 }}>64%</span>
                  </div>
                  <div>
                    <span style={{ fontSize: '0.7rem', fontWeight: 600, opacity: 0.75, textTransform: 'uppercase', display: 'block' }}>Efficiency</span>
                    <span style={{ fontSize: '0.95rem', fontWeight: 800 }}>Optimal</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Subtle brand graphic details at the bottom */}
            <div style={{
              position: 'absolute',
              bottom: '2.5rem',
              left: '3rem',
              zIndex: 2,
              opacity: 0.85
            }}>
              <h5 style={{ fontSize: '1rem', fontWeight: 800, letterSpacing: '0.05em', margin: 0, textTransform: 'uppercase' }}>Dyno Data Engine v2.6</h5>
              <p style={{ fontSize: '0.75rem', fontWeight: 500, margin: '4px 0 0 0', opacity: 0.8 }}>Predictive Analytics & Real-Time Syncing</p>
            </div>
          </div>
          
          <div className="auth-form-container">
              <div className="auth-header">
                <h2>Welcome to<br/>Dyno Dashboard</h2>
                <p>Please enter your credentials to continue.</p>
              </div>

              {/* Role Differentiator Selector */}
              <div style={{
                display: 'flex',
                background: 'rgba(255, 255, 255, 0.03)',
                border: '1px solid rgba(255, 255, 255, 0.07)',
                borderRadius: '12px',
                padding: '4px',
                marginBottom: '1.5rem',
                gap: '4px'
              }}>
                <button
                  type="button"
                  onClick={() => {
                    setLoginRole('user');
                    setAuthError('');
                  }}
                  style={{
                    flex: 1,
                    padding: '0.65rem 1rem',
                    border: 'none',
                    borderRadius: '8px',
                    background: loginRole === 'user' ? 'linear-gradient(135deg, #ba54f5 0%, #8965e0 100%)' : 'transparent',
                    boxShadow: loginRole === 'user' ? '0 4px 15px rgba(186, 84, 245, 0.25)' : 'none',
                    color: loginRole === 'user' ? '#ffffff' : 'rgba(255, 255, 255, 0.6)',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    letterSpacing: '0.05em',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)'
                  }}
                >
                  User Mode
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginRole('admin');
                    setAuthError('');
                  }}
                  style={{
                    flex: 1,
                    padding: '0.65rem 1rem',
                    border: 'none',
                    borderRadius: '8px',
                    background: loginRole === 'admin' ? 'linear-gradient(135deg, #ba54f5 0%, #8965e0 100%)' : 'transparent',
                    boxShadow: loginRole === 'admin' ? '0 4px 15px rgba(186, 84, 245, 0.25)' : 'none',
                    color: loginRole === 'admin' ? '#ffffff' : 'rgba(255, 255, 255, 0.6)',
                    fontWeight: 700,
                    fontSize: '0.85rem',
                    letterSpacing: '0.05em',
                    textTransform: 'uppercase',
                    cursor: 'pointer',
                    transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)'
                  }}
                >
                  Admin Mode
                </button>
              </div>

              {authError && <div className="auth-error">{authError}</div>}

              <form className="auth-form" onSubmit={handleAuth}>
                <div className="auth-form-group">
                  <input 
                    className="auth-input"
                    type="email" 
                    placeholder="Email Address"
                    value={authEmail} 
                    onChange={(e) => setAuthEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="auth-form-group" style={{ position: 'relative' }}>
                  <input 
                    className="auth-input"
                    type={showPassword ? "text" : "password"}
                    placeholder="Password" 
                    value={authPassword} 
                    onChange={(e) => setAuthPassword(e.target.value)}
                    style={{ paddingRight: '2.5rem' }}
                    required
                  />
                  <button 
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: '1rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: '#94a3b8',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 0
                    }}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>

                <div className="auth-submit-row">
                  <button type="submit" className="auth-submit" disabled={isLoading} style={{ marginLeft: "auto" }}>{isLoading ? "WAIT..." : `LOGIN AS ${loginRole.toUpperCase()}`}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
      );
  }

  // Prevent flashing any unauthorized content while verifying a restored Reader session
  if (isAuthVerifying) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#1e1e2f',
        color: '#e2e8f0',
        gap: '1rem'
      }}>
        <GlowingLogoIcon size={44} />
        <p style={{ margin: 0, fontSize: '0.95rem', color: 'var(--text-secondary, #9a9a9a)' }}>
          Verifying your session and permissions...
        </p>
      </div>
    );
  }

  // Enforce mandatory password change on first login or after administrator password reset
  if (userRole !== 'admin' && authProfile?.must_change_password) {
    return (
      <ForcePasswordChangeModal
        user={authProfile}
        token={getActiveBearerToken(session)}
        onLogout={handleLogout}
        onSuccess={(res) => {
          const updatedSession = {
            isReader: true,
            token: res.token,
            expires_at: res.expires_at,
            user: res.user
          };
          saveReaderSession({ token: res.token, expires_at: res.expires_at, user: res.user });
          setSession(updatedSession);
          applyVerifiedReaderProfile(res.user, { preserveUrlDenial: false });
          if (res.user.role === 'editor' || (res.user.permissions || []).length > 0) {
            hasFetchedRef.current = true;
            fetchData({ readerToken: res.token, livePermissions: res.user.permissions });
          }
        }}
      />
    );
  }

  const userInitials = userRole === 'admin'
    ? 'MN'
    : (authProfile?.full_name || authProfile?.email || 'RD')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join('') || 'RD';

  const firstAuthorizedSection = canOperate ? 'dashboard' : (userPermissions[0] || null);
  const isReaderWithoutSections = userRole === 'reader' && userPermissions.length === 0;
  const isCurrentViewDenied = userRole !== 'admin' && (Boolean(accessDeniedSection) || !hasSectionAccess(activePage));

  const renderSortHeader = (field, label, alignLeft = false) => {
    const isActive = inventorySortField === field;
    return (
      <th 
        onClick={() => {
          setInventorySortField(field);
          setInventorySortOrder(prev => {
            if (inventorySortField !== field) return 'desc';
            return prev === 'asc' ? 'desc' : 'asc';
          });
        }}
        style={{ cursor: 'pointer', userSelect: 'none' }}
        className="sortable-header"
      >
        <div style={{ 
          display: 'flex', 
          alignItems: 'center', 
          gap: '0.35rem', 
          justifyContent: alignLeft ? 'flex-start' : 'center',
          transition: 'color 0.2s'
        }}>
          <span>{label}</span>
          <span style={{ 
            fontSize: '0.75rem', 
            opacity: isActive ? 1 : 0.3,
            color: isActive ? 'var(--accent-color)' : 'inherit'
          }}>
            {isActive ? (inventorySortOrder === 'asc' ? '▲' : '▼') : '↕'}
          </span>
        </div>
      </th>
    );
  };

  return (
    <div className="app-layout">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-top">
          <div 
            className="brand"
            onClick={() => {
              if (firstAuthorizedSection) navigateToSection(firstAuthorizedSection);
            }}
            style={{ cursor: firstAuthorizedSection ? 'pointer' : 'default' }}
            title={firstAuthorizedSection ? 'Go to Home Section' : 'Purple United Kids'}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '38px',
                height: '38px',
                borderRadius: '8px',
                background: '#4a148c',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                boxShadow: '0 4px 10px rgba(0, 0, 0, 0.15)',
                transition: 'all 0.2s ease-in-out'
              }}>
                <GlowingLogoIcon size={24} white={true} />
              </div>
              <span style={{ 
                fontWeight: 800, 
                fontSize: '1.1rem', 
                color: '#fff', 
                letterSpacing: '0.03em',
                lineHeight: 1.2
              }}>
                Purple United <span style={{ color: '#4a148c' }}>Kids</span>
              </span>
            </div>
            <button 
              className="mobile-menu-btn" 
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            >
              <Menu size={24} />
            </button>
          </div>
          <div className={`nav-menu ${isMobileMenuOpen ? 'open' : ''}`}>
            <DynoSidebar
              activePage={activePage}
              isCurrentViewDenied={isCurrentViewDenied}
              hasSectionAccess={hasSectionAccess}
              canOperate={canOperate}
              userRole={userRole}
              isMobileMenuOpen={isMobileMenuOpen}
              onNavigate={(page) => {
                navigateToSection(page);
                setIsMobileMenuOpen(false);
              }}
            />
            <div className="mobile-only-logout">
              <button className="sidebar-logout" onClick={handleLogout} style={{ marginTop: '1rem' }}>
                <LogOut size={16} />
                <span>Logout ({userRole === 'admin' ? 'Admin' : userRole === 'editor' ? 'Editor' : 'Reader'})</span>
              </button>
            </div>
          </div>
        </div>
        <div className="sidebar-bottom desktop-only-logout">
          <button className="sidebar-logout" onClick={handleLogout}>
            <LogOut size={16} />
            <span>Logout ({userRole === 'admin' ? 'Admin' : userRole === 'editor' ? 'Editor' : 'Reader'})</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-content">
        <header className="header" style={{ justifyContent: 'space-between', width: '100%' }}>
          <div className="title-group">
            <h1>
              {isReaderWithoutSections || isCurrentViewDenied ? 'Access Restricted' : (
                <>
                  {activePage === 'user_management' && userRole === 'admin' && 'User Management'}
                  {activePage === 'raw_files' && canOperate && 'Raw Files Management'}
                  {activePage === 'reco' && canOperate && 'Sales Reconciliation'}
                  {activePage === 'finance' && 'Finance & Net Realization'}
                  {activePage === 'dashboard' && 'Sales Overview'}
                  {activePage === 'trends' && 'Performance Trends'}
                  {activePage === 'insights' && 'Marketplace Analytics & Top Performers'}
                  {activePage === 'performance_intelligence' && 'Performance & Growth Intelligence'}
                {activePage === 'd2c_growth' && 'D2C Growth Intelligence'}
                  {activePage === 'product_level' && 'Product Level Analysis'}
                  {activePage === 'intelli_report' && 'Get Report'}
                  {activePage === 'goals' && 'Target & Goal Tracking'}
                  {activePage === 'inventory' && 'Merchandising Corner'}
                  {activePage === 'previous_years' && 'Previous Years Performance'}
                </>
              )}
            </h1>
            <p>
              {activePage === 'user_management' && userRole === 'admin'
                ? 'Manage user accounts, roles, section permissions, and access audit logs'
                : 'Real-time insights from your daily reports'}
            </p>
          </div>
          <div className="user-profile" style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            {/* Box 1: Last Updated */}
            {!isReaderWithoutSections && (
              <div style={{
                padding: '0.42rem 0.85rem',
                background: 'rgba(255, 255, 255, 0.04)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '8px',
                color: 'var(--text-secondary, #9a9a9a)',
                fontSize: '0.8rem',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                letterSpacing: '0.2px'
              }}>
                Last updated: {lastSyncTime ? `${lastSyncTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '12:01 AM'}
              </div>
            )}

            {/* Compact Live Uniware Synchronization Status Indicator (Green/Amber/Red + Freshness Popover) */}
            <SyncStatusBadge
              syncStatus={liveSyncStatus}
              frontendRefreshTime={frontendRefreshTime}
              isSyncing={isSyncing}
              syncError={syncError}
            />

            {/* Box 2: Operational Sync / Refresh Button (Admin & Editor; Hidden for Readers) */}
            {canOperate && (
              <button
                onClick={handleTriggerSync}
                disabled={isSyncing || (cooldownSeconds > 0 && !hasPendingUpdate)}
                style={{
                  padding: '0.42rem 0.95rem',
                  background: isSyncing 
                    ? 'rgba(186, 84, 245, 0.2)' 
                    : hasPendingUpdate 
                      ? 'linear-gradient(135deg, #00f2c4 0%, #1d8cf8 100%)' 
                      : (cooldownSeconds > 0)
                        ? 'rgba(186, 84, 245, 0.12)'
                        : 'linear-gradient(135deg, #ba54f5 0%, #8965e0 100%)',
                  color: (isSyncing || (cooldownSeconds > 0 && !hasPendingUpdate))
                    ? 'rgba(255, 255, 255, 0.35)'
                    : hasPendingUpdate ? '#1d213b' : '#ffffff',
                  border: (isSyncing || (cooldownSeconds > 0 && !hasPendingUpdate))
                    ? '1px solid rgba(255, 255, 255, 0.08)'
                    : hasPendingUpdate ? '1px solid rgba(0, 242, 196, 0.5)' : '1px solid rgba(186, 84, 245, 0.4)',
                  borderRadius: '8px',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: (isSyncing || (cooldownSeconds > 0 && !hasPendingUpdate)) ? 'not-allowed' : 'pointer',
                  opacity: (isSyncing || (cooldownSeconds > 0 && !hasPendingUpdate)) ? 0.5 : 1,
                  filter: (isSyncing || (cooldownSeconds > 0 && !hasPendingUpdate)) ? 'blur(0.5px)' : 'none',
                  boxShadow: (isSyncing || (cooldownSeconds > 0 && !hasPendingUpdate)) ? 'none' : '0 2px 10px rgba(186, 84, 245, 0.3)',
                  transition: 'all 0.3s ease',
                  whiteSpace: 'nowrap'
                }}
              >
                {isSyncing 
                  ? 'Updating...' 
                  : hasPendingUpdate 
                    ? 'New Data Ready (Refresh)' 
                    : cooldownSeconds > 0 
                      ? `Refresh (${Math.floor(cooldownSeconds / 60)}:${String(cooldownSeconds % 60).padStart(2, '0')})` 
                      : 'Refresh'}
              </button>
            )}

            <div className="glowing-text-avatar" title={authProfile?.email || (userRole === 'admin' ? ADMIN_EMAIL : userRole === 'editor' ? 'Editor' : 'Reader')}>
              <span>
                PUK
              </span>
            </div>
          </div>
        </header>

        <SectionErrorBoundary key={activePage} sectionName={activePage}>
        {isReaderWithoutSections ? (
          <div className="dashboard-content">
            <div className="card" style={{
              maxWidth: '560px',
              margin: '3rem auto',
              padding: '2.5rem',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem'
            }}>
              <div style={{
                width: '60px',
                height: '60px',
                borderRadius: '16px',
                background: 'rgba(253, 93, 147, 0.14)',
                border: '1px solid rgba(253, 93, 147, 0.32)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fd5d93'
              }}>
                <Lock size={28} />
              </div>
              <h2 style={{ margin: 0, color: '#ffffff', fontSize: '1.35rem' }}>
                No Dashboard Sections Authorized
              </h2>
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.55 }}>
                Your account ({authProfile?.email}) is active, but no dashboard sections have been assigned yet. Please contact the administrator to grant read-only access to the sections you need.
              </p>
              <button className="upload-btn" onClick={handleLogout} style={{ marginTop: '0.5rem' }}>
                Sign Out
              </button>
            </div>
          </div>
        ) : isCurrentViewDenied ? (
          <div className="dashboard-content">
            <div className="card" style={{
              maxWidth: '560px',
              margin: '3rem auto',
              padding: '2.5rem',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem'
            }}>
              <div style={{
                width: '60px',
                height: '60px',
                borderRadius: '16px',
                background: 'rgba(255, 141, 114, 0.14)',
                border: '1px solid rgba(255, 141, 114, 0.32)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ff8d72'
              }}>
                <ShieldAlert size={28} />
              </div>
              <h2 style={{ margin: 0, color: '#ffffff', fontSize: '1.35rem' }}>
                Access Denied
              </h2>
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.92rem', lineHeight: 1.55 }}>
                You do not have permission to view this section. Only dashboard sections explicitly authorized by the administrator are accessible to your account.
              </p>
              {firstAuthorizedSection && (
                <button
                  className="upload-btn"
                  onClick={() => navigateToSection(firstAuthorizedSection, { replace: true })}
                  style={{ marginTop: '0.5rem' }}
                >
                  Go to Authorized Section
                </button>
              )}
            </div>
          </div>
        ) : activePage === 'd2c_growth' && hasSectionAccess('d2c_growth') ? (
          <div className="dashboard-content">
            <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading D2C Growth Intelligence...</div>}>
              <D2CGrowthSection
                allSalesData={nonDateFilteredSalesData}
                returnData={returnData}
                cancellationData={cancellationData}
                fy25SalesData={nonDateFilteredFy25Data}
                inventoryMap={latestInventoryData?.map || {}}
                canOperate={canOperate}
                lastSyncTime={lastSyncTime ? new Date(lastSyncTime).toLocaleString() : null}
              />
            </Suspense>
          </div>
        ) : activePage === 'dyno_pulse' && hasSectionAccess('dyno_pulse') ? (
          <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Dyno Pulse...</div>}>
            <DynoPulseSection
              salesData={filteredData}
              returnData={filteredReturnData}
              cancellationData={filteredCancellationData}
              fy25SalesData={nonDateFilteredFy25Data}
              inventoryMap={latestInventoryData.map}
              liveDatesMap={skuLiveDatesMap}
              goals={GOALS}
              allowedSections={canOperate ? ALL_DASHBOARD_SECTION_KEYS : userPermissions}
              officialScoreApproved={Boolean(backendFeatures.DYNO_V2_PULSE_OFFICIAL_SCORE)}
              lastSyncTime={lastSyncTime ? new Date(lastSyncTime).toISOString() : null}
              onNavigate={(sec) => navigateToSection(sec)}
            />
          </Suspense>
        ) : activePage === 'dyno_radar' && hasSectionAccess('dyno_radar') ? (
          <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Dyno Radar...</div>}>
            <DynoRadarSection
              salesData={filteredData}
              returnData={filteredReturnData}
              cancellationData={filteredCancellationData}
              uploadedFiles={uploadedFiles}
              inventoryMap={latestInventoryData.map}
              liveDatesMap={skuLiveDatesMap}
              goals={GOALS}
              selectedMonth={Array.isArray(selectedMonth) && selectedMonth[0] ? selectedMonth[0] : 'April'}
              selectedFY={selectedFY}
              allowedSections={canOperate ? ALL_DASHBOARD_SECTION_KEYS : userPermissions}
              lastSyncTime={lastSyncTime ? new Date(lastSyncTime).toISOString() : null}
              onNavigate={(sec) => navigateToSection(sec)}
            />
          </Suspense>
        ) : activePage === 'dyno_actions' && hasSectionAccess('dyno_actions') ? (
          <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Dyno Actions...</div>}>
            <DynoActionsSection
              salesData={filteredData}
              returnData={filteredReturnData}
              cancellationData={filteredCancellationData}
              uploadedFiles={uploadedFiles}
              inventoryMap={latestInventoryData.map}
              liveDatesMap={skuLiveDatesMap}
              goals={GOALS}
              selectedMonth={Array.isArray(selectedMonth) && selectedMonth[0] ? selectedMonth[0] : 'April'}
              selectedFY={selectedFY}
              allowedSections={canOperate ? ALL_DASHBOARD_SECTION_KEYS : userPermissions}
              canOperate={canOperate}
              onNavigate={(sec) => navigateToSection(sec)}
            />
          </Suspense>
        ) : activePage === 'dyno_predict' && hasSectionAccess('dyno_predict') ? (
          <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Dyno Predict...</div>}>
            <DynoPredictSection
              salesData={data}
              inventoryMap={latestInventoryData.map}
              liveDatesMap={skuLiveDatesMap}
              goals={GOALS}
              selectedMonth={Array.isArray(selectedMonth) && selectedMonth[0] ? selectedMonth[0] : 'April'}
            />
          </Suspense>
        ) : activePage === 'dyno_ai' && hasSectionAccess('dyno_ai') ? (
          <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Dyno AI...</div>}>
            <DynoAiSection
              salesData={filteredData}
              returnData={filteredReturnData}
              cancellationData={filteredCancellationData}
              uploadedFiles={uploadedFiles}
              fy25SalesData={prevFilteredData}
              inventoryMap={latestInventoryData.map}
              liveDatesMap={skuLiveDatesMap}
              goals={GOALS}
              selectedMonth={Array.isArray(selectedMonth) && selectedMonth[0] ? selectedMonth[0] : 'April'}
              selectedFY={selectedFY}
              allowedSections={canOperate ? ALL_DASHBOARD_SECTION_KEYS : userPermissions}
              lastSyncTime={lastSyncTime ? new Date(lastSyncTime).toLocaleString() : null}
              onNavigate={(sec) => navigateToSection(sec)}
            />
          </Suspense>
        ) : activePage === 'user_management' && userRole === 'admin' ? (
          <div className="dashboard-content">
            <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Admin &amp; Access Control...</div>}>
              <UserManagementSection adminToken={getActiveBearerToken(session)} />
            </Suspense>
          </div>
        ) : activePage === 'finance' && hasSectionAccess('finance') ? (
            <div className="dashboard-content">
              {/* Global Filters for Finance: Year, Month, Channel */}
              <div className="filters-container" style={{ marginBottom: '1.5rem' }}>
                <CustomSelect 
                  value={selectedFY} 
                  options={['2026']} 
                  onChange={(val) => {
                    setSelectedFY(val);
                    setSelectedMonth([]);
                    setSelectedDate('All');
                    setStartDate('');
                    setEndDate('');
                  }} 
                  placeholder="Select Year" 
                />
                <CustomMultiSelect 
                  values={selectedMonth} 
                  options={filterOptions.months} 
                  onChange={(val) => {
                    setSelectedMonth(val);
                    setSelectedDate('All');
                    setStartDate('');
                    setEndDate('');
                  }} 
                  placeholder="All Months" 
                />
                <CustomMultiSelect 
                  values={selectedChannels} 
                  options={filterOptions.channels} 
                  onChange={setSelectedChannels} 
                  placeholder="All Channels" 
                />
              </div>

              <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Finance &amp; Profitability...</div>}>
                <FinanceSection
                  salesData={filteredData}
                  returnData={filteredReturnData}
                  cancellationData={filteredCancellationData}
                  allCancellationData={cancellationData}
                  allSalesData={data}
                  allReturnData={returnData}
                  uploadedFiles={uploadedFiles}
                  selectedMonth={selectedMonth}
                  selectedFY={selectedFY}
                  selectedChannels={selectedChannels}
                  activeFilters={{
                    selectedFY,
                    selectedMonth,
                    selectedDate,
                    startDate,
                    endDate,
                    selectedChannels,
                    selectedDivision,
                    selectedCategories,
                    selectedGenders,
                  }}
                  backendFeatures={backendFeatures}
                  userRole={userRole}
                  getChannelColor={getChannelColor}
                  onReturnUpload={handleReturnUpload}
                  onCancellationUpload={fetchData}
                />
              </Suspense>
            </div>
          ) : activePage === 'raw_files' && canOperate ? (
          <div className="dashboard-content">
            <div className="dashboard-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginBottom: '2rem' }}>
              <div className="card" style={{ marginBottom: 0 }}>
                <div className="card-header">
                  <h3 className="card-title">Upload New Sales File</h3>
                </div>
                <div className="upload-btn-wrapper">
                  <button className="upload-btn" disabled={isLoading}>
                    <UploadCloud size={20} />
                    {isLoading ? 'Uploading...' : 'Upload Excel / CSV'}
                  </button>
                  <input type="file" accept=".xlsx, .xls, .csv" onChange={handleFileUpload} disabled={isLoading} />
                </div>
                <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>
                  Push your daily sales report containing channels, pricing, dates, divisions, categories, and items.
                </p>
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <div className="card-header">
                  <h3 className="card-title">Upload Returns File</h3>
                </div>
                <div className="upload-btn-wrapper">
                  <button className="upload-btn" disabled={isLoading} style={{ background: 'linear-gradient(135deg, #ba54f5 0%, #8965e0 100%)' }}>
                    <UploadCloud size={20} />
                    {isLoading ? 'Uploading...' : 'Upload Returns Excel / CSV'}
                  </button>
                  <input type="file" accept=".xlsx, .xls, .csv" onChange={handleReturnUpload} disabled={isLoading} />
                </div>
                <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>
                  Push your customer returns report containing items, date_1, channel entry, qty, division, and category.
                </p>
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <div className="card-header">
                  <h3 className="card-title">Upload Inventory File</h3>
                </div>
                <div className="upload-btn-wrapper">
                  <button className="upload-btn" disabled={isLoading} style={{ background: 'linear-gradient(135deg, #00f2c4 0%, #1d8cf8 100%)', color: '#1d213b' }}>
                    <UploadCloud size={20} />
                    {isLoading ? 'Uploading...' : 'Upload Inventory Excel / CSV'}
                  </button>
                  <input type="file" accept=".xlsx, .xls, .csv" onChange={handleInventoryUpload} disabled={isLoading} />
                </div>
                <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>
                  Push your current inventory report containing item color codes and total inventory quantities.
                </p>
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <div className="card-header">
                  <h3 className="card-title">Upload SKU Live Dates</h3>
                </div>
                <div className="upload-btn-wrapper">
                  <button className="upload-btn" disabled={isUploadingLiveDates} style={{ background: 'linear-gradient(135deg, #ff8d72 0%, #ff6491 100%)' }}>
                    <UploadCloud size={20} />
                    {isUploadingLiveDates ? 'Uploading...' : 'Upload Live Dates Excel / CSV'}
                  </button>
                  <input type="file" accept=".xlsx, .xls, .csv" onChange={handleLiveDatesUpload} disabled={isUploadingLiveDates} />
                </div>
                <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>
                  Append new product launch dates in "dd mmm yyyy" format. Matching SKU launch dates in the database are ignored.
                </p>
                {liveDatesError && (
                  <div style={{ marginTop: '0.5rem', padding: '0.5rem', background: 'rgba(244,67,54,0.1)', borderRadius: '6px', color: '#e57373', fontSize: '0.8rem' }}>
                    ⚠ {liveDatesError}
                  </div>
                )}
                {liveDatesSuccess && (
                  <div style={{ marginTop: '0.5rem', padding: '0.5rem', background: 'rgba(76,175,80,0.1)', borderRadius: '6px', color: '#81c784', fontSize: '0.8rem' }}>
                    ✓ {liveDatesSuccess}
                  </div>
                )}
              </div>

              <div className="card" style={{ marginBottom: 0 }}>
                <div className="card-header">
                  <h3 className="card-title">Upload Item Directory</h3>
                </div>
                <div className="upload-btn-wrapper">
                  <button className="upload-btn" disabled={isUploadingDirectory} style={{ background: 'linear-gradient(135deg, #1d8cf8 0%, #ba54f5 100%)' }}>
                    <UploadCloud size={20} />
                    {isUploadingDirectory ? 'Uploading...' : 'Upload Item Directory Excel / CSV'}
                  </button>
                  <input type="file" accept=".xlsx, .xls, .csv" onChange={handleItemDirectoryUpload} disabled={isUploadingDirectory} />
                </div>
                <p style={{ marginTop: '1rem', color: 'var(--text-secondary)' }}>
                  Upload the master item catalog containing SKUs, categories, divisions, styles, colors, sizes, and MRPs.
                </p>
                {directorySuccess && (
                  <div style={{ marginTop: '0.5rem', padding: '0.5rem', background: 'rgba(76,175,80,0.1)', borderRadius: '6px', color: '#81c784', fontSize: '0.8rem' }}>
                    ✓ {directorySuccess}
                  </div>
                )}
                {directoryError && (
                  <div style={{ marginTop: '0.5rem', padding: '0.5rem', background: 'rgba(244,67,54,0.1)', borderRadius: '6px', color: '#e57373', fontSize: '0.8rem' }}>
                    ⚠ {directoryError}
                  </div>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 className="card-title">Uploaded Files Database</h3>
              </div>
              
              {!uploadedFiles.length ? (
                <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
                  <FileText size={48} style={{ opacity: 0.5, marginBottom: '1rem' }} />
                  <p>No files uploaded yet. Start by uploading your first report.</p>
                </div>
              ) : (
                <div className="table-wrapper">
                  <table>
                    <thead>
                      <tr>
                        <th>File Name</th>
                        <th>Type</th>
                        <th>Date Pushed</th>
                        <th>Records</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {uploadedFiles.map((file) => {
                        const isRet = (file.name || '').startsWith('[RETURN]');
                        const isInv = (file.name || '').startsWith('[INVENTORY]');
                        const displayName = isRet 
                          ? file.name.replace('[RETURN] ', '') 
                          : isInv 
                            ? file.name.replace('[INVENTORY] ', '') 
                            : file.name;
                        return (
                          <tr key={file.id}>
                            <td style={{ fontWeight: 600 }}>{displayName}</td>
                            <td>
                              {isRet ? (
                                <span style={{ color: '#8965e0', background: 'rgba(137, 101, 224, 0.1)', padding: '2px 8px', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 600 }}>Returns</span>
                              ) : isInv ? (
                                <span style={{ color: '#00f2c4', background: 'rgba(0, 242, 196, 0.1)', padding: '2px 8px', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 600 }}>Inventory</span>
                              ) : (
                                <span style={{ color: '#ba54f5', background: 'rgba(186, 84, 245, 0.1)', padding: '2px 8px', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 600 }}>Sales</span>
                              )}
                            </td>
                            <td>
                              {file.uploadDate.toLocaleDateString()} at {file.uploadDate.toLocaleTimeString()}
                            </td>
                            <td style={{ color: 'var(--accent-color)', fontWeight: 600 }}>{formatNumber(file.recordCount)}</td>
                            <td style={{ fontSize: '0.85rem' }}>
                              {file.data.length > 0 ? (
                                 <span style={{ color: '#10b981', background: 'rgba(16, 185, 129, 0.1)', padding: '2px 8px', borderRadius: '10px' }}>Loaded</span>
                              ) : (
                                 <span style={{ color: '#f59e0b', background: 'rgba(245, 158, 11, 0.1)', padding: '2px 8px', borderRadius: '10px' }}>Syncing...</span>
                              )}
                            </td>
                            <td>
                              <button 
                                className="delete-btn" 
                                onClick={() => openSafeDeleteModal(file)}
                                title="Review impact and remove file from dashboard"
                              >
                                <Trash2 size={16} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : activePage === 'previous_years' ? (
          <div className="dashboard-content">
            {!isFY25Loaded && (
              <div className="card" style={{ maxWidth: '600px', margin: '4rem auto', padding: '3rem', textAlign: 'center', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-lg)', boxShadow: '0 20px 40px rgba(0, 0, 0, 0.3)' }}>
                <Database size={64} color="var(--accent-color)" style={{ marginBottom: '1.5rem', opacity: 0.85 }} />
                <h2 style={{ fontSize: '1.75rem', fontWeight: 800, color: '#fff', marginBottom: '1rem' }}>Historical Insights (FY25-26)</h2>
                <p style={{ color: 'var(--text-secondary)', fontSize: '1rem', lineHeight: '1.6', marginBottom: '2rem' }}>
                  To optimize dashboard load times, previous years' files are not loaded by default. 
                  Click below to securely fetch the FY25-26 dataset from the database.
                </p>
                {isFY25Loading ? (
                  <div style={{ width: '100%' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                      <span>Downloading historical database...</span>
                      <span>{fy25Progress.current} / {fy25Progress.total} files</span>
                    </div>
                    <div style={{ height: '8px', background: 'rgba(255,255,255,0.1)', borderRadius: '4px', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${fy25Progress.total > 0 ? (fy25Progress.current / fy25Progress.total) * 100 : 0}%`, background: 'var(--accent-color)', transition: 'width 0.3s ease' }}></div>
                    </div>
                  </div>
                ) : (
                  <button 
                    onClick={loadFY25Data} 
                    className="upload-btn" 
                    style={{ margin: '0 auto', fontSize: '1.05rem', padding: '0.75rem 2rem' }}
                  >
                    Load Previous Years Data (FY25-26)
                  </button>
                )}
              </div>
            )}

            {isFY25Loaded && (
              <>
                {/* Insight toggle for previous years page */}
                <div className="insight-toggle-container">
                  <div className="toggle-group">
                    <button 
                      className={`toggle-btn ${insightType === 'revenue' ? 'active' : ''}`}
                      onClick={() => setInsightType('revenue')}
                    >
                      Revenue Insights
                    </button>
                    <button 
                      className={`toggle-btn ${insightType === 'units' ? 'active' : ''}`}
                      onClick={() => setInsightType('units')}
                    >
                      Unit Insights
                    </button>
                  </div>
                </div>

                {/* Custom filters for previous years */}
                <div className="filters-container">
                  <CustomMultiSelect 
                    values={selectedMonthPrev} 
                    options={prevFilterOptions.months} 
                    onChange={(val) => {
                      setSelectedMonthPrev(val);
                      setSelectedDatePrev('All');
                    }} 
                    placeholder="All Months" 
                  />
                  <CustomSelect 
                    value={selectedDatePrev} 
                    options={prevFilterOptions.dates} 
                    onChange={setSelectedDatePrev} 
                    placeholder="All Dates" 
                  />
                  <CustomSelect 
                    value={selectedDivisionPrev} 
                    options={prevFilterOptions.divisions} 
                    onChange={setSelectedDivisionPrev} 
                    placeholder="All Divisions" 
                  />
                  <CustomMultiSelect 
                    values={selectedChannelsPrev} 
                    options={prevFilterOptions.channels} 
                    onChange={setSelectedChannelsPrev} 
                    placeholder="All Channels" 
                  />
                  <CustomMultiSelect 
                    values={selectedCategoriesPrev} 
                    options={prevFilterOptions.categories} 
                    onChange={setSelectedCategoriesPrev} 
                    placeholder="All Categories" 
                  />
                  <CustomMultiSelect 
                    values={selectedGendersPrev} 
                    options={['Boys', 'Girls', 'Unisex']} 
                    onChange={setSelectedGendersPrev} 
                    placeholder="All Genders" 
                  />
                </div>

                {/* Top Metrics */}
                <div className="dashboard-grid">
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Total Revenue</h3>
                      <div className="metric-value">{formatCurrency(prevMetrics.totalSales)}</div>
                    </div>
                    <div className="metric-icon"><DollarSign size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Total Units</h3>
                      <div className="metric-value">{formatNumber(prevMetrics.totalUnits)}</div>
                    </div>
                    <div className="metric-icon"><ShoppingBag size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Return (%)</h3>
                      <div className="metric-value">
                        {formatNumber(prevMetrics.totalReturns)} ({prevMetrics.overallReturnPct.toFixed(0)}%)
                      </div>
                    </div>
                    <div className="metric-icon"><TrendingDown size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Active Channels</h3>
                      <div className="metric-value">{prevMetrics.uniqueChannels}</div>
                    </div>
                    <div className="metric-icon"><Layers size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Avg Selling Price</h3>
                      <div className="metric-value">
                        {prevMetrics.totalUnits > 0 
                          ? formatCurrency(prevMetrics.totalSales / prevMetrics.totalUnits) 
                          : formatCurrency(0)}
                      </div>
                    </div>
                    <div className="metric-icon"><TrendingUp size={24} /></div>
                  </div>
                </div>

                {prevChartsData ? (
                  <div className="chart-grid">
                    {/* Sales by Channel */}
                    <div className="card full-width-chart">
                      <div className="card-header">
                        <h3 className="card-title">Top Channels ({insightType === 'revenue' ? 'Revenue' : 'Units'})</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <BarChart data={prevChartsData.channelData} layout="vertical" margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--card-border)" horizontal={false} />
                            <XAxis type="number" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                            <YAxis dataKey="name" type="category" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} width={120} />
                            <Tooltip content={<CustomTooltip />} cursor={false} />
                            <Bar 
                              dataKey="value" 
                              radius={[0, 4, 4, 0]}
                              activeBar={{ 
                                stroke: 'var(--accent-color)', 
                                strokeWidth: 2,
                                fillOpacity: 0.8
                              }}
                            >
                              {prevChartsData.channelData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={getChannelColor(entry.name)} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Sales by Division */}
                    <div className="card">
                      <div className="card-header">
                        <h3 className="card-title">{insightType === 'revenue' ? 'Revenue by Division' : 'Units by Division'}</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <PieChart>
                            <Pie
                              data={prevChartsData.divisionData}
                              cx="50%"
                              cy="50%"
                              innerRadius={isMobile ? 35 : 45}
                              outerRadius={isMobile ? 70 : 90}
                              paddingAngle={5}
                              dataKey="value"
                              activeShape={renderActiveShape}
                              style={{ cursor: 'pointer' }}
                            >
                              {prevChartsData.divisionData.map((entry, index) => {
                                const fill = getDivisionColor(entry.name);
                                return <Cell key={`cell-${index}`} fill={fill} />;
                              })}
                            </Pie>
                            <Tooltip content={<CustomTooltip />} cursor={false} />
                            <Legend 
                              formatter={(value) => {
                                const totalDivisionVal = prevChartsData.divisionData ? prevChartsData.divisionData.reduce((sum, d) => sum + d.value, 0) : 0;
                                const item = prevChartsData.divisionData ? prevChartsData.divisionData.find(d => d.name.toLowerCase() === value.toLowerCase()) : null;
                                const pct = totalDivisionVal > 0 && item ? ((item.value / totalDivisionVal) * 100).toFixed(1) : '0.0';
                                return (
                                  <span style={{ 
                                    color: '#ffffff', 
                                    fontSize: 'var(--legend-font-size, 18px)', 
                                    fontWeight: 'var(--legend-font-weight, 800)', 
                                    marginLeft: '8px',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.03em'
                                  }}>
                                    {value}: {pct}%
                                  </span>
                                );
                              }}
                              iconSize={14}
                              wrapperStyle={{ paddingTop: '1.5rem' }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                    
                    {/* Top Categories */}
                    <div className="card">
                      <div className="card-header">
                        <h3 className="card-title">Top Categories ({insightType === 'revenue' ? 'Revenue' : 'Units'})</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <BarChart data={prevChartsData.categoryData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--card-border)" vertical={false} />
                            <XAxis dataKey="name" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                            <YAxis stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                            <Tooltip content={<CustomTooltip />} cursor={false} />
                            <Bar 
                              dataKey="value" 
                              radius={[4, 4, 0, 0]}
                              activeBar={{ 
                                stroke: 'var(--accent-color)', 
                                strokeWidth: 2,
                                fillOpacity: 0.8
                              }}
                            >
                              {prevChartsData.categoryData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[(index + 2) % COLORS.length]} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)', background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', marginBottom: '2rem' }}>
                    <BarChart2 size={48} style={{ opacity: 0.5, marginBottom: '1rem' }} />
                    <p>No chart data available for the selected previous years filters.</p>
                  </div>
                )}

                {/* Top Selling Items Table */}
                <div className="card">
                  <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                    <h3 className="card-title" style={{ margin: 0 }}>Top Selling Items</h3>
                    
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      {/* Tier Filter Pills */}
                      <div style={{ display: 'flex', gap: '0.35rem', background: 'rgba(0,0,0,0.2)', padding: '3px', borderRadius: 'var(--radius-sm)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <button
                          onClick={() => setPrevSkuTierFilter('all')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: prevSkuTierFilter === 'all' ? 'var(--accent-color)' : 'transparent',
                            color: prevSkuTierFilter === 'all' ? '#fff' : 'var(--text-secondary)',
                            transition: 'all 0.2s'
                          }}
                        >
                          All Tiers
                        </button>
                        <button
                          onClick={() => setPrevSkuTierFilter('golden')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: prevSkuTierFilter === 'golden' ? '#f59e0b' : 'transparent',
                            color: prevSkuTierFilter === 'golden' ? '#000' : '#f59e0b',
                            transition: 'all 0.2s'
                          }}
                        >
                          Golden
                        </button>
                        <button
                          onClick={() => setPrevSkuTierFilter('green')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: prevSkuTierFilter === 'green' ? '#10b981' : 'transparent',
                            color: prevSkuTierFilter === 'green' ? '#000' : '#10b981',
                            transition: 'all 0.2s'
                          }}
                        >
                          Green
                        </button>
                        <button
                          onClick={() => setPrevSkuTierFilter('red')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: prevSkuTierFilter === 'red' ? '#ef4444' : 'transparent',
                            color: prevSkuTierFilter === 'red' ? '#fff' : '#ef4444',
                            transition: 'all 0.2s'
                          }}
                        >
                          Red
                        </button>
                      </div>

                      {(skuMinUnitsFilterPrev > 0 || skuMinReturnPctFilterPrev > 0 || skuInventoryStockFilterPrev !== 'all') && (
                        <button
                          onClick={() => {
                            setSkuMinUnitsFilterPrev(0);
                            setSkuMinReturnPctFilterPrev(0);
                            setSkuInventoryStockFilterPrev('all');
                          }}
                          style={{
                            background: 'rgba(239, 68, 68, 0.15)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            color: '#ff8d72',
                            borderRadius: 'var(--radius-sm)',
                            padding: '4px 10px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          title="Clear active column filters"
                        >
                          <X size={12} /> Clear Column Filters
                        </button>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#1e1e2f', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius-sm)', padding: '4px 8px', width: '220px' }}>
                        <Search size={16} style={{ color: 'var(--text-secondary)' }} />
                        <input 
                          type="text"
                          placeholder="Search SKU..."
                          value={skuSearchQueryPrev}
                          onChange={(e) => setSkuSearchQueryPrev(e.target.value)}
                          style={{ background: 'none', border: 'none', color: 'var(--text-primary)', outline: 'none', fontSize: '0.85rem', width: '100%', padding: '2px 0' }}
                        />
                        {skuSearchQueryPrev && (
                          <button onClick={() => setSkuSearchQueryPrev('')} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0 }}>
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="table-wrapper">
                    <table>
                      <thead>
                        <tr>
                          <th>Item Color (SKU)</th>
                          <th style={{ position: 'relative' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center' }}>
                              <span>Units Sold</span>
                              {skuMinUnitsFilterPrev > 0 && (
                                <span style={{ fontSize: '0.7rem', color: 'var(--accent-color)', fontWeight: 800, background: 'rgba(186,84,245,0.2)', padding: '1px 5px', borderRadius: '4px' }}>
                                  &gt;{skuMinUnitsFilterPrev}
                                </span>
                              )}
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTableFilterDropdownPrev(activeTableFilterDropdownPrev === 'units' ? null : 'units');
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: (skuSortFieldPrev === 'units' || skuMinUnitsFilterPrev > 0) ? 'var(--accent-color)' : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  borderRadius: '4px',
                                  transition: 'all 0.2s'
                                }}
                                title="Filter / Sort Units"
                              >
                                <ChevronDown size={14} style={{ transform: activeTableFilterDropdownPrev === 'units' ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                              </button>
                            </div>
                            {activeTableFilterDropdownPrev === 'units' && (
                              <div 
                                className="custom-select-options"
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '50%',
                                  transform: 'translateX(-50%)',
                                  zIndex: 50,
                                  minWidth: '175px',
                                  marginTop: '4px',
                                  background: 'var(--card-bg)',
                                  border: '1px solid var(--card-border)',
                                  borderRadius: 'var(--radius-sm)',
                                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
                                  padding: '6px 0'
                                }}
                              >
                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Sort Column
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortFieldPrev === 'units' && skuSortDirectionPrev === 'desc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortFieldPrev === 'units' && skuSortDirectionPrev === 'desc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortFieldPrev('units');
                                    setSkuSortDirectionPrev('desc');
                                    setActiveTableFilterDropdownPrev(null);
                                  }}
                                >
                                  High to low {skuSortFieldPrev === 'units' && skuSortDirectionPrev === 'desc' && '✓'}
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortFieldPrev === 'units' && skuSortDirectionPrev === 'asc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortFieldPrev === 'units' && skuSortDirectionPrev === 'asc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortFieldPrev('units');
                                    setSkuSortDirectionPrev('asc');
                                    setActiveTableFilterDropdownPrev(null);
                                  }}
                                >
                                  Low to high {skuSortFieldPrev === 'units' && skuSortDirectionPrev === 'asc' && '✓'}
                                </div>

                                <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '6px 0' }} />

                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Filter Min Units
                                </div>
                                {[0, 50, 100, 250, 500, 1000].map(val => (
                                  <div 
                                    key={val}
                                    className="custom-select-option"
                                    style={{
                                      padding: '6px 12px',
                                      cursor: 'pointer',
                                      fontSize: '0.85rem',
                                      textAlign: 'left',
                                      color: skuMinUnitsFilterPrev === val ? 'var(--accent-color)' : 'var(--text-primary)',
                                      fontWeight: skuMinUnitsFilterPrev === val ? '700' : 'normal',
                                      background: skuMinUnitsFilterPrev === val ? 'rgba(186,84,245,0.15)' : 'transparent'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSkuMinUnitsFilterPrev(val);
                                      setActiveTableFilterDropdownPrev(null);
                                    }}
                                  >
                                    {val === 0 ? 'All Units' : `Greater than > ${val}`} {skuMinUnitsFilterPrev === val && '✓'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </th>
                          <th style={{ position: 'relative' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center' }}>
                              <span>Return(%)</span>
                              {skuMinReturnPctFilterPrev > 0 && (
                                <span style={{ fontSize: '0.7rem', color: '#ff8d72', fontWeight: 800, background: 'rgba(255,141,114,0.2)', padding: '1px 5px', borderRadius: '4px' }}>
                                  &gt;{skuMinReturnPctFilterPrev}%
                                </span>
                              )}
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTableFilterDropdownPrev(activeTableFilterDropdownPrev === 'returns' ? null : 'returns');
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: (skuSortFieldPrev === 'returns' || skuMinReturnPctFilterPrev > 0) ? '#ff8d72' : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  borderRadius: '4px',
                                  transition: 'all 0.2s'
                                }}
                                title="Filter / Sort Return(%)"
                              >
                                <ChevronDown size={14} style={{ transform: activeTableFilterDropdownPrev === 'returns' ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                              </button>
                            </div>
                            {activeTableFilterDropdownPrev === 'returns' && (
                              <div 
                                className="custom-select-options"
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '50%',
                                  transform: 'translateX(-50%)',
                                  zIndex: 50,
                                  minWidth: '175px',
                                  marginTop: '4px',
                                  background: 'var(--card-bg)',
                                  border: '1px solid var(--card-border)',
                                  borderRadius: 'var(--radius-sm)',
                                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
                                  padding: '6px 0'
                                }}
                              >
                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Sort Column
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortFieldPrev === 'returns' && skuSortDirectionPrev === 'desc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortFieldPrev === 'returns' && skuSortDirectionPrev === 'desc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortFieldPrev('returns');
                                    setSkuSortDirectionPrev('desc');
                                    setActiveTableFilterDropdownPrev(null);
                                  }}
                                >
                                  High to low {skuSortFieldPrev === 'returns' && skuSortDirectionPrev === 'desc' && '✓'}
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortFieldPrev === 'returns' && skuSortDirectionPrev === 'asc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortFieldPrev === 'returns' && skuSortDirectionPrev === 'asc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortFieldPrev('returns');
                                    setSkuSortDirectionPrev('asc');
                                    setActiveTableFilterDropdownPrev(null);
                                  }}
                                >
                                  Low to high {skuSortFieldPrev === 'returns' && skuSortDirectionPrev === 'asc' && '✓'}
                                </div>

                                <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '6px 0' }} />

                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Filter Min Return %
                                </div>
                                {[0, 10, 20, 30, 40, 50].map(val => (
                                  <div 
                                    key={val}
                                    className="custom-select-option"
                                    style={{
                                      padding: '6px 12px',
                                      cursor: 'pointer',
                                      fontSize: '0.85rem',
                                      textAlign: 'left',
                                      color: skuMinReturnPctFilterPrev === val ? '#ff8d72' : 'var(--text-primary)',
                                      fontWeight: skuMinReturnPctFilterPrev === val ? '700' : 'normal',
                                      background: skuMinReturnPctFilterPrev === val ? 'rgba(255,141,114,0.15)' : 'transparent'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSkuMinReturnPctFilterPrev(val);
                                      setActiveTableFilterDropdownPrev(null);
                                    }}
                                  >
                                    {val === 0 ? 'All Returns' : `Greater than > ${val}%`} {skuMinReturnPctFilterPrev === val && '✓'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </th>
                          <th>Total Revenue</th>
                          <th>Avg Selling Price</th>
                          <th style={{ position: 'relative' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center' }}>
                              <span>{latestInventoryData.date ? `Inventory (LU-${formatLUDate(latestInventoryData.date)})` : 'Inventory (LU-N/A)'}</span>
                              {skuInventoryStockFilterPrev !== 'all' && (
                                <span style={{ fontSize: '0.7rem', color: '#00f2c4', fontWeight: 800, background: 'rgba(0,242,196,0.2)', padding: '1px 5px', borderRadius: '4px' }}>
                                  {skuInventoryStockFilterPrev === 'in_stock' ? '>0' : skuInventoryStockFilterPrev === 'out_of_stock' ? '=0' : '>100'}
                                </span>
                              )}
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTableFilterDropdownPrev(activeTableFilterDropdownPrev === 'inventory' ? null : 'inventory');
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: (skuSortFieldPrev === 'inventory' || skuInventoryStockFilterPrev !== 'all') ? '#00f2c4' : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  borderRadius: '4px',
                                  transition: 'all 0.2s'
                                }}
                                title="Filter / Sort Inventory"
                              >
                                <ChevronDown size={14} style={{ transform: activeTableFilterDropdownPrev === 'inventory' ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                              </button>
                            </div>
                            {activeTableFilterDropdownPrev === 'inventory' && (
                              <div 
                                className="custom-select-options"
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '50%',
                                  transform: 'translateX(-50%)',
                                  zIndex: 50,
                                  minWidth: '175px',
                                  marginTop: '4px',
                                  background: 'var(--card-bg)',
                                  border: '1px solid var(--card-border)',
                                  borderRadius: 'var(--radius-sm)',
                                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
                                  padding: '6px 0'
                                }}
                              >
                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Sort Column
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortFieldPrev === 'inventory' && skuSortDirectionPrev === 'desc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortFieldPrev === 'inventory' && skuSortDirectionPrev === 'desc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortFieldPrev('inventory');
                                    setSkuSortDirectionPrev('desc');
                                    setActiveTableFilterDropdownPrev(null);
                                  }}
                                >
                                  High to low {skuSortFieldPrev === 'inventory' && skuSortDirectionPrev === 'desc' && '✓'}
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortFieldPrev === 'inventory' && skuSortDirectionPrev === 'asc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortFieldPrev === 'inventory' && skuSortDirectionPrev === 'asc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortFieldPrev('inventory');
                                    setSkuSortDirectionPrev('asc');
                                    setActiveTableFilterDropdownPrev(null);
                                  }}
                                >
                                  Low to high {skuSortFieldPrev === 'inventory' && skuSortDirectionPrev === 'asc' && '✓'}
                                </div>

                                <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '6px 0' }} />

                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Filter Stock Status
                                </div>
                                {[
                                  { id: 'all', label: 'All Inventory' },
                                  { id: 'in_stock', label: 'In Stock (> 0)' },
                                  { id: 'out_of_stock', label: 'Out of Stock (= 0)' },
                                  { id: 'min_100', label: 'High Stock (> 100)' }
                                ].map(opt => (
                                  <div 
                                    key={opt.id}
                                    className="custom-select-option"
                                    style={{
                                      padding: '6px 12px',
                                      cursor: 'pointer',
                                      fontSize: '0.85rem',
                                      textAlign: 'left',
                                      color: skuInventoryStockFilterPrev === opt.id ? '#00f2c4' : 'var(--text-primary)',
                                      fontWeight: skuInventoryStockFilterPrev === opt.id ? '700' : 'normal',
                                      background: skuInventoryStockFilterPrev === opt.id ? 'rgba(0,242,196,0.15)' : 'transparent'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSkuInventoryStockFilterPrev(opt.id);
                                      setActiveTableFilterDropdownPrev(null);
                                    }}
                                  >
                                    {opt.label} {skuInventoryStockFilterPrev === opt.id && '✓'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedPrevSkuAnalysisData.length > 0 ? (
                          paginatedPrevSkuAnalysisData.map((item, idx) => (
                            <tr key={idx} style={getTierStyle(item.tier)}>
                              <td style={{ fontWeight: 600, color: '#ffffff' }}>{item.sku}</td>
                              <td style={{ fontWeight: 700, color: '#ffffff' }}>{formatNumber(item.units)}</td>
                              <td style={{ fontWeight: 600, color: item.returns > 0 ? '#ff8d72' : '#e2e8f0' }}>
                                {item.returns} ({item.returnPct.toFixed(0)}%)
                              </td>
                              <td style={{ color: '#ffffff', fontWeight: 600 }}>{formatCurrency(item.revenue)}</td>
                              <td style={{ color: '#ffffff' }}>{formatCurrency(item.revenue / item.units)}</td>
                              <td style={{ fontWeight: 600, color: (latestInventoryData.map[item.sku] || 0) > 0 ? '#00f2c4' : '#e2e8f0' }}>
                                {formatNumber(latestInventoryData.map[item.sku] || 0)}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
                              No products found matching your search or filters.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination controls */}
                  {prevSkuAnalysisData.length > 50 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        Showing {Math.min(prevSkuAnalysisData.length, (prevTopSellingPage - 1) * 50 + 1)} to {Math.min(prevSkuAnalysisData.length, prevTopSellingPage * 50)} of {prevSkuAnalysisData.length} products
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                          disabled={prevTopSellingPage === 1}
                          onClick={() => setPrevTopSellingPage(prev => Math.max(1, prev - 1))}
                          className="upload-btn"
                          style={{
                            padding: '0.4rem 1rem',
                            fontSize: '0.85rem',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            cursor: prevTopSellingPage === 1 ? 'not-allowed' : 'pointer',
                            opacity: prevTopSellingPage === 1 ? 0.5 : 1
                          }}
                        >
                          Previous
                        </button>
                        <button
                          disabled={prevTopSellingPage === totalPrevTopSellingPages}
                          onClick={() => setPrevTopSellingPage(prev => Math.min(totalPrevTopSellingPages, prev + 1))}
                          className="upload-btn"
                          style={{
                            padding: '0.4rem 1rem',
                            fontSize: '0.85rem',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            cursor: prevTopSellingPage === totalPrevTopSellingPages ? 'not-allowed' : 'pointer',
                            opacity: prevTopSellingPage === totalPrevTopSellingPages ? 0.5 : 1
                          }}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : activePage === 'reco' && canOperate ? (
          <div className="dashboard-content">
            <div className="card" style={{ marginBottom: '2rem', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <div style={{ padding: '0.75rem', background: 'rgba(186, 84, 245, 0.15)', borderRadius: '12px', color: 'var(--accent-color)' }}>
                  <RefreshCw size={32} />
                </div>
                <div>
                  <h2 style={{ color: 'var(--text-primary)', margin: 0, fontSize: '1.5rem', fontWeight: 600 }}>
                    Sales Reconciliation (Reco Section)
                  </h2>
                  <p style={{ color: 'var(--text-secondary)', margin: '0.25rem 0 0 0', fontSize: '0.95rem' }}>
                    Upload corrected sales data for a specific month. Deletes all old sales files for that month automatically.
                  </p>
                </div>
              </div>
            </div>

            <div className="dashboard-grid grid-split-12-08" style={{ gap: '2rem' }}>
              <div className="card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem' }}>
                  <h3 style={{ color: 'var(--text-primary)', margin: 0, fontSize: '1.2rem', fontWeight: 600 }}>
                    Reconciliation Configuration
                  </h3>
                  <button 
                    onClick={() => setValidationModal({
                      isOpen: true,
                      missingColumns: ['Size', 'Item Color', 'Selling Price', 'Channel'],
                      onConfirm: () => setValidationModal(prev => ({ ...prev, isOpen: false })),
                      onCancel: () => setValidationModal(prev => ({ ...prev, isOpen: false }))
                    })}
                    style={{
                      background: 'rgba(186, 84, 245, 0.1)',
                      border: '1px solid rgba(186, 84, 245, 0.2)',
                      borderRadius: '8px',
                      color: 'var(--accent-color)',
                      padding: '0.4rem 0.8rem',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      transition: 'all 0.2s ease'
                    }}
                  >
                    Preview Modal Design
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  <div style={{ display: 'flex', gap: '1rem' }}>
                    {/* Select Month */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Select Month to Reconcile</label>
                      <CustomSelect 
                        value={recoMonth} 
                        options={monthsList} 
                        onChange={(val) => {
                          setRecoMonth(val);
                          setRecoError('');
                          setRecoSuccess('');
                        }} 
                        placeholder="Select Month" 
                      />
                    </div>

                    {/* Select Year */}
                    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Select Year to Reconcile</label>
                      <CustomSelect 
                        value={recoYear} 
                        options={yearsList} 
                        onChange={(val) => {
                          setRecoYear(val);
                          setRecoError('');
                          setRecoSuccess('');
                        }} 
                        placeholder="Select Year" 
                      />
                    </div>
                  </div>

                  {/* Choose Excel File */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Upload Reconciled Excel File</label>
                    <div className="upload-btn-wrapper" style={{ width: '100%' }}>
                      <button className="upload-btn" style={{ width: '100%', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.5rem' }}>
                        <UploadCloud size={20} />
                        {recoFile ? recoFile.name : 'Choose Excel/CSV File'}
                      </button>
                      <input 
                        id="reco-file-input" 
                        type="file" 
                        accept=".xlsx, .xls, .csv" 
                        onChange={(e) => {
                          setRecoFile(e.target.files[0]);
                          setRecoError('');
                          setRecoSuccess('');
                        }}
                        disabled={isReconciling}
                      />
                    </div>
                  </div>
                </div>

                {/* Validation Warnings / Error Messages */}
                {recoError && (
                  <div style={{ padding: '0.75rem 1rem', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '8px', color: '#ef4444', fontSize: '0.9rem' }}>
                    {recoError}
                  </div>
                )}

                {/* Success Message */}
                {recoSuccess && (
                  <div style={{ padding: '0.75rem 1rem', background: 'rgba(0, 242, 196, 0.1)', border: '1px solid rgba(0, 242, 196, 0.2)', borderRadius: '8px', color: '#00f2c4', fontSize: '0.9rem' }}>
                    {recoSuccess}
                  </div>
                )}

                {/* Reconcile Button */}
                <button 
                  onClick={handleReconciliationUpload}
                  disabled={isReconciling || !recoFile || !recoMonth}
                  className="upload-btn" 
                  style={{ 
                    marginTop: '1rem', 
                    fontSize: '1.05rem', 
                    padding: '0.85rem 2rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    opacity: (isReconciling || !recoFile || !recoMonth) ? 0.5 : 1,
                    cursor: (isReconciling || !recoFile || !recoMonth) ? 'not-allowed' : 'pointer',
                    background: 'linear-gradient(135deg, #ef4444 0%, #ff8d72 100%)'
                  }}
                >
                  {isReconciling ? 'Performing Reconciliation...' : 'Upload & Reconcile'}
                </button>
              </div>

              <div className="card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                <h3 style={{ color: 'var(--text-primary)', margin: 0, fontSize: '1.2rem', fontWeight: 600, borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem' }}>
                  How Reconciliation Works
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <div style={{ color: '#ef4444', fontWeight: 'bold', fontSize: '1.1rem' }}>⚠</div>
                    <div>
                      <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Automated Old Data Deletion</strong>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                        The moment you click reconcile, the database locates all existing sales files for the selected month (e.g. 6-May, 12-14 May) and deletes them.
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <div style={{ color: '#00f2c4', fontWeight: 'bold', fontSize: '1.1rem' }}>✓</div>
                    <div>
                      <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Returns & Inventory Unaffected</strong>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                        Inventory files (`[INVENTORY]`) and Returns files (`[RETURN]`) are excluded from deletion and remain fully intact.
                      </span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <div style={{ color: '#ba54f5', fontWeight: 'bold', fontSize: '1.1rem' }}>⚡</div>
                    <div>
                      <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Split Chunk Upload</strong>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                        The new corrected sales spreadsheet is split into 1000-row chunks and uploaded to Supabase, marked as `[RECO] Reconciled Sales`.
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {backendFeatures.DYNO_V2_SAFE_RECO && (
              <Suspense fallback={<div className="card" style={{ padding: '2rem', color: '#c4b5fd' }}>Loading Safe Reconciliation Preview...</div>}>
                <SafeReconciliationPreview
                  preview={safeRecoPreview}
                  history={safeRecoHistoryList}
                  isActivating={isActivatingSafeReco}
                  isRollingBack={isRollingBackSafeReco}
                  onConfirmActivate={handleActivateSafeReco}
                  onCancelPreview={() => setSafeRecoPreview(null)}
                  onRollback={handleRollbackSafeReco}
                />
              </Suspense>
            )}
          </div>
        ) : activePage === 'inventory' ? (
          <div className="dashboard-content">
            <Suspense fallback={<div className="card" style={{ padding: '1.5rem', color: '#c4b5fd' }}>Loading Merchandising Intelligence...</div>}>
              <MerchandisingIntelligencePanel
                salesData={data || []}
                inventoryMap={latestInventoryData?.map || {}}
                liveDatesMap={skuLiveDatesMap || {}}
                drrRange={selectedDrrRange}
              />
            </Suspense>
            {/* Top Metrics Row */}
            <div style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '1rem',
              marginBottom: '2rem'
            }}>
              <div className="card metric-card" style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '1.5rem',
                textAlign: 'center',
                height: '140px',
                marginBottom: 0
              }}>
                <h3 style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>Total Tracked SKUs</h3>
                <div className="metric-value" style={{ fontSize: '2rem', fontWeight: 800, color: '#fff' }}>
                  {inventoryDrrData.length}
                </div>
              </div>

              <div className="card metric-card" style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '1.5rem',
                textAlign: 'center',
                height: '140px',
                marginBottom: 0
              }}>
                <h3 style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>New Launches (≤ 90 Days)</h3>
                <div className="metric-value" style={{ fontSize: '2rem', fontWeight: 800, color: '#fff' }}>
                  {inventoryDrrData.filter(item => item.isNewLaunch).length}
                </div>
              </div>

              <div className="card metric-card" style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '1.5rem',
                textAlign: 'center',
                height: '140px',
                marginBottom: 0
              }}>
                <h3 style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>Active PO Alarms</h3>
                <div className="metric-value" style={{ fontSize: '2rem', fontWeight: 800, color: '#fff' }}>
                  {inventoryDrrData.filter(item => item.poRecommendation > 0).length}
                </div>
              </div>

              <div className="card metric-card" style={{
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                alignItems: 'center',
                padding: '1.5rem',
                textAlign: 'center',
                height: '140px',
                marginBottom: 0
              }}>
                <h3 style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>Avg DRR (New Launches)</h3>
                <div className="metric-value" style={{ fontSize: '2rem', fontWeight: 800, color: '#fff' }}>
                  {(() => {
                    const newLaunches = inventoryDrrData.filter(item => item.isNewLaunch);
                    if (newLaunches.length === 0) return '0.00';
                    const sum = newLaunches.reduce((acc, curr) => acc + curr.drr, 0);
                    return (sum / newLaunches.length).toFixed(2);
                  })()}
                </div>
              </div>
            </div>

            {/* Inventory List Card */}
            <div className="card" style={{ padding: '2rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1.5rem', marginBottom: '2rem' }}>
                <div>
                  <h3 style={{ color: 'var(--text-primary)', margin: 0, fontSize: '1.3rem', fontWeight: 600 }}>
                    Product Daily Run Rate (DRR) & PO Planning
                  </h3>
                  <p style={{ color: 'var(--text-secondary)', margin: '0.25rem 0 0 0', fontSize: '0.85rem' }}>
                    Calculated from sales records relative to the present date
                  </p>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>Calculate DRR Range:</span>
                  <div className="custom-select-wrapper" ref={drrDropdownRef} style={{ minWidth: '160px' }}>
                    <div 
                      className={`custom-select-trigger ${isRangeDropdownOpen ? 'open' : ''}`}
                      onClick={() => setIsRangeDropdownOpen(!isRangeDropdownOpen)}
                    >
                      <span>Past {selectedDrrRange} Days</span>
                      <ChevronDown size={16} />
                    </div>
                    {isRangeDropdownOpen && (
                      <div className="custom-select-options" style={{ zIndex: 100 }}>
                        {[5, 15, 30, 45, 60, 90].map(val => (
                          <div 
                            key={val}
                            className={`custom-select-option ${selectedDrrRange === val ? 'selected' : ''}`}
                            onClick={() => {
                              setSelectedDrrRange(val);
                              setIsRangeDropdownOpen(false);
                            }}
                          >
                            Past {val} Days
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Controls bar (Tabs & Search) */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.5rem', background: 'rgba(255,255,255,0.02)', padding: '0.5rem', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.04)' }}>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button 
                    onClick={() => setInventoryTab('all')}
                    className={`toggle-btn ${inventoryTab === 'all' ? 'active' : ''}`}
                    style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
                  >
                    All Tracked SKUs ({inventoryDrrData.length})
                  </button>
                  <button 
                    onClick={() => setInventoryTab('alerts')}
                    className={`toggle-btn ${inventoryTab === 'alerts' ? 'active' : ''}`}
                    style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
                  >
                    Active PO Alarms ({inventoryDrrData.filter(i => i.poRecommendation > 0).length})
                  </button>
                  <button 
                    onClick={() => setInventoryTab('new_launches')}
                    className={`toggle-btn ${inventoryTab === 'new_launches' ? 'active' : ''}`}
                    style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
                  >
                    New Launches (≤ 90d) ({inventoryDrrData.filter(i => i.isNewLaunch).length})
                  </button>
                </div>

                <div className="search-bar" style={{ maxWidth: '300px', width: '100%', margin: 0 }}>
                  <Search size={18} />
                  <input 
                    type="text" 
                    placeholder="Search SKU / Item Color..." 
                    value={inventorySearch}
                    onChange={(e) => setInventorySearch(e.target.value)}
                  />
                  {inventorySearch && <X size={18} style={{ cursor: 'pointer' }} onClick={() => setInventorySearch('')} />}
                </div>
              </div>

              {/* Sync warning banner */}
              {downloadProgress.active && (
                <div style={{
                  background: 'rgba(255, 193, 7, 0.1)',
                  border: '1px solid rgba(255, 193, 7, 0.25)',
                  borderRadius: '8px',
                  padding: '0.75rem 1rem',
                  marginBottom: '1rem',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  fontSize: '0.85rem',
                  color: '#ffe082'
                }}>
                  <span style={{ fontSize: "1.1rem" }}>⏳</span>
                  <div>
                    <strong>Syncing sales history...</strong> Calculations are updating in real-time as background data files download ({downloadProgress.current} of {downloadProgress.total} batches loaded).
                  </div>
                </div>
              )}

              {/* Data Table */}
              <div className="table-responsive">
                <table className="raw-files-table">
                  <thead>
                    <tr>
                      {renderSortHeader('sku', 'SKU / Item Color', true)}
                      {renderSortHeader('launchDate', 'Live Date')}
                      {renderSortHeader('ageDays', 'Age (Days Live)')}
                      {renderSortHeader('unitsSold', `Units Sold (${selectedDrrRange}D)`)}
                      {renderSortHeader('inventoryQty', 'Current Inventory')}
                      {renderSortHeader('drr', 'DRR')}
                      {renderSortHeader('poRecommendation', 'PO Recommendation')}
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedInventory.length === 0 ? (
                      <tr>
                        <td colSpan="7" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary)' }}>
                          No products found matching the criteria.
                        </td>
                      </tr>
                    ) : (
                      paginatedInventory.map((item) => {
                        return (
                          <tr key={item.sku}>
                            <td style={{ fontWeight: 600, color: '#fff' }}>{item.sku}</td>
                            <td>
                              {item.launchDate ? (
                                new Date(item.launchDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
                              ) : (
                                <span style={{ color: 'rgba(255,255,255,0.3)', fontSize: '0.85rem' }}>Not Uploaded</span>
                              )}
                            </td>
                            <td>
                              {item.ageDays !== null ? (
                                item.isNewLaunch ? (
                                  <span style={{ 
                                    background: 'rgba(186, 84, 245, 0.1)', 
                                    color: '#ba54f5', 
                                    padding: '0.2rem 0.6rem', 
                                    borderRadius: '6px', 
                                    fontSize: '0.8rem', 
                                    fontWeight: 700,
                                    border: '1px solid rgba(186, 84, 245, 0.2)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem'
                                  }}>
                                    New Launch ({item.ageDays}d)
                                  </span>
                                ) : (
                                  <span>{item.ageDays} days</span>
                                )
                              ) : (
                                <span style={{ color: 'rgba(255,255,255,0.3)' }}>-</span>
                              )}
                            </td>
                            <td style={{ fontWeight: 600 }}>{item.unitsSold}</td>
                            <td style={{ fontWeight: 600 }}>{item.inventoryQty}</td>
                            <td style={{ fontWeight: 700, color: 'var(--accent-color)' }}>{item.drr.toFixed(2)}</td>
                            <td>
                              {item.poRecommendation > 0 ? (
                                <button 
                                  onClick={canOperate ? () => setActivePoItem(item) : undefined}
                                  title={canOperate ? 'Click to raise PO email' : 'Read-only PO recommendation'}
                                  style={{
                                    background: item.alertLevel === 'danger' ? 'rgba(186, 84, 245, 0.15)' :
                                                item.alertLevel === 'red' ? 'rgba(244, 67, 54, 0.15)' :
                                                item.alertLevel === 'orange' ? 'rgba(255, 152, 0, 0.15)' :
                                                'rgba(255, 193, 7, 0.15)',
                                    color: item.alertLevel === 'danger' ? '#ba54f5' :
                                           item.alertLevel === 'red' ? '#e57373' :
                                           item.alertLevel === 'orange' ? '#ffb74d' :
                                           '#ffd54f',
                                    border: item.alertLevel === 'danger' ? '1px solid rgba(186, 84, 245, 0.3)' :
                                            item.alertLevel === 'red' ? '1px solid rgba(244, 67, 54, 0.3)' :
                                            item.alertLevel === 'orange' ? '1px solid rgba(255, 152, 0, 0.3)' :
                                            '1px solid rgba(255, 193, 7, 0.3)',
                                    padding: '0.35rem 0.75rem',
                                    borderRadius: '20px',
                                    fontSize: '0.8rem',
                                    fontWeight: 700,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    cursor: canOperate ? 'pointer' : 'default',
                                    boxShadow: item.alertLevel === 'danger' ? '0 0 10px rgba(186, 84, 245, 0.1)' : 'none',
                                    transition: 'all 0.2s ease',
                                    outline: 'none'
                                  }}
                                  onMouseEnter={(e) => {
                                    e.currentTarget.style.transform = 'scale(1.05)';
                                    e.currentTarget.style.filter = 'brightness(1.1)';
                                  }}
                                  onMouseLeave={(e) => {
                                    e.currentTarget.style.transform = 'scale(1)';
                                    e.currentTarget.style.filter = 'brightness(1)';
                                  }}
                                >
                                  🚨 {item.alarmMessage}
                                </button>
                              ) : (
                                <span style={{
                                  background: 'rgba(76, 175, 80, 0.1)',
                                  color: '#81c784',
                                  border: '1px solid rgba(76, 175, 80, 0.2)',
                                  padding: '0.35rem 0.75rem',
                                  borderRadius: '20px',
                                  fontSize: '0.8rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center'
                                }}>
                                  ✓ Normal / No PO
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination controls */}
              {sortedInventory.length > 50 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                  <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                    Showing {Math.min(sortedInventory.length, (inventoryPage - 1) * 50 + 1)} to {Math.min(sortedInventory.length, inventoryPage * 50)} of {sortedInventory.length} products
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button
                      disabled={inventoryPage === 1}
                      onClick={() => setInventoryPage(prev => Math.max(1, prev - 1))}
                      className="upload-btn"
                      style={{
                        padding: '0.4rem 1rem',
                        fontSize: '0.85rem',
                        background: 'rgba(255,255,255,0.05)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        cursor: inventoryPage === 1 ? 'not-allowed' : 'pointer',
                        opacity: inventoryPage === 1 ? 0.5 : 1
                      }}
                    >
                      Previous
                    </button>
                    <button
                      disabled={inventoryPage === totalInventoryPages}
                      onClick={() => setInventoryPage(prev => Math.min(totalInventoryPages, prev + 1))}
                      className="upload-btn"
                      style={{
                        padding: '0.4rem 1rem',
                        fontSize: '0.85rem',
                        background: 'rgba(255,255,255,0.05)',
                        border: '1px solid rgba(255,255,255,0.1)',
                        cursor: inventoryPage === totalInventoryPages ? 'not-allowed' : 'pointer',
                        opacity: inventoryPage === totalInventoryPages ? 0.5 : 1
                      }}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* PO Mail Confirmation Modal (Admin & Editor) */}
            {canOperate && activePoItem && (
              <div style={{
                position: 'fixed',
                top: 0,
                left: 0,
                width: '100%',
                height: '100%',
                background: 'rgba(0, 0, 0, 0.7)',
                backdropFilter: 'blur(8px)',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                zIndex: 9999
              }}>
                <div className="card" style={{
                  width: '90%',
                  maxWidth: '550px',
                  padding: '2rem',
                  background: 'rgba(30, 30, 47, 0.95)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  borderRadius: '16px',
                  boxShadow: '0 8px 32px 0 rgba(0, 0, 0, 0.4)'
                }}>
                  <h3 style={{ color: '#fff', margin: '0 0 1rem 0', fontSize: '1.25rem', fontWeight: 600 }}>
                    Confirm PO Mail Details
                  </h3>

                  {emailSuccess && (
                    <div style={{
                      background: 'rgba(76, 175, 80, 0.15)',
                      border: '1px solid rgba(76, 175, 80, 0.3)',
                      color: '#81c784',
                      padding: '0.75rem 1rem',
                      borderRadius: '8px',
                      marginBottom: '1rem',
                      fontSize: '0.9rem',
                      fontWeight: 600
                    }}>
                      ✓ {emailSuccess}
                    </div>
                  )}

                  {emailError && (
                    <div style={{
                      background: 'rgba(244, 67, 54, 0.15)',
                      border: '1px solid rgba(244, 67, 54, 0.3)',
                      color: '#e57373',
                      padding: '0.75rem 1rem',
                      borderRadius: '8px',
                      marginBottom: '1rem',
                      fontSize: '0.85rem',
                      whiteSpace: 'pre-wrap'
                    }}>
                      ⚠ {emailError}
                    </div>
                  )}
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', background: 'rgba(255,255,255,0.03)', padding: '1rem', borderRadius: '8px', fontSize: '0.85rem' }}>
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }}>SKU:</span>
                        <strong style={{ display: 'block', color: '#fff', fontSize: '0.9rem' }}>{activePoItem.sku}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }}>Recommended PO:</span>
                        <strong style={{ display: 'block', color: 'var(--accent-color)', fontSize: '0.9rem' }}>{activePoItem.poRecommendation} Qty</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }}>Units Sold ({selectedDrrRange}D):</span>
                        <strong style={{ display: 'block', color: '#fff' }}>{activePoItem.unitsSold} units</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--text-secondary)' }}>Current Inventory:</span>
                        <strong style={{ display: 'block', color: '#fff' }}>{activePoItem.inventoryQty} units</strong>
                      </div>
                    </div>

                    <div>
                      <label style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>Recipient Email:</label>
                      <input 
                        type="email" 
                        disabled={isSendingEmail || !!emailSuccess}
                        value={poMailRecipient}
                        onChange={(e) => setPoMailRecipient(e.target.value)}
                        style={{
                          width: '100%',
                          background: 'rgba(255,255,255,0.05)',
                          border: '1px solid rgba(255,255,255,0.1)',
                          borderRadius: '8px',
                          padding: '0.6rem 0.85rem',
                          color: '#fff',
                          outline: 'none',
                          fontSize: '0.9rem',
                          opacity: (isSendingEmail || emailSuccess) ? 0.6 : 1
                        }}
                        placeholder="Enter recipient email..."
                      />
                    </div>

                    <div>
                      <label style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>Subject:</label>
                      <input 
                        type="text" 
                        disabled={isSendingEmail || !!emailSuccess}
                        value={poMailSubject}
                        onChange={(e) => setPoMailSubject(e.target.value)}
                        style={{
                          width: '100%',
                          background: 'rgba(255,255,255,0.05)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          borderRadius: '8px',
                          padding: '0.6rem 0.85rem',
                          color: '#fff',
                          outline: 'none',
                          fontSize: '0.9rem',
                          opacity: (isSendingEmail || emailSuccess) ? 0.6 : 1
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>Email Message Draft:</label>
                      <textarea 
                        disabled={isSendingEmail || !!emailSuccess}
                        value={poMailBody}
                        onChange={(e) => setPoMailBody(e.target.value)}
                        rows="8"
                        style={{
                          width: '100%',
                          background: 'rgba(255,255,255,0.05)',
                          border: '1px solid rgba(255, 255, 255, 0.1)',
                          borderRadius: '8px',
                          padding: '0.6rem 0.85rem',
                          color: '#fff',
                          outline: 'none',
                          fontSize: '0.85rem',
                          fontFamily: 'inherit',
                          resize: 'vertical',
                          opacity: (isSendingEmail || emailSuccess) ? 0.6 : 1
                        }}
                      />
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
                    <button 
                      disabled={isSendingEmail}
                      onClick={() => setActivePoItem(null)}
                      className="toggle-btn"
                      style={{
                        padding: '0.6rem 1.5rem',
                        background: 'transparent',
                        border: '1px solid rgba(255,255,255,0.1)',
                        color: 'var(--text-secondary)',
                        cursor: isSendingEmail ? 'not-allowed' : 'pointer'
                      }}
                    >
                      Cancel
                    </button>
                    <button 
                      disabled={isSendingEmail || !!emailSuccess}
                      onClick={handleSendPoEmail}
                      className="toggle-btn active"
                      style={{
                        padding: '0.6rem 1.5rem',
                        background: 'linear-gradient(135deg, #ba54f5 0%, #ff8d72 100%)',
                        border: 'none',
                        color: '#fff',
                        fontWeight: 600,
                        cursor: (isSendingEmail || emailSuccess) ? 'not-allowed' : 'pointer',
                        opacity: (isSendingEmail || emailSuccess) ? 0.6 : 1
                      }}
                    >
                      {isSendingEmail ? 'Sending Email...' : 'Confirm & Send Email'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : !data.length ? (
          <div className="empty-state">
            <FileText size={64} />
            <h2>No Data Available</h2>
            <p>
              {canOperate 
                ? "Please go to the Raw Files section to upload your first sales report."
                : "No data has been uploaded yet. Please contact an Administrator."}
            </p>
            {canOperate && (
              <button className="upload-btn" style={{ marginTop: '1rem' }} onClick={() => setActivePage('raw_files')}>
                Go to Raw Files
              </button>
            )}
          </div>
        ) : (
          <div className="dashboard-content">
            
            {/* Top Insight & Quick Action Controls */}
            {activePage !== 'raw_files' && activePage !== 'intelli_report' && activePage !== 'previous_years' && (
              <div className="insight-toggle-container">
                {/* Left spacer for centered balance */}
                <div className="toggle-left-spacer" />

                {/* Center Hero: Today Quick Filter */}
                <div className="today-center-wrapper">
                  {activePage !== 'goals' && activePage !== 'finance' && (() => {
                    const { currentMonth, formattedToday, currentFY } = getTodayInfo();
                    const isTodayActive = selectedMonth.length === 1 && selectedMonth[0] === currentMonth && selectedDate === formattedToday && selectedFY === currentFY;
                    return (
                      <button
                        type="button"
                        id="today-quick-filter-btn"
                        className={`today-btn ${isTodayActive ? 'active' : ''}`}
                        onClick={handleSelectToday}
                        title={isTodayActive ? "Click to reset and Show All data" : "Quick Filter: Jump to today's live orders"}
                      >
                        <span>Today</span>
                        {isTodayActive && (
                          <span className="today-show-all-badge"><span>Show All</span></span>
                        )}
                      </button>
                    );
                  })()}
                </div>

                {/* Right Toggles: Revenue & Unit Insights */}
                <div className="toggle-right-wrapper">
                  {(activePage === 'dashboard' || activePage === 'trends') && (
                    <div className="toggle-group">
                      <button 
                        type="button"
                        className={`toggle-btn ${insightType === 'revenue' ? 'active' : ''}`}
                        onClick={() => setInsightType('revenue')}
                      >
                        Revenue Insights
                      </button>
                      <button 
                        type="button"
                        className={`toggle-btn ${insightType === 'units' ? 'active' : ''}`}
                        onClick={() => setInsightType('units')}
                      >
                        Unit Insights
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Global Filters */}
            {activePage !== 'raw_files' && activePage !== 'intelli_report' && activePage !== 'previous_years' && (
              <div className="filters-container">
                {activePage !== 'goals' && (
                    <CustomSelect 
                      value={selectedFY} 
                    options={['2026']} 
                    onChange={(val) => {
                      setSelectedFY(val);
                      setSelectedMonth([]);
                      setSelectedDate('All');
                      setStartDate('');
                      setEndDate('');
                    }} 
                    placeholder="Select Year" 
                  />
                )}
                <CustomMultiSelect 
                  values={selectedMonth} 
                  options={activePage === 'goals' ? goalsMonths : filterOptions.months} 
                  onChange={(val) => {
                    setSelectedMonth(val);
                    setSelectedDate('All'); // Reset date filter
                    setStartDate('');
                    setEndDate('');
                  }} 
                  placeholder="All Months" 
                />
                
                {activePage !== 'goals' && activePage !== 'finance' && (
                  <CustomSelect 
                    value={selectedDate} 
                    options={filterOptions.dates} 
                    onChange={(val) => {
                      setSelectedDate(val);
                      setStartDate('');
                      setEndDate('');
                    }} 
                    placeholder="All Dates" 
                  />
                )}

                {activePage !== 'goals' && activePage !== 'finance' && activePage !== 'product_level' && (
                  <CustomSelect value={selectedDivision} options={filterOptions.divisions} onChange={setSelectedDivision} placeholder="All Divisions" />
                )}
                
                {activePage !== 'insights' && activePage !== 'goals' && (
                  <>
                    <CustomMultiSelect values={selectedChannels} options={filterOptions.channels} onChange={setSelectedChannels} placeholder="All Channels" />
                    {activePage !== 'product_level' && activePage !== 'finance' && (
                      <>
                        <CustomMultiSelect values={selectedCategories} options={filterOptions.categories} onChange={setSelectedCategories} placeholder="All Categories" />
                        <CustomMultiSelect values={selectedGenders} options={['Boys', 'Girls', 'Unisex']} onChange={setSelectedGenders} placeholder="All Genders" />
                      </>
                    )}
                  </>
                )}

                {/* Date-Range Filter Group & Download Excel Report Button moved to end, immediately after All Genders */}
                {activePage !== 'goals' && activePage !== 'finance' && (
                  <>
                    {/* Date-Range Filter Group */}
                    <div className="date-range-filter-group" title="Select custom Date Range (Start Date to End Date)">
                      <Calendar size={15} color="var(--accent-color)" />
                      <input 
                        type="date"
                        aria-label="Start Date"
                        value={startDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setStartDate(val);
                          if (selectedDate !== 'All') setSelectedDate('All');
                          if (selectedMonth.length > 0) setSelectedMonth([]);
                          setExportError('');
                        }}
                        className="dashboard-date-input"
                        title="Start Date"
                      />
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>to</span>
                      <input 
                        type="date"
                        aria-label="End Date"
                        value={endDate}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEndDate(val);
                          if (selectedDate !== 'All') setSelectedDate('All');
                          if (selectedMonth.length > 0) setSelectedMonth([]);
                          setExportError('');
                        }}
                        className="dashboard-date-input"
                        title="End Date"
                      />
                      {(startDate || endDate) && (
                        <button 
                          type="button"
                          onClick={() => { setStartDate(''); setEndDate(''); }}
                          style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '2px' }}
                          title="Clear Custom Date Range"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {/* Download Excel Report Button (requires Get Report authorization) */}
                    {hasSectionAccess('intelli_report') && (
                      <button
                        type="button"
                        id="download-excel-report-btn"
                        className="download-excel-report-btn"
                        onClick={handleDownloadExcelReport}
                        disabled={isExportingExcel}
                        title="Download complete, professionally formatted multi-sheet Excel sales report"
                      >
                        <FileSpreadsheet size={16} />
                        <span>{isExportingExcel ? 'Exporting Report...' : 'Download Excel Report'}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Export Notification / Error Banners */}
            {exportError && (
              <div className="export-banner error-banner">
                <span>{exportError}</span>
                <button type="button" onClick={() => setExportError('')} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer' }}><X size={14} /></button>
              </div>
            )}
            {exportSuccess && (
              <div className="export-banner success-banner">
                <span>✓ {exportSuccess}</span>
                <button type="button" onClick={() => setExportSuccess('')} style={{ background: 'transparent', border: 'none', color: '#10b981', cursor: 'pointer' }}><X size={14} /></button>
              </div>
            )}

            {/* Progress Bar Indicator */}
            {downloadProgress.active && (
              <div style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)', borderRadius: 'var(--radius-sm)', padding: '1rem', marginBottom: '2rem', display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <Activity size={20} className="pulsing-logo" style={{ marginBottom: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                    <span>Syncing historical records...</span>
                    <span>{downloadProgress.current} / {downloadProgress.total} batches</span>
                  </div>
                  <div style={{ height: '6px', background: 'rgba(255,255,255,0.1)', borderRadius: '3px', overflow: 'hidden' }}>
                    <div style={{ height: '100%', width: `${(downloadProgress.current / downloadProgress.total) * 100}%`, background: 'var(--accent-color)', transition: 'width 0.3s ease' }}></div>
                  </div>
                </div>
              </div>
            )}

            {activePage === 'performance_intelligence' && (
              <Suspense fallback={<div className="card" style={{ padding: '1.5rem', color: '#c4b5fd' }}>Loading Performance Intelligence Decision Cockpit...</div>}>
                <PerformanceIntelligenceSection
                  salesData={filteredData}
                  allSalesData={nonDateFilteredSalesData}
                  returnData={filteredReturnData}
                  cancellationData={filteredCancellationData}
                  fy25SalesData={nonDateFilteredFy25Data}
                  goals={GOALS}
                  referenceDate={executiveReferenceDate}
                  selectedPeriodLabel={selectedPeriodLabel}
                />
              </Suspense>
            )}

            {activePage === 'insights' && topInsights && (
              <>
                <Suspense fallback={<div className="card" style={{ padding: '1.5rem', color: '#c4b5fd' }}>Loading Growth Intelligence...</div>}>
                  <GrowthIntelligencePanel
                  salesData={filteredData}
                  allSalesData={nonDateFilteredSalesData}
                  returnData={filteredReturnData}
                  cancellationData={filteredCancellationData}
                  fy25SalesData={nonDateFilteredFy25Data}
                  referenceDate={executiveReferenceDate}
                  selectedPeriodLabel={selectedPeriodLabel}
                />
                </Suspense>
                <div className="chart-grid">
                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem', textTransform: 'uppercase' }}>
                      <Star size={18} color="var(--accent-color)" /> Top 5 Categories
                    </h3>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem' }}>
                    {topInsights.topCategories.map((item, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '0.5rem', borderBottom: idx < 4 ? '1px solid var(--card-border)' : 'none' }}>
                        <span style={{ fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '65%' }} title={item.name}>{idx + 1}. {item.name}</span>
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{formatNumber(item.units)} units</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem', textTransform: 'uppercase' }}>
                      <ShoppingBag size={18} color="var(--accent-color)" /> Top 5 Products (Units)
                    </h3>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem' }}>
                    {topInsights.topSkusByUnits.map((item, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '0.5rem', borderBottom: idx < 4 ? '1px solid var(--card-border)' : 'none' }}>
                        <span style={{ fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '65%' }} title={item.name}>{idx + 1}. {item.name}</span>
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>{formatNumber(item.units)} units</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem', textTransform: 'uppercase' }}>
                      <DollarSign size={18} color="var(--accent-color)" /> Top 5 Products (Revenue)
                    </h3>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem' }}>
                    {topInsights.topSkusByRevenue.map((item, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '0.5rem', borderBottom: idx < 4 ? '1px solid var(--card-border)' : 'none' }}>
                        <span style={{ fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '65%' }} title={item.name}>{idx + 1}. {item.name}</span>
                        <span style={{ color: 'var(--accent-color)', fontSize: '0.85rem', fontWeight: 600 }}>{formatCurrency(item.revenue)}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="card">
                  <div className="card-header">
                    <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '1rem', textTransform: 'uppercase' }}>
                      <TrendingUp size={18} color="var(--accent-color)" /> Top 5 Products (ASP)
                    </h3>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginTop: '1rem' }}>
                    {topInsights.topSkusByASP.map((item, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingBottom: '0.5rem', borderBottom: idx < 4 ? '1px solid var(--card-border)' : 'none' }}>
                        <span style={{ fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '65%' }} title={item.name}>{idx + 1}. {item.name}</span>
                        <span style={{ color: '#10b981', fontSize: '0.85rem', fontWeight: 600 }}>{formatCurrency(item.asp)} / unit</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              </>
            )}

            {activePage === 'product_level' && (
              <div className="product-search-section">
                <Suspense fallback={<div className="card" style={{ padding: '1.5rem', color: '#c4b5fd' }}>Loading Product 360°...</div>}>
                  <Product360Panel
                    salesData={filteredData}
                    returnData={filteredReturnData}
                    inventoryMap={latestInventoryData.map}
                    liveDatesMap={skuLiveDatesMap}
                    drrRange={selectedDrrRange}
                  />
                </Suspense>
                <div className="card" style={{ marginBottom: '2rem' }}>
                  <div className="card-header">
                    <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Search size={20} color="var(--accent-color)" />
                      Search Product
                    </h3>
                  </div>
                  <div className="search-box-container">
                    <input 
                      type="text" 
                      className="auth-input" 
                      style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)' }}
                      placeholder="Search Product"
                      value={productSearch}
                      onChange={(e) => {
                        setProductSearch(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && productSearch.trim()) {
                          // Try exact match first, then case-insensitive, then partial
                          const exactMatch = productList.find(p => p === productSearch);
                          const caseMatch = productList.find(p => p.toLowerCase() === productSearch.toLowerCase());
                          const partialMatch = productList.find(p => p.toLowerCase().includes(productSearch.toLowerCase()));
                          
                          const match = exactMatch || caseMatch || partialMatch;
                          if (match) {
                            setSelectedProduct(match);
                            setProductSearch(match);
                          }
                        }
                      }}
                    />
                    {productSearch && !selectedProduct && (
                      <div className="search-suggestions">
                        {productList
                          .filter(p => p.toLowerCase().includes(productSearch.toLowerCase()))
                          .slice(0, 15)
                          .map(p => (
                            <div 
                              key={p} 
                              className="suggestion-item"
                              onClick={() => {
                                setSelectedProduct(p);
                                setProductSearch(p);
                              }}
                            >
                              <Search size={14} style={{ opacity: 0.5 }} />
                              {p}
                            </div>
                          ))}
                        {productList.filter(p => p.toLowerCase().includes(productSearch.toLowerCase())).length === 0 && (
                          <div className="suggestion-item" style={{ color: 'var(--text-secondary)', cursor: 'default' }}>
                            No products found matching "{productSearch}"
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {selectedProduct && productSizeData && (
                  <div className="card" style={{ position: 'relative' }}>
                    <button 
                      onClick={() => { setSelectedProduct(null); setProductSearch(''); }}
                      style={{ 
                        position: 'absolute', 
                        top: '1.5rem', 
                        left: '1.5rem', 
                        background: 'rgba(255,255,255,0.05)', 
                        border: 'none', 
                        color: 'var(--text-secondary)',
                        borderRadius: '50%',
                        width: '32px',
                        height: '32px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        zIndex: 10
                      }}
                      title="Clear Selection"
                    >
                      <X size={18} />
                    </button>

                    <div className="card-header" style={{ textAlign: 'center', paddingLeft: '3rem' }}>
                      <h3 className="card-title">Size Wise Performance: {selectedProduct}</h3>
                      <div style={{ display: 'flex', justifyContent: 'center', gap: '2rem', marginTop: '1rem' }}>
                        <div style={{ background: 'rgba(99, 102, 241, 0.1)', padding: '0.5rem 1.5rem', borderRadius: 'var(--radius-sm)' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Total Units: </span>
                          <span style={{ fontWeight: 700, color: 'var(--accent-color)' }}>{formatNumber(productSizeData.totalUnits)}</span>
                        </div>
                        <div style={{ background: 'rgba(16, 185, 129, 0.1)', padding: '0.5rem 1.5rem', borderRadius: 'var(--radius-sm)' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Top Size: </span>
                          <span style={{ fontWeight: 700, color: '#10b981' }}>{productSizeData.topSize}</span>
                        </div>
                      </div>
                    </div>
                    <div style={{ height: '400px', marginTop: '2rem' }}>
                      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <BarChart data={productSizeData.sizes} layout="vertical" margin={{ left: 40, right: 40 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                          <XAxis type="number" hide />
                          <YAxis 
                            dataKey="size" 
                            type="category" 
                            stroke="var(--text-secondary)" 
                            fontSize={12}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip 
                            content={<CustomTooltip />} 
                            cursor={false} 
                          />
                          <Bar 
                            dataKey="revenue" 
                            radius={[0, 4, 4, 0]} 
                            barSize={25}
                            activeBar={{ 
                              stroke: 'var(--accent-color)', 
                              strokeWidth: 2,
                              fillOpacity: 0.8
                            }}
                          >
                            {productSizeData.sizes.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div style={{ marginTop: '1rem', padding: '1rem', background: 'rgba(255,255,255,0.02)', borderRadius: 'var(--radius-sm)' }}>
                       <div className="dashboard-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem' }}>
                         {productSizeData.sizes.slice(0, 6).map((item, idx) => (
                           <div key={idx} style={{ textAlign: 'center' }}>
                             <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>Size {item.size}</div>
                             <div style={{ fontWeight: 700, fontSize: '1.1rem', margin: '4px 0' }}>{formatCurrency(item.revenue)}</div>
                             <div style={{ color: 'var(--accent-color)', fontSize: '0.85rem' }}>{item.units} Units</div>
                           </div>
                         ))}
                       </div>
                    </div>
                  </div>
                )}

                {/* Product Returns Search Section */}
                <div className="card" style={{ marginBottom: '2rem', marginTop: '2rem' }}>
                  <div className="card-header">
                    <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Search size={20} color="var(--accent-color)" />
                      Search Product (Returns)
                    </h3>
                  </div>
                  <div className="search-box-container">
                    <input 
                      type="text" 
                      className="auth-input" 
                      style={{ background: 'var(--card-bg)', border: '1px solid var(--card-border)' }}
                      placeholder="Search Product for Returns"
                      value={productSearchReturn}
                      onChange={(e) => {
                        setProductSearchReturn(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && productSearchReturn.trim()) {
                          const exactMatch = productList.find(p => p === productSearchReturn);
                          const caseMatch = productList.find(p => p.toLowerCase() === productSearchReturn.toLowerCase());
                          const partialMatch = productList.find(p => p.toLowerCase().includes(productSearchReturn.toLowerCase()));
                          
                          const match = exactMatch || caseMatch || partialMatch;
                          if (match) {
                            setSelectedProductReturn(match);
                            setProductSearchReturn(match);
                          }
                        }
                      }}
                    />
                    {productSearchReturn && !selectedProductReturn && (
                      <div className="search-suggestions">
                        {productList
                          .filter(p => p.toLowerCase().includes(productSearchReturn.toLowerCase()))
                          .slice(0, 15)
                          .map(p => (
                            <div 
                              key={p} 
                              className="suggestion-item"
                              onClick={() => {
                                setSelectedProductReturn(p);
                                setProductSearchReturn(p);
                              }}
                            >
                              <Search size={14} style={{ opacity: 0.5 }} />
                              {p}
                            </div>
                          ))}
                        {productList.filter(p => p.toLowerCase().includes(productSearchReturn.toLowerCase())).length === 0 && (
                          <div className="suggestion-item" style={{ color: 'var(--text-secondary)', cursor: 'default' }}>
                            No products found matching "{productSearchReturn}"
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {selectedProductReturn && productChannelReturnData && (
                  <div className="card" style={{ position: 'relative', marginBottom: '2rem' }}>
                    <button 
                      onClick={() => { setSelectedProductReturn(null); setProductSearchReturn(''); }}
                      style={{ 
                        position: 'absolute', 
                        top: '1.5rem', 
                        left: '1.5rem', 
                        background: 'rgba(255,255,255,0.05)', 
                        border: 'none', 
                        color: 'var(--text-secondary)',
                        borderRadius: '50%',
                        width: '32px',
                        height: '32px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        zIndex: 10
                      }}
                      title="Clear Selection"
                    >
                      <X size={18} />
                    </button>

                    <div className="card-header" style={{ textAlign: 'center', paddingLeft: '3rem' }}>
                      <h3 className="card-title">Channel Wise Performance (Returns): {selectedProductReturn}</h3>
                      <div style={{ display: 'flex', justifyContent: 'center', gap: '2rem', marginTop: '1rem' }}>
                        <div style={{ background: 'rgba(99, 102, 241, 0.1)', padding: '0.5rem 1.5rem', borderRadius: 'var(--radius-sm)' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Total Units: </span>
                          <span style={{ fontWeight: 700, color: 'var(--accent-color)' }}>{formatNumber(productChannelReturnData.totalUnits)}</span>
                        </div>
                        <div style={{ background: 'rgba(239, 68, 68, 0.1)', padding: '0.5rem 1.5rem', borderRadius: 'var(--radius-sm)' }}>
                          <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Return %: </span>
                          <span style={{ fontWeight: 700, color: '#ff8d72' }}>{productChannelReturnData.overallReturnPct.toFixed(0)}%</span>
                        </div>
                      </div>
                    </div>
                    <div style={{ height: '400px', marginTop: '2rem' }}>
                      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                        <BarChart data={productChannelReturnData.channels} layout="vertical" margin={{ left: 40, right: 40 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                          <XAxis type="number" hide />
                          <YAxis 
                            dataKey="channel" 
                            type="category" 
                            stroke="var(--text-secondary)" 
                            fontSize={12}
                            tickLine={false}
                            axisLine={false}
                            width={120}
                          />
                          <Tooltip 
                            content={<ReturnsCustomTooltip />} 
                            cursor={false} 
                          />
                          <Bar 
                            dataKey="returns" 
                            radius={[0, 4, 4, 0]} 
                            barSize={25}
                            activeBar={{ 
                              stroke: 'var(--accent-color)', 
                              strokeWidth: 2,
                              fillOpacity: 0.8
                            }}
                          >
                            {productChannelReturnData.channels.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div style={{ marginTop: '1rem', padding: '1rem', background: 'rgba(255,255,255,0.02)', borderRadius: 'var(--radius-sm)' }}>
                       <div className="dashboard-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '1rem' }}>
                         {productChannelReturnData.channels.slice(0, 6).map((item, idx) => (
                           <div key={idx} style={{ textAlign: 'center' }}>
                             <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.channel}>{item.channel}</div>
                             <div style={{ fontWeight: 700, fontSize: '1.1rem', margin: '4px 0', color: 'var(--text-primary)' }}>{item.units} Units</div>
                             <div style={{ color: '#ff8d72', fontSize: '0.85rem', fontWeight: 600 }}>{item.returns} Returns</div>
                           </div>
                         ))}
                       </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activePage === 'dashboard' && (
              <>
                <Suspense fallback={<div className="card" style={{ padding: '1.5rem', color: '#c4b5fd' }}>Loading Executive Intelligence...</div>}>
                  <ExecutiveDashboardPanel
                    salesData={filteredData}
                    allSalesData={nonDateFilteredSalesData}
                    returnData={filteredReturnData}
                    cancellationData={filteredCancellationData}
                    fy25SalesData={nonDateFilteredFy25Data}
                    goals={GOALS}
                    referenceDate={executiveReferenceDate}
                    selectedPeriodLabel={selectedPeriodLabel}
                    lastSyncTime={lastSyncTime ? new Date(lastSyncTime).toLocaleString() : null}
                    isFy25Loading={isFY25Loading}
                    canAccessFy25={hasSectionAccess('previous_years')}
                  />
                </Suspense>
                {/* Top Metrics */}
                <div className="dashboard-grid">
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Total Revenue</h3>
                      <div className="metric-value">{formatCurrency(metrics.totalSales)}</div>
                    </div>
                    <div className="metric-icon"><DollarSign size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Total Units</h3>
                      <div className="metric-value">{formatNumber(metrics.totalUnits)}</div>
                    </div>
                    <div className="metric-icon"><ShoppingBag size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Return (%)</h3>
                      <div className="metric-value">
                        {formatNumber(metrics.totalReturns)} ({metrics.overallReturnPct.toFixed(0)}%)
                      </div>
                    </div>
                    <div className="metric-icon"><TrendingDown size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Active Channels</h3>
                      <div className="metric-value">{metrics.uniqueChannels}</div>
                    </div>
                    <div className="metric-icon"><Layers size={24} /></div>
                  </div>
                  <div className="card metric-card">
                    <div className="metric-info">
                      <h3>Avg Selling Price</h3>
                      <div className="metric-value">
                        {metrics.totalUnits > 0 
                          ? formatCurrency(metrics.totalSales / metrics.totalUnits) 
                          : formatCurrency(0)}
                      </div>
                    </div>
                    <div className="metric-icon"><TrendingUp size={24} /></div>
                  </div>
                </div>

                {chartsData && (
                  <div className="chart-grid">
                    {/* Sales by Channel */}
                    <div className="card full-width-chart">
                      <div className="card-header">
                        <h3 className="card-title">Top Channels ({insightType === 'revenue' ? 'Revenue' : 'Units'})</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <BarChart data={chartsData.channelData} layout="vertical" margin={{ top: 5, right: 30, left: 40, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--card-border)" horizontal={false} />
                            <XAxis type="number" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                            <YAxis dataKey="name" type="category" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} width={120} />
                            <Tooltip content={<CustomTooltip />} cursor={false} />
                            <Bar 
                              dataKey="value" 
                              radius={[0, 4, 4, 0]}
                              activeBar={{ 
                                stroke: 'var(--accent-color)', 
                                strokeWidth: 2,
                                fillOpacity: 0.8
                              }}
                            >
                              {chartsData.channelData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={getChannelColor(entry.name)} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Sales by Division */}
                    <div className="card">
                      <div className="card-header">
                        <h3 className="card-title">{insightType === 'revenue' ? 'Revenue by Division' : 'Units by Division'}</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <PieChart>
                            <Pie
                              data={chartsData.divisionData}
                              cx="50%"
                              cy="50%"
                              innerRadius={isMobile ? 35 : 45}
                              outerRadius={isMobile ? 70 : 90}
                              paddingAngle={5}
                              dataKey="value"
                              activeShape={renderActiveShape}
                              style={{ cursor: 'pointer' }}
                            >
                              {chartsData.divisionData.map((entry, index) => {
                                const fill = getDivisionColor(entry.name);
                                return <Cell key={`cell-${index}`} fill={fill} />;
                              })}
                            </Pie>
                            <Tooltip content={<CustomTooltip />} cursor={false} />
                            <Legend 
                              formatter={(value) => {
                                const totalDivisionVal = chartsData.divisionData ? chartsData.divisionData.reduce((sum, d) => sum + d.value, 0) : 0;
                                const item = chartsData.divisionData ? chartsData.divisionData.find(d => d.name.toLowerCase() === value.toLowerCase()) : null;
                                const pct = totalDivisionVal > 0 && item ? ((item.value / totalDivisionVal) * 100).toFixed(1) : '0.0';
                                return (
                                  <span style={{ 
                                    color: '#ffffff', 
                                    fontSize: 'var(--legend-font-size, 18px)', 
                                    fontWeight: 'var(--legend-font-weight, 800)', 
                                    marginLeft: '8px',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.03em'
                                  }}>
                                    {value}: {pct}%
                                  </span>
                                );
                              }}
                              iconSize={14}
                              wrapperStyle={{ paddingTop: '1.5rem' }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Sales by Gender */}
                    <div className="card">
                      <div className="card-header">
                        <h3 className="card-title">{insightType === 'revenue' ? 'Revenue by Gender' : 'Units by Gender'}</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <PieChart>
                            <Pie
                              data={chartsData.genderData}
                              cx="50%"
                              cy="50%"
                              innerRadius={isMobile ? 35 : 45}
                              outerRadius={isMobile ? 70 : 90}
                              paddingAngle={5}
                              dataKey="value"
                              activeShape={renderActiveShape}
                              style={{ cursor: 'pointer' }}
                            >
                              {chartsData.genderData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={getGenderColor(entry.name)} />
                              ))}
                            </Pie>
                            <Tooltip content={<CustomTooltip />} cursor={false} />
                            <Legend 
                              formatter={(value) => {
                                const totalGenderVal = chartsData.genderData ? chartsData.genderData.reduce((sum, d) => sum + d.value, 0) : 0;
                                const item = chartsData.genderData ? chartsData.genderData.find(d => d.name === value) : null;
                                const pct = totalGenderVal > 0 && item ? ((item.value / totalGenderVal) * 100).toFixed(1) : '0.0';
                                return (
                                  <span style={{ 
                                    color: '#ffffff', 
                                    fontSize: 'var(--legend-font-size, 18px)', 
                                    fontWeight: 'var(--legend-font-weight, 800)', 
                                    marginLeft: '8px',
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.03em'
                                  }}>
                                    {value}: {pct}%
                                  </span>
                                );
                              }}
                              iconSize={14}
                              wrapperStyle={{ paddingTop: '1.5rem' }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                    
                    {/* Top Categories */}
                    <div className="card">
                      <div className="card-header">
                        <h3 className="card-title">Top Categories ({insightType === 'revenue' ? 'Revenue' : 'Units'})</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                          <BarChart data={chartsData.categoryData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--card-border)" vertical={false} />
                            <XAxis dataKey="name" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                            <YAxis stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                            <Tooltip content={<CustomTooltip />} cursor={false} />
                            <Bar 
                              dataKey="value" 
                              radius={[4, 4, 0, 0]}
                              activeBar={{ 
                                stroke: 'var(--accent-color)', 
                                strokeWidth: 2,
                                fillOpacity: 0.8
                              }}
                            >
                              {chartsData.categoryData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={COLORS[(index + 2) % COLORS.length]} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    {/* Time vs Orders */}
                    <div className="card">
                      <div className="card-header">
                        <h3 className="card-title">Time vs Orders</h3>
                      </div>
                      <div style={{ height: 300 }}>
                        {chartsData.hasHourlyOrdersData ? (
                          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                            <LineChart data={chartsData.hourlyOrdersData} margin={{ top: 5, right: 30, left: 10, bottom: 5 }}>
                              <CartesianGrid strokeDasharray="3 3" stroke="var(--card-border)" vertical={false} />
                              <XAxis dataKey="timeLabel" stroke="var(--text-secondary)" tick={{ fill: 'var(--text-secondary)', fontSize: 11 }} interval={chartsData.hourlyOrdersData.length <= 12 ? 0 : 2} />
                              <YAxis stroke="var(--text-secondary)" tick={{ fill: 'var(--text-secondary)' }} allowDecimals={false} />
                              <Tooltip content={<OrdersByTimeTooltip />} />
                              <Line
                                type="monotone"
                                dataKey="orders"
                                stroke="var(--accent-color)"
                                strokeWidth={3}
                                dot={{ r: 3, fill: 'var(--bg-color)', stroke: 'var(--accent-color)', strokeWidth: 2 }}
                                activeDot={{ r: 6 }}
                              />
                            </LineChart>
                          </ResponsiveContainer>
                        ) : (
                          <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)', fontSize: '0.9rem', textAlign: 'center', padding: '1rem' }}>
                            No order timestamp data available for the selected period. Upload daily sales files with &ldquo;Order Date as dd/mm/yyyy hh:MM:ss&rdquo; or sync today&apos;s orders to view hourly trends.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Top Selling Items Table */}
                <div className="card">
                  <div className="card-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                    <h3 className="card-title" style={{ margin: 0 }}>Top Selling Items</h3>
                    
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={handleDownloadTopSellingItems}
                        disabled={!skuAnalysisData.length}
                        title="Download Data"
                        aria-label="Download Data"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '2px',
                          margin: 0,
                          cursor: skuAnalysisData.length ? 'pointer' : 'not-allowed',
                          color: 'var(--text-secondary)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          opacity: skuAnalysisData.length ? 0.85 : 0.35,
                          transition: 'color 0.15s ease, opacity 0.15s ease'
                        }}
                        onMouseEnter={(e) => { if (skuAnalysisData.length) { e.currentTarget.style.color = 'var(--accent-color)'; e.currentTarget.style.opacity = '1'; } }}
                        onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-secondary)'; e.currentTarget.style.opacity = skuAnalysisData.length ? '0.85' : '0.35'; }}
                      >
                        <ArrowDown size={14} strokeWidth={2.2} />
                      </button>

                      {/* Tier Filter Pills */}
                      <div style={{ display: 'flex', gap: '0.35rem', background: 'rgba(0,0,0,0.2)', padding: '3px', borderRadius: 'var(--radius-sm)', border: '1px solid rgba(255,255,255,0.08)' }}>
                        <button
                          onClick={() => setSkuTierFilter('all')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: skuTierFilter === 'all' ? 'var(--accent-color)' : 'transparent',
                            color: skuTierFilter === 'all' ? '#fff' : 'var(--text-secondary)',
                            transition: 'all 0.2s'
                          }}
                        >
                          All Tiers
                        </button>
                        <button
                          onClick={() => setSkuTierFilter('golden')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: skuTierFilter === 'golden' ? '#f59e0b' : 'transparent',
                            color: skuTierFilter === 'golden' ? '#000' : '#f59e0b',
                            transition: 'all 0.2s'
                          }}
                        >
                          Golden
                        </button>
                        <button
                          onClick={() => setSkuTierFilter('green')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: skuTierFilter === 'green' ? '#10b981' : 'transparent',
                            color: skuTierFilter === 'green' ? '#000' : '#10b981',
                            transition: 'all 0.2s'
                          }}
                        >
                          Green
                        </button>
                        <button
                          onClick={() => setSkuTierFilter('red')}
                          style={{
                            padding: '4px 12px',
                            fontSize: '0.78rem',
                            fontWeight: 800,
                            borderRadius: '4px',
                            border: 'none',
                            cursor: 'pointer',
                            background: skuTierFilter === 'red' ? '#ef4444' : 'transparent',
                            color: skuTierFilter === 'red' ? '#fff' : '#ef4444',
                            transition: 'all 0.2s'
                          }}
                        >
                          Red
                        </button>
                      </div>

                      {(skuMinUnitsFilter > 0 || skuMinReturnPctFilter > 0 || skuInventoryStockFilter !== 'all') && (
                        <button
                          onClick={() => {
                            setSkuMinUnitsFilter(0);
                            setSkuMinReturnPctFilter(0);
                            setSkuInventoryStockFilter('all');
                          }}
                          style={{
                            background: 'rgba(239, 68, 68, 0.15)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            color: '#ff8d72',
                            borderRadius: 'var(--radius-sm)',
                            padding: '4px 10px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px'
                          }}
                          title="Clear active column filters"
                        >
                          <X size={12} /> Clear Column Filters
                        </button>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: '#1e1e2f', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius-sm)', padding: '4px 8px', width: '220px' }}>
                        <Search size={16} style={{ color: 'var(--text-secondary)' }} />
                        <input 
                          type="text"
                          placeholder="Search SKU..."
                          value={skuSearchQuery}
                          onChange={(e) => setSkuSearchQuery(e.target.value)}
                          style={{ background: 'none', border: 'none', color: 'var(--text-primary)', outline: 'none', fontSize: '0.85rem', width: '100%', padding: '2px 0' }}
                        />
                        {skuSearchQuery && (
                          <button onClick={() => setSkuSearchQuery('')} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: 0 }}>
                            <X size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="table-wrapper">
                    <table>
                      <thead>
                        <tr>
                          <th>Item Color (SKU)</th>
                          <th style={{ position: 'relative' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center' }}>
                              <span>Units Sold</span>
                              {skuMinUnitsFilter > 0 && (
                                <span style={{ fontSize: '0.7rem', color: 'var(--accent-color)', fontWeight: 800, background: 'rgba(186,84,245,0.2)', padding: '1px 5px', borderRadius: '4px' }}>
                                  &gt;{skuMinUnitsFilter}
                                </span>
                              )}
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTableFilterDropdown(activeTableFilterDropdown === 'units' ? null : 'units');
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: (skuSortField === 'units' || skuMinUnitsFilter > 0) ? 'var(--accent-color)' : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  borderRadius: '4px',
                                  transition: 'all 0.2s'
                                }}
                                title="Filter / Sort Units"
                              >
                                <ChevronDown size={14} style={{ transform: activeTableFilterDropdown === 'units' ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                              </button>
                            </div>
                            {activeTableFilterDropdown === 'units' && (
                              <div 
                                className="custom-select-options"
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '50%',
                                  transform: 'translateX(-50%)',
                                  zIndex: 50,
                                  minWidth: '175px',
                                  marginTop: '4px',
                                  background: 'var(--card-bg)',
                                  border: '1px solid var(--card-border)',
                                  borderRadius: 'var(--radius-sm)',
                                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
                                  padding: '6px 0'
                                }}
                              >
                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Sort Column
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortField === 'units' && skuSortDirection === 'desc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortField === 'units' && skuSortDirection === 'desc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortField('units');
                                    setSkuSortDirection('desc');
                                    setActiveTableFilterDropdown(null);
                                  }}
                                >
                                  High to low {skuSortField === 'units' && skuSortDirection === 'desc' && '✓'}
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortField === 'units' && skuSortDirection === 'asc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortField === 'units' && skuSortDirection === 'asc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortField('units');
                                    setSkuSortDirection('asc');
                                    setActiveTableFilterDropdown(null);
                                  }}
                                >
                                  Low to high {skuSortField === 'units' && skuSortDirection === 'asc' && '✓'}
                                </div>

                                <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '6px 0' }} />

                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Filter Min Units
                                </div>
                                {[0, 50, 100, 250, 500, 1000].map(val => (
                                  <div 
                                    key={val}
                                    className="custom-select-option"
                                    style={{
                                      padding: '6px 12px',
                                      cursor: 'pointer',
                                      fontSize: '0.85rem',
                                      textAlign: 'left',
                                      color: skuMinUnitsFilter === val ? 'var(--accent-color)' : 'var(--text-primary)',
                                      fontWeight: skuMinUnitsFilter === val ? '700' : 'normal',
                                      background: skuMinUnitsFilter === val ? 'rgba(186,84,245,0.15)' : 'transparent'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSkuMinUnitsFilter(val);
                                      setActiveTableFilterDropdown(null);
                                    }}
                                  >
                                    {val === 0 ? 'All Units' : `Greater than > ${val}`} {skuMinUnitsFilter === val && '✓'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </th>
                          <th style={{ position: 'relative' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center' }}>
                              <span>Return(%)</span>
                              {skuMinReturnPctFilter > 0 && (
                                <span style={{ fontSize: '0.7rem', color: '#ff8d72', fontWeight: 800, background: 'rgba(255,141,114,0.2)', padding: '1px 5px', borderRadius: '4px' }}>
                                  &gt;{skuMinReturnPctFilter}%
                                </span>
                              )}
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTableFilterDropdown(activeTableFilterDropdown === 'returns' ? null : 'returns');
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: (skuSortField === 'returns' || skuMinReturnPctFilter > 0) ? '#ff8d72' : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  borderRadius: '4px',
                                  transition: 'all 0.2s'
                                }}
                                title="Filter / Sort Return(%)"
                              >
                                <ChevronDown size={14} style={{ transform: activeTableFilterDropdown === 'returns' ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                              </button>
                            </div>
                            {activeTableFilterDropdown === 'returns' && (
                              <div 
                                className="custom-select-options"
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '50%',
                                  transform: 'translateX(-50%)',
                                  zIndex: 50,
                                  minWidth: '175px',
                                  marginTop: '4px',
                                  background: 'var(--card-bg)',
                                  border: '1px solid var(--card-border)',
                                  borderRadius: 'var(--radius-sm)',
                                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
                                  padding: '6px 0'
                                }}
                              >
                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Sort Column
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortField === 'returns' && skuSortDirection === 'desc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortField === 'returns' && skuSortDirection === 'desc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortField('returns');
                                    setSkuSortDirection('desc');
                                    setActiveTableFilterDropdown(null);
                                  }}
                                >
                                  High to low {skuSortField === 'returns' && skuSortDirection === 'desc' && '✓'}
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortField === 'returns' && skuSortDirection === 'asc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortField === 'returns' && skuSortDirection === 'asc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortField('returns');
                                    setSkuSortDirection('asc');
                                    setActiveTableFilterDropdown(null);
                                  }}
                                >
                                  Low to high {skuSortField === 'returns' && skuSortDirection === 'asc' && '✓'}
                                </div>

                                <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '6px 0' }} />

                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Filter Min Return %
                                </div>
                                {[0, 10, 20, 30, 40, 50].map(val => (
                                  <div 
                                    key={val}
                                    className="custom-select-option"
                                    style={{
                                      padding: '6px 12px',
                                      cursor: 'pointer',
                                      fontSize: '0.85rem',
                                      textAlign: 'left',
                                      color: skuMinReturnPctFilter === val ? '#ff8d72' : 'var(--text-primary)',
                                      fontWeight: skuMinReturnPctFilter === val ? '700' : 'normal',
                                      background: skuMinReturnPctFilter === val ? 'rgba(255,141,114,0.15)' : 'transparent'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSkuMinReturnPctFilter(val);
                                      setActiveTableFilterDropdown(null);
                                    }}
                                  >
                                    {val === 0 ? 'All Returns' : `Greater than > ${val}%`} {skuMinReturnPctFilter === val && '✓'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </th>
                          <th>Total Revenue</th>
                          <th>Avg Selling Price</th>
                          <th style={{ position: 'relative' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', justifyContent: 'center' }}>
                              <span>{latestInventoryData.date ? `Inventory (LU-${formatLUDate(latestInventoryData.date)})` : 'Inventory (LU-N/A)'}</span>
                              {skuInventoryStockFilter !== 'all' && (
                                <span style={{ fontSize: '0.7rem', color: '#00f2c4', fontWeight: 800, background: 'rgba(0,242,196,0.2)', padding: '1px 5px', borderRadius: '4px' }}>
                                  {skuInventoryStockFilter === 'in_stock' ? '>0' : skuInventoryStockFilter === 'out_of_stock' ? '=0' : '>100'}
                                </span>
                              )}
                              <button 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveTableFilterDropdown(activeTableFilterDropdown === 'inventory' ? null : 'inventory');
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: (skuSortField === 'inventory' || skuInventoryStockFilter !== 'all') ? '#00f2c4' : 'var(--text-secondary)',
                                  cursor: 'pointer',
                                  padding: '2px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  borderRadius: '4px',
                                  transition: 'all 0.2s'
                                }}
                                title="Filter / Sort Inventory"
                              >
                                <ChevronDown size={14} style={{ transform: activeTableFilterDropdown === 'inventory' ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                              </button>
                            </div>
                            {activeTableFilterDropdown === 'inventory' && (
                              <div 
                                className="custom-select-options"
                                style={{
                                  position: 'absolute',
                                  top: '100%',
                                  left: '50%',
                                  transform: 'translateX(-50%)',
                                  zIndex: 50,
                                  minWidth: '175px',
                                  marginTop: '4px',
                                  background: 'var(--card-bg)',
                                  border: '1px solid var(--card-border)',
                                  borderRadius: 'var(--radius-sm)',
                                  boxShadow: '0 10px 25px -5px rgba(0,0,0,0.5)',
                                  padding: '6px 0'
                                }}
                              >
                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Sort Column
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortField === 'inventory' && skuSortDirection === 'desc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortField === 'inventory' && skuSortDirection === 'desc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortField('inventory');
                                    setSkuSortDirection('desc');
                                    setActiveTableFilterDropdown(null);
                                  }}
                                >
                                  High to low {skuSortField === 'inventory' && skuSortDirection === 'desc' && '✓'}
                                </div>
                                <div 
                                  className="custom-select-option" 
                                  style={{ 
                                    padding: '6px 12px', 
                                    cursor: 'pointer', 
                                    fontSize: '0.85rem',
                                    textAlign: 'left',
                                    color: skuSortField === 'inventory' && skuSortDirection === 'asc' ? 'var(--accent-color)' : 'var(--text-primary)',
                                    fontWeight: skuSortField === 'inventory' && skuSortDirection === 'asc' ? '700' : 'normal'
                                  }}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSkuSortField('inventory');
                                    setSkuSortDirection('asc');
                                    setActiveTableFilterDropdown(null);
                                  }}
                                >
                                  Low to high {skuSortField === 'inventory' && skuSortDirection === 'asc' && '✓'}
                                </div>

                                <div style={{ height: '1px', background: 'rgba(255,255,255,0.1)', margin: '6px 0' }} />

                                <div style={{ padding: '4px 12px', fontSize: '0.7rem', fontWeight: 800, color: 'var(--text-secondary)', textTransform: 'uppercase' }}>
                                  Filter Stock Status
                                </div>
                                {[
                                  { id: 'all', label: 'All Inventory' },
                                  { id: 'in_stock', label: 'In Stock (> 0)' },
                                  { id: 'out_of_stock', label: 'Out of Stock (= 0)' },
                                  { id: 'min_100', label: 'High Stock (> 100)' }
                                ].map(opt => (
                                  <div 
                                    key={opt.id}
                                    className="custom-select-option"
                                    style={{
                                      padding: '6px 12px',
                                      cursor: 'pointer',
                                      fontSize: '0.85rem',
                                      textAlign: 'left',
                                      color: skuInventoryStockFilter === opt.id ? '#00f2c4' : 'var(--text-primary)',
                                      fontWeight: skuInventoryStockFilter === opt.id ? '700' : 'normal',
                                      background: skuInventoryStockFilter === opt.id ? 'rgba(0,242,196,0.15)' : 'transparent'
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSkuInventoryStockFilter(opt.id);
                                      setActiveTableFilterDropdown(null);
                                    }}
                                  >
                                    {opt.label} {skuInventoryStockFilter === opt.id && '✓'}
                                  </div>
                                ))}
                              </div>
                            )}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {paginatedSkuAnalysisData.length > 0 ? (
                          paginatedSkuAnalysisData.map((item, idx) => {
                            const isRowSelected = selectedTopSellingSku === item.sku;
                            return (
                              <tr
                                key={idx}
                                onClick={() => setSelectedTopSellingSku((prev) => (prev === item.sku ? null : item.sku))}
                                style={{
                                  ...getTierStyle(item.tier),
                                  cursor: 'pointer',
                                  outline: isRowSelected ? '1px solid var(--accent-color)' : 'none',
                                  outlineOffset: '-1px'
                                }}
                                title={isRowSelected ? 'Selected for download (click to deselect)' : 'Click to select item for download'}
                              >
                                <td style={{ fontWeight: 600, color: '#ffffff' }}>{item.sku}</td>
                                <td style={{ fontWeight: 700, color: '#ffffff' }}>{formatNumber(item.units)}</td>
                                <td style={{ fontWeight: 600, color: item.returns > 0 ? '#ff8d72' : '#e2e8f0' }}>
                                  {item.returns} ({item.returnPct.toFixed(0)}%)
                                </td>
                                <td style={{ color: '#ffffff', fontWeight: 600 }}>{formatCurrency(item.revenue)}</td>
                                <td style={{ color: '#ffffff' }}>{formatCurrency(item.revenue / item.units)}</td>
                                <td style={{ fontWeight: 600, color: (latestInventoryData.map[item.sku] || 0) > 0 ? '#00f2c4' : '#e2e8f0' }}>
                                  {formatNumber(latestInventoryData.map[item.sku] || 0)}
                                </td>
                              </tr>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: '2rem' }}>
                              No products found matching your search or filters.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination controls */}
                  {skuAnalysisData.length > 50 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
                        Showing {Math.min(skuAnalysisData.length, (topSellingPage - 1) * 50 + 1)} to {Math.min(skuAnalysisData.length, topSellingPage * 50)} of {skuAnalysisData.length} products
                      </div>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                          disabled={topSellingPage === 1}
                          onClick={() => setTopSellingPage(prev => Math.max(1, prev - 1))}
                          className="upload-btn"
                          style={{
                            padding: '0.4rem 1rem',
                            fontSize: '0.85rem',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            cursor: topSellingPage === 1 ? 'not-allowed' : 'pointer',
                            opacity: topSellingPage === 1 ? 0.5 : 1
                          }}
                        >
                          Previous
                        </button>
                        <button
                          disabled={topSellingPage === totalTopSellingPages}
                          onClick={() => setTopSellingPage(prev => Math.min(totalTopSellingPages, prev + 1))}
                          className="upload-btn"
                          style={{
                            padding: '0.4rem 1rem',
                            fontSize: '0.85rem',
                            background: 'rgba(255,255,255,0.05)',
                            border: '1px solid rgba(255,255,255,0.1)',
                            cursor: topSellingPage === totalTopSellingPages ? 'not-allowed' : 'pointer',
                            opacity: topSellingPage === totalTopSellingPages ? 0.5 : 1
                          }}
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {activePage === 'trends' && chartsData && (
              <>
                <Suspense fallback={<div className="card" style={{ padding: '1.5rem', color: '#c4b5fd' }}>Loading Sales &amp; Historical Intelligence...</div>}>
                  <SalesHistoricalPanel
                    salesData={nonDateFilteredSalesData}
                    fy25SalesData={nonDateFilteredFy25Data}
                  />
                </Suspense>
                <div className="chart-grid">
                {/* Main Trend Chart */}
                <div className="card full-width-chart">
                  <div className="card-header">
                    <h3 className="card-title">{insightType === 'revenue' ? 'Revenue Trend over Time' : 'Units Sold Trend over Time'}</h3>
                  </div>
                  <div style={{ height: 350 }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <LineChart data={chartsData.dateData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--card-border)" vertical={false} />
                        <XAxis dataKey="date" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                        <YAxis 
                          stroke="var(--text-secondary)" 
                          tick={{fill: 'var(--text-secondary)'}} 
                          tickFormatter={(value) => insightType === 'revenue' ? `₹${value/1000}k` : value} 
                        />
                        <Tooltip content={<CustomTooltip />} />
                        <Line type="monotone" dataKey="value" stroke="var(--accent-color)" strokeWidth={3} dot={{ r: 4, fill: 'var(--bg-color)', stroke: 'var(--accent-color)', strokeWidth: 2 }} activeDot={{ r: 8 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* ASP Trend Chart */}
                <div className="card full-width-chart">
                  <div className="card-header">
                    <h3 className="card-title">Average Selling Price (ASP) Trend</h3>
                  </div>
                  <div style={{ height: 350 }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <LineChart data={chartsData.dateData} margin={{ top: 5, right: 30, left: 20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--card-border)" vertical={false} />
                        <XAxis dataKey="date" stroke="var(--text-secondary)" tick={{fill: 'var(--text-secondary)'}} />
                        <YAxis 
                          stroke="var(--text-secondary)" 
                          tick={{fill: 'var(--text-secondary)'}} 
                          tickFormatter={(value) => `₹${value}`} 
                        />
                        <Tooltip content={<CustomTooltip />} cursor={false} />
                        <Line type="monotone" dataKey="asp" stroke="#10b981" strokeWidth={3} dot={{ r: 4, fill: 'var(--bg-color)', stroke: '#10b981', strokeWidth: 2 }} activeDot={{ r: 8 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
              </>
            )}
            {activePage === 'intelli_report' && (
              <div className="dashboard-content">
                <div className="card" style={{ marginBottom: '1.5rem', padding: '1.25rem 1.5rem', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', border: '1px solid rgba(186, 84, 245, 0.35)' }}>
                  <div>
                    <div style={{ fontSize: '0.7rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: '#ba54f5', fontWeight: 700 }}>DYNO 2.0 · Stage 10 Intelligent Report Pack</div>
                    <h3 style={{ margin: '0.2rem 0 0 0', color: '#fff', fontSize: '1.05rem' }}>Executive, Marketplace, Inventory, Product, Returns &amp; Target Workbook (.xlsx)</h3>
                    <p style={{ margin: '0.2rem 0 0 0', color: '#94a3b8', fontSize: '0.82rem' }}>
                      Includes validated multi-sheet intelligence ({hasSectionAccess('finance') ? 'Finance Summary authorized' : 'Finance Summary excluded per role permissions'}). Local download only — zero live emails.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="upload-btn"
                    onClick={() => exportDyno2IntelligentReport({
                      salesData: filteredData,
                      returnData: filteredReturnData,
                      cancellationData: filteredCancellationData,
                      inventoryMap: latestInventoryData.map,
                      liveDatesMap: skuLiveDatesMap,
                      goals: GOALS,
                      canViewFinance: hasSectionAccess('finance'),
                    })}
                  >
                    <FileSpreadsheet size={16} style={{ marginRight: '0.4rem' }} />
                    Download DYNO 2.0 Report Pack
                  </button>
                </div>
                <div className="card" style={{ marginBottom: '2rem', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                    <div style={{ padding: '0.75rem', background: 'rgba(186, 84, 245, 0.1)', borderRadius: '12px', color: 'var(--accent-color)' }}>
                      <Cpu size={32} />
                    </div>
                    <div>
                      <h2 style={{ color: 'var(--text-primary)', margin: 0, fontSize: '1.5rem', fontWeight: 600 }}>
                        {reportType === 'inventory' 
                          ? 'Intelli Inventory Report' 
                          : reportType === 'business' 
                            ? 'Weekly Business Intelli Report' 
                            : 'Sale Report'}
                      </h2>
                      <p style={{ color: 'var(--text-secondary)', margin: '0.25rem 0 0 0', fontSize: '0.95rem' }}>
                        {reportType === 'inventory' 
                          ? 'Generate intelligent inventory replenishment data, bestselling analysis, and full stock listings.'
                          : reportType === 'business'
                            ? 'Generate channel-wise weekly sales and return statistics for a single month performance review.'
                            : 'Download sales report with all standard sales columns for any custom date range (up to 3 months).'}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="dashboard-grid grid-split-12-08" style={{ gap: '2rem' }}>
                  <div className="card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                    <h3 style={{ color: 'var(--text-primary)', margin: 0, fontSize: '1.2rem', fontWeight: 600, borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem' }}>
                      Report Configuration
                    </h3>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                      {/* Report Type Selector */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Select Report Type</label>
                        <CustomSelect 
                          value={reportType === 'inventory' 
                            ? 'Intelli Inventory Report' 
                            : reportType === 'business' 
                              ? 'Weekly Business Intelli Report' 
                              : 'Sale Report'} 
                          options={['Intelli Inventory Report', 'Weekly Business Intelli Report', 'Sale Report']} 
                          onChange={(val) => {
                            if (val === 'Intelli Inventory Report') {
                              setReportType('inventory');
                            } else if (val === 'Weekly Business Intelli Report') {
                              setReportType('business');
                            } else {
                              setReportType('sale_report');
                            }
                            setReportError('');
                          }} 
                          placeholder="Select Report Type" 
                        />
                      </div>

                      {/* Financial Year Selector */}
                      {reportType !== 'sale_report' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Select Financial Year</label>
                          <CustomSelect 
                            value={selectedReportFY === 'FY25' && hasSectionAccess('previous_years') ? 'FY25 (2024-25)' : 'FY26 (2025-26)'} 
                            options={hasSectionAccess('previous_years') ? ['FY25 (2024-25)', 'FY26 (2025-26)'] : ['FY26 (2025-26)']} 
                            onChange={(val) => {
                              setSelectedReportFY(val.startsWith('FY25') && hasSectionAccess('previous_years') ? 'FY25' : 'FY26');
                            }} 
                            placeholder="Select Year" 
                          />
                        </div>
                      )}

                      {/* Month Selectors based on Report Type */}
                      {reportType === 'inventory' && (
                        <div className="grid-split-2" style={{ display: 'grid', gap: '1rem' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>From Month</label>
                            <CustomSelect 
                              value={reportStartMonth} 
                              options={monthsList} 
                              onChange={(val) => {
                                setReportStartMonth(val);
                                // Automatically set reportEndMonth to the next month to assist the user
                                const idx = monthsList.indexOf(val);
                                if (idx !== -1) {
                                  setReportEndMonth(monthsList[(idx + 1) % 12]);
                                }
                              }} 
                              placeholder="Start Month" 
                            />
                          </div>

                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>To Month</label>
                            <CustomSelect 
                              value={reportEndMonth} 
                              options={monthsList} 
                              onChange={(val) => {
                                setReportEndMonth(val);
                              }} 
                              placeholder="End Month" 
                            />
                          </div>
                        </div>
                      )}

                      {reportType === 'business' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                          <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Select Month</label>
                          <CustomSelect 
                            value={selectedReportMonth} 
                            options={monthsList} 
                            onChange={(val) => {
                              setSelectedReportMonth(val);
                            }} 
                            placeholder="Select Month" 
                          />
                        </div>
                      )}

                      {reportType === 'sale_report' && (
                        <div className="grid-split-2" style={{ display: 'grid', gap: '1rem' }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>Start Date</label>
                            <input 
                              type="date" 
                              value={saleReportStartDate} 
                              onChange={(e) => {
                                setSaleReportStartDate(e.target.value);
                                setReportError('');
                              }}
                              className="custom-date-picker"
                            />
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                            <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>End Date</label>
                            <input 
                              type="date" 
                              value={saleReportEndDate} 
                              onChange={(e) => {
                                setSaleReportEndDate(e.target.value);
                                setReportError('');
                              }}
                              className="custom-date-picker"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Validation Warnings / Error Messages */}
                    {reportError && (
                      <div style={{ padding: '0.75rem 1rem', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: '8px', color: '#ef4444', fontSize: '0.9rem' }}>
                        {reportError}
                      </div>
                    )}

                    {reportType === 'inventory' && !validateConsecutiveMonths(reportStartMonth, reportEndMonth) && (
                      <div style={{ padding: '0.75rem 1rem', background: 'rgba(255, 141, 114, 0.08)', border: '1px solid rgba(255, 141, 114, 0.15)', borderRadius: '8px', color: '#ff8d72', fontSize: '0.85rem' }}>
                        Please select exactly a 2-month range (e.g. April to May, Dec to Jan).
                      </div>
                    )}

                    {selectedReportFY === 'FY25' && !isFY25Loaded && (
                      <div style={{ padding: '1rem', background: 'rgba(255, 141, 114, 0.08)', border: '1px solid rgba(255, 141, 114, 0.15)', borderRadius: '8px', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                        <p style={{ margin: 0, fontSize: '0.9rem', color: '#ff8d72' }}>
                          FY25 historical database has not been loaded into local memory yet.
                        </p>
                        {isFY25Loading ? (
                          <div style={{ width: '100%' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.25rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                              <span>Downloading database...</span>
                              <span>{fy25Progress.current} / {fy25Progress.total} files</span>
                            </div>
                            <div style={{ height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '3px', overflow: 'hidden' }}>
                              <div style={{ height: '100%', width: `${fy25Progress.total > 0 ? (fy25Progress.current / fy25Progress.total) * 100 : 0}%`, background: 'var(--accent-color)', transition: 'width 0.3s ease' }}></div>
                            </div>
                          </div>
                        ) : (
                          <button 
                            onClick={loadFY25Data} 
                            className="upload-btn" 
                            style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', alignSelf: 'flex-start' }}
                          >
                            Load FY25 Database
                          </button>
                        )}
                      </div>
                    )}

                    {reportType === 'inventory' && isInventoryLoading && (
                      <div style={{ padding: '0.75rem 1rem', background: 'rgba(0, 242, 196, 0.08)', border: '1px solid rgba(0, 242, 196, 0.15)', borderRadius: '8px', color: '#00f2c4', fontSize: '0.85rem' }}>
                        Loading current inventory silently in the background...
                      </div>
                    )}

                    {/* Download Button */}
                    <button 
                      onClick={reportType === 'inventory' ? downloadIntelliReport : reportType === 'business' ? downloadWeeklyBusinessReport : downloadSaleReport}
                      disabled={
                        isGeneratingReport || 
                        (reportType === 'inventory' && isInventoryLoading) || 
                        (selectedReportFY === 'FY25' && !isFY25Loaded) || 
                        (reportType === 'inventory' && !validateConsecutiveMonths(reportStartMonth, reportEndMonth)) ||
                        (reportType === 'sale_report' && (!saleReportStartDate || !saleReportEndDate))
                      }
                      className="upload-btn" 
                      style={{ 
                        marginTop: '1rem', 
                        fontSize: '1.05rem', 
                        padding: '0.85rem 2rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.5rem',
                        opacity: (
                          isGeneratingReport || 
                          (reportType === 'inventory' && isInventoryLoading) || 
                          (selectedReportFY === 'FY25' && !isFY25Loaded) || 
                          (reportType === 'inventory' && !validateConsecutiveMonths(reportStartMonth, reportEndMonth)) ||
                          (reportType === 'sale_report' && (!saleReportStartDate || !saleReportEndDate))
                        ) ? 0.5 : 1,
                        cursor: (
                          isGeneratingReport || 
                          (reportType === 'inventory' && isInventoryLoading) || 
                          (selectedReportFY === 'FY25' && !isFY25Loaded) || 
                          (reportType === 'inventory' && !validateConsecutiveMonths(reportStartMonth, reportEndMonth)) ||
                          (reportType === 'sale_report' && (!saleReportStartDate || !saleReportEndDate))
                        ) ? 'not-allowed' : 'pointer'
                      }}
                    >
                      {isGeneratingReport 
                        ? 'Generating Report...' 
                        : (reportType === 'inventory' && isInventoryLoading) 
                          ? 'Loading Inventory...' 
                          : reportType === 'sale_report'
                            ? 'Download Excel Report'
                            : 'Download Intelligent Report'}
                    </button>
                  </div>

                  <div className="card" style={{ padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
                    <h3 style={{ color: 'var(--text-primary)', margin: 0, fontSize: '1.2rem', fontWeight: 600, borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem' }}>
                      What's inside the report?
                    </h3>
                    {reportType === 'inventory' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#00f2c4', fontWeight: 'bold', fontSize: '1.1rem' }}>✓</div>
                          <div>
                            <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Sheet 1: Inventory Levels</strong>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>All active SKUs in stock sorted from highest to lowest stock counts.</span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#00f2c4', fontWeight: 'bold', fontSize: '1.1rem' }}>✓</div>
                          <div>
                            <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Sheet 2: Bestselling Analysis</strong>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>Bestselling items for the selected 2-month span, showing units sold, revenue, and matching inventory levels.</span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#ba54f5', fontWeight: 'bold', fontSize: '1.1rem' }}>⚡</div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <strong style={{ color: 'var(--text-primary)', fontSize: '0.95rem' }}>Sheet 3: Alarming Stock Replenishment</strong>
                              <span style={{ background: 'rgba(186, 84, 245, 0.15)', color: 'var(--accent-color)', fontSize: '0.75rem', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>Python Powered</span>
                            </div>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                              Highlights items in high demand (sales velocity) with critically low inventory. Provides Days of Cover (DOC) and recommended replenishment order quantities.
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : reportType === 'business' ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#00f2c4', fontWeight: 'bold', fontSize: '1.1rem' }}>✓</div>
                          <div>
                            <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Weekly Sales (Qty & Value)</strong>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                              Tracks sales quantity and revenue (value) channel-by-channel across Weeks 1 to 5.
                            </span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#00f2c4', fontWeight: 'bold', fontSize: '1.1rem' }}>✓</div>
                          <div>
                            <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Weekly Returns (Qty)</strong>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                              Tracks customer returns quantity channel-by-channel across Weeks 1 to 5.
                            </span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#ba54f5', fontWeight: 'bold', fontSize: '1.1rem' }}>⚡</div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <strong style={{ color: 'var(--text-primary)', fontSize: '0.95rem' }}>Total Monthly Summary Row</strong>
                              <span style={{ background: 'rgba(186, 84, 245, 0.15)', color: 'var(--accent-color)', fontSize: '0.75rem', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>Python Powered</span>
                            </div>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                              Compiles aggregate monthly sales quantities, revenues, and returns, with dynamic Excel formulas for cross-channel verification.
                            </span>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#00f2c4', fontWeight: 'bold', fontSize: '1.1rem' }}>✓</div>
                          <div>
                            <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Sheet 1: Sales Overview</strong>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                              Executive summary metrics: Total Revenue, Units Sold, Orders, Average Order Value, ASP, Returns, Active Channels & Categories.
                            </span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#00f2c4', fontWeight: 'bold', fontSize: '1.1rem' }}>✓</div>
                          <div>
                            <strong style={{ color: 'var(--text-primary)', display: 'block', fontSize: '0.95rem' }}>Sheet 2 & 3: Revenue & Unit Insights</strong>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                              Multi-dimensional breakdowns by Date, Channel, Division, Category, Gender, and Top Bestselling SKUs with totals.
                            </span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                          <div style={{ color: '#ba54f5', fontWeight: 'bold', fontSize: '1.1rem' }}>⚡</div>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <strong style={{ color: 'var(--text-primary)', fontSize: '0.95rem' }}>Sheet 4: Detailed Sales Data</strong>
                              <span style={{ background: 'rgba(186, 84, 245, 0.15)', color: 'var(--accent-color)', fontSize: '0.75rem', padding: '1px 6px', borderRadius: '4px', fontWeight: 600 }}>ExcelJS Powered</span>
                            </div>
                            <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', display: 'block', marginTop: '0.25rem' }}>
                              Complete granular transaction records with bold styled headers, frozen header rows, auto-filters, and currency formatting.
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
            {false && (
              <div className="dashboard-content">
                {!momData ? (
                   <div className="empty-state" style={{ height: '300px' }}>
                     <TrendingUp size={48} />
                     <h2>Not Enough Data</h2>
                     <p>You need at least two months of data to calculate Month-over-Month growth.</p>
                   </div>
                ) : (
                  <>
                    <div className="card" style={{ marginBottom: '2rem', textAlign: 'center', padding: '2rem' }}>
                      <h2 style={{ marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Growth Comparison</h2>
                      <p style={{ color: 'var(--text-secondary)' }}>Comparing <strong>{momData.currentMonth}</strong> against <strong>{momData.prevMonth}</strong></p>
                    </div>

                    <div className="dashboard-grid grid-split-2">
                      <div className="card metric-card" style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '2rem' }}>
                        <h3 style={{ color: 'var(--text-secondary)', marginBottom: '1rem', fontWeight: 600 }}>Total Revenue Growth</h3>
                        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '1rem' }}>
                          <span style={{ fontSize: '2.5rem', fontWeight: 700 }}>{formatCurrency(momData.revenue.current)}</span>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '1.25rem', fontWeight: 600, color: momData.revenue.growth >= 0 ? '#10b981' : '#ef4444', marginBottom: '0.5rem' }}>
                            {momData.revenue.growth >= 0 ? <TrendingUp size={24} /> : <TrendingDown size={24} />}
                            {Math.abs(momData.revenue.growth).toFixed(1)}%
                          </span>
                        </div>
                        <p style={{ color: 'var(--text-secondary)', marginTop: '0.5rem' }}>vs {formatCurrency(momData.revenue.prev)} in {momData.prevMonth}</p>
                      </div>

                      <div className="card metric-card" style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '2rem' }}>
                        <h3 style={{ color: 'var(--text-secondary)', marginBottom: '1rem', fontWeight: 600 }}>ASP (Avg Selling Price) Growth</h3>
                        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '1rem' }}>
                          <span style={{ fontSize: '2.5rem', fontWeight: 700 }}>{formatCurrency(momData.asp.current)}</span>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '1.25rem', fontWeight: 600, color: momData.asp.growth >= 0 ? '#10b981' : '#ef4444', marginBottom: '0.5rem' }}>
                            {momData.asp.growth >= 0 ? <TrendingUp size={24} /> : <TrendingDown size={24} />}
                            {Math.abs(momData.asp.growth).toFixed(1)}%
                          </span>
                        </div>
                        <p style={{ color: 'var(--text-secondary)', marginTop: '0.5rem' }}>vs {formatCurrency(momData.asp.prev)} in {momData.prevMonth}</p>
                      </div>
                    </div>

                    <div className="card" style={{ marginTop: '2rem' }}>
                      <div className="card-header">
                        <h3 className="card-title">Channel-wise Growth</h3>
                      </div>
                      <div className="table-wrapper">
                        <table>
                          <thead>
                            <tr>
                              <th>Channel</th>
                              <th>Revenue ({momData.currentMonth})</th>
                              <th>Revenue ({momData.prevMonth})</th>
                              <th>Rev Growth</th>
                              <th>ASP ({momData.currentMonth})</th>
                              <th>ASP ({momData.prevMonth})</th>
                              <th>ASP Growth</th>
                            </tr>
                          </thead>
                          <tbody>
                            {momData.channelGrowth.map((ch, idx) => (
                              <tr key={idx}>
                                <td style={{ fontWeight: 600 }}>{ch.channel}</td>
                                <td>{formatCurrency(ch.currentRevenue)}</td>
                                <td style={{ color: 'var(--text-secondary)' }}>{formatCurrency(ch.prevRevenue)}</td>
                                <td style={{ color: ch.revenueGrowth >= 0 ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    {ch.revenueGrowth >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                                    {Math.abs(ch.revenueGrowth).toFixed(1)}%
                                  </div>
                                </td>
                                <td>{formatCurrency(ch.currentAsp)}</td>
                                <td style={{ color: 'var(--text-secondary)' }}>{formatCurrency(ch.prevAsp)}</td>
                                <td style={{ color: ch.aspGrowth >= 0 ? '#10b981' : '#ef4444', fontWeight: 600 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                    {ch.aspGrowth >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                                    {Math.abs(ch.aspGrowth).toFixed(1)}%
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {activePage === 'goals' && (
              <div className="dashboard-content">
                <Suspense fallback={<div className="card" style={{ padding: '1.5rem', color: '#c4b5fd' }}>Loading Business Planning...</div>}>
                  <BusinessPlanningPanel
                    salesData={nonDateFilteredSalesData}
                    goals={GOALS}
                    selectedMonth={selectedMonth}
                  />
                </Suspense>
                <div className="card" style={{ marginBottom: '2rem', textAlign: 'center', padding: '2rem' }}>
                  <h2 style={{ marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Target vs Achievement For FY 2026-2027</h2>
                  <p style={{ color: 'var(--text-secondary)' }}>
                    Comparing actual performance against goals for <strong>{selectedMonth.length === 0 ? 'All Months' : selectedMonth.join(', ')}</strong> ({
                      selectedMonth.length === 0 
                        ? 'FY 2026-2027' 
                        : selectedMonth.every(m => ['January', 'February', 'March'].includes(m)) ? '2027' : '2026'
                    })
                  </p>
                </div>

                {goalMetrics ? (
                  <div className="dashboard-grid grid-split-2">
                    {/* Revenue Goal */}
                    <div className="card metric-card goal-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginBottom: '1rem' }}>
                      <h3 className="goal-title">Revenue Target</h3>
                      <Target size={24} color="var(--accent-color)" />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                        <div>
                          <div className="goal-value desktop-only">{formatCurrency(goalMetrics.actual.revenue)}</div>
                          <div className="goal-value mobile-only">{formatShortCurrency(goalMetrics.actual.revenue)}</div>
                          <div className="goal-label">Achieved</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div className="goal-target desktop-only">{formatCurrency(goalMetrics.target.revenue)}</div>
                          <div className="goal-target mobile-only">{formatShortCurrency(goalMetrics.target.revenue)}</div>
                          <div className="goal-label">Goal</div>
                        </div>
                      </div>
                      <div className="goal-progress-bg">
                        <div className="goal-progress-bar" style={{ width: `${Math.min((goalMetrics.actual.revenue / goalMetrics.target.revenue) * 100, 100)}%`, background: goalMetrics.actual.revenue >= goalMetrics.target.revenue ? '#10b981' : 'var(--accent-color)' }}></div>
                      </div>
                      <div className="goal-footer" style={{ color: goalMetrics.actual.revenue >= goalMetrics.target.revenue ? '#10b981' : '#f59e0b' }}>
                        <span>{((goalMetrics.actual.revenue / goalMetrics.target.revenue) * 100).toFixed(1)}% Completed</span>
                        <span className="desktop-only">{goalMetrics.actual.revenue < goalMetrics.target.revenue ? `${formatCurrency(goalMetrics.target.revenue - goalMetrics.actual.revenue)} Left` : 'Goal Exceeded!'}</span>
                        <span className="mobile-only">{goalMetrics.actual.revenue < goalMetrics.target.revenue ? `${formatShortCurrency(goalMetrics.target.revenue - goalMetrics.actual.revenue)} Left` : 'Exceeded!'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Units Goal */}
                  <div className="card metric-card goal-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginBottom: '1rem' }}>
                      <h3 className="goal-title">Total Units Target</h3>
                      <ShoppingBag size={24} color="var(--accent-color)" />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                        <div>
                          <div className="goal-value desktop-only">{formatNumber(goalMetrics.actual.units)}</div>
                          <div className="goal-value mobile-only">{formatShortNumber(goalMetrics.actual.units)}</div>
                          <div className="goal-label">Sold</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div className="goal-target desktop-only">{formatNumber(goalMetrics.target.units)}</div>
                          <div className="goal-target mobile-only">{formatShortNumber(goalMetrics.target.units)}</div>
                          <div className="goal-label">Goal</div>
                        </div>
                      </div>
                      <div className="goal-progress-bg">
                        <div className="goal-progress-bar" style={{ width: `${Math.min((goalMetrics.actual.units / goalMetrics.target.units) * 100, 100)}%`, background: goalMetrics.actual.units >= goalMetrics.target.units ? '#10b981' : 'var(--accent-color)' }}></div>
                      </div>
                      <div className="goal-footer" style={{ color: goalMetrics.actual.units >= goalMetrics.target.units ? '#10b981' : '#f59e0b' }}>
                        <span>{((goalMetrics.actual.units / goalMetrics.target.units) * 100).toFixed(1)}% Completed</span>
                        <span className="desktop-only">{goalMetrics.actual.units < goalMetrics.target.units ? `${formatNumber(goalMetrics.target.units - goalMetrics.actual.units)} Left` : 'Goal Exceeded!'}</span>
                        <span className="mobile-only">{goalMetrics.actual.units < goalMetrics.target.units ? `${formatShortNumber(goalMetrics.target.units - goalMetrics.actual.units)} Left` : 'Exceeded!'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Apparel Goal */}
                  <div className="card metric-card goal-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginBottom: '1rem' }}>
                      <h3 className="goal-title">Apparel Target (Units)</h3>
                      <Layers size={24} color="var(--accent-color)" />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                        <div>
                          <div className="goal-value desktop-only">{formatNumber(goalMetrics.actual.apparel)}</div>
                          <div className="goal-value mobile-only">{formatShortNumber(goalMetrics.actual.apparel)}</div>
                          <div className="goal-label">Sold</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div className="goal-target desktop-only">{formatNumber(goalMetrics.target.apparel)}</div>
                          <div className="goal-target mobile-only">{formatShortNumber(goalMetrics.target.apparel)}</div>
                          <div className="goal-label">Goal</div>
                        </div>
                      </div>
                      <div className="goal-progress-bg">
                        <div className="goal-progress-bar" style={{ width: `${Math.min((goalMetrics.actual.apparel / goalMetrics.target.apparel) * 100, 100)}%`, background: goalMetrics.actual.apparel >= goalMetrics.target.apparel ? '#10b981' : 'var(--accent-color)' }}></div>
                      </div>
                      <div className="goal-footer" style={{ color: goalMetrics.actual.apparel >= goalMetrics.target.apparel ? '#10b981' : '#f59e0b' }}>
                        <span>{((goalMetrics.actual.apparel / goalMetrics.target.apparel) * 100).toFixed(1)}% Completed</span>
                        <span className="desktop-only">{goalMetrics.actual.apparel < goalMetrics.target.apparel ? `${formatNumber(goalMetrics.target.apparel - goalMetrics.actual.apparel)} Left` : 'Goal Exceeded!'}</span>
                        <span className="mobile-only">{goalMetrics.actual.apparel < goalMetrics.target.apparel ? `${formatShortNumber(goalMetrics.target.apparel - goalMetrics.actual.apparel)} Left` : 'Exceeded!'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Footwear Goal */}
                  <div className="card metric-card goal-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginBottom: '1rem' }}>
                      <h3 className="goal-title">Footwear Target (Units)</h3>
                      <ShoppingBag size={24} color="var(--accent-color)" />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', width: '100%' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                        <div>
                          <div className="goal-value desktop-only">{formatNumber(goalMetrics.actual.footwear)}</div>
                          <div className="goal-value mobile-only">{formatShortNumber(goalMetrics.actual.footwear)}</div>
                          <div className="goal-label">Sold</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div className="goal-target desktop-only">{formatNumber(goalMetrics.target.footwear)}</div>
                          <div className="goal-target mobile-only">{formatShortNumber(goalMetrics.target.footwear)}</div>
                          <div className="goal-label">Goal</div>
                        </div>
                      </div>
                      <div className="goal-progress-bg">
                        <div className="goal-progress-bar" style={{ width: `${Math.min((goalMetrics.actual.footwear / goalMetrics.target.footwear) * 100, 100)}%`, background: goalMetrics.actual.footwear >= goalMetrics.target.footwear ? '#10b981' : 'var(--accent-color)' }}></div>
                      </div>
                      <div className="goal-footer" style={{ color: goalMetrics.actual.footwear >= goalMetrics.target.footwear ? '#10b981' : '#f59e0b' }}>
                        <span>{((goalMetrics.actual.footwear / goalMetrics.target.footwear) * 100).toFixed(1)}% Completed</span>
                        <span className="desktop-only">{goalMetrics.actual.footwear < goalMetrics.target.footwear ? `${formatNumber(goalMetrics.target.footwear - goalMetrics.actual.footwear)} Left` : 'Goal Exceeded!'}</span>
                        <span className="mobile-only">{goalMetrics.actual.footwear < goalMetrics.target.footwear ? `${formatShortNumber(goalMetrics.target.footwear - goalMetrics.actual.footwear)} Left` : 'Exceeded!'}</span>
                      </div>
                    </div>
                  </div>
                  
                  {/* ASP Comparison */}
                  <div className="card metric-card goal-card asp-card" style={{ gridColumn: 'span 2' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', marginBottom: '1rem' }}>
                      <h3 className="goal-title">ASP Performance</h3>
                      <TrendingUp size={24} color="var(--accent-color)" />
                    </div>
                    <div className="asp-comparison-container">
                       <div className="asp-side">
                         <div className="asp-value" style={{ color: goalMetrics.actual.asp >= goalMetrics.target.asp ? '#10b981' : '#ef4444' }}>
                           {formatCurrency(goalMetrics.actual.asp)}
                         </div>
                         <div className="goal-label">Actual ASP</div>
                       </div>
                       <div className="asp-vs">VS</div>
                       <div className="asp-side">
                         <div className="asp-value">
                           {formatCurrency(goalMetrics.target.asp)}
                         </div>
                         <div className="goal-label">Target ASP</div>
                       </div>
                    </div>
                  </div>

                  </div>
                ) : (
                  <div className="empty-state" style={{ height: '300px' }}>
                    <Target size={48} color="var(--accent-color)" />
                    <h2>No Target</h2>
                    <p style={{ color: 'var(--text-secondary)' }}>No target or goals have been configured for <strong>{selectedMonth}</strong> in this year.</p>
                  </div>
                )}

              </div>
            )}
          </div>
        )}
        </SectionErrorBoundary>
        
        {/* Special Premium Footer Section */}
        <footer style={{
          marginTop: '4rem',
          padding: '2rem 0 1rem 0',
          borderTop: '1px solid var(--card-border)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '1rem',
          color: 'var(--text-secondary)',
          fontSize: '0.85rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span>Developed by</span>
            <span style={{ 
              fontWeight: 700, 
              color: '#ffffff',
              background: 'linear-gradient(135deg, #ba54f5, #e14eca)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
              letterSpacing: '0.05em'
            }}>Engineers</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <span>© 2026 Purple United. All rights reserved.</span>
            <span style={{ opacity: 0.3 }}>|</span>
            <span style={{ 
              color: 'var(--accent-color)', 
              fontWeight: 600,
              textTransform: 'uppercase',
              fontSize: '0.75rem',
              letterSpacing: '0.1em'
            }}>Premium Business Analytics</span>
          </div>
        </footer>
      </main>

      {/* Custom Premium Validation Modal */}
      {validationModal.isOpen && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 99999,
          animation: 'fadeIn 0.25s ease-out'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '520px',
            margin: '1.5rem',
            padding: '2.5rem',
            background: 'rgba(30, 30, 40, 0.85)',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            boxShadow: '0 20px 40px rgba(0, 0, 0, 0.4), 0 0 100px rgba(186, 84, 245, 0.1)',
            borderRadius: '20px',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.5rem',
            animation: 'scaleIn 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)'
          }}>
            {/* Header Icon */}
            <div style={{
              margin: '0 auto',
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              background: 'rgba(239, 68, 68, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ef4444',
              boxShadow: '0 0 20px rgba(239, 68, 68, 0.15)'
            }}>
              <RefreshCw size={32} style={{ animation: 'spin-slow 6s linear infinite' }} />
            </div>

            {/* Title & Desc */}
            <div>
              <h3 style={{
                color: '#ffffff',
                fontSize: '1.35rem',
                fontWeight: 700,
                margin: '0 0 0.5rem 0'
              }}>
                Warning: Missing Column Data
              </h3>
              <p style={{
                color: 'var(--text-secondary)',
                fontSize: '0.95rem',
                lineHeight: '1.5',
                margin: 0
              }}>
                The uploaded file has missing or empty values for:
              </p>
            </div>

            {/* Badges List */}
            <div style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: '0.5rem',
              padding: '1rem',
              background: 'rgba(255, 255, 255, 0.03)',
              borderRadius: '12px',
              border: '1px solid rgba(255, 255, 255, 0.05)'
            }}>
              {validationModal.missingColumns.map((col, idx) => (
                <span key={idx} style={{
                  padding: '0.4rem 0.8rem',
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.25)',
                  borderRadius: '8px',
                  color: '#ff8d72',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  letterSpacing: '0.02em'
                }}>
                  {col}
                </span>
              ))}
            </div>

            {/* Prompt Text */}
            <p style={{
              color: '#ffffff',
              fontSize: '0.95rem',
              fontWeight: 500,
              margin: 0
            }}>
              Are you sure you want to go ahead without these columns?
            </p>

            {/* Action Buttons */}
            <div style={{
              display: 'flex',
              gap: '1rem',
              marginTop: '0.5rem'
            }}>
              <button
                onClick={validationModal.onCancel}
                className="upload-btn"
                style={{
                  flex: 1,
                  background: 'rgba(255, 255, 255, 0.05)',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  color: 'var(--text-primary)',
                  padding: '0.75rem 1.5rem',
                  borderRadius: '10px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease'
                }}
              >
                Cancel Upload
              </button>
              <button
                onClick={validationModal.onConfirm}
                className="upload-btn"
                style={{
                  flex: 1,
                  background: 'linear-gradient(135deg, #ef4444 0%, #ff8d72 100%)',
                  boxShadow: '0 4px 15px rgba(239, 68, 68, 0.3)',
                  color: '#ffffff',
                  padding: '0.75rem 1.5rem',
                  borderRadius: '10px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.2s ease'
                }}
              >
                Yes, Go Ahead
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phase 2A.2: Sales & Returns Upload Duplicate Preview Modal */}
      {duplicateUploadModal.isOpen && duplicateUploadModal.report && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          background: 'rgba(0, 0, 0, 0.72)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 10000,
          padding: '1rem'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '580px',
            padding: '2rem',
            background: 'rgba(30, 30, 47, 0.98)',
            border: '1px solid rgba(255, 193, 7, 0.35)',
            borderRadius: '16px',
            boxShadow: '0 10px 40px rgba(0, 0, 0, 0.5)'
          }}>
            <h3 style={{ color: '#ffd54f', margin: '0 0 0.5rem 0', fontSize: '1.25rem', fontWeight: 700 }}>
              Potential Duplicate Upload Detected
            </h3>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem 0', fontSize: '0.88rem' }}>
              Review the duplicate analysis for <strong>{duplicateUploadModal.report.fileName}</strong> ({duplicateUploadModal.report.rowCount} rows) before saving. Historical records will not be altered automatically.
            </p>

            <div style={{
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
              padding: '0.9rem 1rem',
              marginBottom: '1rem',
              fontSize: '0.82rem',
              color: '#e2e8f0',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '0.5rem'
            }}>
              <div><span style={{ color: 'var(--text-secondary)' }}>Upload Type:</span> <strong>{duplicateUploadModal.report.uploadType.toUpperCase()}</strong></div>
              <div><span style={{ color: 'var(--text-secondary)' }}>Checksum (SHA-256):</span> <code>{(duplicateUploadModal.report.fileChecksum || '').slice(0, 12)}...</code></div>
              <div><span style={{ color: 'var(--text-secondary)' }}>Confirmed Dup Lines:</span> <strong>{duplicateUploadModal.report.confirmedDuplicateLineCount}</strong></div>
              <div><span style={{ color: 'var(--text-secondary)' }}>Overlapping Dates:</span> <strong>{duplicateUploadModal.report.overlappingDates.length}</strong></div>
              {duplicateUploadModal.report.missingOrderIdCount > 0 && (
                <div style={{ gridColumn: '1 / -1', color: '#ffb74d' }}>
                  Ambiguous rows (no order-line ID): <strong>{duplicateUploadModal.report.missingOrderIdCount}</strong> (repeated SKUs preserved)
                </div>
              )}
            </div>

            <ul style={{ margin: '0 0 1.25rem 0', paddingLeft: '1.25rem', color: '#f8fafc', fontSize: '0.86rem', lineHeight: 1.55 }}>
              {duplicateUploadModal.report.warnings.map((w, i) => (
                <li key={i} style={{ marginBottom: '0.35rem' }}>{w}</li>
              ))}
            </ul>

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button
                onClick={duplicateUploadModal.onCancel}
                className="toggle-btn"
                style={{
                  flex: 1,
                  padding: '0.7rem 1.25rem',
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  color: '#ffffff',
                  borderRadius: '10px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cancel Upload
              </button>
              <button
                onClick={duplicateUploadModal.onConfirm}
                className="upload-btn"
                style={{
                  flex: 1,
                  padding: '0.7rem 1.25rem',
                  background: 'linear-gradient(135deg, #f59e0b 0%, #ef4444 100%)',
                  color: '#ffffff',
                  borderRadius: '10px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Proceed Anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Phase 2A.3: Safe Raw File Deletion Confirmation Modal */}
      {deleteFileModal.isOpen && deleteFileModal.file && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: '100%',
          height: '100%',
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 10001,
          padding: '1rem'
        }}>
          <div className="card" style={{
            width: '100%',
            maxWidth: '560px',
            padding: '2rem',
            background: 'rgba(30, 30, 47, 0.98)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            borderRadius: '16px',
            boxShadow: '0 10px 40px rgba(0, 0, 0, 0.55)'
          }}>
            <h3 style={{ color: '#ff8a80', margin: '0 0 0.5rem 0', fontSize: '1.25rem', fontWeight: 700 }}>
              Confirm File Deletion
            </h3>
            <p style={{ color: 'var(--text-secondary)', margin: '0 0 1rem 0', fontSize: '0.88rem' }}>
              Review the deletion impact carefully before removing this file from the dashboard.
            </p>

            <div style={{
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '10px',
              padding: '0.9rem 1rem',
              marginBottom: '1rem',
              fontSize: '0.84rem',
              color: '#e2e8f0',
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: '0.55rem'
            }}>
              <div style={{ gridColumn: '1 / -1' }}>
                <span style={{ color: 'var(--text-secondary)' }}>File Name:</span>{' '}
                <strong>{deleteFileModal.file.name}</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-secondary)' }}>Category:</span>{' '}
                <strong style={{ color: '#ba54f5' }}>{deleteFileModal.category}</strong>
              </div>
              <div>
                <span style={{ color: 'var(--text-secondary)' }}>Affected Records:</span>{' '}
                <strong>{formatNumber(deleteFileModal.totalRecords)}</strong>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <span style={{ color: 'var(--text-secondary)' }}>Date Range:</span>{' '}
                <strong>{deleteFileModal.dateRange}</strong>
              </div>
            </div>

            {deleteFileModal.chunkGroup.length > 1 && (
              <div style={{
                background: 'rgba(255, 193, 7, 0.1)',
                border: '1px solid rgba(255, 193, 7, 0.35)',
                borderRadius: '10px',
                padding: '0.75rem 1rem',
                marginBottom: '1rem',
                color: '#ffd54f',
                fontSize: '0.83rem',
                lineHeight: 1.5
              }}>
                <strong>Chunk-Group Protection Active:</strong> This file is part of a {deleteFileModal.chunkGroup.length}-part chunked upload. To prevent broken partial datasets, confirming will remove all {deleteFileModal.chunkGroup.length} parts together.
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button
                onClick={() => setDeleteFileModal({ isOpen: false, file: null, chunkGroup: [], category: 'Sales', totalRecords: 0, dateRange: 'Unknown', isDeleting: false })}
                disabled={deleteFileModal.isDeleting}
                className="toggle-btn"
                style={{
                  flex: 1,
                  padding: '0.7rem 1.25rem',
                  background: 'rgba(255, 255, 255, 0.06)',
                  border: '1px solid rgba(255, 255, 255, 0.14)',
                  color: '#ffffff',
                  borderRadius: '10px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                onClick={confirmSafeDeleteFile}
                disabled={deleteFileModal.isDeleting}
                className="upload-btn"
                style={{
                  flex: 1,
                  padding: '0.7rem 1.25rem',
                  background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                  color: '#ffffff',
                  borderRadius: '10px',
                  fontWeight: 600,
                  cursor: deleteFileModal.isDeleting ? 'not-allowed' : 'pointer',
                  opacity: deleteFileModal.isDeleting ? 0.65 : 1
                }}
              >
                {deleteFileModal.isDeleting
                  ? 'Deleting...'
                  : deleteFileModal.chunkGroup.length > 1
                    ? `Delete All ${deleteFileModal.chunkGroup.length} Parts`
                    : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
