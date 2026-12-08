import type { BankLoan, LoanInstallmentState } from "../types/bank";
import { GAME_DAYS_PER_MONTH } from "./gameCalendar";

const money = (value: number): number =>
  Number((Math.round((Number.isFinite(value) ? value : 0) * 100) / 100).toFixed(2));
const nonNegativeMoney = (value: number): number => money(Math.max(0, value));
const isActive = (loan: BankLoan): boolean =>
  loan.status === "active" || loan.status === "ACTIVE";
const gameDay = (value: number): number =>
  Number.isFinite(value) ? Math.floor(value) : 0;

export type InstallmentSnapshot = {
  loan: BankLoan;
  due: boolean;
  dueGameDay: number | null;
  installmentDue: number;
  amountPaid: number;
  remainingAmount: number;
  interestDue: number;
};

export type LoanPaymentResult = {
  loan: BankLoan;
  amountApplied: number;
  interestPaid: number;
  principalPaid: number;
  installmentCompleted: boolean;
  remainingInstallment: number;
  paidOff: boolean;
};

export type AutomaticPaymentResult = LoanPaymentResult & {
  requestedAmount: number;
  missedPaymentIncremented: boolean;
};

function validInstallmentState(
  loan: BankLoan,
  dueDay: number,
): LoanInstallmentState | null {
  const state = loan.installmentState;
  if (
    !state ||
    state.dueGameDay !== dueDay ||
    !Number.isFinite(state.interestDue) ||
    !Number.isFinite(state.installmentDue) ||
    !Number.isFinite(state.amountPaid) ||
    state.interestDue < 0 ||
    state.installmentDue < 0 ||
    state.amountPaid < 0
  )
    return null;
  return {
    ...state,
    interestDue: nonNegativeMoney(state.interestDue),
    installmentDue: nonNegativeMoney(state.installmentDue),
    amountPaid: nonNegativeMoney(state.amountPaid),
    missedPaymentRecorded: Boolean(state.missedPaymentRecorded),
  };
}

function createInstallmentState(
  loan: BankLoan,
  dueDay: number,
): LoanInstallmentState {
  const balance = nonNegativeMoney(loan.balance);
  const interestDue = money(
    (balance * Math.max(0, Number(loan.apr) || 0)) / 100 / 12,
  );
  return {
    dueGameDay: dueDay,
    interestDue,
    installmentDue: money(
      Math.min(
        nonNegativeMoney(loan.monthlyPayment),
        money(balance + interestDue),
      ),
    ),
    amountPaid: 0,
    missedPaymentRecorded: false,
  };
}

/**
 * Returns the current due installment and the loan with its due-day state
 * initialized. Interest is fixed once per installment and is assessed before
 * principal allocation. Legacy saves without installmentState are supported.
 */
export function getInstallmentSnapshot(
  loan: BankLoan,
  currentGameDay: number,
): InstallmentSnapshot {
  const dueDayValue = Number(loan.nextDueGameDay);
  const currentDay = gameDay(currentGameDay);
  if (
    !isActive(loan) ||
    !Number.isFinite(dueDayValue) ||
    currentDay < dueDayValue ||
    nonNegativeMoney(loan.balance) <= 0
  ) {
    return {
      loan,
      due: false,
      dueGameDay: Number.isFinite(dueDayValue) ? dueDayValue : null,
      installmentDue: 0,
      amountPaid: 0,
      remainingAmount: 0,
      interestDue: 0,
    };
  }

  const dueDay = Math.floor(dueDayValue);
  const installmentState =
    validInstallmentState(loan, dueDay) || createInstallmentState(loan, dueDay);
  const nextLoan = { ...loan, installmentState };
  const remainingAmount = money(
    Math.max(0, installmentState.installmentDue - installmentState.amountPaid),
  );
  return {
    loan: nextLoan,
    due: true,
    dueGameDay: dueDay,
    installmentDue: installmentState.installmentDue,
    amountPaid: installmentState.amountPaid,
    remainingAmount,
    interestDue: installmentState.interestDue,
  };
}

/** The amount an automatic payment should request, never the original full EMI. */
export function getAutomaticPaymentRequest(
  loan: BankLoan,
  currentGameDay: number,
): number {
  return getInstallmentSnapshot(loan, currentGameDay).remainingAmount;
}

/**
 * Apply a user-entered payment. Before the due game-day this is principal-only;
 * on/after a due day it pays the installment's outstanding interest first,
 * then scheduled principal. Any amount beyond the due installment reduces
 * principal as an extra payment.
 */
