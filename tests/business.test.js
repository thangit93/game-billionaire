import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD } from '../src/board.js';
import {
  actorId, auctionBankDeed, createGame, districts, financeActions, legalActions, manage, netWorth, play, rentAt, stock,
  tradeable, tradeRestriction,
} from '../src/game.js';
import { chooseBotAction, createRuleBasedBot } from '../src/bot.js';
import { validBusiness } from '../src/business.js';
import { restoreGame } from '../src/storage.js';
import { marginInfo, orderFee } from '../src/market.js';
import { validCashBalance } from '../src/debt.js';
import { portfolioEntries } from '../src/portfolio.js';

function newBusiness() {
  const game = createGame(4, () => 0.5, 'business');
  Object.assign(game.business.market.quotes[0], { sector: 0, price: 60, history: [60] });
  return game;
}
const rng = () => 0.5;
const bot = createRuleBasedBot(() => 0);
function own(game, owner, ...sites) {
  sites.forEach((site) => { game.deeds[site] = { owner, level: 0, mortgaged: false }; });
}
function developedSite(game, owner, index, level = 1) {
  own(game, owner, index);
  game.deeds[index].level = level;
}
function closeRound(game, random = rng) {
  return play({ ...game, current: game.players.length - 1, phase: 'end', doubles: 0 }, { type: 'end' }, random);
}

test('business is opt-in and a private company first needs a house on its own land', () => {
  const classic = createGame(4, rng);
  own(classic, 0, 1);
  assert.ok(!legalActions(classic).some(({ business }) => business));
  const game = newBusiness();
  assert.throws(() => play(game, { type: 'foundCompany', index: 1 }), /không hợp lệ/);
  own(game, 0, ...districts.old);
  assert.throws(() => play(game, { type: 'foundCompany', index: 1 }), /không hợp lệ/);
  const built = manage(game, 0, { type: 'build', index: 1 });
  assert.equal(legalActions(built).find(({ type }) => type === 'foundCompany').cost, 250);
  const company = play(built, { type: 'foundCompany', index: 1 });
  assert.equal(company.players[0].cash, built.players[0].cash - 250);
  assert.deepEqual(company.business.companies[0], [{ site: 1, type: 'private', sector: 0, level: 1, openedRound: 1, visits: 0, lastResult: null }]);
  assert.ok(!tradeable(company, 0).includes(1));
  assert.equal(tradeRestriction(company, 1), 'Đang là trụ sở công ty');
  assert.ok(!financeActions(company, 0).some(({ type, index }) => type === 'mortgage' && index === 1));
});

test('a company settles after a full operating round and can expand or liquidate', () => {
  let game = newBusiness();
  developedSite(game, 0, 1);
  game = play(game, { type: 'foundCompany', index: 1 });
  game = closeRound(game);
  assert.equal(game.business.companies[0][0].lastResult, null);
  game = play(game, { type: 'expandCompany', index: 1 });
  game.business.companies[0][0].visits = 2;
  const cash = game.players[0].cash;
  game = closeRound(game);
  const result = game.business.companies[0][0].lastResult;
  assert.equal(result.round, 2);
  assert.ok(result.net > 40);
  assert.equal(game.players[0].cash, cash + result.net);
  const sale = play(game, { type: 'closeCompany', index: 1 });
  assert.deepEqual(sale.business.companies[0], []);
  assert.equal(sale.players[0].cash, game.players[0].cash + 215);
  assert.equal(tradeRestriction(sale, 1), 'Đang có công trình');
  assert.ok(tradeable(manage(sale, 0, { type: 'sell', index: 1 }), 0).includes(1));
});

test('loans preserve rent, block duplicate collateral and add interest and maturity invoice', () => {
  const initial = newBusiness();
  own(initial, 0, 5);
  assert.throws(() => play(initial, { type: 'borrow', index: 5, amount: 81 }), /không hợp lệ/);
  let game = play(initial, { type: 'borrow', index: 5, amount: 80 });
  assert.equal(game.players[0].cash, 1580);
  assert.equal(netWorth(game, 0), netWorth(initial, 0));
  assert.equal(rentAt(game, 5), 25);
  assert.ok(!legalActions(game).some(({ type, index }) => type === 'borrow' && index === 5));
  assert.ok(!financeActions(game, 0).some(({ type, index }) => type === 'mortgage' && index === 5));
  assert.ok(!tradeable(game, 0).includes(5));
  assert.equal(tradeRestriction(game, 5), 'Đang bảo đảm khoản vay');
  game = play(game, { type: 'repayLoan', index: 5, amount: 20 });
  assert.equal(game.business.loans[0][0].principal, 60);
  for (let i = 0; i < 5; i++) game = closeRound(game);
  assert.equal(game.round, 6);
  assert.equal(game.players[0].cash, 1490);
  assert.deepEqual(game.business.loans[0], []);
  assert.ok(tradeable(game, 0).includes(5));
  assert.equal(tradeRestriction(game, 5), '');
});

