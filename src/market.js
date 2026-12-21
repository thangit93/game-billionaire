import { BOARD, PEOPLE } from './board.js';
import { availableCash } from './debt.js';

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
const PRICE_MIN = 10;
const PRICE_MAX = 10000;

export function createMarket(seats) {
  return {
    quotes: SECTORS.map(({ opening }) => ({ price: opening, change: 0, history: [opening] })),
    holdings: Array.from({ length: seats }, () => SECTORS.map(() => 0)),
    margins: Array.from({ length: seats }, () => SECTORS.map(() => null)),
    orders: 0,
    newsIndex: null,
  };
}

export const marketNews = (market) => NEWS[market.newsIndex]?.text ?? 'Chờ bản tin chốt vòng đầu tiên.';
export const orderFee = (gross) => Math.ceil(gross * MARKET_FEE / 100);
const proceeds = (value) => value - orderFee(value);
const marginCapital = (value) => Math.ceil(value / 2) + orderFee(value);

export function marginInfo(market, id, index) {
  const position = market.margins[id][index];
  if (!position) return null;
  const value = position.shares * market.quotes[index].price;
  const equity = value - position.debt;
  const shortfall = Math.max(0, position.debt - Math.floor(value * (100 - MAINTENANCE) / 100));
  return { ...position, value, equity, ratio: Math.floor(equity * 100 / value), shortfall };
}

