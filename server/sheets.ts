import crypto from 'node:crypto';
import { JWT } from 'google-auth-library';
import type {
  AuditActionType,
  AuditLogEntry,
  AuditModule,
  BusinessLine,
  CashBankAccount,
  CashBankEntry,
  CashBankEntryType,
  CherryBatch,
  CherryStage,
  ConnectionStatus,
  CreditPayment,
  CreditStatus,
  Enrollment,
  EnrollmentStatus,
  FinancialYearSettings,
  InventoryCategory,
  InventoryItem,
  PurchaseRecord,
  StockMovement,
  StockMovementType,
  StaffAccessAccount,
  StaffMember,
  StaffStatus,
  SalaryRecord,
  SalaryRecordType,
  Transaction,
  TransactionType,
  UserRole,
  WorkspaceData,
} from '../src/types.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { hashPin, verifyPinHash, type ActorContext } from './auth.ts';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

const TABS = {
  SETTINGS: 'Settings',
  INVENTORY: 'Inventory',
  TRANSACTIONS: 'Transactions',
  ENROLLMENTS: 'Enrollments',
  STOCK_MOVEMENTS: 'Stock_Movements',
  STAFF_LIST: 'Staff_List',
  SALARY_RECORDS: 'Salary_Records',
  PURCHASES: 'Purchases',
  CREDIT_PAYMENTS: 'Credit_Payments',
  CHERRY_BATCHES: 'Cherry_Batches',
  CASH_BANK_LEDGER: 'Cash_Bank_Ledger',
  STAFF_ACCESS: 'Staff_Access',
  AUDIT_LOG: 'Audit_Log',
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
    'created_by',
    'created_at',
    'last_edited_by',
    'last_edited_at',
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
    'party_name',
    'party_phone',
    'payment_status',
    'paid_amount',
    'due_amount',
    'fy_label',
    'created_by',
    'last_edited_by',
    'last_edited_at',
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
    'batch_timing',
    'batch_serial',
    'created_by',
    'last_edited_by',
    'last_edited_at',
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
  [TABS.STAFF_LIST]: [
    'id',
    'staff_name',
    'role',
    'monthly_base_salary',
    'join_date',
    'status',
    'notes',
    'updated_at',
  ],
  [TABS.SALARY_RECORDS]: [
    'id',
    'date',
    'fy_label',
    'month',
    'staff_id',
    'staff_name',
    'record_type',
    'base_salary',
    'working_days',
    'absent_days',
    'leave_deduction',
    'overtime_hours',
    'overtime_bonus',
    'advance_taken',
    'net_paid',
    'business_line',
    'payment_method',
    'notes',
    'transaction_id',
    'created_at',
  ],
  [TABS.PURCHASES]: [
    'id',
    'date',
    'fy_label',
    'month',
    'supplier_name',
    'item_id',
    'item_name',
    'category',
    'unit_size',
    'quantity',
    'unit_cost',
    'total_amount',
    'expiry_date',
    'payment_method',
    'notes',
    'transaction_id',
    'stock_movement_id',
    'created_at',
    'created_by',
    'last_edited_by',
    'last_edited_at',
  ],
  [TABS.CREDIT_PAYMENTS]: [
    'id',
    'date',
    'fy_label',
    'transaction_id',
    'party_name',
    'party_phone',
    'business_line',
    'item_name',
    'amount_paid',
    'due_after',
    'payment_method',
    'notes',
    'created_at',
  ],
  [TABS.CHERRY_BATCHES]: [
    'id',
    'date',
    'fy_label',
    'batch_name',
    'supplier_name',
    'process_method',
    'stage',
    'cherry_weight_kg',
    'green_output_kg',
    'roasted_weight_sent_kg',
    'roasted_output_kg',
    'cherry_cost',
    'processing_cost',
    'drying_hulling_cost',
    'roasting_rate_per_kg',
    'roasting_fee',
    'packaging_cost',
    'total_cost',
    'active_weight_kg',
    'cost_per_kg',
    'bag_weight_g',
    'cost_per_bag',
    'target_selling_price',
    'notes',
    'transaction_id',
    'created_at',
    'purchase_id',
    'created_by',
    'last_edited_by',
    'last_edited_at',
  ],
  [TABS.CASH_BANK_LEDGER]: [
    'id',
    'date',
    'fy_label',
    'entry_type',
    'account',
    'amount',
    'notes',
    'created_at',
  ],
  [TABS.STAFF_ACCESS]: [
    'id',
    'staff_id',
    'staff_name',
    'role_title',
    'pin_hash',
    'status',
    'created_at',
    'updated_at',
    'created_by',
  ],
  [TABS.AUDIT_LOG]: [
    'id',
    'timestamp',
    'actor_role',
    'actor_id',
    'actor_name',
    'actor_label',
    'action_type',
    'module',
    'record_id',
    'summary',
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
          range: `${TABS.SETTINGS}!A1:B9`,
          values: [
            TAB_HEADERS[TABS.SETTINGS],
            ['fy_label', DEFAULT_SETTINGS.fy_label],
            ['fy_start_date', DEFAULT_SETTINGS.fy_start_date],
            ['fy_end_date', DEFAULT_SETTINGS.fy_end_date],
            ['currency', DEFAULT_SETTINGS.currency],
            ['business_name', DEFAULT_SETTINGS.business_name],
            ['working_days', DEFAULT_SETTINGS.working_days ?? 26],
            ['opening_cash_balance', DEFAULT_SETTINGS.opening_cash_balance ?? 0],
            ['opening_bank_balance', DEFAULT_SETTINGS.opening_bank_balance ?? 0],
          ],
        });
      } else {
        updates.push({
          range: `${tab}!A1`,
          values: [TAB_HEADERS[tab]],
        });
      }
    } else if (tab !== TABS.SETTINGS && firstRow.length < TAB_HEADERS[tab].length) {
      updates.push({
        range: `${tab}!A1`,
        values: [TAB_HEADERS[tab]],
      });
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
  const parsedDays = Number(map.working_days);
  const openingCash = Number(map.opening_cash_balance);
  const openingBank = Number(map.opening_bank_balance);
  return {
    fy_label: map.fy_label || DEFAULT_SETTINGS.fy_label,
    fy_start_date: map.fy_start_date || DEFAULT_SETTINGS.fy_start_date,
    fy_end_date: map.fy_end_date || DEFAULT_SETTINGS.fy_end_date,
    currency: map.currency || DEFAULT_SETTINGS.currency,
    business_name: map.business_name || DEFAULT_SETTINGS.business_name,
    working_days: Number.isFinite(parsedDays) && parsedDays >= 1 && parsedDays <= 31 ? parsedDays : 26,
    opening_cash_balance: Number.isFinite(openingCash) ? openingCash : 0,
    opening_bank_balance: Number.isFinite(openingBank) ? openingBank : 0,
  };
}

function parseInventory(rows: unknown[][]): InventoryItem[] {
  const items: InventoryItem[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    const itemName = str(r[1]);
    if (!id || !itemName) continue;
    const category = normalizeInventoryCategory(r[2]);
    const updatedAt = str(r[11]);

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
      updated_at: updatedAt,
      created_by: str(r[12]),
      created_at: str(r[13]) || updatedAt,
      last_edited_by: str(r[14]),
      last_edited_at: str(r[15]),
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

    const amount = num(r[10]);
    const hasDueCol = str(r[20]) !== '';
    const rawDue =
      type === 'Income' && (business_line === 'Coffee Beans' || business_line === 'Gadgets & Machines') && hasDueCol
        ? Math.max(0, num(r[20]))
        : 0;
    const rawPaid =
      type === 'Income' && str(r[19]) !== ''
        ? Math.max(0, Math.min(amount, num(r[19])))
        : Math.max(0, amount - rawDue);
    const payment_status: CreditStatus =
      rawDue <= 0 ? 'Paid' : rawPaid > 0 ? 'Partial' : 'Due';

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
      amount,
      student_name: str(r[11]),
      course_name: str(r[12]),
      payment_method: str(r[13]) || 'Cash',
      notes: str(r[14]),
      created_at: str(r[15]),
      party_name: str(r[16]),
      party_phone: str(r[17]),
      payment_status,
      paid_amount: rawPaid,
      due_amount: rawDue,
      fy_label: str(r[21]),
      created_by: str(r[22]),
      last_edited_by: str(r[23]),
      last_edited_at: str(r[24]),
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
    const rawBatchTiming = str(r[11]) || 'Unassigned / General Batch';
    const rawBatchSerial = Math.floor(num(r[12]));

    list.push({
      id,
      enrollment_date: str(r[1]),
      student_name: str(r[2]),
      phone: str(r[3]),
      course_name: str(r[4]),
      batch_timing: rawBatchTiming,
      batch_serial: rawBatchSerial > 0 ? rawBatchSerial : 0,
      total_fee: num(r[5]),
      paid_amount: num(r[6]),
      balance_due: num(r[7]),
      status,
      notes: str(r[9]),
      created_at: str(r[10]),
      created_by: str(r[13]),
      last_edited_by: str(r[14]),
      last_edited_at: str(r[15]),
    });
  }

  // Assign sequential per-batch serial numbers (#1, #2, #3...) for legacy rows missing batch_serial
  const chronological = [...list].sort((a, b) => {
    const d = a.enrollment_date.localeCompare(b.enrollment_date);
    if (d !== 0) return d;
    return a.created_at.localeCompare(b.created_at);
  });
  const maxSerialByBatch = new Map<string, number>();
  for (const item of chronological) {
    const key = item.batch_timing.trim().toLowerCase();
    if (item.batch_serial > 0) {
      const prev = maxSerialByBatch.get(key) || 0;
      if (item.batch_serial > prev) {
        maxSerialByBatch.set(key, item.batch_serial);
      }
    }
  }
  for (const item of chronological) {
    if (item.batch_serial <= 0) {
      const key = item.batch_timing.trim().toLowerCase();
      const next = (maxSerialByBatch.get(key) || 0) + 1;
      item.batch_serial = next;
      maxSerialByBatch.set(key, next);
    }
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

function parseStaffList(rows: unknown[][]): StaffMember[] {
  const list: StaffMember[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    const staffName = str(r[1]);
    if (!id || !staffName) continue;
    const statusRaw = str(r[5]);
    const status: StaffStatus = statusRaw === 'Inactive' ? 'Inactive' : 'Active';

    list.push({
      id,
      staff_name: staffName,
      role: str(r[2]) || 'Staff',
      monthly_base_salary: num(r[3]),
      join_date: str(r[4]),
      status,
      notes: str(r[6]),
      updated_at: str(r[7]),
    });
  }
  return list.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'Active' ? -1 : 1;
    return a.staff_name.localeCompare(b.staff_name);
  });
}

