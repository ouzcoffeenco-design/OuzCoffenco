import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Download,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  createEnrollmentApi,
  createTransactionApi,
  deleteTransactionApi,
  recordEnrollmentPaymentApi,
  updateEnrollmentApi,
} from '../api.ts';
import type { Enrollment, PaymentMethod, UserRole, WorkspaceData } from '../types.ts';
import {
  downloadCsv,
  formatCurrency,
  formatDateShort,
  formatMonthLabel,
  getFyMonths,
  getTodayIso,
  isWithinDateRange,
} from '../utils/format.ts';

interface CourseFeesViewProps {
  data: WorkspaceData;
  userRole?: UserRole;
  onRefresh: () => Promise<void>;
}

type CourseFormMode = 'new' | 'installment' | 'income' | 'expense';

const BATCH_TIMING_PRESETS = [
  '7:00 AM – 9:00 AM',
  '9:00 AM – 11:00 AM',
  '11:00 AM – 1:00 PM',
  '1:00 PM – 2:00 PM',
  '2:00 PM – 4:00 PM',
  '4:00 PM – 6:00 PM',
] as const;

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'QR / eSewa / Khalti', 'Bank Transfer', 'Card'];

const COURSE_INCOME_CATEGORIES = [
  'Workshop / Short Course Fee',
  'Exam / Certificate Fee',
  'Training Kit / Manual Sale',
  'Course Fee',
  'Misc Course Income',
];

const COURSE_EXPENSE_CATEGORIES = [
  'Training Milk & Beans',
  'Trainer / Instructor Pay',
  'Certificates & Manuals',
  'Practice Cups & Syrups',
  'Rent',
  'Utilities',
  'Misc',
];

function getBatchGroupOrder(timing: string): number {
  const idx = BATCH_TIMING_PRESETS.findIndex(
    (preset) => preset.toLowerCase() === timing.trim().toLowerCase()
  );
  if (idx !== -1) return idx;
  if (timing === 'Unassigned / General Batch') return 9999;
  return 500;
}

