import { PEOPLE } from './board.js';
import { DIVIDEND_PERIOD } from './market.js';
import { recordPortfolioDividend } from './portfolio.js';

export const DIVIDEND_LABELS = {
  dividendCash: 'Trả tiền mặt',
  dividendStock: 'Trả cổ phiếu',
  deferDividend: 'Hoãn 3 vòng',
  skipDividend: 'Tiếp tục',
};

export const deferredAmount = (amount) => amount + Math.ceil(amount / 10);

export function dividendTerms(quote) {
  const profit = Math.max(0, quote.profit);
  const openingCapital = quote.dividendOpeningCapital ?? Math.max(1, quote.capital - quote.profit);
  const profitRate = quote.profit / openingCapital;
  const cash = profit + quote.arrears;
  // Saves made before the two payout options had separate balances stored cash arrears only.
  const stockArrears = quote.stockArrears ?? Math.round(quote.arrears / quote.price);
  const shares = Math.max(Number(cash > 0), Math.round(quote.issued * Math.max(0, profitRate)) + stockArrears);
  const price = shares ? quote.price * quote.issued / (quote.issued + shares) : quote.price;
  return { cash, shares, price, profitRate, openingCapital, stockArrears };
}

export function dividendActions(game, id) {
  const index = game.dividend;
  const quote = game.business?.market.quotes[index];
  if (!quote || quote.owner !== id) return [];
  const { cash, shares } = dividendTerms(quote);
  if (!cash && !shares) return [{ type: 'skipDividend', index }];
  return [
    ...(cash && quote.capital >= cash ? [{ type: 'dividendCash', index }] : []),
    ...(shares ? [{ type: 'dividendStock', index }] : []),
    ...(!quote.arrears && !quote.stockArrears ? [{ type: 'deferDividend', index }] : []),
  ];
}

function shareholders(market, index) {
  const owners = market.holdings.map((row, id) => {
    const pledged = market.margins[id][index]?.shares ?? 0;
    return { id, pledged, shares: row[index] + pledged };
  });
  owners.push({ id: null, pledged: 0, shares: market.quotes[index].available });
  return owners.filter(({ shares }) => shares > 0);
}

// Allocate whole units pro rata, giving remainder units to the largest fractional interests.
function allocate(total, owners, issued) {
  const allotments = owners.map((owner) => {
    const exact = total * owner.shares / issued;
    const count = Math.floor(exact);
    return { ...owner, count, remainder: exact - count };
  });
  const remaining = total - allotments.reduce((sum, { count }) => sum + count, 0);
  allotments.sort((a, b) => b.remainder - a.remainder || b.shares - a.shares);
  allotments.slice(0, remaining).forEach((entry) => entry.count++);
  return allotments;
}

export function dividendPreview(market, index, id) {
  const quote = market.quotes[index];
  const terms = dividendTerms(quote);
  const owners = shareholders(market, index);
  return {
    ...terms,
    personalCash: allocate(terms.cash, owners, quote.issued).find((owner) => owner.id === id)?.count ?? 0,
    personalShares: allocate(terms.shares, owners, quote.issued).find((owner) => owner.id === id)?.count ?? 0,
  };
}

export function payDividend(game, ticker, type, log) {
  const { market } = game.business;
  const quote = market.quotes[ticker];
  const { cash, shares, price } = dividendTerms(quote);
  const owners = shareholders(market, ticker);
  let detail = 'kết thúc kỳ cổ tức với lợi nhuận không dương';
  let issued = 0;

  quote.arrears = 0;
  quote.stockArrears = 0;
  if (type === 'deferDividend') {
    quote.arrears = deferredAmount(cash);
    quote.stockArrears = deferredAmount(shares);
    detail = `hoãn cổ tức đến vòng ${quote.nextDividend + DIVIDEND_PERIOD}, đã cộng 10% lãi`;
  } else if (type === 'dividendCash') {
    quote.capital -= cash;
    for (const { id, count } of allocate(cash, owners, quote.issued)) {
      if (id === null) continue;
      game.players[id].cash += count;
      recordPortfolioDividend(market, id, ticker, count, 0);
    }
    detail = `trả ${cash} xu cổ tức tiền mặt từ vốn công ty`;
  } else if (type === 'dividendStock') {
    for (const { id, shares: held, pledged, count } of allocate(shares, owners, quote.issued)) {
      if (!count) continue;
      if (id === null) {
        quote.available += count;
      } else {
        const marginBonus = Math.round(count * pledged / held);
        market.holdings[id][ticker] += count - marginBonus;
        if (marginBonus) market.margins[id][ticker].shares += marginBonus;
        recordPortfolioDividend(market, id, ticker, 0, count);
      }
    }
    issued = shares;
    quote.price = price;
    quote.issued += issued;
    // A split adjusts the reference price without changing the round's market return.
    quote.history[quote.history.length - 1] = price;
    detail = `trả cổ tức bằng ${issued} cổ phiếu mới và điều chỉnh giá tham chiếu`;
  }
  quote.lastDividend = { type, round: game.round, amount: type === 'dividendStock' ? 0 : cash, issued };
  quote.nextDividend += DIVIDEND_PERIOD;
  quote.profit = 0;
  quote.dividendOpeningCapital = Math.max(1, quote.capital);
  if (quote.owner !== null || owners.some(({ id }) => id !== null)) {
    log(`${quote.symbol} ${detail}.`, 'money', quote.owner ?? game.current);
  }
}

export function beginDividend(game, ticker, log) {
  const quote = game.business.market.quotes[ticker];
  const { cash, shares } = dividendTerms(quote);
  if (!cash && !shares) {
    payDividend(game, ticker, 'skipDividend', log);
    return;
  }
  if (quote.owner === null) {
    payDividend(game, ticker, quote.capital >= cash && cash ? 'dividendCash' : 'dividendStock', log);
    return;
  }
  game.dividend = ticker;
  game.phase = 'dividend';
  log(`${PEOPLE[quote.owner].name} cần chọn phương án cổ tức cho ${quote.symbol}.`, 'event', quote.owner);
}
