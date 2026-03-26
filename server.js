const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
// Removed googleapis (legacy): no Google integrations remain



const app = express();
app.set('trust proxy', 1);
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const compression = require('compression');
const crypto = require('crypto');
const pino = require('pino');
const client = require('prom-client');
// const { apiProxy } = require('./services/apiProxy'); // not used directly in server.js

// Helmet with conditional HSTS
// We only send HSTS when the request is HTTPS and the host is vendroom.ru,
// so that http://213.35.123.50:3002 works without forced HTTPS.
const cspDirectives = {
  "default-src": ["'self'"],
  "script-src": ["'self'", "'unsafe-inline'", "https://code.jquery.com", "https://cdn.jsdelivr.net", "https://api-maps.yandex.ru"],
  "style-src": ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://fonts.googleapis.com", "https://fonts.gstatic.com"],
  "font-src": ["'self'", "https://cdn.jsdelivr.net", "https://fonts.gstatic.com", "https://fonts.googleapis.com"],
  "frame-src": ["'self'", "https://rutube.ru"],
  "img-src": ["'self'", "data:", "https://*", "https://*.maps.yandex.net", "https://*.yandex.net"],
  "connect-src": ["'self'", "https://cdn.jsdelivr.net", "https://n8n.vendroom.ru", "https://api-maps.yandex.ru", "https://geocode-maps.yandex.ru", "https://*.maps.yandex.net", "https://*.yandex.net"]
};

const routeJournalCspHeader = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://code.jquery.com https://cdn.jsdelivr.net https://api-maps.yandex.ru https://yastatic.net https://*.yastatic.net",
  "script-src-elem 'self' 'unsafe-inline' 'unsafe-eval' https://code.jquery.com https://cdn.jsdelivr.net https://api-maps.yandex.ru https://yastatic.net https://*.yastatic.net",
  "style-src 'self' 'unsafe-inline' blob: https://cdn.jsdelivr.net https://fonts.googleapis.com https://fonts.gstatic.com https://yastatic.net https://*.yastatic.net",
  "font-src 'self' https://cdn.jsdelivr.net https://fonts.gstatic.com https://fonts.googleapis.com",
  "frame-src 'self' https://rutube.ru https://api-maps.yandex.ru",
  "child-src 'self' https://api-maps.yandex.ru",
  "img-src 'self' data: https://* https://*.maps.yandex.net https://*.yandex.net https://yastatic.net https://*.yastatic.net",
  "connect-src 'self' https://cdn.jsdelivr.net https://n8n.vendroom.ru https://api-maps.yandex.ru https://geocode-maps.yandex.ru https://suggest-maps.yandex.ru https://*.maps.yandex.net https://*.yandex.net https://yastatic.net https://*.yastatic.net",
  "worker-src 'self' blob:"
].join('; ');
app.use((req, res, next) => {
  const host = (req.hostname || '').toLowerCase();
  // Enable HSTS only for vendroom.ru and vendrum.ru (and their subdomains)
  const isVendDomain = /(^|\.)vendro(?:om|um)\.ru$/.test(host);
  const enableHsts = req.secure && isVendDomain;

  const csp = {
    useDefaults: true,
    directives: { ...cspDirectives }
  };
  // On non-secure origins (e.g., IP:port over HTTP), disable automatic upgrade to HTTPS
  if (!enableHsts) csp.directives['upgrade-insecure-requests'] = null;

  helmet({
    contentSecurityPolicy: csp,
    // Disable HSTS unless we're on HTTPS and vend*.ru
    hsts: enableHsts ? undefined : false,
    // Silence COOP/COEP/OAC warnings on non-secure origins
    crossOriginOpenerPolicy: enableHsts ? undefined : false,
    crossOriginEmbedderPolicy: enableHsts ? undefined : false,
    originAgentCluster: enableHsts ? undefined : false
  })(req, res, next);
});
// Compression with a filter: disable for creation_script.js to avoid proxy timeouts
// Also disable for video files to allow partial content (Range requests) to work properly
const compressionFilter = (req, res) => {
  try {
    if (req.path === '/creation_script.js') return false;
    // Disable compression for video files
    if (/\.(mp4|webm|mov)$/i.test(req.path)) return false;
  } catch (_) {}
  return compression.filter(req, res);
};
app.use(compression({ filter: compressionFilter }));
const logger = pino({ level: process.env.LOG_LEVEL || 'error' });
const REQUEST_LOG = (process.env.REQUEST_LOG || 'none').toLowerCase();
const port = process.env.PORT || 3002;

