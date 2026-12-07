import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { BOTTOM_NAV_HEIGHT, SCREEN_BOTTOM_PADDING } from "../src/navigation/navigationContract";

const root = path.resolve(__dirname, "..");
const modules = [
  "TaxiCompanyScreen.tsx", "ShippingCompanyScreen.tsx", "FactoryCompanyScreen.tsx",
  "ConstructionCompanyScreen.tsx", "CarDealershipScreen.tsx", "SoftwareCompanyScreen.tsx",
  "SportsClubCompanyScreen.tsx", "OilGasCompanyScreen.tsx", "AirlineCompanyScreen.tsx",
  "HotelCompanyScreen.tsx", "BlockchainCompanyScreen.tsx", "SpaceCompanyScreen.tsx",
  "HoldingCompanyScreen.tsx",
];
const checks: Array<Record<string, unknown>> = [];
const add = (name: string, passed: boolean, details: Record<string, unknown> = {}) => {
  checks.push({ name, status: passed ? "PASS" : "FAIL", ...details });
};
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const shell = read("src/components/business/SpecializedBusinessShell.tsx");
const hub = read("src/screens/business/BusinessMasterHubScreen.tsx");
const app = read("App.tsx");
add("shared shell uses flex root", /root:\s*\{[^}]*flex:\s*1/.test(shell), { file: "SpecializedBusinessShell.tsx" });
add("app root and shared shell compose safe-area edges", /edges=\{\["top", "bottom", "left", "right"\]\}/.test(app) && /edges=\{\["left", "right"\]\}/.test(shell), {});
add("shared shell has bottom-nav clearance", /paddingBottom:\s*SCREEN_BOTTOM_PADDING/.test(shell) && SCREEN_BOTTOM_PADDING >= BOTTOM_NAV_HEIGHT + 24, { navHeight: BOTTOM_NAV_HEIGHT, screenBottomPadding: SCREEN_BOTTOM_PADDING });
add("shared tabs are compact and non-flexing", /tabScroller:\s*\{[^}]*flexGrow:\s*0[^}]*flexShrink:\s*0/.test(shell) && /tab:\s*\{[^}]*minHeight:\s*40[^}]*justifyContent:\s*"center"/.test(shell), {});
add("hub imports shared design tokens", /from ['"]\.\.\/\.\.\/theme\/designSystem['"]/.test(hub), { file: "BusinessMasterHubScreen.tsx" });
add("hub uses flex root", /root:\s*\{[^}]*flex:\s*1/.test(hub), {});
add("hub has bottom-nav clearance", /content:\s*\{[^}]*paddingBottom:\s*96/.test(hub) && 96 >= BOTTOM_NAV_HEIGHT + 24, { navHeight: BOTTOM_NAV_HEIGHT, hubBottomPadding: 96 });
add("hub uses global vertical and local horizontal safe area", /edges=\{\["top", "bottom", "left", "right"\]\}/.test(app) && /<SafeAreaView[^>]*edges=\{\["left",\s*"right"\]\}/.test(hub), {});
const hubTabHeight = Number(hub.match(/hubTab:\s*\{[^}]*minHeight:\s*(\d+)/)?.[1] || 0);
add("hub sub-tabs are compact accessible controls", hubTabHeight >= 36 && hubTabHeight <= 44 && /hubTab:\s*\{[^}]*justifyContent:\s*"center"/.test(hub), { minHeight: hubTabHeight, acceptedRange: "36–44px" });
add("hub sub-tabs avoid flex growth", !/hubTab:\s*\{[^}]*flex:\s*1/.test(hub), { note: "flex:1 can create uneven large controls on narrow screens" });

for (const file of modules) {
  const source = read(`src/screens/${file}`);
  const assets = (source.match(/require\(/g) || []).length;
  const nestedVerticalScroll = (source.match(/<ScrollView(?![^>]*horizontal)/g) || []).length > 0;
  add(`${file}: shared shell`, /SpecializedBusinessShell/.test(source), { file });
  add(`${file}: shared design tokens`, /designSystem/.test(source), { file });
  add(`${file}: ledger callback`, /onLedger/.test(source) && (/commitCashTransaction/.test(source) || /onLedger\?\./.test(source)), { file });
  add(`${file}: no nested vertical ScrollView`, !nestedVerticalScroll, { file, verticalScrollViews: nestedVerticalScroll ? 1 : 0 });
  add(`${file}: page-specific visual assets`, assets >= 5, { file, requireCount: assets, threshold: 5 });
  add(`${file}: no legacy black surface`, !/(#000000|#0B0F17|black)/i.test(source), { file });
  add(`${file}: explicit white/light surface palette`, /surfaceLight|backgroundColor:\s*['"]#FFF/.test(source), { file });
}

const failed = checks.filter((item) => item.status === "FAIL");
const passed = checks.length - failed.length;
console.log(JSON.stringify({ test: "business-visual-consistency-audit", modules: modules.length, checkCount: checks.length, passed, failed: failed.length, results: checks }, null, 2));
if (failed.length) process.exitCode = 1;
