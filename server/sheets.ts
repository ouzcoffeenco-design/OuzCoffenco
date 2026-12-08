import crypto from 'node:crypto';
import { JWT } from 'google-auth-library';
import type {
  BusinessLine,
  ConnectionStatus,
  Enrollment,
  EnrollmentStatus,
  FinancialYearSettings,
  InventoryCategory,
  InventoryItem,
  StockMovement,
  StockMovementType,
  Transaction,
  TransactionType,
  WorkspaceData,
} from '../src/types.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

const TABS = {
  SETTINGS: 'Settings',
  INVENTORY: 'Inventory',
  TRANSACTIONS: 'Transactions',
  ENROLLMENTS: 'Enrollments',
  STOCK_MOVEMENTS: 'Stock_Movements',
} as const;

const TAB_HEADERS: Record<string, string[]> = {
  [TABS.SETTINGS]: ['key', 'value'],
  [TABS.INVENTORY]: [
    'id',
    'item_name',
    'category',
    'unit_size',
    'purchase_price',
    'selling_price',
    'current_stock',
    'low_stock_alert',
    'roast_batch',
    'roast_date',
    'expiry_date',
    'updated_at',
  ],
  [TABS.TRANSACTIONS]: [
    'id',
    'date',
    'type',
    'business_line',
    'category',
    'description',
    'item_id',
    'item_name',
    'quantity',
    'unit_price',
    'amount',
    'student_name',
    'course_name',
    'payment_method',
    'notes',
    'created_at',
  ],
  [TABS.ENROLLMENTS]: [
    'id',
    'enrollment_date',
    'student_name',
    'phone',
    'course_name',
    'total_fee',
    'paid_amount',
    'balance_due',
    'status',
    'notes',
    'created_at',
  ],
  [TABS.STOCK_MOVEMENTS]: [
    'id',
    'date',
    'item_id',
    'item_name',
    'movement_type',
    'quantity_change',
    'stock_after',
    'reference_id',
    'notes',
    'created_at',
  ],
};

interface EnvConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  sheetsId: string;
  missingEnvVars: string[];
}

let cachedJwtKey = '';
let cachedJwtClient: JWT | null = null;
const ensuredSheets = new Set<string>();

function extractSpreadsheetId(raw: string): string {
  const trimmed = raw.trim();
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

function normalizePrivateKey(raw: string): string {
  return raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n');
}

function getEnvConfig(): EnvConfig {
  const projectId = (process.env.GOOGLE_PROJECT_ID || '').trim();
  const clientEmail = (process.env.GOOGLE_CLIENT_EMAIL || '').trim();
  const privateKey = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY || '');
  const sheetsId = extractSpreadsheetId(process.env.GOOGLE_SHEETS_ID || '');

  const missingEnvVars: string[] = [];
  if (!projectId) missingEnvVars.push('GOOGLE_PROJECT_ID');
  if (!clientEmail) missingEnvVars.push('GOOGLE_CLIENT_EMAIL');
  if (!privateKey) missingEnvVars.push('GOOGLE_PRIVATE_KEY');
  if (!sheetsId) missingEnvVars.push('GOOGLE_SHEETS_ID');

  return {
    projectId,
    clientEmail,
    privateKey,
    sheetsId,
    missingEnvVars,
  };
}