function parseSalaryRecords(rows: unknown[][]): SalaryRecord[] {
  const list: SalaryRecord[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const typeRaw = str(r[6]);
    const record_type: SalaryRecordType =
      typeRaw === 'Advance'
        ? 'Advance'
        : typeRaw === 'Overtime Bonus'
        ? 'Overtime Bonus'
        : 'Salary';
    const blRaw = str(r[15]);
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
      fy_label: str(r[2]),
      month: str(r[3]),
      staff_id: str(r[4]),
      staff_name: str(r[5]),
      record_type,
      base_salary: num(r[7]),
      working_days: num(r[8]) || 26,
      absent_days: num(r[9]),
      leave_deduction: num(r[10]),
      overtime_hours: num(r[11]),
      overtime_bonus: num(r[12]),
      advance_taken: num(r[13]),
      net_paid: num(r[14]),
      business_line,
      payment_method: str(r[16]) || 'Cash',
      notes: str(r[17]),
      transaction_id: str(r[18]),
      created_at: str(r[19]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

function parsePurchases(rows: unknown[][]): PurchaseRecord[] {
  const list: PurchaseRecord[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const category = normalizeInventoryCategory(r[7]);

    list.push({
      id,
      date: str(r[1]),
      fy_label: str(r[2]),
      month: str(r[3]),
      supplier_name: str(r[4]),
      item_id: str(r[5]),
      item_name: str(r[6]),
      category,
      unit_size: str(r[8]) || '1 unit',
      quantity: num(r[9]),
      unit_cost: num(r[10]),
      total_amount: num(r[11]),
      expiry_date: str(r[12]),
      payment_method: str(r[13]) || 'Cash',
      notes: str(r[14]),
      transaction_id: str(r[15]),
      stock_movement_id: str(r[16]),
      created_at: str(r[17]),
      created_by: str(r[18]),
      last_edited_by: str(r[19]),
      last_edited_at: str(r[20]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

function parseCreditPayments(rows: unknown[][]): CreditPayment[] {
  const list: CreditPayment[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const blRaw = str(r[6]);
    const business_line: 'Coffee Beans' | 'Gadgets & Machines' =
      blRaw === 'Gadgets & Machines' ? 'Gadgets & Machines' : 'Coffee Beans';

    list.push({
      id,
      date: str(r[1]),
      fy_label: str(r[2]),
      transaction_id: str(r[3]),
      party_name: str(r[4]),
      party_phone: str(r[5]),
      business_line,
      item_name: str(r[7]),
      amount_paid: num(r[8]),
      due_after: num(r[9]),
      payment_method: str(r[10]) || 'Cash',
      notes: str(r[11]),
      created_at: str(r[12]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

function normalizeCherryStage(raw: unknown): CherryStage {
  const s = str(raw);
  if (
    s === 'Fresh Cherry' ||
    s === 'Processing/Drying' ||
    s === 'Parchment/Green Ready' ||
    s === 'Roasted/Completed'
  ) {
    return s;
  }
  return 'Fresh Cherry';
}

function parseCherryBatches(rows: unknown[][]): CherryBatch[] {
  const list: CherryBatch[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    const batchName = str(r[3]);
    if (!id || !batchName) continue;
    const cherryWeightKg = num(r[7]);
    const greenOutputKg = num(r[8]);
    const roastedWeightSentKg = num(r[9]);
    const roastedOutputKg = num(r[10]);
    const activeWeightKg =
      num(r[18]) > 0
        ? num(r[18])
        : roastedOutputKg > 0
        ? roastedOutputKg
        : greenOutputKg > 0
        ? greenOutputKg
        : cherryWeightKg;
    const totalCost = num(r[17]);
    const costPerKg =
      num(r[19]) > 0
        ? num(r[19])
        : activeWeightKg > 0
        ? Number((totalCost / activeWeightKg).toFixed(2))
        : 0;
    const bagWeightG = num(r[20]) > 0 ? num(r[20]) : 250;
    const costPerBag =
      num(r[21]) > 0
        ? num(r[21])
        : Number(((costPerKg * bagWeightG) / 1000).toFixed(2));

    list.push({
      id,
      date: str(r[1]),
      fy_label: str(r[2]),
      batch_name: batchName,
      supplier_name: str(r[4]),
      process_method: str(r[5]) || 'Natural',
      stage: normalizeCherryStage(r[6]),
      cherry_weight_kg: cherryWeightKg,
      green_output_kg: greenOutputKg,
      roasted_weight_sent_kg: roastedWeightSentKg,
      roasted_output_kg: roastedOutputKg,
      cherry_cost: num(r[11]),
      processing_cost: num(r[12]),
      drying_hulling_cost: num(r[13]),
      roasting_rate_per_kg: num(r[14]) || 100,
      roasting_fee: num(r[15]),
      packaging_cost: num(r[16]),
      total_cost: totalCost,
      active_weight_kg: activeWeightKg,
      cost_per_kg: costPerKg,
      bag_weight_g: bagWeightG,
      cost_per_bag: costPerBag,
      target_selling_price: num(r[22]),
      notes: str(r[23]),
      transaction_id: str(r[24]),
      created_at: str(r[25]),
      purchase_id: str(r[26]),
      created_by: str(r[27]),
      last_edited_by: str(r[28]),
      last_edited_at: str(r[29]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

function normalizeCashBankEntryType(raw: unknown): CashBankEntryType {
  const s = str(raw);
  if (
    s === 'Owner Capital In' ||
    s === 'Owner Drawings Out' ||
    s === 'Cash to Bank' ||
    s === 'Bank to Cash'
  ) {
    return s;
  }
  return 'Owner Capital In';
}

function parseCashBankEntries(rows: unknown[][]): CashBankEntry[] {
  const list: CashBankEntry[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const entry_type = normalizeCashBankEntryType(r[3]);
    const rawAccount = str(r[4]);
    const account: CashBankAccount =
      entry_type === 'Cash to Bank'
        ? 'Cash'
        : entry_type === 'Bank to Cash'
        ? 'Bank'
        : rawAccount === 'Bank'
        ? 'Bank'
        : 'Cash';

    list.push({
      id,
      date: str(r[1]),
      fy_label: str(r[2]),
      entry_type,
      account,
      amount: Math.max(0, num(r[5])),
      notes: str(r[6]),
      created_at: str(r[7]),
    });
  }
  return list.sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return b.created_at.localeCompare(a.created_at);
  });
}

interface StaffAccessInternalRow extends StaffAccessAccount {
  pin_hash: string;
}

function parseStaffAccessInternal(rows: unknown[][]): StaffAccessInternalRow[] {
  const list: StaffAccessInternalRow[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    const staffId = str(r[1]);
    const staffName = str(r[2]);
    if (!id || !staffId || !staffName) continue;
    const statusRaw = str(r[5]);
    const status: StaffStatus = statusRaw === 'Inactive' ? 'Inactive' : 'Active';
    list.push({
      id,
      staff_id: staffId,
      staff_name: staffName,
      role_title: str(r[3]) || 'Staff',
      pin_hash: str(r[4]),
      status,
      created_at: str(r[6]),
      updated_at: str(r[7]),
      created_by: str(r[8]),
    });
  }
  return list.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'Active' ? -1 : 1;
    return a.staff_id.localeCompare(b.staff_id);
  });
}

function toPublicStaffAccess(row: StaffAccessInternalRow): StaffAccessAccount {
  return {
    id: row.id,
    staff_id: row.staff_id,
    staff_name: row.staff_name,
    role_title: row.role_title,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    created_by: row.created_by,
  };
}

function parseAuditLogs(rows: unknown[][]): AuditLogEntry[] {
  const list: AuditLogEntry[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const id = str(r[0]);
    if (!id) continue;
    const roleRaw = str(r[2]);
    const actor_role: UserRole = roleRaw === 'staff' ? 'staff' : 'admin';
    const actRaw = str(r[6]);
    const action_type: AuditActionType =
      actRaw === 'Edited' ? 'Edited' : actRaw === 'Deleted' ? 'Deleted' : 'Added';
    const modRaw = str(r[7]);
    const module: AuditModule =
      modRaw === 'Purchases' ||
      modRaw === 'Inventory' ||
      modRaw === 'Red Cherry COGS' ||
      modRaw === 'Course Enrollment'
        ? modRaw
        : 'Sales';

    list.push({
      id,
      timestamp: str(r[1]),
      actor_role,
      actor_id: str(r[3]),
      actor_name: str(r[4]),
      actor_label: str(r[5]),
      action_type,
      module,
      record_id: str(r[8]),
      summary: str(r[9]),
    });
  }
  return list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

function actorLabelOf(actor?: ActorContext): string {
  return actor?.label || 'Admin (system)';
}

async function appendAuditLog(
  cfg: EnvConfig,
  actor: ActorContext | undefined,
  actionType: AuditActionType,
  module: AuditModule,
  recordId: string,
  summary: string,
  timestamp = new Date().toISOString()
): Promise<void> {
  const effective: ActorContext = actor || {
    role: 'admin',
    actorId: 'admin',
    actorName: 'Admin',
    label: 'Admin (system)',
  };
  await appendRow(cfg, TABS.AUDIT_LOG, [
    genId('AUD'),
    timestamp,
    effective.role,
    effective.actorId,
    effective.actorName,
    effective.label,
    actionType,
    module,
    recordId,
    summary,
  ]);
}

export async function verifyStaffPinLogin(
  staffId: string,
  pin: string
): Promise<{ staff_id: string; staff_name: string; role_title: string } | null> {
  const cfg = getEnvConfig();
  if (cfg.missingEnvVars.length > 0) return null;
  await ensureSheetStructure(false);
  const rows = await getTabRows(cfg, `${TABS.STAFF_ACCESS}!A1:I2000`);
  const accounts = parseStaffAccessInternal(rows);
  const targetId = str(staffId).toLowerCase();
  const match = accounts.find(
    (a) => a.staff_id.toLowerCase() === targetId && a.status === 'Active'
  );
  if (!match || !match.pin_hash) return null;
  if (!verifyPinHash(pin, match.pin_hash)) return null;
  return {
    staff_id: match.staff_id,
    staff_name: match.staff_name,
    role_title: match.role_title,
  };
}

export async function isStaffSessionActive(staffId: string): Promise<boolean> {
  const cfg = getEnvConfig();
  if (cfg.missingEnvVars.length > 0) return false;
  try {
    await ensureSheetStructure(false);
    const rows = await getTabRows(cfg, `${TABS.STAFF_ACCESS}!A1:I2000`);
    const accounts = parseStaffAccessInternal(rows);
    const targetId = str(staffId).toLowerCase();
    return accounts.some((a) => a.staff_id.toLowerCase() === targetId && a.status === 'Active');
  } catch {
    return false;
  }
}

export interface StaffAccessInput {
  staff_id: string;
  staff_name: string;
  role_title?: string;
  pin?: string;
  status?: StaffStatus;
}

export async function createStaffAccess(
  input: StaffAccessInput,
  actor?: ActorContext
): Promise<StaffAccessAccount> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const staffId = str(input.staff_id).toUpperCase();
  const staffName = str(input.staff_name);
  const roleTitle = str(input.role_title) || 'Barista';
  const pin = str(input.pin);
  const status: StaffStatus = input.status === 'Inactive' ? 'Inactive' : 'Active';

  if (!/^[A-Za-z0-9_-]{2,24}$/.test(staffId)) {
    throw new Error('Staff ID must be 2–24 characters using letters, numbers, "-" or "_".');
  }
  if (!staffName) {
    throw new Error('Staff name is required.');
  }
  if (!/^[A-Za-z0-9]{4,8}$/.test(pin)) {
    throw new Error('PIN / Passcode must be 4–8 letters or digits (e.g., 1234 or 042581).');
  }

  const rows = await getTabRows(cfg, `${TABS.STAFF_ACCESS}!A1:I2000`);
  const existing = parseStaffAccessInternal(rows);
  if (existing.some((a) => a.staff_id.toLowerCase() === staffId.toLowerCase())) {
    throw new Error(`Staff ID "${staffId}" already exists.`);
  }

  const now = new Date().toISOString();
  const pinHash = hashPin(pin);
  const createdBy = actorLabelOf(actor);
  const row: StaffAccessInternalRow = {
    id: genId('USR'),
    staff_id: staffId,
    staff_name: staffName,
    role_title: roleTitle,
    pin_hash: pinHash,
    status,
    created_at: now,
    updated_at: now,
    created_by: createdBy,
  };

  await appendRow(cfg, TABS.STAFF_ACCESS, [
    row.id,
    row.staff_id,
    row.staff_name,
    row.role_title,
    row.pin_hash,
    row.status,
    row.created_at,
    row.updated_at,
    row.created_by,
  ]);

  return toPublicStaffAccess(row);
}

export async function updateStaffAccess(
  id: string,
  input: StaffAccessInput
): Promise<StaffAccessAccount> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.STAFF_ACCESS}!A1:I2000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) {
    throw new Error('Staff access account not found.');
  }
  const allAccounts = parseStaffAccessInternal(rows);
  const existing = allAccounts.find((a) => a.id === id);
  if (!existing) {
    throw new Error('Staff access account not found.');
  }

  const staffId = str(input.staff_id || existing.staff_id).toUpperCase();
  const staffName = str(input.staff_name || existing.staff_name);
  const roleTitle = str(input.role_title ?? existing.role_title) || 'Barista';
  const newPin = str(input.pin);
  const status: StaffStatus = input.status === 'Inactive' ? 'Inactive' : 'Active';

  if (!/^[A-Za-z0-9_-]{2,24}$/.test(staffId)) {
    throw new Error('Staff ID must be 2–24 characters using letters, numbers, "-" or "_".');
  }
  if (!staffName) {
    throw new Error('Staff name is required.');
  }
  if (newPin && !/^[A-Za-z0-9]{4,8}$/.test(newPin)) {
    throw new Error('PIN / Passcode must be 4–8 letters or digits (e.g., 1234 or 042581).');
  }
  if (
    allAccounts.some(
      (a) => a.id !== id && a.staff_id.toLowerCase() === staffId.toLowerCase()
    )
  ) {
    throw new Error(`Staff ID "${staffId}" is already assigned to another staff member.`);
  }

  const now = new Date().toISOString();
  const pinHash = newPin ? hashPin(newPin) : existing.pin_hash;
  const updated: StaffAccessInternalRow = {
    ...existing,
    staff_id: staffId,
    staff_name: staffName,
    role_title: roleTitle,
    pin_hash: pinHash,
    status,
    updated_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.STAFF_ACCESS}!A${sheetRowNum}:I${sheetRowNum}`, [
    updated.id,
    updated.staff_id,
    updated.staff_name,
    updated.role_title,
    updated.pin_hash,
    updated.status,
    updated.created_at,
    updated.updated_at,
    updated.created_by,
  ]);

  return toPublicStaffAccess(updated);
}

export async function deleteStaffAccess(id: string): Promise<void> {
  const cfg = getEnvConfig();
  await deleteRowById(cfg, TABS.STAFF_ACCESS, id);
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

export async function getWorkspaceData(role: UserRole = 'admin'): Promise<WorkspaceData> {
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
      staffList: [],
      salaryRecords: [],
      purchases: [],
      creditPayments: [],
      cherryBatches: [],
      cashBankEntries: [],
      staffAccess: [],
      auditLogs: [],
    };
  }

  try {
    const meta = await ensureSheetStructure(false);
    if (role === 'staff') {
      const staffRanges = [
        `${TABS.SETTINGS}!A1:B50`,
        `${TABS.INVENTORY}!A1:P5000`,
        `${TABS.ENROLLMENTS}!A1:P5000`,
        `${TABS.STOCK_MOVEMENTS}!A1:J10000`,
        `${TABS.PURCHASES}!A1:U10000`,
        `${TABS.CHERRY_BATCHES}!A1:AD5000`,
      ]
        .map((r) => `ranges=${encodeURIComponent(r)}`)
        .join('&');

      const batch = await sheetsFetch<BatchGetResponse>(cfg, `/values:batchGet?${staffRanges}`);
      const vr = batch.valueRanges || [];
      const parsedSettings = parseSettings(vr[0]?.values || []);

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
        settings: {
          ...parsedSettings,
          opening_cash_balance: 0,
          opening_bank_balance: 0,
        },
        inventory: parseInventory(vr[1]?.values || []),
        transactions: [],
        enrollments: parseEnrollments(vr[2]?.values || []),
        stockMovements: parseStockMovements(vr[3]?.values || []),
        staffList: [],
        salaryRecords: [],
        purchases: parsePurchases(vr[4]?.values || []),
        creditPayments: [],
        cherryBatches: parseCherryBatches(vr[5]?.values || []),
        cashBankEntries: [],
        staffAccess: [],
        auditLogs: [],
      };
    }

    const ranges = [
      `${TABS.SETTINGS}!A1:B50`,
      `${TABS.INVENTORY}!A1:P5000`,
      `${TABS.TRANSACTIONS}!A1:Y10000`,
      `${TABS.ENROLLMENTS}!A1:P5000`,
      `${TABS.STOCK_MOVEMENTS}!A1:J10000`,
      `${TABS.STAFF_LIST}!A1:H2000`,
      `${TABS.SALARY_RECORDS}!A1:T10000`,
      `${TABS.PURCHASES}!A1:U10000`,
      `${TABS.CREDIT_PAYMENTS}!A1:M10000`,
      `${TABS.CHERRY_BATCHES}!A1:AD5000`,
      `${TABS.CASH_BANK_LEDGER}!A1:H5000`,
      `${TABS.STAFF_ACCESS}!A1:I2000`,
      `${TABS.AUDIT_LOG}!A1:J10000`,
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
      staffList: parseStaffList(vr[5]?.values || []),
      salaryRecords: parseSalaryRecords(vr[6]?.values || []),
      purchases: parsePurchases(vr[7]?.values || []),
      creditPayments: parseCreditPayments(vr[8]?.values || []),
      cherryBatches: parseCherryBatches(vr[9]?.values || []),
      cashBankEntries: parseCashBankEntries(vr[10]?.values || []),
      staffAccess: parseStaffAccessInternal(vr[11]?.values || []).map(toPublicStaffAccess),
      auditLogs: parseAuditLogs(vr[12]?.values || []),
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
      staffList: [],
      salaryRecords: [],
      purchases: [],
      creditPayments: [],
      cherryBatches: [],
      cashBankEntries: [],
      staffAccess: [],
      auditLogs: [],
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

async function deleteRowsByIndices(
  cfg: EnvConfig,
  tab: string,
  rowIndices: number[]
): Promise<void> {
  const uniqueDesc = Array.from(new Set(rowIndices.filter((i) => i > 0))).sort((a, b) => b - a);
  if (uniqueDesc.length === 0) return;

  const meta = await ensureSheetStructure(false);
  const sheetId = meta.sheetIds[tab];
  if (sheetId === undefined) {
    throw new Error(`Sheet tab "${tab}" not found.`);
  }

  await sheetsFetch(cfg, ':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: uniqueDesc.map((rowIndex) => ({
        deleteDimension: {
          range: {
            sheetId,
            dimension: 'ROWS',
            startIndex: rowIndex,
            endIndex: rowIndex + 1,
          },
        },
      })),
    }),
  });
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

  const existingRows = await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`);
  const existing = parseSettings(existingRows);

  const fyLabel = str(input.fy_label);
  const fyStart = str(input.fy_start_date);
  const fyEnd = str(input.fy_end_date);
  const currency = str(input.currency) || 'NPR';
  const businessName = str(input.business_name) || 'OuzCoffee&Co.';
  const rawWorkingDays =
    input.working_days !== undefined ? num(input.working_days) : existing.working_days ?? 26;
  const workingDays = Math.min(31, Math.max(1, Math.round(rawWorkingDays || 26)));
  const openingCashBalance =
    input.opening_cash_balance !== undefined && Number.isFinite(Number(input.opening_cash_balance))
      ? Number(Number(input.opening_cash_balance).toFixed(2))
      : existing.opening_cash_balance ?? 0;
  const openingBankBalance =
    input.opening_bank_balance !== undefined && Number.isFinite(Number(input.opening_bank_balance))
      ? Number(Number(input.opening_bank_balance).toFixed(2))
      : existing.opening_bank_balance ?? 0;

  if (!fyLabel || !/^\d{4}-\d{2}-\d{2}$/.test(fyStart) || !/^\d{4}-\d{2}-\d{2}$/.test(fyEnd)) {
    throw new Error('Please provide a valid Financial Year label and YYYY-MM-DD start/end dates.');
  }
  if (fyStart >= fyEnd) {
    throw new Error('Financial Year end date must be after start date.');
  }

  await sheetsFetch(cfg, `/values/${encodeURIComponent(`${TABS.SETTINGS}!A1:B9`)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({
      values: [
        TAB_HEADERS[TABS.SETTINGS],
        ['fy_label', fyLabel],
        ['fy_start_date', fyStart],
        ['fy_end_date', fyEnd],
        ['currency', currency],
        ['business_name', businessName],
        ['working_days', workingDays],
        ['opening_cash_balance', openingCashBalance],
        ['opening_bank_balance', openingBankBalance],
      ],
    }),
  });

  return {
    fy_label: fyLabel,
    fy_start_date: fyStart,
    fy_end_date: fyEnd,
    currency,
    business_name: businessName,
    working_days: workingDays,
    opening_cash_balance: openingCashBalance,
    opening_bank_balance: openingBankBalance,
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

export async function createInventoryItem(
  input: InventoryInput,
  actor?: ActorContext
): Promise<InventoryItem> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const itemName = str(input.item_name);
  if (!itemName) throw new Error('Item name is required.');

  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const actorLabel = actorLabelOf(actor);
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
    created_by: actorLabel,
    created_at: now,
    last_edited_by: '',
    last_edited_at: '',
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
    item.created_by,
    item.created_at,
    item.last_edited_by,
    item.last_edited_at,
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

  await appendAuditLog(
    cfg,
    actor,
    'Added',
    'Inventory',
    item.id,
    `Added ${item.item_name} (${item.category}, stock: ${item.current_stock})`,
    now
  );

  return item;
}

export async function updateInventoryItem(
  id: string,
  input: InventoryInput,
  actor?: ActorContext
): Promise<InventoryItem> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) throw new Error('Inventory item not found.');

  const existing = parseInventory([TAB_HEADERS[TABS.INVENTORY], rows[rowIndex]])[0];
  const prevStock = existing.current_stock;
  const itemName = str(input.item_name);
  if (!itemName) throw new Error('Item name is required.');

  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);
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
    created_by: existing.created_by || actorLabel,
    created_at: existing.created_at || existing.updated_at || now,
    last_edited_by: actorLabel,
    last_edited_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:P${sheetRowNum}`, [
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
    item.created_by,
    item.created_at,
    item.last_edited_by,
    item.last_edited_at,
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

  await appendAuditLog(
    cfg,
    actor,
    'Edited',
    'Inventory',
    item.id,
    `Updated ${item.item_name} (stock: ${prevStock} -> ${item.current_stock})`,
    now
  );

  return item;
}

export async function adjustInventoryStock(
  id: string,
  input: { mode: 'add' | 'subtract' | 'set'; quantity: number; notes?: string; date?: string },
  actor?: ActorContext
): Promise<InventoryItem> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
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
  const actorLabel = actorLabelOf(actor);
  const moveDate = str(input.date) || now.slice(0, 10);
  const updated: InventoryItem = {
    ...existing,
    current_stock: nextStock,
    updated_at: now,
    created_by: existing.created_by || actorLabel,
    created_at: existing.created_at || existing.updated_at || now,
    last_edited_by: actorLabel,
    last_edited_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:P${sheetRowNum}`, [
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
    updated.created_by,
    updated.created_at,
    updated.last_edited_by,
    updated.last_edited_at,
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

  await appendAuditLog(
    cfg,
    actor,
    'Edited',
    'Inventory',
    updated.id,
    `Adjusted stock for ${updated.item_name}: ${existing.current_stock} -> ${updated.current_stock}`,
    now
  );

  return updated;
}

export async function deleteInventoryItem(id: string, actor?: ActorContext): Promise<void> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);
  const rows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:D5000`);
  const row = rows.find((r, idx) => idx > 0 && str(r[0]) === id);
  const label = row ? `${str(row[1])} (${str(row[2])})` : id;

  await deleteRowById(cfg, TABS.INVENTORY, id);

  await appendAuditLog(
    cfg,
    actor,
    'Deleted',
    'Inventory',
    id,
    `Deleted inventory SKU ${label}`
  );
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
  party_name?: string;
  party_phone?: string;
  payment_status?: CreditStatus;
  paid_amount?: number;
  due_amount?: number;
  fy_label?: string;
}

export async function createTransaction(
  input: TransactionInput,
  actor?: ActorContext
): Promise<Transaction> {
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

  const isCreditEligibleSale =
    type === 'Income' &&
    (input.business_line === 'Coffee Beans' || input.business_line === 'Gadgets & Machines');

  const requestedCredit =
    input.payment_status === 'Partial' ||
    input.payment_status === 'Due' ||
    (input.due_amount !== undefined && num(input.due_amount) > 0) ||
    (input.paid_amount !== undefined && num(input.paid_amount) < amount);

  if (!isCreditEligibleSale && requestedCredit) {
    throw new Error(
      'Credit and partial payments are only allowed for Coffee Beans and Gadgets & Machines sales.'
    );
  }

  let paidAmount = amount;
  let dueAmount = 0;
  let paymentStatus: CreditStatus = 'Paid';
  const partyName = str(input.party_name);
  const partyPhone = str(input.party_phone);

  if (isCreditEligibleSale) {
    if (input.payment_status === 'Due') {
      paidAmount = 0;
    } else if (input.paid_amount !== undefined) {
      paidAmount = num(input.paid_amount);
    } else {
      paidAmount = amount;
    }

    if (paidAmount < 0 || paidAmount > amount) {
      throw new Error('Amount paid must be between 0 and the total sale amount.');
    }

    dueAmount = Math.max(0, Number((amount - paidAmount).toFixed(2)));
    paidAmount = Number((amount - dueAmount).toFixed(2));
    paymentStatus = dueAmount === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Due';

    if (dueAmount > 0 && !partyName) {
      throw new Error('Party / Customer Name is required when remaining due is greater than zero.');
    }
  }

  let fyLabel = str(input.fy_label);
  if (!fyLabel && dueAmount > 0) {
    const settingsRows = await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`);
    fyLabel = parseSettings(settingsRows).fy_label;
  }

  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);
  const txId = genId('TXN');
  let itemId = str(input.item_id);
  let itemName = '';

  if (itemId) {
    const invRows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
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
      } else if (
        type === 'Expense' &&
        (str(input.category) === 'Inventory / Stock Purchases' ||
          str(input.category) === 'Inventory Purchase')
      ) {
        nextStock = item.current_stock + quantity;
        movementType = 'Purchase';
        delta = quantity;
      }

      if (delta !== 0) {
        const nextPurchasePrice =
          type === 'Expense' && unitPrice > 0 ? unitPrice : item.purchase_price;
        const sheetRowNum = rowIndex + 1;
        await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:P${sheetRowNum}`, [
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
          item.created_by || actorLabel,
          item.created_at || item.updated_at || now,
          actorLabel,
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
    party_name: partyName,
    party_phone: partyPhone,
    payment_status: paymentStatus,
    paid_amount: paidAmount,
    due_amount: dueAmount,
    fy_label: fyLabel,
    created_by: actorLabel,
    last_edited_by: '',
    last_edited_at: '',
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
    tx.party_name || '',
    tx.party_phone || '',
    tx.payment_status || 'Paid',
    tx.paid_amount ?? tx.amount,
    tx.due_amount ?? 0,
    tx.fy_label || '',
    tx.created_by || '',
    tx.last_edited_by || '',
    tx.last_edited_at || '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Added',
    'Sales',
    tx.id,
    `${tx.type}: ${tx.description} (${tx.amount}, ${tx.payment_method}${tx.party_name ? `, ${tx.party_name}` : ''})`,
    now
  );

  return tx;
}

export async function updateTransaction(
  id: string,
  input: Partial<TransactionInput>,
  actor?: ActorContext
): Promise<Transaction> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:Y10000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) {
    throw new Error('Transaction record not found.');
  }

  const existing = parseTransactions([TAB_HEADERS[TABS.TRANSACTIONS], rows[rowIndex]])[0];
  const protectedCategories = new Set([
    'Staff Salary / Payroll',
    'Red Cherry Expenses',
    'Inventory / Stock Purchases',
    'Inventory Purchase',
    'Course Fee',
  ]);
  if (protectedCategories.has(existing.category)) {
    throw new Error(
      `Transactions in category "${existing.category}" are synced automatically and must be edited in their source module.`
    );
  }

  const date = str(input.date) || existing.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Transaction date must be in YYYY-MM-DD format.');
  }

  const amount = input.amount !== undefined ? num(input.amount) : existing.amount;
  if (amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }

  const quantity = input.quantity !== undefined ? Math.max(0, num(input.quantity)) : existing.quantity;
  const unitPrice =
    input.unit_price !== undefined ? Math.max(0, num(input.unit_price)) : existing.unit_price;
  const businessLine = input.business_line || existing.business_line;
  const category = input.category !== undefined ? str(input.category) || existing.category : existing.category;
  const description =
    input.description !== undefined ? str(input.description) || existing.description : existing.description;
  const paymentMethod = str(input.payment_method) || existing.payment_method || 'Cash';
  const notes = input.notes !== undefined ? str(input.notes) : existing.notes;
  const partyName = input.party_name !== undefined ? str(input.party_name) : existing.party_name || '';
  const partyPhone = input.party_phone !== undefined ? str(input.party_phone) : existing.party_phone || '';

  const isCreditEligibleSale =
    existing.type === 'Income' &&
    (businessLine === 'Coffee Beans' || businessLine === 'Gadgets & Machines');

  let paidAmount = amount;
  let dueAmount = 0;
  let paymentStatus: CreditStatus = 'Paid';

  if (isCreditEligibleSale) {
    if (input.payment_status === 'Due') {
      paidAmount = 0;
    } else if (input.paid_amount !== undefined) {
      paidAmount = num(input.paid_amount);
    } else if (existing.paid_amount !== undefined) {
      paidAmount = Math.min(amount, existing.paid_amount);
    }
    if (paidAmount < 0 || paidAmount > amount) {
      throw new Error('Amount paid must be between 0 and the total sale amount.');
    }
    dueAmount = Math.max(0, Number((amount - paidAmount).toFixed(2)));
    paidAmount = Number((amount - dueAmount).toFixed(2));
    paymentStatus = dueAmount === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Due';

    if (dueAmount > 0 && !partyName) {
      throw new Error('Party / Customer Name is required when remaining due is greater than zero.');
    }
  }

  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  // Sync inventory difference if this Income sale was linked to an inventory SKU and quantity changed
  if (existing.type === 'Income' && existing.item_id && quantity !== existing.quantity) {
    const invRows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
    const invIdx = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === existing.item_id);
    if (invIdx !== -1) {
      const invItem = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[invIdx]])[0];
      const deltaQty = quantity - existing.quantity; // positive = sold more => subtract stock
      const nextStock = invItem.current_stock - deltaQty;
      if (nextStock < 0) {
        throw new Error(
          `Insufficient stock for ${invItem.item_name} (available: ${invItem.current_stock}, extra requested: ${deltaQty}).`
        );
      }
      const invRowNum = invIdx + 1;
      await updateRow(cfg, `${TABS.INVENTORY}!A${invRowNum}:P${invRowNum}`, [
        invItem.id,
        invItem.item_name,
        invItem.category,
        invItem.unit_size,
        invItem.purchase_price,
        invItem.selling_price,
        nextStock,
        invItem.low_stock_alert,
        invItem.roast_batch,
        invItem.roast_date,
        invItem.expiry_date,
        now,
        invItem.created_by || actorLabel,
        invItem.created_at || invItem.updated_at || now,
        actorLabel,
        now,
      ]);
      await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
        genId('STK'),
        date,
        invItem.id,
        invItem.item_name,
        'Adjustment',
        -deltaQty,
        nextStock,
        existing.id,
        `Sale edited: ${description}`,
        now,
      ]);
    }
  }

  const updated: Transaction = {
    ...existing,
    date,
    business_line: businessLine,
    category,
    description,
    quantity,
    unit_price: unitPrice,
    amount,
    payment_method: paymentMethod,
    notes,
    party_name: partyName,
    party_phone: partyPhone,
    payment_status: paymentStatus,
    paid_amount: paidAmount,
    due_amount: dueAmount,
    created_by: existing.created_by || actorLabel,
    last_edited_by: actorLabel,
    last_edited_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.TRANSACTIONS}!A${sheetRowNum}:Y${sheetRowNum}`, [
    updated.id,
    updated.date,
    updated.type,
    updated.business_line,
    updated.category,
    updated.description,
    updated.item_id,
    updated.item_name,
    updated.quantity,
    updated.unit_price,
    updated.amount,
    updated.student_name,
    updated.course_name,
    updated.payment_method,
    updated.notes,
    updated.created_at,
    updated.party_name || '',
    updated.party_phone || '',
    updated.payment_status || 'Paid',
    updated.paid_amount ?? updated.amount,
    updated.due_amount ?? 0,
    updated.fy_label || '',
    updated.created_by || '',
    updated.last_edited_by || '',
    updated.last_edited_at || '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Edited',
    'Sales',
    updated.id,
    `Edited ${updated.type}: ${updated.description} (${existing.amount} -> ${updated.amount})`,
    now
  );

  return updated;
}

export async function deleteTransaction(id: string, actor?: ActorContext): Promise<void> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);
  const rows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:K10000`);
  const row = rows.find((r, idx) => idx > 0 && str(r[0]) === id);
  const summary = row ? `${str(row[2])}: ${str(row[5])} (${num(row[10])})` : id;

  await deleteRowById(cfg, TABS.TRANSACTIONS, id);

  await appendAuditLog(
    cfg,
    actor,
    'Deleted',
    'Sales',
    id,
    `Deleted ${summary}`
  );
}

export interface EnrollmentInput {
  enrollment_date: string;
  student_name: string;
  phone?: string;
  course_name: string;
  batch_timing?: string;
  total_fee: number;
  paid_amount: number;
  payment_method?: string;
  notes?: string;
}

export async function createEnrollment(
  input: EnrollmentInput,
  actor?: ActorContext
): Promise<Enrollment> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const studentName = str(input.student_name);
  const courseName = str(input.course_name);
  const batchTiming = str(input.batch_timing) || '11:00 AM – 1:00 PM';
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

  const existingRows = await getTabRows(cfg, `${TABS.ENROLLMENTS}!A1:P5000`);
  const existingEnrollments = parseEnrollments(existingRows);
  const batchKey = batchTiming.trim().toLowerCase();
  const maxSerialInBatch = existingEnrollments
    .filter((e) => e.batch_timing.trim().toLowerCase() === batchKey)
    .reduce((max, e) => Math.max(max, e.batch_serial || 0), 0);
  const batchSerial = maxSerialInBatch + 1;

  const balanceDue = totalFee - paidAmount;
  const status: EnrollmentStatus =
    balanceDue === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Pending';
  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  const enrollment: Enrollment = {
    id: genId('ENR'),
    enrollment_date: date,
    student_name: studentName,
    phone: str(input.phone),
    course_name: courseName,
    batch_timing: batchTiming,
    batch_serial: batchSerial,
    total_fee: totalFee,
    paid_amount: paidAmount,
    balance_due: balanceDue,
    status,
    notes: str(input.notes),
    created_at: now,
    created_by: actorLabel,
    last_edited_by: '',
    last_edited_at: '',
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
    enrollment.batch_timing,
    enrollment.batch_serial,
    enrollment.created_by,
    enrollment.last_edited_by,
    enrollment.last_edited_at,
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
      `Enrollment ${enrollment.id} · ${batchTiming} (#${batchSerial})`,
      now,
      '',
      '',
      'Paid',
      paidAmount,
      0,
      '',
      actorLabel,
      '',
      '',
    ]);
  }

  await appendAuditLog(
    cfg,
    actor,
    'Added',
    'Course Enrollment',
    enrollment.id,
    `Enrolled ${studentName} in ${courseName} (${batchTiming} #${batchSerial}, fee: ${totalFee}, paid: ${paidAmount})`,
    now
  );

  return enrollment;
}