test('a principal shortfall can be financed before the upcoming turn resumes', () => {
  let game = newBusiness();
  own(game, 0, 5, 35);
  game = play(game, { type: 'borrow', index: 5, amount: 80 });
  for (let i = 0; i < 4; i++) game = closeRound(game);
  game.players[0].cash = 3;
  game = closeRound(game);
  assert.equal(game.phase, 'debt');
  assert.equal(game.debt.amount, 80);
  assert.equal(game.debt.loanSite, 5);
  assert.equal(game.players[0].cash, 0);

  const originalStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify(game) };
  try {
    assert.deepEqual(restoreGame(), game);
  } finally {
    if (originalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalStorage;
  }
  game = play(game, { type: 'borrow', index: 35, amount: 80 });
  game = play(game, { type: 'pay' });
  assert.equal(game.phase, 'roll');
  assert.equal(game.current, 0);
  assert.deepEqual(game.business.loans[0], [{ site: 35, principal: 80, due: 11 }]);
});

test('bankruptcy returns lender collateral to the bank auction', () => {
  let game = newBusiness();
  own(game, 0, 5);
  game = play(game, { type: 'borrow', index: 5, amount: 80 });
  for (let i = 0; i < 4; i++) game = closeRound(game);
  game.players[0].cash = 3;
  game = closeRound(game);
  assert.deepEqual(legalActions(game), [{ type: 'deferDebt' }, { type: 'surrenderCollateral', index: 5 }, { type: 'bankrupt' }]);
  game = play(game, { type: 'bankrupt' });
  assert.equal(game.players[0].out, true);
  assert.equal(game.deeds[5], null);
  assert.equal(game.auction.index, 5);
  assert.deepEqual(game.business.loans[0], []);
});

test('a recovered property retains its house through an unsold auction and the next sale', () => {
  let game = newBusiness();
  own(game, 0, ...districts.old);
  game = manage(game, 0, { type: 'build', index: 1 });
  game = play(game, { type: 'borrow', index: 1, amount: 32 });
  for (let i = 0; i < 4; i++) game = closeRound(game);
  game.players[0].cash = 1;
  game = closeRound(game);
  assert.equal(game.phase, 'debt');
  const inventory = stock(game);
  game = play(game, { type: 'surrenderCollateral', index: 1 });
  assert.equal(game.auction.index, 1);
  assert.equal(game.deeds[1], null);
  assert.equal(game.bankDeeds[1], 1);
  assert.deepEqual(stock(game), inventory);
  assert.deepEqual(game.business.loans[0], []);
  while (game.phase === 'auction') game = play(game, { type: 'withdraw' });
  assert.equal(game.bankDeeds[1], 1);

  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify(game) };
  try {
    assert.deepEqual(restoreGame(), game);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
  game = play({ ...game, phase: 'end' }, { type: 'end' });
  game = auctionBankDeed(game, 1, 1);
  game = play(game, { type: 'bid', index: 1, amount: 10 });
  while (game.phase === 'auction') game = play(game, { type: 'withdraw' });
  assert.equal(game.phase, 'roll');
  assert.deepEqual(game.deeds[1], { owner: 1, level: 1, mortgaged: false });
  assert.equal(game.bankDeeds[1], undefined);
  assert.equal(rentAt(game, 1), BOARD[1].rents[1]);
  assert.deepEqual(stock(game), inventory);
  assert.ok(financeActions(game, 1).some(({ type, index }) => type === 'sell' && index === 1));
  assert.ok(!tradeable(game, 1).includes(1));
});

test('the bot finances a company and repays when funds permit', async () => {
  let game = newBusiness();
  developedSite(game, 1, BOARD.length - 1);
  game.current = 1;
  game.players[1].cash = 280;
  let action = await chooseBotAction(bot, game);
  assert.equal(action.type, 'borrow');
  game = play(game, action);
  action = await chooseBotAction(bot, game);
  assert.equal(action.type, 'foundCompany');
  game = play(game, action);
  game.players[1].cash = 1000;
  game.round = 4;
  assert.equal((await chooseBotAction(bot, game)).type, 'repayLoan');
});

test('stock orders share the published price, charge fees and reset at a fresh turn', () => {
  let game = newBusiness();
  game = play(game, { type: 'buyStock', index: 0, amount: 3 });
  assert.equal(game.players[0].cash, 1318);
  assert.equal(netWorth(game, 0), 1498);
  assert.equal(game.business.market.quotes[0].price, 60);
  assert.equal(game.business.market.quotes[0].available, 497);
  game = play(game, { type: 'sellStock', index: 0, amount: 1 });
  assert.equal(game.players[0].cash, 1377);
  assert.equal(game.business.market.holdings[0][0], 2);
  assert.equal(game.business.market.quotes[0].available, 498);
  assert.throws(() => play(game, { type: 'buyStock', index: 0, amount: 1 }), /không hợp lệ/);
  let calls = 0;
  game = closeRound(game, () => calls++ ? 0.5 : 0);
  assert.equal(game.business.market.quotes[0].price, 65);
  assert.equal(netWorth(game, 0), 1507);
  assert.equal(game.business.market.orders, 0);
});

