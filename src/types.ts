export type BusinessLine =
  | 'Barista Institute'
  | 'Coffee Beans'
  | 'Gadgets & Machines'
  | 'General Operations';

export type InventoryCategory =
  | 'Coffee Beans'
  | 'Gadgets & Machines'
  | 'Institute Supplies';

export type TransactionType = 'Income' | 'Expense';

export type PaymentMethod = 'Cash' | 'QR / eSewa / Khalti' | 'Bank Transfer' | 'Card';

export type EnrollmentStatus = 'Paid' | 'Partial' | 'Pending';

export type StockMovementType = 'Sale' | 'Purchase' | 'Adjustment';

export interface FinancialYearSettings {
  fy_label: string;
  fy_start_date: string;
  fy_end_date: string;
  currency: string;
  business_name: string;
}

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
}

export interface Enrollment {
  id: string;
  enrollment_date: string;
  student_name: string;
  phone: string;
  course_name: string;
  total_fee: number;
  paid_amount: number;
  balance_due: number;
  status: EnrollmentStatus;
  notes: string;
  created_at: string;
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
  username?: string;
}

export interface WorkspaceData {
  status: ConnectionStatus;
  settings: FinancialYearSettings;
  inventory: InventoryItem[];
  transactions: Transaction[];
  enrollments: Enrollment[];
  stockMovements: StockMovement[];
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
};
