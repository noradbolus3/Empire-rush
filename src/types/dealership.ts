export type DealershipStatus = "setup" | "operating";
export type DealershipLevel =
  "Small Dealer" | "Growing Dealer" | "Large Dealership" | "Automobile Group";
export type DealershipState = {
  id: "empire-car-dealership";
  name: string;
  status: DealershipStatus;
  level: DealershipLevel;
  location: string;
  showroomSize: number;
  inventory: number;
  showroomCapacity: number;
  totalSales: number;
  revenue: number;
  profit: number;
  salesStaff: number;
  customerSatisfaction: number;
  branches: number;
  premiumVehicles: number;
  /** Number of premium units physically in current inventory; optional for legacy saves. */
  premiumInventory?: number;
  /** Net margin from manual sales already credited to cash, pending tax/investor settlement. */
  pendingSettlementProfit?: number;
  cashInvested: number;
};
export const DEFAULT_DEALERSHIP: DealershipState = {
  id: "empire-car-dealership",
  name: "Empire Motors Dealership",
  status: "setup",
  level: "Small Dealer",
  location: "Metro North Auto Row",
  showroomSize: 0,
  inventory: 0,
  showroomCapacity: 4,
  totalSales: 0,
  revenue: 0,
  profit: 0,
  salesStaff: 0,
  customerSatisfaction: 80,
  branches: 0,
  premiumVehicles: 0,
  premiumInventory: 0,
  cashInvested: 0,
};
export function dealershipLevelFor(d: DealershipState): DealershipLevel {
  if (d.branches >= 4 && d.premiumVehicles >= 5) return "Automobile Group";
  if (d.showroomSize >= 3 && d.totalSales >= 10) return "Large Dealership";
  if (d.showroomSize >= 1 && d.totalSales >= 2) return "Growing Dealer";
  return "Small Dealer";
}

/** Merge an older save without letting the current default mask missing premium stock data. */
export function normalizeDealershipState(saved: Partial<DealershipState>): DealershipState {
  const merged = { ...DEFAULT_DEALERSHIP, ...saved };
  const inventory = Math.max(0, Number(merged.inventory) || 0);
  const premiumVehicles = Math.max(0, Number(merged.premiumVehicles) || 0);
  const savedPremiumInventory = saved.premiumInventory;
  const premiumInventory =
    typeof savedPremiumInventory === "number" && Number.isFinite(savedPremiumInventory)
      ? Math.max(0, Math.min(inventory, savedPremiumInventory))
      : Math.min(inventory, premiumVehicles);
  const pendingSettlementProfit = Number.isFinite(merged.pendingSettlementProfit)
    ? Math.max(0, Number(merged.pendingSettlementProfit))
    : 0;
  return { ...merged, premiumInventory, pendingSettlementProfit };
}

export function dealershipSellTick(d: DealershipState) {
  const canSell = d.status === "operating" && d.inventory > 0;
  const legacyPremiumInventory = Math.min(d.inventory, Math.max(0, d.premiumVehicles));
  const premiumInventory = Number.isFinite(d.premiumInventory)
    ? Math.max(0, Math.min(d.inventory, Number(d.premiumInventory)))
    : legacyPremiumInventory;
  const sellingPremium = canSell && premiumInventory > 0;
  const revenue = canSell ? (sellingPremium ? 32000 : 18000) : 0;
  const cost = canSell ? (sellingPremium ? 24000 : 13000) : 0;
  const next = {
    ...d,
    inventory: canSell ? d.inventory - 1 : d.inventory,
    premiumInventory: canSell && sellingPremium ? premiumInventory - 1 : premiumInventory,
    totalSales: d.totalSales + (canSell ? 1 : 0),
    revenue: d.revenue + revenue,
    profit: d.profit + revenue - cost,
    level: dealershipLevelFor({
      ...d,
      totalSales: d.totalSales + (canSell ? 1 : 0),
    }),
  };
  return {
    dealership: next,
    revenue,
    cost,
    profit: revenue - cost,
    sold: canSell,
  };
}

/** Manual sales credit gross proceeds immediately; settle their margin once for tax/equity. */
export function dealershipManualSellTick(d: DealershipState) {
  const sale = dealershipSellTick(d);
  if (!sale.sold) return sale;
  return {
    ...sale,
    dealership: {
      ...sale.dealership,
      pendingSettlementProfit:
        Math.max(0, Number(d.pendingSettlementProfit) || 0) + sale.profit,
    },
  };
}