export function applyLoanPayment(
  loan: BankLoan,
  amount: number,
  currentGameDay: number,
): LoanPaymentResult {
  const requested = nonNegativeMoney(amount);
  if (!isActive(loan) || requested <= 0 || nonNegativeMoney(loan.balance) <= 0) {
    return {
      loan,
      amountApplied: 0,
      interestPaid: 0,
      principalPaid: 0,
      installmentCompleted: false,
      remainingInstallment: getAutomaticPaymentRequest(loan, currentGameDay),
      paidOff: !isActive(loan) || nonNegativeMoney(loan.balance) <= 0,
    };
  }

  const snapshot = getInstallmentSnapshot(loan, currentGameDay);
  let nextLoan = snapshot.loan;
  let balance = nonNegativeMoney(nextLoan.balance);
  let remainingCash = requested;
  let amountApplied = 0;
  let interestPaid = 0;
  let principalPaid = 0;
  let installmentCompleted = false;

  if (snapshot.due && nextLoan.installmentState) {
    const state = nextLoan.installmentState;
    const remainingInstallment = snapshot.remainingAmount;
    const scheduledPayment = money(Math.min(remainingCash, remainingInstallment));
    const unpaidInterest = money(
      Math.max(0, state.interestDue - Math.min(state.interestDue, state.amountPaid)),
    );
    interestPaid = money(Math.min(scheduledPayment, unpaidInterest));
    const scheduledPrincipal = money(scheduledPayment - interestPaid);
    const appliedPrincipal = money(Math.min(balance, scheduledPrincipal));
    balance = money(balance - appliedPrincipal);
    principalPaid = money(principalPaid + appliedPrincipal);
    amountApplied = money(amountApplied + interestPaid + appliedPrincipal);
    remainingCash = money(remainingCash - interestPaid - appliedPrincipal);

    const amountPaid = money(
      Math.min(state.installmentDue, state.amountPaid + interestPaid + appliedPrincipal),
    );
    installmentCompleted =
      amountPaid >= state.installmentDue || state.installmentDue <= 0;
    if (installmentCompleted) {
      nextLoan = { ...nextLoan, installmentState: undefined };
    } else {
      nextLoan = {
        ...nextLoan,
        installmentState: { ...state, amountPaid },
      };
    }
  }

  // Payments not needed for the scheduled installment are an extra principal
  // reduction, including pre-due manual payments.
  if (remainingCash > 0 && balance > 0) {
    const extraPrincipal = money(Math.min(balance, remainingCash));
    balance = money(balance - extraPrincipal);
    principalPaid = money(principalPaid + extraPrincipal);
    amountApplied = money(amountApplied + extraPrincipal);
  }

  const paidOff = balance <= 0;
  const currentDueState = paidOff ? undefined : nextLoan.installmentState;
  const nextDueGameDay =
    installmentCompleted && !paidOff && snapshot.dueGameDay !== null
      ? snapshot.dueGameDay + GAME_DAYS_PER_MONTH
      : nextLoan.nextDueGameDay;
  nextLoan = {
    ...nextLoan,
    balance: paidOff ? 0 : balance,
    status: paidOff ? "paid_off" : nextLoan.status,
    installmentState: currentDueState,
    nextDueGameDay,
  };

  const remainingInstallment =
    !paidOff && nextLoan.installmentState
      ? money(
          Math.max(
            0,
            nextLoan.installmentState.installmentDue -
              nextLoan.installmentState.amountPaid,
          ),
        )
      : 0;
  return {
    loan: nextLoan,
    amountApplied,
    interestPaid,
    principalPaid,
    installmentCompleted,
    remainingInstallment,
    paidOff,
  };
}

/**
 * Evaluate one automatic payment attempt. A short/zero-funded attempt records a
 * missed payment once on that installment; subsequent evaluation can still
 * request/pay the remainder without incrementing the counter again.
 */
export function evaluateAutomaticPayment(
  loan: BankLoan,
  availableFunds: number,
  currentGameDay: number,
): AutomaticPaymentResult {
  const snapshot = getInstallmentSnapshot(loan, currentGameDay);
  if (!snapshot.due || snapshot.remainingAmount <= 0) {
    return {
      loan: snapshot.loan,
      amountApplied: 0,
      interestPaid: 0,
      principalPaid: 0,
      installmentCompleted: false,
      remainingInstallment: snapshot.remainingAmount,
      paidOff: !isActive(snapshot.loan) || nonNegativeMoney(snapshot.loan.balance) <= 0,
      requestedAmount: 0,
      missedPaymentIncremented: false,
    };
  }

  const requestedAmount = snapshot.remainingAmount;
  const funds = nonNegativeMoney(availableFunds);
  const payment = applyLoanPayment(
    snapshot.loan,
    Math.min(funds, requestedAmount),
    currentGameDay,
  );
  let nextLoan = payment.loan;
  let missedPaymentIncremented = false;
  if (
    payment.remainingInstallment > 0 &&
    nextLoan.installmentState &&
    !nextLoan.installmentState.missedPaymentRecorded
  ) {
    nextLoan = {
      ...nextLoan,
      missedPayments: Math.max(0, Math.floor(Number(nextLoan.missedPayments) || 0)) + 1,
      installmentState: {
        ...nextLoan.installmentState,
        missedPaymentRecorded: true,
      },
    };
    missedPaymentIncremented = true;
  }
  return {
    ...payment,
    loan: nextLoan,
    requestedAmount,
    missedPaymentIncremented,
  };
}

/** Amount needed to clear the loan today, including only already-due interest. */
export function getLoanPayoffAmount(
  loan: BankLoan,
  currentGameDay: number,
): number {
  if (!isActive(loan) || nonNegativeMoney(loan.balance) <= 0) return 0;
  const snapshot = getInstallmentSnapshot(loan, currentGameDay);
  const unpaidInterest = snapshot.due
    ? Math.max(0, snapshot.interestDue - Math.min(snapshot.interestDue, snapshot.amountPaid))
    : 0;
  return money(nonNegativeMoney(loan.balance) + unpaidInterest);
}

/** Pay the complete current payoff balance without rewriting legacy loan terms. */
export function payOffLoan(
  loan: BankLoan,
  currentGameDay: number,
): LoanPaymentResult {
  return applyLoanPayment(
    loan,
    getLoanPayoffAmount(loan, currentGameDay),
    currentGameDay,
  );
}
