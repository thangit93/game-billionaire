import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BOARD, DECKS, JAIL, BANK_HOUSES, BANK_HOTELS } from '../src/board.js';
import {
  actorId, createGame, districts, financeActions, legalActions, manage, play, rentAt, standings, stock, trade, tradeRestriction,
} from '../src/game.js';
import { chooseBotAction, createRuleBasedBot } from '../src/bot.js';
import { BOT_FEATURE_COUNT, createModelBot } from '../src/bot-model.js';
import { compileEngine } from '../src/risk.js';
import { restoreGame } from '../src/storage.js';
import { validCashBalance } from '../src/debt.js';

const { projectedRisk: kernel, scoreActions } = await compileEngine(await readFile(new URL('../assets/risk.wasm', import.meta.url)));
const bot = createRuleBasedBot(kernel);
const dice = (first, second) => {
  const values = [(first - 0.5) / 6, (second - 0.5) / 6];
  return () => values.shift();
};
function setup(count = 4) {
  const game = createGame(count, () => 0.5);
  assert.equal(game.current, 0);
  return game;
}
function own(game, id, indexes, levels = []) {
  for (const [i, index] of indexes.entries()) game.deeds[index] = { owner: id, level: levels[i] ?? 0, mortgaged: false };
}

test('classic-sized original map and all five bot counts', () => {
  assert.equal(BOARD.length, 40);
  for (const [type, count] of [['property', 22], ['station', 4], ['utility', 2], ['chance', 3], ['fund', 3]]) {
    assert.equal(BOARD.filter((tile) => tile.type === type).length, count);
  }
  for (let count = 4; count <= 8; count++) {
    const game = setup(count);
    assert.equal(game.players.length, count + 1);
    assert.ok(game.players.every((p) => p.cash === 1500 && p.position === 0));
    assert.equal(game.decks.chance.length, 16);
    assert.equal(game.decks.fund.length, 16);
  }
  assert.throws(() => createGame(3), RangeError);
  assert.throws(() => createGame(9), RangeError);
});

test('choosing not to buy opens an auction with the landing player still eligible', () => {
  const start = setup();
  const landing = play(start, { type: 'roll' }, dice(1, 3));
  assert.equal(landing.players[0].position, 4);
  const auction = play(landing, { type: 'pass' });
  assert.equal(auction.phase, 'auction');
  assert.equal(actorId(auction), 0);
  assert.throws(() => play(auction, { type: 'bid', index: 4, amount: 9 }), /không hợp lệ/);
  let game = play(auction, { type: 'bid', index: 4, amount: 25 });
  for (let id = 1; id < 5; id++) {
    assert.equal(actorId(game), id);
    game = play(game, { type: 'withdraw' });
  }
  assert.equal(game.phase, 'end');
  assert.equal(game.current, 0);
  assert.equal(game.deeds[4].owner, 0);
  assert.equal(game.players[0].cash, 1475);
});

test('an unaffordable deed goes straight to auction', () => {
  const game = setup();
  game.players[0].cash = 5;
  const auction = play(game, { type: 'roll' }, dice(1, 3));
  assert.equal(auction.phase, 'auction');
  assert.equal(auction.auction.index, 4);
  assert.equal(actorId(auction), 1);
});

test('all four house levels build evenly and a hotel returns four houses', () => {
  let game = setup();
  const set = districts.old;
  own(game, 0, set);
  game.players[0].cash = 5000;
  assert.equal(rentAt(game, set[0]), BOARD[set[0]].rent * 2);
  for (let level = 1; level <= 4; level++) {
    for (const index of set) {
      game = manage(game, 0, { type: 'build', index });
      assert.equal(game.deeds[index].level, level);
      assert.equal(rentAt(game, index), BOARD[index].rents[level]);
    }
  }
  assert.equal(stock(game).houses, BANK_HOUSES - 12);
  game = manage(game, 0, { type: 'build', index: set[0] });
  assert.equal(game.deeds[set[0]].level, 5);
  assert.equal(stock(game).houses, BANK_HOUSES - 8);
  assert.equal(stock(game).hotels, BANK_HOTELS - 1);
  assert.throws(() => manage(game, 0, { type: 'sell', index: set[1] }), /không hợp lệ/);
  assert.throws(() => manage(game, 0, { type: 'mortgage', index: set[1] }), /không hợp lệ/);
  game = manage(game, 0, { type: 'sell', index: set[0] });
  assert.equal(game.deeds[set[0]].level, 4);
  assert.equal(stock(game).houses, BANK_HOUSES - 12);
  assert.equal(stock(game).hotels, BANK_HOTELS);
  assert.equal(game.players[0].cash, 5000 - 650 + 25);
});

