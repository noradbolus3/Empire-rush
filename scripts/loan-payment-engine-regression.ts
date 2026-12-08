import assert from "node:assert/strict";
import type { BankLoan } from "../src/types/bank";
import {
  applyLoanPayment,
  evaluateAutomaticPayment,
  getAutomaticPaymentRequest,
  getLoanPayoffAmount,
  payOffLoan,
} from "../src/engine/loanPaymentEngine";

const makeLoan = (overrides: Partial<BankLoan> = {}): BankLoan => ({
  id: "loan-regression",
  product: "TERM_LOAN",
  name: "Regression term loan",
  principal: 1_000,
  balance: 1_000,
  apr: 12,
  termMonths: 12,
  monthlyPayment: 200,
  nextDueAt: 0,
  nextDueGameDay: 30,
  missedPayments: 0,
  originationFee: 0,
  collateral: "none",
  status: "active",
  hardInquiry: true,
  graceDays: 0,
  delinquencyDays: 0,
  ...overrides,
});

// Repeated automatic checks on the same installment neither charge twice nor
// increment the missed counter twice. The serialized in-progress state keeps
// that once-only marker across a JSON save/load.
const dueLoan = makeLoan({ principal: 5_000, balance: 5_000, monthlyPayment: 1_000 });
const firstShortfall = evaluateAutomaticPayment(dueLoan, 0, 30);
assert.equal(firstShortfall.requestedAmount, 1_000);
assert.equal(firstShortfall.amountApplied, 0);
assert.equal(firstShortfall.missedPaymentIncremented, true);
assert.equal(firstShortfall.loan.missedPayments, 1);
const reloadedShortfall = JSON.parse(JSON.stringify(firstShortfall.loan)) as BankLoan;
const repeatedShortfall = evaluateAutomaticPayment(reloadedShortfall, 0, 30);
assert.equal(repeatedShortfall.requestedAmount, 1_000);
assert.equal(repeatedShortfall.amountApplied, 0);
assert.equal(repeatedShortfall.missedPaymentIncremented, false);
assert.equal(repeatedShortfall.loan.missedPayments, 1);

// A manual due-day partial payment is applied against interest first, is saved,
// and makes automatic collection request only the outstanding installment.
const partialStart = makeLoan();
const manualPartial = applyLoanPayment(partialStart, 50, 30);
assert.equal(manualPartial.interestPaid, 10);
assert.equal(manualPartial.principalPaid, 40);
assert.equal(manualPartial.loan.balance, 960);
assert.equal(manualPartial.remainingInstallment, 150);
const partialReload = JSON.parse(JSON.stringify(manualPartial.loan)) as BankLoan;
assert.equal(getAutomaticPaymentRequest(partialReload, 30), 150);
const scheduledRemainder = evaluateAutomaticPayment(partialReload, 150, 30);
assert.equal(scheduledRemainder.requestedAmount, 150);
assert.equal(scheduledRemainder.amountApplied, 150);
assert.equal(scheduledRemainder.installmentCompleted, true);
assert.equal(scheduledRemainder.loan.nextDueGameDay, 60);
assert.equal(scheduledRemainder.loan.balance, 810);
assert.equal(scheduledRemainder.loan.missedPayments, 0);
assert.equal(getAutomaticPaymentRequest(scheduledRemainder.loan, 30), 0);

// An installment's payment allocation pays interest before reducing principal.
const interestFirst = applyLoanPayment(makeLoan(), 5, 30);
assert.equal(interestFirst.interestPaid, 5);
assert.equal(interestFirst.principalPaid, 0);
assert.equal(interestFirst.loan.balance, 1_000);
assert.equal(interestFirst.remainingInstallment, 195);

// A manual extra payment before the due day is principal-only and does not
// create progress or falsely complete/advance the next installment.
const preDue = applyLoanPayment(makeLoan(), 250, 29);
assert.equal(preDue.loan.balance, 750);
assert.equal(preDue.principalPaid, 250);
assert.equal(preDue.interestPaid, 0);
assert.equal(preDue.loan.installmentState, undefined);
assert.equal(preDue.loan.nextDueGameDay, 30);
assert.equal(getAutomaticPaymentRequest(preDue.loan, 30), 200);
assert.equal(preDue.loan.installmentState, undefined);

// A complete automatic payment completes the installment once and advances
// the due day; a second same-day evaluation cannot charge it again.
const fullInstallment = evaluateAutomaticPayment(makeLoan(), 200, 30);
assert.equal(fullInstallment.amountApplied, 200);
assert.equal(fullInstallment.installmentCompleted, true);
assert.equal(fullInstallment.loan.nextDueGameDay, 60);
const duplicateEvaluation = evaluateAutomaticPayment(fullInstallment.loan, 200, 30);
assert.equal(duplicateEvaluation.requestedAmount, 0);
assert.equal(duplicateEvaluation.amountApplied, 0);
assert.equal(duplicateEvaluation.loan.balance, fullInstallment.loan.balance);

// Payoff clears only the outstanding balance/status and preserves the legacy
// loan contract fields, including the scheduled due-day value.
const payoffStart = makeLoan({ principal: 500, balance: 500, monthlyPayment: 50 });
assert.equal(getLoanPayoffAmount(payoffStart, 29), 500);
const payoff = payOffLoan(payoffStart, 29);
assert.equal(payoff.amountApplied, 500);
assert.equal(payoff.principalPaid, 500);
assert.equal(payoff.paidOff, true);
assert.equal(payoff.loan.balance, 0);
assert.equal(payoff.loan.status, "paid_off");
assert.equal(payoff.loan.principal, payoffStart.principal);
assert.equal(payoff.loan.apr, payoffStart.apr);
assert.equal(payoff.loan.termMonths, payoffStart.termMonths);
assert.equal(payoff.loan.monthlyPayment, payoffStart.monthlyPayment);
assert.equal(payoff.loan.nextDueGameDay, payoffStart.nextDueGameDay);

console.log(
  JSON.stringify(
    {
      test: "loan-payment-engine-regression",
      checks: [
        "repeated automatic evaluation and missed-payment idempotency",
        "partial manual payment plus scheduled remainder after JSON reload",
        "interest-first allocation",
        "pre-due extra principal payment",
        "single scheduled installment completion",
        "payoff while preserving legacy contract fields",
      ],
      result: "PASS",
    },
    null,
    2,
  ),
);
