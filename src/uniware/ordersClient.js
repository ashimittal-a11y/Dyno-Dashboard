import { getAccessToken, invalidateToken } from './authClient.js';

const getBaseUrl = () => typeof window !== 'undefined' ? '/api/uniware' : 'https://purpleunited.unicommerce.com';

/**
 * Search Sale Orders in Uniware within a specified time window with automatic pagination and retry
 */
export async function searchSaleOrders({ fromDate, toDate, dateType = 'CREATED', status = null }) {
  let token = await getAccessToken();
  const url = `${getBaseUrl()}/services/rest/v1/oms/saleOrder/search`;

  let allElements = [];
  let displayStart = 0;
  const displayLength = 500;
  let hasMore = true;

  while (hasMore) {
    const payload = {
      fromDate,
      toDate,
      dateType,
      searchOptions: {
        displayStart,
        displayLength
      }
    };
    if (status) {
      payload.status = status;
    }
    const body = JSON.stringify(payload);

    let success = false;
    let attempts = 0;

    while (!success && attempts < 3) {
      attempts++;
      try {
        let response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body
        });

        if (response.status === 401) {
          invalidateToken();
          token = await getAccessToken(true);
          response = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Accept': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body
          });
        }

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Uniware searchSaleOrders HTTP ${response.status}: ${errorText}`);
        }

        const data = await response.json();
        const elements = data.elements || [];
        allElements.push(...elements);

        if (elements.length < displayLength || allElements.length >= (data.totalRecords || 0)) {
          hasMore = false;
        } else {
          displayStart += displayLength;
        }
        success = true;
      } catch (err) {
        if (attempts >= 3) {
          console.error(`[Uniware Search] Failed page at ${displayStart} after 3 attempts:`, err.message);
          hasMore = false;
        } else {
          invalidateToken();
          token = await getAccessToken(true);
          await new Promise(r => setTimeout(r, 600 * attempts));
        }
      }
    }
  }

  const orderCodes = allElements.map(el => el.code);

  return {
    orderCodes,
    elements: allElements
  };
}

/**
 * Fetch full details for a single Sale Order by code with automatic retry
 */
export async function getSaleOrder(code, retryCount = 2) {
  let attempts = 0;
  while (attempts <= retryCount) {
    attempts++;
    try {
      let token = await getAccessToken();
      const url = `${getBaseUrl()}/services/rest/v1/oms/saleorder/get`;
      const body = JSON.stringify({ code: String(code).trim() });

      let response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body
      });

      if (response.status === 401) {
        invalidateToken();
        token = await getAccessToken(true);
        response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body
        });
      }

      if (!response.ok) {
        throw new Error(`Uniware getSaleOrder HTTP ${response.status}`);
      }

      const data = await response.json();
      if (!data.successful || !data.saleOrderDTO) {
        throw new Error(`Uniware getSaleOrder unsuccessful: ${data.message || 'No saleOrderDTO'}`);
      }

      return data.saleOrderDTO;
    } catch (err) {
      if (attempts > retryCount) {
        throw err;
      }
      invalidateToken();
      await new Promise(r => setTimeout(r, 400 * attempts));
    }
  }
}

/**
 * Fetch multiple Sale Orders with controlled concurrency and resilient retry
 */
export async function fetchSaleOrdersWithConcurrency(orderCodes, concurrency = 6) {
  const results = [];
  const failures = [];
  const queue = [...orderCodes];

  async function worker() {
    while (queue.length > 0) {
      const code = queue.shift();
      if (!code) break;

      try {
        const order = await getSaleOrder(code, 2);
        results.push(order);
      } catch (err) {
        console.error(`Failed to fetch order ${code}:`, err.message);
        failures.push({ code, error: err.message });
      }
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, orderCodes.length) }, () => worker());
  await Promise.all(workers);

  return {
    orders: results,
    failures
  };
}

/**
 * Cancelled orders must NOT be fetched from Uniware per strict project policy.
 * Cancellation data is exclusively sourced from manually uploaded Excel files.
 */
export async function searchCancelledOrders() {
  console.warn('[ordersClient] searchCancelledOrders called but Uniware cancellation queries are strictly disabled per project data policy.');
  return { orderCodes: [], orders: [] };
}

/**
 * Search Returns in Uniware (CIR or RTO)
 */
export async function searchReturnOrders({ returnType = 'CIR', createdFrom, createdTo }) {
  const token = await getAccessToken();
  const url = `${getBaseUrl()}/services/rest/v1/oms/return/search`;
  const payload = {
    returnType,
    createdFrom,
    createdTo
  };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Authorization': `Bearer ${token}`,
      'Facility': '9'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Return search failed: HTTP ${response.status}`);
  }

  const data = await response.json();
  return data.returnOrders || [];
}

/**
 * Get return details for a CIR or RTO order
 */
export async function getReturnDetail(code, returnType = 'CIR') {
  const token = await getAccessToken();
  const url = `${getBaseUrl()}/services/rest/v1/oms/return/get`;
  const payload = returnType === 'CIR' ? { reversePickupCode: code } : { shipmentCode: code };

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'Authorization': `Bearer ${token}`,
      'Facility': '9'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Return get failed: HTTP ${response.status}`);
  }

  return await response.json();
}

