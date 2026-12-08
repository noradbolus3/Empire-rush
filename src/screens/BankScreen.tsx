import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { ChipRow } from "../components/ChipRow";
import { FOUNDER_BANK_LABEL } from "../navigation/navigationContract";
import {
  achievementIds,
  addLedger,
  BANK_SETTLEMENT_MS,
  EARLY_PAYOFF_FEE_RATE,
  bankApr,
  bankEventForTick,
  bankTier,
  calculateCompanyValuation,
  calculateQuarterlyTaxEstimate,
  canAcceptOffer,
  creditBreakdown,
  calculateFico,
  createLoan,
  depositSpec,
  depositSpec as depositTerms,
  insuranceSpec,
  isActiveLoan,
  canOriginateLoan,
  loanProduct,
  money,
  monthlyPayment,
  openDeposit,
  withdrawDeposit,
  progressiveFederalTax,
  totalDebt,
  totalDebtCap,
  underwriteLoan,
} from "../engine/bankEngine";
import {
  applyLoanPayment,
  getAutomaticPaymentRequest,
  getInstallmentSnapshot,
  getLoanPayoffAmount,
} from "../engine/loanPaymentEngine";
import {
  BankState,
  BankTab,
  BankOffer,
  DepositProduct,
  InsuranceProduct,
  InvestorInstrument,
  InvestorRound,
  LoanProduct,
  PHASE2_ACHIEVEMENTS,
} from "../types/bank";
import { commitCashTransaction } from "../engine/transactionGateway";
import type { BankLedgerEntry } from "../types/bank";
import { calculateNetWorth } from "../engine/financialCore";
import type { CanonicalBusiness } from "../engine/canonicalBusinessRegistry";
import type { BorrowerBusinessContext } from "../engine/bankEngine";
import {
  GAME_DAYS_PER_MONTH,
  GAME_DAYS_PER_YEAR,
  daysUntilNextGameTaxDue,
  dueGameTaxQuarterKey,
  gameCalendarPosition,
} from "../engine/gameCalendar";
import { designSystem } from "../theme/designSystem";
import type { IPOListing } from "../types/ipo";
import { canIssueCompanyEquity, companyEquitySummary } from "../engine/companyEquity";

const C = {
  bg: designSystem.colors.background,
  panel: designSystem.colors.card,
  panel2: designSystem.colors.highlight,
  green: designSystem.colors.primary,
  red: designSystem.colors.negative,
  cyan: designSystem.colors.cyan,
  gold: designSystem.colors.gold,
  slate: designSystem.colors.border,
  text: designSystem.colors.heading,
  muted: designSystem.colors.secondary,
};
const bankingVisuals = {
  home: { source: require("../../assets/banking/headquarters.webp"), label: "HEADQUARTERS · BANKING OPERATIONS" },
  setup: { source: require("../../assets/banking/headquarters.webp"), label: "BANK SETUP · HEADQUARTERS" },
  accounts: { source: require("../../assets/banking/banking-hall.webp"), label: "BANKING HALL · CUSTOMER ACCOUNTS" },
  loans: { source: require("../../assets/banking/loans-credit.webp"), label: "CREDIT DESK · LOANS & UNDERWRITING" },
  operations: { source: require("../../assets/banking/treasury-risk.webp"), label: "OPERATIONS FLOOR · EMPLOYEES & EXPENSES" },
  branches: { source: require("../../assets/banking/digital-branches.webp"), label: "DIGITAL BANKING · BRANCH NETWORK" },
  investors: { source: require("../../assets/banking/treasury-risk.webp"), label: "TREASURY FLOOR · INVESTOR CAPITAL" },
  enterprise: { source: require("../../assets/banking/treasury-risk.webp"), label: "ENTERPRISE BANKING · EXPANSION" },
  credit: { source: require("../../assets/banking/loans-credit.webp"), label: "CREDIT DESK · FICO & RISK" },
  deposits: { source: require("../../assets/banking/banking-hall.webp"), label: "CUSTOMER ACCOUNTS · DEPOSITS" },
  insurance: { source: require("../../assets/banking/treasury-risk.webp"), label: "RISK OFFICE · INSURANCE COVERAGE" },
  tax: { source: require("../../assets/banking/treasury-risk.webp"), label: "CONTROL ROOM · TAX & REPORTING" },
  history: { source: require("../../assets/banking/banking-hall.webp"), label: "OPERATIONS · FINANCIAL LEDGER" },
  inspector: { source: require("../../assets/banking/digital-branches.webp"), label: "DIGITAL BANKING · LIVE INSPECTOR" },
} as const;
const tabs = [
  { id: "home", label: "Bank Home" },
  { id: "accounts", label: "Accounts" },
  { id: "loans", label: "Loans" },
  { id: "investors", label: "Investors" },
  { id: "credit", label: "Credit" },
  { id: "deposits", label: "Deposits" },
  { id: "insurance", label: "Insurance" },
  { id: "tax", label: "Tax" },
  { id: "history", label: "History" },
  { id: "inspector", label: "Inspector" },
];
const loanProducts: LoanProduct[] = [
  "SBA_MICROLOAN",
  "SBA_STARTUP",
  "TERM_LOAN",
  "LINE_OF_CREDIT",
  "COMMERCIAL_MORTGAGE",
  "EQUIPMENT_FINANCE",
  "CREDIT_CARD",
];
const roundNames: InvestorRound[] = [
  "FRIENDS_FAMILY",
  "ANGEL",
  "PRE_SEED",
  "SEED",
  "SERIES_A",
  "SERIES_B",
  "SERIES_C",
  "IPO",
];
const instruments: InvestorInstrument[] = [
  "SAFE",
  "CONVERTIBLE_NOTE",
  "PRICED_EQUITY",
];
const depositProducts: DepositProduct[] = [
  "CD_3M",
  "CD_6M",
  "CD_12M",
  "RETIREMENT_IRA",
  "TREASURY_BILL",
  "TREASURY_NOTE",
  "TREASURY_BOND",
];
const insuranceProducts: InsuranceProduct[] = [
  "GENERAL_LIABILITY",
  "PROPERTY",
  "COMMERCIAL_AUTO",
  "KEY_PERSON",
  "CYBER",
];
const fmtDate = (value: number) =>
  new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
type Props = {
  cash: number;
  netWorth: number;
  hourlyIncome: number;
  financialState: any;
  ledger: BankLedgerEntry[];
  state: BankState;
  businesses?: any[];
  businessRegistry?: CanonicalBusiness[];
  ipoListings?: Record<string, IPOListing>;
  gameDayCounter: number;
  onStateChange: (next: BankState) => void;
  onCashChange: (next: React.SetStateAction<number>) => void;
  onBreaking: (message: string) => void;
  onHaptic?: (success?: boolean) => void;
};
type BankAccountKey = "checking" | "savings" | "business" | `company:${string}`;
type BankExpansionState = {
  headquartersLevel?: number;
  employeeCount?: number;
  branchCount?: number;
  digitalUsers?: number;
  operatingExpensePerSettlement?: number;
  enterpriseTier?: "LOCAL" | "REGIONAL" | "NATIONAL";
};

