import React, { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Download,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  createEnrollmentApi,
  createTransactionApi,
  deleteTransactionApi,
  recordEnrollmentPaymentApi,
} from '../api.ts';
import type { BusinessLine, PaymentMethod, WorkspaceData } from '../types.ts';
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
  initialMode?: SalesQuickMode;
  onRefresh: () => Promise<void>;
}

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'QR / eSewa / Khalti', 'Bank Transfer', 'Card'];
const GENERAL_EXPENSE_CATEGORIES = ['Inventory Purchase', 'Rent', 'Salaries', 'Utilities', 'Misc'];
const INSTITUTE_EXPENSE_CATEGORIES = [
  'Training Milk & Beans',
  'Trainer / Instructor Pay',
  'Certificates & Manuals',
  'Inventory Purchase',
  'Rent',
  'Utilities',
  'Misc',
];

export function SalesExpensesView({
  data,
  initialMode = 'sale',
  onRefresh,
}: SalesExpensesViewProps) {
  const { settings, inventory, transactions, enrollments, status } = data;
  const currency = settings.currency || 'NPR';

  const [entryMode, setEntryMode] = useState<SalesQuickMode>(initialMode);
  useEffect(() => {
    setEntryMode(initialMode);
  }, [initialMode]);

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
  const [saleNotes, setSaleNotes] = useState('');

  // Enrollment / Student Fee State
  const [enrollSubMode, setEnrollSubMode] = useState<'new' | 'installment'>('new');
  const [enrollDate, setEnrollDate] = useState(getTodayIso());
  const [studentName, setStudentName] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [courseName, setCourseName] = useState('Basic Barista Training');
  const [totalFee, setTotalFee] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [enrollMethod, setEnrollMethod] = useState<PaymentMethod>('Cash');
  const [enrollNotes, setEnrollNotes] = useState('');

  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');
  const [installmentDate, setInstallmentDate] = useState(getTodayIso());
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [installmentMethod, setInstallmentMethod] = useState<PaymentMethod>('Cash');
  const [installmentNotes, setInstallmentNotes] = useState('');

  // Expense Form State
  const [expDate, setExpDate] = useState(getTodayIso());
  const [expCategory, setExpCategory] = useState('Inventory Purchase');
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
  const [monthFilter, setMonthFilter] = useState<string>('All');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fyMonths = getFyMonths(settings.fy_start_date, settings.fy_end_date);

  const matchingSaleItems = inventory.filter((item) => {
    if (saleBusinessLine === 'Coffee Beans') return item.category === 'Coffee Beans';
    if (saleBusinessLine === 'Gadgets & Machines') return item.category === 'Gadgets & Machines';
    return true;
  });

  const selectedSaleItem = inventory.find((i) => i.id === saleItemId);
  const computedSaleTotal =
    (Number(saleQuantity) || 0) * (Number(saleUnitPrice) || 0);

  const selectedExpItem = inventory.find((i) => i.id === expItemId);

  const openEnrollments = enrollments.filter((e) => e.balance_due > 0);
  const selectedEnrollment = enrollments.find((e) => e.id === selectedEnrollmentId);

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
      });
      await onRefresh();
      setSaleItemId('');
      setSaleQuantity('1');
      setSaleUnitPrice('');
      setSaleDescription('');
      setSaleNotes('');
      setFeedback({ type: 'success', text: 'Sale recorded and saved to Google Sheets.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save sale.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEnrollment(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      if (enrollSubMode === 'new') {
        await createEnrollmentApi({
          enrollment_date: enrollDate,
          student_name: studentName.trim(),
          phone: studentPhone.trim(),
          course_name: courseName.trim(),
          total_fee: Number(totalFee) || 0,
          paid_amount: Number(paidAmount) || 0,
          payment_method: enrollMethod,
          notes: enrollNotes.trim(),
        });
        setStudentName('');
        setStudentPhone('');
        setTotalFee('');
        setPaidAmount('');
        setEnrollNotes('');
        setFeedback({ type: 'success', text: 'Student enrollment & fee saved to Google Sheets.' });
      } else {
        if (!selectedEnrollmentId) {
          throw new Error('Please select a student with a pending fee balance.');
        }
        await recordEnrollmentPaymentApi(selectedEnrollmentId, {
          date: installmentDate,
          amount: Number(installmentAmount) || 0,
          payment_method: installmentMethod,
          notes: installmentNotes.trim(),
        });
        setSelectedEnrollmentId('');
        setInstallmentAmount('');
        setInstallmentNotes('');
        setFeedback({ type: 'success', text: 'Fee installment recorded in Google Sheets.' });
      }
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save student fee.',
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
        item_id: expCategory === 'Inventory Purchase' && expItemId ? expItemId : undefined,
        quantity: expCategory === 'Inventory Purchase' && expItemId ? Number(expQuantity) || 1 : 1,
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
    if (monthFilter !== 'All' && !tx.date.startsWith(monthFilter)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${tx.description} ${tx.category} ${tx.business_line} ${tx.student_name} ${tx.item_name} ${tx.notes}`.toLowerCase();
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
            Sales, Course Fees &amp; Expenses
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Every entry saves directly to your active Google Sheet and updates inventory stock automatically.
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="inline-flex items-center p-1 bg-stone-200/70 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setEntryMode('sale')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              entryMode === 'sale'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Record Sale
          </button>
          <button
            type="button"
            onClick={() => setEntryMode('enrollment')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              entryMode === 'enrollment'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Student Fee &amp; Enroll
          </button>
          <button
            type="button"
            onClick={() => setEntryMode('expense')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              entryMode === 'expense'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            Record Expense
          </button>
        </div>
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
        {entryMode === 'sale' && (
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
                    setSaleBusinessLine(e.target.value as BusinessLine);
                    setSaleItemId('');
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

            <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-stone-100">
              <div className="text-sm text-stone-700">
                Total Sale:{' '}
                <span className="font-semibold font-mono tabular-nums text-stone-900">
                  {formatCurrency(
                    saleItemId ? computedSaleTotal : Number(saleUnitPrice) || 0,
                    currency
                  )}
                </span>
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

        {entryMode === 'enrollment' && (
          <form onSubmit={handleSaveEnrollment} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-stone-900">
                Barista Institute — Student Enrollments &amp; Fee Payments
              </h2>
              <div className="inline-flex items-center p-0.5 bg-stone-100 border border-stone-200 rounded-md">
                <button
                  type="button"
                  onClick={() => setEnrollSubMode('new')}
                  className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                    enrollSubMode === 'new'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  New Enrollment
                </button>
                <button
                  type="button"
                  onClick={() => setEnrollSubMode('installment')}
                  className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                    enrollSubMode === 'installment'
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  Pay Remaining Balance ({openEnrollments.length})
                </button>
              </div>
            </div>

            {enrollSubMode === 'new' ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Enrollment Date
                  </label>
                  <input
                    type="date"
                    required
                    value={enrollDate}
                    onChange={(e) => setEnrollDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Student Name
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Full name"
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Phone (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="98XXXXXXXX"
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">Course</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Basic Barista Training"
                    value={courseName}
                    onChange={(e) => setCourseName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Total Course Fee ({currency})
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    placeholder="15000"
                    value={totalFee}
                    onChange={(e) => setTotalFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Paid Today ({currency})
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="5000"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={enrollMethod}
                    onChange={(e) => setEnrollMethod(e.target.value as PaymentMethod)}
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
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Notes (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Batch timing or remarks"
                    value={enrollNotes}
                    onChange={(e) => setEnrollNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Select Student with Balance Due
                  </label>
                  <select
                    required
                    value={selectedEnrollmentId}
                    onChange={(e) => {
                      setSelectedEnrollmentId(e.target.value);
                      const found = enrollments.find((en) => en.id === e.target.value);
                      if (found) setInstallmentAmount(String(found.balance_due));
                    }}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    <option value="">-- Choose student --</option>
                    {openEnrollments.map((en) => (
                      <option key={en.id} value={en.id}>
                        {en.student_name} · {en.course_name} (Due: {formatCurrency(en.balance_due, currency)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    required
                    value={installmentDate}
                    onChange={(e) => setInstallmentDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Amount ({currency})
                    {selectedEnrollment
                      ? ` · Max ${formatCurrency(selectedEnrollment.balance_due, currency)}`
                      : ''}
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="any"
                    required
                    value={installmentAmount}
                    onChange={(e) => setInstallmentAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Payment Method
                  </label>
                  <select
                    value={installmentMethod}
                    onChange={(e) => setInstallmentMethod(e.target.value as PaymentMethod)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Notes (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Installment receipt note"
                    value={installmentNotes}
                    onChange={(e) => setInstallmentNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </div>
            )}

            <div className="pt-2 flex items-center justify-end border-t border-stone-100">
              <button
                type="submit"
                disabled={submitting || !status.connected}
                className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <BookOpen className="w-4 h-4" />
                <span>
                  {submitting
                    ? 'Saving...'
                    : enrollSubMode === 'new'
                    ? 'Save Enrollment'
                    : 'Record Fee Payment'}
                </span>
              </button>
            </div>
          </form>
        )}

        {entryMode === 'expense' && (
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
                        setExpCategory('Inventory Purchase');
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
                    if (e.target.value !== 'Inventory Purchase') setExpItemId('');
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
                      setExpCategory('Inventory Purchase');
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

              {expCategory === 'Inventory Purchase' && (
                <>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Inventory Item to Restock (optional)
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

      {/* Barista Institute Student Balances (visible when there are enrollments) */}
      {enrollments.length > 0 && (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-stone-900">
              Barista Institute Enrollments ({enrollments.length})
            </h2>
            <span className="text-xs text-stone-500 tabular-nums">
              Total Pending:{' '}
              <span className="font-mono font-medium text-stone-900">
                {formatCurrency(
                  enrollments.reduce((s, e) => s + e.balance_due, 0),
                  currency
                )}
              </span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                  <th className="py-2.5 px-5">Date</th>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Course</th>
                  <th className="py-2.5 px-4 text-right">Total Fee</th>
                  <th className="py-2.5 px-4 text-right">Paid</th>
                  <th className="py-2.5 px-4 text-right">Balance Due</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {enrollments.map((en) => (
                  <tr key={en.id} className="hover:bg-stone-50/70">
                    <td className="py-2.5 px-5 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                      {formatDateShort(en.enrollment_date)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-stone-900">{en.student_name}</div>
                      {en.phone && (
                        <div className="text-xs text-stone-500 font-mono">{en.phone}</div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-stone-700">{en.course_name}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-stone-700">
                      {formatCurrency(en.total_fee, currency)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(en.paid_amount, currency)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        en.balance_due > 0 ? 'text-amber-700' : 'text-stone-500'
                      }`}
                    >
                      {en.balance_due > 0 ? formatCurrency(en.balance_due, currency) : 'Paid in full'}
                    </td>
                    <td className="py-2.5 px-5 text-right">
                      {en.balance_due > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setEntryMode('enrollment');
                            setEnrollSubMode('installment');
                            setSelectedEnrollmentId(en.id);
                            setInstallmentAmount(String(en.balance_due));
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="text-xs font-medium text-stone-800 hover:text-stone-950 underline underline-offset-4 whitespace-nowrap"
                        >
                          Collect Fee
                        </button>
                      ) : (
                        <span className="text-xs text-emerald-700">Settled</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Transactions Ledger */}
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
                {filteredTransactions.map((tx) => (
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
                      {(tx.notes || tx.quantity > 1) && (
                        <div className="text-xs text-stone-500 pl-5">
                          {tx.quantity > 1 ? `Qty ${tx.quantity}` : ''}
                          {tx.quantity > 1 && tx.notes ? ' · ' : ''}
                          {tx.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-stone-600">
                      {tx.business_line} · {tx.category}
                    </td>
                    <td className="py-3 px-4 text-xs text-stone-500 whitespace-nowrap">
                      {tx.payment_method}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-medium whitespace-nowrap tabular-nums ${
                        tx.type === 'Income' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {tx.type === 'Income' ? '+' : '-'}
                      {formatCurrency(tx.amount, currency)}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap">
                      {confirmDeleteId === tx.id ? (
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
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(tx.id)}
                          aria-label="Delete transaction"
                          className="p-1.5 text-stone-400 hover:text-red-700 rounded transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