test('a downturn creates a margin warning and rolling sells just enough to cure it', () => {
  let game = play(newBusiness(), { type: 'openMargin', index: 0, amount: 8 });
  assert.equal(game.players[0].cash, 1255);
  assert.deepEqual(game.business.market.margins[0][0], { shares: 8, debt: 240 });
  assert.equal(netWorth(game, 0), 1495);
  for (let i = 0; i < 3; i++) game = closeRound(game, () => 0.2);
  const short = marginInfo(game.business.market, 0, 0);
  assert.ok(short.shortfall > 0 && short.ratio < 35);
  assert.ok(!legalActions(game).some(({ type }) => type === 'openMargin'));
  const toppedUp = play(game, { type: 'topUpMargin', index: 0, amount: short.shortfall });
  assert.equal(marginInfo(toppedUp.business.market, 0, 0).shortfall, 0);
  const price = game.business.market.quotes[0].price;
  const forced = play(game, { type: 'roll' }, (() => { const values = [0, 0.3]; return () => values.shift(); })());
  const position = marginInfo(forced.business.market, 0, 0);
  assert.ok(position.ratio >= 35 && position.shares < 8);
  const sold = short.shares - position.shares;
  const oneLess = (sold - 1) * price;
  assert.ok((short.debt - oneLess + orderFee(oneLess)) * 100 > (short.shares - sold + 1) * price * 65);
  assert.equal(forced.business.market.quotes[0].available, game.business.market.quotes[0].available + sold);
  assert.deepEqual(forced.dice, [1, 2]);
});

test('a margin deficit at forced liquidation is settled before dice are rolled', () => {
  const game = newBusiness();
  game.players[0].cash = 0;
  own(game, 0, 5);
  game.business.market.margins[0][0] = { shares: 1, debt: 80 };
  game.business.market.quotes[0].available--;
  const forced = play(game, { type: 'roll' }, () => assert.fail('Dice roll before deficit is settled'));
  assert.equal(forced.phase, 'debt');
  assert.equal(forced.debt.amount, 21);
  assert.equal(netWorth(forced, 0), 179);
  assert.deepEqual(forced.dice, [0, 0]);
  assert.equal(forced.business.market.margins[0][0], null);
  const financed = play(forced, { type: 'borrow', index: 5, amount: 21 });
  assert.equal(play(financed, { type: 'pay' }).phase, 'roll');
});

test('the bot buys stocks, uses margin with a public positive signal, and responds to a call', async () => {
  const game = newBusiness();
  game.current = 1;
  const stock = await chooseBotAction(bot, game);
  assert.equal(stock.type, 'buyStock');
  assert.ok(stock.amount > 0);
  const upbeat = closeRound(game, () => 0);
  upbeat.current = 4;
  const leveraged = await chooseBotAction(bot, upbeat);
  assert.equal(leveraged.type, 'openMargin');
  const invested = play(upbeat, leveraged);
  invested.business.market.quotes[leveraged.index].price = 35;
  assert.equal((await chooseBotAction(bot, invested)).type, 'topUpMargin');
});

test('business matches with 4–8 bots preserve finances and select a single winner on bankruptcy', async () => {
  const actionsTaken = new Set();
  let completedMatches = 0;
  for (let count = 4; count <= 8; count++) {
    let seed = 690 + count;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    let game = createGame(count, random, 'business');
    for (let step = 0; game.phase !== 'finished' && step < 10000; step++) {
      const legal = legalActions(game);
      assert.ok(legal.length, `No legal action at round ${game.round}, phase ${game.phase}`);
      const action = actorId(game) ? await chooseBotAction(bot, game) :
        legal.find(({ type }) => type === 'buy' || type === 'build') ?? legal[0];
      if (actorId(game)) actionsTaken.add(action.type);
      const deal = action.type === 'end' ? bot.suggestTrade(game) : null;
      game = play(deal ?? game, action, random);
      assert.ok(validBusiness(game));
      assert.ok(game.players.every((player) => validCashBalance(player, game.round) && Number.isFinite(netWorth(game, player.id))));
    }
    const survivors = game.players.filter(({ out }) => !out).length;
    if (game.phase === 'finished') {
      assert.equal(survivors, 1);
      completedMatches++;
    } else {
      // A valid duel may keep running while both players still cover rent.
      assert.ok(survivors > 1);
    }
  }
  assert.ok(completedMatches > 0, 'The simulations should exercise the end of a business match.');
  for (const type of ['foundCompany', 'expandCompany', 'borrow', 'repayLoan', 'buyStock', 'sellStock', 'openMargin', 'sellMargin']) {
    assert.ok(actionsTaken.has(type), `Bots did not use ${type} in the simulated matches.`);
  }
});