export default function BankScreen({
  cash,
  financialState,
  ledger,
  hourlyIncome,
  state,
  businesses = [],
  businessRegistry,
  ipoListings = {},
  gameDayCounter,
  onStateChange,
  onCashChange,
  onBreaking,
  onHaptic,
}: Props) {
  const netWorth = calculateNetWorth(financialState);
  const companyValue = businessRegistry?.length
    ? businessRegistry.filter((item) => item.owned).reduce((sum, item) => sum + item.valuation, 0)
    : calculateCompanyValuation(businesses);
  const [tab, setTab] = useState<BankTab>("home");
  const [pendingInvestorOffer, setPendingInvestorOffer] = useState<BankOffer | null>(null);
  const [search, setSearch] = useState("");
  const current = tabs.find((item) => item.id === tab)?.label || "Bank Home";
  const update = (next: BankState) =>
    onStateChange({ ...next, companyValuation: companyValue });
  const expansion = state as BankState & BankExpansionState;
  const chargeCapital = (amount: number, label: string, detail: string) => {
    if (cash < amount) {
      Alert.alert("CAPITAL REQUIRED", `Need ${money(amount - cash)} more in Checking.`);
      return false;
    }
    onCashChange((value) => Math.max(0, value - amount));
    onBreaking(`${label} · ${money(amount)} invested.`);
    onHaptic?.(true);
    return true;
  };
  const upgradeHeadquarters = () => {
    const level = Math.max(1, Number(expansion.headquartersLevel) || 1);
    const cost = 12_000 * level;
    if (!chargeCapital(cost, `Headquarters Level ${level + 1}`, "Bank setup and compliance capacity")) return;
    update(addLedger({ ...state, headquartersLevel: level + 1, operatingExpensePerSettlement: Math.max(25, (expansion.operatingExpensePerSettlement || 25) + 10) } as BankState, "PURCHASE", `Headquarters Level ${level + 1}`, -cost, Date.now(), "Bank setup and compliance capacity"));
  };
  const hireEmployee = () => {
    const cost = 2_500;
    if (!chargeCapital(cost, "Bank employee onboarding", "Adds one employee; payroll is charged each settlement")) return;
    const employees = (expansion.employeeCount || 0) + 1;
    update(addLedger({ ...state, employeeCount: employees, operatingExpensePerSettlement: (expansion.operatingExpensePerSettlement || 25) + 18 } as BankState, "PURCHASE", "Bank employee onboarding", -cost, Date.now(), "Adds one employee; payroll is charged each settlement"));
  };
  const openBranch = () => {
    const cost = 18_000;
    if (!chargeCapital(cost, "Branch opening", "Adds one physical branch and customer capacity")) return;
    const branches = (expansion.branchCount || 0) + 1;
    update(addLedger({ ...state, branchCount: branches, digitalUsers: (expansion.digitalUsers || 0) + 250, operatingExpensePerSettlement: (expansion.operatingExpensePerSettlement || 25) + 35 } as BankState, "PURCHASE", "Branch opening", -cost, Date.now(), "Adds one physical branch and customer capacity"));
  };
  const launchEnterprise = () => {
    const tier = expansion.enterpriseTier || "LOCAL";
    const cost = tier === "LOCAL" ? 40_000 : tier === "REGIONAL" ? 150_000 : 0;
    const next = tier === "LOCAL" ? "REGIONAL" : tier === "REGIONAL" ? "NATIONAL" : "NATIONAL";
    if (cost && !chargeCapital(cost, `${next} enterprise banking`, "Expansion capital for commercial accounts")) return;
    update(addLedger({ ...state, enterpriseTier: next } as BankState, "PURCHASE", `${next} enterprise banking`, -cost, Date.now(), "Expansion capital for commercial accounts"));
  };
  const celebrate = (label: string) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert(
      "ACHIEVEMENT UNLOCKED",
      `${label}\nReward: Bank rate discount and tier progress boost.`,
    );
  };
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferAmount, setTransferAmount] = useState("500");
  const [manualPaymentAmounts, setManualPaymentAmounts] = useState<Record<string, string>>({});
  const [transferFrom, setTransferFrom] = useState<BankAccountKey>("checking");
  const [transferTo, setTransferTo] = useState<BankAccountKey>("savings");
  const knownCompanyIds = new Set((businessRegistry || []).filter((item) => item.owned).map((item) => item.id));
  const transferAccounts = [
    { id: "checking" as const, name: "Founder Checking", balance: cash },
    { id: "savings" as const, name: "Founder Savings", balance: state.savingsBalance },
    { id: "business" as const, name: "Legacy / Unassigned Business Checking", balance: state.businessCheckingBalance },
    ...(businessRegistry || []).filter((item) => item.owned).map((item) => ({
      id: `company:${item.id}` as BankAccountKey,
      name: item.name,
      balance: Math.max(0, Number(state.companyTreasuries?.[item.id]) || 0),
    })),
    ...Object.entries(state.companyTreasuries || {}).filter(([id]) => !knownCompanyIds.has(id)).map(([id, balance]) => ({
      id: `company:${id}` as BankAccountKey,
      name: businessRegistry?.find((item) => item.id === id)?.name || state.loans.find((loan) => loan.borrowerBusinessId === id)?.borrowerBusinessName || id,
      balance: Math.max(0, Number(balance) || 0),
    })),
  ];
  const confirmTransfer = () => setTransferOpen(true);
  const executeTransfer = () => {
    const amount = Math.max(
      0,
      Math.min(Number(transferAmount) || 0, Number.MAX_SAFE_INTEGER),
    );
    if (amount <= 0 || transferFrom === transferTo)
      return Alert.alert(
        "TRANSFER UNAVAILABLE",
        "Enter a positive amount and choose two different accounts.",
      );
    const balances = Object.fromEntries(transferAccounts.map((account) => [account.id, account.balance])) as Record<BankAccountKey, number>;
    const source = balances[transferFrom] || 0;
    const fromName = transferAccounts.find((item) => item.id === transferFrom)?.name || "Source account";
    const toName = transferAccounts.find((item) => item.id === transferTo)?.name || "Destination account";
    if (amount > source)
      return Alert.alert(
        "TRANSFER DECLINED",
        `Available in ${fromName}: ${money(source)}.`,
      );
    const nextBalances = { ...balances, [transferFrom]: source - amount, [transferTo]: (balances[transferTo] || 0) + amount };
    const treasury: Record<string, number> = { ...(state.companyTreasuries || {}) };
    let checkingBalance = cash;
    let savingsBalance = state.savingsBalance;
    let legacyBusinessBalance = state.businessCheckingBalance;
    for (const [key, value] of Object.entries(nextBalances) as [BankAccountKey, number][]) {
      if (key === "checking") checkingBalance = value;
      else if (key === "savings") savingsBalance = value;
      else if (key === "business") legacyBusinessBalance = value;
      else treasury[key.slice("company:".length)] = Math.max(0, value);
    }
    const timestamp = Date.now();
    const transactionId = `transfer-${timestamp}-${state.ledger.length}`;
    const legs: BankLedgerEntry[] = [
      { id: `${transactionId}-debit`, kind: "TRANSFER", label: `${fromName} → ${toName}`, amount: -amount, timestamp, detail: `Transfer debit · ${fromName} to ${toName}` },
      { id: `${transactionId}-credit`, kind: "TRANSFER", label: `${fromName} → ${toName}`, amount, timestamp, detail: `Transfer credit · ${fromName} to ${toName}` },
    ];
    update({ ...state, savingsBalance, businessCheckingBalance: legacyBusinessBalance, companyTreasuries: treasury, ledger: [...state.ledger, ...legs].slice(-200) });
    if (checkingBalance !== cash) onCashChange(checkingBalance);
    setTransferOpen(false);
    onBreaking(
      `Bank transfer completed · ${money(amount)} moved to ${toName}.`,
    );
    onHaptic?.(true);
  };
  const applyLoan = (
    product: LoanProduct,
    requested: number,
    termMonths?: number,
    borrowerBusiness?: BorrowerBusinessContext,
  ) => {
    if (!borrowerBusiness)
      return Alert.alert(
        "APPLICATION DECLINED",
        "Select an owned company as the borrower. All new loans must be tied to a business.",
      );
    const businessCollateral = {
      id: borrowerBusiness.id,
      name: borrowerBusiness.name,
      value: borrowerBusiness.valuation,
    };
    const settlementNumber = Math.floor(
      Number(state.lastSettlementAt || Date.now()) / BANK_SETTLEMENT_MS,
    );
    const originGuard = canOriginateLoan(state, settlementNumber);
    if (!originGuard.ok)
      return Alert.alert("APPLICATION DECLINED", originGuard.reason);
    const decision = underwriteLoan(
      state,
      product,
      requested,
      netWorth,
      hourlyIncome,
      businessCollateral,
      { ...borrowerBusiness, termMonths },
    );
    if (decision.decision === "DECLINE")
      return Alert.alert("APPLICATION DECLINED", decision.reason);
    const spec = loanProduct(product);
    Alert.alert(
      decision.decision === "COUNTER" ? "COUNTER-OFFER" : "LOAN APPROVED",
      `${borrowerBusiness.name}\n\n${decision.reason}\n\nAmount: ${money(decision.amount)}\nAPR: ${decision.apr.toFixed(2)}%\nPayment: ${money(monthlyPayment(decision.amount, decision.apr, termMonths || spec.termMonths))}/game-month\nFirst payment: 30 game-days from approval`,
      [
        { text: "Reject", style: "cancel" },
        {
          text: "Accept",
          onPress: () => {
            const loan = createLoan(
              state,
              product,
              decision.amount,
              decision.apr,
              Date.now(),
              termMonths,
              businessCollateral,
              {
                id: borrowerBusiness.id,
                name: borrowerBusiness.name,
                gameDayCounter,
              },
            );
            const withLoanProceeds = addLedger(
              {
                ...state,
                loans: [...state.loans, loan],
                companyTreasuries: {
                  ...(state.companyTreasuries || {}),
                  [borrowerBusiness.id]: Math.max(
                    0,
                    Number(state.companyTreasuries?.[borrowerBusiness.id]) || 0,
                  ) + loan.principal - loan.originationFee,
                },
                lastLoanOriginationSettlement: settlementNumber,
                ficoScore: Math.max(300, state.ficoScore - 4),
              },
              "LOAN",
              `${spec.name} funded`,
              decision.amount,
              Date.now(),
              `Business loan · borrower ${borrowerBusiness.name} · gross principal; net proceeds go to its named treasury`,
            );
            const next = addLedger(
              withLoanProceeds,
              "FEE",
              `${spec.name} origination fee`,
              -loan.originationFee,
              Date.now(),
              "Loan origination fee withheld from funded proceeds",
            );
            update(next);
            onBreaking(
              `Loan approved · ${money(loan.principal - loan.originationFee)} net proceeds credited to ${borrowerBusiness.name} Treasury.`,
            );
            onHaptic?.(true);
            if (!state.achievements.includes("FIRST_LOAN"))
              celebrate("First Loan");
          },
        },
      ],
    );
  };
  const payLoan = (loanId: string, requestedAmount: number, payoff = false) => {
    const loan = state.loans.find((item) => item.id === loanId);
    if (!loan || !isActiveLoan(loan))
      return Alert.alert("PAYMENT UNAVAILABLE", "This loan is no longer active.");
    const companyId = typeof loan.borrowerBusinessId === "string" ? loan.borrowerBusinessId : null;
    const accountBalance = companyId
      ? Math.max(0, Number(state.companyTreasuries?.[companyId]) || 0)
      : Math.max(0, cash);
    const paymentAmount = payoff
      ? getLoanPayoffAmount(loan, gameDayCounter)
      : Math.max(0, Number(requestedAmount) || 0);
    const fee = payoff ? Number((Math.max(0, loan.balance) * EARLY_PAYOFF_FEE_RATE).toFixed(2)) : 0;
    const debit = Number((paymentAmount + fee).toFixed(2));
    if (paymentAmount <= 0)
      return Alert.alert("NO PAYMENT DUE", "Enter a positive custom amount or wait until the installment is due.");
    if (debit > accountBalance)
      return Alert.alert(
        "PAYMENT DECLINED",
        `Need ${money(debit - accountBalance)} more in ${companyId ? "the borrower company's Treasury" : "Founder Checking"}. Company loans never debit another account.`,
      );
    const result = applyLoanPayment(loan, paymentAmount, gameDayCounter);
    if (result.amountApplied <= 0)
      return Alert.alert("PAYMENT DECLINED", "No amount could be applied to this loan.");
    const timestamp = Date.now();
    let next = {
      ...state,
      loans: state.loans.map((item) => item.id === loanId ? result.loan : item),
      ...(companyId
        ? { companyTreasuries: { ...(state.companyTreasuries || {}), [companyId]: Number((accountBalance - debit).toFixed(2)) } }
        : {}),
    };
    next = addLedger(
      next,
      "EMI",
      payoff ? `${loan.name} payoff` : `${loan.name} manual payment`,
      -result.amountApplied,
      timestamp,
      `Interest ${money(result.interestPaid)} · principal ${money(result.principalPaid)} · ${companyId ? `paid from ${loan.borrowerBusinessName || companyId} Treasury` : "paid from Founder Checking"}${result.remainingInstallment > 0 ? ` · installment remainder ${money(result.remainingInstallment)}` : ""}`,
    );
    if (fee > 0)
      next = addLedger(next, "FEE", `${loan.name} early payoff fee`, -fee, timestamp, "1% early-payoff fee; principal payment is recorded separately");
    update(next);
    if (!companyId) onCashChange(accountBalance - debit);
    onBreaking(
      payoff
        ? `${loan.name} paid off · ${companyId ? `${loan.borrowerBusinessName || companyId} Treasury` : "Founder Checking"} debited ${money(debit)}.`
        : `${money(result.amountApplied)} payment applied to ${loan.name} · interest first, then principal.`,
    );
    onHaptic?.(true);
  };
  const prepayLoan = (loanId: string) => payLoan(loanId, 0, true);
  const pitch = (
    round: InvestorRound,
    instrument: InvestorInstrument,
    companyId: string,
  ) => {
    const targetCompany = businessRegistry?.find(
      (item) => item.id === companyId && item.owned,
    );
    if (!targetCompany)
      return Alert.alert(
        "CHOOSE A COMPANY",
        "Angel and venture equity must be issued by a specific owned company. Acquire a business first.",
      );
    if (ipoListings[targetCompany.id]?.stage === "public")
      return Alert.alert(
        "PUBLIC COMPANY",
        "This company is already public. New private-round equity is disabled so the public float and founder ownership cannot exceed 100%.",
      );
    const amount =
      round === "FRIENDS_FAMILY"
        ? 25_000
        : round === "ANGEL"
          ? 75_000
          : round === "PRE_SEED"
            ? 150_000
            : round === "SEED"
              ? 350_000
              : round === "SERIES_A"
                ? 750_000
                : round === "SERIES_B"
                  ? 2_000_000
                  : round === "SERIES_C"
                    ? 8_000_000
                    : 25_000_000;
    const equity =
      round === "SEED"
        ? 15
        : round === "SERIES_A"
          ? 20
          : round === "SERIES_B"
            ? 18
            : round === "SERIES_C"
              ? 15
              : round === "IPO"
                ? 12
                : 10;
    const roundLabel = round.replace(/_/g, " ");
    if (
      state.investors.some(
        (item) => item.round === round && item.companyId === targetCompany.id,
      )
    )
      return Alert.alert(
        "ROUND ALREADY FUNDED",
        `You have already closed a ${roundLabel} round for ${targetCompany.name}. Pick the next round for this company.`,
      );
    const requiredPreMoney = Math.round(amount / (equity / 100) - amount);
    if (targetCompany.valuation < requiredPreMoney)
      return Alert.alert(
        "VALUATION TOO LOW",
        `${targetCompany.name} needs a valuation of at least ${money(requiredPreMoney)} for this ${roundLabel} offer. Its current company valuation is ${money(targetCompany.valuation)}.`,
      );
    const ownership = companyEquitySummary(state.investors, targetCompany.id);
    if (!canIssueCompanyEquity(state.investors, targetCompany.id, equity))
      return Alert.alert(
        "CAP TABLE FULL",
        `Only ${ownership.remainingPercent.toFixed(2)}% founder equity remains in ${targetCompany.name}.`,
      );
    Alert.alert(
      "TERM SHEET READY",
      `${targetCompany.name}\n${roundLabel} · ${String(instrument).replace(/_/g, " ")}\nInvestment: ${money(amount)}\nCompany valuation: ${money(targetCompany.valuation)}\nEquity in ${targetCompany.name}: ${equity}%`,
      [
        { text: "Reject", style: "cancel" },
        {
          text: "Accept",
          onPress: () => {
            const investor = {
              id: `investor-${Date.now()}`,
              firm: [
                "Harborlight Ventures",
                "Northline Capital",
                "Pioneer Ridge VC",
              ][state.investors.length % 3],
              round,
              instrument,
              invested: amount,
              equityPercent: equity,
              companyId: targetCompany.id,
              companyName: targetCompany.name,
              boardSeat:
                round === "SERIES_A" ||
                round === "SERIES_B" ||
                round === "SERIES_C",
              joinedAt: Date.now(),
            };
            update(
              addLedger(
                { ...state, investors: [...state.investors, investor] },
                "INVESTOR",
                `${round.replace("_", " ")} · ${targetCompany.name}`,
                amount,
                Date.now(),
                `${instrument} term sheet accepted · ${equity}% ownership in ${targetCompany.name}`,
              ),
            );
            onCashChange((value) =>
              Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value + amount)),
            );
            onBreaking(
              `${targetCompany.name} funding · ${round.replace("_", " ")} capital credited.`,
            );
            onHaptic?.(true);
          },
        },
      ],
    );
  };
  const withdraw = (deposit: any) => {
    const result = withdrawDeposit(deposit, Date.now());
    update(
      addLedger(
        {
          ...state,
          deposits: state.deposits.map((item) =>
            item.id === deposit.id ? result.next : item,
          ),
        },
        "WITHDRAWAL",
        `${deposit.name} withdrawal`,
        result.amount,
        Date.now(),
        result.penalty
          ? `Early withdrawal penalty ${money(result.penalty)}`
          : "Maturity payout",
      ),
    );
    onCashChange((value) => value + result.amount);
    onBreaking(`${deposit.name} paid ${money(result.amount)}.`);
    onHaptic?.(true);
  };
  const open = (product: DepositProduct) => {
    const amount = Math.min(cash, 1000);
    if (amount <= 0)
      return Alert.alert(
        "NO AVAILABLE CASH",
        "Checking must have cash before opening a deposit.",
      );
    const deposit = openDeposit(product, amount, Date.now());
    update(
      addLedger(
        { ...state, deposits: [...state.deposits, deposit] },
        "DEPOSIT",
        deposit.name,
        -amount,
        Date.now(),
        `${deposit.rate}% APY · matures ${fmtDate(deposit.maturesAt)}`,
      ),
    );
    onCashChange((value) => Math.max(0, value - amount));
    onBreaking(
      `${deposit.name} opened · matures ${fmtDate(deposit.maturesAt)}.`,
    );
    onHaptic?.(true);
  };
  const insure = (product: InsuranceProduct) => {
    const spec = insuranceSpec(product);
    if (cash < spec.premium)
      return Alert.alert(
        "PREMIUM DUE",
        `Need ${money(spec.premium)} in Checking.`,
      );
    const policy = {
      id: `policy-${Date.now()}`,
      product,
      ...spec,
      active: true,
      purchasedAt: Date.now(),
      lastPaidAt: Date.now(),
    };
    update(
      addLedger(
        { ...state, insurance: [...state.insurance, policy] },
        "INSURANCE",
        `${spec.name} policy`,
        -spec.premium,
        Date.now(),
        `${money(spec.coverage)} coverage · ${money(spec.deductible)} deductible`,
      ),
    );
    onCashChange((value) => Math.max(0, value - spec.premium));
    onBreaking(`${spec.name} policy active.`);
  };
  const acceptOffer = (offer: any) => {
    const gate = canAcceptOffer(offer, Date.now());
    if (state.acceptedOfferIds.includes(offer.id) || !gate.ok)
      return Alert.alert(
        "OFFER EXPIRED",
        gate.reason || "This Bank offer is no longer available.",
      );
    if (offer.kind === "LOAN") {
      if (!businessRegistry?.some((business) => business.owned))
        return Alert.alert(
          "BUSINESS REQUIRED",
          "Acquire a business before applying for a company loan.",
        );
      setTab("loans");
      return Alert.alert(
        "SELECT YOUR BORROWER",
        "This prequalified offer is not a loan yet. Choose an owned company in Loans to run its valuation and earnings checks, then accept the resulting application offer.",
      );
    }
    if (offer.kind === "INVESTOR") {
      setPendingInvestorOffer(offer as BankOffer);
      return;
    }
    const now = Date.now();
    let next = {
      ...state,
      offers: state.offers.filter((item) => item.id !== offer.id),
      acceptedOfferIds: [...state.acceptedOfferIds, offer.id],
    };
    if (offer.kind === "SAVINGS")
      next = { ...next, savingsRateBoostUntil: Number(offer.expiresAt || now) };
    update(
      addLedger(
        next,
        offer.kind === "LOAN"
          ? "LOAN"
          : offer.kind === "INVESTOR"
            ? "INVESTOR"
            : "INTEREST",
        `${offer.title} accepted`,
        Number(offer.amount) || 0,
        now,
        offer.detail,
      ),
    );
    onBreaking(`Offer accepted · ${offer.title}.`);
    onHaptic?.(true);
  };
  const acceptInvestorOfferForCompany = (
    offer: BankOffer,
    company: CanonicalBusiness,
  ) => {
    const now = Date.now();
    const gate = canAcceptOffer(offer, now);
    if (!gate.ok || state.acceptedOfferIds.includes(offer.id)) {
      setPendingInvestorOffer(null);
      return Alert.alert(
        "OFFER EXPIRED",
        gate.reason || "This Bank offer is no longer available.",
      );
    }
    if (!company.owned || ipoListings[company.id]?.stage === "public")
      return Alert.alert(
        "ISSUER UNAVAILABLE",
        "Choose an owned private company that is not already public.",
      );
    const equityPercent = 10;
    const ownership = companyEquitySummary(state.investors, company.id);
    if (!canIssueCompanyEquity(state.investors, company.id, equityPercent))
      return Alert.alert(
        "CAP TABLE FULL",
        `${company.name} has only ${ownership.remainingPercent.toFixed(2)}% founder equity remaining; this offer needs 10%.`,
      );
    const amount = Math.max(0, Number(offer.amount) || 0);
    const investor = {
      id: `investor-offer-${now}`,
      firm: "Offer Desk Capital",
      round: "SEED" as const,
      instrument: "SAFE" as const,
      invested: amount,
      equityPercent,
      companyId: company.id,
      companyName: company.name,
      boardSeat: false,
      joinedAt: now,
    };
    const next = {
      ...state,
      offers: state.offers.filter((item) => item.id !== offer.id),
      acceptedOfferIds: [...state.acceptedOfferIds, offer.id],
      investors: [...state.investors, investor],
    };
    update(
      addLedger(
        next,
        "INVESTOR",
        `${offer.title} · ${company.name}`,
        amount,
        now,
        `${offer.detail} · 10% equity in ${company.name}`,
      ),
    );
    onCashChange((value) =>
      Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value + amount)),
    );
    setPendingInvestorOffer(null);
    onBreaking(`${company.name} funding · company-specific capital credited.`);
    onHaptic?.(true);
  };
  const tax = calculateQuarterlyTaxEstimate(Math.max(0, hourlyIncome));
  const achievements = achievementIds(state, netWorth);
  const event = bankEventForTick(
    Math.floor(Date.now() / 3_600_000),
    Date.now(),
  );
  return (
    <View style={styles.root}>
      <View style={styles.moduleHead}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1}>{current}</Text>
          <Text style={styles.eyebrow} numberOfLines={1}>{FOUNDER_BANK_LABEL} · PERSONAL TREASURY</Text>
        </View>
      </View>
      <ChipRow
        items={tabs}
        selectedId={tab}
        onSelect={(id) => setTab(id as BankTab)}
        chipStyle={styles.tabChip}
        activeStyle={styles.tabChipActive}
        textStyle={styles.tabText}
        activeTextStyle={styles.tabTextActive}
      />
      <View style={styles.screenGap} />
      <BankVisual tab={tab} />
      {tab === "home" && (
        <BankHome
          cash={cash}
          netWorth={netWorth}
          companyValue={companyValue}
          state={state}
          achievements={achievements}
          event={event}
          onTransfer={confirmTransfer}
          onLoan={() => setTab("loans")}
          onPitch={() => setTab("investors")}
          onAcceptOffer={acceptOffer}
        />
      )}
      {tab === "setup" && (
        <BankSetup
          cash={cash}
          state={expansion}
          companyValue={companyValue}
          onUpgrade={upgradeHeadquarters}
        />
      )}
      {tab === "accounts" && (
        <Accounts
          cash={cash}
          state={state}
          businessRegistry={businessRegistry || []}
          onTransfer={confirmTransfer}
          onStateChange={update}
        />
      )}
      {tab === "loans" && (
        <Loans
          cash={cash}
          netWorth={netWorth}
          hourlyIncome={hourlyIncome}
          state={state}
          companyTreasuries={state.companyTreasuries || {}}
          businessRegistry={businessRegistry || []}
          gameDayCounter={gameDayCounter}
          manualPaymentAmounts={manualPaymentAmounts}
          onManualAmountChange={(loanId: string, value: string) => setManualPaymentAmounts((previous) => ({ ...previous, [loanId]: value }))}
          onApply={applyLoan}
          onManualPay={payLoan}
          onPrepay={prepayLoan}
        />
      )}
      {tab === "operations" && (
        <BankOperations cash={cash} state={expansion} onHire={hireEmployee} />
      )}
      {tab === "branches" && (
        <BankBranches cash={cash} state={expansion} onOpen={openBranch} />
      )}
      {tab === "investors" && (
        <Investors
          companies={businessRegistry?.filter((item) => item.owned) || []}
          ipoListings={ipoListings}
          state={state}
          onPitch={(round: InvestorRound, instrument: InvestorInstrument, companyId: string) =>
            pitch(round, instrument, companyId)
          }
        />
      )}
      {tab === "enterprise" && (
        <EnterpriseBanking
          netWorth={netWorth}
          companyValue={companyValue}
          state={expansion}
          onExpand={launchEnterprise}
          onPitch={() => {
            const target = businessRegistry?.find((item) => item.owned);
            if (target) pitch("SERIES_B", "SAFE", target.id);
            else
              Alert.alert(
                "ACQUIRE A COMPANY FIRST",
                "Investor equity must be issued by a named owned company.",
              );
          }}
        />
      )}
      {tab === "credit" && (
        <Credit state={state} onStateChange={update} onCelebrate={celebrate} />
      )}
      {tab === "deposits" && (
        <Deposits state={state} onOpen={open} onWithdraw={withdraw} />
      )}
      {tab === "insurance" && <Insurance state={state} onInsure={insure} />}
      {tab === "tax" && (
        <TaxPanel
          tax={tax}
          state={state}
          cash={cash}
          gameDayCounter={gameDayCounter}
          onStateChange={update}
          onCashChange={onCashChange}
          onBreaking={onBreaking}
        />
      )}
      {tab === "history" && (
        <History
          state={state}
          ledger={ledger}
          search={search}
          setSearch={setSearch}
        />
      )}
      {tab === "inspector" && (
        <Inspector
          cash={cash}
          state={state}
          financialState={financialState}
          hourlyIncome={hourlyIncome}
          ledger={ledger}
          event={event}
        />
      )}
      <Text style={styles.footer}>
        Simulated, fictional banking · No real deposits, credit, or financial
        products
      </Text>
      <TransferDialog
        visible={transferOpen}
        amount={transferAmount}
        setAmount={setTransferAmount}
        from={transferFrom}
        to={transferTo}
        setFrom={setTransferFrom}
        setTo={setTransferTo}
        onClose={() => setTransferOpen(false)}
        onConfirm={executeTransfer}
        accounts={transferAccounts.map((item) => ({
          id: item.id,
          label: `${item.name} · ${money(item.balance)}`,
        }))}
      />
      <Modal
        visible={Boolean(pendingInvestorOffer)}
        transparent
        animationType="slide"
        onRequestClose={() => setPendingInvestorOffer(null)}
      >
        <View style={styles.modalShade}>
          <View style={styles.transferSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>SELECT EQUITY ISSUER</Text>
              <Pressable onPress={() => setPendingInvestorOffer(null)}>
                <Text style={styles.close}>×</Text>
              </Pressable>
            </View>
            <Text style={styles.muted}>
              {pendingInvestorOffer
                ? `${pendingInvestorOffer.title} · ${money(Number(pendingInvestorOffer.amount) || 0)} for 10% equity. Choose the specific private company that issues the stake.`
                : ""}
            </Text>
            {(businessRegistry || [])
              .filter(
                (item) =>
                  item.owned && ipoListings[item.id]?.stage !== "public",
              )
              .map((company) => (
                <Pressable
                  key={company.id}
                  style={styles.listCard}
                  onPress={() =>
                    pendingInvestorOffer &&
                    acceptInvestorOfferForCompany(pendingInvestorOffer, company)
                  }
                >
                  <Text style={styles.cardTitle}>{company.name}</Text>
                  <Text style={styles.muted}>
                    Private company · {money(company.valuation)} valuation
                  </Text>
                </Pressable>
              ))}
            {!(businessRegistry || []).some(
              (item) => item.owned && ipoListings[item.id]?.stage !== "public",
            ) && (
              <Text style={styles.muted}>
                No eligible private company. Acquire a company first. Public companies cannot issue additional private equity.
              </Text>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function BankVisual({ tab }: { tab: BankTab }) {
  const visual = bankingVisuals[tab];
  return (
    <View style={styles.visualFrame}>
      <Image source={visual.source} style={styles.visualImage} resizeMode="cover" />
      <View style={styles.visualShade} />
      <Text style={styles.visualLabel}>{visual.label}</Text>
    </View>
  );
}

function BankSetup({ cash, state, companyValue, onUpgrade }: any) {
  const level = Math.max(1, Number(state.headquartersLevel) || 1);
  const cost = 12_000 * level;
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card title="BANK SETUP & HEADQUARTERS" copy="Build the compliance, treasury and customer-service foundation before expanding the network." accent={C.cyan} />
      <View style={styles.metricGrid}>
        <Metric label="HQ LEVEL" value={`Level ${level}`} />
        <Metric label="LIQUID CAPITAL" value={money(cash)} />
        <Metric label="COMPANY VALUE" value={money(companyValue)} />
      </View>
      <View style={styles.listCard}>
        <Text style={styles.cardTitle}>OPERATING CHARTER</Text>
        <Text style={styles.muted}>US simulation bank · fictional deposits, lending and treasury products.</Text>
        <Text style={styles.muted}>Next headquarters upgrade: {money(cost)} · improves compliance capacity.</Text>
        <Action label={`UPGRADE HQ · ${money(cost)}`} onPress={onUpgrade} />
      </View>
    </ScrollView>
  );
}

function BankOperations({ cash, state, onHire }: any) {
  const employees = Math.max(0, Number(state.employeeCount) || 0);
  const expense = Math.max(25, Number(state.operatingExpensePerSettlement) || 25);
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card title="OPERATIONS & EMPLOYEES" copy="Hire risk, servicing and treasury staff. Payroll and operating expenses are included in settlement accounting." accent={C.gold} />
      <View style={styles.metricGrid}>
        <Metric label="EMPLOYEES" value={String(employees)} />
        <Metric label="SETTLEMENT EXPENSE" value={money(expense)} />
        <Metric label="CHECKING" value={money(cash)} />
      </View>
      <View style={styles.listCard}>
        <Text style={styles.cardTitle}>NEXT HIRE</Text>
        <Text style={styles.muted}>Bank employee onboarding costs $2,500 and adds $18 per settlement for payroll and benefits.</Text>
        <Action label="HIRE EMPLOYEE · $2,500" onPress={onHire} />
      </View>
    </ScrollView>
  );
}

function BankBranches({ cash, state, onOpen }: any) {
  const branches = Math.max(0, Number(state.branchCount) || 0);
  const users = Math.max(0, Number(state.digitalUsers) || 0);
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card title="BRANCHES & DIGITAL BANKING" copy="Expand physical service points and grow a digital customer base. Each branch adds operating expense and lending capacity." accent={C.cyan} />
      <View style={styles.metricGrid}>
        <Metric label="BRANCHES" value={String(branches)} />
        <Metric label="DIGITAL USERS" value={users.toLocaleString("en-US")} />
        <Metric label="AVAILABLE CASH" value={money(cash)} />
      </View>
      <View style={styles.listCard}>
        <Text style={styles.cardTitle}>NEXT BRANCH</Text>
        <Text style={styles.muted}>Opening cost $18,000 · adds 250 digital users and $35 operating expense per settlement.</Text>
        <Action label="OPEN BRANCH · $18,000" onPress={onOpen} />
      </View>
    </ScrollView>
  );
}