export function marketNetWorth(market, id) {
  return market.quotes.reduce((total, quote, index) => {
    const margin = marginInfo(market, id, index);
    return total + market.holdings[id][index] * quote.price + (margin?.equity ?? 0);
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

function affordableShares(cash, price, leveraged) {
  const upper = Math.floor((leveraged ? 2 : 1) * cash / price);
  const amount = (shares) => {
    const value = shares * price;
    return leveraged ? marginCapital(value) : value + orderFee(value);
  };
  if (!upper || amount(upper) <= cash) return upper;
  return smallestQuantity(upper, (shares) => amount(shares) > cash) - 1;
}

export function marketActions(game, id, managing, inDebt) {
  const market = game.business.market;
  const cash = availableCash(game.players[id]);
  const trading = managing && game.phase === 'roll' && !game.doubles && market.orders < ORDER_LIMIT;
  const hasMarginCall = SECTORS.some((_, index) => marginInfo(market, id, index)?.shortfall > 0);
  const options = [];
  for (const [index, { price }] of market.quotes.entries()) {
    const holding = market.holdings[id][index];
    const margin = marginInfo(market, id, index);
    if (trading) {
      const max = affordableShares(cash, price, false);
      if (max) options.push({ type: 'buyStock', index, min: 1, max });
      const leveraged = hasMarginCall ? 0 : affordableShares(cash, price, true);
      if (leveraged) options.push({ type: 'openMargin', index, min: 1, max: leveraged });
    }
    if ((trading || inDebt) && holding) options.push({ type: 'sellStock', index, min: 1, max: holding });
    if (managing && margin && cash) {
      options.push({ type: 'topUpMargin', index, min: 1, max: Math.min(cash, margin.debt) });
    }
    if (margin && (trading || inDebt)) {
      const net = proceeds(margin.value);
      const max = margin.shares - Number(margin.debt > net + cash);
      const min = inDebt && net > margin.debt ?
        smallestQuantity(max, (qty) => proceeds(qty * price) > margin.debt) : 1;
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
  const cashRaised = proceeds(shares * market.quotes[index].price);
  const paid = Math.min(cashRaised, position.debt);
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
  const symbol = SECTORS[index].symbol;
  const value = amount * market.quotes[index].price;
  if (type !== 'topUpMargin' && game.phase !== 'debt') market.orders++;

  switch (type) {
    case 'buyStock':
      player.cash -= value + orderFee(value);
      market.holdings[id][index] += amount;
      log(`${PEOPLE[id].name} mua ${amount} cổ phiếu ${symbol} với tổng giá ${value} xu.`, 'buy', id);
      break;
    case 'sellStock':
      player.cash += proceeds(value);
      market.holdings[id][index] -= amount;
      log(`${PEOPLE[id].name} bán ${amount} cổ phiếu ${symbol}, thu ${proceeds(value)} xu sau phí.`, 'money', id);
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
    const remainingDebt = position.debt - proceeds(shares * price);
    const remainingValue = (position.shares - shares) * price;
    return remainingDebt * 100 <= remainingValue * (100 - MAINTENANCE);
  });
}

export function enforceMargin(game, id, log) {
  const market = game.business.market;
  const bills = [];
  for (const [index, { symbol }] of SECTORS.entries()) {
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
  const oldAlerts = game.players.map(({ id }) => SECTORS.map((_, index) => marginInfo(market, id, index)?.shortfall > 0));
  const visits = traffic.reduce((sum, count) => sum + count, 0);

  for (const [index, quote] of market.quotes.entries()) {
    const reference = visits * SECTOR_TILES[index] / TOTAL_SECTOR_TILES;
    const activity = Math.max(-4, Math.min(4, Math.round(3 * (traffic[index] - reference) / (reference + 1))));
    const movement = Math.max(-MAX_MOVE, Math.min(MAX_MOVE, news.effect[index] + activity));
    const previous = quote.price;
    const proposed = Math.round(previous * (100 + movement) / 100);
    const lower = Math.max(PRICE_MIN, Math.ceil(previous * (100 - MAX_MOVE) / 100));
    const upper = Math.min(PRICE_MAX, Math.floor(previous * (100 + MAX_MOVE) / 100));
    quote.price = Math.max(lower, Math.min(upper, proposed));
    quote.change = Math.round((quote.price - previous) * 1000 / previous) / 10;
    quote.history.push(quote.price);
    if (quote.history.length > 12) quote.history.shift();
  }

  const prices = market.quotes.map(({ price }, index) => `${SECTORS[index].symbol} ${price} xu`).join(' · ');
  log(`Chốt sàn: ${news.text}. ${prices}.`, 'event', game.current);
  for (const { id, out } of game.players) {
    if (out) continue;
    for (const [index, position] of market.margins[id].entries()) {
      if (!position) continue;
      position.debt += Math.ceil(position.debt * MARGIN_RATE / 100);
      const { shortfall } = marginInfo(market, id, index);
      if (shortfall && !oldAlerts[id][index]) {
        log(`${PEOPLE[id].name} thiếu ${shortfall} xu ký quỹ mã ${SECTORS[index].symbol}. Bổ sung trước lần tung tiếp theo.`, 'money', id);
      }
    }
  }
}

export function closeMarketAccount(game, id) {
  const market = game.business.market;
  for (const [index, quote] of market.quotes.entries()) {
    const plain = market.holdings[id][index];
    if (plain) game.players[id].cash += proceeds(plain * quote.price);
    market.holdings[id][index] = 0;
    const margin = marginInfo(market, id, index);
    if (!margin) continue;
    game.players[id].cash += Math.max(0, proceeds(margin.value) - margin.debt);
    market.margins[id][index] = null;
  }
}

const between = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
export function validMarket(game) {
  const market = game.business.market;
  const sectorList = (list) => Array.isArray(list) && list.length === SECTORS.length;
  const seatList = (list) => Array.isArray(list) && list.length === game.players.length && list.every(sectorList);
  return Boolean(market && between(market.orders, 0, ORDER_LIMIT) &&
    (market.newsIndex === null || between(market.newsIndex, 0, NEWS.length - 1)) &&
    sectorList(market.quotes) && market.quotes.every((quote) => between(quote?.price, PRICE_MIN, PRICE_MAX) &&
      Number.isFinite(quote.change) && Math.abs(quote.change) <= MAX_MOVE && Array.isArray(quote.history) &&
      between(quote.history.length, 1, 12) && quote.history.at(-1) === quote.price &&
      quote.history.every((price) => between(price, PRICE_MIN, PRICE_MAX))) &&
    seatList(market.holdings) && market.holdings.every((list, id) => list.every((qty) => between(qty, 0,
      game.players[id].out ? 0 : Number.MAX_SAFE_INTEGER))) &&
    seatList(market.margins) && market.margins.every((list, id) => list.every((position) => position === null ||
      (position && !game.players[id].out && between(position.shares, 1, Number.MAX_SAFE_INTEGER) &&
        between(position.debt, 1, Number.MAX_SAFE_INTEGER)))));
}
