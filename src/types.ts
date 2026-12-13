export type BusinessLine =
  | 'Barista Institute'
  | 'Coffee Beans'
  | 'Gadgets & Machines'
  | 'General Operations';

export type InventoryCategory =
  | 'Coffee Beans'
  | 'Red Cherry'
  | 'Green Beans'
  | 'Gadgets & Machines'
  | 'Institute Supplies';

export type TransactionType = 'Income' | 'Expense';

export type PaymentMethod = 'Cash' | 'QR / eSewa / Khalti' | 'Bank Transfer' | 'Card';

export type EnrollmentStatus = 'Paid' | 'Partial' | 'Pending';

export type CreditStatus = 'Paid' | 'Partial' | 'Due';

export type StockMovementType = 'Sale' | 'Purchase' | 'Adjustment';

export type StaffStatus = 'Active' | 'Inactive';

export type SalaryRecordType = 'Advance' | 'Salary' | 'Overtime Bonus';

export interface FinancialYearSettings {
  fy_label: string;
  fy_start_date: string;
  fy_end_date: string;
  currency: string;
  business_name: string;
  working_days?: number;
  opening_cash_balance?: number;
  opening_bank_balance?: number;
}

export type UserRole = 'admin' | 'staff';

export type AuditActionType = 'Added' | 'Edited' | 'Deleted';

export type AuditModule =
  | 'Sales'
  | 'Purchases'
  | 'Inventory'
  | 'Red Cherry COGS'
  | 'Course Enrollment';

export interface InventoryItem {
  id: string;
  item_name: string;
  category: InventoryCategory;
  unit_size: string;
  purchase_price: number;
  selling_price: number;
  current_stock: number;
  low_stock_alert: number;
  roast_batch: string;
  roast_date: string;
  expiry_date: string;
  updated_at: string;
  created_by?: string;
  created_at?: string;
  last_edited_by?: string;
  last_edited_at?: string;
}

export interface Transaction {
  id: string;
  date: string;
  type: TransactionType;
  business_line: BusinessLine;
  category: string;
  description: string;
  item_id: string;
  item_name: string;
  quantity: number;
  unit_price: number;
  amount: number;
  student_name: string;
  course_name: string;
  payment_method: PaymentMethod | string;
  notes: string;
  created_at: string;
  party_name?: string;
  party_phone?: string;
  payment_status?: CreditStatus;
  paid_amount?: number;
  due_amount?: number;
  fy_label?: string;
  created_by?: string;
  last_edited_by?: string;
  last_edited_at?: string;
}

export interface Enrollment {
  id: string;
  enrollment_date: string;
  student_name: string;
  phone: string;
  course_name: string;
  batch_timing: string;
  batch_serial: number;
  total_fee: number;
  paid_amount: number;
  balance_due: number;
  status: EnrollmentStatus;
  notes: string;
  created_at: string;
  created_by?: string;
  last_edited_by?: string;
  last_edited_at?: string;
}

export interface StockMovement {
  id: string;
  date: string;
  item_id: string;
  item_name: string;
  movement_type: StockMovementType;
  quantity_change: number;
  stock_after: number;
  reference_id: string;
  notes: string;
  created_at: string;
}

export interface ConnectionStatus {
  configured: boolean;
  connected: boolean;
  missingEnvVars: string[];
  sheetId: string;
  sheetTitle: string;
  serviceAccountEmail: string;
  projectId: string;
  error?: string;
}

export interface AuthSessionStatus {
  authenticated: boolean;
  adminConfigured: boolean;
  role?: UserRole;
  username?: string;
  staffId?: string;
  staffName?: string;
}

export interface StaffAccessAccount {
  id: string;
  staff_id: string;
  staff_name: string;
  role_title: string;
  status: StaffStatus;
  created_at: string;
  updated_at: string;
  created_by: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor_role: UserRole;
  actor_id: string;
  actor_name: string;
  actor_label: string;
  action_type: AuditActionType;
  module: AuditModule;
  record_id: string;
  summary: string;
}

export interface StaffMember {
  id: string;
  staff_name: string;
  role: string;
  monthly_base_salary: number;
  join_date: string;
  status: StaffStatus;
  notes: string;
  updated_at: string;
}

