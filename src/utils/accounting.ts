import type {
  BusinessLine,
  CashBankAccount,
  CashBankEntry,
  CreditPayment,
  FinancialYearSettings,
  Transaction,
} from '../types.ts';
import { isWithinDateRange } from './format.ts';

export function getTransactionInitialPaid(
  tx: Transaction,
  laterPaymentsByTx: Map<string, number>
): number {
  if (tx.type !== 'Income') return 0;
  const due = Math.max(0, tx.due_amount ?? 0);
  const cumulativePaid =
    tx.paid_amount !== undefined ? Math.max(0, tx.paid_amount) : Math.max(0, tx.amount - due);
  const laterPaid = laterPaymentsByTx.get(tx.id) || 0;
  return Math.max(0, Number((cumulativePaid - laterPaid).toFixed(2)));
}

export function buildLaterPaymentsMap(creditPayments: CreditPayment[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const p of creditPayments) {
    map.set(p.transaction_id, Number(((map.get(p.transaction_id) || 0) + p.amount_paid).toFixed(2)));
  }
  return map;
}

export interface PeriodTotals {
  billed: number;
  received: number;
  expenses: number;
  netCollected: number;
  netBilled: number;
  remainingDue: number;
}

export function computePeriodTotals(
  transactions: Transaction[],
  creditPayments: CreditPayment[],
  laterPaymentsByTx: Map<string, number>,
  startDate: string,
  endDate: string,
  monthPrefix?: string,
  businessLine?: BusinessLine
): PeriodTotals {
  let billed = 0;
  let initialReceived = 0;
  let expenses = 0;
  let remainingDue = 0;

  for (const tx of transactions) {
    if (!isWithinDateRange(tx.date, startDate, endDate)) continue;
    if (monthPrefix && !tx.date.startsWith(monthPrefix)) continue;
    if (businessLine && tx.business_line !== businessLine) continue;

    if (tx.type === 'Income') {
      billed += tx.amount;
      initialReceived += getTransactionInitialPaid(tx, laterPaymentsByTx);
      if (tx.business_line === 'Coffee Beans' || tx.business_line === 'Gadgets & Machines') {
        remainingDue += Math.max(0, tx.due_amount ?? 0);
      }
    } else {
      expenses += tx.amount;
    }
  }

  let laterReceived = 0;
  for (const p of creditPayments) {
    if (!isWithinDateRange(p.date, startDate, endDate)) continue;
    if (monthPrefix && !p.date.startsWith(monthPrefix)) continue;
    if (businessLine && p.business_line !== businessLine) continue;
    laterReceived += p.amount_paid;
  }

  const received = Number((initialReceived + laterReceived).toFixed(2));
  const billedRounded = Number(billed.toFixed(2));
  const expensesRounded = Number(expenses.toFixed(2));
  const dueRounded = Number(remainingDue.toFixed(2));

  return {
    billed: billedRounded,
    received,
    expenses: expensesRounded,
    netCollected: Number((received - expensesRounded).toFixed(2)),
    netBilled: Number((billedRounded - expensesRounded).toFixed(2)),
    remainingDue: dueRounded,
  };
}

export interface UnifiedProfitSummary {
  collectedSalesIncome: number;
  collectedCourseIncome: number;
  totalCollectedIncome: number;
  purchasesExpenses: number;
  redCherryExpenses: number;
  staffPayrollExpenses: number;
  otherExpenses: number;
  totalExpenses: number;
  netProfit: number;
  marginPercent: number;
  billedTotal: number;
  unpaidSalesDueInPeriod: number;
}

