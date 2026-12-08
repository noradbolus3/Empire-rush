import {
  BankDeposit,
  BankLedgerEntry,
  BankLoan,
  BankMarketEvent,
  BankOffer,
  BankRival,
  BankState,
  DepositProduct,
  InsuranceProduct,
  LoanProduct,
  TaxRecord,
  BANK_SCHEMA_VERSION,
  defaultBankState,
} from "../types/bank";
import type { BusinessEntity } from "../types/business";
import { GAME_DAYS_PER_MONTH, GAME_DAYS_PER_YEAR, safeGameDayCounter } from "./gameCalendar";
import { calculateCompanyValuation as valueCompany } from "./companyValuation";

export const PRIME_RATE = 6.5;
export const BANK_SETTLEMENT_MS = 60 * 60 * 1000;
export const MAX_BANK_OFFLINE_HOURS = 24;
export const MICROLOAN_TOTAL_CAP = 50_000;
export const EARLY_PAYOFF_FEE_RATE = 0.01;
export const STARTER_MICROLOAN_LIMIT = 5_000;
export const STARTER_GRACE_SETTLEMENTS = 3;
export const MAX_UNSECURED_EMI_RATIO = 0.4;

export type BorrowerBusinessContext = {
  id: string;
  name: string;
  valuation: number;
  hourlyNet: number;
  termMonths?: number;
};

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Number.isFinite(n) ? n : min));
const safeMoney = (n: number) => Number(Math.max(0, n).toFixed(2));
export const isActiveLoan = (loan: BankLoan) =>
  loan.status === "ACTIVE" || loan.status === "active";
export const isCollectionsLoan = (loan: BankLoan) =>
  (loan.status === "defaulted" ||
    loan.status === "foreclosed" ||
    loan.status === "DEFAULTED") &&
  Number(loan.balance) > 0;
export const isDebtBearingLoan = (loan: BankLoan) =>
  isActiveLoan(loan) || isCollectionsLoan(loan);
export const isClosedLoan = (loan: BankLoan) => !isActiveLoan(loan);
export function totalDebt(state: Pick<BankState, "loans">): number {
  return safeMoney(
    state.loans
      .filter(isDebtBearingLoan)
      .reduce((sum, loan) => sum + Math.max(0, Number(loan.balance) || 0), 0),
  );
}

export function bankTier(netWorth: number): {
  tier: BankState["schemaVersion"] extends never ? never : string;
  progress: number;
  next: string;
  threshold: number;
} {
  const tiers = [
    { name: "Basic", threshold: 0 },
    { name: "Silver", threshold: 10_000 },
    { name: "Gold", threshold: 100_000 },
    { name: "Platinum", threshold: 1_000_000 },
    { name: "Private", threshold: 10_000_000 },
  ];
  const safe = Math.max(0, netWorth);
  let current = tiers[0];
  let next = tiers[1];
  for (let i = 0; i < tiers.length; i += 1) {
    if (safe >= tiers[i].threshold) {
      current = tiers[i];
      next = tiers[i + 1] || tiers[i];
    }
  }
  const span = Math.max(1, next.threshold - current.threshold);
  return {
    tier: current.name,
    progress:
      current === next ? 1 : clamp((safe - current.threshold) / span, 0, 1),
    next:
      current === next
        ? "All tiers unlocked"
        : `${next.name} at $${next.threshold.toLocaleString("en-US")}`,
    threshold: next.threshold,
  };
}

export function loanProduct(name: LoanProduct): {
  name: string;
  max: number;
  termMonths: number;
  spread: number;
  collateral: string;
  fee: number;
} {
  const products: Record<
    LoanProduct,
    {
      name: string;
      max: number;
      termMonths: number;
      spread: number;
      collateral: string;
      fee: number;
    }
  > = {
    SBA_MICROLOAN: {
      name: "SBA Microloan",
      max: 50_000,
      termMonths: 36,
      spread: 6.25,
      collateral: "Secured asset required",
      fee: 1,
    },
    SBA_STARTUP: {
      name: "SBA 7(a) Startup Loan",
      max: 500_000,
      termMonths: 120,
      spread: 3.5,
      collateral: "Personal guarantee",
      fee: 2,
    },
    TERM_LOAN: {
      name: "Business Term Loan",
      max: 1_000_000,
      termMonths: 84,
      spread: 4,
      collateral: "Secured asset required",
      fee: 2,
    },
    LINE_OF_CREDIT: {
      name: "Business Line of Credit",
      max: 250_000,
      termMonths: 60,
      spread: 5,
      collateral: "Personal guarantee",
      fee: 1.5,
    },
    COMMERCIAL_MORTGAGE: {
      name: "Commercial Mortgage",
      max: 5_000_000,
      termMonths: 240,
      spread: 2.5,
      collateral: "Secured asset required",
      fee: 1.5,
    },
    EQUIPMENT_FINANCE: {
      name: "Equipment / Vehicle Financing",
      max: 500_000,
      termMonths: 60,
      spread: 3.75,
      collateral: "Secured asset required",
      fee: 1.5,
    },
    CREDIT_CARD: {
      name: "Business Credit Card",
      max: 25_000,
      termMonths: 24,
      spread: 12,
      collateral: "Personal guarantee",
      fee: 3,
    },
  };
  return products[name];
}

export function isSecuredProduct(product: LoanProduct): boolean {
  return [
    "SBA_MICROLOAN",
    "TERM_LOAN",
    "COMMERCIAL_MORTGAGE",
    "EQUIPMENT_FINANCE",
  ].includes(product);
}