test('a second house, hotel, or mortgage is rejected until its group qualifies', () => {
  const game = setup();
  own(game, 0, districts.old, [1, 0, 0]);
  assert.throws(() => manage(game, 0, { type: 'build', index: 1 }), /không hợp lệ/);
  own(game, 0, districts.old, [4, 4, 3]);
  assert.throws(() => manage(game, 0, { type: 'build', index: 1 }), /không hợp lệ/);
  own(game, 0, districts.old);
  const mortgaged = manage(game, 0, { type: 'mortgage', index: 1 });
  assert.equal(rentAt(mortgaged, 1), 0);
  assert.equal(rentAt(mortgaged, 2), 2 * BOARD[2].rent);
  assert.throws(() => manage(mortgaged, 0, { type: 'build', index: 2 }), /không hợp lệ/);
  assert.equal(manage(mortgaged, 0, { type: 'redeem', index: 1 }).players[0].cash, 1496);
});

test('the final house is auctioned when two players wish to buy it', () => {
  const game = setup();
  own(game, 0, districts.old);
  own(game, 1, districts.river);
  own(game, 2, districts.market, [4, 4, 4]);
  own(game, 2, districts.garden, [4, 4, 4]);
  own(game, 3, districts.coastal, [3, 2, 2]);
  game.players[3].cash = 0;
  assert.equal(stock(game).houses, 1);
  let auction = manage(game, 0, { type: 'build', index: 1 });
  assert.equal(actorId(auction), 1);
  auction = play(auction, { type: 'joinBuilding', index: 7 });
  auction = play(auction, { type: 'bid', index: 1, amount: 10 });
  auction = play(auction, { type: 'bid', index: 9, amount: 11 });
  const sold = play(auction, { type: 'withdraw' });
  assert.equal(sold.phase, 'roll');
  assert.equal(sold.deeds[9].level, 1);
  assert.equal(sold.players[1].cash, 1489);
  assert.equal(stock(sold).houses, 0);
});

test('station and utility rent depend on ownership, dice, and mortgages', () => {
  const game = setup();
  own(game, 1, [5, 15, 25, 35, 13, 28]);
  assert.equal(rentAt(game, 5), 200);
  assert.equal(rentAt(game, 5, 6, true), 400);
  assert.equal(rentAt(game, 13, 8), 80);
  game.deeds[28] = null;
  assert.equal(rentAt(game, 13, 8), 32);
  assert.equal(rentAt(game, 13, 8, true), 80);
  game.deeds[5].mortgaged = true;
  assert.equal(rentAt(game, 5), 0);
  assert.equal(rentAt(game, 15), 200);
});

test('passing start gives salary and the park does not award money', () => {
  const game = setup();
  game.players[0].position = 17;
  const rested = play(game, { type: 'roll' }, dice(1, 2));
  assert.equal(rested.players[0].position, 20);
  assert.equal(rested.players[0].cash, 1500);
  game.players[0].position = 39;
  const crossed = play(game, { type: 'roll' }, dice(1, 2));
  assert.equal(crossed.players[0].position, 2);
  assert.equal(crossed.players[0].cash, 1700);
});

test('the optional motion timeline preserves card moves in order and sends jailed tokens directly', () => {
  const game = setup();
  game.players[0].position = 33;
  game.decks.chance = [DECKS.chance.findIndex((card) => card.back)];
  game.decks.fund = [DECKS.fund.findIndex((card) => card.amount === 200)];
  const timeline = [];
  const returned = play(game, { type: 'roll' }, dice(1, 2), timeline);
  assert.deepEqual(timeline, [
    { type: 'dice', player: 0, values: [1, 2] },
    { type: 'walk', player: 0, from: 33, distance: 3 },
    { type: 'walk', player: 0, from: 36, distance: -3 },
  ]);
  assert.deepEqual(returned, play(game, { type: 'roll' }, dice(1, 2)));

  game.players[0].position = 25;
  const jailedTimeline = [];
  const jailed = play(game, { type: 'roll' }, dice(2, 3), jailedTimeline);
  assert.equal(jailed.players[0].position, JAIL);
  assert.deepEqual(jailedTimeline.slice(1), [
    { type: 'walk', player: 0, from: 25, distance: 5 },
    { type: 'transfer', player: 0, from: 30, to: JAIL },
  ]);
});