export async function updateEnrollment(
  id: string,
  input: {
    enrollment_date?: string;
    student_name?: string;
    phone?: string;
    course_name?: string;
    batch_timing?: string;
    total_fee?: number;
    notes?: string;
  },
  actor?: ActorContext
): Promise<Enrollment> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.ENROLLMENTS}!A1:P5000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) throw new Error('Student enrollment not found.');

  const allEnrollments = parseEnrollments(rows);
  const existing = allEnrollments.find((e) => e.id === id);
  if (!existing) throw new Error('Student enrollment not found.');

  const enrollmentDate = str(input.enrollment_date) || existing.enrollment_date;
  const studentName = str(input.student_name) || existing.student_name;
  const courseName = str(input.course_name) || existing.course_name;
  const phone = input.phone !== undefined ? str(input.phone) : existing.phone;
  const batchTiming = str(input.batch_timing) || existing.batch_timing || '11:00 AM – 1:00 PM';
  const totalFee = input.total_fee !== undefined ? num(input.total_fee) : existing.total_fee;
  const notes = input.notes !== undefined ? str(input.notes) : existing.notes;

  if (!studentName || !courseName) {
    throw new Error('Student name and course name are required.');
  }
  if (totalFee <= 0) {
    throw new Error('Total course fee must be greater than zero.');
  }
  if (totalFee < existing.paid_amount) {
    throw new Error(
      `Total course fee (${totalFee}) cannot be less than already collected amount (${existing.paid_amount}).`
    );
  }

  let batchSerial = existing.batch_serial;
  if (batchTiming.trim().toLowerCase() !== existing.batch_timing.trim().toLowerCase()) {
    const targetKey = batchTiming.trim().toLowerCase();
    const maxSerial = allEnrollments
      .filter((e) => e.id !== id && e.batch_timing.trim().toLowerCase() === targetKey)
      .reduce((max, e) => Math.max(max, e.batch_serial || 0), 0);
    batchSerial = maxSerial + 1;
  }

  const balanceDue = Number((totalFee - existing.paid_amount).toFixed(2));
  const status: EnrollmentStatus =
    balanceDue === 0 ? 'Paid' : existing.paid_amount > 0 ? 'Partial' : 'Pending';
  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  const updated: Enrollment = {
    ...existing,
    enrollment_date: enrollmentDate,
    student_name: studentName,
    phone,
    course_name: courseName,
    batch_timing: batchTiming,
    batch_serial: batchSerial,
    total_fee: totalFee,
    balance_due: balanceDue,
    status,
    notes,
    created_by: existing.created_by || actorLabel,
    last_edited_by: actorLabel,
    last_edited_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.ENROLLMENTS}!A${sheetRowNum}:P${sheetRowNum}`, [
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
    updated.batch_timing,
    updated.batch_serial,
    updated.created_by || '',
    updated.last_edited_by || '',
    updated.last_edited_at || '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Edited',
    'Course Enrollment',
    updated.id,
    `Updated enrollment for ${updated.student_name} (${updated.course_name}, ${updated.batch_timing} #${updated.batch_serial})`,
    now
  );

  return updated;
}

