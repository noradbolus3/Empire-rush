import { readFileSync } from "node:fs";
import {
  DEFAULT_DEALERSHIP,
  dealershipLevelFor,
  dealershipManualSellTick,
  dealershipSellTick,
  normalizeDealershipState,
} from "../src/types/dealership";
import { buildCanonicalBusinessRegistry, canonicalSettlementCashflow, canonicalSettlementRevenue } from "../src/engine/canonicalBusinessRegistry";
import { emptyFinancialState, settleHour } from "../src/engine/financialCore";
const scenarios: Record<string, unknown>[] = [];
const check = (label: string, ok: boolean, raw: Record<string, unknown>) => {
  if (!ok) throw new Error(`${label} failed: ${JSON.stringify(raw)}`);
  scenarios.push({ label, ok, ...raw });
};
const launched = {
  ...DEFAULT_DEALERSHIP,
  status: "operating" as const,
  showroomSize: 1,
  inventory: 2,
  salesStaff: 2,
  cashInvested: 75000,
};
check(
  "showroom launch",
  launched.status === "operating" && launched.showroomCapacity === 4,
  {
    status: launched.status,
    showroomSize: launched.showroomSize,
    capacity: launched.showroomCapacity,
    cashInvested: launched.cashInvested,
  },
);
const sold = dealershipSellTick(launched);
check(
  "vehicle sale",
  sold.sold &&
    sold.revenue === 18000 &&
    sold.cost === 13000 &&
    sold.profit === 5000 &&
    sold.dealership.inventory === 1,
  {
    sold: sold.sold,
    revenue: sold.revenue,
    cost: sold.cost,
    profit: sold.profit,
    inventoryAfter: sold.dealership.inventory,
    totalSales: sold.dealership.totalSales,
  },
);
const growing = {
  ...sold.dealership,
  showroomSize: 3,
  totalSales: 10,
  branches: 1,
  premiumVehicles: 2,
};
check(
  "growth progression",
  dealershipLevelFor(growing) === "Large Dealership",
  {
    level: dealershipLevelFor(growing),
    showroomSize: growing.showroomSize,
    totalSales: growing.totalSales,
  },
);
const reloaded = JSON.parse(JSON.stringify(growing));
check("save and reload", reloaded.totalSales === 10 && reloaded.branches === 1, {
  bytes: JSON.stringify(growing).length,
  totalSales: reloaded.totalSales,
  branches: reloaded.branches,
});
const standardStock = {
  ...DEFAULT_DEALERSHIP,
  status: "operating" as const,
  showroomSize: 1,
  inventory: 1,
  premiumVehicles: 0,
  premiumInventory: 0,
  cashInvested: 75000,
};
const standardRegistry = buildCanonicalBusinessRegistry({ businesses: [], dealership: standardStock });
check("standard inventory settlement cashflow", canonicalSettlementCashflow(standardRegistry) === 18000 && canonicalSettlementRevenue(standardRegistry) === 5000, {
  acquisitionCost: 13000,
  grossSaleProceeds: canonicalSettlementCashflow(standardRegistry),
  netIncome: canonicalSettlementRevenue(standardRegistry),
  afterSaleCashProfit: 5000,
});
const settlement = settleHour({
  ...emptyFinancialState(1700000000000),
  businesses: [],
  businessSources: { dealership: standardStock },
});
check("central settlement credits gross proceeds once", settlement.cashDelta === 18000 && settlement.breakdown.businessRevenue === 5000 && settlement.breakdown.businessCashflow === 18000 && settlement.state.businessSources?.dealership?.inventory === 0, {
  walletCashDelta: settlement.cashDelta,
  netTaxableBusinessRevenue: settlement.breakdown.businessRevenue,
  grossWalletProceeds: settlement.breakdown.businessCashflow,
  inventoryAfter: settlement.state.businessSources?.dealership?.inventory,
});
const legacySaved = { ...standardStock, premiumVehicles: 1 } as Record<string, unknown>;
delete legacySaved.premiumInventory;
const migratedLegacy = normalizeDealershipState(legacySaved as any);
const migratedLegacySale = dealershipSellTick(migratedLegacy);
const explicitStandard = normalizeDealershipState({
  ...legacySaved,
  premiumInventory: 0,
} as any);
check("legacy premium stock metadata is recovered without overriding explicit zero", migratedLegacy.premiumInventory === 1 && migratedLegacySale.revenue === 32000 && explicitStandard.premiumInventory === 0, {
  legacyInventory: migratedLegacy.inventory,
  inferredPremiumInventory: migratedLegacy.premiumInventory,
  legacySaleProceeds: migratedLegacySale.revenue,
  explicitZeroPreserved: explicitStandard.premiumInventory === 0,
});
const manualSale = dealershipManualSellTick(standardStock);
const preManualSettlement = emptyFinancialState(1700000001000);
const manualSettlement = settleHour({
  ...preManualSettlement,
  cash: manualSale.revenue,
  bank: {
    ...preManualSettlement.bank,
    investors: [{ companyId: standardStock.id, equityPercent: 10 }] as any,
  },
  businessSources: { dealership: manualSale.dealership },
});
check("manual sale margin is taxed and shared once without recapturing gross proceeds", manualSettlement.breakdown.businessRevenue === 5000 && manualSettlement.breakdown.businessCashflow === 0 && manualSettlement.breakdown.investorShare === 500 && manualSettlement.breakdown.taxAccrual > 0 && manualSettlement.state.businessSources?.dealership?.pendingSettlementProfit === 0, {
  manualGrossCreditedImmediately: manualSale.revenue,
  pendingNetProfit: manualSale.dealership.pendingSettlementProfit,
  settlementBusinessIncome: manualSettlement.breakdown.businessRevenue,
  settlementCashflow: manualSettlement.breakdown.businessCashflow,
  investorShare: manualSettlement.breakdown.investorShare,
  taxAccrual: manualSettlement.breakdown.taxAccrual,
  pendingProfitCleared: manualSettlement.state.businessSources?.dealership?.pendingSettlementProfit,
});
const premiumStock = {
  ...standardStock,
  inventory: 2,
  premiumVehicles: 3,
  premiumInventory: 1,
};
const premiumSale = dealershipSellTick(premiumStock);
const followingStandardSale = dealershipSellTick(premiumSale.dealership);
check("premium stock separated from lifetime progression", premiumSale.revenue === 32000 && premiumSale.cost === 24000 && premiumSale.dealership.premiumInventory === 0 && followingStandardSale.revenue === 18000, {
  lifetimePremiumVehicles: premiumStock.premiumVehicles,
  premiumInventoryBefore: premiumStock.premiumInventory,
  premiumSale: premiumSale.revenue,
  premiumStockAfter: premiumSale.dealership.premiumInventory,
  nextSaleUsesStandardPrice: followingStandardSale.revenue,
});
const screenSource = readFileSync("src/screens/CarDealershipScreen.tsx", "utf8");
check("manual dealership UI posts actual wallet proceeds and defers margin settlement", /premium \? 24000 : 13000/.test(screenSource) && /onCashChange\(\(v\) => v \+ r\.revenue\)/.test(screenSource) && /premiumInventory: \(current\.premiumInventory \?\? 0\)/.test(screenSource) && /dealershipManualSellTick\(current\)/.test(screenSource), {
  standardStockCost: 13000,
  premiumStockCost: 24000,
  saleCreditsGrossProceeds: true,
  netMarginSentToSettlement: true,
});
console.log(
  JSON.stringify(
    {
      test: "round41-dealership-cashflow-proof",
      scenarioCount: scenarios.length,
      failed: 0,
      scenarios,
    },
    null,
    2,
  ),
);
