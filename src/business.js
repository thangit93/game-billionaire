import { BOARD, PEOPLE } from './board.js';
import { debtShortfall } from './debt.js';
import {
  INITIAL_SHARES, IPO_MAX_PRICE, IPO_MAX_SHARES, IPO_MIN_PRICE, MARKET_LISTING_COUNT, SECTORS, applyMarketAction, closeMarketAccount,
  createMarket, listCompany, markMarket, marketActions, marketNetWorth, migrateMarket, validMarket,
} from './market.js';
import { dividendActions, payDividend } from './dividends.js';
import { migratePortfolio } from './portfolio.js';

export const COMPANY_COSTS = [250, 180, 280];
export const LOAN_LTV = 40;
export const LOAN_RATE = 3;
export const LOAN_TERM = 5;

export const sectorOf = (index) => SECTORS.findIndex(({ property }) => BOARD[index]?.type === property);
const nameOf = (id) => PEOPLE[id].name;
const loanLimit = (index) => Math.floor(BOARD[index].price * LOAN_LTV / 100);
export const loanInterest = (principal) => Math.ceil(principal * LOAN_RATE / 100);

export const COMPANY_TYPES = { private: 'TNHH', public: 'Cổ phần' };
export const COMPANY_SITE_LEVELS = { private: 1, public: 3 };
export const IPO_MIN_CAPITAL = INITIAL_SHARES * IPO_MIN_PRICE;

export function createBusiness(seats, random) {
  return {
    companies: Array.from({ length: seats }, () => []),
    loans: Array.from({ length: seats }, () => []),
    traffic: SECTORS.map(() => 0),
    market: createMarket(seats, random),
  };
}

export function companyAt(game, index) {
  const owner = game.deeds[index]?.owner;
  return game.business?.companies[owner]?.find(({ site }) => site === index);
}

export function titleCommitment(game, index) {
  const owner = game.deeds[index]?.owner;
  if (!game.business || owner === undefined) return '';
  if (game.business.loans[owner].some(({ site }) => site === index)) return 'Đang bảo đảm khoản vay';
  return companyAt(game, index) ? 'Đang là trụ sở công ty' : '';
}

function companyValue(company) {
  return company?.type === 'private' ? Math.floor(COMPANY_COSTS.slice(0, company.level).reduce((total, cost) => total + cost, 0) / 2) : 0;
}

export function companyProjection(company, demand = 0) {
  const revenue = Math.floor((52 + 22 * (company.level - 1) +
    Math.min(company.visits, 6) * (14 + 4 * (company.level - 1))) * (100 + demand) / 100);
  const expense = 32 + 12 * (company.level - 1);
  return { revenue, expense, net: revenue - expense };
}

export function businessDebt(game, id) {
  const { loans, market } = game.business;
  const principal = loans[id].reduce((sum, loan) => sum + loan.principal, 0);
  const margin = market.margins[id].reduce((sum, position) => sum + (position?.debt ?? 0), 0);
  const payable = game.debt?.payer === id && game.debt.loanSite === undefined && !game.debt.overdraft ? game.debt.amount : 0;
  const overdraft = Math.max(0, -game.players[id].cash);
  return { principal, margin, payable, overdraft };
}

export function businessWorth(game, id) {
  if (!game.business) return 0;
  const { principal, payable } = businessDebt(game, id);
  const companies = game.business.companies[id].reduce((total, company) => total + companyValue(company), 0);
  return companies - principal - payable + marketNetWorth(game.business.market, id);
}

export function businessActions(game, id) {
  const business = game.business;
  const player = game.players[id];
  if (!business || !player || player.out) return [];
  if (game.phase === 'dividend') return dividendActions(game, id);
  const inDebt = game.phase === 'debt' && game.debt.payer === id && debtShortfall(game) > 0;
  const managing = game.current === id && ['roll', 'buy', 'end'].includes(game.phase);
  if (!inDebt && !managing) return [];

  const actions = [];
  const companies = business.companies[id];
  const canOpenPublic = !companies.some(({ type }) => type === 'public');
  const loans = business.loans[id];
  for (const [index, deed] of game.deeds.entries()) {
    if (deed?.owner !== id || deed.mortgaged) continue;
    if (!loans.some(({ site }) => site === index)) {
      actions.push({ type: 'borrow', index, min: 10, max: loanLimit(index) });
    }
    if (managing && BOARD[index].district && deed.level >= COMPANY_SITE_LEVELS.private &&
      !companyAt(game, index) && player.cash >= COMPANY_COSTS[0]) {
      const canList = canOpenPublic && deed.level >= COMPANY_SITE_LEVELS.public;
      actions.push({ type: 'foundCompany', index, cost: COMPANY_COSTS[0], capitalLimit: player.cash, canList });
    }
  }

  for (const company of companies) {
    if (company.type === 'private') actions.push({ type: 'closeCompany', index: company.site, proceeds: companyValue(company) });
    const cost = COMPANY_COSTS[company.level];
    const funds = company.type === 'public' ? business.market.quotes[company.ticker].capital : player.cash;
    if (managing && cost && funds >= cost) actions.push({ type: 'expandCompany', index: company.site, cost });
  }
  if (managing && player.cash > 0) {
    for (const loan of loans) actions.push({ type: 'repayLoan', index: loan.site, min: 1, max: Math.min(loan.principal, player.cash) });
  }
  return [...actions, ...marketActions(game, id, managing, inDebt)];
}