test('movement waiting on jail debt is emitted only after payment', () => {
  const game = setup();
  own(game, 0, [1]);
  game.players[0] = { ...game.players[0], cash: 15, position: JAIL, jailed: true, jailTurns: 2 };
  const timeline = [];
  const debt = play(game, { type: 'roll' }, dice(1, 2), timeline);
  assert.equal(debt.phase, 'debt');
  assert.deepEqual(timeline, [{ type: 'dice', player: 0, values: [1, 2] }]);
  const funded = play(debt, { type: 'mortgage', index: 1 });
  const resumed = [];
  const settled = play(funded, { type: 'pay' }, Math.random, resumed);
  assert.deepEqual(resumed, [{ type: 'walk', player: 0, from: JAIL, distance: 3 }]);
  assert.equal(settled.players[0].position, 13);
});

test('three consecutive pairs send the token to jail without moving on the third roll', () => {
  let game = setup();
  own(game, 0, [2, 4]);
  for (let i = 0; i < 3; i++) {
    game = play(game, { type: 'roll' }, dice(1, 1));
    if (i < 2) game = play(game, { type: 'end' });
  }
  assert.equal(game.players[0].position, JAIL);
  assert.equal(game.players[0].jailed, true);
  assert.equal(game.doubles, 0);
});

test('jail permits three tries, exact movement on the last roll, and cards return to their own deck', () => {
  const game = setup();
  game.players[0].position = JAIL;
  game.players[0].jailed = true;
  assert.equal(play(game, { type: 'bail' }).players[0].cash, 1450);
  const missed = play(game, { type: 'roll' }, dice(1, 2));
  assert.equal(missed.players[0].jailTurns, 1);
  assert.equal(missed.players[0].jailed, true);
  const pair = play(game, { type: 'roll' }, dice(1, 1));
  assert.equal(pair.players[0].position, 12);
  assert.equal(pair.doubles, 0);
  game.players[0].jailTurns = 2;
  const last = play(game, { type: 'roll' }, dice(1, 2));
  assert.equal(last.players[0].position, 13);
  assert.equal(last.players[0].cash, 1450);
  assert.equal(last.players[0].jailed, false);

  const getOut = DECKS.chance.findIndex((card) => card.release);
  game.players[0].cards = ['chance'];
  game.decks.chance = game.decks.chance.filter((index) => index !== getOut);
  const released = play(game, { type: 'release' });
  assert.equal(released.decks.chance.at(-1), getOut);
  assert.equal(released.players[0].cash, 1500);
  assert.deepEqual(released.players[0].cards, []);
});

test('debts can be financed before payment or force transfer to the creditor', () => {
  const game = setup();
  own(game, 1, [5]);
  own(game, 0, [1]);
  game.players[0].cash = 5;
  const debt = play(game, { type: 'roll' }, dice(2, 3));
  assert.equal(debt.phase, 'debt');
  const mortgaged = play(debt, { type: 'mortgage', index: 1 });
  const paid = play(mortgaged, { type: 'pay' });
  assert.equal(paid.players[0].cash, 20);
  assert.equal(paid.players[1].cash, 1525);

  game.deeds[1].mortgaged = true;
  const insolvent = play(game, { type: 'roll' }, dice(2, 3));
  const bankrupt = play(insolvent, { type: 'bankrupt' });
  assert.equal(bankrupt.deeds[1], null);
  assert.equal(bankrupt.bankDeeds[1], 0);
  assert.equal(bankrupt.auction.index, 1);
  assert.equal(bankrupt.players[0].out, true);
  assert.equal(bankrupt.players[1].cash, 1505);
  assert.equal(actorId(bankrupt), 1);
});

