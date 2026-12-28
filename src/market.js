import { BOARD, PEOPLE } from './board.js';
import { availableCash } from './debt.js';
import { emptyPortfolio, recordStockPurchase, recordStockSale, validPortfolio } from './portfolio.js';

export const SECTORS = [
  { name: 'Bán lẻ', symbol: 'BL', property: 'property', opening: 60 },
  { name: 'Vận tải', symbol: 'VT', property: 'station', opening: 80 },
  { name: 'Tiện ích', symbol: 'TI', property: 'utility', opening: 100 },
];

const NEWS = [
  { text: 'Hội chợ kéo khách về các khu phố', effect: [8, 2, -3] },
  { text: 'Chi phí mặt bằng tăng ở khu thương mại', effect: [-9, -1, 3] },
  { text: 'Nhu cầu đi lại tăng mạnh', effect: [1, 9, 1] },
  { text: 'Bảo trì đường sắt làm gián đoạn vận chuyển', effect: [0, -10, 3] },
  { text: 'Đợt nắng nóng đẩy nhu cầu hạ tầng lên cao', effect: [-2, 1, 9] },
  { text: 'Chi phí nâng cấp lưới điện gây sức ép lên tiện ích', effect: [2, 2, -10] },
];
const SECTOR_TILES = SECTORS.map(({ property }) => BOARD.filter((tile) => tile.type === property).length);
const TOTAL_SECTOR_TILES = SECTOR_TILES.reduce((sum, count) => sum + count, 0);

export const MARKET_FEE = 1;
export const MARGIN_RATE = 2;
export const MAINTENANCE = 35;
export const ORDER_LIMIT = 2;
const MAX_MOVE = 12;
const MARKET_SHARES_PER_PLAYER = 100;

export const INITIAL_SHARES = 100;
export const IPO_MIN_PRICE = 10;
export const IPO_MAX_PRICE = 10000;
export const IPO_MAX_SHARES = 10000;
export const DIVIDEND_PERIOD = 3;

const MARKET_COMPANIES = [
  'An Thịnh', 'Tín Việt', 'Phương Nam', 'Đông Thành', 'Đại Phát',
  'Hưng Long', 'Bình Minh', 'Tân Việt', 'Hải Âu', 'Lam Sơn',
];
export const MARKET_LISTING_COUNT = MARKET_COMPANIES.length;

function quoteFor({ name, symbol, sector, price, round, owner = null, issued, available = issued }) {
  return {
    name, symbol, sector, owner, issued, available,
    capital: issued * price, dividendOpeningCapital: issued * price, profit: 0,
    arrears: 0, stockArrears: 0, nextDividend: round + DIVIDEND_PERIOD, lastDividend: null,
    price, change: 0, history: [price],
  };
}

export function createMarket(seats, random = Math.random, round = 1) {
  const issued = seats * MARKET_SHARES_PER_PLAYER;
  const quotes = MARKET_COMPANIES.map((name, index) => {
    const sector = Math.floor(random() * SECTORS.length);
    return quoteFor({
      name, sector, symbol: `CT${String(index + 1).padStart(2, '0')}`,
      price: SECTORS[sector].opening + Math.floor(random() * 21) - 10, round, issued,
    });
  });
  return {
    quotes,
    holdings: Array.from({ length: seats }, () => quotes.map(() => 0)),
    margins: Array.from({ length: seats }, () => quotes.map(() => null)),
    portfolio: emptyPortfolio(seats, quotes.length),
    orders: 0,
    newsIndex: null,
    demand: SECTORS.map(() => 0),
  };
}

export function upgradeOpeningMarketSupply(game) {
  if (game.round !== 1 || !game.business) return false;
  const supply = game.players.length * MARKET_SHARES_PER_PLAYER;
  const quotes = game.business.market.quotes.slice(0, MARKET_LISTING_COUNT);
  let changed = false;
  for (const quote of quotes) {
    const added = supply - quote.issued;
    if (quote.owner !== null || added <= 0) continue;
    const capital = Math.round(added * quote.price);
    const openingCapital = quote.dividendOpeningCapital ?? Math.max(1, quote.capital - quote.profit);
    if (!Number.isSafeInteger(quote.capital + capital) || !Number.isSafeInteger(openingCapital + capital)) continue;
    quote.issued += added;
    quote.available += added;
    quote.capital += capital;
    quote.dividendOpeningCapital = openingCapital + capital;
    changed = true;
  }
  return changed;
}