// --- Middleware ---
app.use(express.json({ limit: '1mb' }));
app.use('/aichat', require('./routes/aichat'));
// app.use(cors()); // disabled default-wide CORS; using allowlist below

// CORS whitelist via env CORS_ORIGINS (comma-separated)
const corsOrigins = (process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
if (corsOrigins.length) {
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (!origin) return next();
    if (corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
    return next();
  });
}


// Request ID + logging (mask sensitive query values)
function maskSensitiveInUrl(urlStr) {
  try {
    const u = new URL(urlStr, 'http://localhost');
    const SENSITIVE = new Set(['token', 'authorization', 'auth', 'idempotency-key', 'login', 'password']);
    for (const [k] of u.searchParams) {
      if (SENSITIVE.has(k.toLowerCase())) u.searchParams.set(k, '[redacted]');
    }
    // Return path+query only
    return u.pathname + (u.search || '');
  } catch (_) {
    return urlStr;
  }
}
if (REQUEST_LOG !== 'none') app.use((req, res, next) => {
  const rid = req.headers['x-request-id'] || crypto.randomUUID();
  req.id = rid;
  res.setHeader('x-request-id', rid);
  const started = Date.now();
  res.on('finish', () => {
    // Skip verbose logging for static asset requests (css, js, images, etc.).
    // These resources are served by express.static and do not need to clutter the log.
    const staticAssetRegex = /\.(?:css|js|mjs|map|png|jpg|jpeg|gif|svg|ico|webp|woff2?|ttf|eot)$/i;
    if (staticAssetRegex.test(req.originalUrl)) return;
    const safeUrl = maskSensitiveInUrl(req.originalUrl || '');
    logger.info({ rid, method: req.method, url: safeUrl, status: res.statusCode, ms: Date.now()-started }, 'request');
  });
  next();
});

const authLimiter = rateLimit({ windowMs: 15*60*1000, max: 100 });
app.use('/api/token', authLimiter);

// Rate limit for sensitive command endpoint (generous to avoid breaking UX)
const cmdLimiter = rateLimit({ windowMs: 60*1000, max: 60 });
app.use('/api/management/sendCommand', cmdLimiter);
app.use('/api/sendCommand', cmdLimiter);

// Idempotency middleware (optional): deduplicate POSTs with the same Idempotency-Key for 2 minutes
const idemCache = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of idemCache) {
    if (now - v.ts > 2*60*1000) idemCache.delete(k);
  }
}, 60*1000).unref();

app.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  const key = req.headers['idempotency-key'];
  if (!key) return next();
  const exists = idemCache.get(key);
  if (exists) {
    res.setHeader('Idempotency-Replayed', '1');
    return res.status(200).json(exists.payload);
  }
  const originalJson = res.json.bind(res);
  res.json = (payload) => {
    idemCache.set(key, { ts: Date.now(), payload });
    return originalJson(payload);
  };
  next();
});


// Metrics and health endpoints
client.collectDefaultMetrics();
app.get('/health', (req, res) => res.json({ status: 'ok' }));
app.get('/ready', (req, res) => res.json({ ready: true }));
app.get('/metrics', async (req, res) => {
  try {
    const token = process.env.METRICS_TOKEN;
    if (token) {
      const auth = req.headers.authorization || '';
      const expected = `Bearer ${token}`;
      if (auth !== expected) return res.status(401).json({ error: 'Unauthorized' });
    }
    res.set('Content-Type', client.register.contentType);
    res.end(await client.register.metrics());
  } catch (e) {
    res.status(500).json({ error: 'metrics error' });
  }
});

