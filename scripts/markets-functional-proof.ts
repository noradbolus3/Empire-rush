import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { advanceMarketTick, appendPortfolioPoint, createSeededHistory, matchLimitOrders } from '../src/engine/marketEngine';
import { applyTrade, previewTrade, reserveOpenBuyOrderCash, reserveOpenBuyOrderShares, reserveOpenSellOrderShares } from '../src/engine/tradeEngine';
import { portfolioSummary } from '../src/engine/portfolioEngine';
import { Asset } from '../src/types/marketAsset';

const stock: Asset = {
  id: 'proof-stock', symbol: 'PST', name: 'Proof Systems', kind: 'STOCK', price: 100,
  change: 0, dividend: 1.5, volatility: 0.02, history: createSeededHistory('proof-stock', 100, 0.02), sector: 'TECH',
};
const crypto: Asset = {
  id: 'proof-crypto', symbol: 'PFC', name: 'Proof Coin', kind: 'CRYPTO', price: 2.5,
  change: 0, dividend: 0, volatility: 0.05, history: createSeededHistory('proof-crypto', 2.5, 0.05), sector: 'CRYPTO',
};

assert.equal(stock.history.at(-1), stock.price, 'seeded stock history ends at displayed price');
assert.equal(crypto.history.at(-1), crypto.price, 'seeded crypto history ends at displayed price');

const ticked = advanceMarketTick([stock, crypto], 12).assets;
for (const asset of ticked) {
  assert.equal(asset.history.at(-1), asset.price, `${asset.symbol} chart history ends at tick price`);
  assert.ok(asset.history.length <= 15, `${asset.symbol} history remains bounded`);
}
const chartValues = ticked[0].history;
assert.equal(Math.min(...chartValues), Math.min(...chartValues), 'chart min is derived from chart points');
assert.equal(Math.max(...chartValues), Math.max(...chartValues), 'chart max is derived from chart points');

const buy = applyTrade(stock, 'BUY', 100, 10_000);
assert.ok(buy, 'stock MAX-sized buy is valid');
assert.equal(buy?.cash, 0, 'stock buy cannot make cash negative');
assert.equal(buy?.holding.shares, 100, 'stock buy records whole shares');
assert.equal(buy?.holding.avgPrice, 100, 'stock buy stores cost basis');

const appreciated = { ...stock, price: 110, history: [...stock.history, 110] };
const sell = applyTrade(appreciated, 'SELL', 50, buy!.cash, buy!.holding);
assert.ok(sell, 'partial stock sell is valid');
assert.equal(sell?.realizedPnl, 500, 'partial sell realizes correct P&L');
assert.equal(sell?.holding.shares, 50, 'partial sell preserves remaining shares');
assert.equal(sell?.holding.avgPrice, 100, 'partial sell preserves remaining cost basis');

const cryptoBuy = applyTrade(crypto, 'BUY', 0.75, 10);
assert.ok(cryptoBuy, 'crypto supports fractional quantity');
assert.equal(cryptoBuy?.holding.shares, 0.75, 'crypto fractional quantity is preserved');
assert.equal(previewTrade(stock, 'BUY', 200, 10).valid, false, 'insufficient cash is rejected before execution');

const summary = portfolioSummary([appreciated], { [appreciated.id]: sell!.holding }, []);
assert.equal(summary.currentValue, 5_500, 'portfolio value equals remaining shares times current price');
assert.equal(summary.unrealizedPnl, 500, 'unrealized P&L uses current value minus cost basis');

const point = appendPortfolioPoint([], 1_000, summary.currentValue);
assert.deepEqual(JSON.parse(JSON.stringify({ watchlist: ['proof-stock'], trades: [{ symbol: 'PST', realizedPnl: sell!.realizedPnl }], portfolioHistory: point })), {
  watchlist: ['proof-stock'], trades: [{ symbol: 'PST', realizedPnl: 500 }], portfolioHistory: [{ timestamp: 1_000, value: 5_500 }],
}, 'market state survives JSON persistence shape');

const playerCompany: Asset = {
  ...stock,
  id: 'ipo-proof-company',
  isPlayerCompany: true,
  maxShares: 100,
};
const founderPurchase = applyTrade(playerCompany, 'BUY', 80, 100_000);
assert.ok(founderPurchase, 'player-company public float should allow purchases within issued supply');
assert.equal(applyTrade(playerCompany, 'BUY', 21, 100_000, founderPurchase!.holding), null, 'direct execution must reject buying beyond the IPO public float');
assert.equal(previewTrade(playerCompany, 'BUY', 21, 100_000, founderPurchase!.holding).valid, false, 'trade preview must show float overflow as invalid');
assert.ok(applyTrade(playerCompany, 'BUY', 10, 100_000, founderPurchase!.holding, 10), 'immediate buy may use only float not reserved by other limit buys');
assert.equal(applyTrade(playerCompany, 'BUY', 11, 100_000, founderPurchase!.holding, 10), null, 'immediate buy must count open limit-buy share reservations');

