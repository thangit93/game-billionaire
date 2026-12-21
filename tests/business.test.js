import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOARD } from '../src/board.js';
import {
  actorId, createGame, financeActions, legalActions, netWorth, play, rentAt, tradeable,
} from '../src/game.js';
import { chooseBotAction, createRuleBasedBot } from '../src/bot.js';
import { validBusiness } from '../src/business.js';
import { restoreGame } from '../src/storage.js';
import { marginInfo, orderFee } from '../src/market.js';
import { validCashBalance } from '../src/debt.js';

const newBusiness = () => createGame(4, () => 0.5, 'business');
const rng = () => 0.5;
const bot = createRuleBasedBot(() => 0);
function own(game, owner, ...sites) {
  sites.forEach((site) => { game.deeds[site] = { owner, level: 0, mortgaged: false }; });
}
function closeRound(game, random = rng) {
  return play({ ...game, current: game.players.length - 1, phase: 'end', doubles: 0 }, { type: 'end' }, random);
}

test('business is opt-in and headquarters require a clean title', () => {
  const classic = createGame(4, rng);
  own(classic, 0, 1);
  assert.ok(!legalActions(classic).some(({ business }) => business));
  const game = newBusiness();
  assert.throws(() => play(game, { type: 'foundCompany', index: 1 }), /không hợp lệ/);
  own(game, 0, 1);
  assert.equal(legalActions(game).find(({ type }) => type === 'foundCompany').cost, 250);
  const company = play(game, { type: 'foundCompany', index: 1 });
  assert.equal(company.players[0].cash, 1250);
  assert.deepEqual(company.business.companies[0], { site: 1, level: 1, openedRound: 1, visits: 0, lastResult: null });
  assert.ok(!tradeable(company, 0).includes(1));
  assert.ok(!financeActions(company, 0).some(({ type, index }) => type === 'mortgage' && index === 1));
});

test('a company settles after a full operating round and can expand or liquidate', () => {
  let game = newBusiness();
  own(game, 0, 1);
  game = play(game, { type: 'foundCompany', index: 1 });
  game = closeRound(game);
  assert.equal(game.business.companies[0].lastResult, null);
  game = play(game, { type: 'expandCompany', index: 1 });
  game.business.companies[0].visits = 2;
  const cash = game.players[0].cash;
  game = closeRound(game);
  const result = game.business.companies[0].lastResult;
  assert.equal(result.round, 2);
  assert.ok(result.net > 40);
  assert.equal(game.players[0].cash, cash + result.net);
  const sale = play(game, { type: 'closeCompany', index: 1 });
  assert.equal(sale.business.companies[0], null);
  assert.equal(sale.players[0].cash, game.players[0].cash + 215);
  assert.ok(tradeable(sale, 0).includes(1));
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
  game = play(game, { type: 'repayLoan', index: 5, amount: 20 });
  assert.equal(game.business.loans[0][0].principal, 60);
  for (let i = 0; i < 5; i++) game = closeRound(game);
  assert.equal(game.round, 6);
  assert.equal(game.players[0].cash, 1490);
  assert.deepEqual(game.business.loans[0], []);
  assert.ok(tradeable(game, 0).includes(5));
});

test('a principal shortfall can be financed before the upcoming turn resumes', () => {
  let game = newBusiness();
  own(game, 0, 5, 35);
  game = play(game, { type: 'borrow', index: 5, amount: 80 });
  game.round = 5;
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
  game.round = 5;
  game.players[0].cash = 3;
  game = closeRound(game);
  assert.deepEqual(legalActions(game), [{ type: 'deferDebt' }, { type: 'bankrupt' }]);
  game = play(game, { type: 'bankrupt' });
  assert.equal(game.players[0].out, true);
  assert.equal(game.deeds[5], null);
  assert.equal(game.auction.index, 5);
  assert.deepEqual(game.business.loans[0], []);
});

test('the bot finances a company and repays when funds permit', async () => {
  let game = newBusiness();
  own(game, 1, BOARD.length - 1);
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
  game = play(game, { type: 'sellStock', index: 0, amount: 1 });
  assert.equal(game.players[0].cash, 1377);
  assert.equal(game.business.market.holdings[0][0], 2);
  assert.throws(() => play(game, { type: 'buyStock', index: 0, amount: 1 }), /không hợp lệ/);
  game = closeRound(game, () => 0);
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
  assert.deepEqual(forced.dice, [1, 2]);
});

test('a margin deficit at forced liquidation is settled before dice are rolled', () => {
  const game = newBusiness();
  game.players[0].cash = 0;
  own(game, 0, 5);
  game.business.market.margins[0][0] = { shares: 1, debt: 80 };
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

test('business matches with 4–8 bots finish with consistent finances', async () => {
  const actionsTaken = new Set();
  for (let count = 4; count <= 8; count++) {
    let seed = 690 + count;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    let game = createGame(count, random, 'business');
    for (let step = 0; game.phase !== 'finished' && step < 10000; step++) {
      const legal = legalActions(game);
      const action = actorId(game) ? await chooseBotAction(bot, game) :
        legal.find(({ type }) => type === 'buy' || type === 'build') ?? legal[0];
      if (actorId(game)) actionsTaken.add(action.type);
      const deal = action.type === 'end' ? bot.suggestTrade(game) : null;
      game = play(deal ?? game, action, random);
      assert.ok(validBusiness(game));
      assert.ok(game.players.every((player) => validCashBalance(player, game.round) && Number.isFinite(netWorth(game, player.id))));
    }
    assert.equal(game.phase, 'finished', `The match with ${count} bots did not finish.`);
    assert.equal(game.players.filter(({ out }) => !out).length, 1);
  }
  for (const type of ['foundCompany', 'expandCompany', 'borrow', 'repayLoan', 'buyStock', 'sellStock', 'openMargin', 'sellMargin']) {
    assert.ok(actionsTaken.has(type), `Bots did not use ${type} in the simulated matches.`);
  }
});
