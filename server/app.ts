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
  createCherryBatch,
  createEnrollment,
  createInventoryItem,
  createPurchase,
  createSalaryRecord,
  createStaffMember,
  createTransaction,
  deleteCherryBatch,
  deleteInventoryItem,
  deletePurchase,
  deleteSalaryRecord,
  deleteStaffMember,
  deleteTransaction,
  ensureSheetStructure,
  getConnectionStatus,
  getWorkspaceData,
  pushCogsToInventory,
  recordCreditPayment,
  recordEnrollmentPayment,
  recordPartyCreditPayment,
  updateCherryBatch,
  updateInventoryItem,
  updatePurchase,
  updateSettings,
  updateStaffMember,
} from './sheets.ts';

function sendError(res: express.Response, err: unknown, status = 400) {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(status).json({ error: message });
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  // Prevent Vercel CDN or browser caches from storing authenticated API payloads
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // If a serverless platform (e.g. Vercel) already read req.body, normalize string/Buffer or skip stream re-read.
  app.use((req, _res, next) => {
    const anyReq = req as unknown as { body?: unknown; _body?: boolean };
    if (anyReq.body !== undefined) {
      if (typeof anyReq.body === 'string') {
        try {
          anyReq.body = anyReq.body ? JSON.parse(anyReq.body) : {};
          anyReq._body = true;
        } catch {
          // Let express.json handle malformed JSON errors consistently
        }
      } else if (Buffer.isBuffer(anyReq.body)) {
        try {
          const text = anyReq.body.toString('utf8');
          anyReq.body = text ? JSON.parse(text) : {};
          anyReq._body = true;
        } catch {
          // Let express.json handle malformed JSON errors consistently
        }
      } else if (typeof anyReq.body === 'object' && anyReq.body !== null) {
        anyReq._body = true;
      }
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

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

  app.post('/api/staff', requireAdminAuth, async (req, res) => {
    try {
      const created = await createStaffMember(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/staff/:id', requireAdminAuth, async (req, res) => {
    try {
      const updated = await updateStaffMember(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/staff/:id', requireAdminAuth, async (req, res) => {
    try {
      await deleteStaffMember(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/salary', requireAdminAuth, async (req, res) => {
    try {
      const created = await createSalaryRecord(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/salary/:id', requireAdminAuth, async (req, res) => {
    try {
      await deleteSalaryRecord(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/purchases', requireAdminAuth, async (req, res) => {
    try {
      const created = await createPurchase(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/purchases/:id', requireAdminAuth, async (req, res) => {
    try {
      const updated = await updatePurchase(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/purchases/:id', requireAdminAuth, async (req, res) => {
    try {
      await deletePurchase(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/credit/party-payment', requireAdminAuth, async (req, res) => {
    try {
      const result = await recordPartyCreditPayment(req.body);
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/credit/:id/payment', requireAdminAuth, async (req, res) => {
    try {
      const result = await recordCreditPayment(req.params.id, req.body);
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/cherry-batches', requireAdminAuth, async (req, res) => {
    try {
      const created = await createCherryBatch(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/cherry-batches/:id', requireAdminAuth, async (req, res) => {
    try {
      const updated = await updateCherryBatch(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/cherry-batches/:id', requireAdminAuth, async (req, res) => {
    try {
      await deleteCherryBatch(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/cherry-batches/push-inventory', requireAdminAuth, async (req, res) => {
    try {
      const item = await pushCogsToInventory(req.body);
      res.status(201).json(item);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const status =
        typeof (err as { status?: unknown })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      sendError(res, err, status);
    }
  );

  return app;
}