export function CourseFeesView({ data, userRole = 'admin', onRefresh }: CourseFeesViewProps) {
  const { settings, enrollments, transactions, status } = data;
  const currency = settings.currency || 'NPR';

  const [formMode, setFormMode] = useState<CourseFormMode>('new');
  const activeFormMode: CourseFormMode =
    userRole === 'staff' && (formMode === 'income' || formMode === 'expense') ? 'new' : formMode;
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // New enrollment state
  const [enrollDate, setEnrollDate] = useState(getTodayIso());
  const [studentName, setStudentName] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [courseName, setCourseName] = useState('Basic Barista Training');
  const [batchTimingOption, setBatchTimingOption] = useState<string>('11:00 AM – 1:00 PM');
  const [customBatchTiming, setCustomBatchTiming] = useState('');
  const [totalFee, setTotalFee] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [enrollMethod, setEnrollMethod] = useState<PaymentMethod>('Cash');
  const [enrollNotes, setEnrollNotes] = useState('');

  // Installment state
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState('');
  const [installmentDate, setInstallmentDate] = useState(getTodayIso());
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [installmentMethod, setInstallmentMethod] = useState<PaymentMethod>('Cash');
  const [installmentNotes, setInstallmentNotes] = useState('');

  // Extra Course Income state
  const [incDate, setIncDate] = useState(getTodayIso());
  const [incCategory, setIncCategory] = useState('Workshop / Short Course Fee');
  const [incDescription, setIncDescription] = useState('');
  const [incAmount, setIncAmount] = useState('');
  const [incMethod, setIncMethod] = useState<PaymentMethod>('Cash');
  const [incNotes, setIncNotes] = useState('');

  // Course Running Expense state
  const [expDate, setExpDate] = useState(getTodayIso());
  const [expCategory, setExpCategory] = useState('Training Milk & Beans');
  const [expDescription, setExpDescription] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<PaymentMethod>('Cash');
  const [expNotes, setExpNotes] = useState('');

  // Enrollment list filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Open' | 'Paid'>('All');
  const [batchFilter, setBatchFilter] = useState<string>('All');

  // Course Income & Expenses Ledger filters
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<'All' | 'Income' | 'Expense'>('All');
  const [ledgerMonthFilter, setLedgerMonthFilter] = useState<string>('All');
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);

  // Edit Enrollment Modal State
  const [editingEnrollment, setEditingEnrollment] = useState<Enrollment | null>(null);
  const [editEnrollDate, setEditEnrollDate] = useState('');
  const [editStudentName, setEditStudentName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCourseName, setEditCourseName] = useState('');
  const [editBatchTimingOption, setEditBatchTimingOption] = useState('11:00 AM – 1:00 PM');
  const [editCustomBatchTiming, setEditCustomBatchTiming] = useState('');
  const [editTotalFee, setEditTotalFee] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const fyMonths = useMemo(
    () => getFyMonths(settings.fy_start_date, settings.fy_end_date),
    [settings.fy_start_date, settings.fy_end_date]
  );

  const openEnrollments = useMemo(
    () => enrollments.filter((e) => e.balance_due > 0),
    [enrollments]
  );
  const selectedEnrollment = enrollments.find((e) => e.id === selectedEnrollmentId);

  const fyEnrollments = useMemo(
    () =>
      enrollments.filter((e) =>
        isWithinDateRange(e.enrollment_date, settings.fy_start_date, settings.fy_end_date)
      ),
    [enrollments, settings.fy_start_date, settings.fy_end_date]
  );

  const fyCourseTransactions = useMemo(
    () =>
      transactions.filter(
        (t) =>
          t.business_line === 'Barista Institute' &&
          isWithinDateRange(t.date, settings.fy_start_date, settings.fy_end_date)
      ),
    [transactions, settings.fy_start_date, settings.fy_end_date]
  );

  const summary = useMemo(() => {
    const enrolledCount = fyEnrollments.length;
    const pendingFees = enrollments.reduce((s, e) => s + e.balance_due, 0);
    const courseIncome = fyCourseTransactions
      .filter((t) => t.type === 'Income')
      .reduce((s, t) => s + t.amount, 0);
    const courseExpenses = fyCourseTransactions
      .filter((t) => t.type === 'Expense')
      .reduce((s, t) => s + t.amount, 0);
    const expenseCount = fyCourseTransactions.filter((t) => t.type === 'Expense').length;
    const incomeCount = fyCourseTransactions.filter((t) => t.type === 'Income').length;
    const courseNet = courseIncome - courseExpenses;
    return {
      enrolledCount,
      pendingFees,
      courseIncome,
      courseExpenses,
      courseNet,
      expenseCount,
      incomeCount,
    };
  }, [fyEnrollments, enrollments, fyCourseTransactions]);

  const resolvedBatchTiming =
    batchTimingOption === '__custom__' ? customBatchTiming.trim() : batchTimingOption.trim();

  const nextBatchSerialPreview = useMemo(() => {
    if (!resolvedBatchTiming) return 1;
    const targetKey = resolvedBatchTiming.toLowerCase();
    const maxSerial = enrollments
      .filter((e) => (e.batch_timing || '').trim().toLowerCase() === targetKey)
      .reduce((max, e) => Math.max(max, e.batch_serial || 0), 0);
    return maxSerial + 1;
  }, [enrollments, resolvedBatchTiming]);

  const availableBatchTimings = useMemo(() => {
    const map = new Map<string, string>();
    for (const en of enrollments) {
      const label = (en.batch_timing || 'Unassigned / General Batch').trim();
      const key = label.toLowerCase();
      if (!map.has(key)) {
        map.set(key, label);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const orderDiff = getBatchGroupOrder(a) - getBatchGroupOrder(b);
      if (orderDiff !== 0) return orderDiff;
      return a.localeCompare(b);
    });
  }, [enrollments]);

  const filteredEnrollments = useMemo(() => {
    return enrollments.filter((en) => {
      if (statusFilter === 'Open' && en.balance_due <= 0) return false;
      if (statusFilter === 'Paid' && en.balance_due > 0) return false;
      if (
        batchFilter !== 'All' &&
        (en.batch_timing || 'Unassigned / General Batch').trim().toLowerCase() !==
          batchFilter.trim().toLowerCase()
      ) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${en.student_name} ${en.course_name} ${en.batch_timing} #${en.batch_serial} ${en.phone} ${en.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [enrollments, statusFilter, batchFilter, searchQuery]);

  const groupedEnrollments = useMemo(() => {
    const groups = new Map<string, { timing: string; items: Enrollment[] }>();
    for (const en of filteredEnrollments) {
      const label = (en.batch_timing || 'Unassigned / General Batch').trim();
      const key = label.toLowerCase();
      const existingGroup = groups.get(key);
      if (existingGroup) {
        existingGroup.items.push(en);
      } else {
        groups.set(key, { timing: label, items: [en] });
      }
    }

    return Array.from(groups.values())
      .map((group) => {
        const sortedItems = [...group.items].sort((a, b) => {
          const serialDiff = (a.batch_serial || 0) - (b.batch_serial || 0);
          if (serialDiff !== 0) return serialDiff;
          const dateDiff = a.enrollment_date.localeCompare(b.enrollment_date);
          if (dateDiff !== 0) return dateDiff;
          return a.created_at.localeCompare(b.created_at);
        });
        const totalFeeSum = sortedItems.reduce((s, e) => s + e.total_fee, 0);
        const totalPaidSum = sortedItems.reduce((s, e) => s + e.paid_amount, 0);
        const totalDueSum = sortedItems.reduce((s, e) => s + e.balance_due, 0);
        return {
          timing: group.timing,
          items: sortedItems,
          totalFeeSum,
          totalPaidSum,
          totalDueSum,
        };
      })
      .sort((a, b) => {
        const orderDiff = getBatchGroupOrder(a.timing) - getBatchGroupOrder(b.timing);
        if (orderDiff !== 0) return orderDiff;
        return a.timing.localeCompare(b.timing);
      });
  }, [filteredEnrollments]);

  const filteredCourseLedger = useMemo(() => {
    return fyCourseTransactions.filter((tx) => {
      if (ledgerTypeFilter !== 'All' && tx.type !== ledgerTypeFilter) return false;
      if (ledgerMonthFilter !== 'All' && !tx.date.startsWith(ledgerMonthFilter)) return false;
      return true;
    });
  }, [fyCourseTransactions, ledgerTypeFilter, ledgerMonthFilter]);

  const filteredLedgerTotals = useMemo(() => {
    const inc = filteredCourseLedger
      .filter((t) => t.type === 'Income')
      .reduce((s, t) => s + t.amount, 0);
    const exp = filteredCourseLedger
      .filter((t) => t.type === 'Expense')
      .reduce((s, t) => s + t.amount, 0);
    return { inc, exp, net: inc - exp };
  }, [filteredCourseLedger]);

  function openEditEnrollmentModal(en: Enrollment) {
    setEditingEnrollment(en);
    setEditEnrollDate(en.enrollment_date);
    setEditStudentName(en.student_name);
    setEditPhone(en.phone || '');
    setEditCourseName(en.course_name);
    const matchingPreset = BATCH_TIMING_PRESETS.find(
      (p) => p.toLowerCase() === (en.batch_timing || '').trim().toLowerCase()
    );
    if (matchingPreset) {
      setEditBatchTimingOption(matchingPreset);
      setEditCustomBatchTiming('');
    } else {
      setEditBatchTimingOption('__custom__');
      setEditCustomBatchTiming(en.batch_timing || '');
    }
    setEditTotalFee(String(en.total_fee));
    setEditNotes(en.notes || '');
  }

  async function handleSaveEditEnrollment(e: React.FormEvent) {
    e.preventDefault();
    if (!editingEnrollment) return;
    setFeedback(null);
    const resolvedBatch =
      editBatchTimingOption === '__custom__'
        ? editCustomBatchTiming.trim()
        : editBatchTimingOption.trim();
    if (!resolvedBatch) {
      setFeedback({ type: 'error', text: 'Batch Timing is required.' });
      return;
    }
    setSubmitting(true);
    try {
      const updated = await updateEnrollmentApi(editingEnrollment.id, {
        enrollment_date: editEnrollDate,
        student_name: editStudentName.trim(),
        phone: editPhone.trim(),
        course_name: editCourseName.trim(),
        batch_timing: resolvedBatch,
        total_fee: Number(editTotalFee) || 0,
        notes: editNotes.trim(),
      });
      setEditingEnrollment(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `Updated enrollment for ${updated.student_name} (${updated.batch_timing} · #${updated.batch_serial}).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update enrollment.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      if (activeFormMode === 'new') {
        if (!resolvedBatchTiming) {
          throw new Error('Please choose or enter a Batch Timing for this enrollment.');
        }
        const saved = await createEnrollmentApi({
          enrollment_date: enrollDate,
          student_name: studentName.trim(),
          phone: studentPhone.trim(),
          course_name: courseName.trim(),
          batch_timing: resolvedBatchTiming,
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
        setFeedback({
          type: 'success',
          text: `Saved ${saved.student_name} in ${saved.batch_timing} as Serial #${saved.batch_serial} and synced to Google Sheets.`,
        });
      } else if (activeFormMode === 'installment') {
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
        setFeedback({
          type: 'success',
          text: 'Course fee installment recorded in Google Sheets and synced to Course Income.',
        });
      } else if (activeFormMode === 'income') {
        const amt = Number(incAmount) || 0;
        if (amt <= 0) {
          throw new Error('Income amount must be greater than zero.');
        }
        await createTransactionApi({
          date: incDate,
          type: 'Income',
          business_line: 'Barista Institute',
          category: incCategory,
          description: incDescription.trim() || incCategory,
          amount: amt,
          payment_method: incMethod,
          notes: incNotes.trim(),
        });
        setIncDescription('');
        setIncAmount('');
        setIncNotes('');
        setFeedback({
          type: 'success',
          text: `Course income (${formatCurrency(amt, currency)}) saved under Barista Institute.`,
        });
      } else {
        const amt = Number(expAmount) || 0;
        if (amt <= 0) {
          throw new Error('Expense amount must be greater than zero.');
        }
        await createTransactionApi({
          date: expDate,
          type: 'Expense',
          business_line: 'Barista Institute',
          category: expCategory,
          description: expDescription.trim() || expCategory,
          amount: amt,
          payment_method: expMethod,
          notes: expNotes.trim(),
        });
        setExpDescription('');
        setExpAmount('');
        setExpNotes('');
        setFeedback({
          type: 'success',
          text: `Course expense (${formatCurrency(amt, currency)}) saved under Barista Institute.`,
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

  async function handleDeleteTransaction(id: string) {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deleteTransactionApi(id);
      setConfirmDeleteTxId(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Course entry removed from Google Sheets.',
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

  function handleExportEnrollmentsCsv() {
    const groupedRows = groupedEnrollments.flatMap((group) => group.items);
    downloadCsv(
      `ouzcoffee-course-fees-${settings.fy_label.replace(/\s+/g, '_')}.csv`,
      [
        'Batch Timing',
        'Batch Serial',
        'Enrollment Date',
        'Student Name',
        'Phone',
        'Course',
        'Total Fee',
        'Paid Amount',
        'Balance Due',
        'Status',
        'Notes',
      ],
      groupedRows.map((en: Enrollment) => [
        en.batch_timing,
        `#${en.batch_serial}`,
        en.enrollment_date,
        en.student_name,
        en.phone,
        en.course_name,
        en.total_fee,
        en.paid_amount,
        en.balance_due,
        en.status,
        en.notes,
      ])
    );
  }

  function handleExportLedgerCsv() {
    downloadCsv(
      `ouzcoffee-course-income-expenses-${settings.fy_label.replace(/\s+/g, '_')}.csv`,
      ['Date', 'Type', 'Category', 'Description', 'Payment Method', 'Amount', 'Notes'],
      filteredCourseLedger.map((tx) => [
        tx.date,
        tx.type,
        tx.category,
        tx.description,
        tx.payment_method,
        tx.amount,
        tx.notes,
      ])
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            {userRole === 'staff'
              ? 'Course Enrollments & Batches'
              : 'Course Fees, Income & Expenses'}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            {userRole === 'staff'
              ? `Barista Institute batch enrollments and student fee collections · ${settings.fy_label}`
              : `Barista Institute student enrollments, course fee collections, and expenses for running courses · ${settings.fy_label}`}
          </p>
        </div>

        {userRole === 'admin' && (
          <button
            type="button"
            onClick={handleExportEnrollmentsCsv}
            disabled={filteredEnrollments.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 self-start sm:self-auto whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Enrollments CSV</span>
          </button>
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

      {/* 4-Column Course Financial Summary Strip (Admin Only) */}
      {userRole === 'admin' && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Course Income ({settings.fy_label})
          </div>
          <div className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatCurrency(summary.courseIncome, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            {summary.incomeCount} receipts · Pending fees:{' '}
            <span className="font-mono">{formatCurrency(summary.pendingFees, currency)}</span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Course Expenses ({settings.fy_label})
          </div>
          <div className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">
            {formatCurrency(summary.courseExpenses, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            {summary.expenseCount} running expense entries
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Net Course Profit ({settings.fy_label})
          </div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              summary.courseNet >= 0 ? 'text-stone-900' : 'text-red-700'
            }`}
          >
            {summary.courseNet >= 0 ? '+' : ''}
            {formatCurrency(summary.courseNet, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500">Income minus running expenses</div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Enrolled Students ({settings.fy_label})
          </div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
            {summary.enrolledCount}
          </div>
          <div className="mt-1.5 text-xs text-stone-500">
            {openEnrollments.length} student{openEnrollments.length === 1 ? '' : 's'} with balance due
          </div>
        </div>
      </div>
      )}

      {/* Course Entry Form (Enrollments, Course Income & Running Expenses) */}
      <div className="bg-white border border-stone-200 rounded-lg p-5">
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-stone-900">
              {activeFormMode === 'new'
                ? 'New Student Enrollment & Fee'
                : activeFormMode === 'installment'
                ? 'Collect Remaining Course Fee'
                : activeFormMode === 'income'
                ? 'Record Other Course Income'
                : 'Record Course Running Expense'}
            </h2>

            <div className="inline-flex flex-wrap items-center p-0.5 bg-stone-100 border border-stone-200 rounded-md">
              <button
                type="button"
                onClick={() => setFormMode('new')}
                className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                  activeFormMode === 'new'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                New Enrollment
              </button>
              <button
                type="button"
                onClick={() => setFormMode('installment')}
                className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                  activeFormMode === 'installment'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                Collect Fee ({openEnrollments.length})
              </button>
              {userRole === 'admin' && (
                <>
                  <button
                    type="button"
                    onClick={() => setFormMode('income')}
                    className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                      activeFormMode === 'income'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    Course Income
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormMode('expense')}
                    className={`px-3 py-1 text-xs font-medium rounded-sm whitespace-nowrap ${
                      activeFormMode === 'expense'
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    Course Expense
                  </button>
                </>
              )}
            </div>
          </div>

          {activeFormMode === 'new' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Enrollment Date (AD)
                </label>
                <input
                  type="date"
                  required
                  value={enrollDate}
                  onChange={(e) => setEnrollDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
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
                  Batch Timing ·{' '}
                  <span className="font-mono text-stone-800">Next #{nextBatchSerialPreview}</span>
                </label>
                <select
                  value={batchTimingOption}
                  onChange={(e) => setBatchTimingOption(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {BATCH_TIMING_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                  {availableBatchTimings
                    .filter(
                      (t) =>
                        t !== 'Unassigned / General Batch' &&
                        !BATCH_TIMING_PRESETS.some((p) => p.toLowerCase() === t.toLowerCase())
                    )
                    .map((customExisting) => (
                      <option key={customExisting} value={customExisting}>
                        {customExisting}
                      </option>
                    ))}
                  <option value="__custom__">Custom Timing...</option>
                </select>
              </div>
              {batchTimingOption === '__custom__' && (
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Custom Batch Timing
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. 6:00 AM – 7:30 AM"
                    value={customBatchTiming}
                    onChange={(e) => setCustomBatchTiming(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              )}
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
              <div className={batchTimingOption === '__custom__' ? 'sm:col-span-2 lg:col-span-3' : ''}>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  placeholder="Optional remarks"
                  value={enrollNotes}
                  onChange={(e) => setEnrollNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeFormMode === 'installment' && (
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
                      [{en.batch_timing} · #{en.batch_serial}] {en.student_name} · {en.course_name}{' '}
                      (Due: {formatCurrency(en.balance_due, currency)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Payment Date (AD)
                </label>
                <input
                  type="date"
                  required
                  value={installmentDate}
                  onChange={(e) => setInstallmentDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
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

          {activeFormMode === 'income' && userRole === 'admin' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Date (AD)
                </label>
                <input
                  type="date"
                  required
                  value={incDate}
                  onChange={(e) => setIncDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Income Category
                </label>
                <select
                  value={incCategory}
                  onChange={(e) => setIncCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {COURSE_INCOME_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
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
                  placeholder="e.g. Weekend Latte Art Workshop, Certificate Fee"
                  value={incDescription}
                  onChange={(e) => setIncDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  placeholder="2500"
                  value={incAmount}
                  onChange={(e) => setIncAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Payment Method
                </label>
                <select
                  value={incMethod}
                  onChange={(e) => setIncMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  placeholder="Participant count or batch reference"
                  value={incNotes}
                  onChange={(e) => setIncNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
            </div>
          )}

          {activeFormMode === 'expense' && userRole === 'admin' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Date (AD)
                </label>
                <input
                  type="date"
                  required
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Expense Category
                </label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                >
                  {COURSE_EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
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
                  placeholder="e.g. Training milk & practice beans, Guest trainer fee, Certificates print"
                  value={expDescription}
                  onChange={(e) => setExpDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  placeholder="1500"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-stone-300 rounded-md"
                />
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
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  placeholder="Vendor, bill #, or batch"
                  value={expNotes}
                  onChange={(e) => setExpNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-stone-100">
            <span className="text-xs text-stone-500">
              All course income and expenses sync directly under Barista Institute in Transactions &amp; Reports (no double-counting).
            </span>
            <button
              type="submit"
              disabled={submitting || !status.connected}
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              {activeFormMode === 'expense' ? (
                <ArrowDownRight className="w-4 h-4" />
              ) : activeFormMode === 'income' ? (
                <Plus className="w-4 h-4" />
              ) : (
                <BookOpen className="w-4 h-4" />
              )}
              <span>
                {submitting
                  ? 'Saving...'
                  : activeFormMode === 'new'
                  ? 'Save Enrollment'
                  : activeFormMode === 'installment'
                  ? 'Record Fee Payment'
                  : activeFormMode === 'income'
                  ? 'Save Course Income'
                  : 'Save Course Expense'}
              </span>
            </button>
          </div>
        </form>
      </div>

      {/* Student Enrollments Grouped Strictly by Batch Timing */}
      <div className="space-y-4">
        <div className="bg-white border border-stone-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-stone-100 rounded-md">
              {(
                [
                  { id: 'All', label: `All Students (${enrollments.length})` },
                  { id: 'Open', label: `Balance Due (${openEnrollments.length})` },
                  { id: 'Paid', label: 'Paid in Full' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === opt.id
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              value={batchFilter}
              onChange={(e) => setBatchFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-stone-300 rounded-md bg-white text-stone-800"
            >
              <option value="All">All Batch Timings ({availableBatchTimings.length})</option>
              {availableBatchTimings.map((timing) => (
                <option key={timing} value={timing}>
                  {timing}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search student, batch, course..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-3 py-1.5 text-sm border border-stone-300 rounded-md w-full sm:w-64 focus:outline-none focus:ring-2 focus:ring-stone-900/10"
            />
          </div>
        </div>

        {groupedEnrollments.length === 0 ? (
          <div className="bg-white border border-stone-200 rounded-lg p-10 text-center space-y-2">
            <BookOpen className="w-6 h-6 text-stone-400 mx-auto" />
            <div className="text-sm font-medium text-stone-800">
              {enrollments.length === 0
                ? 'No student enrollments recorded yet'
                : 'No matching student enrollments'}
            </div>
            <p className="text-xs text-stone-500">
              {enrollments.length === 0
                ? 'Use New Enrollment above to register a Barista Institute student and record course fees.'
                : 'Try clearing your search, batch timing, or status filter.'}
            </p>
          </div>
        ) : (
          groupedEnrollments.map((group) => (
            <div
              key={group.timing}
              className="bg-white border border-stone-200 rounded-lg overflow-hidden"
            >
              <div className="px-5 py-3.5 bg-stone-50 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-3">
                  <h3 className="text-sm font-semibold text-stone-900">
                    Batch: {group.timing}
                  </h3>
                  <span className="text-xs font-mono text-stone-600 tabular-nums">
                    {group.items.length} student{group.items.length === 1 ? '' : 's'}
                  </span>
                </div>
                {userRole === 'admin' && (
                  <div className="text-xs text-stone-600 font-mono tabular-nums flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>Fee: {formatCurrency(group.totalFeeSum, currency)}</span>
                    <span className="text-emerald-700">
                      Paid: {formatCurrency(group.totalPaidSum, currency)}
                    </span>
                    <span className={group.totalDueSum > 0 ? 'text-amber-700 font-medium' : ''}>
                      Due: {formatCurrency(group.totalDueSum, currency)}
                    </span>
                  </div>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-stone-200 bg-white text-xs font-medium text-stone-500">
                      <th className="py-2.5 pl-5 pr-3 w-14">S.N.</th>
                      <th className="py-2.5 px-4">Date (AD)</th>
                      <th className="py-2.5 px-4">Student</th>
                      <th className="py-2.5 px-4">Course</th>
                      <th className="py-2.5 px-4 text-right">Total Fee</th>
                      <th className="py-2.5 px-4 text-right">Paid</th>
                      <th className="py-2.5 px-4 text-right">Balance Due</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 text-sm">
                    {group.items.map((en) => (
                      <tr key={en.id} className="hover:bg-stone-50/70 transition-colors">
                        <td className="py-3 pl-5 pr-3 font-mono text-xs font-semibold text-stone-700 whitespace-nowrap tabular-nums">
                          #{en.batch_serial}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                          {formatDateShort(en.enrollment_date)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-stone-900">{en.student_name}</div>
                          {en.phone && (
                            <div className="text-xs text-stone-500 font-mono">{en.phone}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-stone-700">
                          <div>{en.course_name}</div>
                          {en.notes && <div className="text-xs text-stone-500">{en.notes}</div>}
                          {userRole === 'admin' && (en.created_by || en.last_edited_by) && (
                            <div className="text-[11px] text-stone-400">
                              {en.created_by ? `By ${en.created_by}` : ''}
                              {en.created_by && en.last_edited_by ? ' · ' : ''}
                              {en.last_edited_by ? `Edited: ${en.last_edited_by}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-stone-700 whitespace-nowrap">
                          {formatCurrency(en.total_fee, currency)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {formatCurrency(en.paid_amount, currency)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums font-medium whitespace-nowrap ${
                            en.balance_due > 0 ? 'text-amber-700' : 'text-stone-500'
                          }`}
                        >
                          {en.balance_due > 0 ? formatCurrency(en.balance_due, currency) : '—'}
                        </td>
                        <td
                          className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${
                            en.status === 'Paid'
                              ? 'text-emerald-700'
                              : en.status === 'Partial'
                              ? 'text-amber-700'
                              : 'text-stone-500'
                          }`}
                        >
                          {en.status}
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {en.balance_due > 0 ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setFormMode('installment');
                                  setSelectedEnrollmentId(en.id);
                                  setInstallmentAmount(String(en.balance_due));
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="text-xs font-medium text-stone-800 hover:text-stone-950 underline underline-offset-4"
                              >
                                Collect Fee
                              </button>
                            ) : (
                              <span className="text-xs text-emerald-700">Settled</span>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditEnrollmentModal(en)}
                              aria-label="Edit enrollment"
                              className="p-1 text-stone-400 hover:text-stone-900 rounded"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Course Income & Running Expenses Ledger (Admin Only) */}
      {userRole === 'admin' && (
      <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-stone-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-stone-900">
              Course Income &amp; Expenses Ledger ({filteredCourseLedger.length})
            </h2>
            <div className="text-xs text-stone-500 font-mono tabular-nums mt-0.5">
              Income +{formatCurrency(filteredLedgerTotals.inc, currency)} · Expenses -
              {formatCurrency(filteredLedgerTotals.exp, currency)} · Net{' '}
              {filteredLedgerTotals.net >= 0 ? '+' : ''}
              {formatCurrency(filteredLedgerTotals.net, currency)}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-1 bg-stone-100 rounded-md">
              {(
                [
                  { id: 'All', label: 'All' },
                  { id: 'Income', label: 'Income Only' },
                  { id: 'Expense', label: 'Expenses Only' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setLedgerTypeFilter(opt.id)}
                  className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                    ledgerTypeFilter === opt.id
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              value={ledgerMonthFilter}
              onChange={(e) => setLedgerMonthFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-stone-300 rounded-md bg-white text-stone-800"
            >
              <option value="All">All Months ({settings.fy_label})</option>
              {fyMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleExportLedgerCsv}
              disabled={filteredCourseLedger.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Ledger CSV</span>
            </button>
          </div>
        </div>

        {filteredCourseLedger.length === 0 ? (
          <div className="p-8 text-center text-sm text-stone-500">
            No course income or running expenses recorded for the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                  <th className="py-2.5 px-5">Date (AD)</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4">Category</th>
                  <th className="py-2.5 px-4">Method</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm">
                {filteredCourseLedger.map((tx) => (
                  <tr key={tx.id} className="hover:bg-stone-50/70 transition-colors">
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
                      {tx.notes && (
                        <div className="text-xs text-stone-500 pl-5">{tx.notes}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-stone-600">{tx.category}</td>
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
                      {tx.notes.startsWith('Ref: PUR-') ? (
                        <span className="text-xs text-stone-400">Synced · Purchases</span>
                      ) : tx.notes.startsWith('Ref: SAL-') ? (
                        <span className="text-xs text-stone-400">Synced · Salary</span>
                      ) : confirmDeleteTxId === tx.id ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleDeleteTransaction(tx.id)}
                            className="text-xs font-medium text-red-700 hover:underline"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTxId(null)}
                            className="text-xs text-stone-500 hover:text-stone-800"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTxId(tx.id)}
                          aria-label="Delete course entry"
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
      )}

      {/* Edit Student Enrollment Modal */}
      {editingEnrollment && (
        <div className="fixed inset-0 z-50 bg-stone-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900">
                Edit Enrollment · {editingEnrollment.student_name}
              </h2>
              <button
                type="button"
                onClick={() => setEditingEnrollment(null)}
                className="p-1 text-stone-400 hover:text-stone-700 rounded"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditEnrollment} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Enrollment Date (AD)
                  </label>
                  <input
                    type="date"
                    required
                    value={editEnrollDate}
                    onChange={(e) => setEditEnrollDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Student Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editStudentName}
                    onChange={(e) => setEditStudentName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Phone (optional)
                  </label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">Course</label>
                  <input
                    type="text"
                    required
                    value={editCourseName}
                    onChange={(e) => setEditCourseName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Batch Timing
                  </label>
                  <select
                    value={editBatchTimingOption}
                    onChange={(e) => setEditBatchTimingOption(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {BATCH_TIMING_PRESETS.map((preset) => (
                      <option key={preset} value={preset}>
                        {preset}
                      </option>
                    ))}
                    <option value="__custom__">Custom Timing...</option>
                  </select>
                </div>
                {editBatchTimingOption === '__custom__' && (
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Custom Batch Timing
                    </label>
                    <input
                      type="text"
                      required
                      value={editCustomBatchTiming}
                      onChange={(e) => setEditCustomBatchTiming(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Total Course Fee ({currency})
                  </label>
                  <input
                    type="number"
                    min={editingEnrollment.paid_amount}
                    step="any"
                    required
                    value={editTotalFee}
                    onChange={(e) => setEditTotalFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                  <div className="text-[11px] text-stone-400 mt-1">
                    Already paid: {formatCurrency(editingEnrollment.paid_amount, currency)}
                  </div>
                </div>
                <div className={editBatchTimingOption === '__custom__' ? 'sm:col-span-2' : ''}>
                  <label className="block text-xs font-medium text-stone-600 mb-1">Notes</label>
                  <input
                    type="text"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditingEnrollment(null)}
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