function getJwtClient(cfg: EnvConfig): JWT {
  const fingerprint = crypto
    .createHash('sha256')
    .update(`${cfg.clientEmail}:${cfg.privateKey}`)
    .digest('hex');

  if (!cachedJwtClient || cachedJwtKey !== fingerprint) {
    cachedJwtClient = new JWT({
      email: cfg.clientEmail,
      key: cfg.privateKey,
      scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    cachedJwtKey = fingerprint;
  }

  return cachedJwtClient;
}

async function sheetsFetch<T>(
  cfg: EnvConfig,
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const client = getJwtClient(cfg);
  const tokenRes = await client.getAccessToken();
  const token = tokenRes?.token;
  if (!token) {
    throw new Error('Could not obtain Google Sheets access token from service account credentials.');
  }

  const url = `${SHEETS_API_BASE}/${encodeURIComponent(cfg.sheetsId)}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `Google Sheets API error (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

interface SpreadsheetMetadata {
  properties?: { title?: string };
  sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
}

interface BatchGetResponse {
  valueRanges?: Array<{ range?: string; values?: unknown[][] }>;
}

interface ValuesGetResponse {
  values?: unknown[][];
}

async function getSpreadsheetMetadata(cfg: EnvConfig): Promise<{
  title: string;
  sheetIds: Record<string, number>;
}> {
  const meta = await sheetsFetch<SpreadsheetMetadata>(
    cfg,
    '?fields=properties.title,sheets(properties(sheetId,title))'
  );
  const sheetIds: Record<string, number> = {};
  for (const s of meta.sheets || []) {
    const title = s.properties?.title;
    const sheetId = s.properties?.sheetId;
    if (title !== undefined && sheetId !== undefined) {
      sheetIds[title] = sheetId;
    }
  }
  return {
    title: meta.properties?.title || 'Connected Google Sheet',
    sheetIds,
  };
}

export async function ensureSheetStructure(force = false): Promise<{
  title: string;
  sheetIds: Record<string, number>;
}> {
  const cfg = getEnvConfig();
  if (cfg.missingEnvVars.length > 0) {
    throw new Error(`Missing environment variables: ${cfg.missingEnvVars.join(', ')}`);
  }

  const meta = await getSpreadsheetMetadata(cfg);
  if (!force && ensuredSheets.has(cfg.sheetsId)) {
    const allPresent = Object.values(TABS).every((tab) => meta.sheetIds[tab] !== undefined);
    if (allPresent) {
      return meta;
    }
  }

  const missingTabs = Object.values(TABS).filter((tab) => meta.sheetIds[tab] === undefined);

  if (missingTabs.length > 0) {
    await sheetsFetch(cfg, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({
          addSheet: { properties: { title } },
        })),
      }),
    });
  }

  const headerRanges = Object.values(TABS)
    .map((tab) => `ranges=${encodeURIComponent(`${tab}!1:2`)}`)
    .join('&');
  const headerData = await sheetsFetch<BatchGetResponse>(cfg, `/values:batchGet?${headerRanges}`);

  const updates: Array<{ range: string; values: unknown[][] }> = [];
  const tabList = Object.values(TABS);

  tabList.forEach((tab, index) => {
    const existingRows = headerData.valueRanges?.[index]?.values || [];
    const firstRow = existingRows[0] || [];
    if (firstRow.length === 0) {
      if (tab === TABS.SETTINGS) {
        updates.push({
          range: `${TABS.SETTINGS}!A1:B6`,
          values: [
            TAB_HEADERS[TABS.SETTINGS],
            ['fy_label', DEFAULT_SETTINGS.fy_label],
            ['fy_start_date', DEFAULT_SETTINGS.fy_start_date],
            ['fy_end_date', DEFAULT_SETTINGS.fy_end_date],
            ['currency', DEFAULT_SETTINGS.currency],
            ['business_name', DEFAULT_SETTINGS.business_name],
          ],
        });
      } else {
        updates.push({
          range: `${tab}!A1`,
          values: [TAB_HEADERS[tab]],
        });
      }
    }
  });

  if (updates.length > 0) {
    await sheetsFetch(cfg, '/values:batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: updates,
      }),
    });
  }

  const updatedMeta = missingTabs.length > 0 ? await getSpreadsheetMetadata(cfg) : meta;
  ensuredSheets.add(cfg.sheetsId);
  return updatedMeta;
}