export function bankApr(
  ficoScore: number,
  product: LoanProduct,
  debtToIncome = 0,
  collateral = false,
  event?: BankMarketEvent | null,
): number {
  const p = loanProduct(product);
  const ficoAdjustment =
    ficoScore >= 760
      ? -1.25
      : ficoScore >= 700
        ? 0
        : ficoScore >= 640
          ? 1.75
          : 4;
  const dtiAdjustment = debtToIncome > 0.45 ? 2 : debtToIncome > 0.3 ? 0.75 : 0;
  const collateralDiscount = collateral ? 0.75 : 0;
  const eventAdjustment =
    event?.kind === "RECESSION"
      ? 1.75
      : event?.kind === "RATE_HIKE"
        ? 0.75
        : event?.kind === "FUNDING_BOOM"
          ? -0.5
          : 0;
  return Number(
    clamp(
      PRIME_RATE +
        p.spread +
        ficoAdjustment +
        dtiAdjustment -
        collateralDiscount +
        eventAdjustment,
      4.99,
      29.99,
    ).toFixed(2),
  );
}

export function monthlyPayment(
  principal: number,
  apr: number,
  termMonths: number,
): number {
  const amount = Math.max(0, principal);
  const months = Math.max(1, Math.floor(termMonths));
  const monthlyRate = Math.max(0, apr) / 100 / 12;
  if (monthlyRate === 0) return safeMoney(amount / months);
  return safeMoney(
    (amount * monthlyRate) / (1 - Math.pow(1 + monthlyRate, -months)),
  );
}

export function totalDebtCap(
  state: BankState,
  netWorth: number,
  hourlyIncome: number,
): number {
  const tier = bankTier(netWorth).tier;
  const tierBase: Record<string, number> = {
    Basic: 25_000,
    Silver: 100_000,
    Gold: 500_000,
    Platinum: 2_500_000,
    Private: 10_000_000,
  };
  const annualIncome = Math.max(0, hourlyIncome) * GAME_DAYS_PER_YEAR;
  return Math.max(
    tierBase[tier] || 25_000,
    Math.min(50_000_000, Math.max(0, netWorth) * 1.5 + annualIncome * 0.35),
  );
}
export function activeDebtByProduct(
  state: BankState,
  product: LoanProduct,
): number {
  return state.loans
    .filter((loan) => isActiveLoan(loan) && loan.product === product)
    .reduce((sum, loan) => sum + Math.max(0, loan.balance), 0);
}
export function monthlyDebtService(state: Pick<BankState, "loans">): number {
  return safeMoney(
    state.loans
      .filter(isActiveLoan)
      .reduce(
        (sum, loan) => sum + Math.max(0, Number(loan.monthlyPayment) || 0),
        0,
      ),
  );
}
function monthlyDebtServiceForBusiness(
  state: Pick<BankState, "loans">,
  businessId: string,
): number {
  return safeMoney(
    state.loans
      .filter(
        (loan) =>
          isActiveLoan(loan) && loan.borrowerBusinessId === businessId,
      )
      .reduce(
        (sum, loan) => sum + Math.max(0, Number(loan.monthlyPayment) || 0),
        0,
      ),
  );
}
export function isCollateralLocked(
  state: Pick<BankState, "loans">,
  assetId: string,
): boolean {
  return state.loans.some(
    (loan) => isActiveLoan(loan) && loan.collateralAssetId === assetId,
  );
}
export function canSellCollateral(
  state: Pick<BankState, "loans">,
  assetId: string,
): { ok: boolean; reason?: string } {
  return isCollateralLocked(state, assetId)
    ? {
        ok: false,
        reason:
          "Asset is pledged and locked until the loan is paid off or seized.",
      }
    : { ok: true };
}
export function canOriginateLoan(
  state: BankState,
  settlementNumber: number,
): { ok: boolean; reason?: string } {
  if (Number(state.noNewLoansUntilSettlement || 0) > settlementNumber)
    return {
      ok: false,
      reason: `New loans are locked for ${Number(state.noNewLoansUntilSettlement) - settlementNumber} more settlements after default.`,
    };
  if (Number(state.lastLoanOriginationSettlement) === settlementNumber)
    return {
      ok: false,
      reason: "Only one new loan is allowed per settlement.",
    };
  return { ok: true };
}