function EnterpriseBanking({ netWorth, companyValue, state, onExpand, onPitch }: any) {
  const tier = state.enterpriseTier || "LOCAL";
  const next = tier === "LOCAL" ? "REGIONAL" : tier === "REGIONAL" ? "NATIONAL" : "NATIONAL · CAP TABLE";
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card title="ENTERPRISE BANKING & EXPANSION" copy="Move from local deposits to regional commercial banking, then raise institutional capital through the existing investor engine." accent={C.gold} />
      <View style={styles.metricGrid}>
        <Metric label="BANK TIER" value={tier} />
        <Metric label="NET WORTH" value={money(netWorth)} />
        <Metric label="COMPANY VALUE" value={money(companyValue)} />
      </View>
      <View style={styles.listCard}>
        <Text style={styles.cardTitle}>NEXT EXPANSION · {next}</Text>
        <Text style={styles.muted}>Expansion costs $40,000 from Local to Regional and $150,000 from Regional to National. The action is ledgered and cash-clamped.</Text>
        <View style={styles.actions}>
          {tier !== "NATIONAL" && <Action label={`EXPAND TO ${next}`} onPress={onExpand} />}
          <Action label="PITCH SERIES B" onPress={onPitch} />
        </View>
      </View>
    </ScrollView>
  );
}