test('the market opens with ten companies and 100 shares per player in each warehouse', () => {
  const first = createGame(4, () => 0.1, 'business');
  const second = createGame(4, () => 0.9, 'business');
  const { quotes } = first.business.market;
  assert.equal(quotes.length, 10);
  assert.equal(new Set(quotes.map(({ symbol }) => symbol)).size, 10);
  assert.notDeepEqual(quotes.map(({ sector }) => sector), second.business.market.quotes.map(({ sector }) => sector));
  for (let seats = 5; seats <= 9; seats++) {
    const { market } = createGame(seats - 1, rng, 'business').business;
    assert.ok(market.quotes.every(({ issued, available }) => issued === 100 * seats && available === issued));
    assert.ok(market.holdings.every((row) => row.every((quantity) => quantity === 0)));
  }
  const next = closeRound(first, () => 0.1);
  assert.ok(next.business.market.quotes.every((quote, index) =>
    quote.history.length === 2 && quote.price !== quotes[index].price));
});

const publicFormation = { type: 'foundCompany', index: 1, companyType: 'public', sector: 2 };
const ticker = 10;

function listedGame() {
  const game = newBusiness();
  developedSite(game, 0, 1, 3);
  return play(game, publicFormation);
}

function sellAndEndTurn(game, amount) {
  const sold = play(game, { type: 'sellStock', index: ticker, amount });
  return play({ ...sold, phase: 'end' }, { type: 'end' }, rng);
}

test('listing requires house level three and 1000 xu, with an independent choice of sector', () => {
  const game = newBusiness();
  developedSite(game, 0, 1, 1);
  const privateGame = play(game, { ...publicFormation, companyType: 'private', sector: 1 });
  assert.equal(privateGame.business.companies[0][0].sector, 1);
  assert.equal(privateGame.business.market.quotes.length, 10);
  assert.throws(() => play(game, publicFormation), /không hợp lệ/);
  game.deeds[1].level = 2;
  assert.throws(() => play(game, publicFormation), /không hợp lệ/);
  game.deeds[1].level = 3;
  for (const choice of [{ sector: 3 }, { shares: 99 }, { issuePrice: 9 }, { shares: 101, issuePrice: 15 }]) {
    assert.throws(() => play(game, { ...publicFormation, ...choice }), /không hợp lệ/);
  }
  game.players[0].cash = 999;
  assert.throws(() => play(game, publicFormation), /không hợp lệ/);
  game.players[0].cash = 1000;
  const listed = play(game, publicFormation);
  const quote = listed.business.market.quotes[ticker];
  assert.equal(listed.players[0].cash, 0);
  assert.equal(listed.business.companies[0][0].sector, 2);
  assert.equal(quote.price, 10);
  assert.equal(quote.capital, 1000);
  assert.equal(quote.issued, 100);
  assert.equal(quote.available, 0);
  assert.equal(listed.business.market.holdings[0][ticker], 100);
  assert.equal(netWorth(listed, 0), netWorth(game, 0));
  assert.ok(!legalActions(listed).some(({ type, index }) => type === 'buyStock' && index === ticker));
  assert.ok(validBusiness(listed));
  for (const level of [4, 5]) {
    game.deeds[1].level = level;
    assert.equal(play(game, publicFormation).business.companies[0][0].type, 'public');
  }
});

test('several private companies operate independently alongside a single public company', () => {
  let game = newBusiness();
  developedSite(game, 0, 1);
  developedSite(game, 0, 2);
  developedSite(game, 0, 4, 3);
  developedSite(game, 0, 7, 3);
  game.players[0].cash = 2800;
  game = play(game, { type: 'foundCompany', index: 1 });
  game = play(game, { type: 'foundCompany', index: 2 });
  assert.throws(() => play(game, { type: 'foundCompany', index: 1 }), /không hợp lệ/);
  game = play(game, { ...publicFormation, index: 4 });
  assert.throws(() => play(game, { ...publicFormation, index: 7 }), /không hợp lệ/);
  game = play(game, { type: 'foundCompany', index: 7 });
  assert.deepEqual(game.business.companies[0].map(({ site, type }) => [site, type]),
    [[1, 'private'], [2, 'private'], [4, 'public'], [7, 'private']]);
  assert.ok([1, 2, 4, 7].every((index) => !tradeable(game, 0).includes(index)));
  game = play(game, { type: 'expandCompany', index: 2 });
  assert.deepEqual(game.business.companies[0].map(({ level }) => level), [1, 2, 1, 1]);
  game = closeRound(closeRound(game));
  assert.ok(game.business.companies[0].every(({ lastResult }) => lastResult.round === 2));
  game = play(game, { type: 'closeCompany', index: 2 });
  assert.deepEqual(game.business.companies[0].map(({ site }) => site), [1, 4, 7]);
  assert.equal(tradeRestriction(game, 2), 'Đang có công trình');
  assert.ok(validBusiness(game));
});