test('bank debt auctions remaining deeds and last survivor wins without a round limit', () => {
  const game = setup();
  own(game, 0, [1]);
  game.deeds[1].mortgaged = true;
  game.players[0].cash = 5;
  const debt = play(game, { type: 'roll' }, dice(2, 4));
  const auction = play(debt, { type: 'bankrupt' });
  assert.equal(auction.phase, 'auction');
  assert.equal(auction.deeds[1], null);
  assert.equal(auction.auction.index, 1);
  game.players.slice(2).forEach((p) => { p.out = true; });
  const won = play(play(game, { type: 'roll' }, dice(2, 4)), { type: 'bankrupt' });
  assert.equal(won.phase, 'finished');
  assert.equal(standings(won)[0].id, 1);
});

test('trading transfers cash and property atomically and rejects improved color sets', () => {
  const game = setup();
  own(game, 1, [1]);
  own(game, 0, [5]);
  const give = { assets: [5], cash: 20, cards: [] };
  const take = { assets: [1], cash: 0, cards: [] };
  const proposal = { from: 0, to: 1, give, take };
  const moved = trade(game, proposal);
  assert.equal(moved.deeds[1].owner, 0);
  assert.equal(moved.deeds[5].owner, 1);
  assert.equal(moved.players[0].cash, 1480);
  assert.equal(moved.players[1].cash, 1520);
  game.deeds[1].mortgaged = true;
  assert.match(tradeRestriction(game, 1), /thế chấp/);
  assert.throws(() => trade(game, proposal), /không hợp lệ/);
  own(game, 1, districts.old, [1, 0, 0]);
  assert.equal(tradeRestriction(game, 1), 'Đang có công trình');
  assert.equal(tradeRestriction(game, 2), 'Bộ màu còn công trình');
  assert.throws(() => trade(game, proposal), /không hợp lệ/);
  assert.throws(() => trade(game, { ...proposal, take: { ...take, assets: [2] } }), /không hợp lệ/);
});

test('bots offer to buy the player’s last plot in a color set before pursuing other properties', () => {
  const game = setup();
  own(game, 1, [2, 4, 23]);
  own(game, 0, [1, 24]);
  game.current = 1;
  game.phase = 'end';

  const offer = bot.suggestPlayerPurchase(game);
  assert.equal(offer.from, 1);
  assert.equal(offer.to, 0);
  assert.deepEqual(offer.take.assets, [1]);
  assert.ok(offer.give.cash > BOARD[1].price);
  assert.equal(game.deeds[1].owner, 0);
  assert.equal(game.players[0].cash, 1500);
  assert.equal(bot.suggestTrade(game), null);
  const accepted = trade(game, offer);
  assert.equal(accepted.deeds[1].owner, 1);
  assert.equal(accepted.players[0].cash, 1500 + offer.give.cash);
  assert.equal(accepted.players[1].cash, 1500 - offer.give.cash);

  game.deeds[1].mortgaged = true;
  assert.notEqual(bot.suggestPlayerPurchase(game)?.take.assets[0], 1);
  assert.throws(() => trade(game, offer), /không hợp lệ/);
  game.players[1].cash = 100;
  assert.equal(bot.suggestPlayerPurchase(game), null);
});

test('a bot seller asks a premium when a deal completes the buyer’s color set', () => {
  const game = setup();
  own(game, 1, [1]);
  const proposal = { from: 0, to: 1, give: { assets: [], cash: 110, cards: [] }, take: { assets: [1], cash: 0, cards: [] } };
  assert.equal(bot.acceptTrade({ before: game, after: trade(game, proposal), id: 1 }), true);
  own(game, 0, [2, 4]);
  assert.equal(bot.acceptTrade({ before: game, after: trade(game, proposal), id: 1 }), false);
  const premium = { ...proposal, give: { ...proposal.give, cash: 200 } };
  assert.equal(bot.acceptTrade({ before: game, after: trade(game, premium), id: 1 }), true);
});

test('WebAssembly matches an independent enumeration of projected exposure on 40 spaces', () => {
  const rents = BOARD.map((_, index) => index % 3 === 0 ? index * 7 : 0);
  const outcomes = Array.from({ length: 36 }, (_, index) => 2 + index % 6 + Math.floor(index / 6));
  let expected = 0;
  for (const a of outcomes) {
    expected += rents[a] / 36;
    for (const b of outcomes) {
      expected += 0.75 * rents[(a + b) % 40] / 1296;
      for (const c of outcomes) expected += 0.5 * rents[(a + b + c) % 40] / 46656;
    }
  }
  assert.ok(Math.abs(kernel(rents) - expected) < 1e-8);
  assert.equal(kernel(Array(BOARD.length).fill(80)), 180);
});

