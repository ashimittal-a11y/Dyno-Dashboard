import * as XLSX from 'xlsx';
import defaultJulyCancellations from '../data/july_2026_cancellations.json';
import { normalizeChannelName } from '../sales/channelNormalization.js';
import { deduceCategoryAndDivisionFromCode, normalizeCategory, lookupItem } from '../sales/itemDirectory.js';

const STORAGE_KEY_PREFIX = 'dyno_cancellations_';

const ALL_MONTHS = [
  'april', 'may', 'june', 'july', 'august', 'september',
  'october', 'november', 'december', 'january', 'february', 'march'
];

/**
 * Normalizes a month key string (e.g. 'July', 'July 2026', 'jul')
 */
export const getMonthKey = (month, year = '2026') => {
  if (!month) return 'all';
  const cleanMonth = String(month).trim().toLowerCase();
  return `${cleanMonth}_${year}`;
};

/**
 * Load cancellations for a given month and year.
 * Aggregates all months if month is 'All' or 'All Months'.
 * Defaults to the pre-loaded July 2026 dataset if no custom data exists in localStorage for July.
 */
export const loadCancellations = (month = 'July', year = '2026') => {
  try {
    const mClean = String(month || 'all').trim().toLowerCase();

    // If 'All' or 'All Months', aggregate all available months for that year
    if (mClean === 'all' || mClean === 'all months' || mClean === '') {
      let aggregated = [];
      const seenItems = new Set();

      for (const m of ALL_MONTHS) {
        // November 2026 cancellation is strictly zero unless genuine manual upload exists
        if (m === 'november' && String(year || '2026') === '2026') {
          const key = `${STORAGE_KEY_PREFIX}november_${year}`;
          const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.some(r => r.is_manual_upload)) {
              parsed.filter(r => r.is_manual_upload).forEach(r => {
                const k = r.order_item_code || r.order_code || `${r.item_color}_${r.channel_name}_${Math.random()}`;
                if (!seenItems.has(k)) {
                  seenItems.add(k);
                  aggregated.push(r);
                }
              });
            }
          }
          continue;
        }

        const key = `${STORAGE_KEY_PREFIX}${m}_${year}`;
        const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            parsed.forEach(r => {
              const k = r.order_item_code || r.order_code || `${r.item_color}_${r.channel_name}_${Math.random()}`;
              if (!seenItems.has(k)) {
                seenItems.add(k);
                aggregated.push(r);
              }
            });
          }
        } else if (m === 'july' && (year === '2026' || !year)) {
          // Default seed for July if no custom file uploaded
          const julySeed = normalizeCancellationRows(defaultJulyCancellations, 'July', year);
          julySeed.forEach(r => {
            aggregated.push(r);
          });
        }
      }
      return aggregated;
    }

    // Specific single month requested: November 2026 strictly zero unless genuine manual upload exists
    if ((mClean === 'november' || mClean === 'nov') && String(year || '2026') === '2026') {
      const key = `${STORAGE_KEY_PREFIX}november_${year}`;
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.some(r => r.is_manual_upload)) {
          return parsed.filter(r => r.is_manual_upload);
        }
      }
      return [];
    }

    const key = `${STORAGE_KEY_PREFIX}${getMonthKey(month, year)}`;
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }

    // Default seed for July
    if (mClean === 'july' || mClean === 'jul') {
      return normalizeCancellationRows(defaultJulyCancellations, 'July', year);
    }
  } catch (err) {
    console.error('Failed to load cancellations from localStorage:', err);
  }
  return [];
};

/**
 * Save cancellations array for a specific month and year into localStorage
 */
export const saveCancellations = (month, year, rows) => {
  try {
    const key = `${STORAGE_KEY_PREFIX}${getMonthKey(month, year)}`;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(rows));
    }
    return true;
  } catch (err) {
    console.error('Failed to save cancellations to localStorage:', err);
    return false;
  }
};

/**
 * Clear cancellations for a specific month and year
 */
export const clearCancellations = (month, year) => {
  try {
    const key = `${STORAGE_KEY_PREFIX}${getMonthKey(month, year)}`;
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
    return true;
  } catch (err) {
    console.error('Failed to clear cancellations from localStorage:', err);
    return false;
  }
};

/**
 * Normalizes raw cancellation rows from JSON/Excel
 */
