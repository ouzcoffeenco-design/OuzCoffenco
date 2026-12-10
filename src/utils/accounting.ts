import type { BusinessLine, CreditPayment, Transaction } from '../types.ts';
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