export function underwriteLoan(
  state: BankState,
  product: LoanProduct,
  requested: number,
  netWorth: number,
  hourlyIncome: number,
  collateral?: { id: string; name: string; value?: number },
  borrowerBusiness?: BorrowerBusinessContext,
): {
  decision: "APPROVE" | "COUNTER" | "DECLINE";
  amount: number;
  apr: number;
  reason: string;
} {
  const spec = loanProduct(product);
  if (
    isSecuredProduct(product) &&
    !(product === "SBA_MICROLOAN" && requested <= STARTER_MICROLOAN_LIMIT) &&
    !collateral
  )
    return {
      decision: "DECLINE",
      amount: 0,
      apr: bankApr(state.ficoScore, product),
      reason: `${spec.name} requires selecting a real owned asset as collateral.`,
    };
  const productCap =
    product === "SBA_MICROLOAN" ? MICROLOAN_TOTAL_CAP : spec.max;
  const outstandingProduct = activeDebtByProduct(state, product);
  const remainingProduct = Math.max(0, productCap - outstandingProduct);
  const amount = clamp(requested, 0, Math.min(spec.max, remainingProduct));
  if (remainingProduct <= 0)
    return {
      decision: "DECLINE",
      amount: 0,
      apr: bankApr(state.ficoScore, product),
      reason: `${spec.name} cap reached: ${money(productCap)} total outstanding is allowed for this product.`,
    };
  if (requested > remainingProduct)
    return {
      decision: "DECLINE",
      amount: 0,
      apr: bankApr(state.ficoScore, product),
      reason: `Request exceeds the remaining ${spec.name} capacity of ${money(remainingProduct)} (${money(productCap)} total cap).`,
    };
  const debt = totalDebt(state);
  const incomePerSettlement = Math.max(
    0,
    borrowerBusiness?.hourlyNet ?? hourlyIncome,
  );
  const annualizedIncome = incomePerSettlement * GAME_DAYS_PER_YEAR;
  const monthlyBusinessIncome = incomePerSettlement * GAME_DAYS_PER_MONTH;
  const starterProduct =
    product === "SBA_MICROLOAN" || product === "SBA_STARTUP";
  const dti = annualizedIncome > 0 ? debt / annualizedIncome : 0;
  const apr = bankApr(
    state.ficoScore,
    product,
    dti,
    starterProduct ||
      product === "COMMERCIAL_MORTGAGE" ||
      product === "EQUIPMENT_FINANCE",
  );
  if (amount <= 0)
    return {
      decision: "DECLINE",
      amount: 0,
      apr,
      reason: "Enter an amount above $0.",
    };
  if (state.ficoScore < 580)
    return {
      decision: "DECLINE",
      amount: 0,
      apr,
      reason: "FICO below 580. Pay down balances and rebuild payment history.",
    };
  if (borrowerBusiness) {
    const valuation = Math.max(0, Number(borrowerBusiness.valuation) || 0);
    if (!borrowerBusiness.id || valuation <= 0)
      return {
        decision: "DECLINE",
        amount: 0,
        apr,
        reason: "Select an owned company with a recorded positive valuation before applying.",
      };
    const companyDebt = state.loans
      .filter(
        (loan) =>
          isActiveLoan(loan) &&
          loan.borrowerBusinessId === borrowerBusiness.id,
      )
      .reduce((sum, loan) => sum + Math.max(0, Number(loan.balance) || 0), 0);
    const companyCapacity = Math.max(0, valuation * 0.5 - companyDebt);
    if (companyCapacity <= 0)
      return {
        decision: "DECLINE",
        amount: 0,
        apr,
        reason: `${borrowerBusiness.name} has reached its 50% of valuation borrowing limit. Reduce its outstanding balance first.`,
      };
    if (amount > companyCapacity)
      return {
        decision: "COUNTER",
        amount: safeMoney(companyCapacity),
        apr,
        reason: `${borrowerBusiness.name}'s 50% valuation limit supports up to ${money(companyCapacity)} in additional debt.`,
      };
    const companyDebtService = monthlyDebtServiceForBusiness(
      state,
      borrowerBusiness.id,
    );
    const paymentLimit = Math.max(
      0,
      monthlyBusinessIncome * MAX_UNSECURED_EMI_RATIO - companyDebtService,
    );
    const requestedPayment = monthlyPayment(
      amount,
      apr,
      Math.max(1, Math.floor(borrowerBusiness.termMonths || spec.termMonths)),
    );
    if (requestedPayment > paymentLimit)
      return {
        decision: "DECLINE",
        amount: 0,
        apr,
        reason: `The monthly payment of ${money(requestedPayment)} exceeds ${borrowerBusiness.name}'s available 40% net-income EMI limit (${money(paymentLimit)}). Improve its earnings or request a smaller monthly payment.`,
      };
  }
  if (
    isSecuredProduct(product) &&
    collateral &&
    Number(collateral.value || 0) > 0 &&
    amount > Number(collateral.value) * 0.7
  )
    return {
      decision: "DECLINE",
      amount: 0,
      apr,
      reason: `Requested amount exceeds the 70% LTV cap of ${money(Number(collateral.value) * 0.7)} for ${collateral.name}.`,
    };
  if (
    !borrowerBusiness &&
    !starterProduct &&
    !isSecuredProduct(product) &&
    monthlyDebtService(state) + monthlyPayment(amount, apr, spec.termMonths) >
      incomePerSettlement * GAME_DAYS_PER_MONTH * MAX_UNSECURED_EMI_RATIO
  )
    return {
      decision: "DECLINE",
      amount: 0,
      apr,
      reason: `Total unsecured EMI would exceed 40% of monthly net business earnings (${money(incomePerSettlement * GAME_DAYS_PER_MONTH * MAX_UNSECURED_EMI_RATIO)}).`,
    };
  const capacity = Math.max(
    spec.max * 0.1,
    netWorth * (product === "SBA_MICROLOAN" ? 0.35 : 1.5),
  );
  const remainingDebt = Math.max(
    0,
    totalDebtCap(state, netWorth, hourlyIncome) - debt,
  );
  if (remainingDebt <= 0)
    return {
      decision: "DECLINE",
      amount: 0,
      apr,
      reason: `Total debt cap reached at ${money(totalDebtCap(state, netWorth, hourlyIncome))}; pay down an active balance before borrowing again.`,
    };
  if (amount > Math.min(capacity, remainingDebt))
    return {
      decision: "COUNTER",
      amount: safeMoney(Math.min(capacity, remainingDebt)),
      apr,
      reason: `Debt capacity allows ${money(Math.min(capacity, remainingDebt))} more; total debt cap is ${money(totalDebtCap(state, netWorth, hourlyIncome))}.`,
    };
  if (!starterProduct && dti > 0.65)
    return {
      decision: "DECLINE",
      amount: 0,
      apr,
      reason: "Debt-to-income is above the bank limit for this larger loan.",
    };
  return {
    decision: "APPROVE",
    amount,
    apr,
    reason:
      starterProduct && annualizedIncome === 0
        ? "Approved on starter collateral, net-worth capacity, and FICO tier; income is not required for this product."
        : "Approved with current FICO, collateral, cashflow, and debt-to-income.",
  };
}