export interface SalaryRecord {
  id: string;
  date: string;
  fy_label: string;
  month: string;
  staff_id: string;
  staff_name: string;
  record_type: SalaryRecordType;
  base_salary: number;
  working_days: number;
  absent_days: number;
  leave_deduction: number;
  overtime_hours: number;
  overtime_bonus: number;
  advance_taken: number;
  net_paid: number;
  business_line: BusinessLine;
  payment_method: PaymentMethod | string;
  notes: string;
  transaction_id: string;
  created_at: string;
}

export interface PurchaseRecord {
  id: string;
  date: string;
  fy_label: string;
  month: string;
  supplier_name: string;
  item_id: string;
  item_name: string;
  category: InventoryCategory;
  unit_size: string;
  quantity: number;
  unit_cost: number;
  total_amount: number;
  expiry_date: string;
  payment_method: PaymentMethod | string;
  notes: string;
  transaction_id: string;
  stock_movement_id: string;
  created_at: string;
  created_by?: string;
  last_edited_by?: string;
  last_edited_at?: string;
}

export interface CreditPayment {
  id: string;
  date: string;
  fy_label: string;
  transaction_id: string;
  party_name: string;
  party_phone: string;
  business_line: 'Coffee Beans' | 'Gadgets & Machines';
  item_name: string;
  amount_paid: number;
  due_after: number;
  payment_method: PaymentMethod | string;
  notes: string;
  created_at: string;
}

export type CherryStage =
  | 'Fresh Cherry'
  | 'Processing/Drying'
  | 'Parchment/Green Ready'
  | 'Roasted/Completed';

export interface CherryBatch {
  id: string;
  date: string;
  fy_label: string;
  batch_name: string;
  supplier_name: string;
  process_method: string;
  stage: CherryStage;
  cherry_weight_kg: number;
  green_output_kg: number;
  roasted_weight_sent_kg: number;
  roasted_output_kg: number;
  cherry_cost: number;
  processing_cost: number;
  drying_hulling_cost: number;
  roasting_rate_per_kg: number;
  roasting_fee: number;
  packaging_cost: number;
  total_cost: number;
  active_weight_kg: number;
  cost_per_kg: number;
  bag_weight_g: number;
  cost_per_bag: number;
  target_selling_price: number;
  notes: string;
  transaction_id: string;
  purchase_id?: string;
  created_at: string;
  created_by?: string;
  last_edited_by?: string;
  last_edited_at?: string;
}

export type CashBankAccount = 'Cash' | 'Bank';

export type CashBankEntryType =
  | 'Owner Capital In'
  | 'Owner Drawings Out'
  | 'Cash to Bank'
  | 'Bank to Cash';

export interface CashBankEntry {
  id: string;
  date: string;
  fy_label: string;
  entry_type: CashBankEntryType;
  account: CashBankAccount;
  amount: number;
  notes: string;
  created_at: string;
}

export interface WorkspaceData {
  status: ConnectionStatus;
  settings: FinancialYearSettings;
  inventory: InventoryItem[];
  transactions: Transaction[];
  enrollments: Enrollment[];
  stockMovements: StockMovement[];
  staffList: StaffMember[];
  salaryRecords: SalaryRecord[];
  purchases: PurchaseRecord[];
  creditPayments: CreditPayment[];
  cherryBatches: CherryBatch[];
  cashBankEntries: CashBankEntry[];
  staffAccess: StaffAccessAccount[];
  auditLogs: AuditLogEntry[];
}

export interface FyPreset {
  label: string;
  startDate: string;
  endDate: string;
  note: string;
}

export const FY_PRESETS: FyPreset[] = [
  {
    label: 'FY 2082/83',
    startDate: '2025-07-17',
    endDate: '2026-07-16',
    note: 'Shrawan 1, 2082 to Ashar 32, 2083 (Completed / Archive)',
  },
  {
    label: 'FY 2083/84',
    startDate: '2026-07-17',
    endDate: '2027-07-16',
    note: 'Shrawan 1, 2083 to Ashar 32, 2084 (Active Current Year)',
  },
  {
    label: 'FY 2084/85',
    startDate: '2027-07-17',
    endDate: '2028-07-15',
    note: 'Shrawan 1, 2084 to Ashar Last, 2085 (Editable end date)',
  },
];

export const DEFAULT_SETTINGS: FinancialYearSettings = {
  fy_label: 'FY 2083/84',
  fy_start_date: '2026-07-17',
  fy_end_date: '2027-07-16',
  currency: 'NPR',
  business_name: 'OuzCoffee&Co.',
  working_days: 26,
  opening_cash_balance: 0,
  opening_bank_balance: 0,
};