test('cash and margin buyers can only purchase shares in the exchange warehouse', () => {
  const listed = listedGame();
  const beforeSale = play({ ...listed, phase: 'end' }, { type: 'end' }, rng);
  for (const type of ['buyStock', 'openMargin']) {
    assert.ok(!legalActions(beforeSale).some((action) => action.type === type && action.index === ticker));
    assert.throws(() => play(beforeSale, { type, index: ticker, amount: 1 }), /không hợp lệ/);
  }
  const game = sellAndEndTurn(listed, 35);
  assert.equal(game.business.market.quotes[ticker].available, 35);
  assert.equal(game.players[0].cash - listed.players[0].cash, 346);
  for (const type of ['buyStock', 'openMargin']) {
    assert.equal(legalActions(game).find((action) => action.type === type && action.index === ticker).max, 35);
    assert.throws(() => play(game, { type, index: ticker, amount: 36 }), /không hợp lệ/);
  }
  const bought = play(game, { type: 'buyStock', index: ticker, amount: 25 });
  assert.equal(legalActions(bought).find(({ type, index }) => type === 'openMargin' && index === ticker).max, 10);
  const financed = play(bought, { type: 'openMargin', index: ticker, amount: 10 });
  const { market } = financed.business;
  assert.equal(market.holdings[0][ticker], 65);
  assert.equal(market.holdings[1][ticker], 25);
  assert.equal(market.margins[1][ticker].shares, 10);
  assert.equal(market.quotes[ticker].available, 0);
  assert.equal(market.quotes[ticker].issued, 100);
  assert.equal(market.quotes[ticker].capital, 1000);
  assert.equal(financed.players[0].cash, game.players[0].cash);
  const [founder] = portfolioEntries(market, 0);
  assert.equal(founder.averageCost, 10);
  assert.equal(founder.profit, 0);
  const [buyer] = portfolioEntries(market, 1);
  assert.equal(buyer.shares, 35);
  assert.equal(buyer.pledged, 10);
  assert.equal(buyer.averageCost, 354 / 35);
  assert.ok(validBusiness(financed));
});

test('a founder with no shares receives no dividends until buying back before a later close', () => {
  let game = sellAndEndTurn(listedGame(), 100);
  game = play(game, { type: 'buyStock', index: ticker, amount: 20 });
  for (let i = 0; i < 3; i++) game = closeRound(game);
  assert.equal(game.phase, 'dividend');
  assert.equal(actorId(game), 0);
  const quote = game.business.market.quotes[ticker];
  quote.profit = 100;
  const cash = play(game, { type: 'dividendCash', index: ticker });
  assert.equal(cash.players[0].cash, game.players[0].cash);
  assert.equal(cash.players[1].cash - game.players[1].cash, 20);
  const stock = play(game, { type: 'dividendStock', index: ticker });
  assert.equal(stock.business.market.holdings[0][ticker], 0);
  assert.equal(stock.business.market.quotes[ticker].available, 88);
  assert.deepEqual(portfolioEntries(stock.business.market, 0), []);

  game = play(cash, { type: 'buyStock', index: ticker, amount: 10 });
  assert.equal(game.business.market.quotes[ticker].available, 70);
  assert.equal(portfolioEntries(game.business.market, 0)[0].cashDividends, 0);
  for (let i = 0; i < 3; i++) game = closeRound(game);
  game.business.market.quotes[ticker].profit = 100;
  const paid = play(game, { type: 'dividendCash', index: ticker });
  assert.equal(paid.players[0].cash - game.players[0].cash, 10);
  assert.equal(portfolioEntries(paid.business.market, 0)[0].cashDividends, 10);
  assert.ok(validBusiness(paid));
});

