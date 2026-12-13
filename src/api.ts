import type {
  AuthSessionStatus,
  BusinessLine,
  CashBankAccount,
  CashBankEntry,
  CashBankEntryType,
  CherryBatch,
  CherryStage,
  CreditPayment,
  CreditStatus,
  Enrollment,
  FinancialYearSettings,
  InventoryCategory,
  InventoryItem,
  PurchaseRecord,
  SalaryRecord,
  SalaryRecordType,
  StaffAccessAccount,
  StaffMember,
  StaffStatus,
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
    body: JSON.stringify({ mode: 'admin', username, password }),
  });
}

export function loginStaffApi(staffId: string, pin: string): Promise<AuthSessionStatus> {
  return requestJson<AuthSessionStatus>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ mode: 'staff', staff_id: staffId, pin }),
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
  party_name?: string;
  party_phone?: string;
  payment_status?: CreditStatus;
  paid_amount?: number;
  due_amount?: number;
  fy_label?: string;
}

export function createTransactionApi(payload: CreateTransactionPayload): Promise<Transaction> {
  return requestJson<Transaction>('/api/transactions', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateTransactionApi(
  id: string,
  payload: CreateTransactionPayload
): Promise<Transaction> {
  return requestJson<Transaction>(`/api/transactions/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteTransactionApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/transactions/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function recordCreditPaymentApi(
  transactionId: string,
  payload: { date: string; amount: number; payment_method?: string; notes?: string }
): Promise<{ transaction: Transaction; payment: CreditPayment }> {
  return requestJson<{ transaction: Transaction; payment: CreditPayment }>(
    `/api/credit/${encodeURIComponent(transactionId)}/payment`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export function recordPartyCreditPaymentApi(payload: {
  party_name: string;
  date: string;
  amount: number;
  payment_method?: string;
  notes?: string;
}): Promise<{ payments: CreditPayment[] }> {
  return requestJson<{ payments: CreditPayment[] }>('/api/credit/party-payment', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface CreateEnrollmentPayload {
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

export function createEnrollmentApi(payload: CreateEnrollmentPayload): Promise<Enrollment> {
  return requestJson<Enrollment>('/api/enrollments', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface UpdateEnrollmentPayload {
  enrollment_date: string;
  student_name: string;
  phone?: string;
  course_name: string;
  batch_timing?: string;
  total_fee: number;
  notes?: string;
}

export function updateEnrollmentApi(
  id: string,
  payload: UpdateEnrollmentPayload
): Promise<Enrollment> {
  return requestJson<Enrollment>(`/api/enrollments/${encodeURIComponent(id)}`, {
    method: 'PUT',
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

export interface SaveStaffPayload {
  staff_name: string;
  role: string;
  monthly_base_salary: number;
  join_date?: string;
  status?: StaffStatus;
  notes?: string;
}

export function createStaffApi(payload: SaveStaffPayload): Promise<StaffMember> {
  return requestJson<StaffMember>('/api/staff', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateStaffApi(id: string, payload: SaveStaffPayload): Promise<StaffMember> {
  return requestJson<StaffMember>(`/api/staff/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteStaffApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/staff/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface CreateSalaryRecordPayload {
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

export function createSalaryRecordApi(payload: CreateSalaryRecordPayload): Promise<SalaryRecord> {
  return requestJson<SalaryRecord>('/api/salary', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateSalaryRecordApi(
  id: string,
  payload: CreateSalaryRecordPayload
): Promise<SalaryRecord> {
  return requestJson<SalaryRecord>(`/api/salary/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteSalaryRecordApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/salary/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface SavePurchasePayload {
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

export function createPurchaseApi(payload: SavePurchasePayload): Promise<PurchaseRecord> {
  return requestJson<PurchaseRecord>('/api/purchases', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updatePurchaseApi(
  id: string,
  payload: SavePurchasePayload
): Promise<PurchaseRecord> {
  return requestJson<PurchaseRecord>(`/api/purchases/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deletePurchaseApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/purchases/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface SaveCherryBatchPayload {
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

export interface PushCogsToInventoryPayload {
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

export function createCherryBatchApi(payload: SaveCherryBatchPayload): Promise<CherryBatch> {
  return requestJson<CherryBatch>('/api/cherry-batches', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateCherryBatchApi(
  id: string,
  payload: SaveCherryBatchPayload
): Promise<CherryBatch> {
  return requestJson<CherryBatch>(`/api/cherry-batches/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteCherryBatchApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/cherry-batches/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function pushCogsToInventoryApi(payload: PushCogsToInventoryPayload): Promise<InventoryItem> {
  return requestJson<InventoryItem>('/api/cherry-batches/push-inventory', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export interface CreateCashBankEntryPayload {
  date: string;
  entry_type: CashBankEntryType;
  account?: CashBankAccount;
  amount: number;
  notes?: string;
}

export function createCashBankEntryApi(payload: CreateCashBankEntryPayload): Promise<CashBankEntry> {
  return requestJson<CashBankEntry>('/api/cash-bank', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteCashBankEntryApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/cash-bank/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export interface SaveStaffAccessPayload {
  staff_id: string;
  staff_name: string;
  role_title?: string;
  pin?: string;
  status?: StaffStatus;
}

export function createStaffAccessApi(payload: SaveStaffAccessPayload): Promise<StaffAccessAccount> {
  return requestJson<StaffAccessAccount>('/api/staff-access', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateStaffAccessApi(
  id: string,
  payload: SaveStaffAccessPayload
): Promise<StaffAccessAccount> {
  return requestJson<StaffAccessAccount>(`/api/staff-access/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export function deleteStaffAccessApi(id: string): Promise<{ ok: boolean }> {
  return requestJson<{ ok: boolean }>(`/api/staff-access/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