export function createLoan(
  state: BankState,
  product: LoanProduct,
  amount: number,
  apr: number,
  now: number,
  termMonths?: number,
  collateral?: { id: string; name: string },
  borrower?: { id: string; name: string; gameDayCounter?: number },
): BankLoan {
  const spec = loanProduct(product);
  const principal = safeMoney(amount);
  const term = Math.max(1, Math.floor(termMonths || spec.termMonths));
  return {
    id: `loan-${now}-${state.loans.length}`,
    product,
    name: spec.name,
    principal,
    balance: principal,
    apr,
    termMonths: term,
    monthlyPayment: monthlyPayment(principal, apr, term),
    nextDueAt: now + GAME_DAYS_PER_MONTH * BANK_SETTLEMENT_MS,
    nextDueGameDay:
      safeGameDayCounter(borrower?.gameDayCounter) + GAME_DAYS_PER_MONTH,
    borrowerBusinessId: borrower?.id ?? null,
    borrowerBusinessName: borrower?.name ?? null,
    missedPayments: 0,
    originationFee: safeMoney((principal * spec.fee) / 100),
    collateral: collateral ? `${collateral.name} · locked` : spec.collateral,
    collateralAssetId: collateral?.id,
    collateralAssetName: collateral?.name,
    status: "ACTIVE",
    hardInquiry: true,
    graceDays: 7,
    delinquencyDays: 0,
    graceSettlements:
      product === "SBA_MICROLOAN" && principal <= STARTER_MICROLOAN_LIMIT
        ? STARTER_GRACE_SETTLEMENTS
        : 0,
    settlementsElapsed: 0,
  };
}

export function offersForSettlement(
  state: BankState,
  now: number,
  netWorth: number,
): BankOffer[] {
  const seq = state.lastOfferSequence + 1;
  const base = [
    {
      id: `offer-loan-${seq}`,
      kind: "LOAN" as const,
      title: "Pre-approved SBA Microloan",
      detail: "Reachable early-game capital with a capped balance.",
      amount: Math.min(50_000, Math.max(5_000, netWorth * 0.35)),
      rate: bankApr(state.ficoScore, "SBA_MICROLOAN"),
    },
    {
      id: `offer-investor-${seq}`,
      kind: "INVESTOR" as const,
      title: "Investor meeting available",
      detail: "Pitch a fictional seed fund against your growth.",
      amount: Math.max(25_000, netWorth * 0.75),
    },
    {
      id: `offer-savings-${seq}`,
      kind: "SAVINGS" as const,
      title: "Boosted savings window",
      detail: "Earn 5.25% APY until the next settlement cycle.",
      rate: 5.25,
    },
  ];
  return base.map((item) => ({
    ...item,
    expiresAt: now + BANK_SETTLEMENT_MS * 2,
  }));
}

export function creditBreakdown(state: BankState): {
  paymentHistory: number;
  utilization: number;
  historyLength: number;
  newCredit: number;
  creditMix: number;
  score: number;
  tier: string;
  pointsToVeryGood: number;
} {
  const active = state.loans.filter(isActiveLoan);
  const collections = state.loans.some(
    (l) =>
      l.collections || l.status === "defaulted" || l.status === "DEFAULTED",
  );
  const paymentHistory = collections
    ? 20
    : active.some((l) => l.delinquencyDays > 0)
      ? 45
      : state.totalInterestPaid > 0
        ? 92
        : 78;
  const totalDebt = state.loans
    .filter(isDebtBearingLoan)
    .reduce((sum, loan) => sum + Math.max(0, loan.balance), 0);
  const creditLimit = Math.max(
    25_000,
    Number(state.totalCreditLimit) ||
      state.loans.reduce((sum, loan) => sum + loan.principal, 0) + 25_000,
  );
  const utilization = clamp(100 - (totalDebt / creditLimit) * 100, 0, 100);
  const accountAgeDays = Math.max(
    0,
    (Date.now() -
      Number(
        state.accountOpenedAt ||
          state.creditHistory[0]?.timestamp ||
          Date.now(),
      )) /
      86400000,
  );
  const historyLength = clamp(
    Math.round((accountAgeDays / 3650) * 100),
    0,
    100,
  );
  const newCredit = clamp(
    100 -
      (Number(state.hardInquiries) ||
        active.filter((l) => l.hardInquiry).length) *
        10,
    0,
    100,
  );
  const creditMix = clamp(
    35 +
      (active.length ? 20 : 0) +
      (state.deposits.length ? 15 : 0) +
      (state.investors.length ? 15 : 0) +
      (state.insurance.length ? 5 : 0),
    0,
    100,
  );
  const weighted =
    paymentHistory * 0.35 +
    utilization * 0.3 +
    historyLength * 0.15 +
    newCredit * 0.1 +
    creditMix * 0.1;
  const score = clamp(Math.round(300 + weighted * 5.5), 300, 850);
  const tier =
    score < 580
      ? "Poor"
      : score < 670
        ? "Fair"
        : score < 740
          ? "Good"
          : score < 800
            ? "Very Good"
            : "Exceptional";
  return {
    paymentHistory,
    utilization,
    historyLength,
    newCredit,
    creditMix,
    score,
    tier,
    pointsToVeryGood: Math.max(0, 740 - score),
  };
}
export function calculateFico(state: BankState): number {
  return creditBreakdown(state).score;
}