export function listCompany(market, owner, name, sector, issued, price, round) {
  const ticker = market.quotes.length;
  const quote = quoteFor({ name, symbol: `CP${ticker + 1}`, sector, price, round, owner, issued, available: 0 });
  market.quotes.push(quote);
  market.holdings.forEach((list, id) => list.push(id === owner ? issued : 0));
  market.margins.forEach((list) => list.push(null));
  market.portfolio.forEach((list) => list.push(null));
  recordStockPurchase(market, owner, ticker, quote.capital);
  return ticker;
}

export function migrateMarket(market, seats, round) {
  if (!Array.isArray(market?.quotes) || market.quotes.length !== SECTORS.length ||
    market.quotes.some((quote) => !quote || Object.hasOwn(quote, 'issued')) ||
    ![market.holdings, market.margins].every((rows) => Array.isArray(rows) && rows.length === seats &&
      rows.every((row) => Array.isArray(row) && row.length === SECTORS.length))) return null;
  const updated = createMarket(seats, Math.random, round);
  updated.orders = market.orders;
  updated.newsIndex = market.newsIndex;
  market.quotes.forEach((legacy, index) => {
    const sector = SECTORS[index];
    let held = 0;
    updated.holdings.forEach((row, id) => {
      row[index] = market.holdings[id][index];
      updated.margins[id][index] = market.margins[id][index];
      held += row[index] + (updated.margins[id][index]?.shares ?? 0);
    });
    const issued = Math.max(INITIAL_SHARES, held);
    updated.quotes[index] = {
      ...quoteFor({ name: sector.name, symbol: sector.symbol, sector: index, price: legacy.price,
        round, issued, available: issued - held }),
      change: legacy.change, history: legacy.history,
    };
    updated.demand[index] = legacy.change;
  });
  return updated;
}

export const marketNews = (market) => NEWS[market.newsIndex]?.text ?? 'Chờ bản tin chốt vòng đầu tiên.';
export const orderFee = (gross) => Math.ceil(gross * MARKET_FEE / 100);
export const buyValue = (price, shares) => Math.ceil(price * shares - 1e-9);
export const sellValue = (price, shares) => Math.floor(price * shares + 1e-9);
export function stockProceeds(price, shares) {
  const value = sellValue(price, shares);
  return value - orderFee(value);
}
const marginCapital = (value) => Math.ceil(value / 2) + orderFee(value);

export function marginInfo(market, id, index) {
  const position = market.margins[id][index];
  if (!position) return null;
  const value = sellValue(market.quotes[index].price, position.shares);
  const equity = value - position.debt;
  const shortfall = Math.max(0, position.debt - Math.floor(value * (100 - MAINTENANCE) / 100));
  return { ...position, value, equity, ratio: value ? Math.floor(equity * 100 / value) : 0, shortfall };
}

export function marketNetWorth(market, id) {
  return market.quotes.reduce((total, quote, index) => {
    const margin = marginInfo(market, id, index);
    return total + sellValue(quote.price, market.holdings[id][index]) + (margin?.equity ?? 0);
  }, 0);
}

function smallestQuantity(max, meetsTarget) {
  let low = 1;
  let high = max;
  while (low < high) {
    const midpoint = Math.floor((low + high) / 2);
    if (meetsTarget(midpoint)) high = midpoint;
    else low = midpoint + 1;
  }
  return low;
}

function affordableShares(cash, price, leveraged, supply) {
  const upper = Math.min(supply, Math.floor((leveraged ? 2 : 1) * cash / price));
  const amount = (shares) => {
    const value = buyValue(price, shares);
    return leveraged ? marginCapital(value) : value + orderFee(value);
  };
  if (!upper || amount(upper) <= cash) return upper;
  return smallestQuantity(upper, (shares) => amount(shares) > cash) - 1;
}