export function computeUnifiedProfit(
  transactions: Transaction[],
  creditPayments: CreditPayment[],
  laterPaymentsByTx: Map<string, number>,
  startDate: string,
  endDate: string,
  monthPrefix?: string
): UnifiedProfitSummary {
  let initialSalesCollected = 0;
  let collectedCourseIncome = 0;
  let billedTotal = 0;
  let unpaidSalesDueInPeriod = 0;

  let purchasesExpenses = 0;
  let redCherryExpenses = 0;
  let staffPayrollExpenses = 0;
  let otherExpenses = 0;

  for (const tx of transactions) {
    if (!isWithinDateRange(tx.date, startDate, endDate)) continue;
    if (monthPrefix && !tx.date.startsWith(monthPrefix)) continue;

    if (tx.type === 'Income') {
      billedTotal += tx.amount;
      const initialPaid = getTransactionInitialPaid(tx, laterPaymentsByTx);
      if (tx.business_line === 'Barista Institute') {
        collectedCourseIncome += initialPaid;
      } else {
        initialSalesCollected += initialPaid;
        if (tx.business_line === 'Coffee Beans' || tx.business_line === 'Gadgets & Machines') {
          unpaidSalesDueInPeriod += Math.max(0, tx.due_amount ?? 0);
        }
      }
    } else {
      if (tx.category === 'Inventory / Stock Purchases') {
        purchasesExpenses += tx.amount;
      } else if (tx.category === 'Red Cherry Expenses') {
        redCherryExpenses += tx.amount;
      } else if (tx.category === 'Staff Salary / Payroll' || tx.category === 'Salaries') {
        staffPayrollExpenses += tx.amount;
      } else {
        otherExpenses += tx.amount;
      }
    }
  }

  let laterCreditCollected = 0;
  for (const p of creditPayments) {
    if (!isWithinDateRange(p.date, startDate, endDate)) continue;
    if (monthPrefix && !p.date.startsWith(monthPrefix)) continue;
    laterCreditCollected += p.amount_paid;
  }

  const collectedSalesIncome = Number((initialSalesCollected + laterCreditCollected).toFixed(2));
  const collectedCourseRounded = Number(collectedCourseIncome.toFixed(2));
  const totalCollectedIncome = Number((collectedSalesIncome + collectedCourseRounded).toFixed(2));

  const purchasesRounded = Number(purchasesExpenses.toFixed(2));
  const redCherryRounded = Number(redCherryExpenses.toFixed(2));
  const staffPayrollRounded = Number(staffPayrollExpenses.toFixed(2));
  const otherRounded = Number(otherExpenses.toFixed(2));
  const totalExpenses = Number(
    (purchasesRounded + redCherryRounded + staffPayrollRounded + otherRounded).toFixed(2)
  );

  const netProfit = Number((totalCollectedIncome - totalExpenses).toFixed(2));
  const marginPercent =
    totalCollectedIncome > 0
      ? Math.round((netProfit / totalCollectedIncome) * 1000) / 10
      : 0;

  return {
    collectedSalesIncome,
    collectedCourseIncome: collectedCourseRounded,
    totalCollectedIncome,
    purchasesExpenses: purchasesRounded,
    redCherryExpenses: redCherryRounded,
    staffPayrollExpenses: staffPayrollRounded,
    otherExpenses: otherRounded,
    totalExpenses,
    netProfit,
    marginPercent,
    billedTotal: Number(billedTotal.toFixed(2)),
    unpaidSalesDueInPeriod: Number(unpaidSalesDueInPeriod.toFixed(2)),
  };
}

export function classifyPaymentAccount(paymentMethod: string): CashBankAccount {
  const m = (paymentMethod || '').trim().toLowerCase();
  if (!m || m === 'cash') return 'Cash';
  return 'Bank';
}

export interface CashBankSummary {
  openingCash: number;
  openingBank: number;
  collectedSalesCash: number;
  collectedSalesBank: number;
  collectedCourseCash: number;
  collectedCourseBank: number;
  expensesCash: number;
  expensesBank: number;
  transfersCashToBank: number;
  transfersBankToCash: number;
  ownerCapitalCash: number;
  ownerCapitalBank: number;
  ownerDrawingsCash: number;
  ownerDrawingsBank: number;
  totalOwnerCapitalIn: number;
  totalOwnerDrawingsOut: number;
  netOwnerContribution: number;
  cashInHand: number;
  bankBalance: number;
  totalLiquidBalance: number;
}