export function depositSpec(product: DepositProduct): {
  name: string;
  termDays: number;
  rate: number;
  penalty: number;
} {
  const specs: Record<
    DepositProduct,
    { name: string; termDays: number; rate: number; penalty: number }
  > = {
    CD_3M: { name: "3-month CD", termDays: 3 * GAME_DAYS_PER_MONTH, rate: 4.5, penalty: 0.9 },
    CD_6M: { name: "6-month CD", termDays: 6 * GAME_DAYS_PER_MONTH, rate: 4.75, penalty: 1.2 },
    CD_12M: { name: "12-month CD", termDays: 12 * GAME_DAYS_PER_MONTH, rate: 5.1, penalty: 1.5 },
    RETIREMENT_IRA: {
      name: "IRA-style retirement account",
      termDays: GAME_DAYS_PER_YEAR,
      rate: 5.25,
      penalty: 0.1,
    },
    TREASURY_BILL: {
      name: "Treasury Bill",
      termDays: 4,
      rate: 4.2,
      penalty: 0,
    },
    TREASURY_NOTE: {
      name: "Treasury Note",
      termDays: 30,
      rate: 4.35,
      penalty: 0,
    },
    TREASURY_BOND: {
      name: "Treasury Bond",
      termDays: 90,
      rate: 4.6,
      penalty: 0,
    },
  };
  return specs[product];
}
export function openDeposit(
  product: DepositProduct,
  principal: number,
  now: number,
): BankDeposit {
  const spec = depositSpec(product);
  return {
    id: `deposit-${now}-${product}`,
    product,
    name: spec.name,
    principal: safeMoney(principal),
    rate: spec.rate,
    termDays: spec.termDays,
    openedAt: now,
    maturesAt: now + spec.termDays * BANK_SETTLEMENT_MS,
    earlyPenaltyRate: spec.penalty,
    status: "ACTIVE",
  };
}
export function withdrawDeposit(
  deposit: BankDeposit,
  now: number,
): { amount: number; penalty: number; next: BankDeposit } {
  const matured = deposit.status === "MATURED" || deposit.maturesAt <= now;
  const penalty = matured
    ? 0
    : safeMoney((deposit.principal * deposit.earlyPenaltyRate) / 100);
  const interest = matured
    ? safeMoney(
        (((deposit.principal * deposit.rate) / 100) * deposit.termDays) /
          GAME_DAYS_PER_YEAR,
      )
    : 0;
  return {
    amount: safeMoney(deposit.principal + interest - penalty),
    penalty,
    next: { ...deposit, status: "WITHDRAWN" },
  };
}
export function insuranceSpec(product: InsuranceProduct): {
  name: string;
  premium: number;
  deductible: number;
  coverage: number;
} {
  return {
    GENERAL_LIABILITY: {
      name: "General liability",
      premium: 75,
      deductible: 500,
      coverage: 25_000,
    },
    PROPERTY: {
      name: "Property",
      premium: 110,
      deductible: 1_000,
      coverage: 50_000,
    },
    COMMERCIAL_AUTO: {
      name: "Commercial auto",
      premium: 145,
      deductible: 1_500,
      coverage: 75_000,
    },
    KEY_PERSON: {
      name: "Key-person",
      premium: 90,
      deductible: 0,
      coverage: 100_000,
    },
    CYBER: { name: "Cyber", premium: 125, deductible: 750, coverage: 60_000 },
  }[product];
}
export function progressiveFederalTax(income: number): number {
  const brackets = [
    [11_600, 0.1],
    [47_150, 0.12],
    [100_525, 0.22],
    [191_950, 0.24],
    [243_725, 0.32],
    [609_350, 0.35],
    [Number.POSITIVE_INFINITY, 0.37],
  ] as const;
  let tax = 0;
  let previous = 0;
  for (const [limit, rate] of brackets) {
    const slice = Math.max(0, Math.min(income, limit) - previous);
    tax += slice * rate;
    previous = limit;
    if (income <= limit) break;
  }
  return safeMoney(tax);
}
export function calculateTax(
  income: number,
  deductions: number,
  capitalGains: number,
  payroll: number,
  stateRate = 0.045,
): TaxRecord {
  const taxable = Math.max(0, income - deductions);
  const federal = progressiveFederalTax(taxable);
  const state = safeMoney(taxable * stateRate);
  const payrollTax = safeMoney(payroll * 0.0765);
  return {
    id: `tax-${new Date().getFullYear()}`,
    year: new Date().getFullYear(),
    income,
    deductions,
    federal,
    state,
    payroll: payrollTax,
    capitalGains: safeMoney(capitalGains * 0.15),
    paid: 0,
    dueAt: Date.now() + 90 * 24 * 60 * 60 * 1000,
    status: "ESTIMATE",
  };
}

/**
 * Estimate the next quarterly payment from the current settlement run rate.
 * Income and payroll are annualized on the 360-day game year, then one-fourth
 * of the annual liability is allocated to each 90-game-day quarter.
 */
export function calculateQuarterlyTaxEstimate(
  netPerSettlement: number,
  capitalGains = 0,
  stateRate = 0.045,
): TaxRecord {
  const annualizedNet = safeMoney(Math.max(0, netPerSettlement) * GAME_DAYS_PER_YEAR);
  const annualizedPayroll = safeMoney(annualizedNet * 0.2);
  const annual = calculateTax(
    annualizedNet,
    0,
    Math.max(0, capitalGains),
    annualizedPayroll,
    stateRate,
  );
  return {
    ...annual,
    income: safeMoney(annual.income / 4),
    deductions: safeMoney(annual.deductions / 4),
    federal: safeMoney(annual.federal / 4),
    state: safeMoney(annual.state / 4),
    payroll: safeMoney(annual.payroll / 4),
    capitalGains: safeMoney(annual.capitalGains / 4),
    paid: 0,
  };
}

