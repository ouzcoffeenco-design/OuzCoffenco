import express from 'express';
import {
  clearFailedLogins,
  clearSessionCookie,
  createSessionToken,
  getAdminCredentials,
  getClientIp,
  isRateLimited,
  parseCookies,
  recordFailedLogin,
  requireAdminAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyAdminCredentials,
  verifySessionToken,
} from './auth.ts';
import {
  adjustInventoryStock,
  createEnrollment,
  createInventoryItem,
  createTransaction,
  deleteInventoryItem,
  deleteTransaction,
  ensureSheetStructure,
  getConnectionStatus,
  getWorkspaceData,
  recordEnrollmentPayment,
  updateInventoryItem,
  updateSettings,
} from './sheets.ts';

function sendError(res: express.Response, err: unknown, status = 400) {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(status).json({ error: message });
}

export function createApiApp(): express.Express {
  const app = express();

  // If a serverless platform (e.g. Vercel) already parsed req.body, skip re-reading stream.
  app.use((req, _res, next) => {
    const anyReq = req as unknown as { body?: unknown; _body?: boolean };
    if (anyReq.body !== undefined) {
      anyReq._body = true;
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  // Public auth endpoints
  app.get('/api/auth/session', (req, res) => {
    const creds = getAdminCredentials();
    const cookies = parseCookies(req.headers.cookie);
    const session = verifySessionToken(cookies[SESSION_COOKIE_NAME]);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      authenticated: Boolean(session),
      adminConfigured: creds.configured,
      username: session ? session.u : undefined,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const creds = getAdminCredentials();
    if (!creds.configured) {
      res.status(503).json({
        error:
          'Admin login is not configured. Set ADMIN_USERNAME and ADMIN_PASSWORD in your environment secrets.',
      });
      return;
    }

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      res.status(429).json({
        error: 'Too many failed login attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!username.trim() || !password) {
      res.status(400).json({ error: 'Please enter both username and password.' });
      return;
    }

    if (!verifyAdminCredentials(username, password)) {
      recordFailedLogin(ip);
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    clearFailedLogins(ip);
    const token = createSessionToken(creds.username);
    setSessionCookie(req, res, token);
    res.json({
      authenticated: true,
      adminConfigured: true,
      username: creds.username,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // All data and operational routes require single-admin authentication
  app.get('/api/status', requireAdminAuth, async (_req, res) => {
    try {
      const status = await getConnectionStatus();
      res.json(status);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  app.post('/api/sheets/init', requireAdminAuth, async (_req, res) => {
    try {
      await ensureSheetStructure(true);
      const data = await getWorkspaceData();
      res.json(data);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.get('/api/workspace', requireAdminAuth, async (_req, res) => {
    try {
      const data = await getWorkspaceData();
      res.json(data);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  app.put('/api/settings', requireAdminAuth, async (req, res) => {
    try {
      const updated = await updateSettings(req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/inventory', requireAdminAuth, async (req, res) => {
    try {
      const created = await createInventoryItem(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/inventory/:id', requireAdminAuth, async (req, res) => {
    try {
      const updated = await updateInventoryItem(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/inventory/:id/adjust', requireAdminAuth, async (req, res) => {
    try {
      const updated = await adjustInventoryStock(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/inventory/:id', requireAdminAuth, async (req, res) => {
    try {
      await deleteInventoryItem(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/transactions', requireAdminAuth, async (req, res) => {
    try {
      const created = await createTransaction(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/transactions/:id', requireAdminAuth, async (req, res) => {
    try {
      await deleteTransaction(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/enrollments', requireAdminAuth, async (req, res) => {
    try {
      const created = await createEnrollment(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/enrollments/:id/payment', requireAdminAuth, async (req, res) => {
    try {
      const updated = await recordEnrollmentPayment(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  return app;
}
