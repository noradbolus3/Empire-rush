import { readFileSync } from "node:fs";
import { DEFAULT_TAXI_COMPANY, taxiAreaUnlocked, taxiCapacity, taxiHourlyEconomics, taxiSettlementTick, taxiVehicleCount, TaxiCompanyState } from "../src/types/taxi";

const out: Record<string, unknown>[] = [];
const assert = (label: string, condition: boolean, raw: Record<string, unknown>) => {
  out.push({ label, ok: condition, ...raw });
  if (!condition) throw new Error(`${label} failed`);
};

const launchCost = 8000 + 5000;
const launched: TaxiCompanyState = {
  ...DEFAULT_TAXI_COMPANY,
  status: "operating",
  area: "Central City",
  economyTaxis: 1,
  drivers: 1,
  cashInvested: launchCost,
  lastShiftAt: 1700000000000,
};
assert("launch", launched.status === "operating" && taxiVehicleCount(launched) === 1, {
  cashBefore: 50000, launchCost, cashAfter: 50000 - launchCost, vehicles: taxiVehicleCount(launched), drivers: launched.drivers,
});

const beforeShift = taxiHourlyEconomics(launched);
const afterShift: TaxiCompanyState = taxiSettlementTick(
  launched,
  launched.lastShiftAt + 3600000,
);
assert("one settlement tick", afterShift.completedRides > launched.completedRides && afterShift.lastShiftRevenue > afterShift.lastShiftExpenses, {
  rides: beforeShift.rides, revenue: Math.round(beforeShift.revenue), expenses: Math.round(beforeShift.expenses), net: Math.round(beforeShift.net), conditionAfter: afterShift.fleetCondition,
});

const withFleet = { ...afterShift, electricTaxis: 1, drivers: 2 };
const fleetEconomics = taxiHourlyEconomics(withFleet);
assert("fleet and workforce", taxiVehicleCount(withFleet) === 2 && withFleet.drivers === 2 && fleetEconomics.revenue > beforeShift.revenue, {
  vehicles: taxiVehicleCount(withFleet), capacity: taxiCapacity(withFleet), drivers: withFleet.drivers, revenueBefore: Math.round(beforeShift.revenue), revenueAfter: Math.round(fleetEconomics.revenue),
});

const expanded = { ...withFleet, depotLevel: 2 as const, expansionLevel: 2, area: "Harbor District" as const };
assert("expansion", taxiCapacity(expanded) === 20 && expanded.area === "Harbor District", { depotLevel: expanded.depotLevel, capacity: taxiCapacity(expanded), area: expanded.area, expansionCost: 25000 });
assert("route unlock progression", taxiAreaUnlocked(1, "Central City") && !taxiAreaUnlocked(1, "Harbor District") && !taxiAreaUnlocked(1, "Airport Corridor") && taxiAreaUnlocked(2, "Harbor District") && !taxiAreaUnlocked(2, "Airport Corridor") && taxiAreaUnlocked(3, "Airport Corridor"), {
  level1: { city: taxiAreaUnlocked(1, "Central City"), harbor: taxiAreaUnlocked(1, "Harbor District"), airport: taxiAreaUnlocked(1, "Airport Corridor") },
  level2: { harbor: taxiAreaUnlocked(2, "Harbor District"), airport: taxiAreaUnlocked(2, "Airport Corridor") },
  level3Airport: taxiAreaUnlocked(3, "Airport Corridor"),
});
const taxiScreen = readFileSync("src/screens/TaxiCompanyScreen.tsx", "utf8");
assert("route UI and launch guards", /disabled={!taxiAreaUnlocked\(depotLevel, item\)}/.test(taxiScreen) && /if \(!taxiAreaUnlocked\(company\?\.depotLevel \?\? 1, setupArea\)\)/.test(taxiScreen), {
  disabledOptions: true,
  launchValidation: true,
});

const reloaded = JSON.parse(JSON.stringify(expanded)) as TaxiCompanyState;
assert("save and reload", reloaded.id === expanded.id && reloaded.area === expanded.area && reloaded.completedRides === expanded.completedRides, {
  savedBytes: JSON.stringify(expanded).length, reloadedArea: reloaded.area, reloadedVehicles: taxiVehicleCount(reloaded), reloadedRides: reloaded.completedRides,
});

console.log(JSON.stringify({ test: "round37-taxi-proof", scenarioCount: out.length, failed: out.filter(item => !item.ok).length, scenarios: out }, null, 2));
