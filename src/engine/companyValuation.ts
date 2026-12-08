/**
 * Pure, deterministic company valuation. The lookup is intentionally local to
 * this module: it does not read or mutate saved IPO, loan, or company models.
 */

/**
 * The single documented valuation multiple table, keyed by either a business
 * sector label or a canonical company family. Sector labels take precedence
 * when both are recognized. Canonical families cover every specialized family
 * (generic, taxi, shipping, factory, construction, dealership, software, sports,
 * oilGas, airline, hotel, blockchain, space, holding) and generic business
 * sectors include every current SectorType. Unknown sectors/families use 1.2x.
 */
export const COMPANY_SECTOR_MULTIPLIERS: Readonly<Record<string, number>> =
  Object.freeze({
    // Generic business sector labels.
    Retail: 1.15,
    Mobility: 1.35,
    Tech_SaaS: 2.4,
    Construction_Mega: 1.8,
    Real_Estate: 1.2,
    Energy: 1.25,
    Pharma: 2,
    Media: 1.5,
    Sports: 1.35,
    Airline: 1.1,
    Banking: 1.2,

    // Canonical company families, including specialized company engines.
    generic: 1.2,
    taxi: 1.3,
    shipping: 1.25,
    factory: 1.4,
    construction: 1.8,
    dealership: 1.15,
    software: 2.4,
    sports: 1.35,
    oilGas: 1.25,
    airline: 1.1,
    hotel: 1.15,
    blockchain: 1.8,
    space: 2,
    holding: 1.2,
  });

/** Used when neither the sector label nor company family is in the table. */
export const DEFAULT_COMPANY_SECTOR_MULTIPLIER = 1.2;

export const COMPANY_VALUATION_GAME_DAYS_PER_YEAR = 360;

export type CompanyValuationInput = {
  /** Human sector label, e.g. "Retail", "Energy", or "Construction_Mega". */
  sector?: string | null;
  /** Canonical family, e.g. "taxi", "software", "blockchain", or "holding". */
  companyFamily?: string | null;
  /** Operating net income per accelerated game day, before sector multiple. */
  operatingNetPerGameDay?: number | null;
  /** Non-cash tangible assets used in operations; exclude cash and debt. */
  tangibleOperatingAssets?: number | null;
  /** Cash held by this company, not the owner's personal cash. */
  companyCash?: number | null;
  /** Debt assigned to this company, not the owner's personal debt. */
  assignedCompanyDebt?: number | null;
  /** Historical contributed/acquisition cost, displayed separately only. */
  contributedCostBasis?: number | null;
};

export type CompanyValuationBreakdown = {
  /** max(0, operating net per game day) * 360 * selected sector multiple. */
  operatingValue: number;
  /** Non-cash tangible operating assets. */
  tangibleOperatingAssets: number;
  /** Company cash, added only when calculating equity value. */
  companyCash: number;
  /** Assigned company debt, subtracted only when calculating equity value. */
  companyDebt: number;
  /** Enterprise value = operating value + tangible operating assets. */
  enterpriseValue: number;
  /** max(0, enterprise value + company cash - company debt). */
  equityValue: number;
  /** Historical contributed cost, shown for comparison and never added to EV/equity. */
  contributedCostBasis: number;
  assumptions: {
    gameDaysPerYear: number;
    currencyDecimalPlaces: 2;
    operatingNetPerGameDay: number;
    sectorMultiplier: number;
    multiplierSource: "sector" | "company-family" | "default";
    multiplierKey: string | null;
    defaultMultiplier: number;
    negativeOperatingNetFlooredAtZero: true;
    invalidOrNegativeMoneyInputsDefaultToZero: true;
    contributedCostBasisIncludedInEnterpriseValue: false;
    contributedCostBasisIncludedInEquityValue: false;
  };
};

const nonNegativeFiniteNumber = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;

/** Round all returned monetary amounts to two decimal places; invalid overflow becomes zero. */
const roundMoney = (value: number): number => {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const rounded = Number(value.toFixed(2));
  return Number.isFinite(rounded) ? rounded : 0;
};

function chooseMultiplier(
  sector: string | null | undefined,
  companyFamily: string | null | undefined,
): {
  multiplier: number;
  source: "sector" | "company-family" | "default";
  key: string | null;
} {
  const sectorKey = typeof sector === "string" ? sector.trim() : "";
  if (sectorKey && Object.prototype.hasOwnProperty.call(COMPANY_SECTOR_MULTIPLIERS, sectorKey)) {
    return {
      multiplier: COMPANY_SECTOR_MULTIPLIERS[sectorKey],
      source: "sector",
      key: sectorKey,
    };
  }

  const familyKey = typeof companyFamily === "string" ? companyFamily.trim() : "";
  if (familyKey && Object.prototype.hasOwnProperty.call(COMPANY_SECTOR_MULTIPLIERS, familyKey)) {
    return {
      multiplier: COMPANY_SECTOR_MULTIPLIERS[familyKey],
      source: "company-family",
      key: familyKey,
    };
  }

  return {
    multiplier: DEFAULT_COMPANY_SECTOR_MULTIPLIER,
    source: "default",
    key: null,
  };
}

/**
 * Calculate a transparent company valuation without changing any input.
 * Invalid, non-finite, or negative monetary inputs become zero. Historical
 * contributed cost is deliberately excluded from both enterprise and equity
 * value to prevent the original investment being counted as a second asset.
 */
export function calculateCompanyValuation(
  input: CompanyValuationInput = {},
): CompanyValuationBreakdown {
  const operatingNetPerGameDay = roundMoney(
    nonNegativeFiniteNumber(input.operatingNetPerGameDay),
  );
  const tangibleOperatingAssets = roundMoney(
    nonNegativeFiniteNumber(input.tangibleOperatingAssets),
  );
  const companyCash = roundMoney(nonNegativeFiniteNumber(input.companyCash));
  const companyDebt = roundMoney(
    nonNegativeFiniteNumber(input.assignedCompanyDebt),
  );
  const contributedCostBasis = roundMoney(
    nonNegativeFiniteNumber(input.contributedCostBasis),
  );
  const selected = chooseMultiplier(input.sector, input.companyFamily);
  const operatingValue = roundMoney(
    operatingNetPerGameDay *
      COMPANY_VALUATION_GAME_DAYS_PER_YEAR *
      selected.multiplier,
  );
  const enterpriseValue = roundMoney(
    operatingValue + tangibleOperatingAssets,
  );
  const equityValue = roundMoney(
    Math.max(0, enterpriseValue + companyCash - companyDebt),
  );

  return {
    operatingValue,
    tangibleOperatingAssets,
    companyCash,
    companyDebt,
    enterpriseValue,
    equityValue,
    contributedCostBasis,
    assumptions: {
      gameDaysPerYear: COMPANY_VALUATION_GAME_DAYS_PER_YEAR,
      currencyDecimalPlaces: 2,
      operatingNetPerGameDay,
      sectorMultiplier: selected.multiplier,
      multiplierSource: selected.source,
      multiplierKey: selected.key,
      defaultMultiplier: DEFAULT_COMPANY_SECTOR_MULTIPLIER,
      negativeOperatingNetFlooredAtZero: true,
      invalidOrNegativeMoneyInputsDefaultToZero: true,
      contributedCostBasisIncludedInEnterpriseValue: false,
      contributedCostBasisIncludedInEquityValue: false,
    },
  };
}