export function bankEventForTick(tick: number, now: number): BankMarketEvent {
  const events: BankMarketEvent[] = [
    {
      id: "rate-hike",
      kind: "RATE_HIKE",
      headline: "Fed rate hike: borrowing costs rise; savings yields improve.",
      timestamp: now,
      primeRate: 7.25,
      cdRateBump: 0.55,
      investorAppetite: -0.08,
    },
    {
      id: "recession",
      kind: "RECESSION",
      headline:
        "Recession warning: margin-call risk rises and investor appetite cools.",
      timestamp: now,
      primeRate: 7.75,
      cdRateBump: 0.2,
      investorAppetite: -0.25,
    },
    {
      id: "funding-boom",
      kind: "FUNDING_BOOM",
      headline:
        "Funding boom: investor appetite improves for growing companies.",
      timestamp: now,
      primeRate: 6.25,
      cdRateBump: -0.1,
      investorAppetite: 0.2,
    },
  ];
  return { ...events[Math.abs(tick) % events.length], timestamp: now };
}
export function achievementIds(state: BankState, netWorth: number): string[] {
  const ids = new Set(state.achievements);
  if (state.loans.length) ids.add("FIRST_LOAN");
  if (state.loans.length && state.loans.every((l) => l.status === "PAID"))
    ids.add("DEBT_FREE");
  if (state.ficoScore >= 800) ids.add("FICO_800");
  if (state.investors.some((i) => i.invested >= 1_000_000))
    ids.add("FIRST_MILLION_RAISED");
  if (netWorth >= 1_000_000_000) ids.add("UNICORN");
  if (state.deposits.filter((d) => d.status === "MATURED").length >= 10)
    ids.add("TEN_CDS_MATURED");
  return [...ids];
}
export function addLedger(
  state: BankState,
  kind: BankLedgerEntry["kind"],
  label: string,
  amount: number,
  timestamp: number,
  detail: string,
): BankState {
  const entry = {
    id: `ledger-${timestamp}-${state.ledger.length}`,
    kind,
    label,
    amount: Number(amount.toFixed(2)),
    timestamp,
    detail,
  };
  return { ...state, ledger: [...state.ledger, entry].slice(-200) };
}

export type LoanCashTransition = {
  ok: boolean;
  reason?: string;
  cash: number;
  state: BankState;
  fee: number;
  ledgerEntry?: BankLedgerEntry;
};
export function payOffLoan(
  state: BankState,
  loanId: string,
  cash: number,
  now: number,
  feeRate = EARLY_PAYOFF_FEE_RATE,
): LoanCashTransition {
  const loan = state.loans.find((item) => item.id === loanId);
  if (!loan || !isActiveLoan(loan))
    return {
      ok: false,
      reason: "Loan is already closed and has no active payoff action.",
      cash,
      state,
      fee: 0,
    };
  const balance = safeMoney(loan.balance);
  const fee = safeMoney(balance * feeRate);
  const required = safeMoney(balance + fee);
  if (cash < required)
    return {
      ok: false,
      reason: `Need ${money(required - cash)} more in Checking, including the ${money(fee)} early-payoff fee.`,
      cash,
      state,
      fee,
    };
  const timestamp = now;
  const next = {
    ...state,
    loans: state.loans.map((item) =>
      item.id === loanId
        ? { ...item, balance: 0, status: "paid_off" as const }
        : item,
    ),
  };
  const ledgerEntry = {
    id: `ledger-${timestamp}-${state.ledger.length}`,
    kind: "EMI" as const,
    label: `${loan.name} paid off in full`,
    amount: -required,
    timestamp,
    detail: `Principal ${money(balance)} · early-payoff fee ${money(fee)} · collateral unlocked`,
  };
  return {
    ok: true,
    cash: safeMoney(cash - required),
    state: { ...next, ledger: [...next.ledger, ledgerEntry].slice(-200) },
    fee,
    ledgerEntry,
  };
}
export function seizeDefaultedLoan(
  state: BankState,
  loanId: string,
  now: number,
  collateralValue = 0,
  cash = 0,
): {
  state: BankState;
  collateralAssetId?: string;
  ledgerEntry?: BankLedgerEntry;
  cash: number;
  liquidationValue: number;
  deficiency: number;
} {
  const loan = state.loans.find((item) => item.id === loanId);
  if (!loan || !isActiveLoan(loan))
    return { state, cash, liquidationValue: 0, deficiency: 0 };
  const liquidationValue = safeMoney(Math.max(0, collateralValue) * 0.9);
  const balance = safeMoney(loan.balance);
  const applied = Math.min(balance, liquidationValue);
  const deficiency = safeMoney(balance - applied);
  const surplus = safeMoney(liquidationValue - applied);
  const entry = {
    id: `ledger-${now}-${state.ledger.length}`,
    kind: "FEE" as const,
    label: `${loan.name} collateral seized`,
    amount: surplus,
    timestamp: now,
    detail: `Liquidated at 90% value ${money(liquidationValue)} · applied ${money(applied)} to balance · collections deficiency ${money(deficiency)}`,
  };
  return {
    state: {
      ...state,
      ficoScore: clamp(state.ficoScore - 100, 300, 850),
      noNewLoansUntilSettlement: Math.floor(now / BANK_SETTLEMENT_MS) + 24,
      loans: state.loans.map((item) =>
        item.id === loanId
          ? {
              ...item,
              status: "defaulted" as const,
              balance: deficiency,
              collections: deficiency > 0,
              collateralAssetId: undefined,
              collateralAssetName: undefined,
            }
          : item,
      ),
      ledger: [...state.ledger, entry].slice(-200),
    },
    collateralAssetId: loan.collateralAssetId,
    ledgerEntry: entry,
    cash: safeMoney(cash + surplus),
    liquidationValue,
    deficiency,
  };
}
export function liveOffers(state: BankState, now: number): BankOffer[] {
  return state.offers.filter((offer) => Number(offer.expiresAt || 0) > now);
}
export function canAcceptOffer(
  offer: BankOffer,
  now: number,
): { ok: boolean; reason?: string } {
  return Number(offer.expiresAt || 0) > now
    ? { ok: true }
    : { ok: false, reason: "This offer expired and cannot be accepted." };
}