test('cash and stock dividends settle every three rounds before the next turn', () => {
  let game = sellAndEndTurn(listedGame(), 50);
  game = play(game, { type: 'buyStock', index: ticker, amount: 25 });
  game = play(game, { type: 'openMargin', index: ticker, amount: 10 });
  for (let i = 0; i < 2; i++) {
    game = closeRound(game);
    assert.equal(game.phase, 'roll');
  }
  game = closeRound(game);
  assert.equal(game.round, 4);
  assert.equal(game.phase, 'dividend');
  assert.equal(actorId(game), 0);
  const { market } = game.business;
  const quote = market.quotes[ticker];
  quote.profit = 100;
  const capital = quote.capital;
  const cash = play(game, { type: 'dividendCash', index: ticker });
  assert.equal(cash.business.market.quotes[ticker].capital, capital - 100);
  assert.equal(cash.players[0].cash - game.players[0].cash, 50);
  assert.equal(cash.players[1].cash - game.players[1].cash, 35);
  assert.equal(cash.phase, 'roll');
  assert.equal(cash.business.market.quotes[ticker].nextDividend, 7);
  assert.equal(portfolioEntries(cash.business.market, 0)[0].cashDividends, 50);
  assert.equal(portfolioEntries(cash.business.market, 1)[0].cashDividends, 35);
  const sold = play(cash, { type: 'sellStock', index: ticker, amount: 50 });
  const [soldPosition] = portfolioEntries(sold.business.market, 0);
  assert.equal(soldPosition.shares, 0);
  assert.equal(soldPosition.averageCost, null);
  assert.equal(soldPosition.cashDividends, 50);
  assert.ok(validBusiness(sold));
  assert.ok(cash.business.market.quotes.slice(0, 10).every(({ lastDividend }) => lastDividend.type === 'dividendCash'));

  const stock = play(game, { type: 'dividendStock', index: ticker });
  const after = stock.business.market.quotes[ticker];
  assert.equal(after.capital, capital);
  assert.ok(after.price < quote.price && after.issued > quote.issued);
  assert.ok(Math.abs(after.price * after.issued - quote.price * quote.issued) < 1e-9);
  assert.ok(stock.business.market.holdings[0][ticker] > market.holdings[0][ticker]);
  assert.ok(stock.business.market.margins[1][ticker].shares > market.margins[1][ticker].shares);
  const [buyerStock] = portfolioEntries(stock.business.market, 1);
  assert.equal(buyerStock.stockDividends, buyerStock.shares - 35);
  assert.equal(buyerStock.cashDividends, 0);
  assert.equal(buyerStock.averageCost, 354 / buyerStock.shares);
  assert.ok(validBusiness(stock));
  assert.ok(stock.players.every(({ cash }) => Number.isInteger(cash)));
});

test('dividend deferral is limited to one period, accrues 10%, and restores mid-decision', () => {
  let game = listedGame();
  for (let i = 0; i < 3; i++) game = closeRound(game);
  game.business.market.quotes[ticker].profit = 200;
  game = play(game, { type: 'deferDividend', index: ticker });
  assert.equal(game.business.market.quotes[ticker].arrears, 220);
  assert.equal(game.business.market.quotes[ticker].stockArrears, 22);
  for (let i = 0; i < 3; i++) game = closeRound(game);
  const quote = game.business.market.quotes[ticker];
  quote.profit = 80;
  assert.equal(game.round, 7);
  assert.equal(game.phase, 'dividend');
  assert.throws(() => play(game, { type: 'deferDividend', index: ticker }), /không hợp lệ/);
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify(game) };
  try {
    assert.deepEqual(restoreGame(), game);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
  const settled = play(game, { type: 'dividendCash', index: ticker });
  assert.equal(settled.business.market.quotes[ticker].capital, quote.capital - 300);
  assert.equal(settled.business.market.quotes[ticker].arrears, 0);
  assert.equal(settled.business.market.quotes[ticker].stockArrears, 0);
  assert.equal(settled.business.market.quotes[ticker].nextDividend, 10);

  quote.capital = 0;
  assert.deepEqual(legalActions(game).map(({ type }) => type), ['dividendStock']);
  assert.equal(play(game, { type: 'dividendStock', index: ticker }).phase, 'roll');
});

test('a bot founds a public company and chooses a dividend outside its board turn', async () => {
  let game = newBusiness();
  developedSite(game, 1, 37, 2);
  game.current = 1;
  const privateOpening = await chooseBotAction(bot, game);
  assert.equal(privateOpening.companyType, 'private');
  developedSite(game, 1, 1, 3);
  const opening = await chooseBotAction(bot, game);
  assert.equal(opening.companyType, 'public');
  assert.equal(opening.index, 1);
  game = play(game, opening);
  for (let i = 0; i < 3; i++) game = closeRound(game);
  assert.equal(game.current, 0);
  assert.equal(actorId(game), 1);
  const choice = await chooseBotAction(bot, game);
  assert.equal(choice.type, 'dividendCash');
  assert.equal(play(game, choice).phase, 'roll');
});

