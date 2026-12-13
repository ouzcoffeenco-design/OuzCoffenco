import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  Download,
  Landmark,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  createCashBankEntryApi,
  deleteCashBankEntryApi,
  saveSettings,
} from '../api.ts';
import type {
  CashBankAccount,
  CashBankEntry,
  CashBankEntryType,
  WorkspaceData,
} from '../types.ts';
import {
  buildLaterPaymentsMap,
  computeCashBankSummary,
  computeUnifiedProfit,
} from '../utils/accounting.ts';
import {
  downloadCsv,
  formatCurrency,
  formatDateShort,
  getTodayIso,
  isWithinDateRange,
} from '../utils/format.ts';

interface CashBankViewProps {
  data: WorkspaceData;
  initialMode?: CashBankFormMode;
  onRefresh: () => Promise<void>;
}

type CashBankFormMode = 'owner' | 'transfer' | 'opening';

export function CashBankView({ data, initialMode = 'owner', onRefresh }: CashBankViewProps) {
  const { settings, transactions, creditPayments, cashBankEntries, status } = data;
  const currency = settings.currency || 'NPR';

  const [formMode, setFormMode] = useState<CashBankFormMode>(initialMode);
  useEffect(() => {
    setFormMode(initialMode);
  }, [initialMode]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const defaultDate = useMemo(() => {
    const today = getTodayIso();
    if (isWithinDateRange(today, settings.fy_start_date, settings.fy_end_date)) {
      return today;
    }
    return settings.fy_start_date || today;
  }, [settings.fy_start_date, settings.fy_end_date]);

  // Owner Capital / Drawings state
  const [ownerDate, setOwnerDate] = useState(defaultDate);
  const [ownerType, setOwnerType] = useState<'Owner Capital In' | 'Owner Drawings Out'>(
    'Owner Capital In'
  );
  const [ownerAccount, setOwnerAccount] = useState<CashBankAccount>('Bank');
  const [ownerAmount, setOwnerAmount] = useState('');
  const [ownerNotes, setOwnerNotes] = useState('');

  // Internal Cash <-> Bank Transfer state
  const [transferDate, setTransferDate] = useState(defaultDate);
  const [transferDirection, setTransferDirection] = useState<'Cash to Bank' | 'Bank to Cash'>(
    'Cash to Bank'
  );
  const [transferAmount, setTransferAmount] = useState('');
  const [transferNotes, setTransferNotes] = useState('');

  // Opening Balances state
  const [openingCashInput, setOpeningCashInput] = useState(
    String(settings.opening_cash_balance ?? 0)
  );
  const [openingBankInput, setOpeningBankInput] = useState(
    String(settings.opening_bank_balance ?? 0)
  );

  // Ledger Filters
  const [typeFilter, setTypeFilter] = useState<'All' | CashBankEntryType>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    setOpeningCashInput(String(settings.opening_cash_balance ?? 0));
    setOpeningBankInput(String(settings.opening_bank_balance ?? 0));
  }, [settings.opening_cash_balance, settings.opening_bank_balance]);

  useEffect(() => {
    setOwnerDate((prev) =>
      isWithinDateRange(prev, settings.fy_start_date, settings.fy_end_date) ? prev : defaultDate
    );
    setTransferDate((prev) =>
      isWithinDateRange(prev, settings.fy_start_date, settings.fy_end_date) ? prev : defaultDate
    );
  }, [defaultDate, settings.fy_start_date, settings.fy_end_date]);

  const laterPaymentsByTx = useMemo(
    () => buildLaterPaymentsMap(creditPayments),
    [creditPayments]
  );

  const summary = useMemo(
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

  const fyUnifiedProfit = useMemo(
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

  const fyEntries = useMemo(
    () =>
      cashBankEntries.filter((entry) =>
        isWithinDateRange(entry.date, settings.fy_start_date, settings.fy_end_date)
      ),
    [cashBankEntries, settings.fy_start_date, settings.fy_end_date]
  );

  const filteredEntries = useMemo(() => {
    return fyEntries.filter((entry) => {
      if (typeFilter !== 'All' && entry.entry_type !== typeFilter) return false;
      return true;
    });
  }, [fyEntries, typeFilter]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);

    try {
      if (formMode === 'owner') {
        const amt = Number(ownerAmount);
        if (!Number.isFinite(amt) || amt <= 0) {
          throw new Error('Please enter an amount greater than zero.');
        }
        await createCashBankEntryApi({
          date: ownerDate,
          entry_type: ownerType,
          account: ownerAccount,
          amount: amt,
          notes: ownerNotes.trim(),
        });
        setOwnerAmount('');
        setOwnerNotes('');
        setFeedback({
          type: 'success',
          text: `${ownerType} (${formatCurrency(amt, currency)} · ${ownerAccount}) saved. Balances updated without altering Business Profit.`,
        });
      } else if (formMode === 'transfer') {
        const amt = Number(transferAmount);
        if (!Number.isFinite(amt) || amt <= 0) {
          throw new Error('Please enter a transfer amount greater than zero.');
        }
        await createCashBankEntryApi({
          date: transferDate,
          entry_type: transferDirection,
          account: transferDirection === 'Cash to Bank' ? 'Cash' : 'Bank',
          amount: amt,
          notes: transferNotes.trim(),
        });
        setTransferAmount('');
        setTransferNotes('');
        setFeedback({
          type: 'success',
          text: `${transferDirection} (${formatCurrency(amt, currency)}) saved. Cash & Bank balances updated without affecting Profit or Expenses.`,
        });
      } else {
        const openCash = Number(openingCashInput || 0);
        const openBank = Number(openingBankInput || 0);
        if (!Number.isFinite(openCash) || !Number.isFinite(openBank)) {
          throw new Error('Please enter valid numeric opening balances.');
        }
        await saveSettings({
          ...settings,
          opening_cash_balance: Number(openCash.toFixed(2)),
          opening_bank_balance: Number(openBank.toFixed(2)),
        });
        setFeedback({
          type: 'success',
          text: `Opening Cash (${formatCurrency(openCash, currency)}) & Opening Bank (${formatCurrency(openBank, currency)}) saved for ${settings.fy_label}.`,
        });
      }
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save entry.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteEntry(id: string) {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deleteCashBankEntryApi(id);
      setConfirmDeleteId(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Entry deleted from Google Sheets and live balances recalculated.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete entry.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleExportCsv() {
    downloadCsv(
      `ouzcoffee-cash-bank-equity-${settings.fy_label.replace(/\s+/g, '_')}.csv`,
      ['Date', 'Type', 'Account / Direction', 'Amount', 'Notes'],
      filteredEntries.map((entry: CashBankEntry) => [
        entry.date,
        entry.entry_type,
        entry.entry_type === 'Cash to Bank'
          ? 'Cash -> Bank'
          : entry.entry_type === 'Bank to Cash'
          ? 'Bank -> Cash'
          : entry.account,
        entry.amount,
        entry.notes,
      ])
    );
  }

  const cashFlowNet = Number((summary.cashInHand - summary.openingCash).toFixed(2));
  const bankFlowNet = Number((summary.bankBalance - summary.openingBank).toFixed(2));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            Cash, Bank &amp; Owner Equity
          </h1>
          <p className="text-xs text-stone-500 mt-0.5 font-mono tabular-nums">
            Live Cash in Hand, Bank Balance, Internal Transfers &amp; Owner Capital / Drawings ·{' '}
            {settings.fy_label} ({formatDateShort(settings.fy_start_date)} –{' '}
            {formatDateShort(settings.fy_end_date)})
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredEntries.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Ledger CSV</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-md border text-sm ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Live Cash, Bank, Liquid Total & Net Profit Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Cash in Hand</span>
            <Banknote className="w-4 h-4 text-stone-400" />
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              summary.cashInHand >= 0 ? 'text-stone-900' : 'text-red-700'
            }`}
          >
            {formatCurrency(summary.cashInHand, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 font-mono tabular-nums">
            Opening: {formatCurrency(summary.openingCash, currency)} · Net:{' '}
            {cashFlowNet >= 0 ? '+' : ''}
            {formatCurrency(cashFlowNet, currency)}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Bank Balance</span>
            <Landmark className="w-4 h-4 text-stone-400" />
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              summary.bankBalance >= 0 ? 'text-stone-900' : 'text-red-700'
            }`}
          >
            {formatCurrency(summary.bankBalance, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 font-mono tabular-nums">
            Opening: {formatCurrency(summary.openingBank, currency)} · Net:{' '}
            {bankFlowNet >= 0 ? '+' : ''}
            {formatCurrency(bankFlowNet, currency)}
          </div>
        </div>

        <div className="p-5">
          <div className="flex items-center justify-between text-xs font-medium text-stone-500">
            <span>Total Liquid Balance (Cash + Bank)</span>
            <Wallet className="w-4 h-4 text-stone-400" />
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              summary.totalLiquidBalance >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatCurrency(summary.totalLiquidBalance, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 font-mono tabular-nums">
            Opening Total: {formatCurrency(summary.openingCash + summary.openingBank, currency)}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Net Profit ({settings.fy_label})
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              fyUnifiedProfit.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {fyUnifiedProfit.netProfit >= 0 ? '+' : ''}
            {formatCurrency(fyUnifiedProfit.netProfit, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 font-mono tabular-nums">
            Excludes Owner Capital, Drawings &amp; Transfers
          </div>
        </div>
      </div>

      {/* Owner Capital / Drawings Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Total Owner Capital In</div>
          <div className="mt-2 text-xl font-semibold text-emerald-700 font-mono tabular-nums">
            +{formatCurrency(summary.totalOwnerCapitalIn, currency)}
          </div>
          <div className="mt-1 text-xs text-stone-500 font-mono tabular-nums">
            Cash: {formatCurrency(summary.ownerCapitalCash, currency)} · Bank:{' '}
            {formatCurrency(summary.ownerCapitalBank, currency)}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Total Owner Drawings Out</div>
          <div className="mt-2 text-xl font-semibold text-red-700 font-mono tabular-nums">
            -{formatCurrency(summary.totalOwnerDrawingsOut, currency)}
          </div>
          <div className="mt-1 text-xs text-stone-500 font-mono tabular-nums">
            Cash: {formatCurrency(summary.ownerDrawingsCash, currency)} · Bank:{' '}
            {formatCurrency(summary.ownerDrawingsBank, currency)}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Net Owner Contribution</div>
          <div
            className={`mt-2 text-xl font-semibold font-mono tabular-nums ${
              summary.netOwnerContribution >= 0 ? 'text-stone-900' : 'text-red-700'
            }`}
          >
            {summary.netOwnerContribution >= 0 ? '+' : ''}
            {formatCurrency(summary.netOwnerContribution, currency)}
          </div>
          <div className="mt-1 text-xs text-stone-500">
            Capital In minus Drawings Out (does not affect Profit)
          </div>
        </div>
      </div>

      {/* Entry Form: Owner Capital/Drawings | Cash <-> Bank Transfer | Opening Balances */}
      <div className="bg-white border border-stone-200 rounded-lg p-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-stone-900">
              {formMode === 'owner'
                ? 'Record Owner Capital / Drawings'
                : formMode === 'transfer'
                ? 'Cash <-> Bank Internal Transfer'
                : `Set Opening Cash & Bank Balances (${settings.fy_label})`}
            </h2>

            <div className="inline-flex flex-wrap items-center p-0.5 bg-stone-100 border border-stone-200 rounded-md">
              <button
                type="button"
                onClick={() => setFormMode('owner')}
                className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                  formMode === 'owner'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Owner Capital / Drawings
              </button>
              <button
                type="button"
                onClick={() => setFormMode('transfer')}
                className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                  formMode === 'transfer'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Cash &lt;-&gt; Bank Transfer
              </button>
              <button
                type="button"
                onClick={() => setFormMode('opening')}
                className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                  formMode === 'opening'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Opening Balances
              </button>
            </div>
          </div>

          {formMode === 'owner' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Date (AD)</label>
                <input
                  type="date"
                  required
                  min={settings.fy_start_date}
                  max={settings.fy_end_date}
                  value={ownerDate}
                  onChange={(e) => setOwnerDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Type</label>
                <select
                  value={ownerType}
                  onChange={(e) =>
                    setOwnerType(e.target.value as 'Owner Capital In' | 'Owner Drawings Out')
                  }
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  <option value="Owner Capital In">Owner Capital In</option>
                  <option value="Owner Drawings Out">Owner Drawings Out</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Payment Account
                </label>
                <select
                  value={ownerAccount}
                  onChange={(e) => setOwnerAccount(e.target.value as CashBankAccount)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank">Bank</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  placeholder="25000"
                  value={ownerAmount}
                  onChange={(e) => setOwnerAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Partner investment / personal withdrawal"
                  value={ownerNotes}
                  onChange={(e) => setOwnerNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
            </div>
          )}

          {formMode === 'transfer' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Date (AD)</label>
                <input
                  type="date"
                  required
                  min={settings.fy_start_date}
                  max={settings.fy_end_date}
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  From -&gt; To
                </label>
                <select
                  value={transferDirection}
                  onChange={(e) =>
                    setTransferDirection(e.target.value as 'Cash to Bank' | 'Bank to Cash')
                  }
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  <option value="Cash to Bank">From Cash -&gt; To Bank (Deposit)</option>
                  <option value="Bank to Cash">From Bank -&gt; To Cash (Withdrawal)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  placeholder="10000"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Daily bank deposit, counter petty cash"
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
            </div>
          )}

          {formMode === 'opening' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Opening Cash Balance ({currency})
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={openingCashInput}
                  onChange={(e) => setOpeningCashInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Opening Bank Balance ({currency})
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={openingBankInput}
                  onChange={(e) => setOpeningBankInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-stone-100">
            <span className="text-xs text-stone-500">
              {formMode === 'owner'
                ? 'Owner Capital In and Drawings Out update live Cash/Bank balances without changing Business Income, Expenses, or Net Profit.'
                : formMode === 'transfer'
                ? 'Internal transfers move funds between Cash and Bank without affecting Profit, Expenses, or Total Liquid Balance.'
                : `Stored in Google Sheets Settings tab for ${settings.fy_label}.`}
            </span>

            <button
              type="submit"
              disabled={submitting || !status.connected}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              {formMode === 'transfer' ? (
                <ArrowLeftRight className="w-4 h-4" />
              ) : (
                <Plus className="w-4 h-4" />
              )}
              <span>
                {submitting
                  ? 'Saving...'
                  : formMode === 'owner'
                  ? `Save ${ownerType}`
                  : formMode === 'transfer'
                  ? 'Save Transfer'
                  : 'Save Opening Balances'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Automatic Cash vs Bank Movement Breakdown */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-stone-900">
            Automatic Cash &amp; Bank Reconciliation ({settings.fy_label})
          </h2>
          <span className="text-xs text-stone-500">
            Unpaid credit &amp; unpaid course dues excluded until collected
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                <th className="py-2.5 px-5">Movement Component</th>
                <th className="py-2.5 px-4 text-right">Cash</th>
                <th className="py-2.5 px-4 text-right">Bank (QR / Bank / Card)</th>
                <th className="py-2.5 px-5 text-right">Combined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 font-mono tabular-nums">
              <tr>
                <td className="py-2.5 px-5 font-sans text-stone-700">Opening Balance</td>
                <td className="py-2.5 px-4 text-right text-stone-700">
                  {formatCurrency(summary.openingCash, currency)}
                </td>
                <td className="py-2.5 px-4 text-right text-stone-700">
                  {formatCurrency(summary.openingBank, currency)}
                </td>
                <td className="py-2.5 px-5 text-right text-stone-900 font-medium">
                  {formatCurrency(summary.openingCash + summary.openingBank, currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans text-stone-700">
                  + Collected Sales &amp; Credit Payments
                </td>
                <td className="py-2.5 px-4 text-right text-emerald-700">
                  +{formatCurrency(summary.collectedSalesCash, currency)}
                </td>
                <td className="py-2.5 px-4 text-right text-emerald-700">
                  +{formatCurrency(summary.collectedSalesBank, currency)}
                </td>
                <td className="py-2.5 px-5 text-right text-emerald-700 font-medium">
                  +{formatCurrency(summary.collectedSalesCash + summary.collectedSalesBank, currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans text-stone-700">
                  + Collected Course Fees &amp; Installments
                </td>
                <td className="py-2.5 px-4 text-right text-emerald-700">
                  +{formatCurrency(summary.collectedCourseCash, currency)}
                </td>
                <td className="py-2.5 px-4 text-right text-emerald-700">
                  +{formatCurrency(summary.collectedCourseBank, currency)}
                </td>
                <td className="py-2.5 px-5 text-right text-emerald-700 font-medium">
                  +{formatCurrency(summary.collectedCourseCash + summary.collectedCourseBank, currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans text-stone-700">
                  − Purchases, Red Cherry &amp; Operating Expenses
                </td>
                <td className="py-2.5 px-4 text-right text-red-700">
                  -{formatCurrency(summary.expensesCash, currency)}
                </td>
                <td className="py-2.5 px-4 text-right text-red-700">
                  -{formatCurrency(summary.expensesBank, currency)}
                </td>
                <td className="py-2.5 px-5 text-right text-red-700 font-medium">
                  -{formatCurrency(summary.expensesCash + summary.expensesBank, currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans text-stone-700">
                  + Owner Capital In
                </td>
                <td className="py-2.5 px-4 text-right text-emerald-700">
                  +{formatCurrency(summary.ownerCapitalCash, currency)}
                </td>
                <td className="py-2.5 px-4 text-right text-emerald-700">
                  +{formatCurrency(summary.ownerCapitalBank, currency)}
                </td>
                <td className="py-2.5 px-5 text-right text-emerald-700 font-medium">
                  +{formatCurrency(summary.totalOwnerCapitalIn, currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans text-stone-700">
                  − Owner Drawings Out
                </td>
                <td className="py-2.5 px-4 text-right text-red-700">
                  -{formatCurrency(summary.ownerDrawingsCash, currency)}
                </td>
                <td className="py-2.5 px-4 text-right text-red-700">
                  -{formatCurrency(summary.ownerDrawingsBank, currency)}
                </td>
                <td className="py-2.5 px-5 text-right text-red-700 font-medium">
                  -{formatCurrency(summary.totalOwnerDrawingsOut, currency)}
                </td>
              </tr>
              <tr>
                <td className="py-2.5 px-5 font-sans text-stone-700">
                  Net Cash &lt;-&gt; Bank Transfers
                </td>
                <td className="py-2.5 px-4 text-right text-stone-700">
                  {summary.transfersBankToCash - summary.transfersCashToBank >= 0 ? '+' : ''}
                  {formatCurrency(
                    summary.transfersBankToCash - summary.transfersCashToBank,
                    currency
                  )}
                </td>
                <td className="py-2.5 px-4 text-right text-stone-700">
                  {summary.transfersCashToBank - summary.transfersBankToCash >= 0 ? '+' : ''}
                  {formatCurrency(
                    summary.transfersCashToBank - summary.transfersBankToCash,
                    currency
                  )}
                </td>
                <td className="py-2.5 px-5 text-right text-stone-500">
                  {formatCurrency(0, currency)}
                </td>
              </tr>
              <tr className="bg-stone-50 font-semibold border-t border-stone-200">
                <td className="py-3 px-5 font-sans text-stone-900">Live Closing Balance</td>
                <td className="py-3 px-4 text-right text-stone-900">
                  {formatCurrency(summary.cashInHand, currency)}
                </td>
                <td className="py-3 px-4 text-right text-stone-900">
                  {formatCurrency(summary.bankBalance, currency)}
                </td>
                <td className="py-3 px-5 text-right text-emerald-700">
                  {formatCurrency(summary.totalLiquidBalance, currency)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Owner Capital, Drawings & Internal Transfers History */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <h2 className="text-sm font-semibold text-stone-900">
            Owner Capital, Drawings &amp; Transfer Entries ({filteredEntries.length})
          </h2>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'All' | CashBankEntryType)}
            className="px-3 py-1.5 text-xs border border-stone-300 rounded-md bg-white text-stone-800 self-start sm:self-auto"
          >
            <option value="All">All Entry Types ({fyEntries.length})</option>
            <option value="Owner Capital In">Owner Capital In</option>
            <option value="Owner Drawings Out">Owner Drawings Out</option>
            <option value="Cash to Bank">Cash to Bank</option>
            <option value="Bank to Cash">Bank to Cash</option>
          </select>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Wallet className="w-6 h-6 text-stone-400 mx-auto" />
            <div className="text-sm font-medium text-stone-800">
              No capital, drawings, or transfer entries recorded yet
            </div>
            <p className="text-xs text-stone-500">
              Use the form above to record Owner Capital In, Owner Drawings Out, or Cash &lt;-&gt; Bank transfers.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                  <th className="py-2.5 px-5">Date (AD)</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Account / Direction</th>
                  <th className="py-2.5 px-4">Note</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredEntries.map((entry) => {
                  const directionLabel =
                    entry.entry_type === 'Cash to Bank'
                      ? 'Cash -> Bank'
                      : entry.entry_type === 'Bank to Cash'
                      ? 'Bank -> Cash'
                      : entry.account;

                  const amountColor =
                    entry.entry_type === 'Owner Capital In'
                      ? 'text-emerald-700'
                      : entry.entry_type === 'Owner Drawings Out'
                      ? 'text-red-700'
                      : 'text-stone-800';

                  return (
                    <tr key={entry.id} className="hover:bg-stone-50/70 transition-colors">
                      <td className="py-3 px-5 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                        {formatDateShort(entry.date)}
                      </td>
                      <td className="py-3 px-4 font-medium text-stone-900 whitespace-nowrap">
                        {entry.entry_type}
                      </td>
                      <td className="py-3 px-4 text-stone-600 text-xs whitespace-nowrap">
                        {directionLabel}
                      </td>
                      <td className="py-3 px-4 text-stone-600 text-xs">
                        {entry.notes || '—'}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${amountColor}`}
                      >
                        {entry.entry_type === 'Owner Capital In'
                          ? '+'
                          : entry.entry_type === 'Owner Drawings Out'
                          ? '-'
                          : ''}
                        {formatCurrency(entry.amount, currency)}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {confirmDeleteId === entry.id ? (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleDeleteEntry(entry.id)}
                              disabled={submitting}
                              className="text-xs font-semibold text-red-700 hover:text-red-900"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-xs text-stone-500 hover:text-stone-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(entry.id)}
                            aria-label={`Delete ${entry.entry_type}`}
                            className="p-1 text-stone-400 hover:text-red-700 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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