function str(val: unknown): string {
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

function num(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function parseSettings(rows: unknown[][]): FinancialYearSettings {
  const map: Record<string, string> = {};
  for (let i = 1; i < rows.length; i++) {
    const k = str(rows[i]?.[0]);
    const v = str(rows[i]?.[1]);
    if (k) map[k] = v;
  }
  return {
    fy_label: map.fy_label || DEFAULT_SETTINGS.fy_label,
    fy_start_date: map.fy_start_date || DEFAULT_SETTINGS.fy_start_date,
    fy_end_date: map.fy_end_date || DEFAULT_SETTINGS.fy_end_date,
    currency: map.currency || DEFAULT_SETTINGS.currency,
    business_name: map.business_name || DEFAULT_SETTINGS.business_name,
  };
}

function parseInventory(rows: unknown[][]): InventoryItem[] {
  const items: InventoryItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    const itemName = str(r[1]);
    if (!id || !itemName) continue;
    const categoryRaw = str(r[2]);
    const category: InventoryCategory =
      categoryRaw === 'Coffee Beans' ||
      categoryRaw === 'Gadgets & Machines' ||
      categoryRaw === 'Institute Supplies'
        ? categoryRaw
        : 'Coffee Beans';

    items.push({
      id,
      item_name: itemName,
      category,
      unit_size: str(r[3]),
      purchase_price: num(r[4]),
      selling_price: num(r[5]),
      current_stock: num(r[6]),
      low_stock_alert: num(r[7]),
      roast_batch: str(r[8]),
      roast_date: str(r[9]),
      expiry_date: str(r[10]),
      updated_at: str(r[11]),
    });
  }
  return items.sort((a, b) => a.item_name.localeCompare(b.item_name));
}

function parseTransactions(rows: unknown[][]): Transaction[] {
  const list: Transaction[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const typeRaw = str(r[2]);
    const type: TransactionType = typeRaw === 'Expense' ? 'Expense' : 'Income';
    const blRaw = str(r[3]);
    const business_line: BusinessLine =
      blRaw === 'Barista Institute' ||
      blRaw === 'Coffee Beans' ||
      blRaw === 'Gadgets & Machines' ||
      blRaw === 'General Operations'
        ? blRaw
        : 'General Operations';

    list.push({
      id,
      date: str(r[1]),
      type,
      business_line,
      category: str(r[4]),
      description: str(r[5]),
      item_id: str(r[6]),
      item_name: str(r[7]),
      quantity: num(r[8]),
      unit_price: num(r[9]),
      amount: num(r[10]),
      student_name: str(r[11]),
      course_name: str(r[12]),
      payment_method: str(r[13]) || 'Cash',
      notes: str(r[14]),
      created_at: str(r[15]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

function parseEnrollments(rows: unknown[][]): Enrollment[] {
  const list: Enrollment[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const statusRaw = str(r[8]);
    const status: EnrollmentStatus =
      statusRaw === 'Paid' || statusRaw === 'Partial' || statusRaw === 'Pending'
        ? statusRaw
        : 'Pending';

    list.push({
      id,
      enrollment_date: str(r[1]),
      student_name: str(r[2]),
      phone: str(r[3]),
      course_name: str(r[4]),
      total_fee: num(r[5]),
      paid_amount: num(r[6]),
      balance_due: num(r[7]),
      status,
      notes: str(r[9]),
      created_at: str(r[10]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.enrollment_date.localeCompare(a.enrollment_date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

function parseStockMovements(rows: unknown[][]): StockMovement[] {
  const list: StockMovement[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const mtRaw = str(r[4]);
    const movement_type: StockMovementType =
      mtRaw === 'Sale' || mtRaw === 'Purchase' || mtRaw === 'Adjustment'
        ? mtRaw
        : 'Adjustment';

    list.push({
      id,
      date: str(r[1]),
      item_id: str(r[2]),
      item_name: str(r[3]),
      movement_type,
      quantity_change: num(r[5]),
      stock_after: num(r[6]),
      reference_id: str(r[7]),
      notes: str(r[8]),
      created_at: str(r[9]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

export async function getConnectionStatus(): Promise<ConnectionStatus> {
  const cfg = getEnvConfig();
  if (cfg.missingEnvVars.length > 0) {
    return {
      configured: false,
      connected: false,
      missingEnvVars: cfg.missingEnvVars,
      sheetId: cfg.sheetsId,
      sheetTitle: '',
      serviceAccountEmail: cfg.clientEmail,
      projectId: cfg.projectId,
      error: `Missing environment variable(s): ${cfg.missingEnvVars.join(', ')}`,
    };
  }

  try {
    const meta = await ensureSheetStructure(false);
    return {
      configured: true,
      connected: true,
      missingEnvVars: [],
      sheetId: cfg.sheetsId,
      sheetTitle: meta.title,
      serviceAccountEmail: cfg.clientEmail,
      projectId: cfg.projectId,
    };
  } catch (err) {
    return {
      configured: true,
      connected: false,
      missingEnvVars: [],
      sheetId: cfg.sheetsId,
      sheetTitle: '',
      serviceAccountEmail: cfg.clientEmail,
      projectId: cfg.projectId,
      error: err instanceof Error ? err.message : 'Unable to connect to Google Sheets.',
    };
  }
}

export async function getWorkspaceData(): Promise<WorkspaceData> {
  const cfg = getEnvConfig();
  if (cfg.missingEnvVars.length > 0) {
    return {
      status: {
        configured: false,
        connected: false,
        missingEnvVars: cfg.missingEnvVars,
        sheetId: cfg.sheetsId,
        sheetTitle: '',
        serviceAccountEmail: cfg.clientEmail,
        projectId: cfg.projectId,
        error: `Missing environment variable(s): ${cfg.missingEnvVars.join(', ')}`,
      },
      settings: { ...DEFAULT_SETTINGS },
      inventory: [],
      transactions: [],
      enrollments: [],
      stockMovements: [],
    };
  }

  try {
    const meta = await ensureSheetStructure(false);
    const ranges = [
      `${TABS.SETTINGS}!A1:B50`,
      `${TABS.INVENTORY}!A1:L5000`,
      `${TABS.TRANSACTIONS}!A1:P10000`,
      `${TABS.ENROLLMENTS}!A1:K5000`,
      `${TABS.STOCK_MOVEMENTS}!A1:J10000`,
    ]
      .map((r) => `ranges=${encodeURIComponent(r)}`)
      .join('&');

    const batch = await sheetsFetch<BatchGetResponse>(cfg, `/values:batchGet?${ranges}`);
    const vr = batch.valueRanges || [];

    return {
      status: {
        configured: true,
        connected: true,
        missingEnvVars: [],
        sheetId: cfg.sheetsId,
        sheetTitle: meta.title,
        serviceAccountEmail: cfg.clientEmail,
        projectId: cfg.projectId,
      },
      settings: parseSettings(vr[0]?.values || []),
      inventory: parseInventory(vr[1]?.values || []),
      transactions: parseTransactions(vr[2]?.values || []),
      enrollments: parseEnrollments(vr[3]?.values || []),
      stockMovements: parseStockMovements(vr[4]?.values || []),
    };
  } catch (err) {
    return {
      status: {
        configured: true,
        connected: false,
        missingEnvVars: [],
        sheetId: cfg.sheetsId,
        sheetTitle: '',
        serviceAccountEmail: cfg.clientEmail,
        projectId: cfg.projectId,
        error: err instanceof Error ? err.message : 'Failed to load workspace data from Google Sheets.',
      },
      settings: { ...DEFAULT_SETTINGS },
      inventory: [],
      transactions: [],
      enrollments: [],
      stockMovements: [],
    };
  }
}

async function appendRow(cfg: EnvConfig, tab: string, row: unknown[]): Promise<void> {
  await sheetsFetch(
    cfg,
    `/values/${encodeURIComponent(`${tab}!A1`)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values: [row] }),
    }
  );
}

async function updateRow(cfg: EnvConfig, range: string, row: unknown[]): Promise<void> {
  await sheetsFetch(cfg, `/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values: [row] }),
  });
}

async function getTabRows(cfg: EnvConfig, range: string): Promise<unknown[][]> {
  const res = await sheetsFetch<ValuesGetResponse>(cfg, `/values/${encodeURIComponent(range)}`);
  return res.values || [];
}

async function deleteRowById(cfg: EnvConfig, tab: string, id: string): Promise<void> {
  const meta = await ensureSheetStructure(false);
  const sheetId = meta.sheetIds[tab];
  if (sheetId === undefined) {
    throw new Error(`Sheet tab "${tab}" not found.`);
  }
  const rows = await getTabRows(cfg, `${tab}!A1:A10000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) {
    throw new Error(`Record ${id} was not found.`);
  }

  await sheetsFetch(cfg, ':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId,
              dimension: 'ROWS',
              startIndex: rowIndex,
              endIndex: rowIndex + 1,
            },
          },
        },
      ],
    }),
  });
}

export async function updateSettings(input: FinancialYearSettings): Promise<FinancialYearSettings> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const fyLabel = str(input.fy_label);
  const fyStart = str(input.fy_start_date);
  const fyEnd = str(input.fy_end_date);
  const currency = str(input.currency) || 'NPR';
  const businessName = str(input.business_name) || 'OuzCoffee&Co.';

  if (!fyLabel || !/^\d{4}-\d{2}-\d{2}$/.test(fyStart) || !/^\d{4}-\d{2}-\d{2}$/.test(fyEnd)) {
    throw new Error('Please provide a valid Financial Year label and YYYY-MM-DD start/end dates.');
  }
  if (fyStart >= fyEnd) {
    throw new Error('Financial Year end date must be after start date.');
  }

  await sheetsFetch(cfg, `/values/${encodeURIComponent(`${TABS.SETTINGS}!A1:B6`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({
      values: [
        TAB_HEADERS[TABS.SETTINGS],
        ['fy_label', fyLabel],
        ['fy_start_date', fyStart],
        ['fy_end_date', fyEnd],
        ['currency', currency],
        ['business_name', businessName],
      ],
    }),
  });

  return {
    fy_label: fyLabel,
    fy_start_date: fyStart,
    fy_end_date: fyEnd,
    currency,
    business_name: businessName,
  };
}

export interface InventoryInput {
  item_name: string;
  category: InventoryCategory;
  unit_size: string;
  purchase_price: number;
  selling_price: number;
  current_stock: number;
  low_stock_alert: number;
  roast_batch?: string;
  roast_date?: string;
  expiry_date?: string;
}

export async function createInventoryItem(input: InventoryInput): Promise<InventoryItem> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const itemName = str(input.item_name);
  if (!itemName) throw new Error('Item name is required.');

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const item: InventoryItem = {
    id: genId('INV'),
    item_name: itemName,
    category: input.category,
    unit_size: str(input.unit_size) || '1 unit',
    purchase_price: Math.max(0, num(input.purchase_price)),
    selling_price: Math.max(0, num(input.selling_price)),
    current_stock: Math.max(0, num(input.current_stock)),
    low_stock_alert: Math.max(0, num(input.low_stock_alert)),
    roast_batch: str(input.roast_batch),
    roast_date: str(input.roast_date),
    expiry_date: str(input.expiry_date),
    updated_at: now,
  };

  await appendRow(cfg, TABS.INVENTORY, [
    item.id,
    item.item_name,
    item.category,
    item.unit_size,
    item.purchase_price,
    item.selling_price,
    item.current_stock,
    item.low_stock_alert,
    item.roast_batch,
    item.roast_date,
    item.expiry_date,
    item.updated_at,
  ]);

  if (item.current_stock > 0) {
    await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
      genId('STK'),
      today,
      item.id,
      item.item_name,
      'Adjustment',
      item.current_stock,
      item.current_stock,
      item.id,
      'Initial stock added',
      now,
    ]);
  }

  return item;
}

export async function updateInventoryItem(id: string, input: InventoryInput): Promise<InventoryItem> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:L5000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) throw new Error('Inventory item not found.');

  const prevStock = num(rows[rowIndex][6]);
  const itemName = str(input.item_name);
  if (!itemName) throw new Error('Item name is required.');

  const now = new Date().toISOString();
  const item: InventoryItem = {
    id,
    item_name: itemName,
    category: input.category,
    unit_size: str(input.unit_size) || '1 unit',
    purchase_price: Math.max(0, num(input.purchase_price)),
    selling_price: Math.max(0, num(input.selling_price)),
    current_stock: Math.max(0, num(input.current_stock)),
    low_stock_alert: Math.max(0, num(input.low_stock_alert)),
    roast_batch: str(input.roast_batch),
    roast_date: str(input.roast_date),
    expiry_date: str(input.expiry_date),
    updated_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:L${sheetRowNum}`, [
    item.id,
    item.item_name,
    item.category,
    item.unit_size,
    item.purchase_price,
    item.selling_price,
    item.current_stock,
    item.low_stock_alert,
    item.roast_batch,
    item.roast_date,
    item.expiry_date,
    item.updated_at,
  ]);

  const diff = item.current_stock - prevStock;
  if (diff !== 0) {
    await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
      genId('STK'),
      now.slice(0, 10),
      item.id,
      item.item_name,
      'Adjustment',
      diff,
      item.current_stock,
      item.id,
      'Stock updated via item edit',
      now,
    ]);
  }

  return item;
}

export async function adjustInventoryStock(
  id: string,
  input: { mode: 'add' | 'subtract' | 'set'; quantity: number; notes?: string; date?: string }
): Promise<InventoryItem> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:L5000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) throw new Error('Inventory item not found.');

  const existing = parseInventory([TAB_HEADERS[TABS.INVENTORY], rows[rowIndex]])[0];
  const qty = Math.max(0, num(input.quantity));
  let nextStock = existing.current_stock;

  if (input.mode === 'add') {
    nextStock = existing.current_stock + qty;
  } else if (input.mode === 'subtract') {
    if (qty > existing.current_stock) {
      throw new Error(`Cannot subtract ${qty}; only ${existing.current_stock} in stock.`);
    }
    nextStock = existing.current_stock - qty;
  } else {
    nextStock = qty;
  }

  const diff = nextStock - existing.current_stock;
  const now = new Date().toISOString();
  const moveDate = str(input.date) || now.slice(0, 10);
  const updated: InventoryItem = {
    ...existing,
    current_stock: nextStock,
    updated_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:L${sheetRowNum}`, [
    updated.id,
    updated.item_name,
    updated.category,
    updated.unit_size,
    updated.purchase_price,
    updated.selling_price,
    updated.current_stock,
    updated.low_stock_alert,
    updated.roast_batch,
    updated.roast_date,
    updated.expiry_date,
    updated.updated_at,
  ]);

  if (diff !== 0) {
    await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
      genId('STK'),
      moveDate,
      updated.id,
      updated.item_name,
      'Adjustment',
      diff,
      updated.current_stock,
      updated.id,
      str(input.notes) || 'Manual stock adjustment',
      now,
    ]);
  }

  return updated;
}

export async function deleteInventoryItem(id: string): Promise<void> {
  const cfg = getEnvConfig();
  await deleteRowById(cfg, TABS.INVENTORY, id);
}

export interface TransactionInput {
  date: string;
  type: TransactionType;
  business_line: BusinessLine;
  category: string;
  description: string;
  item_id?: string;
  quantity?: number;
  unit_price?: number;
  amount: number;
  student_name?: string;
  course_name?: string;
  payment_method?: string;
  notes?: string;
}

export async function createTransaction(input: TransactionInput): Promise<Transaction> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  const type: TransactionType = input.type === 'Expense' ? 'Expense' : 'Income';
  const amount = num(input.amount);
  const quantity = Math.max(0, num(input.quantity));
  const unitPrice = Math.max(0, num(input.unit_price));

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Transaction date must be in YYYY-MM-DD format.');
  }
  if (amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }

  const now = new Date().toISOString();
  const txId = genId('TXN');
  let itemId = str(input.item_id);
  let itemName = '';

  if (itemId) {
    const invRows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:L5000`);
    const rowIndex = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === itemId);
    if (rowIndex === -1) {
      throw new Error('Selected inventory item was not found.');
    }
    const item = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[rowIndex]])[0];
    itemName = item.item_name;

    if (quantity > 0) {
      let nextStock = item.current_stock;
      let movementType: StockMovementType = 'Adjustment';
      let delta = 0;

      if (type === 'Income') {
        if (item.current_stock < quantity) {
          throw new Error(
            `Insufficient stock for ${item.item_name} (available: ${item.current_stock}, requested: ${quantity}).`
          );
        }
        nextStock = item.current_stock - quantity;
        movementType = 'Sale';
        delta = -quantity;
      } else if (type === 'Expense' && str(input.category) === 'Inventory Purchase') {
        nextStock = item.current_stock + quantity;
        movementType = 'Purchase';
        delta = quantity;
      }

      if (delta !== 0) {
        const nextPurchasePrice =
          type === 'Expense' && unitPrice > 0 ? unitPrice : item.purchase_price;
        const sheetRowNum = rowIndex + 1;
        await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:L${sheetRowNum}`, [
          item.id,
          item.item_name,
          item.category,
          item.unit_size,
          nextPurchasePrice,
          item.selling_price,
          nextStock,
          item.low_stock_alert,
          item.roast_batch,
          item.roast_date,
          item.expiry_date,
          now,
        ]);

        await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
          genId('STK'),
          date,
          item.id,
          item.item_name,
          movementType,
          delta,
          nextStock,
          txId,
          str(input.description) || `${movementType} recorded`,
          now,
        ]);
      }
    }
  } else {
    itemId = '';
  }

  const tx: Transaction = {
    id: txId,
    date,
    type,
    business_line: input.business_line,
    category: str(input.category) || (type === 'Income' ? 'Sale' : 'Misc'),
    description: str(input.description) || itemName || str(input.category),
    item_id: itemId,
    item_name: itemName,
    quantity,
    unit_price: unitPrice,
    amount,
    student_name: str(input.student_name),
    course_name: str(input.course_name),
    payment_method: str(input.payment_method) || 'Cash',
    notes: str(input.notes),
    created_at: now,
  };

  await appendRow(cfg, TABS.TRANSACTIONS, [
    tx.id,
    tx.date,
    tx.type,
    tx.business_line,
    tx.category,
    tx.description,
    tx.item_id,
    tx.item_name,
    tx.quantity,
    tx.unit_price,
    tx.amount,
    tx.student_name,
    tx.course_name,
    tx.payment_method,
    tx.notes,
    tx.created_at,
  ]);

  return tx;
}

export async function deleteTransaction(id: string): Promise<void> {
  const cfg = getEnvConfig();
  await deleteRowById(cfg, TABS.TRANSACTIONS, id);
}

export interface EnrollmentInput {
  enrollment_date: string;
  student_name: string;
  phone?: string;
  course_name: string;
  total_fee: number;
  paid_amount: number;
  payment_method?: string;
  notes?: string;
}

export async function createEnrollment(input: EnrollmentInput): Promise<Enrollment> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const studentName = str(input.student_name);
  const courseName = str(input.course_name);
  const date = str(input.enrollment_date) || new Date().toISOString().slice(0, 10);
  const totalFee = num(input.total_fee);
  const paidAmount = Math.max(0, num(input.paid_amount));

  if (!studentName || !courseName) {
    throw new Error('Student name and course name are required.');
  }
  if (totalFee <= 0) {
    throw new Error('Total course fee must be greater than zero.');
  }
  if (paidAmount > totalFee) {
    throw new Error('Initial paid amount cannot exceed total course fee.');
  }

  const balanceDue = totalFee - paidAmount;
  const status: EnrollmentStatus =
    balanceDue === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Pending';
  const now = new Date().toISOString();

  const enrollment: Enrollment = {
    id: genId('ENR'),
    enrollment_date: date,
    student_name: studentName,
    phone: str(input.phone),
    course_name: courseName,
    total_fee: totalFee,
    paid_amount: paidAmount,
    balance_due: balanceDue,
    status,
    notes: str(input.notes),
    created_at: now,
  };

  await appendRow(cfg, TABS.ENROLLMENTS, [
    enrollment.id,
    enrollment.enrollment_date,
    enrollment.student_name,
    enrollment.phone,
    enrollment.course_name,
    enrollment.total_fee,
    enrollment.paid_amount,
    enrollment.balance_due,
    enrollment.status,
    enrollment.notes,
    enrollment.created_at,
  ]);

  if (paidAmount > 0) {
    await appendRow(cfg, TABS.TRANSACTIONS, [
      genId('TXN'),
      date,
      'Income',
      'Barista Institute',
      'Course Fee',
      `${courseName} — ${studentName}`,
      '',
      '',
      1,
      paidAmount,
      paidAmount,
      studentName,
      courseName,
      str(input.payment_method) || 'Cash',
      `Enrollment ${enrollment.id}`,
      now,
    ]);
  }

  return enrollment;
}