export function calculateCompanyValuation(
  businesses: BusinessEntity[],
  sectorMultiples?: Record<string, number>,
): number {
  // Kept for source compatibility; valuation multiples now have one owner.
  void sectorMultiples;
  return businesses
    .filter((item) => item.isAcquired)
    .reduce((sum, item) => {
      const result = valueCompany({
        sector: item.sector,
        operatingNetPerGameDay: Math.max(0, Number(item.hourlyNetProfit) || 0),
        tangibleOperatingAssets:
          Math.max(0, Number(item.acquisitionCost) || 0) +
          Math.max(0, Number(item.pendingSettlementAmount) || 0),
        contributedCostBasis: Math.max(0, Number(item.acquisitionCost) || 0),
      });
      return sum + result.equityValue;
    }, 0);
}

export function seedRivals(now: number, playerNetWorth: number): BankRival[] {
  return [
    {
      id: "rival-atlas",
      name: "Atlas Reed",
      netWorth: Math.max(10_000, playerNetWorth * 0.9),
      growthRate: 0.018,
      volatility: 0.012,
      lastUpdatedAt: now,
    },
    {
      id: "rival-maya",
      name: "Maya Chen",
      netWorth: Math.max(7_500, playerNetWorth * 0.7),
      growthRate: 0.024,
      volatility: 0.018,
      lastUpdatedAt: now,
    },
    {
      id: "rival-jordan",
      name: "Jordan Vale",
      netWorth: Math.max(5_000, playerNetWorth * 0.5),
      growthRate: 0.031,
      volatility: 0.025,
      lastUpdatedAt: now,
    },
    {
      id: "rival-nia",
      name: "Nia Brooks",
      netWorth: Math.max(12_000, playerNetWorth * 1.1),
      growthRate: 0.012,
      volatility: 0.009,
      lastUpdatedAt: now,
    },
    {
      id: "rival-diego",
      name: "Diego Santos",
      netWorth: Math.max(9_000, playerNetWorth * 0.8),
      growthRate: 0.021,
      volatility: 0.02,
      lastUpdatedAt: now,
    },
  ];
}
export function advanceRivals(
  rivals: BankRival[],
  now: number,
  hours: number,
): BankRival[] {
  return rivals.map((rival, index) => {
    const phase = Math.sin(now / BANK_SETTLEMENT_MS + index * 1.7);
    const hourly = rival.growthRate + phase * rival.volatility;
    return {
      ...rival,
      netWorth: safeMoney(
        Math.max(
          0,
          rival.netWorth * Math.max(0.9, 1 + hourly * Math.max(1, hours)),
        ),
      ),
      lastUpdatedAt: now,
    };
  });
}
export function settleBank(
  state: BankState,
  now: number,
  netWorth: number,
): {
  state: BankState;
  cashDelta: number;
  interestEarned: number;
  paymentsMade: number;
  newOffers: number;
  completedHours: number;
} {
  const safeNow = Number.isFinite(now) ? now : Date.now();
  const last = Number.isFinite(state.lastSettlementAt)
    ? state.lastSettlementAt
    : safeNow;
  const completedHours = Math.min(
    MAX_BANK_OFFLINE_HOURS,
    Math.floor(Math.max(0, safeNow - last) / BANK_SETTLEMENT_MS),
  );
  if (completedHours <= 0)
    return {
      state,
      cashDelta: 0,
      interestEarned: 0,
      paymentsMade: 0,
      newOffers: 0,
      completedHours: 0,
    };
  const savingsRate = 0.0425 / GAME_DAYS_PER_YEAR;
  const interestEarned = safeMoney(
    state.savingsBalance * savingsRate * completedHours,
  );
  let cashDelta = interestEarned;
  let paymentsMade = 0;
  const MONTH_MS = GAME_DAYS_PER_MONTH * BANK_SETTLEMENT_MS;
  const loans = state.loans.map((loan) => {
    if (!isActiveLoan(loan)) return loan;
    const elapsedSettlements = Number(loan.settlementsElapsed || 0);
    const graceSettlements = Math.max(0, Number(loan.graceSettlements || 0));
    const dueAt = Number.isFinite(loan.nextDueAt) ? loan.nextDueAt : safeNow;
    const paymentDue =
      safeNow >= dueAt &&
      elapsedSettlements + completedHours >= graceSettlements;
    const interest = paymentDue
      ? safeMoney((Math.max(0, loan.balance) * Math.max(0, loan.apr)) / 100 / 12)
      : 0;
    const paid = safeMoney(
      paymentDue
        ? Math.min(loan.balance + interest, loan.monthlyPayment)
        : 0,
    );
    const principalPaid = safeMoney(Math.max(0, paid - interest));
    if (paid > 0) {
      cashDelta -= paid;
      paymentsMade += 1;
    }
    return {
      ...loan,
      balance: safeMoney(loan.balance - principalPaid),
      nextDueAt: paid > 0 ? dueAt + MONTH_MS : loan.nextDueAt,
      settlementsElapsed: elapsedSettlements + completedHours,
      status:
        loan.balance - principalPaid <= 0 ? ("paid_off" as const) : loan.status,
    };
  });
  let maturityCash = 0;
  const deposits = state.deposits.map((deposit) => {
    if (deposit.status === "ACTIVE" && safeNow >= deposit.maturesAt) {
      maturityCash += safeMoney(
        deposit.principal *
          (1 + ((deposit.rate / 100) * deposit.termDays) / GAME_DAYS_PER_YEAR),
      );
      return { ...deposit, status: "MATURED" as const };
    }
    return deposit;
  });
  cashDelta += maturityCash;
  const event = bankEventForTick(
    Math.floor(safeNow / BANK_SETTLEMENT_MS),
    safeNow,
  );
  const eventPayout =
    event.kind === "RECESSION"
      ? state.insurance
          .filter((policy) => policy.active)
          .reduce(
            (sum, policy) =>
              sum + Math.max(0, policy.coverage - policy.deductible) * 0.02,
            0,
          )
      : 0;
  cashDelta += safeMoney(eventPayout);
  const offers = offersForSettlement(state, safeNow, netWorth);
  const next: BankState = {
    ...state,
    loans,
    deposits,
    marketEvents: [...state.marketEvents, event].slice(-24),
    offers,
    rivals: advanceRivals(
      state.rivals?.length ? state.rivals : seedRivals(safeNow, netWorth),
      safeNow,
      completedHours,
    ),
    lastSettlementAt: last + completedHours * BANK_SETTLEMENT_MS,
    totalInterestEarned: safeMoney(state.totalInterestEarned + interestEarned),
    totalInterestPaid: safeMoney(
      state.totalInterestPaid + Math.max(0, -cashDelta),
    ),
    lastAwaySummary: {
      interestEarned,
      paymentsMade,
      newOffers: offers.length,
      at: safeNow,
    },
    lastOfferSequence: state.lastOfferSequence + 1,
    ficoScore: clamp(state.ficoScore + (paymentsMade > 0 ? 1 : 0), 300, 850),
  };
  return {
    state: next,
    cashDelta: Number(cashDelta.toFixed(2)),
    interestEarned,
    paymentsMade,
    newOffers: offers.length,
    completedHours,
  };
}