function Inspector({
  cash,
  state,
  financialState,
  hourlyIncome,
  ledger,
  event,
}: any) {
  const nw = calculateNetWorth(financialState);
  const debt = totalDebt(state);
  const active = state.loans.filter((loan: any) => isActiveLoan(loan));
  const revenue =
    financialState.businesses
      ?.filter((b: any) => b.isAcquired)
      .reduce(
        (n: number, b: any) => n + Math.max(0, Number(b.hourlyNetProfit) || 0),
        0,
      ) || 0;
  const interest =
    (Math.max(0, Number(state.savingsBalance) || 0) * 0.0425) /
    GAME_DAYS_PER_YEAR;
  const emi = active.reduce(
    (n: number, loan: any) =>
      n + Math.min(loan.balance, loan.monthlyPayment / GAME_DAYS_PER_MONTH),
    0,
  );
  const entries = (ledger.length ? ledger : state.ledger).slice(-20).reverse();
  const Row = ({ label, value }: any) => (
    <View style={styles.rowBetween}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card
        title="FINANCIAL INSPECTOR"
        copy="Live values from the shared financial engine · simulated, fictional banking."
      />
      <View style={styles.listCard}>
        <Text style={styles.cardTitle}>NET-WORTH COMPONENTS</Text>
        <Row label="Checking" value={money(cash)} />
        <Row label="Savings" value={money(state.savingsBalance)} />
        <Row
          label="Business checking"
          value={money(state.businessCheckingBalance)}
        />
        <Row
          label="Deposits"
          value={money(
            (state.deposits || [])
              .filter((d: any) => d.status === "ACTIVE")
              .reduce((n: number, d: any) => n + d.principal, 0),
          )}
        />
        <Row
          label="Stocks + crypto"
          value={money(
            Object.entries(financialState.holdings || {}).reduce(
              (n: number, [id, h]: any) =>
                n +
                h.shares *
                  (financialState.assets.find((a: any) => a.id === id)?.price ||
                    0),
              0,
            ),
          )}
        />
        <Row
          label="Lifestyle + business assets"
          value={money(
            Math.max(
              0,
              nw +
                debt -
                cash -
                state.savingsBalance -
                state.businessCheckingBalance,
            ),
          )}
        />
        <Row label="Total debt" value={money(debt)} />
        <Row label="NET WORTH" value={money(nw)} />
      </View>
      <View style={styles.listCard}>
        <Text style={styles.cardTitle}>HOURLY BREAKDOWN</Text>
        <Row label="Revenue" value={`+${money(revenue)}`} />
        <Row label="Interest" value={`+${money(interest)}`} />
        <Row label="EMI" value={`-${money(emi)}`} />
        <Row label="Projected NET" value={`+${money(hourlyIncome)}`} />
      </View>
      <Card
        title="LOCKED COLLATERAL"
        copy={
          active
            .filter((l: any) => l.collateralAssetId)
            .map(
              (l: any) =>
                `${l.collateralAssetName || l.collateralAssetId} · ${l.name}`,
            )
            .join(" · ") || "None"
        }
      />
      <Card title="ACTIVE MARKET EVENT" copy={event.headline} />
      <View style={styles.listCard}>
        <Text style={styles.cardTitle}>LAST 20 LEDGER ENTRIES</Text>
        {entries.length ? (
          entries.map((entry: any) => (
            <Text key={entry.id} style={styles.muted}>
              {entry.amount < 0 ? "-" : "+"}
              {money(Math.abs(entry.amount))} · {entry.label}
            </Text>
          ))
        ) : (
          <Text style={styles.muted}>No entries yet.</Text>
        )}
      </View>
    </ScrollView>
  );
}