export async function recordEnrollmentPayment(
  id: string,
  input: { date: string; amount: number; payment_method?: string; notes?: string },
  actor?: ActorContext
): Promise<Enrollment> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.ENROLLMENTS}!A1:P5000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) throw new Error('Student enrollment not found.');

  const allEnrollments = parseEnrollments(rows);
  const existing = allEnrollments.find((e) => e.id === id);
  if (!existing) throw new Error('Student enrollment not found.');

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
  const actorLabel = actorLabelOf(actor);

  const updated: Enrollment = {
    ...existing,
    paid_amount: nextPaid,
    balance_due: nextBalance,
    status: nextStatus,
    created_by: existing.created_by || actorLabel,
    last_edited_by: actorLabel,
    last_edited_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.ENROLLMENTS}!A${sheetRowNum}:P${sheetRowNum}`, [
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
    updated.batch_timing,
    updated.batch_serial,
    updated.created_by || '',
    updated.last_edited_by || '',
    updated.last_edited_at || '',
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
    str(input.notes) || `Fee installment for ${updated.id} (${updated.batch_timing} #${updated.batch_serial})`,
    now,
    '',
    '',
    'Paid',
    amount,
    0,
    '',
    actorLabel,
    '',
    '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Edited',
    'Course Enrollment',
    updated.id,
    `Collected fee installment ${amount} for ${updated.student_name} (${updated.batch_timing} #${updated.batch_serial})`,
    now
  );

  return updated;
}

export interface StaffInput {
  staff_name: string;
  role: string;
  monthly_base_salary: number;
  join_date?: string;
  status?: StaffStatus;
  notes?: string;
}

export async function createStaffMember(input: StaffInput): Promise<StaffMember> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const staffName = str(input.staff_name);
  const role = str(input.role) || 'Barista';
  const baseSalary = Math.max(0, num(input.monthly_base_salary));
  const joinDate = str(input.join_date) || new Date().toISOString().slice(0, 10);
  const status: StaffStatus = input.status === 'Inactive' ? 'Inactive' : 'Active';

  if (!staffName) {
    throw new Error('Staff name is required.');
  }
  if (baseSalary <= 0) {
    throw new Error('Monthly base salary must be greater than zero.');
  }

  const now = new Date().toISOString();
  const member: StaffMember = {
    id: genId('STF'),
    staff_name: staffName,
    role,
    monthly_base_salary: baseSalary,
    join_date: joinDate,
    status,
    notes: str(input.notes),
    updated_at: now,
  };

  await appendRow(cfg, TABS.STAFF_LIST, [
    member.id,
    member.staff_name,
    member.role,
    member.monthly_base_salary,
    member.join_date,
    member.status,
    member.notes,
    member.updated_at,
  ]);

  return member;
}

export async function updateStaffMember(id: string, input: StaffInput): Promise<StaffMember> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.STAFF_LIST}!A1:H2000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) throw new Error('Staff member not found.');

  const staffName = str(input.staff_name);
  const role = str(input.role) || 'Barista';
  const baseSalary = Math.max(0, num(input.monthly_base_salary));
  const joinDate = str(input.join_date) || str(rows[rowIndex][4]) || new Date().toISOString().slice(0, 10);
  const status: StaffStatus = input.status === 'Inactive' ? 'Inactive' : 'Active';

  if (!staffName) {
    throw new Error('Staff name is required.');
  }
  if (baseSalary <= 0) {
    throw new Error('Monthly base salary must be greater than zero.');
  }

  const now = new Date().toISOString();
  const updated: StaffMember = {
    id,
    staff_name: staffName,
    role,
    monthly_base_salary: baseSalary,
    join_date: joinDate,
    status,
    notes: str(input.notes),
    updated_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.STAFF_LIST}!A${sheetRowNum}:H${sheetRowNum}`, [
    updated.id,
    updated.staff_name,
    updated.role,
    updated.monthly_base_salary,
    updated.join_date,
    updated.status,
    updated.notes,
    updated.updated_at,
  ]);

  return updated;
}

export async function deleteStaffMember(id: string): Promise<void> {
  const cfg = getEnvConfig();
  await deleteRowById(cfg, TABS.STAFF_LIST, id);
}

export interface SalaryRecordInput {
  date: string;
  fy_label: string;
  month: string;
  staff_id: string;
  record_type: SalaryRecordType;
  working_days?: number;
  absent_days?: number;
  leave_deduction?: number;
  overtime_hours?: number;
  overtime_bonus?: number;
  advance_taken?: number;
  net_paid: number;
  business_line?: BusinessLine;
  payment_method?: string;
  notes?: string;
}

function normalizeSalaryRecordType(raw: unknown): SalaryRecordType {
  const s = str(raw);
  if (s === 'Advance') return 'Advance';
  if (s === 'Overtime Bonus') return 'Overtime Bonus';
  return 'Salary';
}

function buildSalaryTransactionRow(params: {
  txId: string;
  date: string;
  businessLine: BusinessLine;
  recordType: SalaryRecordType;
  staffName: string;
  staffRole: string;
  month: string;
  salaryId: string;
  leaveDeduction: number;
  overtimeBonus: number;
  netPaid: number;
  paymentMethod: string;
  notes: string;
  createdAt: string;
  fyLabel: string;
}): (string | number)[] {
  const {
    txId,
    date,
    businessLine,
    recordType,
    staffName,
    staffRole,
    month,
    salaryId,
    leaveDeduction,
    overtimeBonus,
    netPaid,
    paymentMethod,
    notes,
    createdAt,
    fyLabel,
  } = params;

  const txDescription =
    recordType === 'Advance'
      ? `Salary Advance — ${staffName} (${month})`
      : recordType === 'Overtime Bonus'
      ? `Overtime Bonus — ${staffName} (${month})`
      : `Salary Payout — ${staffName} (${month})`;

  const txNotesParts = [
    `Ref: ${salaryId}`,
    leaveDeduction > 0 ? `Leave -${leaveDeduction}` : '',
    overtimeBonus > 0 ? `OT +${overtimeBonus}` : '',
    notes,
  ].filter(Boolean);

  return [
    txId,
    date,
    'Expense',
    businessLine,
    'Staff Salary / Payroll',
    txDescription,
    '',
    '',
    1,
    netPaid,
    netPaid,
    staffName,
    staffRole,
    paymentMethod,
    txNotesParts.join(' · '),
    createdAt,
    staffName,
    '',
    'Paid',
    netPaid,
    0,
    fyLabel,
  ];
}

export async function createSalaryRecord(input: SalaryRecordInput): Promise<SalaryRecord> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const settings = parseSettings(await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`));
  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Payout date must be in YYYY-MM-DD format.');
  }
  if (date < settings.fy_start_date || date > settings.fy_end_date) {
    throw new Error(
      `Payout date (${date}) must fall within the active Financial Year (${settings.fy_start_date} to ${settings.fy_end_date}).`
    );
  }

  const month = str(input.month) || date.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error('Salary month must be in YYYY-MM format.');
  }

  const staffId = str(input.staff_id);
  const staffRows = await getTabRows(cfg, `${TABS.STAFF_LIST}!A1:H2000`);
  const staffRow = staffRows.find((r, idx) => idx > 0 && str(r[0]) === staffId);
  if (!staffRow) {
    throw new Error('Selected staff member was not found.');
  }

  const staff = parseStaffList([TAB_HEADERS[TABS.STAFF_LIST], staffRow])[0];
  const recordType = normalizeSalaryRecordType(input.record_type);
  const netPaid = Number(Math.max(0, num(input.net_paid)).toFixed(2));

  const workingDays = Math.min(31, Math.max(1, Math.round(num(input.working_days) || 26)));
  const absentDays = recordType === 'Salary' ? Math.max(0, num(input.absent_days)) : 0;
  const leaveDeduction =
    recordType === 'Salary' ? Number(Math.max(0, num(input.leave_deduction)).toFixed(2)) : 0;
  const overtimeHours = recordType === 'Advance' ? 0 : Math.max(0, num(input.overtime_hours));
  const overtimeBonus =
    recordType === 'Advance'
      ? 0
      : recordType === 'Overtime Bonus'
      ? netPaid
      : Number(Math.max(0, num(input.overtime_bonus)).toFixed(2));
  const advanceTaken =
    recordType === 'Advance'
      ? netPaid
      : recordType === 'Overtime Bonus'
      ? 0
      : Number(Math.max(0, num(input.advance_taken)).toFixed(2));

  if (recordType === 'Advance' && netPaid <= 0) {
    throw new Error('Advance amount must be greater than zero.');
  }
  if (recordType === 'Overtime Bonus' && netPaid <= 0) {
    throw new Error('Overtime bonus amount must be greater than zero.');
  }
  if (recordType === 'Salary' && netPaid <= 0 && advanceTaken <= 0 && leaveDeduction <= 0) {
    throw new Error('Amount paid must be greater than zero.');
  }

  const businessLine: BusinessLine =
    input.business_line === 'Barista Institute' ||
    input.business_line === 'Coffee Beans' ||
    input.business_line === 'Gadgets & Machines' ||
    input.business_line === 'General Operations'
      ? input.business_line
      : 'General Operations';

  const paymentMethod = str(input.payment_method) || 'Cash';
  const fyLabel = settings.fy_label || str(input.fy_label) || DEFAULT_SETTINGS.fy_label;
  const notes = str(input.notes);
  const now = new Date().toISOString();
  const salaryId = genId('SAL');
  const txId = netPaid > 0 ? genId('TXN') : '';

  if (netPaid > 0) {
    await appendRow(
      cfg,
      TABS.TRANSACTIONS,
      buildSalaryTransactionRow({
        txId,
        date,
        businessLine,
        recordType,
        staffName: staff.staff_name,
        staffRole: staff.role,
        month,
        salaryId,
        leaveDeduction,
        overtimeBonus,
        netPaid,
        paymentMethod,
        notes,
        createdAt: now,
        fyLabel,
      })
    );
  }

  const record: SalaryRecord = {
    id: salaryId,
    date,
    fy_label: fyLabel,
    month,
    staff_id: staff.id,
    staff_name: staff.staff_name,
    record_type: recordType,
    base_salary: staff.monthly_base_salary,
    working_days: workingDays,
    absent_days: absentDays,
    leave_deduction: leaveDeduction,
    overtime_hours: overtimeHours,
    overtime_bonus: overtimeBonus,
    advance_taken: advanceTaken,
    net_paid: netPaid,
    business_line: businessLine,
    payment_method: paymentMethod,
    notes,
    transaction_id: txId,
    created_at: now,
  };

  await appendRow(cfg, TABS.SALARY_RECORDS, [
    record.id,
    record.date,
    record.fy_label,
    record.month,
    record.staff_id,
    record.staff_name,
    record.record_type,
    record.base_salary,
    record.working_days,
    record.absent_days,
    record.leave_deduction,
    record.overtime_hours,
    record.overtime_bonus,
    record.advance_taken,
    record.net_paid,
    record.business_line,
    record.payment_method,
    record.notes,
    record.transaction_id,
    record.created_at,
  ]);

  return record;
}