export function marketActions(game, id, managing, inDebt) {
  const market = game.business.market;
  const cash = availableCash(game.players[id]);
  const trading = managing && game.phase === 'roll' && !game.doubles && market.orders < ORDER_LIMIT;
  const hasMarginCall = market.quotes.some((_, index) => marginInfo(market, id, index)?.shortfall > 0);
  const options = [];
  for (const [index, quote] of market.quotes.entries()) {
    const { price, available } = quote;
    const holding = market.holdings[id][index];
    const margin = marginInfo(market, id, index);
    if (trading) {
      const max = affordableShares(cash, price, false, available);
      if (max) options.push({ type: 'buyStock', index, min: 1, max });
      const leveraged = hasMarginCall ? 0 : affordableShares(cash, price, true, available);
      const min = Math.max(1, Math.floor(1 / price) + 1);
      if (leveraged >= min) options.push({ type: 'openMargin', index, min, max: leveraged });
    }
    if ((trading || inDebt) && holding && (!inDebt || stockProceeds(price, holding) > 0)) options.push({ type: 'sellStock', index, min: 1, max: holding });
    if (managing && margin && cash) {
      options.push({ type: 'topUpMargin', index, min: 1, max: Math.min(cash, margin.debt) });
    }
    if (margin && (trading || inDebt)) {
      const net = stockProceeds(price, margin.shares);
      const max = margin.shares - Number(margin.debt > net + cash);
      const min = inDebt && net > margin.debt ?
        smallestQuantity(max, (qty) => stockProceeds(price, qty) > margin.debt) : 1;
      if (max >= min && (!inDebt || net > margin.debt)) options.push({ type: 'sellMargin', index, min, max });
    }
  }
  return options.map((option) => ({ ...option, market: true }));
}

function releaseMargin(market, id, index) {
  const position = market.margins[id][index];
  market.holdings[id][index] += position.shares;
  market.margins[id][index] = null;
}

function sellMargin(game, id, index, shares) {
  const market = game.business.market;
  const position = market.margins[id][index];
  const quote = market.quotes[index];
  const cashRaised = stockProceeds(quote.price, shares);
  quote.available += shares;
  const paid = Math.min(cashRaised, position.debt);
  recordStockSale(market, id, index, shares);
  position.shares -= shares;
  position.debt -= paid;
  game.players[id].cash += cashRaised - paid;

  if (!position.debt) {
    releaseMargin(market, id, index);
  } else if (!position.shares) {
    const available = Math.min(availableCash(game.players[id]), position.debt);
    game.players[id].cash -= available;
    const shortfall = position.debt - available;
    market.margins[id][index] = null;
    return shortfall;
  }
  return 0;
}

export function applyMarketAction(game, id, { type, index }, amount, log) {
  const market = game.business.market;
  const player = game.players[id];
  const quote = market.quotes[index];
  const { symbol, price } = quote;
  const value = buyValue(price, amount);
  if (type === 'buyStock' || type === 'openMargin') {
    recordStockPurchase(market, id, index, value + orderFee(value));
    quote.available -= amount;
  }
  if (type !== 'topUpMargin' && game.phase !== 'debt') market.orders++;

  switch (type) {
    case 'buyStock':
      player.cash -= value + orderFee(value);
      market.holdings[id][index] += amount;
      log(`${PEOPLE[id].name} mua ${amount} cổ phiếu ${symbol} với tổng giá ${value} xu.`, 'buy', id);
      break;
    case 'sellStock':
      recordStockSale(market, id, index, amount);
      player.cash += stockProceeds(price, amount);
      market.holdings[id][index] -= amount;
      quote.available += amount;
      log(`${PEOPLE[id].name} bán ${amount} cổ phiếu ${symbol}, thu ${stockProceeds(price, amount)} xu sau phí.`, 'money', id);
      break;
    case 'openMargin': {
      const debt = Math.floor(value / 2);
      player.cash -= marginCapital(value);
      const position = market.margins[id][index] ??= { shares: 0, debt: 0 };
      position.shares += amount;
      position.debt += debt;
      log(`${PEOPLE[id].name} mua ký quỹ ${amount} cổ phiếu ${symbol}, vay thêm ${debt} xu.`, 'buy', id);
      break;
    }
    case 'topUpMargin': {
      const position = market.margins[id][index];
      position.debt -= amount;
      player.cash -= amount;
      if (!position.debt) releaseMargin(market, id, index);
      log(`${PEOPLE[id].name} bổ sung ${amount} xu vốn ký quỹ cho ${symbol}.`, 'money', id);
      break;
    }
    case 'sellMargin':
      sellMargin(game, id, index, amount);
      log(`${PEOPLE[id].name} bán ${amount} cổ phiếu ký quỹ ${symbol} để giảm dư nợ.`, 'money', id);
      break;
  }
}

