import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Calendar,
  Coffee,
  Package,
  Plus,
  Wrench,
} from 'lucide-react';
import type { WorkspaceData } from '../types.ts';
import {
  buildLaterPaymentsMap,
  computePeriodTotals,
} from '../utils/accounting.ts';
import {
  daysUntil,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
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
  | 'salary'
  | 'reports'
  | 'fy-setup';
export type SalesQuickMode = 'sale' | 'expense';

interface DashboardViewProps {
  data: WorkspaceData;
  loading: boolean;
  onNavigate: (tab: NavTab) => void;
  onQuickAction: (mode: SalesQuickMode) => void;
  onQuickRestock: (itemId: string) => void;
}

export function DashboardView({
  data,
  loading,
  onNavigate,
  onQuickAction,
  onQuickRestock,
}: DashboardViewProps) {
  const { settings, inventory, transactions, enrollments, creditPayments, status } = data;
  const currency = settings.currency || 'NPR';

  const fyTransactions = transactions.filter((t) =>
    isWithinDateRange(t.date, settings.fy_start_date, settings.fy_end_date)
  );

  const currentMonth = getTodayIso().slice(0, 7);
  const laterPaymentsByTx = buildLaterPaymentsMap(creditPayments);

  const monthTotals = computePeriodTotals(
    transactions,
    creditPayments,
    laterPaymentsByTx,
    settings.fy_start_date,
    settings.fy_end_date,
    currentMonth
  );
  const fyTotals = computePeriodTotals(
    transactions,
    creditPayments,
    laterPaymentsByTx,
    settings.fy_start_date,
    settings.fy_end_date
  );

  // Total open retail credit receivable across all Coffee Beans & Gadgets & Machines sales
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

  const pendingFees = enrollments.reduce((sum, e) => sum + e.balance_due, 0);
  const lowStockItems = inventory.filter((item) => item.current_stock <= item.low_stock_alert);
  const expiringBeans = inventory.filter((item) => {
    if (!item.expiry_date) return false;
    const diff = daysUntil(item.expiry_date);
    return diff !== null && diff <= 21;
  });

  const businessLines: Array<{
    name: 'Barista Institute' | 'Coffee Beans' | 'Gadgets & Machines';
    subtitle: string;
    icon: typeof BookOpen;
  }> = [
    { name: 'Barista Institute', subtitle: 'Courses & fee collections', icon: BookOpen },
    { name: 'Coffee Beans', subtitle: 'Roasted bags & bulk beans', icon: Coffee },
    { name: 'Gadgets & Machines', subtitle: 'Brewers, grinders & tools', icon: Wrench },
  ];

  const recentTransactions = transactions.slice(0, 8);

  if (loading && !status.connected && inventory.length === 0 && transactions.length === 0) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-stone-200 rounded-lg animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-stone-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!status.connected && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-amber-900 font-semibold text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Google Sheet Not Connected Yet</span>
            </div>
            <p className="text-sm text-amber-800 max-w-2xl">
              {status.missingEnvVars.length > 0
                ? `Add ${status.missingEnvVars.join(', ')} in Settings → Secrets to save and load live records from your active Financial Year Google Sheet.`
                : status.error || 'Verify your Google Sheet sharing permissions in Financial Year Setup.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('fy-setup')}
            className="px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0 self-start sm:self-center"
          >
            Open Sheet Setup
          </button>
        </div>
      )}

      {/* Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            {settings.fy_label} Overview
          </h1>
          <p className="text-xs text-stone-500 mt-0.5 font-mono tabular-nums">
            {formatDateShort(settings.fy_start_date)} – {formatDateShort(settings.fy_end_date)}
            {status.sheetTitle ? ` · ${status.sheetTitle}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onQuickAction('sale')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Record Sale</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('course-fees')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-white text-stone-800 border border-stone-300 rounded-md hover:bg-stone-50 transition-colors whitespace-nowrap shrink-0"
          >
            <BookOpen className="w-4 h-4" />
            <span>Course Fees</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAction('expense')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-white text-stone-800 border border-stone-300 rounded-md hover:bg-stone-50 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowDownRight className="w-4 h-4" />
            <span>Record Expense</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-white text-stone-800 border border-stone-300 rounded-md hover:bg-stone-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Package className="w-4 h-4" />
            <span>Record Purchase</span>
          </button>
        </div>
      </div>

      {/* 4-Column Financial Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            {formatMonthLabel(currentMonth)} Received
          </div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
            {formatCurrency(monthTotals.received, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            Billed: <span className="font-mono">{formatCurrency(monthTotals.billed, currency)}</span> · Exp:{' '}
            <span className="font-mono">{formatCurrency(monthTotals.expenses, currency)}</span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            {settings.fy_label} Total Received
          </div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
            {formatCurrency(fyTotals.received, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            Total Sales / Billed:{' '}
            <span className="font-mono">{formatCurrency(fyTotals.billed, currency)}</span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            {settings.fy_label} Net (Collected)
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              fyTotals.netCollected >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {fyTotals.netCollected >= 0 ? '+' : ''}
            {formatCurrency(fyTotals.netCollected, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            FY Expenses: <span className="font-mono">{formatCurrency(fyTotals.expenses, currency)}</span>
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-stone-500">Credit Receivable (Due)</span>
            <button
              type="button"
              onClick={() => onNavigate('credit-dues')}
              className="text-xs font-medium text-stone-700 hover:text-stone-900 underline underline-offset-4 whitespace-nowrap"
            >
              View Dues
            </button>
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              totalCreditDue > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {formatCurrency(totalCreditDue, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            Beans &amp; Gadgets credit due
            {pendingFees > 0 ? ` · Fees due: ${formatCurrency(pendingFees, currency)}` : ''}
          </div>
        </div>
      </div>

      {/* Business Lines & Alerts Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Three Business Lines */}
        <div className="lg:col-span-7 bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">
              Business Line Performance ({settings.fy_label})
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-medium text-stone-600 hover:text-stone-900 underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              View Reports
            </button>
          </div>
          <div className="divide-y divide-stone-100">
            {businessLines.map((line) => {
              const Icon = line.icon;
              const lineTotals = computePeriodTotals(
                transactions,
                creditPayments,
                laterPaymentsByTx,
                settings.fy_start_date,
                settings.fy_end_date,
                undefined,
                line.name
              );
              const lineCount = fyTransactions.filter((t) => t.business_line === line.name).length;

              return (
                <div key={line.name} className="px-5 py-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-md bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-700 shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-stone-900 truncate">{line.name}</div>
                      <div className="text-xs text-stone-500">
                        {line.subtitle} · {lineCount} entries
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className={`text-sm font-semibold font-mono tabular-nums ${
                        lineTotals.netCollected >= 0 ? 'text-stone-900' : 'text-red-700'
                      }`}
                    >
                      {lineTotals.netCollected >= 0 ? '+' : ''}
                      {formatCurrency(lineTotals.netCollected, currency)} net received
                    </div>
                    <div className="text-xs text-stone-500 font-mono tabular-nums">
                      Rec: {formatCurrency(lineTotals.received, currency)}
                      {lineTotals.billed !== lineTotals.received
                        ? ` · Billed: ${formatCurrency(lineTotals.billed, currency)}`
                        : ''}
                      {' · '}Exp: {formatCurrency(lineTotals.expenses, currency)}
                    </div>
                    {lineTotals.remainingDue > 0 && (
                      <div className="text-xs text-amber-700 font-mono font-medium tabular-nums">
                        Credit Due: {formatCurrency(lineTotals.remainingDue, currency)}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Low Stock & Bean Expiry Alerts */}
        <div className="lg:col-span-5 bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">
              Stock &amp; Bean Expiry Alerts
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-medium text-stone-600 hover:text-stone-900 underline underline-offset-4 whitespace-nowrap shrink-0"
            >
              Manage Inventory
            </button>
          </div>

          {lowStockItems.length === 0 && expiringBeans.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <Package className="w-6 h-6 text-stone-400 mx-auto" />
              <div className="text-sm font-medium text-stone-800">
                {inventory.length === 0 ? 'No inventory items added yet' : 'All stock levels healthy'}
              </div>
              <p className="text-xs text-stone-500">
                {inventory.length === 0
                  ? 'Add Coffee Beans, Gadgets & Machines, or Institute Supplies to track stock.'
                  : `Tracking ${inventory.length} items with no low-stock or expiry warnings.`}
              </p>
              {inventory.length === 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Item</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-stone-100 max-h-80 overflow-y-auto">
              {lowStockItems.map((item) => (
                <div key={`low-${item.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-stone-900 truncate">
                      {item.item_name}
                    </div>
                    <div className="text-xs text-amber-700 flex items-center gap-1.5 mt-0.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span className="tabular-nums">
                        {item.current_stock === 0 ? 'Out of stock' : `Low stock: ${item.current_stock} left`} (alert at {item.low_stock_alert})
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onQuickRestock(item.id)}
                    className="px-3 py-1.5 text-xs font-medium text-stone-800 bg-stone-100 hover:bg-stone-200 rounded-md whitespace-nowrap shrink-0"
                  >
                    Restock
                  </button>
                </div>
              ))}
              {expiringBeans.map((item) => {
                const diff = daysUntil(item.expiry_date) ?? 0;
                return (
                  <div key={`exp-${item.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-stone-900 truncate">
                        {item.item_name}
                      </div>
                      <div
                        className={`text-xs flex items-center gap-1.5 mt-0.5 ${
                          diff < 0 ? 'text-red-700' : 'text-amber-700'
                        }`}
                      >
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="tabular-nums">
                          {diff < 0
                            ? `Expired ${Math.abs(diff)}d ago (${formatDateShort(item.expiry_date)})`
                            : `Expires in ${diff}d (${formatDateShort(item.expiry_date)})`}
                        </span>
                      </div>
                    </div>
                    <span className="text-xs text-stone-500 font-mono tabular-nums shrink-0">
                      {item.current_stock} in stock
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Transactions */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-stone-900">Recent Transactions</h2>
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="text-xs font-medium text-stone-600 hover:text-stone-900 underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            View All Entries
          </button>
        </div>

        {recentTransactions.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <div className="text-sm font-medium text-stone-800">No transactions recorded yet</div>
            <p className="text-xs text-stone-500">
              Record a coffee bean sale, gadget sale, student fee payment, or expense to see activity here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                  <th className="py-2.5 px-5">Date</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4">Business Line / Category</th>
                  <th className="py-2.5 px-4">Method</th>
                  <th className="py-2.5 px-5 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {recentTransactions.map((tx) => {
                  const hasDue = tx.type === 'Income' && (tx.due_amount ?? 0) > 0;
                  const paidAmt = tx.paid_amount ?? tx.amount;

                  return (
                    <tr key={tx.id} className="hover:bg-stone-50/70 transition-colors">
                      <td className="py-3 px-5 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                        {formatDateShort(tx.date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-stone-900">
                        <div className="flex items-center gap-2">
                          {tx.type === 'Income' ? (
                            <ArrowUpRight className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5 text-red-700 shrink-0" />
                          )}
                          <span>{tx.description}</span>
                        </div>
                        {(hasDue || tx.party_name) && (
                          <div className="text-xs font-normal text-stone-500 pl-5">
                            {tx.party_name ? `Party: ${tx.party_name}` : ''}
                            {hasDue
                              ? `${tx.party_name ? ' · ' : ''}${
                                  tx.payment_status === 'Due' ? 'Full Credit' : 'Partial Credit'
                                }`
                              : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600">
                        {tx.business_line} · {tx.category}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-500 whitespace-nowrap">
                        {tx.payment_method}
                      </td>
                      <td className="py-3 px-5 text-right font-mono whitespace-nowrap tabular-nums">
                        <div
                          className={`font-medium ${
                            tx.type === 'Income'
                              ? hasDue && paidAmt === 0
                                ? 'text-stone-900'
                                : 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          {tx.type === 'Income' ? '+' : '-'}
                          {formatCurrency(tx.amount, currency)}
                        </div>
                        {hasDue && (
                          <div className="text-xs text-stone-500">
                            Rec: {formatCurrency(paidAmt, currency)} ·{' '}
                            <span className="text-amber-700 font-medium">
                              Due: {formatCurrency(tx.due_amount ?? 0, currency)}
                            </span>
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
      </div>
    </div>
  );
}
