import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canIssueCompanyEquity,
  companyEquitySummary,
  companyPrivateEquityPercent,
} from "../src/engine/companyEquity";

const investors = [
  { companyId: "company-a", equityPercent: 25 },
  { companyId: "company-a", equityPercent: 15 },
  { companyId: "company-b", equityPercent: 60 },
  { companyId: null, equityPercent: 50 },
];
assert.equal(companyPrivateEquityPercent(investors, "company-a"), 40);
assert.equal(companyPrivateEquityPercent(investors, "company-b"), 60);
assert.equal(companyPrivateEquityPercent(investors, "company-c"), 0, "another company's investors must never dilute this issuer");
assert.equal(companyEquitySummary(investors, "company-a").founderPercent, 60);
assert.equal(canIssueCompanyEquity(investors, "company-a", 60), true);
assert.equal(canIssueCompanyEquity(investors, "company-a", 60.01), false, "company-specific ownership cannot exceed 100%");
const nearlyFullyAllocated = [...investors, { companyId: "company-a", equityPercent: 40 }];
assert.equal(canIssueCompanyEquity(nearlyFullyAllocated, "company-a", 1, 20), false, "public float counts toward the same ownership ceiling");
assert.equal(canIssueCompanyEquity(investors, "", 10), false, "equity may not be issued without an issuer");
assert.equal(companyEquitySummary(investors, "company-a", 20).totalPercent, 60);

const bankSource = readFileSync("src/screens/BankScreen.tsx", "utf8");
const appSource = readFileSync("App.tsx", "utf8");
assert.match(bankSource, /SELECT EQUITY ISSUER/);
assert.match(bankSource, /companyId: company\.id,[\s\S]*companyName: company\.name/);
assert.match(bankSource, /canIssueCompanyEquity\(state\.investors, company\.id, equityPercent\)/);
assert.match(bankSource, /ipoListings\[targetCompany\.id\]\?\.stage === "public"/);
assert.match(appSource, /companyPrivateEquityPercent\([\s\S]*PRIVATE INVESTORS REMAIN/);

console.log(JSON.stringify({
  test: "company-equity-regression",
  perCompanyEquity: "PASS",
  companyATotalAfterPublicFloat: companyEquitySummary(investors, "company-a", 20),
  overAllocationRejected: true,
  unattributedEquityRejected: true,
  publicPrivateIPOConflictBlocked: true,
}, null, 2));