export function sharesToCure(market, id, index) {
  const position = marginInfo(market, id, index);
  if (!position?.shortfall) return 0;
  const { price } = market.quotes[index];
  return smallestQuantity(position.shares, (shares) => {
    const remainingDebt = position.debt - stockProceeds(price, shares);
    const remainingValue = sellValue(price, position.shares - shares);
    return remainingDebt * 100 <= remainingValue * (100 - MAINTENANCE);
  });
}

export function enforceMargin(game, id, log) {
  const market = game.business.market;
  const bills = [];
  for (const [index, { symbol }] of market.quotes.entries()) {
    const shares = sharesToCure(market, id, index);
    if (!shares) continue;
    const deficit = sellMargin(game, id, index, shares);
    log(`Ngân hàng bán bắt buộc ${shares} cổ phiếu ${symbol} của ${PEOPLE[id].name} để xử lý thiếu ký quỹ.`, 'money', id);
    if (deficit) bills.push({
      type: 'payment', payer: id, receiver: null, amount: deficit, reason: `bù thiếu hụt sau bán ký quỹ ${symbol}`,
    });
  }
  return bills;
}

export function markMarket(game, random, traffic, log) {
  const market = game.business.market;
  const newsIndex = Math.floor(random() * NEWS.length);
  market.newsIndex = newsIndex;
  const news = NEWS[newsIndex];
  const oldAlerts = game.players.map(({ id }) => market.quotes.map((_, index) => marginInfo(market, id, index)?.shortfall > 0));
  const visits = traffic.reduce((sum, count) => sum + count, 0);

  market.demand = SECTORS.map((_, sector) => {
    const reference = visits * SECTOR_TILES[sector] / TOTAL_SECTOR_TILES;
    const activity = Math.max(-4, Math.min(4, Math.round(3 * (traffic[sector] - reference) / (reference + 1))));
    return news.effect[sector] + activity;
  });
  for (const quote of market.quotes) {
    const variation = Math.floor(random() * 5) - 2;
    const movement = Math.max(-MAX_MOVE, Math.min(MAX_MOVE, market.demand[quote.sector] + variation));
    const previous = quote.price;
    const precision = Number.isInteger(previous) && previous >= 10 ? 1 : 100;
    const proposed = Math.round(previous * (1 + movement / 100) * precision) / precision;
    const lower = previous * (1 - MAX_MOVE / 100);
    const upper = Math.min(IPO_MAX_PRICE, previous * (1 + MAX_MOVE / 100));
    quote.price = Math.max(lower, Math.min(upper, proposed || previous));
    quote.change = Math.round((quote.price - previous) * 1000 / previous) / 10;
    quote.history.push(quote.price);
    if (quote.history.length > 12) quote.history.shift();
  }

  log(`Chốt sàn vòng ${game.round - 1}: ${news.text}. Đã cập nhật ${market.quotes.length} mã.`, 'event', game.current);
  for (const { id, out } of game.players) {
    if (out) continue;
    for (const [index, position] of market.margins[id].entries()) {
      if (!position) continue;
      position.debt += Math.ceil(position.debt * MARGIN_RATE / 100);
      const { shortfall } = marginInfo(market, id, index);
      if (shortfall && !oldAlerts[id][index]) {
        log(`${PEOPLE[id].name} thiếu ${shortfall} xu ký quỹ mã ${market.quotes[index].symbol}. Bổ sung trước lần tung tiếp theo.`, 'money', id);
      }
    }
  }
}