function BankHome({
  cash,
  netWorth,
  companyValue,
  state,
  achievements,
  event,
  onTransfer,
  onLoan,
  onPitch,
  onAcceptOffer,
}: any) {
  const tier = bankTier(netWorth);
  const debt = totalDebt(state);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const achievementMeta = [
    { id: "FIRST_LOAN", label: "First Loan", reward: "Rate discount" },
    { id: "DEBT_FREE", label: "Debt Free", reward: "Tier boost" },
    { id: "FICO_800", label: "800 FICO", reward: "Rate discount" },
    { id: "FIRST_MILLION_RAISED", label: "$1M Raised", reward: "Card skin" },
    { id: "UNICORN", label: "Unicorn", reward: "Tier boost" },
    { id: "IPO_DAY", label: "IPO Day", reward: "Card skin" },
    { id: "TEN_CDS_MATURED", label: "10 CDs Matured", reward: "Rate discount" },
  ];
  const rivals = [
    { name: "You", value: netWorth },
    ...(state.rivals || []).map((r: any) => ({
      name: r.name,
      value: r.netWorth,
    })),
  ].sort((a, b) => b.value - a.value);
  const nextMove = state.loans.some((l: any) => isActiveLoan(l))
    ? "Pay down the highest-balance loan to improve FICO."
    : cash > 0
      ? `Move ${money(Math.min(cash, 500))} from Checking to Savings.`
      : state.offers.length
        ? "Review a live Bank offer before it expires."
        : "Build cash reserves to unlock the next Bank tier.";
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>BANKING TIER</Text>
        <Text style={styles.heroTitle}>{tier.tier}</Text>
        <Text style={styles.muted}>{tier.next}</Text>
        <View style={styles.progress}>
          <View
            style={[styles.progressFill, { width: `${tier.progress * 100}%` }]}
          />
        </View>
      </View>
      <View style={styles.metricGrid}>
        <Metric label="NET WORTH" value={money(netWorth)} />
        <Metric label="CASH" value={money(cash)} />
        <Metric label="TOTAL DEBT" value={money(debt)} />
        <Metric label="FICO SCORE" value={String(calculateFico(state))} />
        <Metric
          label="INTEREST EARNED"
          value={money(state.totalInterestEarned)}
        />
        <Metric label="COMPANY VALUE" value={money(companyValue)} />
      </View>
      <Card
        title="MARKET EVENT"
        copy={event.headline}
        accent={event.kind === "RECESSION" ? C.red : C.green}
      />
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionTitle}>ACHIEVEMENTS</Text>
        <View style={styles.badgeGrid}>
          {achievementMeta.map((item) => {
            const unlocked = achievements.includes(item.id);
            return (
              <View
                key={item.id}
                style={[styles.badgeCard, unlocked && styles.badgeUnlocked]}
              >
                <Text style={styles.badgeState}>
                  {unlocked ? "UNLOCKED" : "LOCKED"}
                </Text>
                <Text style={styles.badgeTitle}>{item.label}</Text>
                <Text style={styles.muted}>{item.reward}</Text>
              </View>
            );
          })}
        </View>
        <Text style={styles.muted}>
          Login streak {state.loginStreak}{" "}
          {state.loginStreak === 1 ? "day" : "days"} · weekly interest{" "}
          {money(state.weeklyInterestEarned)}/$5,000
        </Text>
      </View>
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionTitle}>LEADERBOARD</Text>
        {rivals.map((r, index) => (
          <View key={r.name} style={styles.rankRow}>
            <Text style={styles.rankNumber}>{index + 1}</Text>
            <Text style={styles.rankName}>{r.name}</Text>
            <Text style={styles.value}>{money(r.value)}</Text>
          </View>
        ))}
      </View>
      <View style={styles.sectionBlock}>
        <Text style={styles.sectionTitle}>LIVE OFFERS</Text>
        {state.offers.filter((offer: any) => Number(offer.expiresAt || 0) > now)
          .length ? (
          state.offers
            .filter((offer: any) => Number(offer.expiresAt || 0) > now)
            .map((offer: any) => (
              <View key={offer.id} style={styles.offerRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{offer.title}</Text>
                  <Text style={styles.muted}>{offer.detail}</Text>
                </View>
                <View>
                  <Text style={styles.offerExpiry}>
                    {(() => {
                      const remaining = Math.max(
                        0,
                        Number(offer.expiresAt || now) - now,
                      );
                      return remaining < 60000
                        ? `${Math.ceil(remaining / 1000)}s left`
                        : `${Math.ceil(remaining / 60000)}m left`;
                    })()}
                  </Text>
                  <Action label="ACCEPT" onPress={() => onAcceptOffer(offer)} />
                </View>
              </View>
            ))
        ) : (
          <Card
            title="NO LIVE OFFERS"
            copy="New offers appear after the next Bank settlement."
          />
        )}
      </View>
      {state.lastAwaySummary && (
        <Card
          title="WHILE YOU WERE AWAY"
          copy={`${money(state.lastAwaySummary.interestEarned)} interest earned · ${state.lastAwaySummary.paymentsMade} payment(s) made · ${state.lastAwaySummary.newOffers} offer(s) refreshed.`}
          accent={C.cyan}
        />
      )}
      <Card
        title="LEVERAGE RISK"
        copy={
          state.loans.some((l: any) => isActiveLoan(l))
            ? "Borrowing to invest during a recession can trigger a margin call and default danger."
            : "Keep debt manageable before using leverage."
        }
        accent={C.gold}
      />
      <Card title="NEXT BEST MOVE" copy={nextMove} />
      <View style={styles.actions}>
        <Action label="TRANSFER" onPress={onTransfer} />
        <Action label="APPLY FOR LOAN" onPress={onLoan} />
        <Action label="PITCH INVESTORS" onPress={onPitch} />
      </View>
    </ScrollView>
  );
}

