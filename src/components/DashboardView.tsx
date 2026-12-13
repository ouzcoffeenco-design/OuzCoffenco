import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  BookOpen,
  Calculator,
  Landmark,
  Package,
  Plus,
  Receipt,
  ShieldCheck,
  ShoppingBag,
  Users,
  Wallet,
} from 'lucide-react';
import { createPurchaseApi, createTransactionApi } from '../api.ts';
import type {
  BusinessLine,
  CreditStatus,
  Enrollment,
  InventoryCategory,
  PaymentMethod,
  SalaryRecordType,
  UserRole,
  WorkspaceData,
} from '../types.ts';
import {
  buildLaterPaymentsMap,
  computeCashBankSummary,
  computeUnifiedProfit,
} from '../utils/accounting.ts';
import {
  daysUntil,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getFyMonths,
  getTodayIso,
  isWithinDateRange,
} from '../utils/format.ts';

export type NavTab =
  | 'dashboard'
  | 'sales'
  | 'credit-dues'
  | 'course-fees'
  | 'purchases'
  | 'inventory'
  | 'cherry-costing'
  | 'owner-capital'
  | 'cash-bank'
  | 'salary'
  | 'reports'
  | 'fy-setup'
  | 'staff-audit';

export type SalesQuickMode = 'sale' | 'expense';

interface DashboardViewProps {
  data: WorkspaceData;
  loading: boolean;
  userRole?: UserRole;
  onNavigate: (tab: NavTab) => void;
  onQuickAction: (mode: SalesQuickMode) => void;
  onQuickRestock: (itemId: string) => void;
  onOpenPayrollAction: (mode: SalaryRecordType) => void;
  onRefresh: () => Promise<void>;
}

const BATCH_TIMING_PRESETS = [
  '7:00 AM – 9:00 AM',
  '9:00 AM – 11:00 AM',
  '11:00 AM – 1:00 PM',
  '1:00 PM – 2:00 PM',
  '2:00 PM – 4:00 PM',
  '4:00 PM – 6:00 PM',
] as const;

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'QR / eSewa / Khalti', 'Bank Transfer', 'Card'];

const PURCHASE_CATEGORIES: Array<{ value: InventoryCategory; label: string }> = [
  { value: 'Coffee Beans', label: 'Coffee Beans' },
  { value: 'Red Cherry', label: 'Red Cherry' },
  { value: 'Green Beans', label: 'Green Beans' },
  { value: 'Gadgets & Machines', label: 'Coffee Gadgets & Machines' },
];

