import React, { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  createTransactionApi,
  deleteTransactionApi,
  updateTransactionApi,
} from '../api.ts';
import type {
  BusinessLine,
  CreditStatus,
  PaymentMethod,
  Transaction,
  UserRole,
  WorkspaceData,
} from '../types.ts';
import {
  downloadCsv,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getFyMonths,
  getTodayIso,
} from '../utils/format.ts';
import type { SalesQuickMode } from './DashboardView.tsx';

interface SalesExpensesViewProps {
  data: WorkspaceData;
  userRole?: UserRole;
  initialMode?: SalesQuickMode;
  onRefresh: () => Promise<void>;
}

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'QR / eSewa / Khalti', 'Bank Transfer', 'Card'];
const GENERAL_EXPENSE_CATEGORIES = [
  'Red Cherry Expenses',
  'Staff Salary / Payroll',
  'Rent',
  'Utilities',
  'Inventory / Stock Purchases',
  'Misc',
];
const INSTITUTE_EXPENSE_CATEGORIES = [
  'Training Milk & Beans',
  'Trainer / Instructor Pay',
  'Certificates & Manuals',
  'Inventory / Stock Purchases',
  'Rent',
  'Utilities',
  'Misc',
];

export function SalesExpensesView({
  data,
  userRole = 'admin',
  initialMode = 'sale',
  onRefresh,
}: SalesExpensesViewProps) {
  const { settings, inventory, transactions, status } = data;
  const currency = settings.currency || 'NPR';

  const [entryMode, setEntryMode] = useState<SalesQuickMode>(
    userRole === 'staff' ? 'sale' : initialMode
  );
  useEffect(() => {
    setEntryMode(userRole === 'staff' ? 'sale' : initialMode);
  }, [initialMode, userRole]);
  const activeEntryMode: SalesQuickMode = userRole === 'staff' ? 'sale' : entryMode;

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Sale Form State
  const [saleDate, setSaleDate] = useState(getTodayIso());
  const [saleBusinessLine, setSaleBusinessLine] = useState<BusinessLine>('Coffee Beans');
  const [saleItemId, setSaleItemId] = useState('');
  const [saleQuantity, setSaleQuantity] = useState('1');
  const [saleUnitPrice, setSaleUnitPrice] = useState('');
  const [saleDescription, setSaleDescription] = useState('');
  const [saleMethod, setSaleMethod] = useState<PaymentMethod>('Cash');
  const [salePaymentMode, setSalePaymentMode] = useState<'full' | 'partial' | 'credit'>('full');
  const [salePaidNow, setSalePaidNow] = useState('');
  const [salePartyName, setSalePartyName] = useState('');
  const [salePartyPhone, setSalePartyPhone] = useState('');
  const [saleNotes, setSaleNotes] = useState('');

  // Expense Form State
  const [expDate, setExpDate] = useState(getTodayIso());
  const [expCategory, setExpCategory] = useState('Rent');
  const [expBusinessLine, setExpBusinessLine] = useState<BusinessLine>('General Operations');
  const [expItemId, setExpItemId] = useState('');
  const [expQuantity, setExpQuantity] = useState('1');
  const [expUnitPrice, setExpUnitPrice] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expDescription, setExpDescription] = useState('');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('Cash');
  const [expNotes, setExpNotes] = useState('');

  // Ledger Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'All' | 'Income' | 'Expense'>('All');
  const [lineFilter, setLineFilter] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [monthFilter, setMonthFilter] = useState<string>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Edit Transaction Modal State (Admin)
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editMethod, setEditMethod] = useState<PaymentMethod>('Cash');
  const [editPartyName, setEditPartyName] = useState('');
  const [editPaidAmount, setEditPaidAmount] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const availableCategories = Array.from(
    new Set([
      'Red Cherry Expenses',
      ...GENERAL_EXPENSE_CATEGORIES,
      ...transactions.map((tx) => tx.category).filter(Boolean),
    ])
  );

  const fyMonths = getFyMonths(settings.fy_start_date, settings.fy_end_date);

  const matchingSaleItems = inventory.filter((item) => {
    if (saleBusinessLine === 'Coffee Beans') return item.category === 'Coffee Beans';
    if (saleBusinessLine === 'Gadgets & Machines') return item.category === 'Gadgets & Machines';
    return true;
  });

  const selectedSaleItem = inventory.find((i) => i.id === saleItemId);
  const computedSaleTotal =
    (Number(saleQuantity) || 0) * (Number(saleUnitPrice) || 0);
  const totalSaleAmount = saleItemId ? computedSaleTotal : Number(saleUnitPrice) || 0;
  const isCreditEligibleSale =
    saleBusinessLine === 'Coffee Beans' || saleBusinessLine === 'Gadgets & Machines';

  const effectivePaidNow = !isCreditEligibleSale || salePaymentMode === 'full'
    ? totalSaleAmount
    : salePaymentMode === 'credit'
    ? 0
    : Math.max(0, Number(salePaidNow) || 0);
  const computedRemainingDue = Math.max(
    0,
    Number((totalSaleAmount - effectivePaidNow).toFixed(2))
  );

  // Known parties from past Coffee Beans / Gadgets & Machines sales for quick autocomplete
  const knownPartyPhoneMap = new Map<string, string>();
  for (const tx of transactions) {
    if (
      tx.type === 'Income' &&
      (tx.business_line === 'Coffee Beans' || tx.business_line === 'Gadgets & Machines') &&
      tx.party_name
    ) {
      if (!knownPartyPhoneMap.has(tx.party_name) && tx.party_phone) {
        knownPartyPhoneMap.set(tx.party_name, tx.party_phone);
      } else if (!knownPartyPhoneMap.has(tx.party_name)) {
        knownPartyPhoneMap.set(tx.party_name, '');
      }
    }
  }
  const knownParties = Array.from(knownPartyPhoneMap.keys()).sort((a, b) => a.localeCompare(b));

  const selectedExpItem = inventory.find((i) => i.id === expItemId);

  function handleSelectSaleItem(id: string) {
    setSaleItemId(id);
    const found = inventory.find((i) => i.id === id);
    if (found) {
      setSaleUnitPrice(String(found.selling_price));
      setSaleDescription(`${found.item_name} (${found.unit_size})`);
    } else {
      setSaleUnitPrice('');
    }
  }

  function handleSelectExpItem(id: string) {
    setExpItemId(id);
    const found = inventory.find((i) => i.id === id);
    if (found) {
      setExpUnitPrice(String(found.purchase_price));
      const qty = Number(expQuantity) || 1;
      setExpAmount(String(found.purchase_price * qty));
      setExpDescription(`Restock: ${found.item_name}`);
      if (found.category === 'Coffee Beans') setExpBusinessLine('Coffee Beans');
      else if (found.category === 'Gadgets & Machines') setExpBusinessLine('Gadgets & Machines');
      else setExpBusinessLine('Barista Institute');
    }
  }

  async function handleSaveSale(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const qty = Number(saleQuantity) || 1;
    const price = Number(saleUnitPrice) || 0;
    const total = saleItemId ? qty * price : price;

    if (total <= 0) {
      setFeedback({ type: 'error', text: 'Please enter a valid sale price greater than zero.' });
      return;
    }

    let paidAmount = total;
    let dueAmount = 0;
    let paymentStatus: CreditStatus = 'Paid';

    if (isCreditEligibleSale) {
      if (salePaymentMode === 'credit') {
        paidAmount = 0;
      } else if (salePaymentMode === 'partial') {
        paidAmount = Number(salePaidNow);
        if (!Number.isFinite(paidAmount) || paidAmount < 0 || paidAmount > total) {
          setFeedback({
            type: 'error',
            text: 'Amount paid now must be between 0 and the total sale amount.',
          });
          return;
        }
      }
      dueAmount = Math.max(0, Number((total - paidAmount).toFixed(2)));
      paymentStatus = dueAmount === 0 ? 'Paid' : paidAmount > 0 ? 'Partial' : 'Due';

      if (dueAmount > 0 && !salePartyName.trim()) {
        setFeedback({
          type: 'error',
          text: 'Please enter a Party / Customer Name when there is a remaining due.',
        });
        return;
      }
    }

    setSubmitting(true);
    try {
      const category =
        saleBusinessLine === 'Coffee Beans'
          ? 'Bean Sale'
          : saleBusinessLine === 'Gadgets & Machines'
          ? 'Gadget Sale'
          : 'Course Fee';

      await createTransactionApi({
        date: saleDate,
        type: 'Income',
        business_line: saleBusinessLine,
        category,
        description: saleDescription.trim() || `${saleBusinessLine} Sale`,
        item_id: saleItemId || undefined,
        quantity: saleItemId ? qty : 1,
        unit_price: price,
        amount: total,
        payment_method: saleMethod,
        notes: saleNotes.trim(),
        ...(isCreditEligibleSale
          ? {
              party_name: salePartyName.trim(),
              party_phone: salePartyPhone.trim(),
              payment_status: paymentStatus,
              paid_amount: paidAmount,
              due_amount: dueAmount,
              fy_label: settings.fy_label,
            }
          : {}),
      });
      await onRefresh();
      setSaleItemId('');
      setSaleQuantity('1');
      setSaleUnitPrice('');
      setSaleDescription('');
      setSalePaymentMode('full');
      setSalePaidNow('');
      setSalePartyName('');
      setSalePartyPhone('');
      setSaleNotes('');
      setFeedback({
        type: 'success',
        text:
          dueAmount > 0
            ? 'Credit sale recorded, stock updated, and party due saved to Google Sheets.'
            : 'Sale recorded and saved to Google Sheets.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save sale.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const amount = Number(expAmount) || 0;
    if (amount <= 0) {
      setFeedback({ type: 'error', text: 'Expense amount must be greater than zero.' });
      return;
    }

    setSubmitting(true);
    try {
      await createTransactionApi({
        date: expDate,
        type: 'Expense',
        business_line: expBusinessLine,
        category: expCategory,
        description: expDescription.trim() || expCategory,
        item_id:
          expCategory === 'Inventory / Stock Purchases' && expItemId ? expItemId : undefined,
        quantity:
          expCategory === 'Inventory / Stock Purchases' && expItemId
            ? Number(expQuantity) || 1
            : 1,
        unit_price: Number(expUnitPrice) || amount,
        amount,
        payment_method: expMethod,
        notes: expNotes.trim(),
      });
      await onRefresh();
      setExpItemId('');
      setExpQuantity('1');
      setExpUnitPrice('');
      setExpAmount('');
      setExpDescription('');
      setExpNotes('');
      setFeedback({ type: 'success', text: 'Expense recorded and saved to Google Sheets.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save expense.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function openEditTxModal(tx: Transaction) {
    setEditingTx(tx);
    setEditDate(tx.date);
    setEditCategory(tx.category);
    setEditDescription(tx.description);
    setEditAmount(String(tx.amount));
    setEditMethod(
      PAYMENT_METHODS.includes(tx.payment_method as PaymentMethod)
        ? (tx.payment_method as PaymentMethod)
        : 'Cash'
    );
    setEditPartyName(tx.party_name || '');
    setEditPaidAmount(String(tx.paid_amount ?? tx.amount));
    setEditNotes(tx.notes || '');
  }

  async function handleSaveEditTx(e: React.FormEvent) {
    e.preventDefault();
    if (!editingTx) return;
    setFeedback(null);
    const total = Number(editAmount) || 0;
    if (total <= 0) {
      setFeedback({ type: 'error', text: 'Amount must be greater than zero.' });
      return;
    }
    const isCreditLine =
      editingTx.type === 'Income' &&
      (editingTx.business_line === 'Coffee Beans' || editingTx.business_line === 'Gadgets & Machines');
    const paid = isCreditLine
      ? Math.min(total, Math.max(0, Number(editPaidAmount) || 0))
      : total;
    const due = isCreditLine ? Math.max(0, Number((total - paid).toFixed(2))) : 0;
    const creditStatus: CreditStatus =
      due === 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Due';

    setSubmitting(true);
    try {
      await updateTransactionApi(editingTx.id, {
        date: editDate,
        type: editingTx.type,
        business_line: editingTx.business_line,
        category: editCategory.trim() || editingTx.category,
        description: editDescription.trim() || editingTx.description,
        item_id: editingTx.item_id || undefined,
        quantity: editingTx.quantity || 1,
        unit_price: editingTx.quantity > 0 ? Number((total / editingTx.quantity).toFixed(2)) : total,
        amount: total,
        student_name: editingTx.student_name || undefined,
        course_name: editingTx.course_name || undefined,
        payment_method: editMethod,
        notes: editNotes.trim(),
        ...(isCreditLine
          ? {
              party_name: editPartyName.trim(),
              party_phone: editingTx.party_phone || '',
              payment_status: creditStatus,
              paid_amount: paid,
              due_amount: due,
              fy_label: settings.fy_label,
            }
          : {}),
      });
      setEditingTx(null);
      await onRefresh();
      setFeedback({ type: 'success', text: 'Transaction updated and saved to Google Sheets.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update transaction.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteTransaction(id: string) {
    setFeedback(null);
    try {
      await deleteTransactionApi(id);
      setConfirmDeleteId(null);
      await onRefresh();
      setFeedback({ type: 'success', text: 'Transaction deleted from Google Sheets.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete transaction.',
      });
    }
  }

  const filteredTransactions = transactions.filter((tx) => {
    if (typeFilter !== 'All' && tx.type !== typeFilter) return false;
    if (lineFilter !== 'All' && tx.business_line !== lineFilter) return false;
    if (categoryFilter !== 'All' && tx.category !== categoryFilter) return false;
    if (monthFilter !== 'All' && !tx.date.startsWith(monthFilter)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${tx.description} ${tx.category} ${tx.business_line} ${tx.student_name} ${tx.party_name || ''} ${tx.item_name} ${tx.notes}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  function handleExportCsv() {
    downloadCsv(
      `ouzcoffee-transactions-${settings.fy_label.replace(/\s+/g, '_')}.csv`,
      ['Date', 'Type', 'Business Line', 'Category', 'Description', 'Qty', 'Amount', 'Method', 'Notes'],
      filteredTransactions.map((tx) => [
        tx.date,
        tx.type,
        tx.business_line,
        tx.category,
        tx.description,
        tx.quantity,
        tx.amount,
        tx.payment_method,
        tx.notes,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            {userRole === 'staff' ? 'Sales / Sale Entry' : 'Sales & Expenses'}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            {userRole === 'staff'
              ? 'Record product & coffee sales directly to your active Google Sheet.'
              : 'Every entry saves directly to your active Google Sheet. Manage student course fees in the Course Fees tab.'}
          </p>
        </div>

        {/* Mode Switcher */}
        {userRole === 'admin' && (
          <div className="inline-flex items-center p-1 bg-stone-200/70 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setEntryMode('sale')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeEntryMode === 'sale'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Record Sale
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('expense')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeEntryMode === 'expense'
                  ? 'bg-white text-stone-900 shadow-xs'
                  : 'text-stone-600 hover:text-stone-900'
              }`}
            >
              Record Expense
            </button>
          </div>
        )}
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

      {/* Entry Form Panel */}
      <div className="bg-white border border-stone-200 rounded-lg p-5">
        {activeEntryMode === 'sale' && (
          <form onSubmit={handleSaveSale} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-stone-900">New Sale Entry</h2>
              <span className="text-xs text-stone-500">
                Select an inventory item to deduct stock automatically
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Business Line
                </label>
                <select
                  value={saleBusinessLine}
                  onChange={(e) => {
                    const nextLine = e.target.value as BusinessLine;
                    setSaleBusinessLine(nextLine);
                    setSaleItemId('');
                    if (nextLine !== 'Coffee Beans' && nextLine !== 'Gadgets & Machines') {
                      setSalePaymentMode('full');
                      setSalePaidNow('');
                      setSalePartyName('');
                      setSalePartyPhone('');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                >
                  <option value="Coffee Beans">Coffee Beans</option>
                  <option value="Gadgets & Machines">Gadgets &amp; Machines</option>
                  <option value="Barista Institute">Barista Institute</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Inventory Item (optional)
                </label>
                <select
                  value={saleItemId}
                  onChange={(e) => handleSelectSaleItem(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                >
                  <option value="">-- Custom / Non-stock sale --</option>
                  {matchingSaleItems.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.item_name} ({item.unit_size}) · Stock: {item.current_stock} · {formatCurrency(item.selling_price, currency)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Ethiopian Yirgacheffe 250g x 2"
                  value={saleDescription}
                  onChange={(e) => setSaleDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                />
              </div>

              {saleItemId ? (
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Quantity{' '}
                    {selectedSaleItem ? `(max ${selectedSaleItem.current_stock})` : ''}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={saleQuantity}
                    onChange={(e) => setSaleQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                  />
                </div>
              ) : null}

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  {saleItemId ? `Unit Price (${currency})` : `Total Amount (${currency})`}
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  placeholder="0"
                  value={saleUnitPrice}
                  onChange={(e) => setSaleUnitPrice(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Payment Method
                </label>
                <select
                  value={saleMethod}
                  onChange={(e) => setSaleMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className={saleItemId ? 'sm:col-span-2 lg:col-span-3' : 'sm:col-span-2 lg:col-span-3'}>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  placeholder="Customer name, roast batch, or receipt note"
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                />
              </div>
            </div>

            {isCreditEligibleSale && (
              <div className="pt-3 border-t border-stone-100 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-medium text-stone-700">Payment Terms</div>
                    <div className="text-xs text-stone-500">
                      Choose Full Paid, Partial Payment, or Full Credit for this Coffee Beans / Gadgets &amp; Machines sale.
                    </div>
                  </div>
                  <div className="inline-flex flex-wrap items-center p-0.5 bg-stone-100 border border-stone-200 rounded-md">
                    {(
                      [
                        { id: 'full', label: 'Full Paid' },
                        { id: 'partial', label: 'Partial Payment / Credit' },
                        { id: 'credit', label: 'Full Credit / Due' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSalePaymentMode(opt.id);
                          if (opt.id === 'full' || opt.id === 'credit') {
                            setSalePaidNow('');
                          }
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-sm whitespace-nowrap transition-colors ${
                          salePaymentMode === opt.id
                            ? 'bg-white text-stone-900 shadow-xs'
                            : 'text-stone-600 hover:text-stone-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {salePaymentMode !== 'full' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 bg-stone-50 border border-stone-200 rounded-md p-3.5">
                    {salePaymentMode === 'partial' && (
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Amount Paid Now ({currency})
                        </label>
                        <input
                          type="number"
                          min="0"
                          max={totalSaleAmount > 0 ? totalSaleAmount : undefined}
                          step="any"
                          required
                          placeholder="0"
                          value={salePaidNow}
                          onChange={(e) => setSalePaidNow(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Party / Customer Name {computedRemainingDue > 0 ? '*' : ''}
                      </label>
                      <input
                        type="text"
                        list="ouz-credit-parties"
                        required={computedRemainingDue > 0}
                        placeholder="e.g. Himalayan Cafe"
                        value={salePartyName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSalePartyName(val);
                          const matchedPhone = knownPartyPhoneMap.get(val);
                          if (matchedPhone && !salePartyPhone) {
                            setSalePartyPhone(matchedPhone);
                          }
                        }}
                        className="w-full px-3 py-2 text-sm bg-white border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                      />
                      <datalist id="ouz-credit-parties">
                        {knownParties.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-700 mb-1">
                        Phone (optional)
                      </label>
                      <input
                        type="text"
                        placeholder="98XXXXXXXX"
                        value={salePartyPhone}
                        onChange={(e) => setSalePartyPhone(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-white border border-stone-300 rounded-md focus:outline-none focus:ring-2 focus:ring-stone-900/10"
                      />
                    </div>

                    <div className="flex flex-col justify-center">
                      <div className="text-xs text-stone-500">Remaining Due</div>
                      <div
                        className={`text-base font-semibold font-mono tabular-nums ${
                          computedRemainingDue > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatCurrency(computedRemainingDue, currency)}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-stone-100">
              <div className="text-sm text-stone-700 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  Total Sale:{' '}
                  <span className="font-semibold font-mono tabular-nums text-stone-900">
                    {formatCurrency(totalSaleAmount, currency)}
                  </span>
                </span>
                {isCreditEligibleSale && salePaymentMode !== 'full' && (
                  <>
                    <span className="text-stone-300">·</span>
                    <span>
                      Paid:{' '}
                      <span className="font-semibold font-mono tabular-nums text-emerald-700">
                        {formatCurrency(effectivePaidNow, currency)}
                      </span>
                    </span>
                    <span className="text-stone-300">·</span>
                    <span>
                      Due:{' '}
                      <span className="font-semibold font-mono tabular-nums text-amber-700">
                        {formatCurrency(computedRemainingDue, currency)}
                      </span>
                    </span>
                  </>
                )}
              </div>
              <button
                type="submit"
                disabled={submitting || !status.connected}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{submitting ? 'Saving...' : 'Save Sale'}</span>
              </button>
            </div>
          </form>
        )}

        {activeEntryMode === 'expense' && userRole === 'admin' && (
          <form onSubmit={handleSaveExpense} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-stone-900">New Expense Entry</h2>
              <div className="inline-flex flex-wrap items-center p-0.5 bg-stone-100 border border-stone-200 rounded-md">
                {(
                  [
                    'General Operations',
                    'Barista Institute',
                    'Coffee Beans',
                    'Gadgets & Machines',
                  ] as const
                ).map((area) => (
                  <button
                    key={area}
                    type="button"
                    onClick={() => {
                      setExpBusinessLine(area);
                      if (area === 'Barista Institute') {
                        setExpCategory('Training Milk & Beans');
                        setExpItemId('');
                      } else if (INSTITUTE_EXPENSE_CATEGORIES.slice(0, 3).includes(expCategory)) {
                        setExpCategory('Inventory / Stock Purchases');
                      }
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-sm whitespace-nowrap transition-colors ${
                      expBusinessLine === area
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {area === 'General Operations' ? 'General' : area}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Expense Type
                </label>
                <select
                  value={expCategory}
                  onChange={(e) => {
                    setExpCategory(e.target.value);
                    if (e.target.value !== 'Inventory / Stock Purchases') setExpItemId('');
                  }}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {(expBusinessLine === 'Barista Institute'
                    ? INSTITUTE_EXPENSE_CATEGORIES
                    : GENERAL_EXPENSE_CATEGORIES
                  ).map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Business Area
                </label>
                <select
                  value={expBusinessLine}
                  onChange={(e) => {
                    const next = e.target.value as BusinessLine;
                    setExpBusinessLine(next);
                    if (next === 'Barista Institute') {
                      setExpCategory('Training Milk & Beans');
                      setExpItemId('');
                    } else if (INSTITUTE_EXPENSE_CATEGORIES.slice(0, 3).includes(expCategory)) {
                      setExpCategory('Rent');
                    }
                  }}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  <option value="General Operations">General Operations</option>
                  <option value="Barista Institute">Barista Institute</option>
                  <option value="Coffee Beans">Coffee Beans</option>
                  <option value="Gadgets & Machines">Gadgets &amp; Machines</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Payment Method
                </label>
                <select
                  value={expMethod}
                  onChange={(e) => setExpMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              {expCategory === 'Inventory / Stock Purchases' && (
                <>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Inventory Item to Restock (tip: use Purchases tab for full supplier &amp; expiry tracking)
                    </label>
                    <select
                      value={expItemId}
                      onChange={(e) => handleSelectExpItem(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                    >
                      <option value="">-- General stock purchase (no SKU link) --</option>
                      {inventory.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.item_name} ({item.unit_size}) · Current: {item.current_stock}
                        </option>
                      ))}
                    </select>
                  </div>

                  {expItemId && (
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Quantity Purchased
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        required
                        value={expQuantity}
                        onChange={(e) => {
                          setExpQuantity(e.target.value);
                          const qty = Number(e.target.value) || 0;
                          const up = Number(expUnitPrice) || 0;
                          if (up > 0) setExpAmount(String(qty * up));
                        }}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                      />
                    </div>
                  )}

                  {expItemId && (
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Unit Purchase Price ({currency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={expUnitPrice}
                        onChange={(e) => {
                          setExpUnitPrice(e.target.value);
                          const qty = Number(expQuantity) || 1;
                          const up = Number(e.target.value) || 0;
                          setExpAmount(String(qty * up));
                        }}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                      />
                    </div>
                  )}
                </>
              )}

              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  required
                  placeholder={
                    expBusinessLine === 'Barista Institute'
                      ? 'e.g. Training milk & practice beans, Trainer pay, Certificates'
                      : 'e.g. Monthly shop rent, Electricity bill, Green beans batch'
                  }
                  value={expDescription}
                  onChange={(e) => setExpDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Total Expense ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  placeholder="0"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  placeholder="Vendor or bill reference"
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
            </div>

            {selectedExpItem && (
              <div className="text-xs text-stone-600">
                Stock for <span className="font-medium">{selectedExpItem.item_name}</span> will increase from{' '}
                <span className="font-mono">{selectedExpItem.current_stock}</span> to{' '}
                <span className="font-mono font-medium">
                  {selectedExpItem.current_stock + (Number(expQuantity) || 0)}
                </span>
                .
              </div>
            )}

            <div className="pt-2 flex items-center justify-end border-t border-stone-100">
              <button
                type="submit"
                disabled={submitting || !status.connected}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowDownRight className="w-4 h-4" />
                <span>{submitting ? 'Saving...' : 'Save Expense'}</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Transactions Ledger (Admin Only) */}
      {userRole === 'admin' && (
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search description, student, item..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 text-sm border border-stone-300 rounded-md w-60 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'All' | 'Income' | 'Expense')}
              className="px-3 py-1.5 text-sm border border-stone-300 rounded-md bg-white"
            >
              <option value="All">All Types</option>
              <option value="Income">Income Only</option>
              <option value="Expense">Expenses Only</option>
            </select>

            <select
              value={lineFilter}
              onChange={(e) => setLineFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-stone-300 rounded-md bg-white"
            >
              <option value="All">All Business Lines</option>
              <option value="Barista Institute">Barista Institute</option>
              <option value="Coffee Beans">Coffee Beans</option>
              <option value="Gadgets & Machines">Gadgets &amp; Machines</option>
              <option value="General Operations">General Operations</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-stone-300 rounded-md bg-white"
            >
              <option value="All">All Categories</option>
              {availableCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-3 py-1.5 text-sm border border-stone-300 rounded-md bg-white"
            >
              <option value="All">All Months</option>
              {fyMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredTransactions.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No matching transactions found.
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
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredTransactions.map((tx) => {
                  const hasDue = tx.type === 'Income' && (tx.due_amount ?? 0) > 0;
                  const paidAmt = tx.paid_amount ?? tx.amount;
                  return (
                    <tr key={tx.id} className="hover:bg-stone-50/70">
                      <td className="py-3 px-5 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                        {formatDateShort(tx.date)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2 font-medium text-stone-900">
                          {tx.type === 'Income' ? (
                            <ArrowUpRight className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                          ) : (
                            <ArrowDownRight className="w-3.5 h-3.5 text-red-700 shrink-0" />
                          )}
                          <span>{tx.description}</span>
                        </div>
                        {(tx.notes || tx.quantity > 1 || tx.party_name || hasDue || tx.created_by || tx.last_edited_by) && (
                          <div className="text-xs text-stone-500 pl-5 space-y-0.5">
                            {(tx.notes || tx.quantity > 1 || tx.party_name || hasDue) && (
                              <div>
                                {tx.quantity > 1 ? `Qty ${tx.quantity}` : ''}
                                {tx.quantity > 1 && tx.party_name ? ' · ' : ''}
                                {tx.party_name ? `Party: ${tx.party_name}` : ''}
                                {hasDue
                                  ? `${tx.quantity > 1 || tx.party_name ? ' · ' : ''}${
                                      tx.payment_status === 'Due' ? 'Full Credit' : 'Partial Credit'
                                    }`
                                  : ''}
                                {(tx.quantity > 1 || tx.party_name || hasDue) && tx.notes
                                  ? ' · '
                                  : ''}
                                {tx.notes}
                              </div>
                            )}
                            {(tx.created_by || tx.last_edited_by) && (
                              <div className="text-[11px] text-stone-400">
                                {tx.created_by ? `By ${tx.created_by}` : ''}
                                {tx.created_by && tx.last_edited_by ? ' · ' : ''}
                                {tx.last_edited_by ? `Edited: ${tx.last_edited_by}` : ''}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600">
                        {tx.business_line} · {tx.category}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-500 whitespace-nowrap">
                        {tx.payment_method}
                      </td>
                      <td className="py-3 px-4 text-right font-mono whitespace-nowrap tabular-nums">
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
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                      {tx.notes.startsWith('Ref: PUR-') ? (
                        <span className="text-xs text-stone-400">Synced · Purchases</span>
                      ) : tx.notes.startsWith('Ref: CHY-') ? (
                        <span className="text-xs text-stone-400">Synced · Red Cherry</span>
                      ) : tx.notes.startsWith('Ref: SAL-') ? (
                        <span className="text-xs text-stone-400">Synced · Payroll</span>
                      ) : confirmDeleteId === tx.id ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleDeleteTransaction(tx.id)}
                            className="text-xs font-medium text-red-700 hover:underline"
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
                        <div className="inline-flex items-center gap-1">
                          {!tx.notes.startsWith('Ref: ENR-') && (
                            <button
                              type="button"
                              onClick={() => openEditTxModal(tx)}
                              aria-label="Edit transaction"
                              className="p-1.5 text-stone-400 hover:text-stone-900 rounded transition-colors"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(tx.id)}
                            aria-label="Delete transaction"
                            className="p-1.5 text-stone-400 hover:text-red-700 rounded transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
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
      )}

      {/* Edit Transaction Modal (Admin Only) */}
      {userRole === 'admin' && editingTx && (
        <div className="fixed inset-0 z-50 bg-stone-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                Edit {editingTx.type} Entry
              </h2>
              <button
                type="button"
                onClick={() => setEditingTx(null)}
                className="p-1 text-stone-400 hover:text-stone-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEditTx} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">Date (AD)</label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">Category</label>
                  <input
                    type="text"
                    required
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Description</label>
                <input
                  type="text"
                  required
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Total Amount ({currency})
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={editMethod}
                    onChange={(e) => setEditMethod(e.target.value as PaymentMethod)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {editingTx.type === 'Income' &&
                (editingTx.business_line === 'Coffee Beans' ||
                  editingTx.business_line === 'Gadgets & Machines') && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Party / Customer
                      </label>
                      <input
                        type="text"
                        value={editPartyName}
                        onChange={(e) => setEditPartyName(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Amount Received ({currency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={editPaidAmount}
                        onChange={(e) => setEditPaidAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>
                  </div>
                )}

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Notes</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
