import { BOARD, PEOPLE } from './board.js';
import { actorId, buildCost, districts, redemptionCost, rentAt } from './game.js';
import { createRuleBasedBot } from './bot.js';

export const BOT_FEATURE_COUNT = 32;
const MODEL_ACTIONS = ['buy', 'pass', 'bid', 'withdraw', 'build', 'redeem', 'end'];
export const MODEL_CONFIDENCE_MARGIN = 0.18;
const scaled = (value, unit) => Math.max(-3, Math.min(3, value / unit));

function costOf(action) {
  switch (action.type) {
    case 'buy': return BOARD[action.index].price;
    case 'bid': return action.amount;
    case 'build': return buildCost(action.index);
    case 'redeem': return redemptionCost(action.index);
    default: return 0;
  }
}

function groupFor(index) {
  const tile = BOARD[index];
  return districts[tile.district] ?? BOARD.flatMap(({ type }, site) => type === tile.type ? [site] : []);
}

/** The browser and offline trainer share candidates and feature order. */
export function propertyDecision(game, actions, baseline, projectedRisk) {
  if (!baseline || !MODEL_ACTIONS.includes(baseline.type) || game.auction?.sites) return null;
  const player = game.players[actorId(game)];
  const opponents = game.players.filter(({ out }) => !out).length - 1;
  const due = (game.business?.loans[player.id] ?? []).reduce((sum, loan) =>
    sum + (loan.due <= game.round + 1 ? loan.principal : 0), 0);
  const risk = projectedRisk(BOARD.map((_, distance) => {
    const site = (player.position + distance) % BOARD.length;
    const tile = BOARD[site];
    return tile.amount ?? (game.deeds[site]?.owner === player.id ? 0 : rentAt(game, site));
  }));
  const reserve = (PEOPLE[player.id].reserve ?? 135) + Math.ceil(risk) + due;
  const budget = Math.max(0, player.cash - Math.ceil(reserve * 0.75));
  const choices = [baseline];
  const add = (action) => {
    if (costOf(action) > budget || choices.some(({ type, index, amount }) =>
      type === action.type && index === action.index && amount === action.amount)) return;
    choices.push(action);
  };
  for (const action of actions) {
    if (!MODEL_ACTIONS.includes(action.type)) continue;
    if (action.type === 'bid') {
      const { index, min, max } = action;
      const limit = Math.min(max, budget, min + Math.ceil(BOARD[index].price * 0.06));
      if (min <= limit) {
        add({ ...action, amount: min });
        add({ ...action, amount: limit });
      }
    } else add(action);
  }
  if (choices.length < 2) return null;

  const owned = game.deeds.filter((deed) => deed?.owner === player.id).length;
  const features = choices.map((action, candidate) => {
    const subject = action.index ?? (game.phase === 'buy' ? player.position : game.auction?.index);
    const tile = BOARD[subject];
    const deed = game.deeds[subject];
    const acquiring = action.type === 'buy' || action.type === 'bid';
    const group = tile ? groupFor(subject) : [];
    const peers = group.filter((site) => site !== subject);
    const related = peers.filter((site) => game.deeds[site]?.owner === player.id).length;
    const enemy = Math.max(0, ...game.players.filter(({ id, out }) => !out && id !== player.id)
      .map(({ id }) => peers.filter((site) => game.deeds[site]?.owner === id).length));
    const completes = peers.length > 0 && related === peers.length;
    const blocks = peers.length > 0 && enemy === peers.length;
    const level = deed?.level ?? game.bankDeeds?.[subject] ?? 0;
    const rent = tile ? rentAt(game, subject) : 0;
    const prospectiveRent = tile ? tile.rents?.[level] ?? tile.rent ?? 28 : 0;
    const rentGain = acquiring ? prospectiveRent * (completes && !level && tile.district ? 2 : 1) :
      action.type === 'build' ? tile.rents[level + 1] - rent :
        action.type === 'redeem' ? prospectiveRent : 0;
    const cost = costOf(action);
    const remaining = player.cash - cost;
    return [
      ...MODEL_ACTIONS.map((type) => Number(type === action.type)),
      Number(Boolean(game.business)), scaled(player.cash, 1500), scaled(remaining, 1500),
      scaled(risk, 400), scaled(due, 400), scaled(reserve, 400), scaled(remaining - reserve, 600),
      scaled(cost, 400), scaled(tile?.price ?? 0, 400), scaled(rent, 250), scaled(rentGain, 250),
      scaled(tile?.rents?.[3] ?? 0, 1000), level / 5, Number(Boolean(deed?.mortgaged)),
      related / Math.max(1, peers.length), enemy / Math.max(1, peers.length),
      Number(completes), Number(blocks), opponents / 8, owned / 28, scaled(game.round, 35),
      scaled(game.auction?.bid ?? 0, 400), (game.auction?.active.length ?? 0) / 9,
      tile ? ((subject - player.position + BOARD.length) % BOARD.length) / BOARD.length : 0,
      Number(candidate === 0),
    ];
  });
  return { choices, features };
}

export function createModelBot(projectedRisk, scoreActions) {
  const rules = createRuleBasedBot(projectedRisk);
  if (!scoreActions) return rules;
  return {
    ...rules,
    choose(context) {
      const baseline = rules.choose(context);
      const decision = propertyDecision(context.game, context.actions, baseline, projectedRisk);
      if (!decision) return baseline;
      const scores = scoreActions(decision.features);
      if (!scores || !Number.isFinite(scores[0])) return baseline;
      let best = 0;
      for (let i = 1; i < decision.choices.length; i++) {
        if (Number.isFinite(scores[i]) && scores[i] > scores[best]) best = i;
      }
      return scores[best] > scores[0] + MODEL_CONFIDENCE_MARGIN ? decision.choices[best] : baseline;
    },
  };
}
