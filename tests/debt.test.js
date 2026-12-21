import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, legalActions, manage, netWorth, play, trade } from '../src/game.js';
import { debtShortfall } from '../src/debt.js';
import { businessDebt } from '../src/business.js';
import { chooseBotAction, createRuleBasedBot } from '../src/bot.js';
import { restoreGame } from '../src/storage.js';

const random = () => 0.5;
const make = (mode = 'classic') => createGame(4, random, mode);
const deed = (owner) => ({ owner, level: 0, mortgaged: false });
const dice = (a, b) => {
  const rolls = [(a - 0.5) / 6, (b - 0.5) / 6];
  return () => rolls.shift();
};
const nextRound = (game) =>
  play({ ...game, current: game.players.length - 1, phase: 'end', doubles: 0 }, { type: 'end' }, random);

function rentDebt({ cash = 5, payer = 0, receiver = 1 } = {}) {
  const game = make();
  game.current = payer;
  game.deeds[5] = deed(receiver);
  game.players[payer].cash = cash;
  return play(game, { type: 'roll' }, dice(2, 3));
}

function taxOverdraft(...assets) {
  const game = make();
  for (const asset of assets) game.deeds[asset] = deed(0);
  game.players[0].cash = 130;
  const invoice = play(game, { type: 'roll' }, dice(2, 4));
  return play(invoice, { type: 'deferDebt' });
}

test('an overdraft covers a rent shortage, pays the creditor, and uses one three-round deadline', () => {
  let game = play(rentDebt(), { type: 'deferDebt' });
  assert.equal(game.players[0].cash, -20);
  assert.equal(game.players[0].overdraftUntil, 4);
  assert.equal(game.players[1].cash, 1525);
  assert.equal(game.phase, 'end');

  game = nextRound(game);
  game.players[0].position = 0;
  const nextBill = play(game, { type: 'roll' }, dice(2, 3));
  assert.equal(debtShortfall(nextBill), 45);
  game = play(nextBill, { type: 'deferDebt' });
  assert.equal(game.players[0].cash, -45);
  assert.equal(game.players[0].overdraftUntil, 4);
  assert.equal(game.players[1].cash, 1550);

  game = nextRound(game);
  game.players[0].position = 39;
  game = play(game, { type: 'roll' }, dice(1, 2));
  assert.equal(game.players[0].cash, 155);
  assert.equal(game.players[0].overdraftUntil, undefined);
});

test('a player without financing goes bankrupt automatically when the overdraft reaches its deadline', () => {
  let game = play(rentDebt(), { type: 'deferDebt' });
  for (const round of [2, 3]) {
    game = nextRound(game);
    assert.equal(game.round, round);
    assert.equal(game.players[0].cash, -20);
    assert.equal(game.players[0].out, false);
  }
  game = nextRound(game);
  assert.equal(game.round, 4);
  assert.equal(game.players[0].out, true);
  assert.equal(game.players[0].cash, 0);
  assert.equal(game.players[0].overdraftUntil, undefined);
  assert.equal(game.current, 1);
  assert.equal(game.phase, 'roll');
});

test('at maturity partial funding reduces the deficit and full funding resumes play without a second debit', () => {
  let game = taxOverdraft(1, 2);
  for (let i = 0; i < 3; i++) game = nextRound(game);
  assert.equal(game.debt.overdraft, true);
  assert.equal(debtShortfall(game), 70);
  assert.ok(!legalActions(game).some(({ type }) => type === 'deferDebt'));

  game = manage(game, 0, { type: 'mortgage', index: 1 });
  assert.equal(debtShortfall(game), 30);
  assert.equal(game.players[0].cash, -30);
  game = play(game, { type: 'mortgage', index: 2 });
  assert.equal(game.players[0].cash, 20);
  assert.equal(game.players[0].overdraftUntil, undefined);
  assert.equal(game.phase, 'roll');
  assert.equal(game.current, 0);
});

test('insufficient liquidation at maturity still causes bankruptcy and a bank auction', () => {
  let game = taxOverdraft(1);
  for (let i = 0; i < 3; i++) game = nextRound(game);
  game = play(game, { type: 'mortgage', index: 1 });
  assert.equal(game.players[0].out, true);
  assert.equal(game.auction.index, 1);
  assert.equal(game.deeds[1], null);
});

test('players with negative cash can trade an asset for cash without offering nonexistent funds', () => {
  let game = taxOverdraft(1);
  const tradeOffer = {
    from: 0, to: 1,
    give: { cash: 0, assets: [1], cards: [] },
    take: { cash: 95, assets: [], cards: [] },
  };
  assert.throws(() => trade(game, { ...tradeOffer, give: { ...tradeOffer.give, cash: 1 } }), /không hợp lệ/);
  game = trade(game, tradeOffer);
  assert.equal(game.players[0].cash, 25);
  assert.equal(game.players[0].overdraftUntil, undefined);
  assert.equal(game.deeds[1].owner, 1);
});

test('signed cash blocks stock purchases and margin enforcement never spends an already negative balance', () => {
  const game = make('business');
  game.players[0].cash = -20;
  game.players[0].overdraftUntil = 4;
  assert.ok(!legalActions(game).some(({ type }) => ['buyStock', 'openMargin', 'topUpMargin'].includes(type)));

  game.business.market.margins[0][0] = { shares: 1, debt: 80 };
  Object.assign(game.business.market.quotes[0], { price: 60, history: [60], available: 99 });
  const deficit = play(game, { type: 'roll' }, () => assert.fail('Pending margin settlement must precede dice'));
  assert.equal(deficit.debt.amount, 21);
  assert.equal(deficit.players[0].cash, -20);
  const deferred = play(deficit, { type: 'deferDebt' });
  assert.equal(deferred.players[0].cash, -41);
  assert.equal(deferred.players[0].overdraftUntil, 4);
  assert.equal(deferred.phase, 'roll');
});

test('a saved maturity restores the negative balance and does not count the overdraft twice', () => {
  let game = make('business');
  game.players[0].cash = -42;
  game.players[0].overdraftUntil = 4;
  game.deeds[1] = deed(0);
  for (let i = 0; i < 3; i++) game = nextRound(game);
  assert.equal(game.debt.overdraft, true);
  assert.equal(netWorth(game, 0), 38);
  assert.equal(businessDebt(game, 0).overdraft, 42);
  assert.equal(businessDebt(game, 0).payable, 0);
  const original = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => JSON.stringify(game) };
  try {
    assert.deepEqual(restoreGame(), game);
  } finally {
    if (original === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = original;
  }
});

test('a bot uses deferral when it has no other way to pay a bill', async () => {
  const game = rentDebt({ payer: 1, receiver: 0 });
  const bot = createRuleBasedBot(() => 0);
  assert.deepEqual(await chooseBotAction(bot, game), { type: 'deferDebt' });
});

test('a leading bid reserves cash so spending during bidding cannot create untracked debt', () => {
  const game = make();
  game.players[0].cash = 80;
  game.deeds[1] = { ...deed(0), mortgaged: true };
  const auction = play(game, { type: 'roll' }, dice(1, 3));
  let leading = play(auction, { type: 'bid', index: 4, amount: 45 });
  assert.throws(() => manage(leading, 0, { type: 'redeem', index: 1 }), /không hợp lệ/);
  for (let i = 1; i < game.players.length; i++) leading = play(leading, { type: 'withdraw' });
  assert.equal(leading.deeds[4].owner, 0);
  assert.equal(leading.players[0].cash, 35);
  assert.equal(leading.players[0].overdraftUntil, undefined);
});