export function money(value: number): string {
  return `$${Math.max(0, Number.isFinite(value) ? value : 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function sanitizeBankState(input: unknown, now = Date.now()): BankState {
  const base = defaultBankState(now);
  if (!input || typeof input !== "object") return base;
  const raw = input as Partial<BankState>;
  return {
    ...base,
    ...raw,
    schemaVersion: BANK_SCHEMA_VERSION,
    savingsBalance: Math.max(0, Number(raw.savingsBalance) || 0),
    businessCheckingBalance: Math.max(
      0,
      Number(raw.businessCheckingBalance) || 0,
    ),
    companyTreasuries:
      raw.companyTreasuries && typeof raw.companyTreasuries === "object"
        ? Object.fromEntries(
            Object.entries(raw.companyTreasuries).map(([id, balance]) => [
              id,
              Math.max(0, Number(balance) || 0),
            ]),
          )
        : {},
    ficoScore: clamp(Number(raw.ficoScore) || 680, 300, 850),
    loans: Array.isArray(raw.loans)
      ? raw.loans.map((loan) => {
          const legacyReopen =
            (loan.status === "DEFAULTED" || loan.status === "defaulted") &&
            Number(loan.principal) === 49990.28 &&
            Number(loan.balance || 0) <= 0;
          return {
            ...loan,
            borrowerBusinessId:
              typeof loan.borrowerBusinessId === "string"
                ? loan.borrowerBusinessId
                : null,
            borrowerBusinessName:
              typeof loan.borrowerBusinessName === "string"
                ? loan.borrowerBusinessName
                : null,
            missedPayments: Math.max(0, Math.floor(Number(loan.missedPayments) || 0)),
            balance: legacyReopen ? 49990.28 : loan.balance,
            collections: legacyReopen ? false : loan.collections,
            status: legacyReopen
              ? "active"
              : loan.status === "PAID"
                ? "paid_off"
                : loan.status === "DEFAULTED"
                  ? "defaulted"
                  : loan.status === "ACTIVE"
                    ? "active"
                    : loan.status,
          };
        })
      : [],
    investors: Array.isArray(raw.investors) ? raw.investors : [],
    offers: Array.isArray(raw.offers)
      ? raw.offers.filter((offer) => Number(offer.expiresAt || 0) > now)
      : [],
    creditHistory: Array.isArray(raw.creditHistory)
      ? raw.creditHistory
      : base.creditHistory,
    deposits: Array.isArray(raw.deposits) ? raw.deposits : [],
    insurance: Array.isArray(raw.insurance) ? raw.insurance : [],
    taxRecords: Array.isArray(raw.taxRecords)
      ? raw.taxRecords.map((record: TaxRecord) =>
          record.status === "PAID" &&
          Number(record.paid) > 0 &&
          !record.periodKey
            ? { ...record, periodKey: "Y1-Q1" }
            : record,
        )
      : [],
    ledger: Array.isArray(raw.ledger) ? raw.ledger : [],
    achievements: Array.isArray(raw.achievements) ? raw.achievements : [],
    loginStreak: Math.max(1, Number(raw.loginStreak) || 1),
    lastLoginAt: Number(raw.lastLoginAt) || now,
    weeklyInterestEarned: Math.max(0, Number(raw.weeklyInterestEarned) || 0),
    marketEvents: Array.isArray(raw.marketEvents) ? raw.marketEvents : [],
    companyValuation: Math.max(0, Number(raw.companyValuation) || 0),
    rivals: Array.isArray(raw.rivals) ? raw.rivals : [],
    acceptedOfferIds: Array.isArray(raw.acceptedOfferIds)
      ? raw.acceptedOfferIds
      : [],
    savingsRateBoostUntil: Math.max(0, Number(raw.savingsRateBoostUntil) || 0),
    lastSettlementAt: Number(raw.lastSettlementAt) || now,
  };
}
