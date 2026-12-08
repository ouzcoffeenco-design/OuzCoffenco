import type {
  AuthSessionStatus,
  BusinessLine,
  Enrollment,
  FinancialYearSettings,
  InventoryCategory,
  InventoryItem,
  Transaction,
  TransactionType,
  WorkspaceData,
} from './types.ts';

export class UnauthorizedError extends Error {
  constructor(message = 'Session expired. Please log in again.') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

async function requestJson<T>(url: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(options.headers || {}),
    },
  });

  const body = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/auth/')) {
    throw new UnauthorizedError(body.error || 'Authentication required. Please log in.');
  }
  if (!res.ok) {
    throw new Error(body.error || `Request failed (${res.status})`);
  }
  return body as T;
}

export function fetchAuthSession(): Promise<AuthSessionStatus> {
  return requestJson<AuthSessionStatus>('/api/auth/session');
}

export function loginAdminApi(username: string, password: string): Promise<AuthSessionStatus> {
  return requestJson<AuthSessionStatus>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });
}

export function logoutAdminApi(): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export function fetchWorkspace(): Promise<WorkspaceData> {
  return requestJson<WorkspaceData>('/api/workspace');
}

export function initGoogleSheet(): Promise<WorkspaceData> {
  return requestJson<WorkspaceData>('/api/sheets/init', { method: 'POST' });
}

export function saveSettings(settings: FinancialYearSettings): Promise<FinancialYearSettings> {
  return requestJson<FinancialYearSettings>('/api/settings', {
    method: 'PUT',
    body: JSON.stringify(settings),
  });
}

export interface SaveInventoryPayload {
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

export function createInventoryItemApi(payload: SaveInventoryPayload): Promise<InventoryItem> {
  return requestJson<InventoryItem>('/api/inventory', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateInventoryItemApi(
  id: string,
  payload: SaveInventoryPayload
): Promise<InventoryItem> {
  return requestJson<InventoryItem>(`/api/inventory/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function adjustStockApi(
  id: string,
  payload: { mode: 'add' | 'subtract' | 'set'; quantity: number; notes?: string; date?: string }
): Promise<InventoryItem> {
  return requestJson<InventoryItem>(`/api/inventory/${encodeURIComponent(id)}/adjust`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteInventoryItemApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface CreateTransactionPayload {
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

export function createTransactionApi(payload: CreateTransactionPayload): Promise<Transaction> {
  return requestJson<Transaction>('/api/transactions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteTransactionApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface CreateEnrollmentPayload {
  enrollment_date: string;
  student_name: string;
  phone?: string;
  course_name: string;
  total_fee: number;
  paid_amount: number;
  payment_method?: string;
  notes?: string;
}

export function createEnrollmentApi(payload: CreateEnrollmentPayload): Promise<Enrollment> {
  return requestJson<Enrollment>('/api/enrollments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function recordEnrollmentPaymentApi(
  id: string,
  payload: { date: string; amount: number; payment_method?: string; notes?: string }
): Promise<Enrollment> {
  return requestJson<Enrollment>(`/api/enrollments/${encodeURIComponent(id)}/payment`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}
