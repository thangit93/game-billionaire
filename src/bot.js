import { BOARD, PEOPLE, BAIL } from './board.js';
import {
  actorId, assetsOf, buildCost, districts, legalActions, matchesAction, redemptionCost, rentAt, trade, tradeable,
} from './game.js';
import { chooseBusinessAction } from './business-bot.js';

const emptySide = () => ({ assets: [], cards: [], cash: 0 });

function portfolioValue(game, id) {
  const player = game.players[id];
  return player.cash + player.cards.length * 45 + assetsOf(game, id).reduce((sum, index) => {
    const tile = BOARD[index];
    const deed = game.deeds[index];
    const related = districtProgress(game, id, index);
    return sum + tile.price + (deed.level * (tile.build ?? 0)) + rentAt(game, index) * 4 +
      related * (tile.district ? tile.price * 0.28 : 20) - (deed.mortgaged ? redemptionCost(index) : 0);
  }, 0);
}

function districtProgress(game, id, index) {
  const tile = BOARD[index];
  return assetsOf(game, id).filter((other) => other !== index && (tile.district ?
    BOARD[other].district === tile.district : BOARD[other].type === tile.type)).length;
}

export function createRuleBasedBot(projectedRisk) {
  function cashReserve(game, player) {
    const exposedRents = BOARD.map((_, distance) => {
      const index = (distance + player.position) % BOARD.length;
      const tile = BOARD[index];
      const deed = game.deeds[index];
      if (tile.type === 'tax') return tile.amount;
      return deed && deed.owner !== player.id ? rentAt(game, index) : 0;
    });
    return PEOPLE[player.id].reserve + Math.ceil(projectedRisk(exposedRents));
  }

  return {
    choose({ game, actions }) {
      const player = game.players[actorId(game)];
      const profile = PEOPLE[player.id];
      const operatingReserve = game.business ? cashReserve(game, player) : undefined;
      const businessAction = chooseBusinessAction(game, player, actions, operatingReserve);
      if (businessAction) return businessAction;
      if (game.phase === 'roll') {
        const release = actions.find(({ type }) => type === 'release');
        const bail = actions.find(({ type }) => type === 'bail');
        if (release) return release;
        return bail && player.cash >= BAIL + profile.reserve ? bail : actions[0];
      }

      if (game.phase === 'debt') {
        const rank = { pay: 0, sell: 1, clearDistrict: 2, mortgage: 3, deferDebt: 4, surrenderCollateral: 5, bankrupt: 6 };
        return [...actions].sort((a, b) => rank[a.type] - rank[b.type] || BOARD[a.index]?.price - BOARD[b.index]?.price)[0];
      }

      const upcomingLoans = game.business?.loans[player.id].filter(({ due }) => due <= game.round + 1);
      const reserve = (operatingReserve ?? cashReserve(game, player)) +
        (upcomingLoans?.reduce((sum, loan) => sum + loan.principal, 0) ?? 0);
      if (game.auction?.sites) {
        const offer = actions.find(({ type }) => type === 'joinBuilding' || type === 'bid');
        if (!offer) return actions[0];
        const nextLevel = game.deeds[offer.index].level + 1;
        const gain = BOARD[offer.index].rents[nextLevel] - rentAt(game, offer.index);
        const budget = Math.min(player.cash - reserve, Math.floor(gain * 2 * profile.buildBias));
        if (offer.type === 'joinBuilding') return budget >= buildCost(offer.index) ? offer : actions[0];
        const amount = Math.min(budget, offer.max, offer.min + 10);
        return amount >= offer.min ? { ...offer, amount } : actions[0];
      }
      if (game.phase === 'buy' || game.phase === 'auction') {
        const offer = actions.find(({ type }) => type === 'buy' || type === 'bid');
        const fallback = actions.find(({ type }) => type === 'pass' || type === 'withdraw');
        if (!offer) return fallback;
        const tile = BOARD[offer.index];
        const related = districtProgress(game, player.id, offer.index);
        const completion = tile.district && related === districts[tile.district].length - 1;
        const allowance = related * (player.id === 3 ? 70 : 45) + (completion ? 85 : 0) +
          (player.id === 5 && !tile.district ? 65 : 0);
        const budget = player.cash - Math.max(35, reserve - allowance);
        if (offer.type === 'buy') return budget >= tile.price ? offer : fallback;
        const bankLevel = game.bankDeeds?.[offer.index] ?? 0;
        const buildings = bankLevel ? bankLevel * buildCost(offer.index) : 0;
        const valuation = Math.floor(tile.price * (completion ? 1.35 : 0.94) + allowance + buildings);
        const bid = Math.min(valuation, budget, offer.max, offer.min + Math.floor(tile.price / 15));
        return bid >= offer.min ? { ...offer, amount: bid } : fallback;
      }

      const opponents = game.players.filter(({ out }) => !out).length - 1;
      const investments = actions.flatMap((action) => {
        if (action.type !== 'build' && action.type !== 'redeem') return [];
        const { index } = action;
        const cost = action.type === 'build' ? buildCost(index) : redemptionCost(index);
        if (player.cash - cost < reserve) return [];
        const before = rentAt(game, index);
        const tile = BOARD[index];
        const after = action.type === 'build' ? tile.rents[game.deeds[index].level + 1] : tile.rent ?? 28;
        const value = (after - before) * opponents * profile.buildBias * 2.5 - cost / 2;
        return value >= 0 ? [{ action, value }] : [];
      }).sort((a, b) => b.value - a.value);
      return investments[0]?.action ?? actions[0];
    },

    acceptTrade({ before, after, id }) {
      if (after.players[id].cash < Math.min(PEOPLE[id].reserve, before.players[id].cash)) return false;
      return portfolioValue(after, id) >= portfolioValue(before, id) + 5;
    },

    suggestTrade(game) {
      const buyer = game.players[game.current];
      if (buyer.id === 0 || game.phase !== 'end') return null;
      const candidates = BOARD.flatMap((tile, index) => {
        const owner = game.deeds[index]?.owner;
        if (!tile.district || !owner || owner === buyer.id || !tradeable(game, owner).includes(index) ||
          !districtProgress(game, buyer.id, index)) return [];
        return [{ tile, index, owner, progress: districtProgress(game, buyer.id, index) }];
      }).sort((a, b) => b.progress - a.progress || b.tile.price - a.tile.price);
      const reserve = cashReserve(game, buyer);
      for (const candidate of candidates) {
        const { tile, index, owner } = candidate;
        for (const premium of [1.2, 1.45, 1.7, 2, 2.4]) {
          const cash = Math.ceil(tile.price * premium);
          if (buyer.cash - cash < reserve) break;
          const proposal = { from: buyer.id, to: owner, give: { ...emptySide(), cash }, take: { ...emptySide(), assets: [index] } };
          const after = trade(game, proposal);
          if (this.acceptTrade({ before: game, after, id: owner }) &&
            this.acceptTrade({ before: game, after, id: buyer.id })) return after;
        }
      }
      return null;
    },
  };
}

/** A bot receives a detached snapshot and legal actions. Bid options carry an allowed range. */
export async function chooseBotAction(bot, game) {
  const actions = legalActions(game);
  if (actions.length < 2 && actions[0]?.min === undefined) return actions[0];
  const chosen = await bot.choose({ game: structuredClone(game), actions: structuredClone(actions) });
  if (actions.some((action) => matchesAction(action, chosen))) return chosen;
  const fallback = actions.find((action) => action.index === undefined) ?? actions[0];
  return fallback.min === undefined ? fallback : { ...fallback, amount: fallback.min };
}
