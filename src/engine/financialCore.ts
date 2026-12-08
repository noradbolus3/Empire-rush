import type { BusinessEntity } from "../types/business";
import type { CollectionItem } from "../data/collectionTypes";
import type { Asset, Holding } from "../types/marketAsset";
import type {
  BankDeposit,
  BankInvestor,
  BankLoan,
  BankMarketEvent,
  BankState,
  InsurancePolicy,
  BankLedgerEntry,
  TaxRecord,
} from "../types/bank";
import {
  calculateTax,
  depositSpec,
  isActiveLoan,
  isDebtBearingLoan,
} from "./bankEngine";
import {
  evaluateAutomaticPayment,
  getAutomaticPaymentRequest,
} from "./loanPaymentEngine";
import { constructionAssetValue } from "./constructionCompanyEngine";
import type { TaxiCompanyState } from "../types/taxi";
import { taxiHourlyEconomics } from "../types/taxi";
import { itCompanyAssetValue } from "./itCompanyEngine";
import { bankingCompanyAssetValue } from "./bankingCompanyEngine";
import {
  GAME_DAYS_PER_MONTH,
  GAME_DAYS_PER_YEAR,
  REAL_MS_PER_SETTLEMENT,
  safeGameDayCounter,
} from "./gameCalendar";
import {
  canonicalAssetValue,
  canonicalSettlementRevenue,
  canonicalSettlementCashflow,
  buildCanonicalBusinessRegistry,
  advanceSpecializedBusinessSources,
  type CanonicalBusiness,
  type SpecializedBusinessSources,
} from "./canonicalBusinessRegistry";

export type FinancialGameState = {
  cash: number;
  bank: Pick<
    BankState,
    | "savingsBalance"
    | "businessCheckingBalance"
    | "deposits"
    | "loans"
    | "insurance"
    | "investors"
    | "savingsRateBoostUntil"
    | "taxRecords"
    | "marketEvents"
  > & {
    companyTreasuries?: Record<string, number>;
  };
  assets: Asset[];
  holdings: Record<string, Holding>;
  owned: string[];
  lifestyleAssets: CollectionItem[];
  businesses: BusinessEntity[];
  taxiCompany?: TaxiCompanyState | null;
  businessRegistry?: CanonicalBusiness[];
  businessSources?: SpecializedBusinessSources;
  /** Number of completed hourly settlements / game-days; omitted by legacy callers. */
  gameDayCounter?: number;
  systemTimeMs: number;
  multiplier?: number;
};

export type SettlementResult = {
  state: FinancialGameState;
  cashDelta: number;
  projectedHourlyNet: number;
  ledger: BankLedgerEntry[];
  breakdown: {
    businessRevenue: number;
    businessCashflow?: number;
    interest: number;
    loanInterest?: number;
    loanPrincipal?: number;
    emi: number;
    premiums: number;
    upkeep: number;
    investorShare: number;
    taxAccrual: number;
  };
};

const n = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0;
const positive = (value: unknown) => Math.max(0, n(value));
const round = (value: number) => Number(value.toFixed(2));

export function calculateGrossAssets(state: FinancialGameState): number {
  const portfolio = Object.entries(state.holdings || {}).reduce(
    (sum, [id, holding]) =>
      sum +
      positive(holding?.shares) *
        positive(state.assets.find((item) => item.id === id)?.price),
    0,
  );
  const lifestyle = (state.owned || []).reduce(
    (sum, id) =>
      sum +
      positive(state.lifestyleAssets.find((item) => item.id === id)?.price),
    0,
  );
  const businessAssets = canonicalAssetValue(getBusinessRegistry(state));
  const deposits = (state.bank.deposits || []).reduce(
    (sum, deposit) =>
      sum + (deposit.status === "ACTIVE" ? positive(deposit.principal) : 0),
    0,
  );
  return (
    positive(state.cash) +
    positive(state.bank.savingsBalance) +
    positive(state.bank.businessCheckingBalance) +
    deposits +
    portfolio +
    lifestyle +
    businessAssets
  );
}

export function calculateNetWorth(state: FinancialGameState): number {
  const debt = (state.bank.loans || []).reduce(
    (sum, loan) => sum + (isDebtBearingLoan(loan) ? positive(loan.balance) : 0),
    0,
  );
  return Math.max(
    0,
    calculateGrossAssets(state) - debt,
  );
}

function getBusinessRegistry(state: FinancialGameState): CanonicalBusiness[] {
  return state.businessRegistry?.length
    ? state.businessRegistry
    : buildCanonicalBusinessRegistry({
        businesses: state.businesses || [],
        ...(state.businessSources || {}),
        taxiCompany: state.taxiCompany,
      });
}