export function companyFormation(option, action) {
  const { companyType = 'private', sector = sectorOf(option.index), shares = INITIAL_SHARES, issuePrice = IPO_MIN_PRICE } = action;
  if (!Object.hasOwn(COMPANY_TYPES, companyType) || !between(sector, 0, SECTORS.length - 1)) return null;
  if (companyType === 'private') return { type: companyType, sector, capital: option.cost };
  if (!option.canList || !between(shares, INITIAL_SHARES, IPO_MAX_SHARES) || !between(issuePrice, IPO_MIN_PRICE, IPO_MAX_PRICE) ||
    shares * issuePrice > option.capitalLimit) return null;
  return { type: companyType, sector, shares, issuePrice, capital: shares * issuePrice };
}

export function applyBusinessAction(game, id, option, action, log) {
  const { amount } = action;
  if (game.phase === 'dividend') {
    payDividend(game, option.index, option.type, log);
    delete game.dividend;
    game.phase = 'end';
    return;
  }
  if (option.market) {
    applyMarketAction(game, id, option, amount, log);
    return;
  }
  const { type, index, cost, proceeds } = option;
  const { companies, loans } = game.business;
  const player = game.players[id];
  const deedName = BOARD[index].name;
  switch (type) {
    case 'foundCompany': {
      const formation = companyFormation(option, action);
      const { type, sector, shares, issuePrice, capital } = formation;
      player.cash -= capital;
      const company = { site: index, type, sector, level: 1, openedRound: game.round, visits: 0, lastResult: null };
      if (type === 'public') {
        company.ticker = listCompany(game.business.market, id, `${nameOf(id)} ${SECTORS[sector].name}`, sector, shares, issuePrice, game.round);
      }
      companies[id].push(company);
      const listing = company.ticker === undefined ? '' :
        ` Mã ${game.business.market.quotes[company.ticker].symbol}, phát hành ${shares} cổ phiếu giá ${issuePrice} xu/cổ.`;
      log(`${nameOf(id)} thành lập Công ty ${COMPANY_TYPES[type]} tại ${deedName} với ${capital} xu.${listing}`, 'buy', id);
      break;
    }
    case 'expandCompany': {
      const company = companyAt(game, index);
      if (company.type === 'public') game.business.market.quotes[company.ticker].capital -= cost;
      else player.cash -= cost;
      company.level++;
      log(`${nameOf(id)} mở rộng công ty tại ${deedName} lên cấp ${company.level}.`, 'buy', id);
      break;
    }
    case 'closeCompany':
      player.cash += proceeds;
      companies[id] = companies[id].filter(({ site }) => site !== index);
      log(`${nameOf(id)} thanh lý công ty tại ${deedName}, thu ${proceeds} xu.`, 'money', id);
      break;
    case 'borrow':
      player.cash += amount;
      loans[id].push({ site: index, principal: amount, due: game.round + LOAN_TERM });
      log(`${nameOf(id)} vay ${amount} xu, dùng ${deedName} làm tài sản bảo đảm.`, 'money', id);
      break;
    case 'repayLoan': {
      const loan = loans[id].find(({ site }) => site === index);
      player.cash -= amount;
      loan.principal -= amount;
      if (!loan.principal) releaseCollateral(game, id, index);
      log(`${nameOf(id)} trả ${amount} xu tiền gốc khoản vay tại ${deedName}.`, 'money', id);
      break;
    }
  }
}

export function recordBusinessVisit(game, player, index) {
  const sector = sectorOf(index);
  if (!game.business || sector < 0) return;
  game.business.traffic[sector]++;
  const owner = game.deeds[index]?.owner;
  const company = companyAt(game, index);
  if (company && owner !== player) company.visits++;
}

const invoice = (id, amount, reason, loanSite) => ({
  type: 'payment', payer: id, receiver: null, amount, reason, ...(loanSite === undefined ? {} : { loanSite }),
});