export function closeMarketAccount(game, id) {
  const market = game.business.market;
  for (const [index, quote] of market.quotes.entries()) {
    const plain = market.holdings[id][index];
    const margin = marginInfo(market, id, index);
    const held = plain + (margin?.shares ?? 0);
    if (held) recordStockSale(market, id, index, held);
    if (plain) game.players[id].cash += stockProceeds(quote.price, plain);
    quote.available += plain;
    if (quote.owner === id) quote.owner = null;
    market.holdings[id][index] = 0;
    if (!margin) continue;
    game.players[id].cash += Math.max(0, stockProceeds(quote.price, margin.shares) - margin.debt);
    quote.available += margin.shares;
    market.margins[id][index] = null;
  }
}

const between = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const nonnegative = (value) => between(value, 0, Number.MAX_SAFE_INTEGER);
const validPrice = (price) => Number.isFinite(price) && price > 0 && price <= IPO_MAX_PRICE;

export function validMarket(game) {
  const market = game.business.market;
  if (!market || !Array.isArray(market.quotes) ||
    !between(market.quotes.length, MARKET_LISTING_COUNT, MARKET_LISTING_COUNT + game.players.length) ||
    !between(market.orders, 0, ORDER_LIMIT) ||
    (market.newsIndex !== null && !between(market.newsIndex, 0, NEWS.length - 1)) ||
    !Array.isArray(market.demand) || market.demand.length !== SECTORS.length ||
    !market.demand.every((value) => Number.isFinite(value) && Math.abs(value) <= 14)) return false;

  const seatList = (list) => Array.isArray(list) && list.length === game.players.length &&
    list.every((row) => Array.isArray(row) && row.length === market.quotes.length);
  if (!seatList(market.holdings) || !seatList(market.margins) ||
    !market.holdings.every((row, id) => row.every((qty) => nonnegative(qty) && (!game.players[id].out || !qty))) ||
    !market.margins.every((row, id) => row.every((position) => position === null ||
      (position && !game.players[id].out && between(position.shares, 1, Number.MAX_SAFE_INTEGER) &&
        between(position.debt, 1, Number.MAX_SAFE_INTEGER))))) return false;

  if (!validPortfolio(market, game.players.length, game.round)) return false;

  const symbols = new Set();
  return market.quotes.every((quote, index) => {
    if (!quote || !validPrice(quote.price) || !Number.isFinite(quote.change) ||
      quote.change < -100 || quote.change > MAX_MOVE ||
      !Array.isArray(quote.history) || !between(quote.history.length, 1, 12) ||
      quote.history.at(-1) !== quote.price || !quote.history.every(validPrice) ||
      typeof quote.name !== 'string' || !/^[\p{L}\p{M}\s-]{1,65}$/u.test(quote.name) ||
      typeof quote.symbol !== 'string' || !/^[A-Z0-9]{2,8}$/.test(quote.symbol) || symbols.has(quote.symbol) ||
      !between(quote.sector, 0, SECTORS.length - 1) ||
      !between(quote.issued, INITIAL_SHARES, Number.MAX_SAFE_INTEGER) ||
      !Number.isSafeInteger(quote.profit) || ![quote.available, quote.capital, quote.arrears].every(nonnegative) ||
      (quote.stockArrears !== undefined && !nonnegative(quote.stockArrears)) ||
      (quote.dividendOpeningCapital !== undefined && !between(quote.dividendOpeningCapital, 1, Number.MAX_SAFE_INTEGER)) ||
      !between(quote.nextDividend, game.round, game.round + DIVIDEND_PERIOD) ||
      (quote.lastDividend !== null && (!quote.lastDividend ||
        !['dividendCash', 'dividendStock', 'deferDividend', 'skipDividend'].includes(quote.lastDividend.type) ||
        !between(quote.lastDividend.round, 1, game.round) || !nonnegative(quote.lastDividend.amount) ||
        !nonnegative(quote.lastDividend.issued)))) return false;
    symbols.add(quote.symbol);
    if (quote.owner !== null && (
      !between(quote.owner, 0, game.players.length - 1) || game.players[quote.owner].out ||
      !game.business.companies[quote.owner].some((company) => company?.ticker === index)
    )) return false;
    const held = market.holdings.reduce((sum, row, id) => sum + row[index] + (market.margins[id][index]?.shares ?? 0), 0);
    return held + quote.available === quote.issued;
  });
}