function Accounts({ cash, state, businessRegistry = [], onTransfer, onStateChange }: any) {
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <AccountRow
        title="Founder Checking"
        detail="Your personal cash account"
        value={cash}
      />
      <AccountRow
        title="High-Yield Savings"
        detail="4.25% APY · compounded at settlement"
        value={state.savingsBalance}
      />
      <AccountRow
        title="Legacy / Unassigned Business Checking"
        detail="Old pooled balance; not assigned to any company"
        value={state.businessCheckingBalance}
      />
      <Text style={styles.sectionTitle}>NAMED COMPANY ACCOUNTS</Text>
      {businessRegistry.filter((company: CanonicalBusiness) => company.owned).map((company: CanonicalBusiness) => (
        <AccountRow
          key={`treasury-${company.id}`}
          title={`${company.name} Treasury`}
          detail="Owned by this company · transfer funds explicitly"
          value={Number(state.companyTreasuries?.[company.id]) || 0}
        />
      ))}
      {businessRegistry.every((company: CanonicalBusiness) => !company.owned) && (
        <Text style={styles.muted}>Acquire a company to open a named company account.</Text>
      )}
      <Text style={styles.insured}>
        FDIC-style note: Insured up to $250,000 per depositor · simulation only
      </Text>
      <View style={styles.switchRow}>
        <Text style={styles.muted}>Overdraft protection</Text>
        <Switch
          value={state.overdraftProtection}
          onValueChange={(value) =>
            onStateChange({ ...state, overdraftProtection: value })
          }
          trackColor={{ false: C.slate, true: C.green }}
          thumbColor={state.overdraftProtection ? C.green : C.muted}
        />
      </View>
      <Action label="TRANSFER" onPress={onTransfer} />
    </ScrollView>
  );
}
function Loans({
  cash,
  netWorth,
  hourlyIncome,
  state,
  companyTreasuries = {},
  businessRegistry = [],
  gameDayCounter,
  manualPaymentAmounts = {},
  onManualAmountChange,
  onApply,
  onManualPay,
  onPrepay,
  onForeclose,
}: any) {
  const [selected, setSelected] = useState<LoanProduct>("SBA_MICROLOAN");
  const [amount, setAmount] = useState("5000");
  const [term, setTerm] = useState(loanProduct(selected).termMonths);
  const [borrowerId, setBorrowerId] = useState("");
  const ownedBusinesses = useMemo(
    () => businessRegistry.filter((business: CanonicalBusiness) => business.owned),
    [businessRegistry],
  );
  useEffect(() => {
    if (!ownedBusinesses.some((business: CanonicalBusiness) => business.id === borrowerId))
      setBorrowerId(ownedBusinesses[0]?.id || "");
  }, [ownedBusinesses, borrowerId]);
  const borrower = ownedBusinesses.find(
    (business: CanonicalBusiness) => business.id === borrowerId,
  );
  const spec = loanProduct(selected);
  const apr = bankApr(state.ficoScore, selected);
  const requested = Math.min(spec.max, Math.max(0, Number(amount) || 0));
  const terms = [
    Math.max(1, Math.round(spec.termMonths / 2)),
    spec.termMonths,
    spec.termMonths * 2,
  ];
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Text style={styles.sectionTitle}>
        LOAN PRODUCTS · TOTAL DEBT CAP{" "}
        {money(totalDebtCap(state, netWorth, hourlyIncome))}
      </Text>
      <View style={styles.loanRail}>
        <ChipRow
 flush
          items={loanProducts.map((id) => ({
            id,
            label: loanProduct(id).name,
          }))}
          selectedId={selected}
          onSelect={(id) => {
            setSelected(id as LoanProduct);
            setTerm(loanProduct(id as LoanProduct).termMonths);
          }}
          chipStyle={styles.smallChip}
          activeStyle={styles.smallChipActive}
          textStyle={styles.smallChipText}
          activeTextStyle={styles.tabTextActive}
        />
      </View>
      <View style={styles.form}>
        <Text style={styles.cardTitle}>{spec.name}</Text>
        <Text style={styles.muted}>
          Up to {money(spec.max)} · product cap{" "}
          {money(selected === "SBA_MICROLOAN" ? 50000 : spec.max)} · secured by
          the selected business
        </Text>
        <Text style={styles.muted}>BUSINESS BORROWER</Text>
        {ownedBusinesses.length > 0 ? (
          <>
            <ChipRow
              flush
              wrap
              items={ownedBusinesses.map((business: CanonicalBusiness) => ({
                id: business.id,
                label: business.name,
              }))}
              selectedId={borrowerId}
              onSelect={setBorrowerId}
              chipStyle={styles.smallChip}
              activeStyle={styles.smallChipActive}
              textStyle={styles.smallChipText}
              activeTextStyle={styles.tabTextActive}
            />
            {borrower && (
              <Text style={styles.muted}>
                Valuation {money(borrower.valuation)} · net earnings{" "}
                {money(borrower.hourlyNet)} per game-day
              </Text>
            )}
          </>
        ) : (
          <Text style={styles.muted}>
            Acquire a business first. Every new loan is attached to one owned company.
          </Text>
        )}
        <Text style={styles.muted}>LOAN AMOUNT (USD)</Text>
        <TextInput
          value={amount}
          onChangeText={setAmount}
          keyboardType="decimal-pad"
          placeholder="Requested amount"
          placeholderTextColor={C.muted}
          style={styles.input}
        />
        <Text style={styles.muted}>TERM</Text>
        <ChipRow
 flush
          items={terms.map((item) => ({
            id: String(item),
            label: `${item} game-months`,
          }))}
          selectedId={String(term)}
          onSelect={(id) => setTerm(Number(id))}
          chipStyle={styles.smallChip}
          activeStyle={styles.smallChipActive}
          textStyle={styles.smallChipText}
          activeTextStyle={styles.tabTextActive}
        />
        <View style={styles.preview}>
          <Text style={styles.previewTitle}>LIVE AMORTIZATION PREVIEW</Text>
          <Text style={styles.previewLine}>
            APR <Text style={styles.value}>{apr.toFixed(2)}%</Text>
          </Text>
          <Text style={styles.previewLine}>
            EMI / game-month{" "}
            <Text style={styles.value}>
              {money(monthlyPayment(requested, apr, term))}
            </Text>
          </Text>
          <Text style={styles.previewLine}>
            Schedule <Text style={styles.value}>Every 30 game-days · first EMI in 30 game-days</Text>
          </Text>
          <Text style={styles.previewLine}>
            Underwriting{" "}
            <Text style={styles.value}>
              {borrower
                ? "50% valuation + 40% company net-income cap"
                : "Select an owned business"}
            </Text>
          </Text>
        </View>
        <Action
          label={borrower ? "SUBMIT BUSINESS LOAN APPLICATION" : "ACQUIRE A BUSINESS FIRST"}
          disabled={!borrower}
          onPress={() =>
            onApply(
              selected,
              requested,
              term,
              borrower
                ? {
                    id: borrower.id,
                    name: borrower.name,
                    valuation: borrower.valuation,
                    hourlyNet: borrower.hourlyNet,
                    termMonths: term,
                  }
                : undefined,
            )
          }
        />
      </View>
      {state.loans
        .filter((loan: any) => isActiveLoan(loan))
        .map((loan: any) => {
          const gameDaysUntilDue = Math.max(
            0,
            Number.isFinite(loan.nextDueGameDay)
              ? Number(loan.nextDueGameDay) - gameDayCounter
              : Math.ceil((loan.nextDueAt - Date.now()) / BANK_SETTLEMENT_MS),
          );
          const isPastDue = gameDaysUntilDue === 0;
          const installment = getInstallmentSnapshot(loan, gameDayCounter);
          const accountBalance = loan.borrowerBusinessId
            ? Math.max(0, Number(companyTreasuries[loan.borrowerBusinessId]) || 0)
            : Math.max(0, Number(cash) || 0);
          const paymentAccount = loan.borrowerBusinessId
            ? `${loan.borrowerBusinessName || loan.borrowerBusinessId} Treasury`
            : "Founder Checking · legacy/unassigned loan";
          return (
          <View key={loan.id} style={styles.listCard}>
            <Text style={styles.cardTitle}>
              {loan.name} · {loan.borrowerBusinessName || "Legacy / unassigned"}
            </Text>
            <Text style={styles.muted}>
              Balance {money(loan.balance)} · EMI {money(loan.monthlyPayment)}/game-month · {loan.apr.toFixed(2)}% APR · {isPastDue ? `DUE ${money(installment.remainingAmount)}${loan.missedPayments ? ` · ${loan.missedPayments} missed` : ""}` : `due in ${gameDaysUntilDue} game-days`} · auto-debit at settlement · {loan.collateral}
            </Text>
            <Text style={styles.muted}>Payment account: {paymentAccount} · available {money(accountBalance)}</Text>
            <View style={styles.inputRow}>
              <TextInput
                value={manualPaymentAmounts[loan.id] || ""}
                onChangeText={(value) => onManualAmountChange(loan.id, value.replace(/[^0-9.]/g, ""))}
                keyboardType="decimal-pad"
                placeholder="Custom payment amount"
                placeholderTextColor={C.muted}
                style={[styles.input, { flex: 1, marginBottom: 0 }]}
              />
              <Action label="PAY CUSTOM" onPress={() => onManualPay(loan.id, Number(manualPaymentAmounts[loan.id]) || 0)} />
            </View>
            <Text style={styles.muted}>Before due date, a custom payment reduces principal. Once due, interest is covered before principal.</Text>
            <View style={styles.actions}>
              <Action
                label={installment.due ? `PAY DUE · ${money(installment.remainingAmount)}` : "NOT YET DUE"}
                disabled={!installment.due || installment.remainingAmount <= 0 || accountBalance < installment.remainingAmount}
                onPress={() => onManualPay(loan.id, getAutomaticPaymentRequest(loan, gameDayCounter))}
              />
              <Action
                label="PAY OFF"
                onPress={() => onPrepay(loan.id)}
              />
            </View>
          </View>
          );
        })}
      {state.loans.some((loan: any) => !isActiveLoan(loan)) && (
        <>
          <Text style={styles.sectionTitle}>CLOSED LOANS</Text>
          {state.loans
            .filter((loan: any) => !isActiveLoan(loan))
            .map((loan: any) => (
              <View key={loan.id} style={styles.listCard}>
                <Text style={styles.cardTitle}>
                  {loan.name} · {loan.status}
                </Text>
                <Text style={styles.muted}>
                  Closed balance {money(loan.balance)} · No active actions
                </Text>
              </View>
            ))}
        </>
      )}
    </ScrollView>
  );
}