export function computeCashBankSummary(
  settings: FinancialYearSettings,
  transactions: Transaction[],
  creditPayments: CreditPayment[],
  laterPaymentsByTx: Map<string, number>,
  cashBankEntries: CashBankEntry[]
): CashBankSummary {
  const openingCash = Number((settings.opening_cash_balance ?? 0).toFixed(2));
  const openingBank = Number((settings.opening_bank_balance ?? 0).toFixed(2));
  const startDate = settings.fy_start_date;
  const endDate = settings.fy_end_date;

  let collectedSalesCash = 0;
  let collectedSalesBank = 0;
  let collectedCourseCash = 0;
  let collectedCourseBank = 0;
  let expensesCash = 0;
  let expensesBank = 0;

  for (const tx of transactions) {
    if (!isWithinDateRange(tx.date, startDate, endDate)) continue;
    const acct = classifyPaymentAccount(tx.payment_method);

    if (tx.type === 'Income') {
      const paid = getTransactionInitialPaid(tx, laterPaymentsByTx);
      if (paid <= 0) continue;
      if (tx.business_line === 'Barista Institute') {
        if (acct === 'Cash') collectedCourseCash += paid;
        else collectedCourseBank += paid;
      } else {
        if (acct === 'Cash') collectedSalesCash += paid;
        else collectedSalesBank += paid;
      }
    } else {
      if (acct === 'Cash') expensesCash += tx.amount;
      else expensesBank += tx.amount;
    }
  }

  for (const p of creditPayments) {
    if (!isWithinDateRange(p.date, startDate, endDate)) continue;
    const acct = classifyPaymentAccount(p.payment_method);
    if (acct === 'Cash') collectedSalesCash += p.amount_paid;
    else collectedSalesBank += p.amount_paid;
  }

  let transfersCashToBank = 0;
  let transfersBankToCash = 0;
  let ownerCapitalCash = 0;
  let ownerCapitalBank = 0;
  let ownerDrawingsCash = 0;
  let ownerDrawingsBank = 0;

  for (const entry of cashBankEntries) {
    if (!isWithinDateRange(entry.date, startDate, endDate)) continue;
    const amt = Math.max(0, entry.amount);
    if (entry.entry_type === 'Cash to Bank') {
      transfersCashToBank += amt;
    } else if (entry.entry_type === 'Bank to Cash') {
      transfersBankToCash += amt;
    } else if (entry.entry_type === 'Owner Capital In') {
      if (entry.account === 'Bank') ownerCapitalBank += amt;
      else ownerCapitalCash += amt;
    } else if (entry.entry_type === 'Owner Drawings Out') {
      if (entry.account === 'Bank') ownerDrawingsBank += amt;
      else ownerDrawingsCash += amt;
    }
  }

  const totalOwnerCapitalIn = Number((ownerCapitalCash + ownerCapitalBank).toFixed(2));
  const totalOwnerDrawingsOut = Number((ownerDrawingsCash + ownerDrawingsBank).toFixed(2));
  const netOwnerContribution = Number((totalOwnerCapitalIn - totalOwnerDrawingsOut).toFixed(2));

  const cashInHand = Number(
    (
      openingCash +
      collectedSalesCash +
      collectedCourseCash -
      expensesCash +
      ownerCapitalCash -
      ownerDrawingsCash -
      transfersCashToBank +
      transfersBankToCash
    ).toFixed(2)
  );

  const bankBalance = Number(
    (
      openingBank +
      collectedSalesBank +
      collectedCourseBank -
      expensesBank +
      ownerCapitalBank -
      ownerDrawingsBank +
      transfersCashToBank -
      transfersBankToCash
    ).toFixed(2)
  );

  const totalLiquidBalance = Number((cashInHand + bankBalance).toFixed(2));

  return {
    openingCash,
    openingBank,
    collectedSalesCash: Number(collectedSalesCash.toFixed(2)),
    collectedSalesBank: Number(collectedSalesBank.toFixed(2)),
    collectedCourseCash: Number(collectedCourseCash.toFixed(2)),
    collectedCourseBank: Number(collectedCourseBank.toFixed(2)),
    expensesCash: Number(expensesCash.toFixed(2)),
    expensesBank: Number(expensesBank.toFixed(2)),
    transfersCashToBank: Number(transfersCashToBank.toFixed(2)),
    transfersBankToCash: Number(transfersBankToCash.toFixed(2)),
    ownerCapitalCash: Number(ownerCapitalCash.toFixed(2)),
    ownerCapitalBank: Number(ownerCapitalBank.toFixed(2)),
    ownerDrawingsCash: Number(ownerDrawingsCash.toFixed(2)),
    ownerDrawingsBank: Number(ownerDrawingsBank.toFixed(2)),
    totalOwnerCapitalIn,
    totalOwnerDrawingsOut,
    netOwnerContribution,
    cashInHand,
    bankBalance,
    totalLiquidBalance,
  };
}


