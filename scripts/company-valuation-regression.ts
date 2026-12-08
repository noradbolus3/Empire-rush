import assert from "node:assert/strict";
import {
  calculateCompanyValuation,
  COMPANY_SECTOR_MULTIPLIERS,
  DEFAULT_COMPANY_SECTOR_MULTIPLIER,
} from "../src/engine/companyValuation";

// Exercise every documented sector and company-family entry.
for (const [key, multiplier] of Object.entries(COMPANY_SECTOR_MULTIPLIERS)) {
  const result = calculateCompanyValuation({
    sector: key,
    operatingNetPerGameDay: 1,
  });
  assert.equal(result.assumptions.sectorMultiplier, multiplier, `${key} multiple`);
  assert.equal(result.assumptions.multiplierSource, "sector", `${key} lookup source`);
  assert.equal(
    result.operatingValue,
    Number((360 * multiplier).toFixed(2)),
    `${key} operating value`,
  );
}

// All current canonical company families resolve, even when they arrive as the
// family argument rather than a sector label.
const companyFamilies = [
  "generic",
  "taxi",
  "shipping",
  "factory",
  "construction",
  "dealership",
  "software",
  "sports",
  "oilGas",
  "airline",
  "hotel",
  "blockchain",
  "space",
  "holding",
] as const;
for (const family of companyFamilies) {
  const result = calculateCompanyValuation({
    companyFamily: family,
    operatingNetPerGameDay: 1,
  });
  assert.equal(result.assumptions.multiplierSource, "company-family", `${family} family source`);
  assert.equal(
    result.operatingValue,
    Number((360 * COMPANY_SECTOR_MULTIPLIERS[family]).toFixed(2)),
    `${family} family value`,
  );
}

// Sector takes precedence if both values have a recognized multiplier; unknown
// sector falls back to a known family, then to the documented default.
assert.equal(
  calculateCompanyValuation({ sector: "Retail", companyFamily: "software" }).assumptions
    .sectorMultiplier,
  COMPANY_SECTOR_MULTIPLIERS.Retail,
);
assert.equal(
  calculateCompanyValuation({ sector: "not-a-sector", companyFamily: "taxi" }).assumptions
    .sectorMultiplier,
  COMPANY_SECTOR_MULTIPLIERS.taxi,
);
const unknown = calculateCompanyValuation({
  sector: "not-a-sector",
  companyFamily: "not-a-family",
  operatingNetPerGameDay: 1,
});
assert.equal(unknown.assumptions.sectorMultiplier, DEFAULT_COMPANY_SECTOR_MULTIPLIER);
assert.equal(unknown.assumptions.multiplierSource, "default");
assert.equal(unknown.assumptions.multiplierKey, null);
assert.equal(unknown.operatingValue, 360 * DEFAULT_COMPANY_SECTOR_MULTIPLIER);

// Operating value, tangible assets, company cash/debt, EV, and equity arithmetic.
const arithmetic = calculateCompanyValuation({
  sector: "Retail",
  operatingNetPerGameDay: 100.126,
  tangibleOperatingAssets: 250.256,
  companyCash: 50.556,
  assignedCompanyDebt: 75.555,
  contributedCostBasis: 9_999_999,
});
assert.deepEqual(
  {
    operatingValue: arithmetic.operatingValue,
    tangibleOperatingAssets: arithmetic.tangibleOperatingAssets,
    companyCash: arithmetic.companyCash,
    companyDebt: arithmetic.companyDebt,
    enterpriseValue: arithmetic.enterpriseValue,
    equityValue: arithmetic.equityValue,
    contributedCostBasis: arithmetic.contributedCostBasis,
  },
  {
    operatingValue: 41_453.82,
    tangibleOperatingAssets: 250.26,
    companyCash: 50.56,
    companyDebt: 75.56,
    enterpriseValue: 41_704.08,
    equityValue: 41_679.08,
    contributedCostBasis: 9_999_999,
  },
);
assert.equal(arithmetic.assumptions.gameDaysPerYear, 360);
assert.equal(arithmetic.assumptions.currencyDecimalPlaces, 2);