test('the WebAssembly bot scores 32-feature actions as an independent batch', () => {
  const neutral = Array(BOT_FEATURE_COUNT).fill(0);
  const purchase = [...neutral];
  purchase[0] = 1;
  purchase[9] = 0.6;
  const [a, b] = scoreActions([neutral, purchase]);
  assert.ok(Number.isFinite(a) && Number.isFinite(b));
  assert.notEqual(a, b);
  assert.deepEqual(Array.from(scoreActions([purchase, neutral])), [b, a]);
  assert.equal(scoreActions([[1]]), null);
  assert.equal(scoreActions([[...neutral.slice(1), NaN]]), null);
  assert.equal(kernel(Array(BOARD.length).fill(80)), 180);
});

test('the model can change a property decision and preserves the rules fallback', async () => {
  const game = setup();
  game.current = 1;
  game.phase = 'buy';
  game.players[1].position = 1;
  const baseline = await chooseBotAction(bot, game);
  assert.equal(baseline.type, 'buy');
  const considered = createModelBot(kernel, (rows) => {
    assert.equal(rows.length, 2);
    assert.ok(rows.every((row) => row.length === BOT_FEATURE_COUNT && row.every(Number.isFinite)));
    return [0, 1];
  });
  assert.deepEqual(await chooseBotAction(considered, game), { type: 'pass' });
  assert.deepEqual(await chooseBotAction(createModelBot(kernel, () => [0, 0.01]), game), baseline);
  const wasmBot = createModelBot(kernel, scoreActions);
  const action = await chooseBotAction(wasmBot, game);
  assert.doesNotThrow(() => play(game, action));
});

test('an async bot receives a detached observation and illegal proposals fall back safely', async () => {
  const start = setup();
  start.current = 1;
  const game = play(start, { type: 'roll' }, dice(1, 3));
  const adapter = { async choose({ game: observation, actions }) {
    observation.players[1].cash = 0;
    actions[0].index = 99;
    return actions[0];
  } };
  assert.deepEqual(await chooseBotAction(adapter, game), { type: 'pass' });
  assert.equal(game.players[1].cash, 1500);
});

test('old saved deeds, tokens, and balances migrate to their new map locations', () => {
  const data = new Map();
  const game = setup();
  const legacy = {
    ...game, version: 1,
    players: game.players.map((p) => ({ ...p, position: 6 })),
    deeds: Array(28).fill(null),
  };
  legacy.deeds[6] = { owner: 1, level: 0 };
  data.set('pho-phuong.game', JSON.stringify(legacy));
  globalThis.localStorage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) };
  try {
    const migrated = restoreGame();
    assert.equal(migrated.players[1].position, 7);
    assert.equal(migrated.deeds[7].owner, 1);
    assert.equal(migrated.players[1].cash, 1500);
    assert.ok(data.has('pho-phuong.game.v2'));
    assert.ok(data.has('pho-phuong.game'));
  } finally {
    delete globalThis.localStorage;
  }
});

test('complete matches exercise every bot count and terminate with exactly one survivor', async () => {
  for (let count = 4; count <= 8; count++) {
    let seed = 390 + count;
    const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
    let game = createGame(count, random);
    for (let i = 0; i < 10000 && game.phase !== 'finished'; i++) {
      const actions = legalActions(game);
      const action = actorId(game) ? await chooseBotAction(bot, game) :
        actions.find(({ type }) => ['build', 'buy'].includes(type)) ?? actions[0];
      const deal = action.type === 'end' ? bot.suggestTrade(game) : null;
      game = play(deal ?? game, action, random);
      assert.ok(game.players.every((player) => validCashBalance(player, game.round)));
      assert.ok(game.deeds.every((deed) => !deed || !game.players[deed.owner].out));
      assert.ok(stock(game).houses >= 0 && stock(game).hotels >= 0);
    }
    assert.equal(game.phase, 'finished');
    assert.equal(game.players.filter(({ out }) => !out).length, 1);
  }
});
