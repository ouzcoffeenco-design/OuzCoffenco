import express from 'express';
import {
  type AuthenticatedRequest,
  clearFailedLogins,
  clearSessionCookie,
  createSessionToken,
  getAdminCredentials,
  getClientIp,
  isRateLimited,
  parseCookies,
  recordFailedLogin,
  requireAdminOnly,
  requireAuth,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyAdminCredentials,
  verifySessionToken,
} from './auth.ts';
import {
  adjustInventoryStock,
  createCashBankEntry,
  createCherryBatch,
  createEnrollment,
  createInventoryItem,
  createPurchase,
  createSalaryRecord,
  createStaffAccess,
  createStaffMember,
  createTransaction,
  deleteCashBankEntry,
  deleteCherryBatch,
  deleteInventoryItem,
  deletePurchase,
  deleteSalaryRecord,
  deleteStaffAccess,
  deleteStaffMember,
  deleteTransaction,
  ensureSheetStructure,
  getConnectionStatus,
  getWorkspaceData,
  isStaffSessionActive,
  pushCogsToInventory,
  recordCreditPayment,
  recordEnrollmentPayment,
  recordPartyCreditPayment,
  updateCherryBatch,
  updateEnrollment,
  updateInventoryItem,
  updatePurchase,
  updateSalaryRecord,
  updateSettings,
  updateStaffAccess,
  updateStaffMember,
  updateTransaction,
  verifyStaffPinLogin,
} from './sheets.ts';

function sendError(res: express.Response, err: unknown, status = 400) {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(status).json({ error: message });
}

function requireActiveAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  requireAuth(req, res, () => {
    const authReq = req as AuthenticatedRequest;
    const session = authReq.authSession;
    if (!session) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (session.role === 'staff') {
      void isStaffSessionActive(session.u)
        .then((active) => {
          if (!active) {
            clearSessionCookie(req, res);
            res.status(401).json({ error: 'Staff access account is inactive or no longer exists.' });
            return;
          }
          next();
        })
        .catch(() => {
          res.status(503).json({ error: 'Unable to verify staff account status.' });
        });
      return;
    }
    next();
  });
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
  app.get('/api/auth/session', async (req, res) => {
    const creds = getAdminCredentials();
    const cookies = parseCookies(req.headers.cookie);
    const session = verifySessionToken(cookies[SESSION_COOKIE_NAME]);

    res.setHeader('Cache-Control', 'no-store');

    if (!session) {
      res.json({
        authenticated: false,
        adminConfigured: creds.configured,
      });
      return;
    }

    if (session.role === 'staff') {
      const stillActive = await isStaffSessionActive(session.u);
      if (!stillActive) {
        clearSessionCookie(req, res);
        res.json({
          authenticated: false,
          adminConfigured: creds.configured,
        });
        return;
      }
      res.json({
        authenticated: true,
        adminConfigured: creds.configured,
        role: 'staff',
        staffId: session.u,
        staffName: session.name,
      });
      return;
    }

    res.json({
      authenticated: true,
      adminConfigured: creds.configured,
      role: 'admin',
      username: session.u,
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const creds = getAdminCredentials();
    const mode = req.body?.mode === 'staff' ? 'staff' : 'admin';

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
      res.status(429).json({
        error: 'Too many failed login attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    if (mode === 'staff') {
      const staffId = typeof req.body?.staff_id === 'string' ? req.body.staff_id.trim() : '';
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

      if (!staffId || !pin) {
        res.status(400).json({ error: 'Please enter both Staff ID and PIN / Passcode.' });
        return;
      }

      try {
        const staff = await verifyStaffPinLogin(staffId, pin);
        if (!staff) {
          recordFailedLogin(ip);
          res.status(401).json({ error: 'Invalid Staff ID or PIN, or account is inactive.' });
          return;
        }

        clearFailedLogins(ip);
        const token = createSessionToken({
          role: 'staff',
          u: staff.staff_id,
          name: staff.staff_name,
        });
        setSessionCookie(req, res, token);
        res.json({
          authenticated: true,
          adminConfigured: creds.configured,
          role: 'staff',
          staffId: staff.staff_id,
          staffName: staff.staff_name,
        });
        return;
      } catch (err) {
        sendError(res, err, 500);
        return;
      }
    }

    if (!creds.configured) {
      res.status(503).json({
        error:
          'Admin login is not configured. Set ADMIN_USERNAME and ADMIN_PASSWORD in your environment secrets.',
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
    const token = createSessionToken({
      role: 'admin',
      u: creds.username,
      name: 'Admin',
    });
    setSessionCookie(req, res, token);
    res.json({
      authenticated: true,
      adminConfigured: true,
      role: 'admin',
      username: creds.username,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // Status & role-filtered Workspace data
  app.get('/api/status', requireActiveAuth, async (_req, res) => {
    try {
      const status = await getConnectionStatus();
      res.json(status);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  app.post('/api/sheets/init', requireAdminOnly, async (_req, res) => {
    try {
      await ensureSheetStructure(true);
      const data = await getWorkspaceData('admin');
      res.json(data);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.get('/api/workspace', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const role = authReq.authSession?.role || 'staff';
      const data = await getWorkspaceData(role);
      res.json(data);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  // Admin-only Settings & FY Setup
  app.put('/api/settings', requireAdminOnly, async (req, res) => {
    try {
      const updated = await updateSettings(req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Operational Inventory routes (Staff + Admin can add/edit/adjust; Admin-only delete)
  app.post('/api/inventory', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const created = await createInventoryItem(req.body, authReq.actor);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/inventory/:id', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const updated = await updateInventoryItem(req.params.id, req.body, authReq.actor);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/inventory/:id/adjust', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const updated = await adjustInventoryStock(req.params.id, req.body, authReq.actor);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/inventory/:id', requireAdminOnly, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      await deleteInventoryItem(req.params.id, authReq.actor);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Transactions (Staff can record Income/Sales only; Admin can record/edit/delete Income & Expenses)
  app.post('/api/transactions', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      if (authReq.authSession?.role === 'staff' && req.body?.type === 'Expense') {
        res.status(403).json({
          error: 'Staff accounts can only record sales entries, not business expenses.',
        });
        return;
      }
      const created = await createTransaction(req.body, authReq.actor);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/transactions/:id', requireAdminOnly, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const updated = await updateTransaction(req.params.id, req.body, authReq.actor);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/transactions/:id', requireAdminOnly, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      await deleteTransaction(req.params.id, authReq.actor);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Course Enrollments (Staff + Admin can enroll, edit enrollment details, and collect fee installments)
  app.post('/api/enrollments', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const created = await createEnrollment(req.body, authReq.actor);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/enrollments/:id', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const updated = await updateEnrollment(req.params.id, req.body, authReq.actor);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/enrollments/:id/payment', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const updated = await recordEnrollmentPayment(req.params.id, req.body, authReq.actor);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Admin-only Staff & Payroll management
  app.post('/api/staff', requireAdminOnly, async (req, res) => {
    try {
      const created = await createStaffMember(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/staff/:id', requireAdminOnly, async (req, res) => {
    try {
      const updated = await updateStaffMember(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/staff/:id', requireAdminOnly, async (req, res) => {
    try {
      await deleteStaffMember(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/salary', requireAdminOnly, async (req, res) => {
    try {
      const created = await createSalaryRecord(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/salary/:id', requireAdminOnly, async (req, res) => {
    try {
      const updated = await updateSalaryRecord(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/salary/:id', requireAdminOnly, async (req, res) => {
    try {
      await deleteSalaryRecord(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Purchases (Staff + Admin can add/edit; Admin-only delete)
  app.post('/api/purchases', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const created = await createPurchase(req.body, authReq.actor);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/purchases/:id', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const updated = await updatePurchase(req.params.id, req.body, authReq.actor);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/purchases/:id', requireAdminOnly, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      await deletePurchase(req.params.id, authReq.actor);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Admin-only Credit / Dues collection
  app.post('/api/credit/party-payment', requireAdminOnly, async (req, res) => {
    try {
      const result = await recordPartyCreditPayment(req.body);
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/credit/:id/payment', requireAdminOnly, async (req, res) => {
    try {
      const result = await recordCreditPayment(req.params.id, req.body);
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Red Cherry COGS (Staff + Admin can save/update/push; Admin-only delete)
  app.post('/api/cherry-batches', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const created = await createCherryBatch(req.body, authReq.actor);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/cherry-batches/:id', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const updated = await updateCherryBatch(req.params.id, req.body, authReq.actor);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/cherry-batches/:id', requireAdminOnly, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      await deleteCherryBatch(req.params.id, authReq.actor);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/cherry-batches/push-inventory', requireActiveAuth, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const item = await pushCogsToInventory(req.body, authReq.actor);
      res.status(201).json(item);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Admin-only Cash & Bank / Owner Capital Ledger
  app.post('/api/cash-bank', requireAdminOnly, async (req, res) => {
    try {
      const created = await createCashBankEntry(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/cash-bank/:id', requireAdminOnly, async (req, res) => {
    try {
      await deleteCashBankEntry(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  // Admin-only Staff Login Roster (Staff IDs & PINs)
  app.post('/api/staff-access', requireAdminOnly, async (req, res) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const created = await createStaffAccess(req.body, authReq.actor);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/staff-access/:id', requireAdminOnly, async (req, res) => {
    try {
      const updated = await updateStaffAccess(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/staff-access/:id', requireAdminOnly, async (req, res) => {
    try {
      await deleteStaffAccess(req.params.id);
      res.json({ ok: true });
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