export const normalizeCancellationRows = (rawRows, month = 'July', year = '2026') => {
  if (!Array.isArray(rawRows)) return [];

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  return rawRows.map(row => {
    const normalizedRow = {};
    for (const k in row) {
      const cleanKey = k.trim().toLowerCase().replace(/\s+/g, '_');
      normalizedRow[cleanKey] = row[k];
    }

    // Extract channel / marketplace
    const rawChannel = 
      normalizedRow.channel_name ||
      normalizedRow.channel_entry ||
      normalizedRow.channel ||
      normalizedRow.marketplace ||
      normalizedRow.platform ||
      normalizedRow.store ||
      normalizedRow.portal ||
      normalizedRow.source ||
      row['Channel Name'] ||
      row['Channel'] ||
      row['Marketplace'] ||
      row['Platform'] ||
      'Unknown';
    const channelName = normalizeChannelName(rawChannel);

    // Extract item color / SKU
    const itemColor = 
      normalizedRow.item_color || 
      normalizedRow.itemcolor || 
      normalizedRow.item_name ||
      normalizedRow.itemname ||
      row['Item Color'] || 
      row['Item Name'] ||
      row['Product Name'] ||
      '';

    const itemSku = 
      normalizedRow.item_sku || 
      normalizedRow.itemsku || 
      normalizedRow.sku || 
      normalizedRow.product_sku_code || 
      normalizedRow.barcode ||
      normalizedRow.product_code ||
      row['Item SKU'] || 
      row['SKU'] || 
      row['Barcode'] ||
      '';

    const finalSku = itemColor || itemSku || 'Unknown';

    // Extract Order Code & Item Code
    const orderCode = 
      normalizedRow.order_code ||
      normalizedRow.ordercode ||
      normalizedRow.order_id ||
      normalizedRow.orderid ||
      normalizedRow.order_no ||
      normalizedRow.orderno ||
      normalizedRow.display_order_code ||
      row['Order ID'] ||
      row['Order Code'] ||
      row['Order No'] ||
      row['Order Number'] ||
      row['Display Order Code'] ||
      '';

    const orderItemCode =
      normalizedRow.order_item_code ||
      normalizedRow.orderitemcode ||
      normalizedRow.item_code ||
      normalizedRow.itemcode ||
      normalizedRow.code ||
      row['Order Item Code'] ||
      row['Item Code'] ||
      '';

    // Extract units
    const unitsVal = 
      parseFloat(
        normalizedRow.units ?? 
        normalizedRow.qty ?? 
        normalizedRow.quantity ?? 
        normalizedRow.cancelled_units ?? 
        normalizedRow.cancelled_qty ?? 
        row['Units'] ?? 
        row['Qty'] ?? 
        row['Quantity'] ?? 
        row['Cancelled Units'] ?? 
        row['Cancelled Qty'] ?? 
        1
      ) || 1;

    // Extract selling price / value
    const priceVal = 
      parseFloat(
        normalizedRow.new_sp ?? 
        normalizedRow.selling_price ?? 
        normalizedRow.sp ?? 
        normalizedRow.price ?? 
        normalizedRow.total_price ?? 
        normalizedRow.total ?? 
        normalizedRow.amount ?? 
        normalizedRow.value ?? 
        row['New SP'] ?? 
        row['Selling Price'] ?? 
        row['Total Price'] ?? 
        row['Total'] ?? 
        row['Amount'] ?? 
        row['Price'] ?? 
        0
      ) || 0;

    // Extract and parse Date
    let dateObj = null;
    const rawDate = 
      normalizedRow.cancellation_date ||
      normalizedRow.cancelled_date ||
      normalizedRow.parseddate ||
      normalizedRow.parsed_date ||
      normalizedRow.date ||
      normalizedRow.order_date ||
      row['Cancellation Date'] ||
      row['Cancelled Date'] ||
      row['Date'] ||
      row['Order Date'];

    if (rawDate) {
      if (rawDate instanceof Date) {
        dateObj = rawDate;
      } else if (!isNaN(rawDate) && parseFloat(rawDate) > 40000) {
        // Excel numeric serial date conversion
        dateObj = new Date((parseFloat(rawDate) - 25569) * 86400 * 1000);
      } else {
        try {
          const parsed = new Date(rawDate);
          if (!isNaN(parsed.getTime())) dateObj = parsed;
        } catch {}
      }
    }

    let rowMonth = month;
    let rowYear = String(year || '2026');
    let formattedDate = 'Unknown';

    if (dateObj) {
      rowMonth = monthNames[dateObj.getMonth()];
      rowYear = String(dateObj.getFullYear());
      formattedDate = `${String(dateObj.getDate()).padStart(2, '0')} ${monthNames[dateObj.getMonth()].substring(0, 3)}`;
    }

    // Deduce Category & Division
    let division = 'APPAREL';
    let category = 'Unknown';

    if (normalizedRow.division || row['Division']) {
      division = String(normalizedRow.division || row['Division']).toUpperCase();
    }
    if (normalizedRow.categories || normalizedRow.category || row['Categories'] || row['Category']) {
      category = String(normalizedRow.categories || normalizedRow.category || row['Categories'] || row['Category']).trim();
    }

    if (category === 'Unknown' || !category) {
      const enrichment = lookupItem(itemSku, itemColor);
      if (enrichment && enrichment.categories && enrichment.categories !== 'Unknown') {
        category = enrichment.categories;
        if (enrichment.division) division = enrichment.division;
      } else {
        const deduced = deduceCategoryAndDivisionFromCode(itemColor || itemSku);
        if (deduced) {
          if (deduced.categories && deduced.categories !== 'Unknown') category = deduced.categories;
          if (deduced.division && division === 'APPAREL') division = deduced.division;
        }
      }
    }

    return {
      order_code: orderCode,
      order_item_code: orderItemCode,
      channel_name: channelName,
      raw_channel: rawChannel,
      item_color: itemColor || (itemSku || 'Unknown'),
      item_sku: itemSku,
      units: unitsVal,
      price: priceVal,
      new_sp: priceVal,
      priceVal: priceVal,
      cancellation_date: dateObj ? dateObj.toISOString() : null,
      parsedDate: dateObj ? dateObj.toISOString() : null,
      formattedDate: formattedDate,
      monthName: rowMonth,
      month: rowMonth,
      year: rowYear,
      fy: rowYear,
      division: division,
      categories: category,
      status: 'CANCELLED',
      is_cancellation: true,
      is_manual_upload: true
    };
  });
};

