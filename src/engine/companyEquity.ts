import type { BankInvestor } from "../types/bank";

export type CompanyEquitySummary = {
  founderPercent: number;
  privateInvestorPercent: number;
  publicFloatPercent: number;
  totalPercent: number;
  remainingPercent: number;
};

const clampPercent = (value: unknown) =>
  Math.max(0, Math.min(100, Number.isFinite(Number(value)) ? Number(value) : 0));

export function companyPrivateEquityPercent(
  investors: readonly Pick<BankInvestor, "companyId" | "equityPercent">[],
  companyId: string,
): number {
  return investors.reduce(
    (sum, investor) =>
      sum +
      (investor.companyId === companyId
        ? clampPercent(investor.equityPercent)
        : 0),
    0,
  );
}

export function companyEquitySummary(
  investors: readonly Pick<BankInvestor, "companyId" | "equityPercent">[],
  companyId: string,
  publicFloatPercent = 0,
): CompanyEquitySummary {
  const privateInvestorPercent = companyPrivateEquityPercent(
    investors,
    companyId,
  );
  const publicFloat = clampPercent(publicFloatPercent);
  const totalPercent = privateInvestorPercent + publicFloat;
  const founderPercent = Math.max(0, 100 - totalPercent);
  return {
    founderPercent,
    privateInvestorPercent,
    publicFloatPercent: publicFloat,
    totalPercent,
    remainingPercent: Math.max(0, 100 - totalPercent),
  };
}

export function canIssueCompanyEquity(
  investors: readonly Pick<BankInvestor, "companyId" | "equityPercent">[],
  companyId: string,
  requestedPercent: number,
  publicFloatPercent = 0,
): boolean {
  if (!companyId || !Number.isFinite(requestedPercent) || requestedPercent <= 0)
    return false;
  const summary = companyEquitySummary(
    investors,
    companyId,
    publicFloatPercent,
  );
  return summary.totalPercent + requestedPercent <= 100;
}
