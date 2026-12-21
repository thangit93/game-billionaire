import { PEOPLE } from './board.js';
import { DIVIDEND_PERIOD } from './market.js';
import { recordPortfolioDividend } from './portfolio.js';

export const DIVIDEND_LABELS = {
  dividendCash: 'Trả tiền mặt',
  dividendStock: 'Trả cổ phiếu',
  deferDividend: 'Hoãn 3 vòng',
};

export const dividendAmount = (quote) => Math.max(1, Math.floor(quote.profit / 2)) + quote.arrears;
export const deferredAmount = (amount) => amount + Math.ceil(amount / 10);

export function dividendActions(game, id) {
  const index = game.dividend;
  const quote = game.business?.market.quotes[index];
  if (!quote || quote.owner !== id) return [];
  const amount = dividendAmount(quote);
  return [
    ...(quote.capital >= amount ? [{ type: 'dividendCash', index }] : []),
    { type: 'dividendStock', index },
    ...(!quote.arrears ? [{ type: 'deferDividend', index }] : []),
  ];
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

export function payDividend(game, ticker, type, log) {
  const { market } = game.business;
  const quote = market.quotes[ticker];
  const amount = dividendAmount(quote);
  let issued = 0;
  if (type === 'deferDividend') {
    quote.arrears = deferredAmount(amount);
  } else {
    const owners = market.holdings.map((row, id) => ({
      id, pledged: market.margins[id][ticker]?.shares ?? 0, shares: row[ticker],
    })).map((holding) => ({ ...holding, shares: holding.shares + holding.pledged }));
    owners.push({ id: null, pledged: 0, shares: quote.available });
    const shareholders = owners.filter(({ shares }) => shares > 0);

    if (type === 'dividendCash') {
      quote.capital -= amount;
      for (const { id, count } of allocate(amount, shareholders, quote.issued)) {
        if (id === null) continue;
        game.players[id].cash += count;
        recordPortfolioDividend(market, id, ticker, count, 0);
      }
    } else {
      issued = Math.max(shareholders.length, Math.ceil(amount / quote.price));
      for (const { id, shares, pledged, count } of allocate(issued - shareholders.length, shareholders, quote.issued)) {
        const bonus = count + 1;
        if (id === null) {
          quote.available += bonus;
        } else {
          const marginBonus = Math.round(bonus * pledged / shares);
          market.holdings[id][ticker] += bonus - marginBonus;
          if (marginBonus) market.margins[id][ticker].shares += marginBonus;
          recordPortfolioDividend(market, id, ticker, 0, bonus);
        }
      }
      const previous = quote.price;
      quote.price = previous * quote.issued / (quote.issued + issued);
      quote.issued += issued;
      quote.change = Math.round((quote.price - previous) * 1000 / previous) / 10;
      quote.history[quote.history.length - 1] = quote.price;
    }
    quote.arrears = 0;
  }
  quote.lastDividend = { type, round: game.round, amount, issued };
  quote.nextDividend += DIVIDEND_PERIOD;
  quote.profit = 0;
  const detail = type === 'deferDividend' ? `hoãn cổ tức đến vòng ${quote.nextDividend}, chuyển tiếp ${quote.arrears} xu đã gồm 10% lãi` :
    type === 'dividendStock' ? `trả cổ tức bằng ${issued} cổ phiếu mới, giá tham chiếu điều chỉnh giảm` :
      `trả ${amount} xu cổ tức tiền mặt từ vốn công ty`;
  if (quote.owner !== null || market.holdings.some((row, id) => row[ticker] || market.margins[id][ticker])) {
    log(`${quote.symbol} ${detail}.`, 'money', quote.owner ?? game.current);
  }
}

export function beginDividend(game, ticker, log) {
  const quote = game.business.market.quotes[ticker];
  if (quote.owner === null) {
    payDividend(game, ticker, quote.capital >= dividendAmount(quote) ? 'dividendCash' : 'dividendStock', log);
    return;
  }
  game.dividend = ticker;
  game.phase = 'dividend';
  log(`${PEOPLE[quote.owner].name} cần chọn phương án cổ tức cho ${quote.symbol}.`, 'event', quote.owner);
}