/**
 * Parse an uploaded Excel (.xlsx, .xls) or CSV file for Cancellations
 */
export const parseCancellationFile = (file, fallbackMonth = 'July', fallbackYear = '2026') => {
  return new Promise((resolve, reject) => {
    if (!file) {
      return reject(new Error('No file selected'));
    }

    const fileName = file.name || '';
    const months = [
      'january', 'february', 'march', 'april', 'may', 'june', 
      'july', 'august', 'september', 'october', 'november', 'december'
    ];
    let detectedMonth = fallbackMonth;
    let detectedYear = fallbackYear;

    const lowerName = fileName.toLowerCase();
    for (const m of months) {
      if (lowerName.includes(m)) {
        detectedMonth = m.charAt(0).toUpperCase() + m.slice(1);
        break;
      }
    }

    const yearMatch = fileName.match(/(202\d)/);
    if (yearMatch) {
      detectedYear = yearMatch[1];
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        const rawJson = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

        if (!rawJson || rawJson.length === 0) {
          throw new Error('The selected sheet is empty');
        }

        const normalized = normalizeCancellationRows(rawJson, detectedMonth, detectedYear);

        // If month was not found in filename, check if dates in rows have a detected month
        if (detectedMonth === fallbackMonth) {
          const rowWithMonth = normalized.find(r => r.monthName && r.monthName !== 'Unknown');
          if (rowWithMonth) {
            detectedMonth = rowWithMonth.monthName;
            detectedYear = rowWithMonth.year || detectedYear;
          }
        }

        const totalUnits = normalized.reduce((acc, r) => acc + r.units, 0);
        const totalPrice = normalized.reduce((acc, r) => acc + r.price, 0);
        const ordersCount = new Set(normalized.map(r => r.order_code).filter(Boolean)).size;

        saveCancellations(detectedMonth, detectedYear, normalized);

        resolve({
          success: true,
          fileName,
          month: detectedMonth,
          year: detectedYear,
          recordCount: normalized.length,
          ordersCount: ordersCount || normalized.length,
          totalUnits,
          totalPrice,
          rows: normalized
        });
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
};