export function closeBusinessRound(game, random, log) {
  const { companies, loans, traffic, market } = game.business;
  const payments = [];
  const completedRound = game.round - 1;
  markMarket(game, random, traffic, log);
  for (const { id, out } of game.players) {
    if (out) continue;
    for (const company of companies[id]) {
      if (company.openedRound < completedRound) {
        const result = companyProjection(company, market.demand[company.sector] * 3);
        company.lastResult = { ...result, round: completedRound };
        if (company.type === 'public') {
          const quote = market.quotes[company.ticker];
          quote.capital = Math.max(0, quote.capital + result.net);
          quote.profit += result.net;
        } else if (result.net >= 0) game.players[id].cash += result.net;
        else payments.push(invoice(id, -result.net, 'bù lỗ vận hành công ty'));
        log(`${nameOf(id)} chốt sổ công ty ${result.net >= 0 ? '+' : '−'}${Math.abs(result.net)} xu ở vòng ${completedRound}.`, 'money', id);
      }
      company.visits = 0;
    }
    for (const loan of loans[id]) {
      const site = BOARD[loan.site].name;
      payments.push(invoice(id, loanInterest(loan.principal), `trả lãi khoản vay tại ${site}`));
      if (loan.due <= game.round) {
        payments.push(invoice(id, loan.principal, `trả gốc khoản vay đến hạn tại ${site}`, loan.site));
      }
    }
  }
  traffic.fill(0);
  const dividends = [];
  for (const [ticker, quote] of market.quotes.entries()) {
    if (quote.owner === null) {
      const profit = Math.max(0, 30 + market.demand[quote.sector] * 2);
      quote.capital += profit;
      quote.profit += profit;
    }
    if (quote.nextDividend === game.round) dividends.push({ type: 'dividend', ticker });
  }
  return { dividends, payments };
}

export function releaseCollateral(game, id, site) {
  game.business.loans[id] = game.business.loans[id].filter((loan) => loan.site !== site);
}

export function closeBusinessAccount(game, id) {
  if (!game.business) return [];
  const { companies, loans } = game.business;
  closeMarketAccount(game, id);
  for (const company of companies[id]) game.players[id].cash += companyValue(company);
  companies[id] = [];
  const collateral = loans[id].map(({ site }) => site);
  loans[id] = [];
  return collateral;
}

const between = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function validBusiness(game) {
  const data = game.business;
  if (data == null) return true;
  const count = game.players.length;
  if (![data.companies, data.loans].every((list) => Array.isArray(list) && list.length === count && list.every(Array.isArray)) ||
    !validMarket(game) ||
    !Array.isArray(data.traffic) || data.traffic.length !== SECTORS.length ||
    !data.traffic.every((visits) => between(visits, 0, Number.MAX_SAFE_INTEGER))) return false;

  const holdsSite = (site, id) => between(site, 0, BOARD.length - 1) && game.deeds[site]?.owner === id &&
    !game.deeds[site].mortgaged && !game.players[id].out;
  return data.companies.every((list, id) => list.every((company) => (
    company && holdsSite(company.site, id) && sectorOf(company.site) >= 0 &&
    between(company.sector, 0, SECTORS.length - 1) && (company.type === 'private' ? company.ticker === undefined :
      company.type === 'public' && between(company.ticker, MARKET_LISTING_COUNT, data.market.quotes.length - 1) &&
        data.market.quotes[company.ticker].owner === id && data.market.quotes[company.ticker].sector === company.sector) &&
    between(company.level, 1, COMPANY_COSTS.length) && between(company.openedRound, 1, game.round) &&
    between(company.visits, 0, Number.MAX_SAFE_INTEGER) &&
    (company.lastResult === null || (between(company.lastResult?.round, 1, game.round) &&
      between(company.lastResult.revenue, 0, Number.MAX_SAFE_INTEGER) && between(company.lastResult.expense, 0, Number.MAX_SAFE_INTEGER) &&
      company.lastResult.net === company.lastResult.revenue - company.lastResult.expense))
  )) && new Set(list.map(({ site }) => site)).size === list.length &&
    list.filter(({ type }) => type === 'public').length <= 1) &&
    data.loans.every((list, id) => list.every((loan) => loan && holdsSite(loan.site, id) && between(loan.principal, 1, loanLimit(loan.site)) &&
      between(loan.due, 1, game.round + LOAN_TERM)) && new Set(list.map(({ site }) => site)).size === list.length);
}


export function migrateBusiness(game) {
  const data = game?.business;
  if (!data || !Array.isArray(game.players) || !Array.isArray(data.companies)) return false;
  const seats = game.players.length;
  const legacyMarket = migrateMarket(data.market, seats, game.round);
  if (legacyMarket) data.market = legacyMarket;
  const legacyCompanies = data.companies.every((company) =>
    company === null || (typeof company === 'object' && !Array.isArray(company)));
  if (legacyCompanies) {
    data.companies = data.companies.map((company) => company === null ? [] :
      [legacyMarket ? { ...company, type: 'private', sector: sectorOf(company.site) } : company]);
  }
  if (!data.market) return false;
  if (legacyMarket || !Object.hasOwn(data.market, 'portfolio')) return migratePortfolio(data.market, seats, game.round);
  return legacyCompanies;
}