// Debt is assigned-company debt and cannot create negative equity; company cash
// lifts equity but is excluded from enterprise value.
const cashAndDebt = calculateCompanyValuation({
  companyFamily: "generic",
  operatingNetPerGameDay: 0,
  tangibleOperatingAssets: 100,
  companyCash: 75,
  assignedCompanyDebt: 300,
});
assert.equal(cashAndDebt.enterpriseValue, 100);
assert.equal(cashAndDebt.equityValue, 0);
const cashOnly = calculateCompanyValuation({
  companyFamily: "generic",
  tangibleOperatingAssets: 100,
  companyCash: 75,
});
assert.equal(cashOnly.enterpriseValue, 100);
assert.equal(cashOnly.equityValue, 175);

// Missing, negative, invalid, and non-finite monetary values are safe zeroes;
// negative operating income is floored before capitalization.
const invalidInputs = calculateCompanyValuation({
  sector: "Retail",
  operatingNetPerGameDay: -100,
  tangibleOperatingAssets: -5,
  companyCash: Number.NaN,
  assignedCompanyDebt: Number.POSITIVE_INFINITY,
  contributedCostBasis: Number.NEGATIVE_INFINITY,
});
assert.equal(invalidInputs.operatingValue, 0);
assert.equal(invalidInputs.tangibleOperatingAssets, 0);
assert.equal(invalidInputs.companyCash, 0);
assert.equal(invalidInputs.companyDebt, 0);
assert.equal(invalidInputs.enterpriseValue, 0);
assert.equal(invalidInputs.equityValue, 0);
assert.equal(invalidInputs.contributedCostBasis, 0);
assert.equal(invalidInputs.assumptions.operatingNetPerGameDay, 0);
assert.equal(calculateCompanyValuation().equityValue, 0);

// Contributed capital remains visible but changing it cannot change EV/equity.
const lowBasis = calculateCompanyValuation({
  sector: "Energy",
  operatingNetPerGameDay: 10,
  tangibleOperatingAssets: 500,
  companyCash: 75,
  assignedCompanyDebt: 25,
  contributedCostBasis: 10,
});
const highBasis = calculateCompanyValuation({
  sector: "Energy",
  operatingNetPerGameDay: 10,
  tangibleOperatingAssets: 500,
  companyCash: 75,
  assignedCompanyDebt: 25,
  contributedCostBasis: 999_999_999,
});
assert.equal(lowBasis.enterpriseValue, highBasis.enterpriseValue);
assert.equal(lowBasis.equityValue, highBasis.equityValue);
assert.notEqual(lowBasis.contributedCostBasis, highBasis.contributedCostBasis);
assert.equal(lowBasis.assumptions.contributedCostBasisIncludedInEnterpriseValue, false);
assert.equal(lowBasis.assumptions.contributedCostBasisIncludedInEquityValue, false);

// Repeat calculations are structurally identical and do not mutate input.
const repeatInput = {
  sector: "Pharma",
  companyFamily: "holding",
  operatingNetPerGameDay: 123.456,
  tangibleOperatingAssets: 789.01,
  companyCash: 23.45,
  assignedCompanyDebt: 6.78,
  contributedCostBasis: 4_321,
} as const;
const originalInput = { ...repeatInput };
assert.deepEqual(
  calculateCompanyValuation(repeatInput),
  calculateCompanyValuation(repeatInput),
);
assert.deepEqual(repeatInput, originalInput);

console.log(
  JSON.stringify(
    {
      status: "PASS",
      multiplierEntries: Object.keys(COMPANY_SECTOR_MULTIPLIERS).length,
      companyFamiliesCovered: companyFamilies.length,
      scenarios: [
        "all multiplier entries",
        "all canonical company families",
        "sector/family/default fallback and precedence",
        "operating value and financial arithmetic",
        "company cash and assigned debt treatment",
        "missing, negative, and non-finite values",
        "contributed-cost non-additivity",
        "deterministic repeat and input immutability",
      ],
    },
    null,
    2,
  ),
);
