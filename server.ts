import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from './server/sheets.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.use(express.json({ limit: '1mb' }));

function sendError(res: express.Response, err: unknown, status = 400) {
  const message = err instanceof Error ? err.message : 'Unexpected server error.';
  res.status(status).json({ error: message });
}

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

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`OuzCoffee&Co. server running on http://localhost:${PORT}`);
  });
}

startServer();