app.use('/api', require('./routes/terminals'));
app.use('/api', require('./routes/auth'));
app.use('/api', require('./routes/memberAuth'));
app.use('/api/users', require('./routes/users'));
// Legacy compatibility endpoints (e.g., /api/updateData used by some clients)
app.use('/api', require('./routes/legacy'));
app.use('/api/management', require('./routes/management'));
app.use('/api', require('./routes/machines'));
app.use('/api', require('./routes/creation'));
app.use('/api', require('./routes/reports'));
app.use('/api/telegram', require('./routes/telegram'));
app.use('/api/agent/memory', require('./routes/memory'));
app.use('/api/agent', require('./routes/agent'));
// Removed legacy Google Sheets routes
app.use('/api', require('./routes/ui'));
app.use('/api/db', require('./routes/db'));
app.use('/api/knowledge', require('./routes/knowledge'));
app.use('/api/sync', require('./routes/sync'));
app.use('/api/ingest', require('./routes/ingest'));
app.use('/api', require('./routes/machineVisibility'));
app.use('/api/inventory', require('./routes/inventory'));
app.use('/api/incassation', require('./routes/incassation'));
app.use('/api', require('./routes/routePlanner'));
app.use('/api/warehouse', require('./routes/warehouse'));
app.use('/api/data', require('./routes/dataExplorer'));
app.use('/api/export', require('./routes/export'));
app.use('/api/speedtest', require('./routes/speedtest'));
app.use('/api/credit-ledger', require('./routes/creditLedger'));
app.use('/api/terminal', require('./routes/terminal'));

// --- Gallery Endpoint ---
app.get('/api/gallery-content', async (req, res) => {
  try {
    const galleryPath = path.join(__dirname, 'public', 'gallery_assets');
    // Ensure directory exists
    if (!fs.existsSync(galleryPath)) {
      return res.json([]);
    }
    
    const files = await fs.promises.readdir(galleryPath);
    const validExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp4', '.webm', '.mov'];
    
    const mediaFiles = files.filter(file => {
      const ext = path.extname(file).toLowerCase();
      return validExtensions.includes(ext);
    });

    res.json(mediaFiles);
  } catch (error) {
    logger.error({ err: error.message }, 'gallery scan error');
    res.status(500).json({ error: 'Failed to load gallery' });
  }
});


// (moved earlier) legacy command path limiter already applied


// Serve static files from the 'public' directory
// Hint proxies/clients to close connection for this large file to avoid keep-alive timeouts
app.use((req, res, next) => {
  try { if (req.path === '/creation_script.js') res.setHeader('Connection', 'close'); } catch(_) {}
  try {
    if (req.path === '/route_journal.html' || req.path === '/route-journal') {
      res.setHeader('Content-Security-Policy', routeJournalCspHeader);
    }
  } catch (_) {}
  next();
});
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '7d',
  etag: true,
  setHeaders: (res, filePath) => {
    try {
      if (filePath.endsWith('.html')) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        // Avoid stale HTML in clients; allow assets to be cached via maxAge, but HTML should revalidate
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        if (filePath.endsWith(path.join('public', 'route_journal.html'))) {
          res.setHeader('Content-Security-Policy', routeJournalCspHeader);
        }
      } else if (filePath.endsWith('.css')) {
        res.setHeader('Content-Type', 'text/css; charset=utf-8');
      } else if (filePath.endsWith('.js')) {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        // Force fresh fetch for agent bundles to avoid stale cached versions
        const criticalBundles = ['aichat-app.js', 'fab-controller.js', 'terminal.js'];
        if (criticalBundles.some(bundle => filePath.endsWith(bundle))) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
      } else if (filePath.endsWith('.json')) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
    } catch (e) { /* noop */ }
  }
}));

// --- HTML Routes ---
// Serve config file at a stable path for client fallback
const fs = require('fs');
app.get('/vendroom-ui-config.json', (req, res) => {
  try{
    const p = path.join(__dirname, 'vendroom-ui-config.json');
    const raw = fs.readFileSync(p, 'utf8');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.send(raw);
  }catch(e){ res.status(404).json({ error: 'not_found' }); }
});
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

app.get('/dashboard', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dashboard.html'));
});

app.get('/aichat', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(__dirname, 'public', 'aiagent.html'));
});

app.get('/terminal', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.sendFile(path.join(__dirname, 'public', 'terminal.html'));
});





















// --- Fallback for SPA (important for client-side routing) ---
// 404 for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not Found' });
});

app.get('/inventory', (req, res) => { res.sendFile(path.join(__dirname, 'public', 'inventory.html')); });
app.get('/inventory-log', (req, res) => { res.sendFile(path.join(__dirname, 'public', 'inventory_log.html')); });
app.get('/route-journal', (req, res) => { res.sendFile(path.join(__dirname, 'public', 'route_journal.html')); });
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// --- Server Initialization ---
app.listen(port, () => {
  console.log(`Unified server listening at http://localhost:${port}`)
});

// Central error handler
app.use((err, req, res, next) => {
  logger.error({ rid: req.id, err: err.message, stack: err.stack }, 'unhandled');
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});