function getBatchGroupOrder(timing: string): number {
  const idx = BATCH_TIMING_PRESETS.findIndex(
    (preset) => preset.toLowerCase() === timing.trim().toLowerCase()
  );
  if (idx !== -1) return idx;
  if (timing === 'Unassigned / General Batch') return 9999;
  return 500;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function DashboardView({
  data,
  loading,
  userRole = 'admin',
  onNavigate,
  onQuickRestock,
  onOpenPayrollAction,
  onRefresh,
}: DashboardViewProps) {
  const {
    settings,
    inventory,
    transactions,
    enrollments,
    creditPayments,
    cashBankEntries,
    salaryRecords,
    status,
  } = data;
  const currency = settings.currency || 'NPR';

  const fyMonths = useMemo(
    () => getFyMonths(settings.fy_start_date, settings.fy_end_date),
    [settings.fy_start_date, settings.fy_end_date]
  );

  const defaultFyDate = useMemo(() => {
    const today = getTodayIso();
    if (isWithinDateRange(today, settings.fy_start_date, settings.fy_end_date)) {
      return today;
    }
    return settings.fy_start_date || today;
  }, [settings.fy_start_date, settings.fy_end_date]);

  const [selectedPeriod, setSelectedPeriod] = useState<'FY' | string>('FY');
  const activePeriod =
    selectedPeriod === 'FY' || fyMonths.includes(selectedPeriod) ? selectedPeriod : 'FY';

  const laterPaymentsByTx = useMemo(
    () => buildLaterPaymentsMap(creditPayments),
    [creditPayments]
  );

  const fyUnified = useMemo(
    () =>
      computeUnifiedProfit(
        transactions,
        creditPayments,
        laterPaymentsByTx,
        settings.fy_start_date,
        settings.fy_end_date
      ),
    [transactions, creditPayments, laterPaymentsByTx, settings.fy_start_date, settings.fy_end_date]
  );

  const activeUnified = useMemo(
    () =>
      activePeriod === 'FY'
        ? fyUnified
        : computeUnifiedProfit(
            transactions,
            creditPayments,
            laterPaymentsByTx,
            settings.fy_start_date,
            settings.fy_end_date,
            activePeriod
          ),
    [
      activePeriod,
      fyUnified,
      transactions,
      creditPayments,
      laterPaymentsByTx,
      settings.fy_start_date,
      settings.fy_end_date,
    ]
  );

  const cashBankSummary = useMemo(
    () =>
      computeCashBankSummary(
        settings,
        transactions,
        creditPayments,
        laterPaymentsByTx,
        cashBankEntries
      ),
    [settings, transactions, creditPayments, laterPaymentsByTx, cashBankEntries]
  );

  const totalCreditDue = Number(
    transactions
      .filter(
        (t) =>
          t.type === 'Income' &&
          (t.business_line === 'Coffee Beans' || t.business_line === 'Gadgets & Machines')
      )
      .reduce((sum, t) => sum + Math.max(0, t.due_amount ?? 0), 0)
      .toFixed(2)
  );

  const pendingCourseDue = enrollments.reduce((sum, e) => sum + e.balance_due, 0);

  // Batch-grouped course enrollments
  const groupedBatches = useMemo(() => {
    const groups = new Map<string, { timing: string; items: Enrollment[] }>();
    for (const en of enrollments) {
      const label = (en.batch_timing || 'Unassigned / General Batch').trim();
      const key = label.toLowerCase();
      const existing = groups.get(key);
      if (existing) existing.items.push(en);
      else groups.set(key, { timing: label, items: [en] });
    }

    return Array.from(groups.values())
      .map((group) => {
        const sortedItems = [...group.items].sort((a, b) => {
          const serialDiff = (a.batch_serial || 0) - (b.batch_serial || 0);
          if (serialDiff !== 0) return serialDiff;
          return a.enrollment_date.localeCompare(b.enrollment_date);
        });
        const totalFee = sortedItems.reduce((s, e) => s + e.total_fee, 0);
        const totalCollected = sortedItems.reduce((s, e) => s + e.paid_amount, 0);
        const totalDue = sortedItems.reduce((s, e) => s + e.balance_due, 0);
        return {
          timing: group.timing,
          items: sortedItems,
          totalFee,
          totalCollected,
          totalDue,
        };
      })
      .sort((a, b) => {
        const orderDiff = getBatchGroupOrder(a.timing) - getBatchGroupOrder(b.timing);
        if (orderDiff !== 0) return orderDiff;
        return a.timing.localeCompare(b.timing);
      });
  }, [enrollments]);

  // Payroll summary metrics for active FY
  const payrollOverview = useMemo(() => {
    const fyRecs = salaryRecords.filter((r) =>
      isWithinDateRange(r.date, settings.fy_start_date, settings.fy_end_date)
    );
    const staffSalary = fyRecs
      .filter((r) => r.record_type === 'Salary')
      .reduce((sum, r) => sum + r.net_paid, 0);
    const paidAdvances = fyRecs
      .filter((r) => r.record_type === 'Advance')
      .reduce((sum, r) => sum + r.net_paid, 0);
    const overtime = fyRecs.reduce((sum, r) => {
      if (r.record_type === 'Overtime Bonus') return sum + r.net_paid;
      if (r.record_type === 'Salary') return sum + (r.overtime_bonus || 0);
      return sum;
    }, 0);
    const totalOutflow = fyRecs.reduce((sum, r) => sum + r.net_paid, 0);
    return { staffSalary, paidAdvances, overtime, totalOutflow };
  }, [salaryRecords, settings.fy_start_date, settings.fy_end_date]);

  const lowStockItems = inventory.filter((item) => item.current_stock <= item.low_stock_alert);
  const expiringBeans = inventory.filter((item) => {
    if (!item.expiry_date) return false;
    const diff = daysUntil(item.expiry_date);
    return diff !== null && diff <= 21;
  });

  const recentTransactions = transactions.slice(0, 4);

  // Quick Purchase Entry State
  const [purDate, setPurDate] = useState(defaultFyDate);
  const [purSupplier, setPurSupplier] = useState('');
  const [purCategory, setPurCategory] = useState<InventoryCategory>('Red Cherry');
  const [purItemId, setPurItemId] = useState('');
  const [purItemName, setPurItemName] = useState('');
  const [purUnitSize, setPurUnitSize] = useState('250g bag');
  const [purSellingPrice, setPurSellingPrice] = useState('');
  const [purLowStock, setPurLowStock] = useState('5');
  const [purExpiry, setPurExpiry] = useState('');
  const [purQty, setPurQty] = useState('1');
  const [purRate, setPurRate] = useState('');
  const [purTotal, setPurTotal] = useState('');
  const [purMethod, setPurMethod] = useState<PaymentMethod>('Cash');
  const [purNotes, setPurNotes] = useState('');
  const [purSaving, setPurSaving] = useState(false);
  const [purFeedback, setPurFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const isKgCoffee =
    purCategory === 'Red Cherry' ||
    purCategory === 'Green Beans' ||
    purItemName.trim().toLowerCase().includes('red cherry') ||
    purItemName.trim().toLowerCase().includes('green bean');

  const matchingPurchaseItems = inventory.filter((i) => i.category === purCategory);

  function handleQuickPurchaseQtyChange(val: string) {
    setPurQty(val);
    const q = Math.max(0, Number(val) || 0);
    const r = Math.max(0, Number(purRate) || 0);
    if (q > 0 && r > 0) setPurTotal(String(round2(q * r)));
    else if (!val || q === 0) setPurTotal('');
  }

  function handleQuickPurchaseRateChange(val: string) {
    setPurRate(val);
    const q = Math.max(0, Number(purQty) || 0);
    const r = Math.max(0, Number(val) || 0);
    if (q > 0 && r > 0) setPurTotal(String(round2(q * r)));
    else if (!val) setPurTotal('');
  }

  function handleQuickPurchaseTotalChange(val: string) {
    setPurTotal(val);
    const q = Math.max(0, Number(purQty) || 0);
    const t = Math.max(0, Number(val) || 0);
    if (q > 0 && t > 0) setPurRate(String(round2(t / q)));
    else if (!val) setPurRate('');
  }

  async function handleQuickPurchaseSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPurFeedback(null);
    const qtyNum = Number(purQty) || 0;
    const rateNum = Number(purRate) || 0;
    const totalNum = Number(purTotal) || round2(qtyNum * rateNum);

    if (qtyNum <= 0) {
      setPurFeedback({ type: 'error', text: 'Quantity must be greater than zero.' });
      return;
    }
    if (totalNum <= 0) {
      setPurFeedback({ type: 'error', text: 'Total amount must be greater than zero.' });
      return;
    }
    if (!purItemId && !purItemName.trim()) {
      setPurFeedback({ type: 'error', text: 'Enter an Item / Lot Name or select an existing SKU.' });
      return;
    }

    setPurSaving(true);
    try {
      const saved = await createPurchaseApi({
        date: purDate,
        fy_label: settings.fy_label,
        supplier_name: purSupplier.trim(),
        item_id: purItemId || undefined,
        item_name: purItemId ? undefined : purItemName.trim(),
        category: purCategory,
        unit_size: isKgCoffee ? 'kg' : purUnitSize.trim() || '250g bag',
        selling_price: isKgCoffee ? 0 : Number(purSellingPrice) || 0,
        low_stock_alert: isKgCoffee ? 0 : Number(purLowStock) || 0,
        quantity: qtyNum,
        unit_cost: rateNum > 0 ? rateNum : round2(totalNum / qtyNum),
        total_amount: totalNum,
        expiry_date: isKgCoffee ? '' : purExpiry,
        payment_method: purMethod,
        notes: purNotes.trim(),
      });
      await onRefresh();
      setPurSupplier('');
      setPurItemId('');
      setPurItemName('');
      setPurSellingPrice('');
      setPurExpiry('');
      setPurQty('1');
      setPurRate('');
      setPurTotal('');
      setPurNotes('');
      setPurFeedback({
        type: 'success',
        text: `Saved ${saved.quantity}${isKgCoffee ? ' kg' : '×'} ${saved.item_name} (${formatCurrency(
          saved.total_amount,
          currency
        )}).`,
      });
    } catch (err) {
      setPurFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save purchase.',
      });
    } finally {
      setPurSaving(false);
    }
  }

  // Quick Sales Entry State
  const [saleDate, setSaleDate] = useState(defaultFyDate);
  const [salePartyName, setSalePartyName] = useState('');
  const [saleItemId, setSaleItemId] = useState('');
  const [saleCustomName, setSaleCustomName] = useState('');
  const [saleBusinessLine, setSaleBusinessLine] = useState<BusinessLine>('Coffee Beans');
  const [saleQty, setSaleQty] = useState('1');
  const [saleUnitPack, setSaleUnitPack] = useState('250g');
  const [salePrice, setSalePrice] = useState('');
  const [saleMethodChoice, setSaleMethodChoice] = useState<
    'Cash' | 'Bank Transfer' | 'QR / eSewa / Khalti' | 'Credit'
  >('Cash');
  const [saleReceived, setSaleReceived] = useState('');
  const [saleNotes, setSaleNotes] = useState('');
  const [saleSaving, setSaleSaving] = useState(false);
  const [saleFeedback, setSaleFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const saleEligibleItems = useMemo(
    () =>
      inventory.filter(
        (i) => i.category === 'Coffee Beans' || i.category === 'Gadgets & Machines'
      ),
    [inventory]
  );

  const selectedSaleItem = inventory.find((i) => i.id === saleItemId) || null;
  const saleQtyNum = Math.max(0, Number(saleQty) || 0);
  const salePriceNum = Math.max(0, Number(salePrice) || 0);
  const saleTotalAmount = round2(saleQtyNum * salePriceNum);

  const effectiveReceivedNum =
    saleMethodChoice === 'Credit'
      ? saleReceived === ''
        ? 0
        : Math.min(saleTotalAmount, Math.max(0, Number(saleReceived) || 0))
      : saleReceived !== ''
      ? Math.min(saleTotalAmount, Math.max(0, Number(saleReceived) || 0))
      : saleTotalAmount;
  const effectiveDueAmount = Math.max(0, round2(saleTotalAmount - effectiveReceivedNum));

  function handleSelectQuickSaleItem(id: string) {
    setSaleItemId(id);
    const found = inventory.find((i) => i.id === id);
    if (found) {
      setSaleCustomName(found.item_name);
      setSaleUnitPack(found.unit_size || '1 unit');
      setSalePrice(found.selling_price > 0 ? String(found.selling_price) : '');
      setSaleBusinessLine(
        found.category === 'Gadgets & Machines' ? 'Gadgets & Machines' : 'Coffee Beans'
      );
      if (saleMethodChoice !== 'Credit') {
        const tot = round2((Number(saleQty) || 1) * (found.selling_price || 0));
        setSaleReceived(tot > 0 ? String(tot) : '');
      }
    } else {
      setSaleCustomName('');
      setSaleUnitPack('250g');
      setSalePrice('');
      setSaleReceived('');
    }
  }

  async function handleQuickSaleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaleFeedback(null);

    if (saleQtyNum <= 0 || saleTotalAmount <= 0) {
      setSaleFeedback({ type: 'error', text: 'Enter quantity and selling price greater than zero.' });
      return;
    }
    const itemDesc = selectedSaleItem
      ? `${selectedSaleItem.item_name} (${saleUnitPack || selectedSaleItem.unit_size}) × ${saleQtyNum}`
      : saleCustomName.trim() || `${saleBusinessLine} Sale`;
    if (!selectedSaleItem && !saleCustomName.trim()) {
      setSaleFeedback({ type: 'error', text: 'Select an item or enter product description.' });
      return;
    }
    if (effectiveDueAmount > 0 && !salePartyName.trim()) {
      setSaleFeedback({
        type: 'error',
        text: 'Customer / Party Name is required when Due / Balance is greater than zero.',
      });
      return;
    }

    const paymentStatus: CreditStatus =
      effectiveDueAmount === 0 ? 'Paid' : effectiveReceivedNum > 0 ? 'Partial' : 'Due';
    const paymentMethod: PaymentMethod =
      saleMethodChoice === 'Credit' ? 'Cash' : saleMethodChoice;

    setSaleSaving(true);
    try {
      await createTransactionApi({
        date: saleDate,
        type: 'Income',
        business_line: saleBusinessLine,
        category: saleBusinessLine === 'Gadgets & Machines' ? 'Gadget Sale' : 'Bean Sale',
        description: itemDesc,
        item_id: saleItemId || undefined,
        quantity: saleQtyNum,
        unit_price: salePriceNum,
        amount: saleTotalAmount,
        payment_method: paymentMethod,
        notes: [saleUnitPack ? `Unit: ${saleUnitPack}` : '', saleNotes.trim()]
          .filter(Boolean)
          .join(' · '),
        party_name: salePartyName.trim(),
        payment_status: paymentStatus,
        paid_amount: effectiveReceivedNum,
        due_amount: effectiveDueAmount,
        fy_label: settings.fy_label,
      });
      await onRefresh();
      setSalePartyName('');
      setSaleItemId('');
      setSaleCustomName('');
      setSaleQty('1');
      setSalePrice('');
      setSaleReceived('');
      setSaleNotes('');
      setSaleMethodChoice('Cash');
      setSaleFeedback({
        type: 'success',
        text:
          effectiveDueAmount > 0
            ? `Recorded sale (${formatCurrency(saleTotalAmount, currency)} · Due ${formatCurrency(
                effectiveDueAmount,
                currency
              )}).`
            : `Recorded sale of ${formatCurrency(saleTotalAmount, currency)}.`,
      });
    } catch (err) {
      setSaleFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to record sale.',
      });
    } finally {
      setSaleSaving(false);
    }
  }

  if (loading && !status.connected && inventory.length === 0 && transactions.length === 0) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 bg-white border border-[#E8DFD5] rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-80 bg-white border border-[#E8DFD5] rounded-xl animate-pulse" />
          <div className="lg:col-span-5 h-80 bg-white border border-[#E8DFD5] rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!status.connected && (
        <div className="bg-[#FFF8EE] border border-[#F3D8B3] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[#8A5012] font-semibold text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#D9822B]" />
              <span>Google Sheet Not Connected Yet</span>
            </div>
            <p className="text-sm text-[#785328] max-w-2xl">
              {userRole === 'staff'
                ? 'Please contact Admin to verify the active Financial Year Google Sheet connection.'
                : status.missingEnvVars.length > 0
                ? `Add ${status.missingEnvVars.join(', ')} in Settings → Secrets to sync live records with your active Financial Year Google Sheet.`
                : status.error || 'Verify your Google Sheet sharing permissions in Financial Year Setup.'}
            </p>
          </div>
          {userRole === 'admin' && (
            <button
              type="button"
              onClick={() => onNavigate('fy-setup')}
              className="px-4 py-2 text-sm font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] transition-colors whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
            >
              Open Sheet Setup
            </button>
          )}
        </div>
      )}

      {/* Subtle Low-Stock / Expiry Alert Strip (only shown when alerts exist) */}
      {(lowStockItems.length > 0 || expiringBeans.length > 0) && (
        <div className="bg-white border border-[#E8DFD5] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5A473E]">
            <AlertTriangle className="w-4 h-4 text-[#D9822B] shrink-0" />
            <span className="font-semibold text-[#211410]">Inventory Alerts:</span>
            {lowStockItems.slice(0, 2).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onQuickRestock(item.id)}
                className="underline decoration-[#D9822B]/60 underline-offset-2 hover:text-[#D95D39] font-medium cursor-pointer"
              >
                {item.item_name} ({item.current_stock} left)
              </button>
            ))}
            {expiringBeans.slice(0, 1).map((item) => (
              <span key={item.id} className="text-[#8A5012]">
                · {item.item_name} expires in {daysUntil(item.expiry_date)}d
              </span>
            ))}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            className="text-xs font-semibold text-[#D95D39] hover:text-[#C24E2D] whitespace-nowrap cursor-pointer"
          >
            Manage Inventory →
          </button>
        </div>
      )}

      {userRole === 'staff' ? (
        <div className="bg-white border border-[#E8DFD5] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h1 className="text-base font-bold text-[#211410]">
              Daily Operations Overview
            </h1>
            <p className="text-xs text-[#78655C] mt-0.5">
              Quickly record sales, purchases, inventory updates, Red Cherry COGS, and batch enrollments.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5" />
              <span>Sale Entry</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FAF8F5] text-[#211410] border border-[#DDD2C6] rounded-lg hover:bg-[#F3ECE4] cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5 text-[#D95D39]" />
              <span>Purchases</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FAF8F5] text-[#211410] border border-[#DDD2C6] rounded-lg hover:bg-[#F3ECE4] cursor-pointer"
            >
              <Package className="w-3.5 h-3.5 text-[#D95D39]" />
              <span>Inventory</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('cherry-costing')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FAF8F5] text-[#211410] border border-[#DDD2C6] rounded-lg hover:bg-[#F3ECE4] cursor-pointer"
            >
              <Calculator className="w-3.5 h-3.5 text-[#D95D39]" />
              <span>Red Cherry COGS</span>
            </button>
          </div>
        </div>
      ) : (
        /* Top Metrics Row (3 Cards - Admin Only) */
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Card 1: Live Liquid Balance */}
          <div className="bg-white border border-[#E8DFD5] rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#78655C]">Live Liquid Balance</span>
                <button
                  type="button"
                  onClick={() => onNavigate('cash-bank')}
                  className="text-xs font-medium text-[#D95D39] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Cash &amp; Bank →
                </button>
              </div>
              <div
                className={`mt-2 text-2xl sm:text-[26px] font-bold font-mono tabular-nums tracking-tight ${
                  cashBankSummary.totalLiquidBalance >= 0 ? 'text-[#2D724E]' : 'text-[#B42318]'
                }`}
              >
                {formatCurrency(cashBankSummary.totalLiquidBalance, currency)}
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-[#F0E8DF] flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#5A473E] font-mono tabular-nums">
              <span className="inline-flex items-center gap-1.5">
                <Banknote className="w-3.5 h-3.5 text-[#2D724E]" />
                Cash in Hand: <strong className="text-[#211410]">{formatCurrency(cashBankSummary.cashInHand, currency)}</strong>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Landmark className="w-3.5 h-3.5 text-[#2D724E]" />
                Bank &amp; QR: <strong className="text-[#211410]">{formatCurrency(cashBankSummary.bankBalance, currency)}</strong>
              </span>
            </div>
          </div>

          {/* Card 2: Unified Business Profit */}
          <div className="bg-white border border-[#E8DFD5] rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#78655C]">Unified Business Profit</span>
                <select
                  aria-label="Profit summary period"
                  value={activePeriod}
                  onChange={(e) => setSelectedPeriod(e.target.value)}
                  className="px-2 py-1 text-[11px] font-medium border border-[#E0D5C8] rounded-md bg-[#FAF8F5] text-[#211410]"
                >
                  <option value="FY">{settings.fy_label}</option>
                  {fyMonths.map((ym) => (
                    <option key={ym} value={ym}>
                      {formatMonthLabel(ym)}
                    </option>
                  ))}
                </select>
              </div>
              <div
                className={`mt-2 text-2xl sm:text-[26px] font-bold font-mono tabular-nums tracking-tight ${
                  activeUnified.netProfit >= 0 ? 'text-[#2D724E]' : 'text-[#B42318]'
                }`}
              >
                {activeUnified.netProfit >= 0 ? '+' : ''}
                {formatCurrency(activeUnified.netProfit, currency)}
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-[#F0E8DF] space-y-1 text-xs text-[#5A473E] font-mono tabular-nums">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Collected Income:{' '}
                  <strong className="text-[#2D724E]">
                    {formatCurrency(activeUnified.totalCollectedIncome, currency)}
                  </strong>
                </span>
                <span>
                  Expenses:{' '}
                  <strong className="text-[#211410]">
                    {formatCurrency(activeUnified.totalExpenses, currency)}
                  </strong>
                </span>
              </div>
              {(totalCreditDue > 0 || pendingCourseDue > 0) && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#8A5012]">
                  <span>
                    Unpaid Dues (excluded): {formatCurrency(totalCreditDue + pendingCourseDue, currency)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate('credit-dues')}
                    className="font-sans font-semibold text-[#D95D39] hover:underline cursor-pointer"
                  >
                    Dues
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Card 3: Owner Funding Position */}
          <div className="bg-white border border-[#E8DFD5] rounded-xl p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#78655C]">Owner Funding Position</span>
                <button
                  type="button"
                  onClick={() => onNavigate('owner-capital')}
                  className="text-xs font-medium text-[#D95D39] hover:underline whitespace-nowrap cursor-pointer"
                >
                  Owner Capital →
                </button>
              </div>
              <div className="mt-2 text-xs text-[#78655C]">Net Owner Contribution</div>
              <div
                className={`mt-0.5 text-2xl sm:text-[26px] font-bold font-mono tabular-nums tracking-tight ${
                  cashBankSummary.netOwnerContribution >= 0 ? 'text-[#211410]' : 'text-[#D9822B]'
                }`}
              >
                {cashBankSummary.netOwnerContribution >= 0 ? '+' : ''}
                {formatCurrency(cashBankSummary.netOwnerContribution, currency)}
              </div>
            </div>
            <div className="mt-4 pt-3 border-t border-[#F0E8DF] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5A473E] font-mono tabular-nums">
              <span>
                Capital In:{' '}
                <strong className="text-[#2D724E]">
                  {formatCurrency(cashBankSummary.totalOwnerCapitalIn, currency)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-[#CFC3B6]">
                |
              </span>
              <span>
                Drawings Out:{' '}
                <strong className="text-[#D9822B]">
                  {formatCurrency(cashBankSummary.totalOwnerDrawingsOut, currency)}
                </strong>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Main Two-Column Grid (~60% Left / ~40% Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (Wide, ~60% -> 7/12) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 1: Course Enrollments by Batch Timing */}
          <section className="bg-white border border-[#E8DFD5] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFE7DD] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#211410] tracking-tight">
                  Course Enrollments by Batch Timing
                </h2>
                <p className="text-xs text-[#78655C] mt-0.5">
                  Grouped cleanly by batch schedule with batch-specific #1, #2 serial numbers
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('course-fees')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#D95D39] bg-[#FDF2EE] border border-[#F4CFC2] rounded-lg hover:bg-[#FAE4DC] transition-colors whitespace-nowrap cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5" />
                <span>Manage Batches</span>
              </button>
            </div>

            {groupedBatches.length === 0 ? (
              <div className="p-8 text-center space-y-2.5">
                <BookOpen className="w-6 h-6 text-[#9D8B80] mx-auto" />
                <div className="text-sm font-semibold text-[#211410]">
                  No course enrollments recorded yet
                </div>
                <p className="text-xs text-[#78655C] max-w-md mx-auto">
                  Enroll Barista Institute students with a Batch Timing (e.g., 11:00 AM – 1:00 PM) to view batch groups and fee collections here.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('course-fees')}
                  className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Enrollment</span>
                </button>
              </div>
            ) : (
              <div className="p-5 space-y-5">
                {groupedBatches.map((group) => (
                  <div
                    key={group.timing}
                    className="border border-[#EAE1D7] rounded-xl overflow-hidden bg-[#FCFAF7]"
                  >
                    <div className="px-4 py-3 bg-[#F5EFE8] border-b border-[#EAE1D7] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div className="inline-flex items-center gap-2">
                        <span className="px-2.5 py-1 text-xs font-semibold rounded-full bg-[#211410] text-white whitespace-nowrap">
                          Batch: {group.timing} ({group.items.length}{' '}
                          {group.items.length === 1 ? 'Student' : 'Students'})
                        </span>
                      </div>
                      {userRole === 'admin' && (
                        <div className="text-xs font-mono tabular-nums text-[#5A473E] flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span>
                            Total <strong className="text-[#211410]">{formatCurrency(group.totalFee, currency)}</strong>
                          </span>
                          <span className="text-[#CFC3B6]">|</span>
                          <span>
                            Collected{' '}
                            <strong className="text-[#2D724E]">
                              {formatCurrency(group.totalCollected, currency)}
                            </strong>
                          </span>
                          <span className="text-[#CFC3B6]">|</span>
                          <span>
                            Due{' '}
                            <strong className={group.totalDue > 0 ? 'text-[#D9822B]' : 'text-[#2D724E]'}>
                              {formatCurrency(group.totalDue, currency)}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="overflow-x-auto bg-white">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="border-b border-[#EFE7DD] text-[11px] font-semibold text-[#78655C]">
                            <th className="py-2.5 px-4 w-12">#</th>
                            <th className="py-2.5 px-3">Student Name</th>
                            {userRole === 'admin' ? (
                              <>
                                <th className="py-2.5 px-3 text-right">Course Fee</th>
                                <th className="py-2.5 px-3 text-right">Paid / Collected</th>
                                <th className="py-2.5 px-3 text-right">Remaining Due</th>
                              </>
                            ) : (
                              <th className="py-2.5 px-3">Enrolled Date</th>
                            )}
                            <th className="py-2.5 px-4 text-right">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F5EFE8] text-xs">
                          {group.items.map((student, idx) => {
                            const serial = student.batch_serial || idx + 1;
                            const isPaid = student.balance_due <= 0;
                            const isPartial = !isPaid && student.paid_amount > 0;
                            return (
                              <tr key={student.id} className="hover:bg-[#FAF7F3] transition-colors">
                                <td className="py-2.5 px-4 font-mono font-semibold text-[#78655C] tabular-nums">
                                  #{serial}
                                </td>
                                <td className="py-2.5 px-3">
                                  <div className="font-semibold text-[#211410]">
                                    {student.student_name}
                                  </div>
                                  <div className="text-[11px] text-[#8C7A70] truncate max-w-[180px]">
                                    {student.course_name}
                                  </div>
                                </td>
                                {userRole === 'admin' ? (
                                  <>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#211410]">
                                      {formatCurrency(student.total_fee, currency)}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-[#2D724E]">
                                      {formatCurrency(student.paid_amount, currency)}
                                    </td>
                                    <td
                                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                                        student.balance_due > 0 ? 'text-[#D9822B]' : 'text-[#8C7A70]'
                                      }`}
                                    >
                                      {formatCurrency(student.balance_due, currency)}
                                    </td>
                                  </>
                                ) : (
                                  <td className="py-2.5 px-3 font-mono text-[#78655C] whitespace-nowrap tabular-nums">
                                    {formatDateShort(student.enrollment_date)}
                                  </td>
                                )}
                                <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                  <span
                                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                      isPaid
                                        ? 'bg-[#EAF4EE] text-[#2D724E]'
                                        : isPartial
                                        ? 'bg-[#FFF4E5] text-[#B86914]'
                                        : 'bg-[#FDECEC] text-[#B42318]'
                                    }`}
                                  >
                                    {isPaid ? 'Paid' : isPartial ? 'Partial' : 'Pending'}
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Card 2: Recent Transactions & Quick Ledger (Admin Only) */}
          {userRole === 'admin' && (
          <section className="bg-white border border-[#E8DFD5] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFE7DD] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#211410] tracking-tight">
                  Recent Transactions &amp; Quick Ledger
                </h2>
                <p className="text-xs text-[#78655C] mt-0.5">
                  Latest 4 income, purchase, payroll &amp; expense entries
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('sales')}
                className="text-xs font-semibold text-[#D95D39] hover:underline whitespace-nowrap cursor-pointer"
              >
                Full Ledger →
              </button>
            </div>

            {recentTransactions.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#78655C]">
                No transactions recorded yet. Use Quick Purchase Entry or Quick Sales Entry on the right to get started.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#EFE7DD] bg-[#FAF7F3] text-[11px] font-semibold text-[#78655C]">
                      <th className="py-2.5 px-5">Date</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F5EFE8] text-xs">
                    {recentTransactions.map((tx) => {
                      const hasDue = tx.type === 'Income' && (tx.due_amount ?? 0) > 0;
                      return (
                        <tr key={tx.id} className="hover:bg-[#FAF7F3] transition-colors">
                          <td className="py-3 px-5 font-mono text-[#78655C] whitespace-nowrap tabular-nums">
                            {formatDateShort(tx.date)}
                          </td>
                          <td className="py-3 px-3">
                            <div className="font-semibold text-[#211410]">{tx.description}</div>
                            <div className="text-[11px] text-[#8C7A70]">
                              {tx.category} · {tx.payment_method}
                              {tx.party_name ? ` · ${tx.party_name}` : ''}
                            </div>
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {tx.type === 'Income' ? (
                              hasDue ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FFF4E5] text-[#B86914]">
                                  Credit/Due
                                </span>
                              ) : (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#EAF4EE] text-[#2D724E]">
                                  Paid
                                </span>
                              )
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F5EFE8] text-[#5A473E]">
                                Paid
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-5 text-right font-mono tabular-nums whitespace-nowrap">
                            <div
                              className={`font-semibold ${
                                tx.type === 'Income'
                                  ? hasDue && (tx.paid_amount ?? 0) === 0
                                    ? 'text-[#211410]'
                                    : 'text-[#2D724E]'
                                  : 'text-[#B42318]'
                              }`}
                            >
                              {tx.type === 'Income' ? '+' : '-'}
                              {formatCurrency(tx.amount, currency)}
                            </div>
                            {hasDue && (
                              <div className="text-[11px] text-[#D9822B]">
                                Due: {formatCurrency(tx.due_amount ?? 0, currency)}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          )}
        </div>

        {/* RIGHT COLUMN (Compact, ~40% -> 5/12) */}
        <div className="lg:col-span-5 space-y-6">
          {/* Card 1: Quick Purchase Entry */}
          <section className="bg-white border border-[#E8DFD5] rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-[#D95D39]" />
                <h2 className="text-sm font-bold text-[#211410]">Quick Purchase Entry</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('purchases')}
                className="text-xs font-medium text-[#D95D39] hover:underline cursor-pointer"
              >
                All Purchases
              </button>
            </div>

            {purFeedback && (
              <div
                className={`px-3 py-2 rounded-lg border text-xs ${
                  purFeedback.type === 'success'
                    ? 'bg-[#EAF4EE] border-[#C5E2D1] text-[#1E5236]'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {purFeedback.text}
              </div>
            )}

            <form onSubmit={handleQuickPurchaseSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Date (AD)
                  </label>
                  <input
                    type="date"
                    required
                    min={settings.fy_start_date}
                    max={settings.fy_end_date}
                    value={purDate}
                    onChange={(e) => setPurDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#DDD2C6] rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Category
                  </label>
                  <select
                    value={purCategory}
                    onChange={(e) => {
                      const next = e.target.value as InventoryCategory;
                      setPurCategory(next);
                      setPurItemId('');
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg bg-white"
                  >
                    {PURCHASE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Supplier / Farm
                  </label>
                  <input
                    type="text"
                    value={purSupplier}
                    onChange={(e) => setPurSupplier(e.target.value)}
                    placeholder={isKgCoffee ? 'e.g. Puff' : 'Supplier name'}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-[11px] font-medium text-[#5A473E]">
                      Item / Lot Name
                    </label>
                    {matchingPurchaseItems.length > 0 && Boolean(purItemName) && (
                      <button
                        type="button"
                        onClick={() => {
                          setPurItemName('');
                          setPurItemId('');
                        }}
                        className="text-[11px] font-medium text-[#D95D39] hover:underline cursor-pointer"
                      >
                        Choose existing
                      </button>
                    )}
                  </div>
                  {matchingPurchaseItems.length > 0 && !purItemName ? (
                    <select
                      value={purItemId}
                      onChange={(e) => {
                        setPurItemId(e.target.value);
                        if (e.target.value === '__new__') {
                          setPurItemId('');
                          setPurItemName(purCategory);
                        }
                      }}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg bg-white"
                    >
                      <option value="">Select or type new lot...</option>
                      <option value="__new__">+ Enter new {purCategory} lot</option>
                      {matchingPurchaseItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.item_name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required={!purItemId}
                      value={purItemName}
                      onChange={(e) => {
                        setPurItemId('');
                        setPurItemName(e.target.value);
                      }}
                      placeholder={`e.g. ${purCategory} Lot`}
                      className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                    />
                  )}
                </div>
              </div>

              {!isKgCoffee && !purItemId && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                      Unit / Pack
                    </label>
                    <input
                      type="text"
                      value={purUnitSize}
                      onChange={(e) => setPurUnitSize(e.target.value)}
                      placeholder="250g bag"
                      className="w-full px-2 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                      Sell Price
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={purSellingPrice}
                      onChange={(e) => setPurSellingPrice(e.target.value)}
                      placeholder="0"
                      className="w-full px-2 py-1.5 text-xs font-mono border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                      Low Alert
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={purLowStock}
                      onChange={(e) => setPurLowStock(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs font-mono border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                      Expiry
                    </label>
                    <input
                      type="date"
                      value={purExpiry}
                      onChange={(e) => setPurExpiry(e.target.value)}
                      className="w-full px-2 py-1.5 text-xs font-mono border border-[#DDD2C6] rounded-lg"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    {isKgCoffee ? 'Qty (kg)' : 'Quantity'}
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={purQty}
                    onChange={(e) => handleQuickPurchaseQtyChange(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    {isKgCoffee ? 'Rate / kg' : 'Rate'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={purRate}
                    onChange={(e) => handleQuickPurchaseRateChange(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Total Amount
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    value={purTotal}
                    onChange={(e) => handleQuickPurchaseTotalChange(e.target.value)}
                    placeholder="0"
                    className="w-full px-2.5 py-1.5 text-xs font-mono font-semibold tabular-nums border border-[#211410] rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Payment Method
                  </label>
                  <select
                    value={purMethod}
                    onChange={(e) => setPurMethod(e.target.value as PaymentMethod)}
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg bg-white"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Note / Bill Ref
                  </label>
                  <input
                    type="text"
                    value={purNotes}
                    onChange={(e) => setPurNotes(e.target.value)}
                    placeholder="Optional note"
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={purSaving || !status.connected}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{purSaving ? 'Saving Purchase...' : 'Save Purchase'}</span>
              </button>
            </form>
          </section>

          {/* Card 2: Quick Sales Entry */}
          <section className="bg-white border border-[#E8DFD5] rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#D95D39]" />
                <h2 className="text-sm font-bold text-[#211410]">Quick Sales Entry</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('sales')}
                className="text-xs font-medium text-[#D95D39] hover:underline cursor-pointer"
              >
                {userRole === 'staff' ? 'Sale Entry' : 'Sales & Expenses'}
              </button>
            </div>

            {saleFeedback && (
              <div
                className={`px-3 py-2 rounded-lg border text-xs ${
                  saleFeedback.type === 'success'
                    ? 'bg-[#EAF4EE] border-[#C5E2D1] text-[#1E5236]'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {saleFeedback.text}
              </div>
            )}

            <form onSubmit={handleQuickSaleSubmit} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Date (AD)
                  </label>
                  <input
                    type="date"
                    required
                    min={settings.fy_start_date}
                    max={settings.fy_end_date}
                    value={saleDate}
                    onChange={(e) => setSaleDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#DDD2C6] rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Customer Name {effectiveDueAmount > 0 ? '*' : '(optional)'}
                  </label>
                  <input
                    type="text"
                    required={effectiveDueAmount > 0}
                    value={salePartyName}
                    onChange={(e) => setSalePartyName(e.target.value)}
                    placeholder="Customer / Cafe name"
                    className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                  Product / Item
                </label>
                <select
                  value={saleItemId}
                  onChange={(e) => handleSelectQuickSaleItem(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg bg-white"
                >
                  <option value="">-- Custom / Non-stock product --</option>
                  {saleEligibleItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.item_name} ({it.unit_size}) · Stock: {it.current_stock} ·{' '}
                      {formatCurrency(it.selling_price, currency)}
                    </option>
                  ))}
                </select>
                {!saleItemId && (
                  <input
                    type="text"
                    required
                    value={saleCustomName}
                    onChange={(e) => setSaleCustomName(e.target.value)}
                    placeholder="Enter product name (e.g. House Blend 250g)"
                    className="mt-2 w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                  />
                )}
              </div>

              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">Qty</label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="1"
                    value={saleQty}
                    onChange={(e) => setSaleQty(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Unit/Pack
                  </label>
                  <input
                    type="text"
                    value={saleUnitPack}
                    onChange={(e) => setSaleUnitPack(e.target.value)}
                    placeholder="250g"
                    className="w-full px-2 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Sell Price
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="any"
                    value={salePrice}
                    onChange={(e) => setSalePrice(e.target.value)}
                    placeholder="0"
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">Total</label>
                  <div className="px-2 py-1.5 text-xs font-mono font-semibold tabular-nums bg-[#FAF7F3] border border-[#E8DFD5] rounded-lg text-[#211410] truncate">
                    {formatCurrency(saleTotalAmount, currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Payment Method
                  </label>
                  <select
                    value={saleMethodChoice}
                    onChange={(e) => {
                      const next = e.target.value as
                        | 'Cash'
                        | 'Bank Transfer'
                        | 'QR / eSewa / Khalti'
                        | 'Credit';
                      setSaleMethodChoice(next);
                      if (next === 'Credit') setSaleReceived('0');
                      else setSaleReceived('');
                    }}
                    className="w-full px-2 py-1.5 text-xs border border-[#DDD2C6] rounded-lg bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="QR / eSewa / Khalti">QR / eSewa</option>
                    <option value="Credit">Credit / Due</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Amt Received
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={saleTotalAmount > 0 ? saleTotalAmount : undefined}
                    step="any"
                    value={
                      saleMethodChoice === 'Credit'
                        ? saleReceived || '0'
                        : saleReceived !== ''
                        ? saleReceived
                        : saleTotalAmount > 0
                        ? String(saleTotalAmount)
                        : ''
                    }
                    onChange={(e) => setSaleReceived(e.target.value)}
                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums border border-[#DDD2C6] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5A473E] mb-1">
                    Due / Balance
                  </label>
                  <div
                    className={`px-2 py-1.5 text-xs font-mono font-semibold tabular-nums rounded-lg border truncate ${
                      effectiveDueAmount > 0
                        ? 'bg-[#FFF4E5] border-[#F3D8B3] text-[#D9822B]'
                        : 'bg-[#EAF4EE] border-[#C5E2D1] text-[#2D724E]'
                    }`}
                  >
                    {formatCurrency(effectiveDueAmount, currency)}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#5A473E] mb-1">Note</label>
                <input
                  type="text"
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  placeholder="Optional invoice or batch note"
                  className="w-full px-2.5 py-1.5 text-xs border border-[#DDD2C6] rounded-lg"
                />
              </div>

              <button
                type="submit"
                disabled={saleSaving || !status.connected}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D95D39] text-white rounded-lg hover:bg-[#C24E2D] disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{saleSaving ? 'Recording Sale...' : 'Record Sale'}</span>
              </button>
            </form>
          </section>

          {/* Card 3: Payroll & Staff Payouts (Admin Only) */}
          {userRole === 'admin' && (
          <section className="bg-white border border-[#E8DFD5] rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#D95D39]" />
                <h2 className="text-sm font-bold text-[#211410]">Payroll &amp; Staff Payouts</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('salary')}
                className="text-xs font-medium text-[#D95D39] hover:underline cursor-pointer"
              >
                View Payroll →
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 text-xs font-mono tabular-nums">
              <div className="p-3 rounded-lg bg-[#FAF7F3] border border-[#EAE1D7]">
                <div className="font-sans text-[11px] text-[#78655C]">Staff Salary</div>
                <div className="mt-1 font-bold text-[#211410]">
                  {formatCurrency(payrollOverview.staffSalary, currency)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F3] border border-[#EAE1D7]">
                <div className="font-sans text-[11px] text-[#78655C]">Paid Advances</div>
                <div className="mt-1 font-bold text-[#D9822B]">
                  {formatCurrency(payrollOverview.paidAdvances, currency)}
                </div>
              </div>
              <div className="p-3 rounded-lg bg-[#FAF7F3] border border-[#EAE1D7]">
                <div className="font-sans text-[11px] text-[#78655C]">Overtime</div>
                <div className="mt-1 font-bold text-[#2D724E]">
                  {formatCurrency(payrollOverview.overtime, currency)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenPayrollAction('Salary')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-[#211410] text-white rounded-lg hover:bg-[#3A251E] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Pay Salary</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenPayrollAction('Advance')}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white text-[#211410] border border-[#DDD2C6] rounded-lg hover:bg-[#FAF7F3] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5 text-[#D95D39]" />
                <span>Record Advance</span>
              </button>
            </div>

            <div className="pt-2 border-t border-[#F0E8DF] flex items-center justify-between">
              <span className="text-[11px] text-[#78655C]">
                Staff IDs, PINs &amp; Activity Trail
              </span>
              <button
                type="button"
                onClick={() => onNavigate('staff-audit')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#D95D39] hover:underline cursor-pointer"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Staff Access &amp; Audit Log →</span>
              </button>
            </div>
          </section>
          )}
        </div>
      </div>
    </div>
  );
}