function entry(
  id: string,
  kind: BankLedgerEntry["kind"],
  label: string,
  amount: number,
  timestamp: number,
  detail: string,
): BankLedgerEntry {
  return { id, kind, label, amount: round(amount), timestamp, detail };
}
function savingsInterest(state: FinancialGameState) {
  const event = state.bank.marketEvents?.[state.bank.marketEvents.length - 1];
  const eventBump =
    event?.kind === "RECESSION" || event?.kind === "RATE_HIKE"
      ? event.cdRateBump / 100
      : 0;
  const savingsRate =
    (state.bank.savingsRateBoostUntil > state.systemTimeMs ? 0.0525 : 0.0425) +
    eventBump;
  const savings =
    (positive(state.bank.savingsBalance) * savingsRate) / GAME_DAYS_PER_YEAR;
  const deposits = (state.bank.deposits || [])
    .filter((item) => item.status === "ACTIVE")
    .reduce(
      (sum, item) =>
        sum +
        (positive(item.principal) * (positive(item.rate) / 100)) /
          GAME_DAYS_PER_YEAR,
      0,
    );
  return savings + deposits;
}
function upkeep(state: FinancialGameState) {
  return (state.owned || []).reduce(
    (sum, id) =>
      sum +
      positive(state.lifestyleAssets.find((item) => item.id === id)?.upkeep) /
        GAME_DAYS_PER_MONTH,
    0,
  );
}
export function calculateInvestorShare(
  state: FinancialGameState,
  revenue: number,
  registry: CanonicalBusiness[],
) {
  return (state.bank.investors || []).reduce(
    (sum, investor) => {
      const company = investor.companyId
        ? registry.find((item) => item.id === investor.companyId)
        : null;
      const companyRevenue = investor.companyId
        ? company?.owned && company.operating
          ? Math.max(
              0,
              company.pendingSettlementAmount > 0
                ? company.pendingSettlementAmount
                : company.hourlyNet,
            ) * (state.multiplier ?? 1)
          : 0
        : revenue;
      return sum + (companyRevenue * positive(investor.equityPercent)) / 100;
    },
    0,
  );
}
const GAME_MONTH_MS = GAME_DAYS_PER_MONTH * REAL_MS_PER_SETTLEMENT;

/** Steady-state hourly net: ignores amounts already accrued for the next settlement. */
export function projectHourlyNet(state: FinancialGameState): number {
  const registry = getBusinessRegistry(state).map((b) => ({ ...b, pendingSettlementAmount: 0 }));
  return settleHour({ ...state, businessRegistry: registry }).projectedHourlyNet;
}

