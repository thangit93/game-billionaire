const sharesHeld = (market, id, index) =>
  market.holdings[id][index] + (market.margins[id][index]?.shares ?? 0);

export const emptyPortfolio = (seats, tickers) => Array.from({ length: seats }, () => Array(tickers).fill(null));
const position = (cost = 0) => ({ cost, cashDividends: 0, stockDividends: 0 });

export function recordStockPurchase(market, id, index, cost) {
  const entry = market.portfolio[id][index] ??= position();
  if (entry.cost !== null) entry.cost += cost;
}

export function recordStockSale(market, id, index, shares) {
  const entry = market.portfolio[id][index];
  if (!entry) return;
  const held = sharesHeld(market, id, index);
  if (shares === held) {
    entry.cost = 0;
    if (!entry.cashDividends && !entry.stockDividends) market.portfolio[id][index] = null;
  } else if (entry.cost !== null) {
    entry.cost *= (held - shares) / held;
  }
}

export function recordPortfolioDividend(market, id, index, cash, shares) {
  if (!cash && !shares) return;
  const entry = market.portfolio[id][index] ??= position();
  entry.cashDividends += cash;
  entry.stockDividends += shares;
}

export function portfolioEntries(market, id) {
  return market.portfolio[id].flatMap((entry, index) => {
    if (!entry) return [];
    const { price, symbol, name } = market.quotes[index];
    const shares = sharesHeld(market, id, index);
    const pledged = market.margins[id][index]?.shares ?? 0;
    const knownCost = shares > 0 && entry.cost !== null;
    return [{
      symbol, name, price, shares, pledged,
      averageCost: knownCost ? entry.cost / shares : null,
      profit: knownCost ? shares * price - entry.cost : null,
      cashDividends: entry.cashDividends,
      stockDividends: entry.stockDividends,
    }];
  });
}

export function migratePortfolio(market, seats, round) {
  const tickers = market?.quotes?.length;
  const validRows = (rows) => Array.isArray(rows) && rows.length === seats &&
    rows.every((row) => Array.isArray(row) && row.length === tickers);
  if (!validRows(market?.holdings) || !validRows(market?.margins)) return false;

  // Older snapshots contain balances and positions without the trades or payouts behind them.
  market.portfolio = market.holdings.map((row, id) =>
    row.map((_, index) => sharesHeld(market, id, index) > 0 ? position(null) : null));
  market.portfolioSince = round;
  return true;
}

const count = (value) => Number.isSafeInteger(value) && value >= 0;
export function validPortfolio(market, seats, round) {
  return Array.isArray(market.portfolio) && market.portfolio.length === seats &&
    (market.portfolioSince === undefined ||
      (count(market.portfolioSince) && market.portfolioSince >= 1 && market.portfolioSince <= round)) &&
    market.portfolio.every((row, id) => Array.isArray(row) && row.length === market.quotes.length &&
      row.every((entry, index) => {
        const shares = sharesHeld(market, id, index);
        if (entry === null) return shares === 0;
        if (!entry || !count(entry.cashDividends) || !count(entry.stockDividends)) return false;
        if (shares === 0) return entry.cost === 0 && Boolean(entry.cashDividends || entry.stockDividends);
        if (entry.cost === null) return market.portfolioSince !== undefined;
        return Number.isFinite(entry.cost) && entry.cost >= 0 && entry.cost <= Number.MAX_SAFE_INTEGER;
      }));
}