test('legacy business saves keep the original quotes, holdings, margin, cash and private headquarters', () => {
  let game = newBusiness();
  own(game, 0, 5);
  game.business.companies[0].push({ site: 5, type: 'private', sector: 1, level: 1, openedRound: 1, visits: 0, lastResult: null });
  game.players[0].cash -= 250;
  game = play(game, { type: 'buyStock', index: 0, amount: 2 });
  game = play(game, { type: 'openMargin', index: 1, amount: 3 });
  const savedWorth = netWorth(game, 0);
  const { market } = game.business;
  market.quotes = market.quotes.slice(0, 3).map(({ price, history, change }) => ({ price, history, change }));
  market.holdings = market.holdings.map((row) => row.slice(0, 3));
  market.margins = market.margins.map((row) => row.slice(0, 3));
  delete market.demand;
  delete market.portfolio;
  game.business.companies = game.business.companies.map(([company]) => company ?? null);
  delete game.business.companies[0].type;
  delete game.business.companies[0].sector;

  const previous = globalThis.localStorage;
  let encoded = JSON.stringify(game);
  globalThis.localStorage = { getItem: () => encoded, setItem: (_, serialized) => { encoded = serialized; } };
  try {
    const restored = restoreGame();
    assert.deepEqual(restoreGame(), restored);
    assert.equal(restored.business.companies[0][0].type, 'private');
    assert.equal(restored.business.companies[0][0].sector, 1);
    assert.equal(restored.business.market.quotes.length, 10);
    assert.equal(restored.business.market.quotes[0].symbol, 'BL');
    assert.equal(restored.business.market.holdings[0][0], 2);
    assert.deepEqual(restored.business.market.margins[0][1], market.margins[0][1]);
    assert.equal(netWorth(restored, 0), savedWorth);
    assert.ok(validBusiness(restored));
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});

test('portfolio uses fee-inclusive weighted cost across cash and margin and reduces it on sales', () => {
  let game = play(newBusiness(), { type: 'buyStock', index: 0, amount: 2 });
  Object.assign(game.business.market.quotes[0], { price: 90, history: [90] });
  game = play(game, { type: 'openMargin', index: 0, amount: 3 });
  const view = () => portfolioEntries(game.business.market, 0)[0];
  const cost = 122 + 273;
  assert.equal(view().shares, 5);
  assert.equal(view().pledged, 3);
  assert.equal(view().averageCost, cost / 5);
  assert.equal(view().profit, 5 * 90 - cost);

  game = play(game, { type: 'topUpMargin', index: 0, amount: 135 });
  assert.equal(view().pledged, 0);
  assert.equal(view().averageCost, cost / 5);
  game = closeRound(game);
  game = play(game, { type: 'sellStock', index: 0, amount: 2 });
  assert.equal(view().shares, 3);
  assert.equal(view().averageCost, cost / 5);
  assert.equal(view().profit, 3 * (view().price - 79));
  assert.ok(validBusiness(game));
});

test('a forced margin sale reduces the weighted cost and the number of pledged shares', () => {
  let game = play(newBusiness(), { type: 'openMargin', index: 0, amount: 8 });
  for (let i = 0; i < 3; i++) game = closeRound(game, () => 0.2);
  const before = portfolioEntries(game.business.market, 0)[0];
  const dice = [0, 0.3];
  const afterRoll = play(game, { type: 'roll' }, () => dice.shift());
  const after = portfolioEntries(afterRoll.business.market, 0)[0];
  assert.ok(after.pledged < before.pledged);
  assert.equal(after.shares, after.pledged);
  assert.equal(after.averageCost, before.averageCost);
  assert.ok(validBusiness(afterRoll));
});

test('an existing business save preserves open positions without inventing old cost or payouts', () => {
  let game = play(newBusiness(), { type: 'buyStock', index: 0, amount: 2 });
  delete game.business.market.portfolio;
  const previous = globalThis.localStorage;
  let encoded = JSON.stringify(game);
  globalThis.localStorage = { getItem: () => encoded, setItem: (_, serialized) => { encoded = serialized; } };
  try {
    game = restoreGame();
    assert.deepEqual(restoreGame(), game);
    const [old] = portfolioEntries(game.business.market, 0);
    assert.equal(old.shares, 2);
    assert.equal(old.averageCost, null);
    assert.equal(old.profit, null);
    assert.equal(game.business.market.portfolioSince, 1);
    game = play(game, { type: 'sellStock', index: 0, amount: 2 });
    game = closeRound(game);
    game = play(game, { type: 'buyStock', index: 0, amount: 1 });
    const [reopened] = portfolioEntries(game.business.market, 0);
    assert.equal(reopened.averageCost, reopened.price + orderFee(reopened.price));
    assert.ok(validBusiness(game));
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});

test('an existing listed company is migrated with its ticker and portfolio', () => {
  const game = listedGame();
  const saved = structuredClone(game);
  saved.business.companies = saved.business.companies.map(([company]) => company ?? null);
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify(saved) };
  try {
    assert.deepEqual(restoreGame(), game);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});

test('round-one saves upgrade the starting supply without refilling shares already bought or listed by players', () => {
  const game = listedGame();
  game.current = 1;
  const expected = play(game, { type: 'buyStock', index: 0, amount: 9 });
  const old = structuredClone(expected);
  const oldQuotes = old.business.market.quotes.slice(0, ticker);
  for (const quote of oldQuotes) {
    quote.issued -= 400;
    quote.available -= 400;
    quote.capital -= 400 * quote.price;
    quote.dividendOpeningCapital -= 400 * quote.price;
  }
  const previous = globalThis.localStorage;
  let encoded = JSON.stringify(old);
  globalThis.localStorage = { getItem: () => encoded, setItem: (_, serialized) => { encoded = serialized; } };
  try {
    const restored = restoreGame();
    assert.deepEqual(restored, expected);
    assert.equal(restored.business.market.quotes[0].available, 491);
    assert.equal(restored.business.market.quotes[ticker].available, 0);
    assert.deepEqual(JSON.parse(encoded), restored);
    assert.deepEqual(restoreGame(), restored);

    const ongoing = { ...old, round: 2 };
    encoded = JSON.stringify(ongoing);
    assert.deepEqual(restoreGame(), ongoing);
  } finally {
    if (previous === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = previous;
  }
});

test('a 1:1 stock dividend doubles a founder position and halves its price', () => {
  let game = listedGame();
  for (let i = 0; i < 3; i++) game = closeRound(game);
  assert.equal(game.phase, 'dividend');
  const quote = game.business.market.quotes[ticker];
  Object.assign(quote, { price: 10, history: [10], profit: 1000, capital: 2000 });

  const settled = play(game, { type: 'dividendStock', index: ticker });
  const entry = portfolioEntries(settled.business.market, 0)[0];
  assert.equal(entry.shares, 200);
  assert.equal(entry.stockDividends, 100);
  assert.equal(entry.price, 5);
  assert.equal(entry.shares * entry.price, 1000);
});

test('a 10% return on 1000 xu pays ten shares per hundred or 100 xu in cash', () => {
  let game = listedGame();
  for (let i = 0; i < 3; i++) game = closeRound(game);
  const quote = game.business.market.quotes[ticker];
  Object.assign(quote, { price: 10, history: [10], profit: 100, capital: 1100 });

  const stock = play(game, { type: 'dividendStock', index: ticker });
  const entry = portfolioEntries(stock.business.market, 0)[0];
  assert.equal(entry.shares, 110);
  assert.equal(entry.stockDividends, 10);
  assert.ok(Math.abs(entry.shares * entry.price - 1000) < 1e-9);

  const cash = play(game, { type: 'dividendCash', index: ticker });
  assert.equal(cash.players[0].cash - game.players[0].cash, 100);
  assert.equal(cash.business.market.quotes[ticker].capital, 1000);
  assert.equal(portfolioEntries(cash.business.market, 0)[0].cashDividends, 100);
});

test('stock dividends follow the period return and prorate the whole shares', () => {
  let game = sellAndEndTurn(listedGame(), 10);
  game = play(game, { type: 'buyStock', index: ticker, amount: 10 });
  for (let i = 0; i < 3; i++) game = closeRound(game);
  const quote = game.business.market.quotes[ticker];
  Object.assign(quote, { price: 10, history: [10], profit: 200, capital: 2200, dividendOpeningCapital: 2000, change: 7 });

  const stock = play(game, { type: 'dividendStock', index: ticker });
  assert.equal(portfolioEntries(stock.business.market, 0)[0].shares, 99);
  assert.equal(portfolioEntries(stock.business.market, 1)[0].shares, 11);
  assert.equal(stock.business.market.quotes[ticker].change, 7);
  assert.equal(stock.business.market.quotes[ticker].capital, 2200);
  assert.ok(validBusiness(stock));

  const cash = play(game, { type: 'dividendCash', index: ticker });
  assert.equal(cash.players[0].cash - game.players[0].cash, 180);
  assert.equal(cash.players[1].cash - game.players[1].cash, 20);
  assert.equal(cash.business.market.quotes[ticker].capital, 2000);
});

test('a loss does not issue shares or take money from company capital', () => {
  let game = listedGame();
  for (let i = 0; i < 2; i++) game = closeRound(game);
  game.business.market.quotes[ticker].profit = -1000;
  const cash = game.players[0].cash;

  game = closeRound(game);
  const quote = game.business.market.quotes[ticker];
  assert.equal(game.phase, 'roll');
  assert.equal(quote.nextDividend, 7);
  assert.deepEqual(quote.lastDividend, { type: 'skipDividend', round: 4, amount: 0, issued: 0 });
  assert.equal(game.business.market.holdings[0][ticker], 100);
  assert.equal(game.players[0].cash, cash);
  assert.ok(validBusiness(game));
});

test('cash dividends are available to cover an overdraft due at the same round close', () => {
  let game = sellAndEndTurn(listedGame(), 50);
  game = play(game, { type: 'buyStock', index: ticker, amount: 50 });
  for (let i = 0; i < 2; i++) game = closeRound(game);
  game.players[1].cash = -25;
  game.players[1].overdraftUntil = 4;
  game.business.market.quotes[ticker].profit = 100;

  const due = closeRound(game);
  assert.equal(due.phase, 'dividend');
  const paid = play(due, { type: 'dividendCash', index: ticker });
  assert.equal(paid.phase, 'roll');
  assert.ok(paid.players[1].cash > 0);
  assert.equal(paid.players[1].overdraftUntil, undefined);
  assert.equal(paid.players[1].out, false);
});