export function settleHour(state: FinancialGameState): SettlementResult {
  const timestamp = state.systemTimeMs;
  const settlementGameDay =
    state.gameDayCounter === undefined
      ? undefined
      : safeGameDayCounter(state.gameDayCounter) + 1;
  const registry = getBusinessRegistry(state);
  const multiplier = state.multiplier ?? 1;
  const revenue = canonicalSettlementRevenue(registry) * multiplier;
  const businessCashflow = canonicalSettlementCashflow(registry) * multiplier;
  const interest = savingsInterest(state);
  const premium = (state.bank.insurance || [])
    .filter((item) => item.active)
    .reduce((sum, item) => sum + positive(item.premium) / GAME_DAYS_PER_MONTH, 0);
  const assetUpkeep = upkeep(state);
  const share = calculateInvestorShare(state, revenue, registry);
  const matured: BankDeposit[] = (state.bank.deposits || []).map((deposit) =>
    deposit.status === "ACTIVE" && deposit.maturesAt <= timestamp
      ? { ...deposit, status: "MATURED" as const }
      : deposit,
  );
  const maturityPayout = matured
    .filter(
      (deposit, index) =>
        deposit.status === "MATURED" &&
        state.bank.deposits[index]?.status === "ACTIVE",
    )
    .reduce(
      (sum, deposit) =>
        sum +
        deposit.principal +
        (((deposit.principal * deposit.rate) / 100) * deposit.termDays) /
          GAME_DAYS_PER_YEAR,
      0,
    );
  const marketEvent =
    state.bank.marketEvents?.[state.bank.marketEvents.length - 1];
  const insurancePayout =
    marketEvent?.kind === "RECESSION"
      ? (state.bank.insurance || [])
          .filter((item) => item.active)
          .reduce(
            (sum, policy) =>
              sum + Math.max(0, policy.coverage - policy.deductible) * 0.1,
            0,
          )
      : 0;

  const loans = state.bank.loans || [];
  const companyDebtIds = new Set(
    loans
      .filter(
        (loan) =>
          isDebtBearingLoan(loan) &&
          typeof loan.borrowerBusinessId === "string" &&
          loan.borrowerBusinessId.trim().length > 0,
      )
      .map((loan) => loan.borrowerBusinessId as string),
  );
  // Current operation-model limitation: only named company operating cashflows
  // are routed. Shared premiums, upkeep, tax accrual, and investor share remain
  // founder-level because the model has no per-company allocation for those costs.
  const companyReceipts = registry
    .filter((company) => company.owned && company.operating && companyDebtIds.has(company.id))
    .map((company) => ({
      id: company.id,
      name: company.name,
      amount: round(
        (Number.isFinite(company.settlementCashflow)
          ? Number(company.settlementCashflow)
          : company.pendingSettlementAmount > 0
            ? company.pendingSettlementAmount
            : company.hourlyNet) * multiplier,
      ),
    }));
  const routedCompanyCashflow = companyReceipts.reduce(
    (sum, receipt) => sum + receipt.amount,
    0,
  );
  const founderBusinessCashflow = businessCashflow - routedCompanyCashflow;
  const companyTreasuries: Record<string, number> = {
    ...(state.bank.companyTreasuries || {}),
  };
  let companyTreasuriesChanged = false;
  const treasuryBalance = (companyId: string) => {
    const value = companyTreasuries[companyId];
    return Number.isFinite(value) ? Number(value) : 0;
  };
  for (const receipt of companyReceipts) {
    if (receipt.amount === 0) continue;
    companyTreasuries[receipt.id] = round(
      treasuryBalance(receipt.id) + receipt.amount,
    );
    companyTreasuriesChanged = true;
  }

  // Costs shared across the current model are paid from founder checking before
  // founder loans are evaluated; company EMIs can see only their own treasury.
  let founderFunds = Math.max(
    0,
    positive(state.cash) +
      founderBusinessCashflow +
      interest +
      maturityPayout +
      insurancePayout -
      premium -
      assetUpkeep -
      share,
  );
  const loanProcessingOrder = loans
    .map((item, index) => {
      const hasDueAt = Number.isFinite(item.nextDueAt);
      const dueAt = hasDueAt
        ? Number(item.nextDueAt)
        : timestamp;
      const hadDueGameDay = Number.isFinite(item.nextDueGameDay);
      const inferredDueGameDay = hadDueGameDay
        ? !hasDueAt && settlementGameDay === undefined
          ? Math.max(0, Number(item.settlementsElapsed) || 0) + 1
          : Math.floor(Number(item.nextDueGameDay))
        : settlementGameDay !== undefined
          ? settlementGameDay + (timestamp >= dueAt ? 0 : 1)
          : timestamp >= dueAt
            ? 0
            : 1;
      const paymentGameDay =
        settlementGameDay ??
        (timestamp >= dueAt ? inferredDueGameDay : inferredDueGameDay - 1);
      const gracePending =
        Math.max(0, Number(item.graceSettlements) || 0) >
        Math.max(0, Number(item.settlementsElapsed) || 0);
      const eligiblePaymentGameDay = gracePending
        ? Math.min(paymentGameDay, inferredDueGameDay - 1)
        : paymentGameDay;
      const paymentLoan =
        hadDueGameDay && (hasDueAt || settlementGameDay !== undefined)
        ? item
        : { ...item, nextDueGameDay: inferredDueGameDay };
      const companyId =
        typeof item.borrowerBusinessId === "string" &&
        item.borrowerBusinessId.trim().length > 0
          ? item.borrowerBusinessId
          : null;
      return {
        item,
        index,
        companyId,
        paymentLoan,
        paymentGameDay: eligiblePaymentGameDay,
        requestedAmount: isActiveLoan(item)
          ? getAutomaticPaymentRequest(paymentLoan, eligiblePaymentGameDay)
          : 0,
      };
    })
    .sort((a, b) => {
      const aAccount = a.companyId ? `company:${a.companyId}` : "founder";
      const bAccount = b.companyId ? `company:${b.companyId}` : "founder";
      return (
        aAccount.localeCompare(bAccount) ||
        a.requestedAmount - b.requestedAmount ||
        a.index - b.index
      );
    });
  const loanLedger: BankLedgerEntry[] = [];
  let totalEmi = 0;
  let founderEmi = 0;
  let totalLoanInterest = 0;
  let totalLoanPrincipal = 0;
  const loanUpdates: BankLoan[] = [...loans];
  for (const scheduled of loanProcessingOrder) {
    const { item, index, companyId, paymentLoan, paymentGameDay } = scheduled;
    if (!isActiveLoan(item)) continue;

    // Only the scheduler's advanced settlement cursor makes this installment due.
    // Legacy callers without that cursor use nextDueAt as their timing fallback.
    const availableFunds = companyId
      ? Math.max(0, treasuryBalance(companyId))
      : founderFunds;
    const payment = evaluateAutomaticPayment(
      paymentLoan,
      availableFunds,
      paymentGameDay,
    );
    const duePayment = payment.requestedAmount > 0;
    if (companyId && payment.amountApplied > 0) {
      companyTreasuries[companyId] = round(
        treasuryBalance(companyId) - payment.amountApplied,
      );
      companyTreasuriesChanged = true;
    } else if (!companyId && payment.amountApplied > 0) {
      founderFunds = Math.max(0, founderFunds - payment.amountApplied);
      founderEmi += payment.amountApplied;
    }
    totalEmi += payment.amountApplied;
    totalLoanInterest += payment.interestPaid;
    totalLoanPrincipal += payment.principalPaid;
    if (duePayment) {
      const shortfall = payment.remainingInstallment;
      loanLedger.push(
        entry(
          `settle-emi-${timestamp}-${item.id}`,
          "EMI",
          `${item.name} EMI`,
          -payment.amountApplied,
          timestamp,
          shortfall > 0
            ? `Payment shortfall ${round(shortfall)} · paid ${round(payment.amountApplied)} of ${round(payment.requestedAmount)} · postponed and remains due${companyId ? ` · from ${item.borrowerBusinessName || companyId} treasury` : " · from founder checking"}`
            : `Paid ${round(payment.amountApplied)} · interest ${round(payment.interestPaid)} · principal ${round(payment.principalPaid)}${companyId ? ` · from ${item.borrowerBusinessName || companyId} treasury` : " · from founder checking"}`,
        ),
      );
    }
    const completedInstallment =
      payment.installmentCompleted && !payment.paidOff;
    loanUpdates[index] = {
      ...payment.loan,
      settlementsElapsed: Math.max(0, Number(item.settlementsElapsed) || 0) + 1,
      ...(completedInstallment ? { nextDueAt: timestamp + GAME_MONTH_MS } : {}),
    };
  }

  const taxableIncome = Math.max(
    0,
    revenue + interest - totalLoanInterest - assetUpkeep - premium,
  );
  const priorGains = (state.bank.taxRecords || [])
    .filter((item) => item.status !== "PAID")
    .reduce((sum, item) => sum + positive(item.capitalGains), 0);
  const tax = calculateTax(
    taxableIncome * GAME_DAYS_PER_YEAR,
    totalLoanInterest * GAME_DAYS_PER_YEAR +
      assetUpkeep * GAME_DAYS_PER_YEAR +
      premium * GAME_DAYS_PER_YEAR,
    priorGains,
    registry
      .filter((item) => item.owned && item.operating)
      .reduce((sum, item) => sum + item.hourlyNet * 0.2, 0),
  );
  const taxAccrual =
    tax.federal / GAME_DAYS_PER_YEAR +
    tax.state / GAME_DAYS_PER_YEAR +
    tax.payroll / GAME_DAYS_PER_YEAR +
    tax.capitalGains / GAME_DAYS_PER_YEAR;
  const taxRecords: TaxRecord[] = [
    ...(state.bank.taxRecords || []).filter(
      (item) => item.status !== "ESTIMATE",
    ),
    { ...tax, id: `tax-${timestamp}`, dueAt: timestamp + 90 * 24 * 3600000 },
  ];
  const items: BankLedgerEntry[] = [
    entry(
      `settle-business-${timestamp}`,
      "BUSINESS_REVENUE",
      "Business revenue",
      founderBusinessCashflow,
      timestamp,
      state.taxiCompany?.status === "operating"
        ? `Unified hourly settlement · founder receipt${routedCompanyCashflow !== 0 ? ` · ${round(routedCompanyCashflow)} routed to company treasuries` : ""}${businessCashflow !== revenue ? ` · business net income ${round(revenue)}` : ""}`
        : businessCashflow !== revenue
          ? `Actual sale proceeds · modeled net business income ${round(revenue)}${routedCompanyCashflow !== 0 ? ` · ${round(routedCompanyCashflow)} routed to company treasuries` : ""}`
          : `Unified hourly settlement${routedCompanyCashflow !== 0 ? ` · ${round(routedCompanyCashflow)} routed to company treasuries` : ""}`,
    ),
    ...companyReceipts
      .filter((receipt) => receipt.amount !== 0)
      .map((receipt) =>
        entry(
          `settle-company-treasury-${timestamp}-${receipt.id}`,
          "BUSINESS_REVENUE",
          `${receipt.name} treasury receipt`,
          receipt.amount,
          timestamp,
          "Company settlement cashflow routed to its named treasury because the company has a company-keyed loan; not credited to founder cash",
        ),
      ),
    entry(
      `settle-interest-${timestamp}`,
      "INTEREST",
      "Savings and deposit interest",
      interest,
      timestamp,
      "Actual balances and APY",
    ),
    ...loanLedger,
    entry(
      `settle-premium-${timestamp}`,
      "PREMIUM",
      "Insurance premiums",
      -premium,
      timestamp,
      "Active policies",
    ),
    entry(
      `settle-upkeep-${timestamp}`,
      "UPKEEP",
      "Lifestyle upkeep",
      -assetUpkeep,
      timestamp,
      "Owned lifestyle assets",
    ),
    entry(
      `settle-investor-${timestamp}`,
      "INVESTOR",
      "Investor profit share",
      -share,
      timestamp,
      "Ownership-based deduction",
    ),
    entry(
      `settle-tax-${timestamp}`,
      "TAX",
      "Tax accrual",
      -taxAccrual,
      timestamp,
      "Accrued liability; not paid until Tax Day",
    ),
  ];
  if (maturityPayout > 0)
    items.push(
      entry(
        `deposit-maturity-${timestamp}`,
        "INTEREST",
        "Deposit maturity payout",
        maturityPayout,
        timestamp,
        "Principal plus earned term interest",
      ),
    );
  if (insurancePayout > 0)
    items.push(
      entry(
        `insurance-payout-${timestamp}`,
        "INSURANCE",
        "Recession insurance payout",
        insurancePayout,
        timestamp,
        "Covered negative event payout after deductible",
      ),
    );
  // Company-loan payments affect only companyTreasuries, never founder cashDelta.
  const founderCashDelta = round(
    founderBusinessCashflow +
      interest +
      maturityPayout +
      insurancePayout -
      founderEmi -
      premium -
      assetUpkeep -
      share,
  );
  const projectedHourlyNet = founderCashDelta;
  const nextBusinesses = (state.businesses || []).map((business) =>
    business.pendingSettlementAmount
      ? { ...business, pendingSettlementAmount: 0 }
      : business,
  );
  const nextBusinessSources = state.businessSources
    ? advanceSpecializedBusinessSources(state.businessSources, timestamp)
    : undefined;
  const nextRegistry = nextBusinessSources
    ? buildCanonicalBusinessRegistry({
        businesses: nextBusinesses,
        ...nextBusinessSources,
      })
    : getBusinessRegistry(state).map((business) =>
        business.pendingSettlementAmount
          ? { ...business, pendingSettlementAmount: 0 }
          : business,
      );
  return {
    state: {
      ...state,
      ...(settlementGameDay !== undefined
        ? { gameDayCounter: settlementGameDay }
        : {}),
      businessRegistry: nextRegistry,
      businesses: nextBusinesses,
      businessSources: nextBusinessSources,
      bank: {
        ...state.bank,
        loans: loanUpdates,
        deposits: matured,
        taxRecords,
        ...(companyTreasuriesChanged ? { companyTreasuries } : {}),
      },
    },
    cashDelta: founderCashDelta,
    projectedHourlyNet: round(projectedHourlyNet),
    ledger: items,
    breakdown: {
      businessRevenue: revenue,
      businessCashflow,
      interest,
      loanInterest: totalLoanInterest,
      loanPrincipal: totalLoanPrincipal,
      emi: totalEmi,
      premiums: premium,
      upkeep: assetUpkeep,
      investorShare: share,
      taxAccrual,
    },
  };
}

export const emptyFinancialState = (now = Date.now()): FinancialGameState => ({
  cash: 0,
  bank: {
    savingsBalance: 0,
    businessCheckingBalance: 0,
    deposits: [],
    loans: [],
    insurance: [],
    investors: [],
    savingsRateBoostUntil: 0,
    taxRecords: [],
    marketEvents: [],
  },
  assets: [],
  holdings: {},
  owned: [],
  lifestyleAssets: [],
  businesses: [],
  systemTimeMs: now,
});
