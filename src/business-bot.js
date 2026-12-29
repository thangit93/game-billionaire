import { BOARD } from './board.js';
import { debtShortfall } from './debt.js';
import { COMPANY_COSTS, COMPANY_SITE_LEVELS, IPO_MIN_CAPITAL, companyAt, loanInterest, sectorOf } from './business.js';
import { dividendTerms } from './dividends.js';
import { marginInfo, sharesToCure, stockProceeds } from './market.js';

function sellForCash(market, id, option, needed) {
  const price = market.quotes[option.index].price;
  const debt = option.type === 'sellMargin' ? market.margins[id][option.index].debt : 0;
  let amount = Math.min(option.max, Math.max(option.min, Math.ceil((needed + debt) / price)));
  while (amount < option.max && stockProceeds(price, amount) - debt < needed) amount++;
  return { ...option, amount };
}

function marketDecision(game, player, options, available) {
  const { market } = game.business;
  for (const option of options.filter(({ type }) => type === 'sellMargin')) {
    const position = marginInfo(market, player.id, option.index);
    if (position.shortfall) {
      return { ...option, amount: Math.min(option.max, sharesToCure(market, player.id, option.index)) };
    }
    if (market.quotes[option.index].change <= -5 || available < 0) return { ...option, amount: option.max };
  }

  const retreat = options.find(({ type, index }) => type === 'sellStock' &&
    (market.quotes[index].change <= -6 || available < 90));
  if (retreat) return available < 90 ?
    sellForCash(market, player.id, retreat, 160 - available) : { ...retreat, amount: retreat.max };
  if (available < 360) return null;

  const candidates = options.filter(({ type }) => ['buyStock', 'openMargin'].includes(type))
    .sort((a, b) => market.quotes[b.index].change - market.quotes[a.index].change);
  for (const option of candidates) {
    const { index, type } = option;
    const quote = market.quotes[index];
    const margin = marginInfo(market, player.id, index);
    const exposure = market.holdings[player.id][index] * quote.price + (margin?.value ?? 0);
    if (quote.change < 0 || exposure > available * 0.16) continue;
    const geared = type === 'openMargin';
    const aggressive = player.id === 4 || player.id === 8;
    const lead = aggressive ? 5 : 8;
    if (geared && (quote.change < lead || margin)) continue;
    if (!geared && quote.change >= lead && aggressive && !margin &&
      options.some((other) => other.index === index && other.type === 'openMargin')) continue;
    const target = Math.min(geared ? 220 : 200, available * (geared ? 0.24 : 0.14) - exposure);
    const amount = Math.min(option.max, Math.floor(target / quote.price));
    if (amount >= option.min) return { ...option, amount };
  }
  return null;
}

export function chooseBusinessAction(game, player, actions, reserve) {
  if (!game.business) return null;
  const options = actions.filter((action) => action.business);
  const loans = game.business.loans[player.id];
  const companies = game.business.companies[player.id];

  if (game.phase === 'dividend') {
    const quote = game.business.market.quotes[game.dividend];
    const cash = options.find(({ type }) => type === 'dividendCash');
    const stock = options.find(({ type }) => type === 'dividendStock');
    const defer = options.find(({ type }) => type === 'deferDividend');
    if (cash && (quote.capital - dividendTerms(quote).cash >= COMPANY_COSTS[1] || player.cash < reserve)) return cash;
    if (defer && quote.profit < 20 && quote.capital < COMPANY_COSTS[1]) return defer;
    return stock ?? options[0];
  }

  if (game.phase === 'debt') {
    const gap = debtShortfall(game);
    const liquid = options.find(({ type }) => type === 'sellStock' || type === 'sellMargin');
    if (liquid) return sellForCash(game.business.market, player.id, liquid, gap);
    const loan = options.find((option) => option.type === 'borrow' && option.max >= gap);
    if (loan && game.debt.receiver !== null) return { ...loan, amount: Math.max(loan.min, gap) };
    if (actions.some(({ type }) => ['sell', 'clearDistrict', 'mortgage'].includes(type))) return null;
    if (loan) return { ...loan, amount: Math.max(loan.min, gap) };
    const closing = options.find(({ type }) => type === 'closeCompany');
    if (closing) return closing;
    const smaller = options.find(({ type }) => type === 'borrow');
    return smaller ? { ...smaller, amount: smaller.max } : null;
  }

  if (!['roll', 'end'].includes(game.phase)) return null;
  const dueSoon = loans.filter(({ due }) => due <= game.round + 2);
  for (const option of options.filter(({ type }) => type === 'topUpMargin')) {
    const { shortfall } = marginInfo(game.business.market, player.id, option.index);
    if (shortfall && player.cash - shortfall >= reserve && shortfall <= option.max) return { ...option, amount: shortfall };
  }
  for (const loan of dueSoon) {
    const payment = options.find(({ type, index }) => type === 'repayLoan' && index === loan.site);
    if (payment && player.cash - loan.principal >= reserve) return { ...payment, amount: loan.principal };
  }
  const obligations = dueSoon.reduce((sum, loan) => sum + loan.principal + loanInterest(loan.principal), 0);
  const available = player.cash - reserve - obligations;
  const sites = options.filter(({ type }) => type === 'foundCompany')
    .sort((a, b) => BOARD[b.index].price - BOARD[a.index].price);
  const listing = available >= IPO_MIN_CAPITAL ? sites.find(({ canList }) => canList) : undefined;
  const opening = listing ?? sites[0];
  if (opening && available >= opening.cost) {
    const { demand } = game.business.market;
    const siteSector = sectorOf(opening.index);
    const sector = demand[siteSector] === Math.max(...demand) ? siteSector : demand.indexOf(Math.max(...demand));
    const companyType = listing ? 'public' : 'private';
    return { ...opening, sector, companyType };
  }
  if (!companies.length && game.deeds.some((deed) =>
    deed?.owner === player.id && !deed.mortgaged && deed.level >= COMPANY_SITE_LEVELS.private)) {
    const need = COMPANY_COSTS[0] - available;
    if (need > 0 && !loans.length) {
      const loan = options.find(({ type, max }) => type === 'borrow' && max >= need);
      if (loan) return { ...loan, amount: Math.max(loan.min, need) };
    }
  }
  for (const expansion of options.filter(({ type }) => type === 'expandCompany')) {
    const company = companyAt(game, expansion.index);
    if (!(company.lastResult?.net >= 24)) continue;
    const investmentCash = company.type === 'public' ? game.business.market.quotes[company.ticker].capital : available;
    if (investmentCash >= expansion.cost + 100) return expansion;
  }
  return marketDecision(game, player, options, available);
}
