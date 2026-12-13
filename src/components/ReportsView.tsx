import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, Printer, ShieldCheck } from 'lucide-react';
import type { WorkspaceData } from '../types.ts';
import { CompanyLogo } from './CompanyLogo.tsx';
import {
  buildLaterPaymentsMap,
  computePeriodTotals,
  computeUnifiedProfit,
} from '../utils/accounting.ts';
import {
  downloadCsv,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getFyMonths,
  getTodayIso,
  isWithinDateRange,
} from '../utils/format.ts';

interface ReportsViewProps {
  data: WorkspaceData;
  onOpenStaffAudit?: () => void;
}

export function ReportsView({ data, onOpenStaffAudit }: ReportsViewProps) {
  const { settings, transactions, inventory, enrollments, creditPayments } = data;
  const currency = settings.currency || 'NPR';

  const [reportTab, setReportTab] = useState<'monthly' | 'annual'>('monthly');

  const fyMonths = useMemo(
    () => getFyMonths(settings.fy_start_date, settings.fy_end_date),
    [settings.fy_start_date, settings.fy_end_date]
  );

  const defaultMonth = useMemo(() => {
    const todayYm = getTodayIso().slice(0, 7);
    if (fyMonths.includes(todayYm)) return todayYm;
    return fyMonths[0] || todayYm;
  }, [fyMonths]);

  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonth);

  const activeMonth = fyMonths.includes(selectedMonth) ? selectedMonth : defaultMonth;

  const fyTransactions = useMemo(
    () =>
      transactions.filter((t) =>
        isWithinDateRange(t.date, settings.fy_start_date, settings.fy_end_date)
      ),
    [transactions, settings.fy_start_date, settings.fy_end_date]
  );

  const laterPaymentsByTx = useMemo(
    () => buildLaterPaymentsMap(creditPayments),
    [creditPayments]
  );

  // Monthly Data
  const monthTransactions = useMemo(
    () => fyTransactions.filter((t) => t.date.startsWith(activeMonth)),
    [fyTransactions, activeMonth]
  );

  const monthTotals = useMemo(
    () =>
      computePeriodTotals(
        transactions,
        creditPayments,
        laterPaymentsByTx,
        settings.fy_start_date,
        settings.fy_end_date,
        activeMonth
      ),
    [transactions, creditPayments, laterPaymentsByTx, settings.fy_start_date, settings.fy_end_date, activeMonth]
  );

  const monthUnified = useMemo(
    () =>
      computeUnifiedProfit(
        transactions,
        creditPayments,
        laterPaymentsByTx,
        settings.fy_start_date,
        settings.fy_end_date,
        activeMonth
      ),
    [transactions, creditPayments, laterPaymentsByTx, settings.fy_start_date, settings.fy_end_date, activeMonth]
  );

  const monthByLine = useMemo(() => {
    const lines = [
      'Barista Institute',
      'Coffee Beans',
      'Gadgets & Machines',
      'General Operations',
    ] as const;
    return lines.map((line) => {
      const totals = computePeriodTotals(
        transactions,
        creditPayments,
        laterPaymentsByTx,
        settings.fy_start_date,
        settings.fy_end_date,
        activeMonth,
        line
      );
      return {
        name: line,
        ...totals,
      };
    });
  }, [transactions, creditPayments, laterPaymentsByTx, settings.fy_start_date, settings.fy_end_date, activeMonth]);

  const monthInstituteExpenses = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of monthTransactions) {
      if (t.type !== 'Expense' || t.business_line !== 'Barista Institute') continue;
      const key = t.category || 'Misc';
      map.set(key, (map.get(key) || 0) + t.amount);
    }
    return Array.from(map.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [monthTransactions]);

  const monthExpensesByCategory = useMemo(() => {
    const map = new Map<string, number>();
    map.set('Red Cherry Expenses', 0);
    map.set('Staff Salary / Payroll', 0);
    for (const t of monthTransactions) {
      if (t.type !== 'Expense') continue;
      const key = t.category || 'Misc';
      map.set(key, (map.get(key) || 0) + t.amount);
    }
    return Array.from(map.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  }, [monthTransactions]);

  const monthRedCherryExpenses = useMemo(() => {
    return monthTransactions
      .filter((t) => t.type === 'Expense' && t.category === 'Red Cherry Expenses')
      .map((t) => ({
        id: t.id,
        date: t.date,
        label: t.description,
        amount: t.amount,
      }));
  }, [monthTransactions]);

  // Annual Data
  const fyTotals = useMemo(
    () =>
      computePeriodTotals(
        transactions,
        creditPayments,
        laterPaymentsByTx,
        settings.fy_start_date,
        settings.fy_end_date
      ),
    [transactions, creditPayments, laterPaymentsByTx, settings.fy_start_date, settings.fy_end_date]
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
  const fyMargin = fyUnified.marginPercent;

  const annualByMonth = useMemo(() => {
    return fyMonths.map((ym) => {
      const list = fyTransactions.filter((t) => t.date.startsWith(ym));
      const totals = computePeriodTotals(
        transactions,
        creditPayments,
        laterPaymentsByTx,
        settings.fy_start_date,
        settings.fy_end_date,
        ym
      );
      return {
        ym,
        label: formatMonthLabel(ym),
        ...totals,
        count: list.length,
      };
    });
  }, [fyMonths, fyTransactions, transactions, creditPayments, laterPaymentsByTx, settings.fy_start_date, settings.fy_end_date]);

  const fyByLine = useMemo(() => {
    const lines = [
      'Barista Institute',
      'Coffee Beans',
      'Gadgets & Machines',
      'General Operations',
    ] as const;
    return lines.map((line) => {
      const totals = computePeriodTotals(
        transactions,
        creditPayments,
        laterPaymentsByTx,
        settings.fy_start_date,
        settings.fy_end_date,
        undefined,
        line
      );
      return {
        name: line,
        ...totals,
      };
    });
  }, [transactions, creditPayments, laterPaymentsByTx, settings.fy_start_date, settings.fy_end_date]);

  const fyInstituteExpenses = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of fyTransactions) {
      if (t.type !== 'Expense' || t.business_line !== 'Barista Institute') continue;
      const key = t.category || 'Misc';
      map.set(key, (map.get(key) || 0) + t.amount);
    }
    return Array.from(map.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);
  }, [fyTransactions]);

  const fyExpensesByCategory = useMemo(() => {
    const map = new Map<string, number>();
    map.set('Red Cherry Expenses', 0);
    map.set('Staff Salary / Payroll', 0);
    for (const t of fyTransactions) {
      if (t.type !== 'Expense') continue;
      const key = t.category || 'Misc';
      map.set(key, (map.get(key) || 0) + t.amount);
    }
    return Array.from(map.entries())
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  }, [fyTransactions]);

  const fyRedCherryExpenses = useMemo(() => {
    return fyTransactions
      .filter((t) => t.type === 'Expense' && t.category === 'Red Cherry Expenses')
      .map((t) => ({
        id: t.id,
        date: t.date,
        label: t.description,
        amount: t.amount,
      }));
  }, [fyTransactions]);

  const topSellingItems = useMemo(() => {
    const map = new Map<
      string,
      { itemName: string; businessLine: string; qty: number; revenue: number }
    >();
    for (const t of fyTransactions) {
      if (t.type !== 'Income') continue;
      const key = t.item_name || t.description;
      if (!key) continue;
      const existing = map.get(key) || {
        itemName: key,
        businessLine: t.business_line,
        qty: 0,
        revenue: 0,
      };
      existing.qty += t.quantity > 0 ? t.quantity : 1;
      existing.revenue += t.amount;
      map.set(key, existing);
    }
    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 12);
  }, [fyTransactions]);

  const closingStockCost = inventory.reduce(
    (s, i) => s + i.current_stock * i.purchase_price,
    0
  );
  const closingStockRetail = inventory.reduce(
    (s, i) => s + i.current_stock * i.selling_price,
    0
  );

  const fyEnrollments = enrollments.filter((e) =>
    isWithinDateRange(e.enrollment_date, settings.fy_start_date, settings.fy_end_date)
  );
  const fyPendingFees = fyEnrollments.reduce((s, e) => s + e.balance_due, 0);

  function handleExportMonthlyCsv() {
    downloadCsv(
      `ouzcoffee-monthly-${activeMonth}.csv`,
      ['Date', 'Type', 'Business Line', 'Category', 'Description', 'Amount', 'Method'],
      monthTransactions.map((t) => [
        t.date,
        t.type,
        t.business_line,
        t.category,
        t.description,
        t.amount,
        t.payment_method,
      ])
    );
  }

  function handleExportAnnualCsv() {
    downloadCsv(
      `ouzcoffee-annual-report-${settings.fy_label.replace(/\s+/g, '_')}.csv`,
      ['Month', 'Total Billed', 'Amount Received', 'Expenses', 'Net Collected', 'Transaction Count'],
      [
        ...annualByMonth.map((m) => [
          m.label,
          m.billed,
          m.received,
          m.expenses,
          m.netCollected,
          m.count,
        ]),
        [
          'TOTAL',
          fyTotals.billed,
          fyTotals.received,
          fyTotals.expenses,
          fyTotals.netCollected,
          fyTransactions.length,
        ],
      ]
    );
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            Financial Reports
          </h1>
          <p className="text-xs text-stone-500 mt-0.5 font-mono tabular-nums">
            {settings.fy_label} · {formatDateShort(settings.fy_start_date)} –{' '}
            {formatDateShort(settings.fy_end_date)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
          <div className="inline-flex items-center p-1 bg-stone-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setReportTab('monthly')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                reportTab === 'monthly'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Monthly Report
            </button>
            <button
              type="button"
              onClick={() => setReportTab('annual')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                reportTab === 'annual'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Annual Report
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>

          <button
            type="button"
            onClick={reportTab === 'monthly' ? handleExportMonthlyCsv : handleExportAnnualCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          {onOpenStaffAudit && (
            <button
              type="button"
              onClick={onOpenStaffAudit}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#211410] bg-[#FAF8F5] border border-[#E8DFD5] rounded-md hover:bg-[#F3ECE4] whitespace-nowrap shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#D95D39]" />
              <span>Staff &amp; Audit Log</span>
            </button>
          )}
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print:flex items-center gap-3 pb-4 border-b border-stone-300">
        <CompanyLogo size="md" alt={`${settings.business_name} Logo`} />
        <div>
          <div className="text-lg font-bold text-stone-900">{settings.business_name}</div>
          <div className="text-sm text-stone-700">
            {reportTab === 'monthly'
              ? `Monthly Financial Report — ${formatMonthLabel(activeMonth)}`
              : `Annual Financial Report — ${settings.fy_label} (${formatDateShort(settings.fy_start_date)} to ${formatDateShort(settings.fy_end_date)})`}
          </div>
        </div>
      </div>

      {reportTab === 'monthly' ? (
        <div className="space-y-6">
          <div className="no-print flex flex-wrap items-center justify-between gap-4 bg-white border border-stone-200 rounded-lg p-4">
            <div className="flex items-center gap-3">
              <label htmlFor="month-select" className="text-xs font-medium text-stone-600">
                Report Month:
              </label>
              <select
                id="month-select"
                value={activeMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="px-3 py-1.5 text-sm font-medium border border-stone-300 rounded-md bg-white"
              >
                {fyMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLabel(ym)}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-xs text-stone-500">
              Filtered strictly within {settings.fy_label} ({formatDateShort(settings.fy_start_date)} –{' '}
              {formatDateShort(settings.fy_end_date)})
            </div>
          </div>

          {/* Monthly Unified Profit Summary */}
          <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-stone-900">
                Unified Monthly Profit — {formatMonthLabel(activeMonth)}
              </span>
              <span className="text-xs text-stone-500 font-mono tabular-nums">
                Total Billed: {formatCurrency(monthTotals.billed, currency)}
                {monthTotals.remainingDue > 0
                  ? ` · Excluded Due: ${formatCurrency(monthTotals.remainingDue, currency)}`
                  : ''}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
              <div className="p-5">
                <div className="text-xs text-stone-500">Total Income (Collected)</div>
                <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
                  {formatCurrency(monthUnified.totalCollectedIncome, currency)}
                </div>
                <div className="mt-1.5 space-y-0.5 text-xs text-stone-500 font-mono tabular-nums">
                  <div>
                    Sales &amp; Credit: {formatCurrency(monthUnified.collectedSalesIncome, currency)}
                  </div>
                  <div>
                    Course Fees: {formatCurrency(monthUnified.collectedCourseIncome, currency)}
                  </div>
                </div>
              </div>
              <div className="p-5">
                <div className="text-xs text-stone-500">Total Expenses</div>
                <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-red-700">
                  {formatCurrency(monthUnified.totalExpenses, currency)}
                </div>
                <div className="mt-1.5 space-y-0.5 text-xs text-stone-500 font-mono tabular-nums">
                  <div>
                    Purchases: {formatCurrency(monthUnified.purchasesExpenses, currency)} · Payroll:{' '}
                    {formatCurrency(monthUnified.staffPayrollExpenses, currency)}
                  </div>
                  <div>
                    Red Cherry: {formatCurrency(monthUnified.redCherryExpenses, currency)} · Other:{' '}
                    {formatCurrency(monthUnified.otherExpenses, currency)}
                  </div>
                </div>
              </div>
              <div className="p-5">
                <div className="text-xs text-stone-500">Net Profit / (Loss)</div>
                <div
                  className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
                    monthUnified.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {monthUnified.netProfit >= 0 ? '+' : ''}
                  {formatCurrency(monthUnified.netProfit, currency)}
                </div>
                <div className="mt-1.5 space-y-0.5 text-xs text-stone-500 font-mono tabular-nums">
                  <div>Total Income (Collected) − Total Expenses</div>
                  <div>Margin: {monthUnified.marginPercent}%</div>
                </div>
              </div>
            </div>
          </div>

          {/* Breakdowns */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-stone-200 rounded-lg overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-3.5 border-b border-stone-200 text-sm font-semibold text-stone-900">
                Business Line Summary (Received · Expenses · Net)
              </div>
              <div className="divide-y divide-stone-100">
                {monthByLine.map((row) => (
                  <div key={row.name} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                    <span className="text-stone-700">{row.name}</span>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-medium text-stone-900">
                        {row.netCollected >= 0 ? '+' : ''}
                        {formatCurrency(row.netCollected, currency)}
                      </div>
                      <div className="text-xs text-stone-500">
                        Rec: {formatCurrency(row.received, currency)}
                        {row.billed !== row.received ? ` · Billed: ${formatCurrency(row.billed, currency)}` : ''}
                        {' / '}Exp: {formatCurrency(row.expenses, currency)}
                      </div>
                      {row.remainingDue > 0 && (
                        <div className="text-xs text-amber-700">
                          Due: {formatCurrency(row.remainingDue, currency)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-lg overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-3.5 border-b border-stone-200 text-sm font-semibold text-stone-900">
                Expenses by Type
              </div>
              {monthExpensesByCategory.length === 0 ? (
                <div className="p-6 text-sm text-stone-500">No expenses recorded in this month.</div>
              ) : (
                <div className="divide-y divide-stone-100">
                  {monthExpensesByCategory.map((row) => (
                    <div
                      key={row.category}
                      className="px-5 py-3 flex items-center justify-between text-sm"
                    >
                      <span className="text-stone-700">{row.category}</span>
                      <span className="font-mono tabular-nums font-medium text-stone-900">
                        {formatCurrency(row.amount, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {monthRedCherryExpenses.length > 0 && (
                <div className="border-t border-stone-200 bg-stone-50/70">
                  <div className="px-5 py-2.5 text-xs font-semibold text-stone-700">
                    Red Cherry Expenses Breakdown
                  </div>
                  <div className="divide-y divide-stone-100">
                    {monthRedCherryExpenses.map((row) => (
                      <div
                        key={`rc-m-${row.id}`}
                        className="px-5 py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="text-stone-600 truncate">
                          {formatDateShort(row.date)} · {row.label}
                        </span>
                        <span className="font-mono tabular-nums font-medium text-stone-900 shrink-0">
                          {formatCurrency(row.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {monthInstituteExpenses.length > 0 && (
                <div className="border-t border-stone-200 bg-stone-50/70">
                  <div className="px-5 py-2.5 text-xs font-semibold text-stone-700">
                    Barista Institute Expenses Breakdown
                  </div>
                  <div className="divide-y divide-stone-100">
                    {monthInstituteExpenses.map((row) => (
                      <div
                        key={`inst-${row.category}`}
                        className="px-5 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="text-stone-600">{row.category}</span>
                        <span className="font-mono tabular-nums font-medium text-stone-900">
                          {formatCurrency(row.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Month Ledger */}
          <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-stone-900">
                {formatMonthLabel(activeMonth)} Transactions ({monthTransactions.length})
              </h2>
            </div>
            {monthTransactions.length === 0 ? (
              <div className="p-8 text-center text-sm text-stone-500">
                No transactions recorded for {formatMonthLabel(activeMonth)}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                      <th className="py-2.5 px-5">Date</th>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Description</th>
                      <th className="py-2.5 px-4">Business Line · Category</th>
                      <th className="py-2.5 px-5 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-sm">
                    {monthTransactions.map((t) => (
                      <tr key={t.id}>
                        <td className="py-2.5 px-5 font-mono text-xs text-stone-600 tabular-nums whitespace-nowrap">
                          {formatDateShort(t.date)}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium text-stone-700">
                          {t.type}
                        </td>
                        <td className="py-2.5 px-4 text-stone-900">{t.description}</td>
                        <td className="py-2.5 px-4 text-xs text-stone-500">
                          {t.business_line} · {t.category}
                        </td>
                        <td
                          className={`py-2.5 px-5 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                            t.type === 'Income' ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {t.type === 'Income' ? '+' : '-'}
                          {formatCurrency(t.amount, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Annual Unified Profit Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
            <div className="p-5">
              <div className="text-xs text-stone-500">
                Total Income (Collected · {settings.fy_label})
              </div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-emerald-700">
                {formatCurrency(fyUnified.totalCollectedIncome, currency)}
              </div>
              <div className="mt-1 text-xs text-stone-500 font-mono tabular-nums">
                Sales: {formatCurrency(fyUnified.collectedSalesIncome, currency)} · Courses:{' '}
                {formatCurrency(fyUnified.collectedCourseIncome, currency)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Total Expenses ({settings.fy_label})</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-red-700">
                {formatCurrency(fyUnified.totalExpenses, currency)}
              </div>
              <div className="mt-1 text-xs text-stone-500 font-mono tabular-nums">
                Purchases: {formatCurrency(fyUnified.purchasesExpenses, currency)} · Payroll:{' '}
                {formatCurrency(fyUnified.staffPayrollExpenses, currency)} · Cherry:{' '}
                {formatCurrency(fyUnified.redCherryExpenses, currency)} · Other:{' '}
                {formatCurrency(fyUnified.otherExpenses, currency)}
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Net Profit / (Loss)</div>
              <div
                className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${
                  fyUnified.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {fyUnified.netProfit >= 0 ? '+' : ''}
                {formatCurrency(fyUnified.netProfit, currency)}
              </div>
              <div className="mt-1 text-xs text-stone-500 font-mono tabular-nums">
                Income − Expenses · Margin: {fyMargin}%
              </div>
            </div>
            <div className="p-5">
              <div className="text-xs text-stone-500">Closing Stock &amp; Unpaid Dues</div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-stone-900">
                {formatCurrency(closingStockCost, currency)}
              </div>
              <div className="mt-1 text-xs text-stone-500 tabular-nums">
                Credit due:{' '}
                <span className="font-mono text-amber-700 font-medium">
                  {formatCurrency(fyTotals.remainingDue, currency)}
                </span>
                {fyPendingFees > 0 ? ` · Course fees: ${formatCurrency(fyPendingFees, currency)}` : ''}
              </div>
            </div>
          </div>

          {/* Business Line & Expense Breakdowns */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-stone-200 rounded-lg overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-3.5 border-b border-stone-200 text-sm font-semibold text-stone-900">
                Annual Business Line Summary (Received · Expenses · Net)
              </div>
              <div className="divide-y divide-stone-100">
                {fyByLine.map((row) => (
                  <div key={row.name} className="px-5 py-3 flex items-center justify-between gap-4 text-sm">
                    <span className="text-stone-700">{row.name}</span>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-medium text-stone-900">
                        {row.netCollected >= 0 ? '+' : ''}
                        {formatCurrency(row.netCollected, currency)}
                      </div>
                      <div className="text-xs text-stone-500">
                        Rec: {formatCurrency(row.received, currency)}
                        {row.billed !== row.received ? ` · Billed: ${formatCurrency(row.billed, currency)}` : ''}
                        {' / '}Exp: {formatCurrency(row.expenses, currency)}
                      </div>
                      {row.remainingDue > 0 && (
                        <div className="text-xs text-amber-700">
                          Credit Due: {formatCurrency(row.remainingDue, currency)}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-lg overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-3.5 border-b border-stone-200 text-sm font-semibold text-stone-900">
                Annual Expenses by Category
              </div>
              {fyExpensesByCategory.length === 0 ? (
                <div className="p-6 text-sm text-stone-500">No expenses recorded in this FY.</div>
              ) : (
                <div className="divide-y divide-stone-100">
                  {fyExpensesByCategory.map((row) => (
                    <div
                      key={row.category}
                      className="px-5 py-3 flex items-center justify-between text-sm"
                    >
                      <span className="text-stone-700">{row.category}</span>
                      <span className="font-mono tabular-nums font-medium text-stone-900">
                        {formatCurrency(row.amount, currency)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {fyRedCherryExpenses.length > 0 && (
                <div className="border-t border-stone-200 bg-stone-50/70">
                  <div className="px-5 py-2.5 text-xs font-semibold text-stone-700">
                    Red Cherry Expenses Breakdown
                  </div>
                  <div className="divide-y divide-stone-100 max-h-60 overflow-y-auto">
                    {fyRedCherryExpenses.map((row) => (
                      <div
                        key={`rc-fy-${row.id}`}
                        className="px-5 py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="text-stone-600 truncate">
                          {formatDateShort(row.date)} · {row.label}
                        </span>
                        <span className="font-mono tabular-nums font-medium text-stone-900 shrink-0">
                          {formatCurrency(row.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {fyInstituteExpenses.length > 0 && (
                <div className="border-t border-stone-200 bg-stone-50/70">
                  <div className="px-5 py-2.5 text-xs font-semibold text-stone-700">
                    Barista Institute Expenses Breakdown
                  </div>
                  <div className="divide-y divide-stone-100">
                    {fyInstituteExpenses.map((row) => (
                      <div
                        key={`fy-inst-${row.category}`}
                        className="px-5 py-2 flex items-center justify-between text-xs"
                      >
                        <span className="text-stone-600">{row.category}</span>
                        <span className="font-mono tabular-nums font-medium text-stone-900">
                          {formatCurrency(row.amount, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Month-by-Month Summary */}
          <div className="bg-white border border-stone-200 rounded-lg overflow-hidden print-break-inside-avoid">
            <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-stone-900">
                Month-by-Month Summary ({settings.fy_label})
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                    <th className="py-2.5 px-5">Month</th>
                    <th className="py-2.5 px-4 text-right">Entries</th>
                    <th className="py-2.5 px-4 text-right">Billed Sales</th>
                    <th className="py-2.5 px-4 text-right">Received</th>
                    <th className="py-2.5 px-4 text-right">Expenses</th>
                    <th className="py-2.5 px-5 text-right">Net Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {annualByMonth.map((m) => (
                    <tr key={m.ym}>
                      <td className="py-2.5 px-5 font-medium text-stone-900">{m.label}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-500">
                        {m.count}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-700">
                        {formatCurrency(m.billed, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(m.received, currency)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-700">
                        {formatCurrency(m.expenses, currency)}
                      </td>
                      <td
                        className={`py-2.5 px-5 text-right font-mono tabular-nums font-medium ${
                          m.netCollected >= 0 ? 'text-stone-900' : 'text-red-700'
                        }`}
                      >
                        {m.netCollected >= 0 ? '+' : ''}
                        {formatCurrency(m.netCollected, currency)}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-stone-50 font-semibold border-t border-stone-200">
                    <td className="py-3 px-5 text-stone-900">Total ({settings.fy_label})</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-700">
                      {fyTransactions.length}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-900">
                      {formatCurrency(fyTotals.billed, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(fyTotals.received, currency)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700">
                      {formatCurrency(fyTotals.expenses, currency)}
                    </td>
                    <td
                      className={`py-3 px-5 text-right font-mono tabular-nums ${
                        fyTotals.netCollected >= 0 ? 'text-stone-900' : 'text-red-700'
                      }`}
                    >
                      {fyTotals.netCollected >= 0 ? '+' : ''}
                      {formatCurrency(fyTotals.netCollected, currency)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Top-Selling Items & Closing Stock */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-stone-200 rounded-lg overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-3.5 border-b border-stone-200 text-sm font-semibold text-stone-900">
                Top-Selling Items &amp; Courses
              </div>
              {topSellingItems.length === 0 ? (
                <div className="p-6 text-sm text-stone-500">
                  No sales recorded yet in {settings.fy_label}.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                        <th className="py-2.5 px-5">Item / Course</th>
                        <th className="py-2.5 px-4 text-right">Units</th>
                        <th className="py-2.5 px-5 text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-sm">
                      {topSellingItems.map((item) => (
                        <tr key={item.itemName}>
                          <td className="py-2.5 px-5">
                            <div className="font-medium text-stone-900">{item.itemName}</div>
                            <div className="text-xs text-stone-500">{item.businessLine}</div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-700">
                            {item.qty}
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums font-medium text-stone-900">
                            {formatCurrency(item.revenue, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-white border border-stone-200 rounded-lg overflow-hidden print-break-inside-avoid">
              <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
                <span className="text-sm font-semibold text-stone-900">Closing Stock Summary</span>
                <span className="text-xs text-stone-500 font-mono tabular-nums">
                  Retail value: {formatCurrency(closingStockRetail, currency)}
                </span>
              </div>
              {inventory.length === 0 ? (
                <div className="p-6 text-sm text-stone-500 flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-stone-400" />
                  <span>No inventory items recorded yet.</span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                        <th className="py-2.5 px-5">Item</th>
                        <th className="py-2.5 px-4 text-right">Qty</th>
                        <th className="py-2.5 px-5 text-right">Cost Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100 text-sm">
                      {inventory.map((item) => (
                        <tr key={item.id}>
                          <td className="py-2.5 px-5">
                            <div className="font-medium text-stone-900">{item.item_name}</div>
                            <div className="text-xs text-stone-500">
                              {item.category} · {item.unit_size}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-700">
                            {item.current_stock}
                          </td>
                          <td className="py-2.5 px-5 text-right font-mono tabular-nums font-medium text-stone-900">
                            {formatCurrency(item.current_stock * item.purchase_price, currency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
