/**
 * Uniware OAuth 2.0 Authentication Client (Server / CLI Only).
 *
 * SECURITY POLICY (DYNO 2.0 Phase 2A.1):
 * - Direct browser authentication to Uniware is permanently disabled.
 * - All Uniware credentials must exist strictly in backend environment variables
 *   (UNIWARE_USERNAME, UNIWARE_PASSWORD, UNIWARE_URL) and never in frontend code.
 */

let tokenCache = null;

function getServerUniwareConfig() {
  if (typeof window !== 'undefined') {
    throw new Error(
      'Direct browser access to Uniware is disabled for security. Use the authenticated backend API (/api/sync).'
    );
  }
  const env = typeof process !== 'undefined' && process.env ? process.env : {};
  const baseUrl = (env.UNIWARE_URL || 'https://purpleunited.unicommerce.com').trim().replace(/\/+$/, '');
  const username = (env.UNIWARE_USERNAME || '').trim();
  const password = (env.UNIWARE_PASSWORD || '').trim();
  if (!username || !password) {
    throw new Error(
      'Uniware credentials are not configured. Set UNIWARE_USERNAME and UNIWARE_PASSWORD in backend environment variables.'
    );
  }
  return { baseUrl, username, password };
}

/**
 * Authenticate with Uniware OAuth 2.0 and obtain a bearer access token (backend/CLI only).
 */
export async function authenticate() {
  const { baseUrl, username, password } = getServerUniwareConfig();
  const url = `${baseUrl}/oauth/token?grant_type=password&client_id=my-trusted-client&username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      'Accept': 'application/json'
    }
  });

  if (!response.ok) {
    throw new Error(`Uniware authentication failed (HTTP ${response.status}).`);
  }

  const data = await response.json();
  const tokenReceivedAt = Date.now();
  const expiresAt = tokenReceivedAt + (data.expires_in * 1000);

  tokenCache = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    tokenReceivedAt,
    expiresAt
  };

  return tokenCache.accessToken;
}

/**
 * Get valid access token with auto-renewal guard (5-min buffer).
 */
export async function getAccessToken(forceRefresh = false) {
  const bufferMs = 5 * 60 * 1000;
  if (!forceRefresh && tokenCache && Date.now() < (tokenCache.expiresAt - bufferMs)) {
    return tokenCache.accessToken;
  }
  return await authenticate();
}

/**
 * Invalidate cached token.
 */
export function invalidateToken() {
  tokenCache = null;
}
