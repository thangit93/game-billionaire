import { BOARD, PEOPLE } from './board.js';
import { debtShortfall } from './debt.js';
import {
  SECTORS, applyMarketAction, closeMarketAccount, createMarket, markMarket, marketActions, marketNetWorth, validMarket,
} from './market.js';

export const COMPANY_COSTS = [250, 180, 280];
export const LOAN_LTV = 40;
export const LOAN_RATE = 3;
export const LOAN_TERM = 5;

export const sectorOf = (index) => SECTORS.findIndex(({ property }) => BOARD[index]?.type === property);
const nameOf = (id) => PEOPLE[id].name;
const loanLimit = (index) => Math.floor(BOARD[index].price * LOAN_LTV / 100);
export const loanInterest = (principal) => Math.ceil(principal * LOAN_RATE / 100);

export function createBusiness(seats) {
  return {
    companies: Array(seats).fill(null),
    loans: Array.from({ length: seats }, () => []),
    traffic: SECTORS.map(() => 0),
    market: createMarket(seats),
  };
}

export function titleCommitment(game, index) {
  const owner = game.deeds[index]?.owner;
  if (!game.business || owner === undefined) return '';
  if (game.business.loans[owner].some(({ site }) => site === index)) return 'Đang bảo đảm khoản vay';
  return game.business.companies[owner]?.site === index ? 'Đang là trụ sở công ty' : '';
}

function companyValue(company) {
  return company ? Math.floor(COMPANY_COSTS.slice(0, company.level).reduce((total, cost) => total + cost, 0) / 2) : 0;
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
  return companyValue(game.business.companies[id]) - principal - payable + marketNetWorth(game.business.market, id);
}

export function businessActions(game, id) {
  const business = game.business;
  const player = game.players[id];
  if (!business || !player || player.out) return [];
  const inDebt = game.phase === 'debt' && game.debt.payer === id && debtShortfall(game) > 0;
  const managing = game.current === id && ['roll', 'buy', 'end'].includes(game.phase);
  if (!inDebt && !managing) return [];

  const actions = [];
  const company = business.companies[id];
  const loans = business.loans[id];
  for (const [index, deed] of game.deeds.entries()) {
    if (deed?.owner !== id || deed.mortgaged) continue;
    if (!loans.some(({ site }) => site === index)) {
      actions.push({ type: 'borrow', index, min: 10, max: loanLimit(index) });
    }
    if (managing && !company && sectorOf(index) >= 0 && player.cash >= COMPANY_COSTS[0]) {
      actions.push({ type: 'foundCompany', index, cost: COMPANY_COSTS[0] });
    }
  }

  if (company) {
    actions.push({ type: 'closeCompany', index: company.site, proceeds: companyValue(company) });
    const cost = COMPANY_COSTS[company.level];
    if (managing && cost && player.cash >= cost) actions.push({ type: 'expandCompany', index: company.site, cost });
  }
  if (managing && player.cash > 0) {
    for (const loan of loans) actions.push({ type: 'repayLoan', index: loan.site, min: 1, max: Math.min(loan.principal, player.cash) });
  }
  return [...actions, ...marketActions(game, id, managing, inDebt)];
}

export function applyBusinessAction(game, id, option, amount, log) {
  if (option.market) {
    applyMarketAction(game, id, option, amount, log);
    return;
  }
  const { type, index, cost, proceeds } = option;
  const { companies, loans } = game.business;
  const player = game.players[id];
  const deedName = BOARD[index].name;
  switch (type) {
    case 'foundCompany':
      player.cash -= cost;
      companies[id] = { site: index, level: 1, openedRound: game.round, visits: 0, lastResult: null };
      log(`${nameOf(id)} thành lập công ty ${SECTORS[sectorOf(index)].name.toLowerCase()} tại ${deedName} với ${cost} xu.`, 'buy', id);
      break;
    case 'expandCompany':
      player.cash -= cost;
      companies[id].level++;
      log(`${nameOf(id)} mở rộng công ty tại ${deedName} lên cấp ${companies[id].level}.`, 'buy', id);
      break;
    case 'closeCompany':
      player.cash += proceeds;
      companies[id] = null;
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
  const { companies, traffic } = game.business;
  traffic[sector]++;
  const owner = game.deeds[index]?.owner;
  if (owner !== undefined && owner !== player && companies[owner]?.site === index) companies[owner].visits++;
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
    const company = companies[id];
    if (company) {
      if (company.openedRound < completedRound) {
        const result = companyProjection(company, market.quotes[sectorOf(company.site)].change * 3);
        company.lastResult = { ...result, round: completedRound };
        if (result.net >= 0) game.players[id].cash += result.net;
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
  return payments;
}

export function releaseCollateral(game, id, site) {
  game.business.loans[id] = game.business.loans[id].filter((loan) => loan.site !== site);
}

export function closeBusinessAccount(game, id) {
  if (!game.business) return [];
  const { companies, loans } = game.business;
  closeMarketAccount(game, id);
  game.players[id].cash += companyValue(companies[id]);
  companies[id] = null;
  const collateral = loans[id].map(({ site }) => site);
  loans[id] = [];
  return collateral;
}

const between = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

export function validBusiness(game) {
  const data = game.business;
  if (data == null) return true;
  const count = game.players.length;
  if (!validMarket(game) || ![data.companies, data.loans].every((list) => Array.isArray(list) && list.length === count) ||
    !Array.isArray(data.traffic) || data.traffic.length !== SECTORS.length ||
    !data.traffic.every((visits) => between(visits, 0, Number.MAX_SAFE_INTEGER))) return false;

  const holdsSite = (site, id) => between(site, 0, BOARD.length - 1) && game.deeds[site]?.owner === id &&
    !game.deeds[site].mortgaged && !game.players[id].out;
  return data.companies.every((company, id) => company === null || (
    company && holdsSite(company.site, id) && sectorOf(company.site) >= 0 &&
    between(company.level, 1, COMPANY_COSTS.length) && between(company.openedRound, 1, game.round) &&
    between(company.visits, 0, Number.MAX_SAFE_INTEGER) &&
    (company.lastResult === null || (between(company.lastResult?.round, 1, game.round) &&
      between(company.lastResult.revenue, 0, Number.MAX_SAFE_INTEGER) && between(company.lastResult.expense, 0, Number.MAX_SAFE_INTEGER) &&
      company.lastResult.net === company.lastResult.revenue - company.lastResult.expense))
  )) && data.loans.every((list, id) => Array.isArray(list) &&
    list.every((loan) => loan && holdsSite(loan.site, id) && between(loan.principal, 1, loanLimit(loan.site)) &&
      between(loan.due, 1, game.round + LOAN_TERM)) && new Set(list.map(({ site }) => site)).size === list.length);
}