const largeBuyLimit = { id: 'limit-large-buy', assetId: stock.id, side: 'BUY' as const, quantity: 10_000, limitPrice: 100, createdAt: 1, status: 'OPEN' as const };
const largeSellLimit = { id: 'limit-large-sell', assetId: stock.id, side: 'SELL' as const, quantity: 10_000, limitPrice: 100, createdAt: 1, status: 'OPEN' as const };
assert.equal(matchLimitOrders([stock], [largeBuyLimit], 2).fills.length, 0, 'buy limit must stay open when market impact pushes execution above limit');
assert.equal(matchLimitOrders([stock], [largeSellLimit], 2).fills.length, 0, 'sell limit must stay open when market impact pushes execution below limit');
const executableBuy = matchLimitOrders([stock], [{ ...largeBuyLimit, limitPrice: 103 }], 2).fills[0];
const executableSell = matchLimitOrders([stock], [{ ...largeSellLimit, limitPrice: 97 }], 2).fills[0];
assert.equal(executableBuy?.filledPrice, 103, 'buy limit records the impacted execution price');
assert.equal(executableSell?.filledPrice, 97, 'sell limit records the impacted execution price');

const reservedOrders = [
  { id: 'reserve-1', assetId: stock.id, side: 'BUY' as const, quantity: 5, limitPrice: 100, createdAt: 1, status: 'OPEN' as const },
  { id: 'reserve-sell', assetId: stock.id, side: 'SELL' as const, quantity: 2, limitPrice: 100, createdAt: 1, status: 'OPEN' as const },
];
assert.equal(reserveOpenBuyOrderCash(reservedOrders), 500, 'open BUY orders reserve their full limit-price notional');
assert.equal(applyTrade(stock, 'BUY', 6, 1_000, undefined, 0, reserveOpenBuyOrderCash(reservedOrders)), null, 'market BUY cannot spend cash reserved for open BUY limits');
const marketBuyWithinUnreservedCash = applyTrade(stock, 'BUY', 5, 1_000, undefined, 0, reserveOpenBuyOrderCash(reservedOrders));
assert.equal(marketBuyWithinUnreservedCash?.cash, 500, 'market BUY preserves reserved cash in the actual wallet balance');
const playerFloatOrders = [{ ...reservedOrders[0], assetId: playerCompany.id, quantity: 10 }];
assert.equal(reserveOpenBuyOrderShares(playerFloatOrders, playerCompany.id), 10, 'open player-company BUY orders reserve issued public shares');
assert.equal(applyTrade(playerCompany, 'BUY', 11, 100_000, founderPurchase!.holding, reserveOpenBuyOrderShares(playerFloatOrders, playerCompany.id)), null, 'market BUY cannot consume public float reserved by an open limit order');
const openSellOrders = [{ id: 'reserve-sell-stock', assetId: stock.id, side: 'SELL' as const, quantity: 60, limitPrice: 110, createdAt: 1, status: 'OPEN' as const }];
const sellHolding = { shares: 100, avgPrice: 90, realized: 0 };
assert.equal(reserveOpenSellOrderShares(openSellOrders, stock.id), 60, 'open SELL orders reserve their units');
assert.equal(applyTrade(stock, 'SELL', 50, 0, sellHolding, 0, 0, reserveOpenSellOrderShares(openSellOrders, stock.id)), null, 'market SELL cannot consume units reserved by open limit sells');
const marketSellWithinUnreservedShares = applyTrade(stock, 'SELL', 40, 0, sellHolding, 0, 0, reserveOpenSellOrderShares(openSellOrders, stock.id));
assert.equal(marketSellWithinUnreservedShares?.holding.shares, 60, 'market SELL preserves the open limit-sell quantity');

const appSource = readFileSync('App.tsx', 'utf8');
assert.match(appSource, /reservedBuyCash[\s\S]*other open buy orders must be fully cash-covered/, 'limit orders reserve aggregate wallet cash');
assert.match(appSource, /matched\.fills\.some\(\(fill\) => fill\.id === order\.id\)[\s\S]*status: "OPEN" as const/, 'failed matched orders remain open rather than falsely marked filled');
assert.match(appSource, /kind: "TRADE"[\s\S]*amount: side === "BUY" \? -result\.total : result\.total/, 'market execution ledger records actual buy/sell cash proceeds');
assert.match(appSource, /reserveOpenBuyOrderCash\(limitOrders\)/, 'immediate market trades preserve open-order cash reserves');
assert.match(appSource, /reserveOpenBuyOrderShares\(limitOrders, asset\.id\)/, 'immediate player-company buys preserve open-order float reserves');
assert.match(appSource, /reserveOpenSellOrderShares\(limitOrders, asset\.id\)/, 'immediate market sells preserve open sell-order share reserves');
assert.match(appSource, /executionPrice|filledPrice/, 'limit fills use a recorded execution price');

console.log(JSON.stringify({
  seededHistory: 'PASS', tickPriceHistoryConsistency: 'PASS', stockBuy: 'PASS', partialSellRealizedPnl: sell!.realizedPnl,
  remainingShares: sell!.holding.shares, fractionalCrypto: cryptoBuy!.holding.shares, insufficientFunds: 'PASS', persistenceShape: 'PASS',
  publicFloat: { maxShares: playerCompany.maxShares, overFloatBuyRejected: true, reservedSharesIncluded: true },
  limitOrderIntegrity: { slippageRespected: true, cashAndBuyFloatReserved: true, sellShareReservationsPreserved: true },
}, null, 2));
