import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Download,
  History,
  Phone,
  Search,
  X,
} from 'lucide-react';
import {
  recordCreditPaymentApi,
  recordPartyCreditPaymentApi,
} from '../api.ts';
import type {
  CreditPayment,
  PaymentMethod,
  Transaction,
  WorkspaceData,
} from '../types.ts';
import {
  downloadCsv,
  formatCurrency,
  formatDateShort,
  getTodayIso,
  isWithinDateRange,
} from '../utils/format.ts';

interface CreditDuesViewProps {
  data: WorkspaceData;
  onRefresh: () => Promise<void>;
}

type PartyStatus = 'Due' | 'Partial' | 'Cleared';

interface PartySummary {
  key: string;
  partyName: string;
  phone: string;
  totalBilled: number;
  amountPaid: number;
  remainingDue: number;
  status: PartyStatus;
  invoices: Transaction[];
  payments: CreditPayment[];
}

const PAYMENT_METHODS: PaymentMethod[] = [
  'Cash',
  'QR / eSewa / Khalti',
  'Bank Transfer',
  'Card',
];

function isCoffeeOrGadgetLine(line: string): line is 'Coffee Beans' | 'Gadgets & Machines' {
  return line === 'Coffee Beans' || line === 'Gadgets & Machines';
}

export function CreditDuesView({ data, onRefresh }: CreditDuesViewProps) {
  const { settings, transactions, creditPayments, status } = data;
  const currency = settings.currency || 'NPR';

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'cleared'>('all');
  const [lineFilter, setLineFilter] = useState<'All' | 'Coffee Beans' | 'Gadgets & Machines'>('All');
  const [selectedPartyKey, setSelectedPartyKey] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Payment Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [modalPartyKey, setModalPartyKey] = useState<string>('');
  const [modalPartyName, setModalPartyName] = useState<string>('');
  const [modalTargetTxId, setModalTargetTxId] = useState<string>('ALL_FIFO');
  const [payDate, setPayDate] = useState<string>(() => {
    const today = getTodayIso();
    if (isWithinDateRange(today, settings.fy_start_date, settings.fy_end_date)) {
      return today;
    }
    return settings.fy_start_date || today;
  });
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Cash');
  const [payNotes, setPayNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const retailCreditPaymentTxIds = useMemo(
    () => new Set(creditPayments.map((p) => p.transaction_id)),
    [creditPayments]
  );

  // Only Coffee Beans & Gadgets & Machines credit/party sales
  const creditTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      if (tx.type !== 'Income') return false;
      if (!isCoffeeOrGadgetLine(tx.business_line)) return false;
      if (lineFilter !== 'All' && tx.business_line !== lineFilter) return false;
      const due = tx.due_amount ?? 0;
      const hasParty = Boolean(tx.party_name?.trim());
      const hasCreditPayment = retailCreditPaymentTxIds.has(tx.id);
      return due > 0 || hasParty || hasCreditPayment;
    });
  }, [transactions, lineFilter, retailCreditPaymentTxIds]);

  const parties = useMemo<PartySummary[]>(() => {
    const map = new Map<
      string,
      {
        partyName: string;
        phone: string;
        invoices: Transaction[];
        txIdSet: Set<string>;
      }
    >();

    for (const tx of creditTransactions) {
      const displayName = (tx.party_name || 'Walk-in Credit Customer').trim();
      const key = displayName.toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = {
          partyName: displayName,
          phone: tx.party_phone?.trim() || '',
          invoices: [],
          txIdSet: new Set<string>(),
        };
        map.set(key, entry);
      }
      if (!entry.phone && tx.party_phone?.trim()) {
        entry.phone = tx.party_phone.trim();
      }
      entry.invoices.push(tx);
      entry.txIdSet.add(tx.id);
    }

    const result: PartySummary[] = [];
    for (const [key, entry] of map.entries()) {
      const totalBilled = Number(
        entry.invoices.reduce((sum, tx) => sum + tx.amount, 0).toFixed(2)
      );
      const remainingDue = Number(
        entry.invoices.reduce((sum, tx) => sum + (tx.due_amount ?? 0), 0).toFixed(2)
      );
      const amountPaid = Number(Math.max(0, totalBilled - remainingDue).toFixed(2));
      const partyStatus: PartyStatus =
        remainingDue <= 0 ? 'Cleared' : amountPaid > 0 ? 'Partial' : 'Due';

      const partyPayments = creditPayments.filter((p) => {
        if (lineFilter !== 'All' && p.business_line !== lineFilter) return false;
        return entry.txIdSet.has(p.transaction_id) || p.party_name.trim().toLowerCase() === key;
      });

      result.push({
        key,
        partyName: entry.partyName,
        phone: entry.phone,
        totalBilled,
        amountPaid,
        remainingDue,
        status: partyStatus,
        invoices: entry.invoices,
        payments: partyPayments,
      });
    }

    return result.sort((a, b) => {
      if (a.remainingDue > 0 && b.remainingDue <= 0) return -1;
      if (a.remainingDue <= 0 && b.remainingDue > 0) return 1;
      if (b.remainingDue !== a.remainingDue) return b.remainingDue - a.remainingDue;
      return a.partyName.localeCompare(b.partyName);
    });
  }, [creditTransactions, creditPayments, lineFilter]);

  const filteredParties = useMemo(() => {
    return parties.filter((p) => {
      if (statusFilter === 'open' && p.remainingDue <= 0) return false;
      if (statusFilter === 'cleared' && p.remainingDue > 0) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${p.partyName} ${p.phone}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [parties, statusFilter, searchQuery]);

  const selectedParty = useMemo(() => {
    if (!selectedPartyKey) return filteredParties[0] || null;
    return parties.find((p) => p.key === selectedPartyKey) || filteredParties[0] || null;
  }, [parties, filteredParties, selectedPartyKey]);

  const totalOutstanding = useMemo(
    () => Number(parties.reduce((sum, p) => sum + p.remainingDue, 0).toFixed(2)),
    [parties]
  );
  const openPartiesCount = useMemo(
    () => parties.filter((p) => p.remainingDue > 0).length,
    [parties]
  );
  const totalCreditBilled = useMemo(
    () => Number(parties.reduce((sum, p) => sum + p.totalBilled, 0).toFixed(2)),
    [parties]
  );
  const totalDuesCollectedLater = useMemo(
    () =>
      Number(
        creditPayments
          .filter((p) => lineFilter === 'All' || p.business_line === lineFilter)
          .reduce((sum, p) => sum + p.amount_paid, 0)
          .toFixed(2)
      ),
    [creditPayments, lineFilter]
  );

  const modalParty = parties.find((p) => p.key === modalPartyKey) || null;
  const modalOpenInvoices = useMemo(
    () => (modalParty ? modalParty.invoices.filter((inv) => (inv.due_amount ?? 0) > 0) : []),
    [modalParty]
  );
  const modalSelectedInvoice =
    modalTargetTxId === 'ALL_FIFO'
      ? null
      : modalOpenInvoices.find((inv) => inv.id === modalTargetTxId) || null;
  const modalMaxDue = modalSelectedInvoice
    ? modalSelectedInvoice.due_amount ?? 0
    : modalParty?.remainingDue ?? 0;

  function openReceivePaymentModal(party: PartySummary, targetTx?: Transaction) {
    setFeedback(null);
    setModalPartyKey(party.key);
    setModalPartyName(party.partyName);
    const openInvs = party.invoices.filter((inv) => (inv.due_amount ?? 0) > 0);
    if (targetTx) {
      setModalTargetTxId(targetTx.id);
      setPayAmount(String(targetTx.due_amount ?? 0));
    } else if (openInvs.length === 1) {
      setModalTargetTxId(openInvs[0].id);
      setPayAmount(String(openInvs[0].due_amount ?? 0));
    } else {
      setModalTargetTxId('ALL_FIFO');
      setPayAmount(String(party.remainingDue));
    }

    const today = getTodayIso();
    setPayDate(
      isWithinDateRange(today, settings.fy_start_date, settings.fy_end_date)
        ? today
        : settings.fy_start_date || today
    );
    setPayMethod('Cash');
    setPayNotes('');
    setModalOpen(true);
  }

  async function handleSubmitPayment(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const amount = Number(payAmount) || 0;

    if (!payDate) {
      setFeedback({ type: 'error', text: 'Please select a payment date.' });
      return;
    }
    if (!isWithinDateRange(payDate, settings.fy_start_date, settings.fy_end_date)) {
      setFeedback({
        type: 'error',
        text: `Payment date must fall within ${settings.fy_label} (${settings.fy_start_date} to ${settings.fy_end_date}).`,
      });
      return;
    }
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Amount received must be greater than zero.' });
      return;
    }
    if (amount > modalMaxDue + 0.001) {
      setFeedback({
        type: 'error',
        text: `Amount received cannot exceed remaining due (${formatCurrency(modalMaxDue, currency)}).`,
      });
      return;
    }

    setSubmitting(true);
    try {
      if (modalSelectedInvoice) {
        await recordCreditPaymentApi(modalSelectedInvoice.id, {
          date: payDate,
          amount,
          payment_method: payMethod,
          notes: payNotes.trim(),
        });
      } else {
        await recordPartyCreditPaymentApi({
          party_name: modalPartyName,
          date: payDate,
          amount,
          payment_method: payMethod,
          notes: payNotes.trim(),
        });
      }
      await onRefresh();
      setModalOpen(false);
      setFeedback({
        type: 'success',
        text: `Payment of ${formatCurrency(amount, currency)} from ${modalPartyName} recorded and synced to Google Sheets.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to record credit payment.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleExportCsv() {
    downloadCsv(
      `ouzcoffee-credit-dues-${settings.fy_label.replace(/\s+/g, '_')}.csv`,
      ['Party Name', 'Phone', 'Invoices', 'Total Billed', 'Amount Paid', 'Remaining Due', 'Status'],
      filteredParties.map((p) => [
        p.partyName,
        p.phone,
        p.invoices.length,
        p.totalBilled,
        p.amountPaid,
        p.remainingDue,
        p.status,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            Credit / Dues
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Track party credit receivables and due collections strictly for Coffee Beans and Gadgets &amp; Machines sales.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredParties.length === 0}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export CSV</span>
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

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Total Outstanding Receivable
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              totalOutstanding > 0 ? 'text-amber-700' : 'text-emerald-700'
            }`}
          >
            {formatCurrency(totalOutstanding, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500">
            Coffee Beans &amp; Gadgets/Machines
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Parties with Due</div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
            {openPartiesCount}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            {parties.length} total credit {parties.length === 1 ? 'party' : 'parties'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Total Credit Billed</div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
            {formatCurrency(totalCreditBilled, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            {creditTransactions.length} credit {creditTransactions.length === 1 ? 'sale' : 'sales'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Dues Collected Later</div>
          <div className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatCurrency(totalDuesCollectedLater, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500">
            Synced without double-counting sales
          </div>
        </div>
      </div>

      {/* Party List */}
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search party name or phone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-sm border border-stone-300 rounded-md w-64 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'open' | 'cleared')}
              className="px-3 py-1.5 text-sm border border-stone-300 rounded-md bg-white"
            >
              <option value="all">All Statuses</option>
              <option value="open">Open Dues (Due / Partial)</option>
              <option value="cleared">Cleared Only</option>
            </select>

            <select
              value={lineFilter}
              onChange={(e) =>
                setLineFilter(e.target.value as 'All' | 'Coffee Beans' | 'Gadgets & Machines')
              }
              className="px-3 py-1.5 text-sm border border-stone-300 rounded-md bg-white"
            >
              <option value="All">All Lines (Beans &amp; Gadgets)</option>
              <option value="Coffee Beans">Coffee Beans</option>
              <option value="Gadgets & Machines">Gadgets &amp; Machines</option>
            </select>
          </div>

          <div className="text-xs text-stone-500">
            Click any party row to view their credit invoices and payment history
          </div>
        </div>

        {filteredParties.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <CreditCard className="w-6 h-6 text-stone-400 mx-auto" />
            <div className="text-sm font-medium text-stone-800">
              No credit sales or party dues recorded yet
            </div>
            <p className="text-xs text-stone-500 max-w-md mx-auto">
              When recording a Coffee Beans or Gadgets &amp; Machines sale in Sales &amp; Expenses, select Partial Payment or Full Credit to track dues here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                  <th className="py-2.5 px-5">Party Name</th>
                  <th className="py-2.5 px-4">Phone</th>
                  <th className="py-2.5 px-4 text-right">Invoices</th>
                  <th className="py-2.5 px-4 text-right">Total Billed</th>
                  <th className="py-2.5 px-4 text-right">Amount Paid</th>
                  <th className="py-2.5 px-4 text-right">Remaining Due</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredParties.map((party) => {
                  const isSelected = selectedParty?.key === party.key;
                  const statusClass =
                    party.status === 'Cleared'
                      ? 'text-emerald-700'
                      : party.status === 'Partial'
                      ? 'text-amber-700'
                      : 'text-red-700';

                  return (
                    <tr
                      key={party.key}
                      onClick={() => setSelectedPartyKey(party.key)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-stone-100/80' : 'hover:bg-stone-50/70'
                      }`}
                    >
                      <td className="py-3 px-5 font-medium text-stone-900">
                        {party.partyName}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600 font-mono whitespace-nowrap">
                        {party.phone ? (
                          <span className="inline-flex items-center gap-1">
                            <Phone className="w-3 h-3 text-stone-400" />
                            <span>{party.phone}</span>
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-600">
                        {party.invoices.length}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-900">
                        {formatCurrency(party.totalBilled, currency)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(party.amountPaid, currency)}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                          party.remainingDue > 0 ? 'text-amber-700' : 'text-stone-500'
                        }`}
                      >
                        {formatCurrency(party.remainingDue, currency)}
                      </td>
                      <td className={`py-3 px-4 text-xs font-semibold ${statusClass}`}>
                        {party.status}
                      </td>
                      <td
                        className="py-3 px-5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {party.remainingDue > 0 ? (
                          <button
                            type="button"
                            disabled={!status.connected}
                            onClick={() => openReceivePaymentModal(party)}
                            className="px-3 py-1.5 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap"
                          >
                            Receive Payment
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Settled</span>
                          </span>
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

      {/* Selected Party Detail: Credit Sales & Payment History */}
      {selectedParty && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Party Credit Invoices */}
          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-stone-900">
                  {selectedParty.partyName} — Credit Sales
                </h2>
                <div className="text-xs text-stone-500 mt-0.5 tabular-nums">
                  {selectedParty.phone ? `${selectedParty.phone} · ` : ''}
                  Billed: {formatCurrency(selectedParty.totalBilled, currency)} · Remaining Due:{' '}
                  <span
                    className={`font-mono font-semibold ${
                      selectedParty.remainingDue > 0 ? 'text-amber-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatCurrency(selectedParty.remainingDue, currency)}
                  </span>
                </div>
              </div>
              {selectedParty.remainingDue > 0 && (
                <button
                  type="button"
                  disabled={!status.connected}
                  onClick={() => openReceivePaymentModal(selectedParty)}
                  className="px-3 py-1.5 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  Receive Party Payment
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                    <th className="py-2.5 px-5">Date</th>
                    <th className="py-2.5 px-4">Item / Sale</th>
                    <th className="py-2.5 px-4 text-right">Billed</th>
                    <th className="py-2.5 px-4 text-right">Paid</th>
                    <th className="py-2.5 px-4 text-right">Due</th>
                    <th className="py-2.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {selectedParty.invoices.map((inv) => {
                    const invDue = inv.due_amount ?? 0;
                    const invPaid = inv.paid_amount ?? inv.amount - invDue;
                    const invStatus: PartyStatus =
                      invDue <= 0 ? 'Cleared' : invPaid > 0 ? 'Partial' : 'Due';

                    return (
                      <tr key={inv.id} className="hover:bg-stone-50/70">
                        <td className="py-3 px-5 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                          {formatDateShort(inv.date)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-stone-900">{inv.description}</div>
                          <div className="text-xs text-stone-500">
                            {inv.business_line}
                            {inv.quantity > 1 ? ` · Qty ${inv.quantity}` : ''} ·{' '}
                            <span
                              className={
                                invStatus === 'Cleared'
                                  ? 'text-emerald-700 font-medium'
                                  : invStatus === 'Partial'
                                  ? 'text-amber-700 font-medium'
                                  : 'text-red-700 font-medium'
                              }
                            >
                              {invStatus}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-900 whitespace-nowrap">
                          {formatCurrency(inv.amount, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {formatCurrency(invPaid, currency)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            invDue > 0 ? 'text-amber-700' : 'text-stone-400'
                          }`}
                        >
                          {formatCurrency(invDue, currency)}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          {invDue > 0 ? (
                            <button
                              type="button"
                              disabled={!status.connected}
                              onClick={() => openReceivePaymentModal(selectedParty, inv)}
                              className="text-xs font-medium text-stone-900 underline underline-offset-4 hover:text-stone-700 disabled:opacity-50"
                            >
                              Receive Payment
                            </button>
                          ) : (
                            <span className="text-xs text-emerald-700 font-medium">Cleared</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payment History */}
          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-stone-500" />
                <h2 className="text-sm font-semibold text-stone-900">
                  Due Payment History
                </h2>
              </div>
              <span className="text-xs text-stone-500 font-mono tabular-nums">
                {selectedParty.payments.length} {selectedParty.payments.length === 1 ? 'entry' : 'entries'}
              </span>
            </div>

            {selectedParty.payments.length === 0 ? (
              <div className="p-6 text-center text-xs text-stone-500">
                No follow-up due payments recorded for {selectedParty.partyName} yet.
              </div>
            ) : (
              <div className="divide-y divide-stone-100 max-h-96 overflow-y-auto">
                {selectedParty.payments.map((pmt) => (
                  <div key={pmt.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-stone-900 truncate">
                        {pmt.item_name || pmt.business_line}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5 tabular-nums">
                        <span className="font-mono">{formatDateShort(pmt.date)}</span> ·{' '}
                        {pmt.payment_method}
                        {pmt.notes ? ` · ${pmt.notes}` : ''}
                      </div>
                      <div className="text-xs text-stone-400 mt-0.5 font-mono tabular-nums">
                        Remaining after payment: {formatCurrency(pmt.due_after, currency)}
                      </div>
                    </div>
                    <div className="text-sm font-semibold font-mono tabular-nums text-emerald-700 whitespace-nowrap shrink-0">
                      +{formatCurrency(pmt.amount_paid, currency)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Receive Payment Modal */}
      {modalOpen && modalParty && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-lg">
            <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-3">
              <div>
                <h3 className="text-base font-semibold text-stone-900">
                  Receive Credit Payment
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Party: <span className="font-medium text-stone-800">{modalParty.partyName}</span> ·
                  Open Due:{' '}
                  <span className="font-mono font-semibold text-amber-700 tabular-nums">
                    {formatCurrency(modalMaxDue, currency)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
                className="p-1 text-stone-400 hover:text-stone-700 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitPayment} className="space-y-4">
              {modalOpenInvoices.length > 1 && (
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Apply Payment To
                  </label>
                  <select
                    value={modalTargetTxId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setModalTargetTxId(nextId);
                      if (nextId === 'ALL_FIFO') {
                        setPayAmount(String(modalParty.remainingDue));
                      } else {
                        const found = modalOpenInvoices.find((inv) => inv.id === nextId);
                        if (found) setPayAmount(String(found.due_amount ?? 0));
                      }
                    }}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    <option value="ALL_FIFO">
                      All Open Invoices (Oldest First) · {formatCurrency(modalParty.remainingDue, currency)}
                    </option>
                    {modalOpenInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {formatDateShort(inv.date)} · {inv.description} (Due:{' '}
                        {formatCurrency(inv.due_amount ?? 0, currency)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Payment Date (AD)
                  </label>
                  <input
                    type="date"
                    required
                    min={settings.fy_start_date}
                    max={settings.fy_end_date}
                    value={payDate}
                    onChange={(e) => setPayDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-medium text-stone-700">
                      Amount Received ({currency})
                    </label>
                    <button
                      type="button"
                      onClick={() => setPayAmount(String(modalMaxDue))}
                      className="text-xs text-stone-600 hover:text-stone-900 underline underline-offset-2"
                    >
                      Full Due
                    </button>
                  </div>
                  <input
                    type="number"
                    min="0.01"
                    max={modalMaxDue}
                    step="any"
                    required
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Payment Method
                </label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Note (optional)
                </label>
                <input
                  type="text"
                  placeholder="Receipt number or collection note"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div className="text-xs text-stone-500">
                Active FY window:{' '}
                <span className="font-mono tabular-nums">
                  {formatDateShort(settings.fy_start_date)} – {formatDateShort(settings.fy_end_date)}
                </span>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3.5 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Save Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
