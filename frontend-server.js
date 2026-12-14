import express from 'express';
import compression from 'compression';
import { createProxyMiddleware } from 'http-proxy-middleware';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 8080;
const BACKEND_URL = process.env.BACKEND_URL || 'https://backend-production-bbaa.up.railway.app';

console.log(`[Frontend Server] Starting on port ${PORT}...`);

// Defensive HTTP security headers on frontend responses
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// High-speed gzip/deflate compression for static assets and API proxy responses
app.use(compression({
  threshold: 1024 // Compress any response larger than 1KB
}));

// Unauthenticated browser-to-Uniware proxy permanently disabled (DYNO 2.0 Phase 2A.1)
app.use('/api/uniware', (req, res) => {
  res.status(403).json({
    success: false,
    code: 'PROXY_DISABLED',
    error: 'Direct Uniware proxy access is disabled. Use authenticated backend endpoints.'
  });
});

// Proxy /api -> Railway Python Backend (preserving /api prefix under http-proxy-middleware v3)
app.use('/api', createProxyMiddleware({
  target: BACKEND_URL,
  changeOrigin: true,
  pathRewrite: (path) => `/api${path}`,
  timeout: 90000
}));

// Serve Vite build output with caching headers
app.use(express.static(path.join(__dirname, 'dist'), {
  maxAge: '7d', // Cache static hashed JS/CSS assets for 7 days
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('index.html')) {
      // Never cache index.html so updates are immediate
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    }
  }
}));

// SPA Fallback: All other routes serve index.html
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Frontend Server] Running on http://0.0.0.0:${PORT}`);
  console.log(`[Frontend Server] /api/uniware proxy disabled (backend-only Uniware policy enforced)`);
  console.log(`[Frontend Server] Proxying /api -> ${BACKEND_URL}`);
});