export async function updateSalaryRecord(
  id: string,
  input: SalaryRecordInput
): Promise<SalaryRecord> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const salRows = await getTabRows(cfg, `${TABS.SALARY_RECORDS}!A1:T10000`);
  const salRowIndex = salRows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (salRowIndex === -1) {
    throw new Error(`Salary record ${id} was not found.`);
  }
  const existing = parseSalaryRecords([TAB_HEADERS[TABS.SALARY_RECORDS], salRows[salRowIndex]])[0];

  const settings = parseSettings(await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`));
  const date = str(input.date) || existing.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Payout date must be in YYYY-MM-DD format.');
  }
  if (date < settings.fy_start_date || date > settings.fy_end_date) {
    throw new Error(
      `Payout date (${date}) must fall within the active Financial Year (${settings.fy_start_date} to ${settings.fy_end_date}).`
    );
  }

  const month = str(input.month) || existing.month || date.slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error('Salary month must be in YYYY-MM format.');
  }

  const staffId = str(input.staff_id) || existing.staff_id;
  const staffRows = await getTabRows(cfg, `${TABS.STAFF_LIST}!A1:H2000`);
  const staffRow = staffRows.find((r, idx) => idx > 0 && str(r[0]) === staffId);
  const staff = staffRow ? parseStaffList([TAB_HEADERS[TABS.STAFF_LIST], staffRow])[0] : null;
  const staffName = staff?.staff_name || existing.staff_name;
  const staffRole = staff?.role || 'Staff';
  const baseSalary = staff?.monthly_base_salary ?? existing.base_salary;

  const recordType = normalizeSalaryRecordType(input.record_type || existing.record_type);
  const netPaid = Number(Math.max(0, num(input.net_paid)).toFixed(2));
  const workingDays = Math.min(31, Math.max(1, Math.round(num(input.working_days) || existing.working_days || 26)));
  const absentDays = recordType === 'Salary' ? Math.max(0, num(input.absent_days)) : 0;
  const leaveDeduction =
    recordType === 'Salary' ? Number(Math.max(0, num(input.leave_deduction)).toFixed(2)) : 0;
  const overtimeHours = recordType === 'Advance' ? 0 : Math.max(0, num(input.overtime_hours));
  const overtimeBonus =
    recordType === 'Advance'
      ? 0
      : recordType === 'Overtime Bonus'
      ? netPaid
      : Number(Math.max(0, num(input.overtime_bonus)).toFixed(2));
  const advanceTaken =
    recordType === 'Advance'
      ? netPaid
      : recordType === 'Overtime Bonus'
      ? 0
      : Number(Math.max(0, num(input.advance_taken)).toFixed(2));

  if (recordType === 'Advance' && netPaid <= 0) {
    throw new Error('Advance amount must be greater than zero.');
  }
  if (recordType === 'Overtime Bonus' && netPaid <= 0) {
    throw new Error('Overtime bonus amount must be greater than zero.');
  }
  if (recordType === 'Salary' && netPaid <= 0 && advanceTaken <= 0 && leaveDeduction <= 0) {
    throw new Error('Amount paid must be greater than zero.');
  }

  const businessLine: BusinessLine =
    input.business_line === 'Barista Institute' ||
    input.business_line === 'Coffee Beans' ||
    input.business_line === 'Gadgets & Machines' ||
    input.business_line === 'General Operations'
      ? input.business_line
      : existing.business_line;

  const paymentMethod = str(input.payment_method) || existing.payment_method || 'Cash';
  const fyLabel = settings.fy_label || existing.fy_label || DEFAULT_SETTINGS.fy_label;
  const notes = input.notes !== undefined ? str(input.notes) : existing.notes;
  const now = new Date().toISOString();

  let txId = existing.transaction_id;
  if (netPaid > 0) {
    if (txId) {
      const txRows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:V10000`);
      const txIndex = txRows.findIndex((r, idx) => idx > 0 && str(r[0]) === txId);
      if (txIndex !== -1) {
        const txRowNum = txIndex + 1;
        await updateRow(
          cfg,
          `${TABS.TRANSACTIONS}!A${txRowNum}:V${txRowNum}`,
          buildSalaryTransactionRow({
            txId,
            date,
            businessLine,
            recordType,
            staffName,
            staffRole,
            month,
            salaryId: existing.id,
            leaveDeduction,
            overtimeBonus,
            netPaid,
            paymentMethod,
            notes,
            createdAt: str(txRows[txIndex][15]) || existing.created_at || now,
            fyLabel,
          })
        );
      } else {
        txId = genId('TXN');
        await appendRow(
          cfg,
          TABS.TRANSACTIONS,
          buildSalaryTransactionRow({
            txId,
            date,
            businessLine,
            recordType,
            staffName,
            staffRole,
            month,
            salaryId: existing.id,
            leaveDeduction,
            overtimeBonus,
            netPaid,
            paymentMethod,
            notes,
            createdAt: now,
            fyLabel,
          })
        );
      }
    } else {
      txId = genId('TXN');
      await appendRow(
        cfg,
        TABS.TRANSACTIONS,
        buildSalaryTransactionRow({
          txId,
          date,
          businessLine,
          recordType,
          staffName,
          staffRole,
          month,
          salaryId: existing.id,
          leaveDeduction,
          overtimeBonus,
          netPaid,
          paymentMethod,
          notes,
          createdAt: now,
          fyLabel,
        })
      );
    }
  } else if (txId) {
    try {
      await deleteRowById(cfg, TABS.TRANSACTIONS, txId);
    } catch {
      // ignore if already removed
    }
    txId = '';
  }

  const updated: SalaryRecord = {
    id: existing.id,
    date,
    fy_label: fyLabel,
    month,
    staff_id: staffId,
    staff_name: staffName,
    record_type: recordType,
    base_salary: baseSalary,
    working_days: workingDays,
    absent_days: absentDays,
    leave_deduction: leaveDeduction,
    overtime_hours: overtimeHours,
    overtime_bonus: overtimeBonus,
    advance_taken: advanceTaken,
    net_paid: netPaid,
    business_line: businessLine,
    payment_method: paymentMethod,
    notes,
    transaction_id: txId,
    created_at: existing.created_at,
  };

  const salRowNum = salRowIndex + 1;
  await updateRow(cfg, `${TABS.SALARY_RECORDS}!A${salRowNum}:T${salRowNum}`, [
    updated.id,
    updated.date,
    updated.fy_label,
    updated.month,
    updated.staff_id,
    updated.staff_name,
    updated.record_type,
    updated.base_salary,
    updated.working_days,
    updated.absent_days,
    updated.leave_deduction,
    updated.overtime_hours,
    updated.overtime_bonus,
    updated.advance_taken,
    updated.net_paid,
    updated.business_line,
    updated.payment_method,
    updated.notes,
    updated.transaction_id,
    updated.created_at,
  ]);

  return updated;
}

export async function deleteSalaryRecord(id: string): Promise<void> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.SALARY_RECORDS}!A1:T10000`);
  const row = rows.find((r, idx) => idx > 0 && str(r[0]) === id);
  if (!row) {
    throw new Error(`Salary record ${id} was not found.`);
  }
  const txId = str(row[18]);

  await deleteRowById(cfg, TABS.SALARY_RECORDS, id);

  if (txId) {
    try {
      await deleteRowById(cfg, TABS.TRANSACTIONS, txId);
    } catch {
      // ignore if linked transaction was already removed manually
    }
  }
}

function mapCategoryToBusinessLine(category: InventoryCategory): BusinessLine {
  if (
    category === 'Coffee Beans' ||
    category === 'Red Cherry' ||
    category === 'Green Beans'
  ) {
    return 'Coffee Beans';
  }
  if (category === 'Gadgets & Machines') return 'Gadgets & Machines';
  return 'Barista Institute';
}

function normalizeInventoryCategory(raw: unknown): InventoryCategory {
  const s = str(raw);
  if (
    s === 'Coffee Beans' ||
    s === 'Red Cherry' ||
    s === 'Green Beans' ||
    s === 'Gadgets & Machines' ||
    s === 'Institute Supplies'
  ) {
    return s;
  }
  if (s === 'Coffee Gadgets & Machines') {
    return 'Gadgets & Machines';
  }
  return 'Coffee Beans';
}

export interface PurchaseInput {
  date: string;
  fy_label?: string;
  supplier_name?: string;
  item_id?: string;
  item_name?: string;
  category?: InventoryCategory;
  unit_size?: string;
  selling_price?: number;
  low_stock_alert?: number;
  quantity: number;
  unit_cost: number;
  total_amount?: number;
  expiry_date?: string;
  payment_method?: string;
  notes?: string;
}

export async function createPurchase(
  input: PurchaseInput,
  actor?: ActorContext
): Promise<PurchaseRecord> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Purchase date must be in YYYY-MM-DD format.');
  }

  const quantity = num(input.quantity);
  if (quantity <= 0) {
    throw new Error('Quantity purchased must be greater than zero.');
  }

  const unitCostInput = Math.max(0, num(input.unit_cost));
  const totalAmountInput = num(input.total_amount);
  const totalAmount = totalAmountInput > 0 ? totalAmountInput : quantity * unitCostInput;
  if (totalAmount <= 0) {
    throw new Error('Total purchase amount must be greater than zero.');
  }
  const unitCost = unitCostInput > 0 ? unitCostInput : Math.round((totalAmount / quantity) * 100) / 100;

  const settingsRows = await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`);
  const currentSettings = parseSettings(settingsRows);
  const fyLabel = str(input.fy_label) || currentSettings.fy_label;
  const month = date.slice(0, 7);
  const supplierName = str(input.supplier_name);
  const expiryDate = str(input.expiry_date);
  const paymentMethod = str(input.payment_method) || 'Cash';
  const notes = str(input.notes);
  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  const invRows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
  let itemId = str(input.item_id);
  let itemName = str(input.item_name);
  let category = normalizeInventoryCategory(input.category);
  let unitSize = str(input.unit_size);
  let stockAfter = quantity;

  if (!itemId) {
    if (!itemName && (category === 'Red Cherry' || category === 'Green Beans')) {
      itemName = category;
    }
    if (itemName) {
      const matchedRow = invRows.find(
        (r, idx) =>
          idx > 0 &&
          str(r[1]).toLowerCase() === itemName.toLowerCase() &&
          normalizeInventoryCategory(r[2]) === category
      );
      if (matchedRow) {
        itemId = str(matchedRow[0]);
      }
    }
  }

  if (itemId) {
    const rowIndex = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === itemId);
    if (rowIndex === -1) {
      throw new Error('Selected inventory item was not found.');
    }
    const existing = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[rowIndex]])[0];
    itemName = existing.item_name;
    category = existing.category;
    unitSize = existing.unit_size;
    stockAfter = existing.current_stock + quantity;

    const sheetRowNum = rowIndex + 1;
    await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:P${sheetRowNum}`, [
      existing.id,
      existing.item_name,
      existing.category,
      existing.unit_size,
      unitCost > 0 ? unitCost : existing.purchase_price,
      existing.selling_price,
      stockAfter,
      existing.low_stock_alert,
      existing.roast_batch,
      existing.roast_date,
      expiryDate || existing.expiry_date,
      now,
      existing.created_by || actorLabel,
      existing.created_at || existing.updated_at || now,
      actorLabel,
      now,
    ]);
  } else {
    if (!itemName) {
      throw new Error('Please select an existing item or enter a new item name.');
    }
    itemId = genId('INV');
    unitSize =
      unitSize ||
      (category === 'Red Cherry' || category === 'Green Beans'
        ? '1 kg'
        : category === 'Coffee Beans'
        ? '250g bag'
        : '1 unit');
    const sellingPrice = Math.max(0, num(input.selling_price));
    const lowStockAlert = Math.max(0, num(input.low_stock_alert ?? 5));

    await appendRow(cfg, TABS.INVENTORY, [
      itemId,
      itemName,
      category,
      unitSize,
      unitCost,
      sellingPrice,
      stockAfter,
      lowStockAlert,
      '',
      '',
      expiryDate,
      now,
      actorLabel,
      now,
      '',
      '',
    ]);
  }

  const purchaseId = genId('PUR');
  const txId = genId('TXN');
  const stkId = genId('STK');
  const businessLine = mapCategoryToBusinessLine(category);

  const stockNote = [
    supplierName ? `Supplier: ${supplierName}` : 'Purchase restock',
    notes,
  ]
    .filter(Boolean)
    .join(' · ');

  await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
    stkId,
    date,
    itemId,
    itemName,
    'Purchase',
    quantity,
    stockAfter,
    purchaseId,
    stockNote,
    now,
  ]);

  const txDescription = supplierName
    ? `Purchase: ${itemName} (${quantity}) — ${supplierName}`
    : `Purchase: ${itemName} (${quantity})`;
  const txNotes = [`Ref: ${purchaseId}`, notes].filter(Boolean).join(' · ');

  await appendRow(cfg, TABS.TRANSACTIONS, [
    txId,
    date,
    'Expense',
    businessLine,
    'Inventory / Stock Purchases',
    txDescription,
    itemId,
    itemName,
    quantity,
    unitCost,
    totalAmount,
    '',
    '',
    paymentMethod,
    txNotes,
    now,
    supplierName,
    '',
    'Paid',
    totalAmount,
    0,
    fyLabel,
    actorLabel,
    '',
    '',
  ]);

  const record: PurchaseRecord = {
    id: purchaseId,
    date,
    fy_label: fyLabel,
    month,
    supplier_name: supplierName,
    item_id: itemId,
    item_name: itemName,
    category,
    unit_size: unitSize,
    quantity,
    unit_cost: unitCost,
    total_amount: totalAmount,
    expiry_date: expiryDate,
    payment_method: paymentMethod,
    notes,
    transaction_id: txId,
    stock_movement_id: stkId,
    created_at: now,
    created_by: actorLabel,
    last_edited_by: '',
    last_edited_at: '',
  };

  await appendRow(cfg, TABS.PURCHASES, [
    record.id,
    record.date,
    record.fy_label,
    record.month,
    record.supplier_name,
    record.item_id,
    record.item_name,
    record.category,
    record.unit_size,
    record.quantity,
    record.unit_cost,
    record.total_amount,
    record.expiry_date,
    record.payment_method,
    record.notes,
    record.transaction_id,
    record.stock_movement_id,
    record.created_at,
    record.created_by || '',
    record.last_edited_by || '',
    record.last_edited_at || '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Added',
    'Purchases',
    record.id,
    `Purchased ${record.quantity} ${record.item_name} (${record.total_amount}${supplierName ? ` from ${supplierName}` : ''})`,
    now
  );

  return record;
}

export async function updatePurchase(
  id: string,
  input: PurchaseInput,
  actor?: ActorContext
): Promise<PurchaseRecord> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const purRows = await getTabRows(cfg, `${TABS.PURCHASES}!A1:U10000`);
  const purRowIndex = purRows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (purRowIndex === -1) {
    throw new Error(`Purchase record ${id} was not found.`);
  }
  const existing = parsePurchases([TAB_HEADERS[TABS.PURCHASES], purRows[purRowIndex]])[0];

  const date = str(input.date) || existing.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Purchase date must be in YYYY-MM-DD format.');
  }

  const nextQty = num(input.quantity);
  if (nextQty <= 0) {
    throw new Error('Quantity purchased must be greater than zero.');
  }

  const unitCostInput = Math.max(0, num(input.unit_cost));
  const totalAmountInput = num(input.total_amount);
  const nextTotal = totalAmountInput > 0 ? totalAmountInput : nextQty * unitCostInput;
  if (nextTotal <= 0) {
    throw new Error('Total purchase amount must be greater than zero.');
  }
  const nextUnitCost = unitCostInput > 0 ? unitCostInput : Math.round((nextTotal / nextQty) * 100) / 100;

  const supplierName = input.supplier_name !== undefined ? str(input.supplier_name) : existing.supplier_name;
  const expiryDate = input.expiry_date !== undefined ? str(input.expiry_date) : existing.expiry_date;
  const paymentMethod = str(input.payment_method) || existing.payment_method || 'Cash';
  const notes = input.notes !== undefined ? str(input.notes) : existing.notes;
  const month = date.slice(0, 7);
  const fyLabel = str(input.fy_label) || existing.fy_label;
  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  // Synchronize inventory stock count (handle same item vs changed item)
  const invRows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
  const targetItemId = str(input.item_id) || existing.item_id;
  let nextItemName = existing.item_name;
  let nextCategory = existing.category;
  let nextUnitSize = existing.unit_size;
  let stockAfter = 0;

  if (targetItemId === existing.item_id) {
    const invIndex = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === targetItemId);
    if (invIndex !== -1) {
      const invItem = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[invIndex]])[0];
      const qtyDelta = nextQty - existing.quantity;
      stockAfter = Math.max(0, invItem.current_stock + qtyDelta);
      nextItemName = invItem.item_name;
      nextCategory = invItem.category;
      nextUnitSize = invItem.unit_size;

      const invSheetRowNum = invIndex + 1;
      await updateRow(cfg, `${TABS.INVENTORY}!A${invSheetRowNum}:P${invSheetRowNum}`, [
        invItem.id,
        invItem.item_name,
        invItem.category,
        invItem.unit_size,
        nextUnitCost > 0 ? nextUnitCost : invItem.purchase_price,
        invItem.selling_price,
        stockAfter,
        invItem.low_stock_alert,
        invItem.roast_batch,
        invItem.roast_date,
        expiryDate || invItem.expiry_date,
        now,
        invItem.created_by || actorLabel,
        invItem.created_at || invItem.updated_at || now,
        actorLabel,
        now,
      ]);
    }
  } else {
    // Reassigning purchase to a different inventory item: reverse old item stock and add to new item
    const oldInvIndex = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === existing.item_id);
    if (oldInvIndex !== -1) {
      const oldInv = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[oldInvIndex]])[0];
      const revertedStock = Math.max(0, oldInv.current_stock - existing.quantity);
      const oldRowNum = oldInvIndex + 1;
      await updateRow(cfg, `${TABS.INVENTORY}!A${oldRowNum}:P${oldRowNum}`, [
        oldInv.id,
        oldInv.item_name,
        oldInv.category,
        oldInv.unit_size,
        oldInv.purchase_price,
        oldInv.selling_price,
        revertedStock,
        oldInv.low_stock_alert,
        oldInv.roast_batch,
        oldInv.roast_date,
        oldInv.expiry_date,
        now,
        oldInv.created_by || actorLabel,
        oldInv.created_at || oldInv.updated_at || now,
        actorLabel,
        now,
      ]);
    }

    const newInvIndex = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === targetItemId);
    if (newInvIndex === -1) {
      throw new Error('Selected inventory item was not found.');
    }
    const newInv = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[newInvIndex]])[0];
    stockAfter = newInv.current_stock + nextQty;
    nextItemName = newInv.item_name;
    nextCategory = newInv.category;
    nextUnitSize = newInv.unit_size;

    const newRowNum = newInvIndex + 1;
    await updateRow(cfg, `${TABS.INVENTORY}!A${newRowNum}:P${newRowNum}`, [
      newInv.id,
      newInv.item_name,
      newInv.category,
      newInv.unit_size,
      nextUnitCost > 0 ? nextUnitCost : newInv.purchase_price,
      newInv.selling_price,
      stockAfter,
      newInv.low_stock_alert,
      newInv.roast_batch,
      newInv.roast_date,
      expiryDate || newInv.expiry_date,
      now,
      newInv.created_by || actorLabel,
      newInv.created_at || newInv.updated_at || now,
      actorLabel,
      now,
    ]);
  }

  // Synchronize linked Transactions expense row
  const businessLine = mapCategoryToBusinessLine(nextCategory);
  const txDescription = supplierName
    ? `Purchase: ${nextItemName} (${nextQty}) — ${supplierName}`
    : `Purchase: ${nextItemName} (${nextQty})`;
  const txNotes = [`Ref: ${existing.id}`, notes].filter(Boolean).join(' · ');

  let txId = existing.transaction_id;
  if (txId) {
    const txRows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:Y10000`);
    const txIndex = txRows.findIndex((r, idx) => idx > 0 && str(r[0]) === txId);
    if (txIndex !== -1) {
      const txRowNum = txIndex + 1;
      await updateRow(cfg, `${TABS.TRANSACTIONS}!A${txRowNum}:Y${txRowNum}`, [
        txId,
        date,
        'Expense',
        businessLine,
        'Inventory / Stock Purchases',
        txDescription,
        targetItemId,
        nextItemName,
        nextQty,
        nextUnitCost,
        nextTotal,
        '',
        '',
        paymentMethod,
        txNotes,
        str(txRows[txIndex][15]) || existing.created_at,
        supplierName,
        '',
        'Paid',
        nextTotal,
        0,
        fyLabel,
        str(txRows[txIndex][22]) || existing.created_by || actorLabel,
        actorLabel,
        now,
      ]);
    } else {
      txId = genId('TXN');
      await appendRow(cfg, TABS.TRANSACTIONS, [
        txId,
        date,
        'Expense',
        businessLine,
        'Inventory / Stock Purchases',
        txDescription,
        targetItemId,
        nextItemName,
        nextQty,
        nextUnitCost,
        nextTotal,
        '',
        '',
        paymentMethod,
        txNotes,
        now,
        supplierName,
        '',
        'Paid',
        nextTotal,
        0,
        fyLabel,
        actorLabel,
        '',
        '',
      ]);
    }
  } else {
    txId = genId('TXN');
    await appendRow(cfg, TABS.TRANSACTIONS, [
      txId,
      date,
      'Expense',
      businessLine,
      'Inventory / Stock Purchases',
      txDescription,
      targetItemId,
      nextItemName,
      nextQty,
      nextUnitCost,
      nextTotal,
      '',
      '',
      paymentMethod,
      txNotes,
      now,
      supplierName,
      '',
      'Paid',
      nextTotal,
      0,
      fyLabel,
      actorLabel,
      '',
      '',
    ]);
  }

  // Synchronize linked Stock_Movements row if present
  if (existing.stock_movement_id) {
    const stkRows = await getTabRows(cfg, `${TABS.STOCK_MOVEMENTS}!A1:J10000`);
    const stkIndex = stkRows.findIndex((r, idx) => idx > 0 && str(r[0]) === existing.stock_movement_id);
    if (stkIndex !== -1) {
      const stkRowNum = stkIndex + 1;
      const stockNote = [
        supplierName ? `Supplier: ${supplierName}` : 'Purchase restock',
        notes,
      ]
        .filter(Boolean)
        .join(' · ');
      await updateRow(cfg, `${TABS.STOCK_MOVEMENTS}!A${stkRowNum}:J${stkRowNum}`, [
        existing.stock_movement_id,
        date,
        targetItemId,
        nextItemName,
        'Purchase',
        nextQty,
        stockAfter,
        existing.id,
        stockNote,
        str(stkRows[stkIndex][9]) || existing.created_at,
      ]);
    }
  }

  const updated: PurchaseRecord = {
    id: existing.id,
    date,
    fy_label: fyLabel,
    month,
    supplier_name: supplierName,
    item_id: targetItemId,
    item_name: nextItemName,
    category: nextCategory,
    unit_size: nextUnitSize,
    quantity: nextQty,
    unit_cost: nextUnitCost,
    total_amount: nextTotal,
    expiry_date: expiryDate,
    payment_method: paymentMethod,
    notes,
    transaction_id: txId,
    stock_movement_id: existing.stock_movement_id,
    created_at: existing.created_at,
    created_by: existing.created_by || actorLabel,
    last_edited_by: actorLabel,
    last_edited_at: now,
  };

  const purSheetRowNum = purRowIndex + 1;
  await updateRow(cfg, `${TABS.PURCHASES}!A${purSheetRowNum}:U${purSheetRowNum}`, [
    updated.id,
    updated.date,
    updated.fy_label,
    updated.month,
    updated.supplier_name,
    updated.item_id,
    updated.item_name,
    updated.category,
    updated.unit_size,
    updated.quantity,
    updated.unit_cost,
    updated.total_amount,
    updated.expiry_date,
    updated.payment_method,
    updated.notes,
    updated.transaction_id,
    updated.stock_movement_id,
    updated.created_at,
    updated.created_by || '',
    updated.last_edited_by || '',
    updated.last_edited_at || '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Edited',
    'Purchases',
    updated.id,
    `Edited purchase: ${updated.quantity} ${updated.item_name} (${existing.total_amount} -> ${updated.total_amount})`,
    now
  );

  return updated;
}

