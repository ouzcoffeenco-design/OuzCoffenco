import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  Download,
  Edit2,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import {
  createSalaryRecordApi,
  createStaffApi,
  deleteSalaryRecordApi,
  deleteStaffApi,
  saveSettings,
  updateSalaryRecordApi,
  updateStaffApi,
} from '../api.ts';
import type {
  BusinessLine,
  PaymentMethod,
  SalaryRecord,
  SalaryRecordType,
  StaffMember,
  StaffStatus,
  WorkspaceData,
} from '../types.ts';
import {
  buildLaterPaymentsMap,
  classifyPaymentAccount,
  computeCashBankSummary,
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

interface SalaryManagementViewProps {
  data: WorkspaceData;
  initialPayoutMode?: SalaryRecordType | null;
  onClearInitialPayoutMode?: () => void;
  onOpenStaffAudit?: () => void;
  onRefresh: () => Promise<void>;
}

type SalarySubTab = 'payroll' | 'staff' | 'history';

const PAYMENT_METHODS: PaymentMethod[] = ['Cash', 'QR / eSewa / Khalti', 'Bank Transfer', 'Card'];
const BUSINESS_LINES: BusinessLine[] = [
  'General Operations',
  'Barista Institute',
  'Coffee Beans',
  'Gadgets & Machines',
];

const ROLE_SUGGESTIONS = [
  'Barista',
  'Head Barista',
  'Trainer / Instructor',
  'Assistant',
  'Roaster',
  'Manager',
];

function suggestBusinessLineForRole(role: string): BusinessLine {
  const lower = role.toLowerCase();
  if (lower.includes('trainer') || lower.includes('instructor') || lower.includes('institute')) {
    return 'Barista Institute';
  }
  if (lower.includes('roast') || lower.includes('bean')) {
    return 'Coffee Beans';
  }
  return 'General Operations';
}

interface StaffMonthSummary {
  staff: StaffMember;
  baseSalary: number;
  advancesTaken: number;
  overtimeBonusPaid: number;
  salarySettled: number;
  leaveDeduction: number;
  absentDays: number;
  overtimeBonus: number;
  overtimeHours: number;
  netEntitlement: number;
  totalCashPaid: number;
  remainingBalance: number;
  status: 'Paid' | 'Partial' | 'Pending';
  hasSalarySettlement: boolean;
}

export function SalaryManagementView({
  data,
  initialPayoutMode,
  onClearInitialPayoutMode,
  onOpenStaffAudit,
  onRefresh,
}: SalaryManagementViewProps) {
  const { settings, staffList, salaryRecords, transactions, creditPayments, cashBankEntries, status } = data;
  const currency = settings.currency || 'NPR';
  const defaultWorkingDays = settings.working_days ?? 26;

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

  const currentYm = defaultFyDate.slice(0, 7);
  const initialMonth = fyMonths.includes(currentYm) ? currentYm : fyMonths[0] || currentYm;

  const [selectedMonth, setSelectedMonth] = useState<string>(initialMonth);
  const [subTab, setSubTab] = useState<SalarySubTab>('payroll');

  // Working days config bar state
  const [workingDaysInput, setWorkingDaysInput] = useState<string>(String(defaultWorkingDays));
  const [savingWorkingDays, setSavingWorkingDays] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);

  // Staff modal state
  const [staffModalOpen, setStaffModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState('Barista');
  const [staffBaseSalary, setStaffBaseSalary] = useState('');
  const [staffJoinDate, setStaffJoinDate] = useState(getTodayIso());
  const [staffStatus, setStaffStatus] = useState<StaffStatus>('Active');
  const [staffNotes, setStaffNotes] = useState('');

  // Confirm delete states
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);
  const [confirmDeleteSalaryId, setConfirmDeleteSalaryId] = useState<string | null>(null);

  // Payout / Advance / Overtime modal state
  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [editingSalaryRecord, setEditingSalaryRecord] = useState<SalaryRecord | null>(null);
  const [payoutType, setPayoutType] = useState<SalaryRecordType>('Salary');
  const [payoutDate, setPayoutDate] = useState(defaultFyDate);
  const [payoutMonth, setPayoutMonth] = useState(initialMonth);
  const [payoutStaffId, setPayoutStaffId] = useState('');
  const [modalWorkingDays, setModalWorkingDays] = useState(String(defaultWorkingDays));
  const [absentDays, setAbsentDays] = useState('0');
  const [leaveDeduction, setLeaveDeduction] = useState('0');
  const [overtimeHours, setOvertimeHours] = useState('0');
  const [overtimeHourlyRate, setOvertimeHourlyRate] = useState('0');
  const [overtimeBonus, setOvertimeBonus] = useState('0');
  const [advanceTakenInput, setAdvanceTakenInput] = useState('0');
  const [amountPayingNow, setAmountPayingNow] = useState('0');
  const [payoutBusinessLine, setPayoutBusinessLine] = useState<BusinessLine>('General Operations');
  const [payoutMethod, setPayoutMethod] = useState<PaymentMethod>('Cash');
  const [payoutNotes, setPayoutNotes] = useState('');

  // History filters
  const [historyMonthFilter, setHistoryMonthFilter] = useState<string>('All');
  const [historyStaffFilter, setHistoryStaffFilter] = useState<string>('All');
  const [historyTypeFilter, setHistoryTypeFilter] = useState<'All' | SalaryRecordType>('All');

  const activeMonth = fyMonths.length > 0 && !fyMonths.includes(selectedMonth) ? fyMonths[0] : selectedMonth;

  const laterPaymentsByTx = useMemo(
    () => buildLaterPaymentsMap(creditPayments),
    [creditPayments]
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

  // Sync working days quick input when settings update externally
  const settingsWorkingDaysChanged = Number(workingDaysInput) !== defaultWorkingDays;

  // Compute monthly summary rows per staff member for activeMonth
  const monthlySummaries = useMemo<StaffMonthSummary[]>(() => {
    const monthRecords = salaryRecords.filter((r) => r.month === activeMonth);
    const staffIdsWithMonthRecords = new Set(monthRecords.map((r) => r.staff_id));

    const visibleStaff = staffList.filter(
      (s) => s.status === 'Active' || staffIdsWithMonthRecords.has(s.id)
    );

    return visibleStaff.map((staff) => {
      const records = monthRecords.filter((r) => r.staff_id === staff.id);
      const advancesTaken = records
        .filter((r) => r.record_type === 'Advance')
        .reduce((sum, r) => sum + r.net_paid, 0);
      const otRows = records.filter((r) => r.record_type === 'Overtime Bonus');
      const overtimeBonusPaid = otRows.reduce((sum, r) => sum + r.net_paid, 0);
      const salaryRows = records.filter((r) => r.record_type === 'Salary');
      const salarySettled = salaryRows.reduce((sum, r) => sum + r.net_paid, 0);
      const leaveDeductionTotal = salaryRows.reduce((sum, r) => sum + r.leave_deduction, 0);
      const absentDaysTotal = salaryRows.reduce((sum, r) => sum + r.absent_days, 0);
      const overtimeBonusTotal =
        salaryRows.reduce((sum, r) => sum + r.overtime_bonus, 0) +
        otRows.reduce((sum, r) => sum + (r.overtime_bonus || r.net_paid), 0);
      const overtimeHoursTotal =
        salaryRows.reduce((sum, r) => sum + r.overtime_hours, 0) +
        otRows.reduce((sum, r) => sum + r.overtime_hours, 0);

      const baseSalary = staff.monthly_base_salary;
      const netEntitlement = Math.max(
        0,
        baseSalary + overtimeBonusTotal - leaveDeductionTotal
      );
      const totalCashPaid = advancesTaken + overtimeBonusPaid + salarySettled;
      const remainingBalance = Math.max(0, netEntitlement - totalCashPaid);

      let payStatus: 'Paid' | 'Partial' | 'Pending' = 'Pending';
      if (salaryRows.length > 0 && remainingBalance <= 0) {
        payStatus = 'Paid';
      } else if (totalCashPaid > 0 && remainingBalance <= 0) {
        payStatus = salaryRows.length > 0 ? 'Paid' : 'Partial';
      } else if (totalCashPaid > 0) {
        payStatus = 'Partial';
      }

      return {
        staff,
        baseSalary,
        advancesTaken,
        overtimeBonusPaid,
        salarySettled,
        leaveDeduction: leaveDeductionTotal,
        absentDays: absentDaysTotal,
        overtimeBonus: overtimeBonusTotal,
        overtimeHours: overtimeHoursTotal,
        netEntitlement,
        totalCashPaid,
        remainingBalance,
        status: payStatus,
        hasSalarySettlement: salaryRows.length > 0,
      };
    });
  }, [staffList, salaryRecords, activeMonth]);

  const monthTotals = useMemo(() => {
    const activeCount = staffList.filter((s) => s.status === 'Active').length;
    const baseTotal = monthlySummaries.reduce((sum, row) => sum + row.baseSalary, 0);
    const advancesTotal = monthlySummaries.reduce((sum, row) => sum + row.advancesTaken, 0);
    const totalPaid = monthlySummaries.reduce((sum, row) => sum + row.totalCashPaid, 0);
    const pendingTotal = monthlySummaries.reduce((sum, row) => sum + row.remainingBalance, 0);

    const monthRecords = salaryRecords.filter((r) => r.month === activeMonth);
    let paidCash = 0;
    let paidBank = 0;
    for (const r of monthRecords) {
      if (r.net_paid <= 0) continue;
      if (classifyPaymentAccount(r.payment_method) === 'Cash') paidCash += r.net_paid;
      else paidBank += r.net_paid;
    }

    return { activeCount, baseTotal, advancesTotal, totalPaid, pendingTotal, paidCash, paidBank };
  }, [staffList, monthlySummaries, salaryRecords, activeMonth]);

  const filteredHistory = useMemo(() => {
    return salaryRecords.filter((rec) => {
      if (historyMonthFilter !== 'All' && rec.month !== historyMonthFilter) return false;
      if (historyStaffFilter !== 'All' && rec.staff_id !== historyStaffFilter) return false;
      if (historyTypeFilter !== 'All' && rec.record_type !== historyTypeFilter) return false;
      return true;
    });
  }, [salaryRecords, historyMonthFilter, historyStaffFilter, historyTypeFilter]);

  async function handleSaveWorkingDays(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Math.min(31, Math.max(1, Math.round(Number(workingDaysInput) || 26)));
    setSavingWorkingDays(true);
    setFeedback(null);
    try {
      await saveSettings({
        ...settings,
        working_days: parsed,
      });
      await onRefresh();
      setWorkingDaysInput(String(parsed));
      setFeedback({
        type: 'success',
        text: `Default monthly working days updated to ${parsed} days.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update working days setting.',
      });
    } finally {
      setSavingWorkingDays(false);
    }
  }

  function openAddStaffModal() {
    setEditingStaff(null);
    setStaffName('');
    setStaffRole('Barista');
    setStaffBaseSalary('');
    setStaffJoinDate(getTodayIso());
    setStaffStatus('Active');
    setStaffNotes('');
    setStaffModalOpen(true);
  }

  function openEditStaffModal(member: StaffMember) {
    setEditingStaff(member);
    setStaffName(member.staff_name);
    setStaffRole(member.role);
    setStaffBaseSalary(String(member.monthly_base_salary));
    setStaffJoinDate(member.join_date || getTodayIso());
    setStaffStatus(member.status);
    setStaffNotes(member.notes || '');
    setStaffModalOpen(true);
  }

  async function handleSaveStaff(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const payload = {
        staff_name: staffName.trim(),
        role: staffRole.trim() || 'Barista',
        monthly_base_salary: Number(staffBaseSalary),
        join_date: staffJoinDate,
        status: staffStatus,
        notes: staffNotes.trim(),
      };
      if (editingStaff) {
        await updateStaffApi(editingStaff.id, payload);
        setFeedback({ type: 'success', text: `Updated staff profile for ${payload.staff_name}.` });
      } else {
        await createStaffApi(payload);
        setFeedback({
          type: 'success',
          text: `Added ${payload.staff_name} (${payload.role}) to Staff Directory.`,
        });
      }
      setStaffModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save staff member.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleStaffStatus(member: StaffMember) {
    setFeedback(null);
    setSubmitting(true);
    const nextStatus: StaffStatus = member.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await updateStaffApi(member.id, {
        staff_name: member.staff_name,
        role: member.role,
        monthly_base_salary: member.monthly_base_salary,
        join_date: member.join_date,
        status: nextStatus,
        notes: member.notes,
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `${member.staff_name} marked as ${nextStatus}. Past salary records remain preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update staff status.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteStaff(id: string, name: string) {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deleteStaffApi(id);
      setConfirmDeleteStaffId(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `Removed ${name} from Staff Directory. Historical salary records remain preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to remove staff member.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function computeStaffMonthDefaults(
    staffId: string,
    month: string,
    wDays: number,
    excludeRecordId?: string
  ) {
    const member = staffList.find((s) => s.id === staffId);
    if (!member) {
      return {
        advances: 0,
        priorSalaryPaid: 0,
        priorOtPaid: 0,
        priorLeave: 0,
        priorOt: 0,
        hourlyRate: 0,
        netPayable: 0,
        businessLine: 'General Operations' as BusinessLine,
      };
    }

    const recs = salaryRecords.filter(
      (r) => r.staff_id === staffId && r.month === month && r.id !== excludeRecordId
    );
    const advances = recs
      .filter((r) => r.record_type === 'Advance')
      .reduce((sum, r) => sum + r.net_paid, 0);
    const otRecs = recs.filter((r) => r.record_type === 'Overtime Bonus');
    const priorOtPaid = otRecs.reduce((sum, r) => sum + r.net_paid, 0);
    const salaryRecs = recs.filter((r) => r.record_type === 'Salary');
    const priorSalaryPaid = salaryRecs.reduce((sum, r) => sum + r.net_paid, 0);
    const priorLeave = salaryRecs.reduce((sum, r) => sum + r.leave_deduction, 0);
    const priorOt =
      salaryRecs.reduce((sum, r) => sum + r.overtime_bonus, 0) +
      otRecs.reduce((sum, r) => sum + (r.overtime_bonus || r.net_paid), 0);

    const safeDays = Math.max(1, wDays || 26);
    const hourlyRate = Math.round(member.monthly_base_salary / (safeDays * 8));
    const netPayable = Math.max(
      0,
      member.monthly_base_salary + priorOt - priorLeave - advances - priorOtPaid - priorSalaryPaid
    );

    return {
      advances,
      priorSalaryPaid,
      priorOtPaid,
      priorLeave,
      priorOt,
      hourlyRate,
      netPayable,
      businessLine: suggestBusinessLineForRole(member.role),
    };
  }

  function openPayoutModal(type: SalaryRecordType, preselectedStaffId?: string) {
    const targetStaff =
      staffList.find((s) => s.id === preselectedStaffId) ||
      staffList.find((s) => s.status === 'Active') ||
      staffList[0];

    const targetId = targetStaff?.id || '';
    const targetMonth = activeMonth;
    const wDays = defaultWorkingDays;
    const calc = computeStaffMonthDefaults(targetId, targetMonth, wDays);

    setEditingSalaryRecord(null);
    setPayoutType(type);
    setPayoutDate(defaultFyDate);
    setPayoutMonth(targetMonth);
    setPayoutStaffId(targetId);
    setModalWorkingDays(String(wDays));
    setAbsentDays('0');
    setLeaveDeduction('0');
    setOvertimeHours('0');
    setOvertimeHourlyRate(String(calc.hourlyRate));
    setOvertimeBonus('0');
    setAdvanceTakenInput(String(calc.advances));
    setAmountPayingNow(type === 'Salary' ? String(calc.netPayable) : '');
    setPayoutBusinessLine(calc.businessLine);
    setPayoutMethod('Cash');
    setPayoutNotes('');
    setPayoutModalOpen(true);
  }

  useEffect(() => {
    if (initialPayoutMode) {
      if (staffList.length > 0 && status.connected) {
        openPayoutModal(initialPayoutMode);
      }
      onClearInitialPayoutMode?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPayoutMode]);

  function openEditSalaryModal(rec: SalaryRecord) {
    const wDays = rec.working_days || defaultWorkingDays;
    const member = staffList.find((s) => s.id === rec.staff_id);
    const base = member?.monthly_base_salary ?? rec.base_salary;
    const derivedHourly =
      rec.overtime_hours > 0 && rec.overtime_bonus > 0
        ? Math.round(rec.overtime_bonus / rec.overtime_hours)
        : Math.round(base / (Math.max(1, wDays) * 8));

    setEditingSalaryRecord(rec);
    setPayoutType(rec.record_type);
    setPayoutDate(rec.date);
    setPayoutMonth(rec.month);
    setPayoutStaffId(rec.staff_id);
    setModalWorkingDays(String(wDays));
    setAbsentDays(String(rec.absent_days));
    setLeaveDeduction(String(rec.leave_deduction));
    setOvertimeHours(String(rec.overtime_hours));
    setOvertimeHourlyRate(String(derivedHourly));
    setOvertimeBonus(String(rec.overtime_bonus));
    setAdvanceTakenInput(String(rec.advance_taken));
    setAmountPayingNow(String(rec.net_paid));
    setPayoutBusinessLine(rec.business_line);
    const validMethod: PaymentMethod = PAYMENT_METHODS.includes(rec.payment_method as PaymentMethod)
      ? (rec.payment_method as PaymentMethod)
      : 'Bank Transfer';
    setPayoutMethod(validMethod);
    setPayoutNotes(rec.notes || '');
    setPayoutModalOpen(true);
  }

  function recalcSettlementOnStaffOrMonthChange(
    nextStaffId: string,
    nextMonth: string,
    nextType: SalaryRecordType
  ) {
    const wDays = Math.max(1, Number(modalWorkingDays) || defaultWorkingDays);
    const calc = computeStaffMonthDefaults(nextStaffId, nextMonth, wDays, editingSalaryRecord?.id);
    setAbsentDays('0');
    setLeaveDeduction('0');
    setOvertimeHours('0');
    setOvertimeHourlyRate(String(calc.hourlyRate));
    setOvertimeBonus('0');
    setAdvanceTakenInput(String(calc.advances));
    setPayoutBusinessLine(calc.businessLine);
    if (nextType === 'Salary') {
      setAmountPayingNow(String(calc.netPayable));
    } else {
      setAmountPayingNow('');
    }
  }

  const selectedModalStaff = staffList.find((s) => s.id === payoutStaffId) || null;
  const modalBaseSalary =
    selectedModalStaff?.monthly_base_salary ?? editingSalaryRecord?.base_salary ?? 0;
  const modalDaysNum = Math.min(31, Math.max(1, Number(modalWorkingDays) || defaultWorkingDays));
  const modalPerDayRate = modalDaysNum > 0 ? modalBaseSalary / modalDaysNum : 0;

  const priorModalContext = useMemo(() => {
    if (!payoutStaffId) {
      return { priorSalaryPaid: 0, priorOtPaid: 0, priorLeave: 0, priorOt: 0 };
    }
    const recs = salaryRecords.filter(
      (r) =>
        r.staff_id === payoutStaffId &&
        r.month === payoutMonth &&
        r.id !== editingSalaryRecord?.id
    );
    const salaryRecs = recs.filter((r) => r.record_type === 'Salary');
    const otRecs = recs.filter((r) => r.record_type === 'Overtime Bonus');
    return {
      priorSalaryPaid: salaryRecs.reduce((sum, r) => sum + r.net_paid, 0),
      priorOtPaid: otRecs.reduce((sum, r) => sum + r.net_paid, 0),
      priorLeave: salaryRecs.reduce((sum, r) => sum + r.leave_deduction, 0),
      priorOt:
        salaryRecs.reduce((sum, r) => sum + r.overtime_bonus, 0) +
        otRecs.reduce((sum, r) => sum + (r.overtime_bonus || r.net_paid), 0),
    };
  }, [salaryRecords, payoutStaffId, payoutMonth, editingSalaryRecord]);

  const leaveDedNum = Math.max(0, Number(leaveDeduction) || 0);
  const otBonusNum = Math.max(0, Number(overtimeBonus) || 0);
  const advTakenNum = Math.max(0, Number(advanceTakenInput) || 0);
  const computedNetPayableBalance = Math.max(
    0,
    Math.round(
      modalBaseSalary +
        priorModalContext.priorOt +
        otBonusNum -
        priorModalContext.priorLeave -
        leaveDedNum -
        advTakenNum -
        priorModalContext.priorOtPaid -
        priorModalContext.priorSalaryPaid
    )
  );

  function updateSettlementAutoAmount(nextLeaveDed: number, nextOtBonus: number, nextAdvTaken: number) {
    const net = Math.max(
      0,
      Math.round(
        modalBaseSalary +
          priorModalContext.priorOt +
          nextOtBonus -
          priorModalContext.priorLeave -
          nextLeaveDed -
          nextAdvTaken -
          priorModalContext.priorOtPaid -
          priorModalContext.priorSalaryPaid
      )
    );
    setAmountPayingNow(String(net));
  }

  function handleAbsentDaysChange(val: string) {
    setAbsentDays(val);
    const days = Math.max(0, Number(val) || 0);
    const computedDed = Math.round(days * modalPerDayRate);
    setLeaveDeduction(String(computedDed));
    updateSettlementAutoAmount(computedDed, otBonusNum, advTakenNum);
  }

  function handleModalWorkingDaysChange(val: string) {
    setModalWorkingDays(val);
    const wDays = Math.min(31, Math.max(1, Number(val) || defaultWorkingDays));
    const perDay = modalBaseSalary / wDays;
    const days = Math.max(0, Number(absentDays) || 0);
    const computedDed = Math.round(days * perDay);
    setLeaveDeduction(String(computedDed));
    updateSettlementAutoAmount(computedDed, otBonusNum, advTakenNum);
  }

  function handleLeaveDeductionDirectChange(val: string) {
    setLeaveDeduction(val);
    const ded = Math.max(0, Number(val) || 0);
    updateSettlementAutoAmount(ded, otBonusNum, advTakenNum);
  }

  function handleOvertimeHoursChange(val: string) {
    setOvertimeHours(val);
    const hrs = Math.max(0, Number(val) || 0);
    const rate = Math.max(0, Number(overtimeHourlyRate) || 0);
    const computedBonus = Math.round(hrs * rate);
    if (payoutType === 'Overtime Bonus') {
      setAmountPayingNow(String(computedBonus));
      setOvertimeBonus(String(computedBonus));
    } else {
      setOvertimeBonus(String(computedBonus));
      updateSettlementAutoAmount(leaveDedNum, computedBonus, advTakenNum);
    }
  }

  function handleOvertimeRateChange(val: string) {
    setOvertimeHourlyRate(val);
    const hrs = Math.max(0, Number(overtimeHours) || 0);
    const rate = Math.max(0, Number(val) || 0);
    const computedBonus = Math.round(hrs * rate);
    if (payoutType === 'Overtime Bonus') {
      setAmountPayingNow(String(computedBonus));
      setOvertimeBonus(String(computedBonus));
    } else {
      setOvertimeBonus(String(computedBonus));
      updateSettlementAutoAmount(leaveDedNum, computedBonus, advTakenNum);
    }
  }

  function handleOvertimeBonusDirectChange(val: string) {
    setOvertimeBonus(val);
    const bonus = Math.max(0, Number(val) || 0);
    updateSettlementAutoAmount(leaveDedNum, bonus, advTakenNum);
  }

  function handleAdvanceTakenChange(val: string) {
    setAdvanceTakenInput(val);
    const adv = Math.max(0, Number(val) || 0);
    updateSettlementAutoAmount(leaveDedNum, otBonusNum, adv);
  }

  async function handleSubmitPayout(e: React.FormEvent) {
    e.preventDefault();
    if (!payoutStaffId) return;
    setFeedback(null);

    if (!isWithinDateRange(payoutDate, settings.fy_start_date, settings.fy_end_date)) {
      setFeedback({
        type: 'error',
        text: `Payout date (${payoutDate}) must fall within the active Financial Year (${settings.fy_start_date} to ${settings.fy_end_date}).`,
      });
      return;
    }

    setSubmitting(true);
    try {
      const payingAmount = Math.max(0, Number(amountPayingNow) || 0);
      const payload = {
        date: payoutDate,
        fy_label: settings.fy_label,
        month: payoutMonth,
        staff_id: payoutStaffId,
        record_type: payoutType,
        working_days: modalDaysNum,
        absent_days: payoutType === 'Salary' ? Math.max(0, Number(absentDays) || 0) : 0,
        leave_deduction: payoutType === 'Salary' ? leaveDedNum : 0,
        overtime_hours: payoutType === 'Advance' ? 0 : Math.max(0, Number(overtimeHours) || 0),
        overtime_bonus:
          payoutType === 'Advance'
            ? 0
            : payoutType === 'Overtime Bonus'
            ? payingAmount
            : otBonusNum,
        advance_taken:
          payoutType === 'Advance'
            ? payingAmount
            : payoutType === 'Overtime Bonus'
            ? 0
            : advTakenNum,
        net_paid: payingAmount,
        business_line: payoutBusinessLine,
        payment_method: payoutMethod,
        notes: payoutNotes.trim(),
      };

      if (editingSalaryRecord) {
        await updateSalaryRecordApi(editingSalaryRecord.id, payload);
      } else {
        await createSalaryRecordApi(payload);
      }

      setPayoutModalOpen(false);
      setEditingSalaryRecord(null);
      await onRefresh();

      const accountLabel =
        classifyPaymentAccount(payoutMethod) === 'Cash' ? 'Cash in Hand' : 'Bank Balance';
      const staffLabel = selectedModalStaff?.staff_name || editingSalaryRecord?.staff_name || 'staff';
      const actionVerb = editingSalaryRecord ? 'Updated' : 'Recorded';

      setFeedback({
        type: 'success',
        text:
          payoutType === 'Advance'
            ? `${actionVerb} ${formatCurrency(payingAmount, currency)} salary advance for ${staffLabel} — synced to ${accountLabel} & Expenses (Staff Salary / Payroll).`
            : payoutType === 'Overtime Bonus'
            ? `${actionVerb} ${formatCurrency(payingAmount, currency)} overtime bonus for ${staffLabel} — synced to ${accountLabel} & Expenses (Staff Salary / Payroll).`
            : payingAmount > 0
            ? `${actionVerb} ${formatCurrency(payingAmount, currency)} salary settlement for ${staffLabel} — synced to ${accountLabel} & Expenses (Staff Salary / Payroll).`
            : `${actionVerb} ${formatMonthLabel(payoutMonth)} salary settlement for ${staffLabel} (covered by prior advance/overtime/deductions).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save salary record.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteSalaryRecord(id: string) {
    setFeedback(null);
    setSubmitting(true);
    try {
      await deleteSalaryRecordApi(id);
      setConfirmDeleteSalaryId(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: 'Payroll record removed and linked Cash/Bank & Staff Salary / Payroll expense recalculated.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to delete salary record.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleExportHistoryCsv() {
    const headers = [
      'ID',
      'Date',
      'Financial Year',
      'Month',
      'Staff Name',
      'Type',
      'Monthly Base Salary',
      'Working Days',
      'Absent Days',
      'Leave Deduction',
      'Overtime Hours',
      'Overtime Bonus',
      'Advance Subtracted',
      'Net Paid',
      'Business Line',
      'Payment Method',
      'Notes',
    ];
    const rows = filteredHistory.map((r) => [
      r.id,
      r.date,
      r.fy_label,
      r.month,
      r.staff_name,
      r.record_type,
      r.base_salary,
      r.working_days,
      r.absent_days,
      r.leave_deduction,
      r.overtime_hours,
      r.overtime_bonus,
      r.advance_taken,
      r.net_paid,
      r.business_line,
      r.payment_method,
      r.notes,
    ]);
    downloadCsv(`ouzcoffee-salary-history-${activeMonth}.csv`, headers, rows);
  }

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-3 border-b border-stone-200">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 tracking-tight">
            Salary Management
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Salaries, advances &amp; overtime synced to Cash/Bank and Expenses (Staff Salary / Payroll) ·{' '}
            {settings.fy_label}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openAddStaffModal}
            disabled={!status.connected}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white text-stone-800 border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Staff</span>
          </button>

          <button
            type="button"
            onClick={() => openPayoutModal('Advance')}
            disabled={!status.connected || staffList.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white text-stone-800 border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Wallet className="w-4 h-4" />
            <span>Record Advance</span>
          </button>

          <button
            type="button"
            onClick={() => openPayoutModal('Overtime Bonus')}
            disabled={!status.connected || staffList.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-white text-stone-800 border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Clock className="w-4 h-4" />
            <span>Overtime Bonus</span>
          </button>

          {onOpenStaffAudit && (
            <button
              type="button"
              onClick={onOpenStaffAudit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium bg-[#FAF8F5] text-[#211410] border border-[#E8DFD5] rounded-md hover:bg-[#F3ECE4] whitespace-nowrap"
            >
              <ShieldCheck className="w-4 h-4 text-[#D95D39]" />
              <span>Staff IDs &amp; Audit Log</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openPayoutModal('Salary')}
            disabled={!status.connected || staffList.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Pay Salary</span>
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

      {/* Month Selector & Working Days Strip */}
      <div className="bg-white border border-stone-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-stone-600">
            <Calendar className="w-4 h-4 text-stone-500" />
            <span>Payroll Month ({settings.fy_label}):</span>
          </div>
          <select
            value={activeMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-1.5 text-sm font-medium border border-stone-300 rounded-md bg-white text-stone-900"
          >
            {fyMonths.length === 0 ? (
              <option value={activeMonth}>{formatMonthLabel(activeMonth)}</option>
            ) : (
              fyMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))
            )}
          </select>
        </div>

        <form onSubmit={handleSaveWorkingDays} className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-stone-600">Working Days / Month:</span>
          <div className="inline-flex border border-stone-300 rounded-md overflow-hidden">
            {[26, 30].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setWorkingDaysInput(String(preset))}
                className={`px-2.5 py-1.5 font-mono transition-colors ${
                  Number(workingDaysInput) === preset
                    ? 'bg-stone-900 text-white'
                    : 'bg-white text-stone-700 hover:bg-stone-50'
                }`}
              >
                {preset}d
              </button>
            ))}
          </div>
          <input
            type="number"
            min="1"
            max="31"
            value={workingDaysInput}
            onChange={(e) => setWorkingDaysInput(e.target.value)}
            className="w-16 px-2.5 py-1.5 text-xs font-mono border border-stone-300 rounded-md text-center"
            aria-label="Custom monthly working days"
          />
          <button
            type="submit"
            disabled={savingWorkingDays || !status.connected || !settingsWorkingDaysChanged}
            className="px-3 py-1.5 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-40 whitespace-nowrap"
          >
            {savingWorkingDays ? 'Saving...' : 'Save Default'}
          </button>
        </form>
      </div>

      {/* 4-Column Payroll Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-stone-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Active Staff</div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
            {monthTotals.activeCount}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 tabular-nums">
            Base payroll: <span className="font-mono">{formatCurrency(monthTotals.baseTotal, currency)}</span>
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Advances Taken ({formatMonthLabel(activeMonth)})
          </div>
          <div className="mt-2 text-2xl font-semibold text-stone-900 font-mono tabular-nums">
            {formatCurrency(monthTotals.advancesTotal, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500">Auto-subtracted on settlement</div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">
            Total Paid ({formatMonthLabel(activeMonth)})
          </div>
          <div className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatCurrency(monthTotals.totalPaid, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 font-mono tabular-nums">
            Cash: {formatCurrency(monthTotals.paidCash, currency)} · Bank:{' '}
            {formatCurrency(monthTotals.paidBank, currency)}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs font-medium text-stone-500">Pending Net Balance</div>
          <div
            className={`mt-2 text-2xl font-semibold font-mono tabular-nums ${
              monthTotals.pendingTotal > 0 ? 'text-amber-700' : 'text-stone-900'
            }`}
          >
            {formatCurrency(monthTotals.pendingTotal, currency)}
          </div>
          <div className="mt-1.5 text-xs text-stone-500 font-mono tabular-nums">
            Live Cash: {formatCurrency(cashBankSummary.cashInHand, currency)} · Bank:{' '}
            {formatCurrency(cashBankSummary.bankBalance, currency)}
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="border-b border-stone-200 flex items-center gap-6 overflow-x-auto">
        {(
          [
            { id: 'payroll', label: `Monthly Payroll (${formatMonthLabel(activeMonth)})` },
            { id: 'staff', label: `Staff Directory (${staffList.length})` },
            { id: 'history', label: `Salary & Advance History (${salaryRecords.length})` },
          ] as const
        ).map((tab) => {
          const isActive = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                isActive
                  ? 'border-stone-900 text-stone-900'
                  : 'border-transparent text-stone-500 hover:text-stone-800'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab 1: Monthly Payroll & Status */}
      {subTab === 'payroll' && (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          {monthlySummaries.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <div className="text-sm font-medium text-stone-800">No staff members added yet</div>
              <p className="text-xs text-stone-500 max-w-md mx-auto">
                Add your baristas, trainers, and assistants to track monthly salaries, absent day deductions, overtime bonuses, and advances.
              </p>
              <button
                type="button"
                onClick={openAddStaffModal}
                disabled={!status.connected}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add First Staff Member</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                    <th className="py-2.5 px-5">Staff Member</th>
                    <th className="py-2.5 px-4 text-right">Base Salary</th>
                    <th className="py-2.5 px-4">Leave / OT Adjustments</th>
                    <th className="py-2.5 px-4 text-right">Advances</th>
                    <th className="py-2.5 px-4 text-right">Total Paid</th>
                    <th className="py-2.5 px-4 text-right">Remaining</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {monthlySummaries.map((row) => {
                    const perDay = Math.round(row.baseSalary / Math.max(1, defaultWorkingDays));
                    const statusColor =
                      row.status === 'Paid'
                        ? 'text-emerald-700'
                        : row.status === 'Partial'
                        ? 'text-amber-700'
                        : 'text-stone-500';

                    return (
                      <tr key={row.staff.id} className="hover:bg-stone-50/70 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="font-medium text-stone-900">{row.staff.staff_name}</div>
                          <div className="text-xs text-stone-500">
                            {row.staff.role}
                            {row.staff.status === 'Inactive' ? ' · Inactive' : ''}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="font-mono font-medium text-stone-900 tabular-nums">
                            {formatCurrency(row.baseSalary, currency)}
                          </div>
                          <div className="text-xs text-stone-500 font-mono tabular-nums">
                            {formatCurrency(perDay, currency)}/day
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-stone-600">
                          {row.leaveDeduction === 0 && row.overtimeBonus === 0 ? (
                            <span className="text-stone-400">—</span>
                          ) : (
                            <div className="space-y-0.5 font-mono tabular-nums">
                              {row.leaveDeduction > 0 && (
                                <div className="text-red-700">
                                  -{formatCurrency(row.leaveDeduction, currency)}
                                  {row.absentDays > 0 ? ` (${row.absentDays}d leave)` : ''}
                                </div>
                              )}
                              {row.overtimeBonus > 0 && (
                                <div className="text-emerald-700">
                                  +{formatCurrency(row.overtimeBonus, currency)}
                                  {row.overtimeHours > 0 ? ` (${row.overtimeHours}h OT)` : ''}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-stone-700 whitespace-nowrap tabular-nums">
                          {row.advancesTaken > 0 ? formatCurrency(row.advancesTaken, currency) : '—'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-medium text-stone-900 whitespace-nowrap tabular-nums">
                          {formatCurrency(row.totalCashPaid, currency)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono font-medium whitespace-nowrap tabular-nums text-stone-900">
                          {formatCurrency(row.remainingBalance, currency)}
                        </td>
                        <td className={`py-3.5 px-4 text-xs font-semibold whitespace-nowrap ${statusColor}`}>
                          {row.status}
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openPayoutModal('Advance', row.staff.id)}
                              disabled={!status.connected}
                              className="px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                            >
                              Advance
                            </button>
                            <button
                              type="button"
                              onClick={() => openPayoutModal('Overtime Bonus', row.staff.id)}
                              disabled={!status.connected}
                              className="px-2.5 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                            >
                              OT Bonus
                            </button>
                            <button
                              type="button"
                              onClick={() => openPayoutModal('Salary', row.staff.id)}
                              disabled={!status.connected}
                              className="px-2.5 py-1.5 text-xs font-medium text-white bg-stone-900 rounded-md hover:bg-stone-800"
                            >
                              {row.status === 'Paid' ? 'Add Payout' : 'Pay Salary'}
                            </button>
                          </div>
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

      {/* Tab 2: Staff Directory */}
      {subTab === 'staff' && (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-stone-900">Staff Directory</h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Deactivating or removing staff preserves all historical salary and advance records.
              </p>
            </div>
            <button
              type="button"
              onClick={openAddStaffModal}
              disabled={!status.connected}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Add Staff</span>
            </button>
          </div>

          {staffList.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No staff members in Staff_List yet. Click Add Staff to get started.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                    <th className="py-2.5 px-5">Staff Name</th>
                    <th className="py-2.5 px-4">Role / Position</th>
                    <th className="py-2.5 px-4 text-right">Monthly Base Salary</th>
                    <th className="py-2.5 px-4">Join Date</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Notes</th>
                    <th className="py-2.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {staffList.map((member) => (
                    <tr key={member.id} className="hover:bg-stone-50/70 transition-colors">
                      <td className="py-3 px-5 font-medium text-stone-900">{member.staff_name}</td>
                      <td className="py-3 px-4 text-stone-600">{member.role}</td>
                      <td className="py-3 px-4 text-right font-mono font-medium text-stone-900 whitespace-nowrap tabular-nums">
                        {formatCurrency(member.monthly_base_salary, currency)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-stone-600 whitespace-nowrap tabular-nums">
                        {formatDateShort(member.join_date)}
                      </td>
                      <td
                        className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${
                          member.status === 'Active' ? 'text-emerald-700' : 'text-stone-500'
                        }`}
                      >
                        {member.status}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-500 max-w-xs truncate">
                        {member.notes || '—'}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {confirmDeleteStaffId === member.id ? (
                          <div className="inline-flex items-center gap-2 text-xs">
                            <span className="text-stone-500">Keep past records &amp; remove?</span>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleDeleteStaff(member.id, member.staff_name)}
                              className="font-semibold text-red-700 hover:underline"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStaffId(null)}
                              className="text-stone-500 hover:text-stone-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openEditStaffModal(member)}
                              className="text-stone-500 hover:text-stone-900"
                              title="Edit staff"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleToggleStaffStatus(member)}
                              className="text-stone-500 hover:text-stone-900"
                              title={
                                member.status === 'Active' ? 'Deactivate staff' : 'Activate staff'
                              }
                            >
                              {member.status === 'Active' ? (
                                <UserX className="w-4 h-4" />
                              ) : (
                                <UserCheck className="w-4 h-4 text-emerald-700" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStaffId(member.id)}
                              className="text-stone-400 hover:text-red-700"
                              title="Remove from directory"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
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

      {/* Tab 3: Salary & Advance History */}
      {subTab === 'history' && (
        <div className="bg-white border border-stone-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={historyMonthFilter}
                onChange={(e) => setHistoryMonthFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-stone-300 rounded-md bg-white text-stone-800"
              >
                <option value="All">All Months</option>
                {fyMonths.map((ym) => (
                  <option key={ym} value={ym}>
                    {formatMonthLabel(ym)}
                  </option>
                ))}
              </select>

              <select
                value={historyStaffFilter}
                onChange={(e) => setHistoryStaffFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-stone-300 rounded-md bg-white text-stone-800"
              >
                <option value="All">All Staff</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.staff_name}
                  </option>
                ))}
              </select>

              <select
                value={historyTypeFilter}
                onChange={(e) =>
                  setHistoryTypeFilter(e.target.value as 'All' | SalaryRecordType)
                }
                className="px-3 py-1.5 text-xs border border-stone-300 rounded-md bg-white text-stone-800"
              >
                <option value="All">All Types</option>
                <option value="Salary">Salary Settlements</option>
                <option value="Advance">Salary Advances</option>
                <option value="Overtime Bonus">Overtime Bonuses</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleExportHistoryCsv}
              disabled={filteredHistory.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-500">
              No salary, advance, or overtime payouts match the selected filters.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 bg-stone-50 text-xs font-medium text-stone-500">
                    <th className="py-2.5 px-5">Date / Month</th>
                    <th className="py-2.5 px-4">Staff &amp; Type</th>
                    <th className="py-2.5 px-4">Breakdown (Leave / OT / Advance)</th>
                    <th className="py-2.5 px-4">Area &amp; Method</th>
                    <th className="py-2.5 px-4 text-right">Net Paid</th>
                    <th className="py-2.5 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 text-sm">
                  {filteredHistory.map((rec: SalaryRecord) => (
                    <tr key={rec.id} className="hover:bg-stone-50/70 transition-colors">
                      <td className="py-3 px-5 whitespace-nowrap">
                        <div className="font-mono text-xs text-stone-900 tabular-nums">
                          {formatDateShort(rec.date)}
                        </div>
                        <div className="text-xs text-stone-500">{formatMonthLabel(rec.month)}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-stone-900">{rec.staff_name}</div>
                        <div
                          className={`text-xs font-medium ${
                            rec.record_type === 'Advance'
                              ? 'text-amber-700'
                              : rec.record_type === 'Overtime Bonus'
                              ? 'text-emerald-700'
                              : 'text-stone-600'
                          }`}
                        >
                          {rec.record_type === 'Advance'
                            ? 'Salary Advance'
                            : rec.record_type === 'Overtime Bonus'
                            ? 'Overtime Bonus'
                            : 'Salary Settlement'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-600">
                        {rec.record_type === 'Advance' ? (
                          <span>{rec.notes || 'Advance payout'}</span>
                        ) : rec.record_type === 'Overtime Bonus' ? (
                          <div className="space-y-0.5 font-mono tabular-nums">
                            <div>
                              OT +{formatCurrency(rec.overtime_bonus || rec.net_paid, currency)}
                              {rec.overtime_hours > 0 ? ` (${rec.overtime_hours}h)` : ''}
                            </div>
                            {rec.notes && <div className="font-sans text-stone-500">{rec.notes}</div>}
                          </div>
                        ) : (
                          <div className="space-y-0.5 font-mono tabular-nums">
                            <div>
                              Base {formatCurrency(rec.base_salary, currency)}
                              {rec.overtime_bonus > 0
                                ? ` · OT +${formatCurrency(rec.overtime_bonus, currency)} (${rec.overtime_hours}h)`
                                : ''}
                              {rec.leave_deduction > 0
                                ? ` · Leave -${formatCurrency(rec.leave_deduction, currency)} (${rec.absent_days}d)`
                                : ''}
                              {rec.advance_taken > 0
                                ? ` · Adv -${formatCurrency(rec.advance_taken, currency)}`
                                : ''}
                            </div>
                            {rec.notes && (
                              <div className="font-sans text-stone-500">{rec.notes}</div>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-stone-500">
                        <div>{rec.business_line}</div>
                        <div>
                          {rec.payment_method} (
                          {classifyPaymentAccount(rec.payment_method) === 'Cash' ? 'Cash' : 'Bank'})
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold text-stone-900 whitespace-nowrap tabular-nums">
                        {formatCurrency(rec.net_paid, currency)}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {confirmDeleteSalaryId === rec.id ? (
                          <div className="inline-flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleDeleteSalaryRecord(rec.id)}
                              className="font-semibold text-red-700 hover:underline"
                            >
                              Confirm Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSalaryId(null)}
                              className="text-stone-500 hover:text-stone-800"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => openEditSalaryModal(rec)}
                              className="text-stone-400 hover:text-stone-900"
                              title="Edit payroll record and recalculate Cash/Bank & Expenses"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSalaryId(rec.id)}
                              className="text-stone-400 hover:text-red-700"
                              title="Delete record and synced expense"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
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

      {/* Modal 1: Add / Edit Staff */}
      {staffModalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-950/40 flex items-center justify-center p-4">
          <div className="bg-white border border-stone-200 rounded-lg w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-stone-900">
                {editingStaff ? 'Edit Staff Member' : 'Add Staff Member'}
              </h2>
              <button
                type="button"
                onClick={() => setStaffModalOpen(false)}
                className="text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">Staff Name</label>
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="e.g. Aarav Shrestha"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Role / Position
                  </label>
                  <input
                    type="text"
                    required
                    list="staff-role-suggestions"
                    value={staffRole}
                    onChange={(e) => setStaffRole(e.target.value)}
                    placeholder="e.g. Barista, Trainer"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                  <datalist id="staff-role-suggestions">
                    {ROLE_SUGGESTIONS.map((roleOpt) => (
                      <option key={roleOpt} value={roleOpt} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Monthly Base Salary ({currency})
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    value={staffBaseSalary}
                    onChange={(e) => setStaffBaseSalary(e.target.value)}
                    placeholder="22000"
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Join Date
                  </label>
                  <input
                    type="date"
                    required
                    value={staffJoinDate}
                    onChange={(e) => setStaffJoinDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">Status</label>
                  <select
                    value={staffStatus}
                    onChange={(e) => setStaffStatus(e.target.value as StaffStatus)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-600 mb-1">
                  Notes (optional)
                </label>
                <input
                  type="text"
                  value={staffNotes}
                  onChange={(e) => setStaffNotes(e.target.value)}
                  placeholder="Shift schedule or contact info"
                  className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setStaffModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : editingStaff ? 'Save Changes' : 'Add Staff'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Record / Edit Salary, Advance or Overtime Bonus */}
      {payoutModalOpen && (
        <div className="fixed inset-0 z-50 bg-stone-950/40 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white border border-stone-200 rounded-lg w-full max-w-2xl overflow-hidden my-6">
            <div className="px-5 py-4 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-semibold text-stone-900">
                  {editingSalaryRecord ? 'Edit ' : ''}
                  {payoutType === 'Advance'
                    ? 'Salary Advance'
                    : payoutType === 'Overtime Bonus'
                    ? 'Overtime Bonus Payout'
                    : 'Monthly Salary Settlement'}
                </h2>
                <div className="inline-flex border border-stone-300 rounded-md overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setPayoutType('Salary');
                      recalcSettlementOnStaffOrMonthChange(payoutStaffId, payoutMonth, 'Salary');
                    }}
                    className={`px-2.5 py-1 font-medium ${
                      payoutType === 'Salary'
                        ? 'bg-stone-900 text-white'
                        : 'bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    Salary
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPayoutType('Advance');
                      setAmountPayingNow('');
                    }}
                    className={`px-2.5 py-1 font-medium ${
                      payoutType === 'Advance'
                        ? 'bg-stone-900 text-white'
                        : 'bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    Advance
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPayoutType('Overtime Bonus');
                      recalcSettlementOnStaffOrMonthChange(
                        payoutStaffId,
                        payoutMonth,
                        'Overtime Bonus'
                      );
                    }}
                    className={`px-2.5 py-1 font-medium ${
                      payoutType === 'Overtime Bonus'
                        ? 'bg-stone-900 text-white'
                        : 'bg-white text-stone-600 hover:bg-stone-50'
                    }`}
                  >
                    Overtime Bonus
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPayoutModalOpen(false);
                  setEditingSalaryRecord(null);
                }}
                className="text-stone-400 hover:text-stone-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitPayout} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Payout Date (AD · {settings.fy_label})
                  </label>
                  <input
                    type="date"
                    required
                    min={settings.fy_start_date}
                    max={settings.fy_end_date}
                    value={payoutDate}
                    onChange={(e) => setPayoutDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    For Month ({settings.fy_label})
                  </label>
                  <select
                    value={payoutMonth}
                    onChange={(e) => {
                      setPayoutMonth(e.target.value);
                      recalcSettlementOnStaffOrMonthChange(
                        payoutStaffId,
                        e.target.value,
                        payoutType
                      );
                    }}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {fyMonths.length === 0 ? (
                      <option value={payoutMonth}>{formatMonthLabel(payoutMonth)}</option>
                    ) : (
                      fyMonths.map((ym) => (
                        <option key={ym} value={ym}>
                          {formatMonthLabel(ym)}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Staff Member
                  </label>
                  <select
                    required
                    value={payoutStaffId}
                    onChange={(e) => {
                      setPayoutStaffId(e.target.value);
                      recalcSettlementOnStaffOrMonthChange(e.target.value, payoutMonth, payoutType);
                    }}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.staff_name} ({s.role})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {payoutType === 'Salary' ? (
                <>
                  {/* Working days & Leave Deduction */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-stone-100">
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Working Days (Rate: {formatCurrency(Math.round(modalPerDayRate), currency)}/d)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={modalWorkingDays}
                        onChange={(e) => handleModalWorkingDaysChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Absent / Unpaid Leave Days
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={absentDays}
                        onChange={(e) => handleAbsentDaysChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Leave Deduction ({currency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={leaveDeduction}
                        onChange={(e) => handleLeaveDeductionDirectChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>
                  </div>

                  {/* Overtime Bonus */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Additional Overtime Hours
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={overtimeHours}
                        onChange={(e) => handleOvertimeHoursChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        OT Hourly Rate ({currency}/hr)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={overtimeHourlyRate}
                        onChange={(e) => handleOvertimeRateChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Additional Overtime Bonus ({currency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={overtimeBonus}
                        onChange={(e) => handleOvertimeBonusDirectChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>
                  </div>

                  {/* Advance Subtracted & Paying Now */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Salary Advance Already Paid ({formatMonthLabel(payoutMonth)})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={advanceTakenInput}
                        onChange={(e) => handleAdvanceTakenChange(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-stone-600 mb-1">
                        Remaining Net Cash/Bank Paying Now ({currency})
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        required
                        value={amountPayingNow}
                        onChange={(e) => setAmountPayingNow(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono font-semibold border border-stone-900 rounded-md"
                      />
                    </div>
                  </div>

                  {/* Transparent Net Payable Breakdown */}
                  <div className="bg-stone-50 border border-stone-200 rounded-md p-3.5 text-xs space-y-1.5">
                    <div className="font-semibold text-stone-800">
                      Net Payable Calculation (Zero Double-Counting)
                    </div>
                    <div className="font-mono tabular-nums text-stone-700 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>Base {formatCurrency(modalBaseSalary, currency)}</span>
                      <span className="text-emerald-700">
                        + OT {formatCurrency(otBonusNum + priorModalContext.priorOt, currency)}
                      </span>
                      <span className="text-red-700">
                        − Leave {formatCurrency(leaveDedNum + priorModalContext.priorLeave, currency)}
                      </span>
                      <span className="text-amber-700">
                        − Advance {formatCurrency(advTakenNum, currency)}
                      </span>
                      {priorModalContext.priorOtPaid > 0 && (
                        <span className="text-stone-600">
                          − OT Paid Separately {formatCurrency(priorModalContext.priorOtPaid, currency)}
                        </span>
                      )}
                      {priorModalContext.priorSalaryPaid > 0 && (
                        <span className="text-stone-600">
                          − Prior Salary Paid {formatCurrency(priorModalContext.priorSalaryPaid, currency)}
                        </span>
                      )}
                      <span>=</span>
                      <span className="font-semibold text-stone-900">
                        Net Payable Now {formatCurrency(computedNetPayableBalance, currency)}
                      </span>
                    </div>
                  </div>
                </>
              ) : payoutType === 'Overtime Bonus' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-stone-100">
                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Overtime Hours
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={overtimeHours}
                      onChange={(e) => handleOvertimeHoursChange(e.target.value)}
                      placeholder="4"
                      className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      OT Hourly Rate ({currency}/hr)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={overtimeHourlyRate}
                      onChange={(e) => handleOvertimeRateChange(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono border border-stone-300 rounded-md"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-600 mb-1">
                      Overtime Bonus Amount ({currency})
                    </label>
                    <input
                      type="number"
                      required
                      min="1"
                      step="any"
                      value={amountPayingNow}
                      onChange={(e) => {
                        setAmountPayingNow(e.target.value);
                        setOvertimeBonus(e.target.value);
                      }}
                      placeholder="1500"
                      className="w-full px-3 py-2 text-sm font-mono font-semibold border border-stone-900 rounded-md"
                    />
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t border-stone-100">
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Advance Amount ({currency})
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    step="any"
                    value={amountPayingNow}
                    onChange={(e) => setAmountPayingNow(e.target.value)}
                    placeholder="5000"
                    className="w-full px-3 py-2 text-sm font-mono font-semibold border border-stone-900 rounded-md"
                  />
                  <p className="mt-1.5 text-xs text-stone-500">
                    Deducts immediately from Cash/Bank and logs to Staff Salary / Payroll Expenses. Automatically subtracted when settling monthly salary.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-stone-100">
                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Expense Business Area
                  </label>
                  <select
                    value={payoutBusinessLine}
                    onChange={(e) => setPayoutBusinessLine(e.target.value as BusinessLine)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {BUSINESS_LINES.map((bl) => (
                      <option key={bl} value={bl}>
                        {bl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Payment Method (Cash vs Bank)
                  </label>
                  <select
                    value={payoutMethod}
                    onChange={(e) => setPayoutMethod(e.target.value as PaymentMethod)}
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md bg-white"
                  >
                    {PAYMENT_METHODS.map((pm) => (
                      <option key={pm} value={pm}>
                        {pm === 'Cash' ? 'Cash (Cash in Hand)' : `${pm} (Bank)`}
                      </option>
                    ))}
                  </select>
                  <div className="mt-1 text-[11px] text-stone-500 font-mono tabular-nums">
                    {classifyPaymentAccount(payoutMethod) === 'Cash'
                      ? `Cash in Hand: ${formatCurrency(cashBankSummary.cashInHand, currency)}`
                      : `Bank Balance: ${formatCurrency(cashBankSummary.bankBalance, currency)}`}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-600 mb-1">
                    Notes (optional)
                  </label>
                  <input
                    type="text"
                    value={payoutNotes}
                    onChange={(e) => setPayoutNotes(e.target.value)}
                    placeholder="Remarks or bank ref"
                    className="w-full px-3 py-2 text-sm border border-stone-300 rounded-md"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <span className="text-xs text-stone-500">
                  Syncs net cash-out to Cash/Bank &amp; Expenses → Staff Salary / Payroll without double-counting.
                </span>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPayoutModalOpen(false);
                      setEditingSalaryRecord(null);
                    }}
                    className="px-4 py-2 text-sm font-medium text-stone-700 bg-white border border-stone-300 rounded-md hover:bg-stone-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="px-4 py-2 text-sm font-medium bg-stone-900 text-white rounded-md hover:bg-stone-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    {submitting
                      ? 'Saving...'
                      : editingSalaryRecord
                      ? 'Update Payroll Record'
                      : payoutType === 'Advance'
                      ? 'Save Salary Advance'
                      : payoutType === 'Overtime Bonus'
                      ? 'Save Overtime Bonus'
                      : 'Confirm Salary Payout'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