function Investors({ companies = [], state, ipoListings = {}, onPitch }: any) {
  const [round, setRound] = useState<InvestorRound>("FRIENDS_FAMILY");
  const [instrument, setInstrument] = useState<InvestorInstrument>("SAFE");
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const company =
    companies.find((item: CanonicalBusiness) => item.id === selectedCompanyId) ||
    companies[0];
  const companyInvestors = company
    ? state.investors.filter(
        (item: any) => item.companyId === company.id,
      )
    : [];
  const listing = company ? ipoListings[company.id] : undefined;
  const publicOwnership = listing?.stage === "public"
    ? Math.max(0, Math.min(100, (Number(listing.publicShares) / Math.max(1, Number(listing.sharesOutstanding))) * 100))
    : 0;
  const ownership = company
    ? companyEquitySummary(state.investors, company.id, publicOwnership)
    : { founderPercent: 100, privateInvestorPercent: 0, publicFloatPercent: 0, totalPercent: 0, remainingPercent: 100 };
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Text style={styles.sectionTitle}>
        COMPANY FUNDING · {state.investors.length + 1}
      </Text>
      {companies.length ? (
        <>
          <Text style={styles.muted}>Select the company issuing equity</Text>
          <ChipRow
            flush
            wrap
            items={companies.map((item: CanonicalBusiness) => ({
              id: item.id,
              label: item.name.toUpperCase(),
            }))}
            selectedId={company?.id || ""}
            onSelect={setSelectedCompanyId}
            chipStyle={styles.smallChip}
            activeStyle={styles.smallChipActive}
            textStyle={styles.smallChipText}
            activeTextStyle={styles.tabTextActive}
          />
          <Card
            title={`${company.name.toUpperCase()} · ${listing?.stage === "public" ? "PUBLIC COMPANY" : "PRIVATE COMPANY"}`}
            copy={`Company valuation ${money(company.valuation)} · operating net ${money(company.hourlyNet)}/game-day. Founder ${ownership.founderPercent.toFixed(2)}% · private investors ${ownership.privateInvestorPercent.toFixed(2)}% · public float ${ownership.publicFloatPercent.toFixed(2)}%. This is this company's cap table, not your personal wallet or every business combined.`}
          />
          {companyInvestors.map((item: any) => (
            <Card
              key={item.id}
              title={`${item.firm} · ${Number(item.equityPercent).toFixed(2)}% of ${company.name}`}
              copy={`${String(item.round).replace(/_/g, " ")} · invested ${money(item.invested)} · ownership applies only to this company's settlement earnings.`}
            />
          ))}
        </>
      ) : (
        <Card
          title="NO COMPANY EQUITY YET"
          copy="There is no business entity to own or dilute yet. Acquire a company first; then the cap table will identify that company's founder shares and investors."
        />
      )}
      <ChipRow
        flush
        wrap
        items={roundNames.map((id) => ({ id, label: id.replace(/_/g, " ") }))}
        selectedId={round}
        onSelect={(id) => setRound(id as InvestorRound)}
        chipStyle={styles.smallChip}
        activeStyle={styles.smallChipActive}
        textStyle={styles.smallChipText}
        activeTextStyle={styles.tabTextActive}
      />
      <ChipRow
        flush
        wrap
        items={instruments.map((id) => ({ id, label: id.replace(/_/g, " ") }))}
        selectedId={instrument}
        onSelect={(id) => setInstrument(id as InvestorInstrument)}
        chipStyle={styles.smallChip}
        activeStyle={styles.smallChipActive}
        textStyle={styles.smallChipText}
        activeTextStyle={styles.tabTextActive}
      />
      <Action
        label={!company ? "ACQUIRE A COMPANY FIRST" : listing?.stage === "public" ? "PUBLIC COMPANY · PRIVATE ROUNDS CLOSED" : `PITCH ${round.replace("_", " ")} FOR ${company.name.toUpperCase()}`}
        disabled={!company || listing?.stage === "public"}
        onPress={() => company && listing?.stage !== "public" && onPitch(round, instrument, company.id)}
      />
      {state.investors.some((item: any) => !item.companyId) && (
        <Card
          title="LEGACY / UNASSIGNED INVESTORS"
          copy="Older save records did not store a company ID. They are preserved for backward compatibility and are not silently assigned to a newly selected company's cap table."
        />
      )}
    </ScrollView>
  );
}
function Credit({ state, onStateChange, onCelebrate }: any) {
  const score = creditBreakdown(state);
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <View style={styles.score}>
        <Text style={styles.eyebrow}>FICO SCORE</Text>
        <Text style={styles.scoreValue}>{score.score}</Text>
        <Text style={styles.muted}>
          {score.tier} · +{score.pointsToVeryGood} points to Very Good
        </Text>
      </View>
      <Card
        title="FACTOR WEIGHTS"
        copy={`Payment history 35% · Utilization 30% · History length 15% · New credit 10% · Credit mix 10%`}
      />
      <View style={styles.metricGrid}>
      <Metric label="PAYMENT HISTORY" value={`${score.paymentHistory}/100`} />
      <Metric label="UTILIZATION" value={`${score.utilization}/100`} />
      <Metric label="HISTORY LENGTH" value={`${score.historyLength}/100`} />
      </View>
      <Card
        title="IMPROVEMENT TIPS"
        copy="Pay on time, keep utilization below 30%, avoid rapid hard inquiries, and maintain a mix of responsible accounts."
      />
      <Text style={styles.sectionTitle}>SCORE HISTORY</Text>
      {state.creditHistory.slice(-8).map((point: any) => (
        <View key={point.timestamp} style={styles.rowBetween}>
          <View style={styles.chartRow}>
            <Text style={styles.muted}>{fmtDate(point.timestamp)}</Text>
            <View style={styles.chartTrack}>
              <View
                style={[
                  styles.chartBar,
                  { width: `${Math.max(8, (point.score / 850) * 100)}%` },
                ]}
              />
            </View>
            <Text style={styles.value}>{point.score}</Text>
          </View>
        </View>
      ))}
      <Card
        title="NEXT IMPROVEMENT"
        copy="Make real on-time loan payments and keep utilization low to improve this score."
      />
    </ScrollView>
  );
}
function Deposits({ state, onOpen, onWithdraw }: any) {
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card
        title="REAL-TIME DAYS"
        copy="3/6/12 month CDs are mapped to simulated game days. Early withdrawal applies a visible penalty."
      />
      {depositProducts.map((product) => {
        const spec = depositSpec(product);
        return (
          <View key={product} style={styles.listCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>{spec.name}</Text>
              <Text style={styles.value}>{spec.rate.toFixed(2)}%</Text>
            </View>
            <Text style={styles.muted}>
              {spec.termDays} simulated day(s) · early penalty {spec.penalty}%
            </Text>
            <Action label="OPEN WITH $1,000" onPress={() => onOpen(product)} />
          </View>
        );
      })}
      {state.deposits.map((deposit: any) => (
        <View key={deposit.id} style={styles.listCard}>
          <View style={styles.rowBetween}>
            <Text style={styles.muted}>
              {deposit.name} · {deposit.status}
            </Text>
            <Text style={styles.value}>{money(deposit.principal)}</Text>
          </View>
          <Text style={styles.muted}>
            Matures {fmtDate(deposit.maturesAt)} · early penalty{" "}
            {deposit.earlyPenaltyRate}%
          </Text>
          {deposit.status === "ACTIVE" || deposit.status === "MATURED" ? (
            <Action
              label={
                deposit.status === "MATURED"
                  ? "COLLECT MATURITY"
                  : "WITHDRAW EARLY"
              }
              onPress={() => onWithdraw(deposit)}
            />
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}
function Insurance({ state, onInsure }: any) {
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card
        title="NEGATIVE-EVENT COVERAGE"
        copy="Premiums are charged at settlement. A covered negative event can pay up to the policy limit after the deductible."
      />
      {insuranceProducts.map((product) => {
        const spec = insuranceSpec(product);
        return (
          <View key={product} style={styles.listCard}>
            <Text style={styles.cardTitle}>{spec.name}</Text>
            <Text style={styles.muted}>
              {money(spec.premium)} per settlement · deductible{" "}
              {money(spec.deductible)} · coverage {money(spec.coverage)}
            </Text>
            <Action label="ACTIVATE POLICY" onPress={() => onInsure(product)} />
          </View>
        );
      })}
      {state.insurance.map((policy: any) => (
        <Text key={policy.id} style={styles.muted}>
          Active: {policy.name} · {money(policy.coverage)} coverage
        </Text>
      ))}
    </ScrollView>
  );
}
function TaxPanel({
  tax,
  state,
  cash,
  gameDayCounter,
  onStateChange,
  onCashChange,
  onBreaking,
}: any) {
  const total = tax.federal + tax.state + tax.payroll + tax.capitalGains;
  const completedDays = Math.max(0, Math.floor(Number(gameDayCounter) || 0));
  const dueQuarterKey = dueGameTaxQuarterKey(completedDays);
  const taxObligationId = dueQuarterKey
    ? `tax-quarter-${dueQuarterKey}`
    : "tax-quarter-not-due";
  const alreadyPaid = (state.taxRecords || []).some(
    (record: any) =>
      (record.id === taxObligationId || record.periodKey === dueQuarterKey) &&
      record.status === "PAID",
  );
  const paymentDue = Boolean(dueQuarterKey && !alreadyPaid);
  const daysUntilDue = daysUntilNextGameTaxDue(completedDays);
  const shortTerm = (state.taxRecords || []).reduce(
    (sum: number, item: any) => sum + Number(item.shortTermGain || 0),
    0,
  );
  const longTerm = (state.taxRecords || []).reduce(
    (sum: number, item: any) => sum + Number(item.longTermGain || 0),
    0,
  );
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Card
        title="US TAX DESK"
        copy="Run-rate estimate: current net business earnings are projected across a 360-day game year. One-fourth is due every 90 game-days; this is a game estimate, not tax advice."
      />
      <View style={styles.metricGrid}>
        <Metric label="FEDERAL · THIS QUARTER" value={money(tax.federal)} />
        <Metric label="STATE · THIS QUARTER" value={money(tax.state)} />
        <Metric label="PAYROLL/FICA · THIS QUARTER" value={money(tax.payroll)} />
        <Metric label="CAPITAL GAINS · THIS QUARTER" value={money(tax.capitalGains)} />
        <Metric label="SHORT-TERM GAINS / LOSSES" value={money(shortTerm)} />
        <Metric label="LONG-TERM GAINS / LOSSES" value={money(longTerm)} />
      </View>
      <Text style={styles.muted}>
        Annualized income estimate: {money(tax.income * 4)} · quarterly estimate: {money(total)}.
        {paymentDue
          ? ` ${dueQuarterKey} is due.`
          : alreadyPaid
            ? ` ${dueQuarterKey} is paid. Next estimate due in ${daysUntilDue} game-days.`
            : ` Next estimate due in ${daysUntilDue} game-days.`}
      </Text>
      <Action
        label={
          alreadyPaid
            ? `${dueQuarterKey} ESTIMATE PAID`
            : paymentDue && total > 0
              ? `PAY ${dueQuarterKey} ESTIMATE · ${money(total)}`
              : total <= 0
                ? "NO ESTIMATED TAX DUE"
                : `DUE IN ${daysUntilDue} GAME-DAYS`
        }
        disabled={!paymentDue || alreadyPaid || total <= 0}
        onPress={() => {
          if (!paymentDue || alreadyPaid || !dueQuarterKey)
            return Alert.alert("TAX NOT DUE", "A quarterly estimate becomes payable after 90 completed game-days.");
          if (total <= 0)
            return Alert.alert("NO TAX ESTIMATE", "The current projected run rate does not produce a tax payment.");
          if (cash < total)
            return Alert.alert("TAX PAYMENT DECLINED", "Not enough cash to pay this tax.");
          const timestamp = Date.now();
          const result = commitCashTransaction({
            key: taxObligationId,
            cash,
            amount: total,
            onCashChange,
            onLedger: () => undefined,
            ledgerEntry: {
              id: `ledger-${taxObligationId}`,
              kind: "TAX",
              label: "Quarterly estimated payment",
              amount: -total,
              timestamp,
              detail: "Federal, state, payroll, and capital gains estimate",
            },
            onCommit: () =>
              onStateChange(
                addLedger(
                  {
                    ...state,
                    taxRecords: [
                      ...state.taxRecords,
                      {
                        ...tax,
                        id: taxObligationId,
                        periodKey: dueQuarterKey,
                        year: gameCalendarPosition(completedDays).year,
                        paid: total,
                        status: "PAID",
                        dueAt: timestamp,
                      },
                    ],
                  },
                  "TAX",
                  "Quarterly estimated payment",
                  -total,
                  timestamp,
                  `${dueQuarterKey}: federal, state, payroll, and capital gains estimate`,
                ),
              ),
            now: timestamp,
          });
          if (!result.accepted && result.reason === "duplicate")
            return Alert.alert("TAX ALREADY PAID", "This tax payment is already being processed.");
          if (result.accepted) onBreaking(`Tax estimate paid · ${money(total)}.`);
        }}
      />
    </ScrollView>
  );
}
function History({ state, ledger, search, setSearch }: any) {
  const [category, setCategory] = useState("all");
  const categories = [
    "all",
    "trade",
    "business",
    "lifestyle",
    "upkeep",
    "EMI",
    "interest",
    "tax",
    "insurance",
    "investor",
  ];
  const categoryKinds: Record<string, string[]> = {
    trade: ["TRADE", "CAPITAL_GAIN"],
    business: ["PURCHASE", "BUSINESS_REVENUE"],
    lifestyle: ["PURCHASE"],
    upkeep: ["UPKEEP"],
    EMI: ["EMI"],
    interest: ["INTEREST"],
    tax: ["TAX"],
    insurance: ["INSURANCE", "PREMIUM"],
    investor: ["INVESTOR"],
  };
  const entries = ledger
    .filter(
      (entry: any) =>
        category === "all" ||
        (categoryKinds[category] || []).includes(entry.kind),
    )
    .filter(
      (entry: any) =>
        !search ||
        `${entry.label} ${entry.kind} ${entry.detail}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .slice()
    .reverse();
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search ledger"
        placeholderTextColor={C.muted}
        style={styles.input}
      />
      <ChipRow
 flush
        items={categories.map((item) => ({
          id: item,
          label: item.toUpperCase(),
        }))}
        selectedId={category}
        onSelect={setCategory}
        chipStyle={styles.smallChip}
        activeStyle={styles.smallChipActive}
        textStyle={styles.smallChipText}
        activeTextStyle={styles.tabTextActive}
      />
      <Card
        title="MONTHLY STATEMENT"
        copy={`Entries ${entries.length} · Interest earned ${money(state.totalInterestEarned)} · Interest paid ${money(state.totalInterestPaid)}`}
      />
      {entries.length ? (
        entries.map((entry: any) => (
          <View key={entry.id} style={styles.listCard}>
            <View style={styles.rowBetween}>
              <Text style={[styles.cardTitle, { flex: 1, minWidth: 0 }]} numberOfLines={2}>{entry.label}</Text>
              <Text
                style={[
                  styles.value,
                  { color: entry.amount < 0 ? C.red : C.green, flexShrink: 0 },
                ]}
              >
                {entry.amount < 0 ? "-" : "+"}
                {money(Math.abs(entry.amount))}
              </Text>
            </View>
            <Text style={styles.muted}>
              {entry.kind} · {fmtDate(entry.timestamp)} · {String(entry.detail || "").replace(/_/g, " ")}
            </Text>
          </View>
        ))
      ) : (
        <Card
          title="NO BANK ACTIVITY"
          copy="Deposits, loans, interest, fees, tax, and insurance entries will appear here."
        />
      )}
    </ScrollView>
  );
}
function TransferDialog({
  visible,
  amount,
  setAmount,
  from,
  to,
  setFrom,
  setTo,
  onClose,
  onConfirm,
  accounts,
}: any) {
  const labels = (accounts || []).map((account: { id: string; label: string }) => ({
    id: account.id,
    label: account.label,
  }));
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.modalShade}>
        <View style={styles.transferSheet}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>TRANSFER FUNDS</Text>
            <Pressable onPress={onClose}>
              <Text style={styles.close}>×</Text>
            </Pressable>
          </View>
          <Text style={styles.muted}>Moves equal amounts between the two named accounts; legacy balances remain unassigned unless you transfer them.</Text>
          <Text style={styles.muted}>Amount</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            style={styles.input}
            placeholder="0.00"
            placeholderTextColor={C.muted}
          />
          <Text style={styles.muted}>From account</Text>
          <ChipRow
 flush
            items={labels}
            selectedId={from}
            onSelect={(id) => setFrom(id)}
            chipStyle={styles.smallChip}
            activeStyle={styles.smallChipActive}
            textStyle={styles.smallChipText}
            activeTextStyle={styles.tabTextActive}
          />
          <Text style={styles.muted}>To account</Text>
          <ChipRow
 flush
            items={labels}
            selectedId={to}
            onSelect={(id) => setTo(id)}
            chipStyle={styles.smallChip}
            activeStyle={styles.smallChipActive}
            textStyle={styles.smallChipText}
            activeTextStyle={styles.tabTextActive}
          />
          <Action label="CONFIRM TRANSFER" onPress={onConfirm} />
        </View>
      </View>
    </Modal>
  );
}
function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text
        style={styles.metricValue}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.72}
      >
        {value}
      </Text>
    </View>
  );
}
function AccountRow({ title, detail, value }: any) {
  return (
    <View style={styles.listCard}>
      <View style={styles.rowBetween}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.value}>{money(value)}</Text>
      </View>
      <Text style={styles.muted}>{detail}</Text>
    </View>
  );
}
function Card({
  title,
  copy,
  accent = C.slate,
}: {
  title: string;
  copy: string;
  accent?: string;
}) {
  return (
    <View style={[styles.card, { borderColor: accent }]}>
      <Text style={styles.cardTitle}>{title}</Text>
      <Text style={styles.muted}>{copy}</Text>
    </View>
  );
}
function Action({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        disabled && { opacity: 0.48 },
        pressed && { opacity: 0.8, transform: [{ scale: 0.98 }] },
      ]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, backgroundColor: C.bg },
  moduleHead: {
    paddingHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 2,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  eyebrow: {
    color: "#4F7F92",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  title: { color: C.text, fontSize: 21, fontWeight: "900" },
  bankMark: { color: C.green, fontSize: 32 },
  body: { flex: 1, minHeight: 0 },
  bodyContent: { paddingHorizontal: 18, paddingBottom: 96, gap: 10 },
  screenGap: { height: 6 },
  visualFrame: {
    marginHorizontal: 18,
    marginBottom: 6,
    height: 78,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: C.panel2,
    borderWidth: 1,
    borderColor: C.slate,
  },
  visualImage: { width: "100%", height: "100%" },
  visualShade: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(23,43,77,0.24)",
  },
  visualLabel: {
    position: "absolute",
    left: 14,
    bottom: 12,
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1,
    textShadowColor: "rgba(0,0,0,0.45)",
    textShadowRadius: 4,
  },
  sectionBlock: { gap: 8 },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  badgeCard: {
    width: "31.5%",
    minHeight: 78,
    backgroundColor: C.bg,
    borderRadius: 10,
    padding: 9,
    borderWidth: 1,
    borderColor: C.slate,
  },
  badgeUnlocked: { borderColor: C.green, backgroundColor: "#EAF2FA" },
  badgeState: { color: C.muted, fontSize: 7, fontWeight: "900" },
  badgeTitle: { color: C.text, fontSize: 10, fontWeight: "900", marginTop: 7 },
  rankRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: C.panel,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: C.slate,
  },
  rankNumber: { color: C.cyan, fontSize: 16, fontWeight: "900", width: 22 },
  rankName: { color: C.text, fontSize: 12, fontWeight: "800", flex: 1 },
  offerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: C.panel,
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: C.green,
  },
  offerExpiry: { color: C.gold, fontSize: 10, fontWeight: "900" },
  loanRail: { marginHorizontal: -16 },
  transferSheet: {
    width: "92%",
    backgroundColor: C.panel2,
    borderRadius: 16,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: C.cyan,
  },
  modalShade: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  close: { color: C.text, fontSize: 24, fontWeight: "300" },
  hero: {
    backgroundColor: C.panel2,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: C.slate,
  },
  heroTitle: {
    color: C.text,
    fontSize: 28,
    fontWeight: "900",
    marginVertical: 4,
  },
  progress: {
    height: 7,
    backgroundColor: C.slate,
    borderRadius: 4,
    marginTop: 12,
  },
  progressFill: { height: 7, backgroundColor: C.green, borderRadius: 4 },
  metricGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  metric: {
    width: "31.5%",
    minHeight: 72,
    backgroundColor: C.panel,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: C.slate,
  },
  metricLabel: { color: C.muted, fontSize: 8, fontWeight: "900" },
  metricValue: { color: C.text, fontSize: 14, fontWeight: "900", marginTop: 7 },
  card: {
    backgroundColor: C.panel,
    borderRadius: 13,
    padding: 14,
    borderWidth: 1,
    gap: 6,
  },
  inputRow: { flexDirection: "row", alignItems: "center", gap: 7 },
  cardTitle: {
    color: C.text,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  muted: { color: C.muted, fontSize: 11, lineHeight: 17 },
  actions: { flexDirection: "row", gap: 7 },
  action: {
    minHeight: 42,
    flex: 1,
    borderRadius: 10,
    backgroundColor: C.green,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  actionText: {
    color: "#FFFFFF",
    fontSize: 9,
    fontWeight: "900",
    textAlign: "center",
  },
  sectionTitle: {
    color: "#4F7F92",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.2,
    marginTop: 5,
  },
  tabChip: {
    minWidth: 88,
    height: 38,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.slate,
  },
  tabChipActive: { backgroundColor: "#DCE9FB", borderColor: "#2563C9" },
  tabText: { color: C.muted, fontSize: 11, fontWeight: "800" },
  tabTextActive: { color: "#1E4FA8", fontSize: 11, fontWeight: "900" },
  smallChip: {
    minWidth: 0,
    height: 36,
    backgroundColor: C.panel,
    borderWidth: 1,
    borderColor: C.slate,
  },
  smallChipActive: { backgroundColor: "#DCE9FB", borderColor: "#2563C9" },
  smallChipText: { color: C.muted, fontSize: 11, fontWeight: "800" },
  listCard: {
    backgroundColor: C.panel,
    borderRadius: 12,
    padding: 13,
    borderWidth: 1,
    borderColor: C.slate,
    gap: 5,
  },
  rowBetween: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    paddingVertical: 4,
  },
  value: { color: C.text, fontWeight: "900" },
  insured: { color: C.cyan, fontSize: 10, lineHeight: 16 },
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 10,
    backgroundColor: C.panel,
    borderRadius: 10,
  },
  form: {
    backgroundColor: C.panel,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: C.slate,
    gap: 9,
  },
  input: {
    color: C.text,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.slate,
    borderRadius: 9,
    padding: 12,
    fontSize: 15,
  },
  preview: {
    backgroundColor: "#EAF2FA",
    borderRadius: 10,
    padding: 12,
    gap: 6,
  },
  previewTitle: { color: "#8A6A10", fontSize: 9, fontWeight: "900" },
  previewLine: { color: C.muted, fontSize: 11 },
  chartRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  chartTrack: { flex: 1, height: 7, backgroundColor: C.slate, borderRadius: 4 },
  chartBar: { height: 7, backgroundColor: C.cyan, borderRadius: 4 },
  footer: {
    color: C.muted,
    fontSize: 8,
    textAlign: "center",
    paddingVertical: 5,
    paddingHorizontal: 18,
  },
  score: {
    backgroundColor: C.panel2,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: C.cyan,
  },
  scoreValue: {
    color: C.text,
    fontSize: 46,
    fontWeight: "900",
    marginVertical: 4,
  },
});
