import express from 'express';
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

  app.get('/api/status', async (_req, res) => {
    try {
      const status = await getConnectionStatus();
      res.json(status);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  app.post('/api/sheets/init', async (_req, res) => {
    try {
      await ensureSheetStructure(true);
      const data = await getWorkspaceData();
      res.json(data);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.get('/api/workspace', async (_req, res) => {
    try {
      const data = await getWorkspaceData();
      res.json(data);
    } catch (err) {
      sendError(res, err, 500);
    }
  });

  app.put('/api/settings', async (req, res) => {
    try {
      const updated = await updateSettings(req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/inventory', async (req, res) => {
    try {
      const created = await createInventoryItem(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.put('/api/inventory/:id', async (req, res) => {
    try {
      const updated = await updateInventoryItem(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/inventory/:id/adjust', async (req, res) => {
    try {
      const updated = await adjustInventoryStock(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/inventory/:id', async (req, res) => {
    try {
      await deleteInventoryItem(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/transactions', async (req, res) => {
    try {
      const created = await createTransaction(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.delete('/api/transactions/:id', async (req, res) => {
    try {
      await deleteTransaction(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/enrollments', async (req, res) => {
    try {
      const created = await createEnrollment(req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  app.post('/api/enrollments/:id/payment', async (req, res) => {
    try {
      const updated = await recordEnrollmentPayment(req.params.id, req.body);
      res.json(updated);
    } catch (err) {
      sendError(res, err, 400);
    }
  });

  return app;
}