export async function deletePurchase(id: string, actor?: ActorContext): Promise<void> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const purRows = await getTabRows(cfg, `${TABS.PURCHASES}!A1:U10000`);
  const purRow = purRows.find((r, idx) => idx > 0 && str(r[0]) === id);
  if (!purRow) {
    throw new Error(`Purchase record ${id} was not found.`);
  }
  const existing = parsePurchases([TAB_HEADERS[TABS.PURCHASES], purRow])[0];
  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  // Reverse purchased stock in Inventory
  if (existing.item_id && existing.quantity > 0) {
    const invRows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
    const invIndex = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === existing.item_id);
    if (invIndex !== -1) {
      const invItem = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[invIndex]])[0];
      const nextStock = Math.max(0, invItem.current_stock - existing.quantity);
      const sheetRowNum = invIndex + 1;
      await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:P${sheetRowNum}`, [
        invItem.id,
        invItem.item_name,
        invItem.category,
        invItem.unit_size,
        invItem.purchase_price,
        invItem.selling_price,
        nextStock,
        invItem.low_stock_alert,
        invItem.roast_batch,
        invItem.roast_date,
        invItem.expiry_date,
        now,
        invItem.created_by || actorLabel,
        invItem.created_at || invItem.updated_at || now,
        actorLabel,
        now,
      ]);
    }
  }

  await deleteRowById(cfg, TABS.PURCHASES, id);

  if (existing.transaction_id) {
    try {
      await deleteRowById(cfg, TABS.TRANSACTIONS, existing.transaction_id);
    } catch {
      // ignore if already deleted manually
    }
  }

  if (existing.stock_movement_id) {
    try {
      await deleteRowById(cfg, TABS.STOCK_MOVEMENTS, existing.stock_movement_id);
    } catch {
      // ignore if already deleted manually
    }
  }

  await appendAuditLog(
    cfg,
    actor,
    'Deleted',
    'Purchases',
    id,
    `Deleted purchase: ${existing.quantity} ${existing.item_name} (${existing.total_amount})`,
    now
  );
}

export interface CreditPaymentInput {
  date: string;
  amount: number;
  payment_method?: string;
  notes?: string;
}

export async function recordCreditPayment(
  txId: string,
  input: CreditPaymentInput
): Promise<{ transaction: Transaction; payment: CreditPayment }> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  const amount = num(input.amount);
  const method = str(input.payment_method) || 'Cash';
  const notes = str(input.notes);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Payment date must be in YYYY-MM-DD format.');
  }
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const settingsRows = await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`);
  const settings = parseSettings(settingsRows);
  if (date < settings.fy_start_date || date > settings.fy_end_date) {
    throw new Error(
      `Payment date (${date}) must fall within the active Financial Year (${settings.fy_start_date} to ${settings.fy_end_date}).`
    );
  }

  const rows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:V10000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === txId);
  if (rowIndex === -1) {
    throw new Error('Credit sale record not found.');
  }

  const existing = parseTransactions([TAB_HEADERS[TABS.TRANSACTIONS], rows[rowIndex]])[0];
  if (
    existing.type !== 'Income' ||
    (existing.business_line !== 'Coffee Beans' && existing.business_line !== 'Gadgets & Machines')
  ) {
    throw new Error(
      'Credit payments can only be recorded against Coffee Beans or Gadgets & Machines sales.'
    );
  }

  const currentDue = existing.due_amount ?? 0;
  if (currentDue <= 0) {
    throw new Error('This sale has no remaining due balance.');
  }
  if (amount > currentDue + 0.001) {
    throw new Error(`Payment (${amount}) cannot exceed remaining due (${currentDue}).`);
  }

  const applied = Math.min(currentDue, Number(amount.toFixed(2)));
  const nextDue = Math.max(0, Number((currentDue - applied).toFixed(2)));
  const nextPaid = Number((existing.amount - nextDue).toFixed(2));
  const nextStatus: CreditStatus = nextDue === 0 ? 'Paid' : 'Partial';
  const fyLabel = existing.fy_label || settings.fy_label;

  const updatedTx: Transaction = {
    ...existing,
    paid_amount: nextPaid,
    due_amount: nextDue,
    payment_status: nextStatus,
    fy_label: fyLabel,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.TRANSACTIONS}!A${sheetRowNum}:V${sheetRowNum}`, [
    updatedTx.id,
    updatedTx.date,
    updatedTx.type,
    updatedTx.business_line,
    updatedTx.category,
    updatedTx.description,
    updatedTx.item_id,
    updatedTx.item_name,
    updatedTx.quantity,
    updatedTx.unit_price,
    updatedTx.amount,
    updatedTx.student_name,
    updatedTx.course_name,
    updatedTx.payment_method,
    updatedTx.notes,
    updatedTx.created_at,
    updatedTx.party_name || '',
    updatedTx.party_phone || '',
    updatedTx.payment_status || 'Paid',
    updatedTx.paid_amount ?? updatedTx.amount,
    updatedTx.due_amount ?? 0,
    updatedTx.fy_label || fyLabel,
  ]);

  const now = new Date().toISOString();
  const payment: CreditPayment = {
    id: genId('CRD'),
    date,
    fy_label: fyLabel,
    transaction_id: updatedTx.id,
    party_name: updatedTx.party_name || 'Customer',
    party_phone: updatedTx.party_phone || '',
    business_line: updatedTx.business_line as 'Coffee Beans' | 'Gadgets & Machines',
    item_name: updatedTx.item_name || updatedTx.description,
    amount_paid: applied,
    due_after: nextDue,
    payment_method: method,
    notes,
    created_at: now,
  };

  await appendRow(cfg, TABS.CREDIT_PAYMENTS, [
    payment.id,
    payment.date,
    payment.fy_label,
    payment.transaction_id,
    payment.party_name,
    payment.party_phone,
    payment.business_line,
    payment.item_name,
    payment.amount_paid,
    payment.due_after,
    payment.payment_method,
    payment.notes,
    payment.created_at,
  ]);

  return { transaction: updatedTx, payment };
}

export interface PartyCreditPaymentInput {
  party_name: string;
  date: string;
  amount: number;
  payment_method?: string;
  notes?: string;
}

export async function recordPartyCreditPayment(
  input: PartyCreditPaymentInput
): Promise<{ payments: CreditPayment[] }> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const partyKey = str(input.party_name).toLowerCase();
  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  const amount = num(input.amount);
  const method = str(input.payment_method) || 'Cash';
  const notes = str(input.notes);

  if (!partyKey) {
    throw new Error('Party / Customer Name is required.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Payment date must be in YYYY-MM-DD format.');
  }
  if (amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const settingsRows = await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`);
  const settings = parseSettings(settingsRows);
  if (date < settings.fy_start_date || date > settings.fy_end_date) {
    throw new Error(
      `Payment date (${date}) must fall within the active Financial Year (${settings.fy_start_date} to ${settings.fy_end_date}).`
    );
  }

  const rows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:V10000`);
  const allTx = parseTransactions(rows);
  const rowIndexById = new Map<string, number>();
  rows.forEach((r, idx) => {
    if (idx > 0 && str(r[0])) {
      rowIndexById.set(str(r[0]), idx);
    }
  });

  const openInvoices = allTx
    .filter(
      (tx) =>
        tx.type === 'Income' &&
        (tx.business_line === 'Coffee Beans' || tx.business_line === 'Gadgets & Machines') &&
        (tx.due_amount ?? 0) > 0 &&
        str(tx.party_name).toLowerCase() === partyKey
    )
    .sort((a, b) => {
      const cmp = a.date.localeCompare(b.date);
      return cmp !== 0 ? cmp : a.created_at.localeCompare(b.created_at);
    });

  if (openInvoices.length === 0) {
    throw new Error(`No open credit invoices found for ${str(input.party_name)}.`);
  }

  const totalPartyDue = Number(
    openInvoices.reduce((sum, tx) => sum + (tx.due_amount ?? 0), 0).toFixed(2)
  );
  if (amount > totalPartyDue + 0.001) {
    throw new Error(
      `Payment (${amount}) cannot exceed total remaining due (${totalPartyDue}) for ${str(input.party_name)}.`
    );
  }

  let remaining = Number(amount.toFixed(2));
  const payments: CreditPayment[] = [];
  const now = new Date().toISOString();

  for (const inv of openInvoices) {
    if (remaining <= 0) break;
    const invDue = inv.due_amount ?? 0;
    const applied = Math.min(remaining, invDue);
    if (applied <= 0) continue;

    const nextDue = Math.max(0, Number((invDue - applied).toFixed(2)));
    const nextPaid = Number((inv.amount - nextDue).toFixed(2));
    const nextStatus: CreditStatus = nextDue === 0 ? 'Paid' : 'Partial';
    const fyLabel = inv.fy_label || settings.fy_label;

    const rowIndex = rowIndexById.get(inv.id);
    if (rowIndex === undefined) continue;
    const sheetRowNum = rowIndex + 1;

    await updateRow(cfg, `${TABS.TRANSACTIONS}!A${sheetRowNum}:V${sheetRowNum}`, [
      inv.id,
      inv.date,
      inv.type,
      inv.business_line,
      inv.category,
      inv.description,
      inv.item_id,
      inv.item_name,
      inv.quantity,
      inv.unit_price,
      inv.amount,
      inv.student_name,
      inv.course_name,
      inv.payment_method,
      inv.notes,
      inv.created_at,
      inv.party_name || '',
      inv.party_phone || '',
      nextStatus,
      nextPaid,
      nextDue,
      fyLabel,
    ]);

    const payment: CreditPayment = {
      id: genId('CRD'),
      date,
      fy_label: fyLabel,
      transaction_id: inv.id,
      party_name: inv.party_name || str(input.party_name),
      party_phone: inv.party_phone || '',
      business_line: inv.business_line as 'Coffee Beans' | 'Gadgets & Machines',
      item_name: inv.item_name || inv.description,
      amount_paid: applied,
      due_after: nextDue,
      payment_method: method,
      notes,
      created_at: now,
    };

    await appendRow(cfg, TABS.CREDIT_PAYMENTS, [
      payment.id,
      payment.date,
      payment.fy_label,
      payment.transaction_id,
      payment.party_name,
      payment.party_phone,
      payment.business_line,
      payment.item_name,
      payment.amount_paid,
      payment.due_after,
      payment.payment_method,
      payment.notes,
      payment.created_at,
    ]);

    payments.push(payment);
    remaining = Number((remaining - applied).toFixed(2));
  }

  return { payments };
}

export interface SaveCherryBatchInput {
  date: string;
  fy_label?: string;
  batch_name: string;
  supplier_name?: string;
  process_method?: string;
  stage?: CherryStage;
  cherry_weight_kg: number;
  green_output_kg?: number;
  roasted_weight_sent_kg?: number;
  roasted_output_kg?: number;
  cherry_cost?: number;
  processing_cost?: number;
  drying_hulling_cost?: number;
  roasting_rate_per_kg?: number;
  roasting_fee?: number;
  packaging_cost?: number;
  bag_weight_g?: number;
  target_selling_price?: number;
  payment_method?: string;
  notes?: string;
  sync_expense?: boolean;
  include_cherry_cost?: boolean;
  purchase_id?: string;
}

function computeCherryMetrics(input: SaveCherryBatchInput) {
  const cherryWeightKg = Math.max(0, num(input.cherry_weight_kg));
  const greenOutputKg = Math.max(0, num(input.green_output_kg));
  const roastedWeightSentKg = Math.max(0, num(input.roasted_weight_sent_kg));
  const roastedOutputKg = Math.max(0, num(input.roasted_output_kg));

  const cherryCost = Math.max(0, num(input.cherry_cost));
  const processingCost = Math.max(0, num(input.processing_cost));
  const dryingHullingCost = Math.max(0, num(input.drying_hulling_cost));
  const roastingRatePerKg =
    input.roasting_rate_per_kg !== undefined ? Math.max(0, num(input.roasting_rate_per_kg)) : 100;
  const roastingFee = Math.max(0, num(input.roasting_fee));
  const packagingCost = Math.max(0, num(input.packaging_cost));

  const totalCost = Number(
    (cherryCost + processingCost + dryingHullingCost + roastingFee + packagingCost).toFixed(2)
  );
  const activeWeightKg =
    roastedOutputKg > 0
      ? roastedOutputKg
      : greenOutputKg > 0
      ? greenOutputKg
      : cherryWeightKg;
  const costPerKg =
    activeWeightKg > 0 ? Number((totalCost / activeWeightKg).toFixed(2)) : 0;
  const bagWeightG = Math.max(1, num(input.bag_weight_g || 250));
  const costPerBag = Number(((costPerKg * bagWeightG) / 1000).toFixed(2));
  const targetSellingPrice = Math.max(0, num(input.target_selling_price));

  const autoStage: CherryStage =
    roastedOutputKg > 0
      ? 'Roasted/Completed'
      : greenOutputKg > 0
      ? 'Parchment/Green Ready'
      : 'Fresh Cherry';
  const stage: CherryStage = input.stage ? normalizeCherryStage(input.stage) : autoStage;

  return {
    cherryWeightKg,
    greenOutputKg,
    roastedWeightSentKg,
    roastedOutputKg,
    cherryCost,
    processingCost,
    dryingHullingCost,
    roastingRatePerKg,
    roastingFee,
    packagingCost,
    totalCost,
    activeWeightKg,
    costPerKg,
    bagWeightG,
    costPerBag,
    targetSellingPrice,
    stage,
  };
}

interface CherryExpenseSyncParams {
  cfg: EnvConfig;
  batchId: string;
  existingTxIdStr: string;
  date: string;
  fyLabel: string;
  batchName: string;
  supplierName: string;
  processMethod: string;
  paymentMethod: string;
  notes: string;
  purchaseId: string;
  syncExpense: boolean;
  includeCherryCost: boolean;
  createdAtFallback: string;
  actor?: ActorContext;
  metrics: ReturnType<typeof computeCherryMetrics>;
}

async function syncRedCherryBatchExpenses(params: CherryExpenseSyncParams): Promise<string> {
  const {
    cfg,
    batchId,
    existingTxIdStr,
    date,
    fyLabel,
    batchName,
    supplierName,
    processMethod,
    paymentMethod,
    notes,
    purchaseId,
    syncExpense,
    includeCherryCost,
    createdAtFallback,
    actor,
    metrics,
  } = params;

  const actorLabel = actorLabelOf(actor);
  const now = new Date().toISOString();
  const storedIds = new Set(
    existingTxIdStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const refToken = `Ref: ${batchId}`;

  const txRows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:Y10000`);
  const matchedRows: Array<{
    rowIndex: number;
    id: string;
    notes: string;
    createdAt: string;
    createdBy: string;
  }> = [];

  for (let i = 1; i < txRows.length; i++) {
    const r = txRows[i];
    const id = str(r[0]);
    const rowNotes = str(r[14]);
    const hasBatchRef = rowNotes
      .split(' · ')
      .some((part) => part.trim() === refToken);
    if (storedIds.has(id) || hasBatchRef) {
      matchedRows.push({
        rowIndex: i,
        id,
        notes: rowNotes,
        createdAt: str(r[15]) || createdAtFallback,
        createdBy: str(r[22]) || actorLabel,
      });
    }
  }

  const desiredComponents: Array<{
    key: string;
    label: string;
    amount: number;
    qty: number;
  }> = [];

  if (syncExpense) {
    if (metrics.processingCost > 0) {
      desiredComponents.push({
        key: 'processing',
        label: 'Processing & Depulping Cost',
        amount: metrics.processingCost,
        qty: metrics.cherryWeightKg > 0 ? metrics.cherryWeightKg : metrics.activeWeightKg || 1,
      });
    }
    if (metrics.dryingHullingCost > 0) {
      desiredComponents.push({
        key: 'drying_hulling',
        label: 'Drying & Hulling Cost',
        amount: metrics.dryingHullingCost,
        qty: metrics.greenOutputKg > 0 ? metrics.greenOutputKg : metrics.activeWeightKg || 1,
      });
    }
    if (metrics.packagingCost > 0) {
      desiredComponents.push({
        key: 'packaging',
        label: 'Packaging (Bags/Labels) Cost',
        amount: metrics.packagingCost,
        qty: metrics.activeWeightKg || 1,
      });
    }
    if (metrics.roastingFee > 0) {
      desiredComponents.push({
        key: 'roasting',
        label: 'Total Outsourced Roasting Fee',
        amount: metrics.roastingFee,
        qty:
          metrics.roastedWeightSentKg > 0
            ? metrics.roastedWeightSentKg
            : metrics.roastedOutputKg > 0
            ? metrics.roastedOutputKg
            : metrics.activeWeightKg || 1,
      });
    }
    // Never re-log Fresh Red Cherry Purchase Cost when linked to an existing Purchase entry
    if (!purchaseId && includeCherryCost && metrics.cherryCost > 0) {
      desiredComponents.push({
        key: 'cherry',
        label: 'Fresh Red Cherry Cost',
        amount: metrics.cherryCost,
        qty: metrics.cherryWeightKg > 0 ? metrics.cherryWeightKg : metrics.activeWeightKg || 1,
      });
    }
  }

  const claimedIndices = new Set<number>();
  const activeTxIds: string[] = [];
  const monthLabel = date.slice(0, 7);

  for (const comp of desiredComponents) {
    let existingMatch = matchedRows.find(
      (m) => !claimedIndices.has(m.rowIndex) && m.notes.includes(`Cost: ${comp.key}`)
    );
    if (!existingMatch) {
      existingMatch = matchedRows.find((m) => !claimedIndices.has(m.rowIndex));
    }

    const desc = supplierName
      ? `${comp.label}: ${batchName} (${processMethod}) — ${supplierName}`
      : `${comp.label}: ${batchName} (${processMethod})`;

    const txNotes = [
      refToken,
      `Cost: ${comp.key}`,
      `Lot: ${batchName}`,
      `FY: ${fyLabel}`,
      `Month: ${monthLabel}`,
      purchaseId ? `Purchase: ${purchaseId}` : '',
      notes,
    ]
      .filter(Boolean)
      .join(' · ');

    const unitExpense = comp.qty > 0 ? Number((comp.amount / comp.qty).toFixed(2)) : comp.amount;

    if (existingMatch) {
      claimedIndices.add(existingMatch.rowIndex);
      const txRowNum = existingMatch.rowIndex + 1;
      await updateRow(cfg, `${TABS.TRANSACTIONS}!A${txRowNum}:Y${txRowNum}`, [
        existingMatch.id,
        date,
        'Expense',
        'Coffee Beans',
        'Red Cherry Expenses',
        desc,
        '',
        batchName,
        comp.qty,
        unitExpense,
        comp.amount,
        '',
        '',
        paymentMethod,
        txNotes,
        existingMatch.createdAt,
        '',
        '',
        'Paid',
        comp.amount,
        0,
        fyLabel,
        existingMatch.createdBy,
        actorLabel,
        now,
      ]);
      activeTxIds.push(existingMatch.id);
    } else {
      const newTxId = genId('TXN');
      await appendRow(cfg, TABS.TRANSACTIONS, [
        newTxId,
        date,
        'Expense',
        'Coffee Beans',
        'Red Cherry Expenses',
        desc,
        '',
        batchName,
        comp.qty,
        unitExpense,
        comp.amount,
        '',
        '',
        paymentMethod,
        txNotes,
        createdAtFallback,
        '',
        '',
        'Paid',
        comp.amount,
        0,
        fyLabel,
        actorLabel,
        '',
        '',
      ]);
      activeTxIds.push(newTxId);
    }
  }

  const indicesToDelete = matchedRows
    .filter((m) => !claimedIndices.has(m.rowIndex))
    .map((m) => m.rowIndex);
  if (indicesToDelete.length > 0) {
    await deleteRowsByIndices(cfg, TABS.TRANSACTIONS, indicesToDelete);
  }

  return activeTxIds.join(',');
}