export async function recordEnrollmentPayment(
  id: string,
  input: { date: string; amount: number; payment_method?: string; notes?: string }
): Promise<Enrollment> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.ENROLLMENTS}!A1:K5000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) throw new Error('Student enrollment not found.');

  const existing = parseEnrollments([TAB_HEADERS[TABS.ENROLLMENTS], rows[rowIndex]])[0];
  const amount = num(input.amount);
  const date = str(input.date) || new Date().toISOString().slice(0, 10);

  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }
  if (amount > existing.balance_due) {
    throw new Error(`Payment (${amount}) exceeds remaining balance due (${existing.balance_due}).`);
  }

  const nextPaid = existing.paid_amount + amount;
  const nextBalance = existing.total_fee - nextPaid;
  const nextStatus: EnrollmentStatus = nextBalance === 0 ? 'Paid' : 'Partial';
  const now = new Date().toISOString();

  const updated: Enrollment = {
    ...existing,
    paid_amount: nextPaid,
    balance_due: nextBalance,
    status: nextStatus,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.ENROLLMENTS}!A${sheetRowNum}:K${sheetRowNum}`, [
    updated.id,
    updated.enrollment_date,
    updated.student_name,
    updated.phone,
    updated.course_name,
    updated.total_fee,
    updated.paid_amount,
    updated.balance_due,
    updated.status,
    updated.notes,
    updated.created_at,
  ]);

  await appendRow(cfg, TABS.TRANSACTIONS, [
    genId('TXN'),
    date,
    'Income',
    'Barista Institute',
    'Course Fee',
    `${updated.course_name} — ${updated.student_name}`,
    '',
    '',
    1,
    amount,
    amount,
    updated.student_name,
    updated.course_name,
    str(input.payment_method) || 'Cash',
    str(input.notes) || `Fee installment for ${updated.id}`,
    now,
  ]);

  return updated;
}