export async function createCherryBatch(
  input: SaveCherryBatchInput,
  actor?: ActorContext
): Promise<CherryBatch> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Batch date must be in YYYY-MM-DD format.');
  }
  const settings = parseSettings(await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`));
  if (date < settings.fy_start_date || date > settings.fy_end_date) {
    throw new Error(
      `Batch date (${date}) must fall within ${settings.fy_label} (${settings.fy_start_date} to ${settings.fy_end_date}).`
    );
  }

  const batchName = str(input.batch_name);
  if (!batchName) {
    throw new Error('Batch / Lot name is required.');
  }

  const m = computeCherryMetrics(input);
  if (m.cherryWeightKg <= 0 && m.greenOutputKg <= 0 && m.roastedOutputKg <= 0) {
    throw new Error('Enter at least one weight (Fresh Cherry, Green Output, or Roasted Output).');
  }

  const batchId = genId('CHY');
  const fyLabel = str(input.fy_label) || settings.fy_label;
  const supplierName = str(input.supplier_name);
  const processMethod = str(input.process_method) || 'Natural';
  const paymentMethod = str(input.payment_method) || 'Cash';
  const notes = str(input.notes);
  const purchaseId = str(input.purchase_id);
  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  const syncExpense = input.sync_expense !== false;
  const includeCherryCost = Boolean(input.include_cherry_cost) && !purchaseId;

  const txId = await syncRedCherryBatchExpenses({
    cfg,
    batchId,
    existingTxIdStr: '',
    date,
    fyLabel,
    batchName,
    supplierName,
    processMethod,
    paymentMethod,
    notes,
    purchaseId,
    syncExpense,
    includeCherryCost,
    createdAtFallback: now,
    actor,
    metrics: m,
  });

  const batch: CherryBatch = {
    id: batchId,
    date,
    fy_label: fyLabel,
    batch_name: batchName,
    supplier_name: supplierName,
    process_method: processMethod,
    stage: m.stage,
    cherry_weight_kg: m.cherryWeightKg,
    green_output_kg: m.greenOutputKg,
    roasted_weight_sent_kg: m.roastedWeightSentKg,
    roasted_output_kg: m.roastedOutputKg,
    cherry_cost: m.cherryCost,
    processing_cost: m.processingCost,
    drying_hulling_cost: m.dryingHullingCost,
    roasting_rate_per_kg: m.roastingRatePerKg,
    roasting_fee: m.roastingFee,
    packaging_cost: m.packagingCost,
    total_cost: m.totalCost,
    active_weight_kg: m.activeWeightKg,
    cost_per_kg: m.costPerKg,
    bag_weight_g: m.bagWeightG,
    cost_per_bag: m.costPerBag,
    target_selling_price: m.targetSellingPrice,
    notes,
    transaction_id: txId,
    purchase_id: purchaseId,
    created_at: now,
    created_by: actorLabel,
    last_edited_by: '',
    last_edited_at: '',
  };

  await appendRow(cfg, TABS.CHERRY_BATCHES, [
    batch.id,
    batch.date,
    batch.fy_label,
    batch.batch_name,
    batch.supplier_name,
    batch.process_method,
    batch.stage,
    batch.cherry_weight_kg,
    batch.green_output_kg,
    batch.roasted_weight_sent_kg,
    batch.roasted_output_kg,
    batch.cherry_cost,
    batch.processing_cost,
    batch.drying_hulling_cost,
    batch.roasting_rate_per_kg,
    batch.roasting_fee,
    batch.packaging_cost,
    batch.total_cost,
    batch.active_weight_kg,
    batch.cost_per_kg,
    batch.bag_weight_g,
    batch.cost_per_bag,
    batch.target_selling_price,
    batch.notes,
    batch.transaction_id,
    batch.created_at,
    batch.purchase_id || '',
    batch.created_by || '',
    batch.last_edited_by || '',
    batch.last_edited_at || '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Added',
    'Red Cherry COGS',
    batch.id,
    `Saved batch ${batch.batch_name} (${batch.cherry_weight_kg} kg cherry, total COGS: ${batch.total_cost})`,
    now
  );

  return batch;
}

export async function updateCherryBatch(
  id: string,
  input: SaveCherryBatchInput,
  actor?: ActorContext
): Promise<CherryBatch> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.CHERRY_BATCHES}!A1:AD5000`);
  const rowIndex = rows.findIndex((r, idx) => idx > 0 && str(r[0]) === id);
  if (rowIndex === -1) {
    throw new Error('Red Cherry batch not found.');
  }
  const existing = parseCherryBatches([TAB_HEADERS[TABS.CHERRY_BATCHES], rows[rowIndex]])[0];

  const date = str(input.date) || existing.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Batch date must be in YYYY-MM-DD format.');
  }
  const settings = parseSettings(await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`));
  const fyLabel = str(input.fy_label) || existing.fy_label || settings.fy_label;
  const batchName = str(input.batch_name) || existing.batch_name;
  const supplierName =
    input.supplier_name !== undefined ? str(input.supplier_name) : existing.supplier_name;
  const processMethod = str(input.process_method) || existing.process_method || 'Natural';
  const paymentMethod = str(input.payment_method) || 'Cash';
  const notes = input.notes !== undefined ? str(input.notes) : existing.notes;
  const purchaseId =
    input.purchase_id !== undefined ? str(input.purchase_id) : existing.purchase_id || '';
  const m = computeCherryMetrics({ ...input, batch_name: batchName, date });

  if (m.cherryWeightKg <= 0 && m.greenOutputKg <= 0 && m.roastedOutputKg <= 0) {
    throw new Error('Enter at least one weight (Fresh Cherry, Green Output, or Roasted Output).');
  }

  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);
  const syncExpense = input.sync_expense !== false;
  const includeCherryCost = Boolean(input.include_cherry_cost) && !purchaseId;

  const txId = await syncRedCherryBatchExpenses({
    cfg,
    batchId: existing.id,
    existingTxIdStr: existing.transaction_id,
    date,
    fyLabel,
    batchName,
    supplierName,
    processMethod,
    paymentMethod,
    notes,
    purchaseId,
    syncExpense,
    includeCherryCost,
    createdAtFallback: existing.created_at || now,
    actor,
    metrics: m,
  });

  const updated: CherryBatch = {
    id: existing.id,
    date,
    fy_label: fyLabel,
    batch_name: batchName,
    supplier_name: supplierName,
    process_method: processMethod,
    stage: m.stage,
    cherry_weight_kg: m.cherryWeightKg,
    green_output_kg: m.greenOutputKg,
    roasted_weight_sent_kg: m.roastedWeightSentKg,
    roasted_output_kg: m.roastedOutputKg,
    cherry_cost: m.cherryCost,
    processing_cost: m.processingCost,
    drying_hulling_cost: m.dryingHullingCost,
    roasting_rate_per_kg: m.roastingRatePerKg,
    roasting_fee: m.roastingFee,
    packaging_cost: m.packagingCost,
    total_cost: m.totalCost,
    active_weight_kg: m.activeWeightKg,
    cost_per_kg: m.costPerKg,
    bag_weight_g: m.bagWeightG,
    cost_per_bag: m.costPerBag,
    target_selling_price: m.targetSellingPrice,
    notes,
    transaction_id: txId,
    purchase_id: purchaseId,
    created_at: existing.created_at,
    created_by: existing.created_by || actorLabel,
    last_edited_by: actorLabel,
    last_edited_at: now,
  };

  const sheetRowNum = rowIndex + 1;
  await updateRow(cfg, `${TABS.CHERRY_BATCHES}!A${sheetRowNum}:AD${sheetRowNum}`, [
    updated.id,
    updated.date,
    updated.fy_label,
    updated.batch_name,
    updated.supplier_name,
    updated.process_method,
    updated.stage,
    updated.cherry_weight_kg,
    updated.green_output_kg,
    updated.roasted_weight_sent_kg,
    updated.roasted_output_kg,
    updated.cherry_cost,
    updated.processing_cost,
    updated.drying_hulling_cost,
    updated.roasting_rate_per_kg,
    updated.roasting_fee,
    updated.packaging_cost,
    updated.total_cost,
    updated.active_weight_kg,
    updated.cost_per_kg,
    updated.bag_weight_g,
    updated.cost_per_bag,
    updated.target_selling_price,
    updated.notes,
    updated.transaction_id,
    updated.created_at,
    updated.purchase_id || '',
    updated.created_by || '',
    updated.last_edited_by || '',
    updated.last_edited_at || '',
  ]);

  await appendAuditLog(
    cfg,
    actor,
    'Edited',
    'Red Cherry COGS',
    updated.id,
    `Updated batch ${updated.batch_name} (total COGS: ${updated.total_cost})`,
    now
  );

  return updated;
}

export async function deleteCherryBatch(id: string, actor?: ActorContext): Promise<void> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const rows = await getTabRows(cfg, `${TABS.CHERRY_BATCHES}!A1:AD5000`);
  const row = rows.find((r, idx) => idx > 0 && str(r[0]) === id);
  if (!row) {
    throw new Error(`Red Cherry batch ${id} not found.`);
  }
  const batchName = str(row[3]) || id;
  const txIdStr = str(row[24]);
  const storedIds = new Set(
    txIdStr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const refToken = `Ref: ${id}`;

  await deleteRowById(cfg, TABS.CHERRY_BATCHES, id);

  const txRows = await getTabRows(cfg, `${TABS.TRANSACTIONS}!A1:O10000`);
  const txIndices: number[] = [];
  for (let i = 1; i < txRows.length; i++) {
    const r = txRows[i];
    const txId = str(r[0]);
    const rowNotes = str(r[14]);
    const hasBatchRef = rowNotes
      .split(' · ')
      .some((part) => part.trim() === refToken);
    if (storedIds.has(txId) || hasBatchRef) {
      txIndices.push(i);
    }
  }
  if (txIndices.length > 0) {
    await deleteRowsByIndices(cfg, TABS.TRANSACTIONS, txIndices);
  }

  await appendAuditLog(
    cfg,
    actor,
    'Deleted',
    'Red Cherry COGS',
    id,
    `Deleted batch ${batchName}`
  );
}

export interface PushCogsToInventoryInput {
  inventory_item_id?: string;
  item_name?: string;
  unit_size?: string;
  purchase_price: number;
  selling_price?: number;
  add_stock_units?: number;
  low_stock_alert?: number;
  roast_batch?: string;
  roast_date?: string;
  notes?: string;
  purchase_id?: string;
  cherry_weight_used_kg?: number;
}

export async function pushCogsToInventory(
  input: PushCogsToInventoryInput,
  actor?: ActorContext
): Promise<InventoryItem> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const purchasePrice = Math.max(0, num(input.purchase_price));
  const sellingPrice = input.selling_price !== undefined ? Math.max(0, num(input.selling_price)) : undefined;
  const addUnits = Math.max(0, num(input.add_stock_units));
  const date = str(input.roast_date) || new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const actorLabel = actorLabelOf(actor);

  const invRows = await getTabRows(cfg, `${TABS.INVENTORY}!A1:P5000`);
  const targetId = str(input.inventory_item_id);

  if (targetId) {
    const rowIndex = invRows.findIndex((r, idx) => idx > 0 && str(r[0]) === targetId);
    if (rowIndex === -1) {
      throw new Error('Selected Coffee Beans inventory item was not found.');
    }
    const existing = parseInventory([TAB_HEADERS[TABS.INVENTORY], invRows[rowIndex]])[0];
    const nextStock = Number((existing.current_stock + addUnits).toFixed(2));

    const updated: InventoryItem = {
      ...existing,
      unit_size: str(input.unit_size) || existing.unit_size,
      purchase_price: purchasePrice,
      selling_price:
        sellingPrice !== undefined && sellingPrice > 0 ? sellingPrice : existing.selling_price,
      current_stock: nextStock,
      roast_batch: str(input.roast_batch) || existing.roast_batch,
      roast_date: str(input.roast_date) || existing.roast_date,
      updated_at: now,
      created_by: existing.created_by || actorLabel,
      created_at: existing.created_at || existing.updated_at || now,
      last_edited_by: actorLabel,
      last_edited_at: now,
    };

    const sheetRowNum = rowIndex + 1;
    await updateRow(cfg, `${TABS.INVENTORY}!A${sheetRowNum}:P${sheetRowNum}`, [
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
      updated.created_by,
      updated.created_at,
      updated.last_edited_by,
      updated.last_edited_at,
    ]);

    const purchaseId = str(input.purchase_id);
    const cherryUsedKg = Math.max(0, num(input.cherry_weight_used_kg));
    const purchaseTag =
      purchaseId && cherryUsedKg > 0
        ? `[Purchase: ${purchaseId} | CherryUsed: ${cherryUsedKg} kg]`
        : '';

    if (addUnits > 0 || purchaseTag) {
      const movementNotes = [
        str(input.notes) || 'Stocked via Red Cherry COGS Calculator (no duplicate expense)',
        purchaseTag,
      ]
        .filter(Boolean)
        .join(' · ');

      await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
        genId('STK'),
        date,
        updated.id,
        updated.item_name,
        'Adjustment',
        addUnits,
        updated.current_stock,
        updated.roast_batch || purchaseId || updated.id,
        movementNotes,
        now,
      ]);
    }

    await appendAuditLog(
      cfg,
      actor,
      'Edited',
      'Red Cherry COGS',
      updated.id,
      `Applied COGS & +${addUnits} units to ${updated.item_name} (cost: ${updated.purchase_price})`,
      now
    );

    return updated;
  }

  const itemName = str(input.item_name);
  if (!itemName) {
    throw new Error('Item name is required when creating a new Coffee Beans SKU.');
  }

  const created: InventoryItem = {
    id: genId('INV'),
    item_name: itemName,
    category: 'Coffee Beans',
    unit_size: str(input.unit_size) || '250g bag',
    purchase_price: purchasePrice,
    selling_price: sellingPrice ?? 0,
    current_stock: addUnits,
    low_stock_alert: Math.max(0, num(input.low_stock_alert ?? 5)),
    roast_batch: str(input.roast_batch),
    roast_date: str(input.roast_date),
    expiry_date: '',
    updated_at: now,
    created_by: actorLabel,
    created_at: now,
    last_edited_by: '',
    last_edited_at: '',
  };

  await appendRow(cfg, TABS.INVENTORY, [
    created.id,
    created.item_name,
    created.category,
    created.unit_size,
    created.purchase_price,
    created.selling_price,
    created.current_stock,
    created.low_stock_alert,
    created.roast_batch,
    created.roast_date,
    created.expiry_date,
    created.updated_at,
    created.created_by,
    created.created_at,
    created.last_edited_by,
    created.last_edited_at,
  ]);

  const purchaseId = str(input.purchase_id);
  const cherryUsedKg = Math.max(0, num(input.cherry_weight_used_kg));
  const purchaseTag =
    purchaseId && cherryUsedKg > 0
      ? `[Purchase: ${purchaseId} | CherryUsed: ${cherryUsedKg} kg]`
      : '';

  if (addUnits > 0 || purchaseTag) {
    const movementNotes = [
      str(input.notes) || 'Created via Red Cherry COGS Calculator (no duplicate expense)',
      purchaseTag,
    ]
      .filter(Boolean)
      .join(' · ');

    await appendRow(cfg, TABS.STOCK_MOVEMENTS, [
      genId('STK'),
      date,
      created.id,
      created.item_name,
      'Adjustment',
      addUnits,
      created.current_stock,
      created.roast_batch || purchaseId || created.id,
      movementNotes,
      now,
    ]);
  }

  await appendAuditLog(
    cfg,
    actor,
    'Added',
    'Red Cherry COGS',
    created.id,
    `Created Coffee Beans SKU ${created.item_name} (${addUnits} units, cost: ${created.purchase_price})`,
    now
  );

  return created;
}

export interface CashBankEntryInput {
  date: string;
  entry_type: CashBankEntryType;
  account?: CashBankAccount;
  amount: number;
  notes?: string;
}

export async function createCashBankEntry(input: CashBankEntryInput): Promise<CashBankEntry> {
  const cfg = getEnvConfig();
  await ensureSheetStructure(false);

  const settings = parseSettings(await getTabRows(cfg, `${TABS.SETTINGS}!A1:B50`));
  const date = str(input.date) || new Date().toISOString().slice(0, 10);
  if (date < settings.fy_start_date || date > settings.fy_end_date) {
    throw new Error(
      `Entry date (${date}) must fall within the active Financial Year (${settings.fy_start_date} to ${settings.fy_end_date}).`
    );
  }

  const entryType = normalizeCashBankEntryType(input.entry_type);
  const account: CashBankAccount =
    entryType === 'Cash to Bank'
      ? 'Cash'
      : entryType === 'Bank to Cash'
      ? 'Bank'
      : input.account === 'Bank'
      ? 'Bank'
      : 'Cash';
  const amount = Number(Math.max(0, num(input.amount)).toFixed(2));
  if (amount <= 0) {
    throw new Error('Amount must be greater than zero.');
  }

  const now = new Date().toISOString();
  const entry: CashBankEntry = {
    id: genId('CB'),
    date,
    fy_label: settings.fy_label,
    entry_type: entryType,
    account,
    amount,
    notes: str(input.notes),
    created_at: now,
  };

  await appendRow(cfg, TABS.CASH_BANK_LEDGER, [
    entry.id,
    entry.date,
    entry.fy_label,
    entry.entry_type,
    entry.account,
    entry.amount,
    entry.notes,
    entry.created_at,
  ]);

  return entry;
}

export async function deleteCashBankEntry(id: string): Promise<void> {
  const cfg = getEnvConfig();
  await deleteRowById(cfg, TABS.CASH_BANK_LEDGER, id);
}

