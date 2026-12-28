import {
  BOARD, PEOPLE, DISTRICTS, DECKS, JAIL, GO_BONUS, BAIL, MAX_LEVEL, BANK_HOUSES, BANK_HOTELS,
  FIRST_BID, LEVEL_LABELS,
} from './board.js';
import {
  applyBusinessAction, businessActions, businessWorth, closeBusinessAccount, closeBusinessRound,
  companyAt, companyFormation, createBusiness, recordBusinessVisit, releaseCollateral, titleCommitment,
} from './business.js';
import { beginDividend } from './dividends.js';
import { enforceMargin } from './market.js';
import { availableCash, debtShortfall, OVERDRAFT_ROUNDS } from './debt.js';

export const SAVE_VERSION = 2;
export const districts = Object.fromEntries(Object.keys(DISTRICTS).map((district) => [
  district, BOARD.flatMap((tile, index) => tile.district === district ? [index] : []),
]));

const die = (random) => Math.floor(random() * 6) + 1;
const playerName = (id) => PEOPLE[id].name;
const book = (owner) => ({ owner, level: 0, mortgaged: false });

function shuffle(entries, random) {
  const result = entries.map((_, index) => index);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function createGame(botCount = 4, random = Math.random, mode = 'classic') {
  if (!Number.isInteger(botCount) || botCount < 4 || botCount > 8) throw new RangeError('Cần từ 4 đến 8 bot.');
  if (mode !== 'classic' && mode !== 'business') throw new RangeError('Chế độ chơi không hợp lệ.');
  const players = PEOPLE.slice(0, botCount + 1).map((_, id) => ({
    id, cash: 1500, position: 0, jailed: false, jailTurns: 0, cards: [], out: false,
  }));
  let candidates = players.map(({ id }) => id);
  for (let attempt = 0; candidates.length > 1 && attempt < 20; attempt++) {
    const rolls = candidates.map((id) => ({ id, sum: die(random) + die(random) }));
    const highest = Math.max(...rolls.map(({ sum }) => sum));
    candidates = rolls.filter(({ sum }) => sum === highest).map(({ id }) => id);
  }
  const [first] = candidates;
  return {
    version: SAVE_VERSION, revision: 0, round: 1, current: first, first,
    phase: 'roll', dice: [0, 0], doubles: 0, players,
    decks: Object.fromEntries(Object.entries(DECKS).map(([type, deck]) => [type, shuffle(deck, random)])),
    deeds: BOARD.map(() => null), auction: null, debt: null, auctions: [], queue: [],
    ...(mode === 'business' ? { business: createBusiness(players.length, random) } : {}),
    log: [{ round: 1, player: first, kind: 'start', text: `${playerName(first)} tung cao nhất và đi trước.` }],
  };
}

export const actorId = (game) => game.auction?.actor ?? game.debt?.payer ?? game.business?.market.quotes[game.dividend]?.owner ?? game.current;
export const buildCost = (index) => BOARD[index].build;
export const mortgageValue = (index) => Math.floor(BOARD[index].price / 2);
export const redemptionCost = (index) => Math.ceil(mortgageValue(index) * 1.1 - 1e-9);

export function assetsOf(game, playerId) {
  return game.deeds.flatMap((deed, index) => deed?.owner === playerId ? [index] : []);
}

export function netWorth(game, playerId) {
  return game.players[playerId].cash + businessWorth(game, playerId) + assetsOf(game, playerId).reduce((value, index) => {
    const deed = game.deeds[index];
    return value + (deed.mortgaged ? BOARD[index].price - redemptionCost(index) : BOARD[index].price) +
      deed.level * (buildCost(index) ?? 0);
  }, 0);
}

export function standings(game) {
  return game.players.map(({ id, out }) => ({ id, out, worth: netWorth(game, id) }))
    .sort((a, b) => Number(a.out) - Number(b.out) || b.worth - a.worth || a.id - b.id);
}

export function stock(game) {
  let houses = BANK_HOUSES;
  let hotels = BANK_HOTELS;
  const levels = [...game.deeds.map((deed) => deed?.level ?? 0), ...Object.values(game.bankDeeds ?? {})];
  for (const level of levels) {
    if (level === MAX_LEVEL) hotels--;
    else houses -= level;
  }
  return { houses, hotels };
}

export function rentAt(game, index, roll = 7, special = false) {
  const deed = game.deeds[index];
  if (!deed || deed.mortgaged) return 0;
  const tile = BOARD[index];
  if (tile.type === 'station' || tile.type === 'utility') {
    const count = assetsOf(game, deed.owner).filter((i) => BOARD[i].type === tile.type).length;
    if (tile.type === 'station') return tile.rent * (2 ** (count - 1)) * (special ? 2 : 1);
    return (special || count === 2 ? 10 : 4) * roll;
  }
  if (deed.level) return tile.rents[deed.level];
  return tile.rent * (districts[tile.district].every((space) => game.deeds[space]?.owner === deed.owner) ? 2 : 1);
}

function hasDevelopments(game, index) {
  return (districts[BOARD[index].district] ?? [index]).some((space) => game.deeds[space]?.level > 0);
}

export function financeActions(game, id) {
  const player = game.players[id];
  if (!player || player.out || game.phase === 'finished' || game.auction?.sites) return [];
  // Other players may build and trade between turns. A debtor can only raise funds until settlement.
  const debt = game.debt;
  if (debt && debt.payer !== id) return [];
  const reserved = game.auction?.leader === id ? game.auction.bid : 0;
  const spendable = availableCash(player) - reserved;
  const { houses, hotels } = stock(game);
  const actions = [];
  for (const index of assetsOf(game, id)) {
    const deed = game.deeds[index];
    const { district, build } = BOARD[index];
    if (deed.mortgaged) {
      if (!debt && spendable >= redemptionCost(index)) actions.push({ type: 'redeem', index });
      continue;
    }
    if (!hasDevelopments(game, index) && !titleCommitment(game, index)) actions.push({ type: 'mortgage', index });
    if (!district) continue;
    const set = districts[district].map((space) => game.deeds[space]);
    const owned = set.filter((other) => other?.owner === id);
    if (deed.level > 0 && owned.every((other) => other.level <= deed.level)) {
      if (deed.level < MAX_LEVEL || houses >= 4) actions.push({ type: 'sell', index });
      else {
        const firstHotel = districts[district].find((space) =>
          game.deeds[space]?.owner === id && game.deeds[space].level === MAX_LEVEL);
        if (index === firstHotel) actions.push({ type: 'clearDistrict', index });
      }
    }
    const units = deed.level === MAX_LEVEL - 1 ? hotels : houses;
    if (!debt && units > 0 && deed.level < MAX_LEVEL && spendable >= build &&
      set.every((other) => other?.owner === id && !other.mortgaged && other.level >= deed.level)) {
      actions.push({ type: 'build', index });
    }
  }
  return actions;
}

export function legalActions(game) {
  const player = game.players[actorId(game)];
  const business = businessActions(game, player.id).map((action) => ({ ...action, business: true }));
  switch (game.phase) {
    case 'roll': {
      const actions = [{ type: 'roll' }];
      if (player.jailed && player.cash >= BAIL) actions.push({ type: 'bail' });
      if (player.jailed && player.cards.length) actions.push({ type: 'release' });
      return [...actions, ...business];
    }
    case 'buy': {
      const purchase = player.cash >= BOARD[player.position].price ? [{ type: 'buy', index: player.position }] : [];
      return [...purchase, { type: 'pass' }, ...business];
    }
    case 'auction': {
      const { bid, index, sites, inviting } = game.auction;
      if (inviting) return [{ type: 'withdraw' }, { type: 'joinBuilding', index: sites[player.id][0] }];
      const min = bid ? bid + 1 : FIRST_BID;
      const choices = sites?.[player.id] ?? [index];
      return [{ type: 'withdraw' }, ...(player.cash >= min ? choices.map((space) => ({
        type: 'bid', index: space, min, max: player.cash,
      })) : [])];
    }
    case 'debt': {
      if (!debtShortfall(game)) return [{ type: 'pay' }];
      const financing = [...financeActions(game, player.id), ...business];
      const { loanSite } = game.debt;
      const collateral = loanSite !== undefined && game.deeds[loanSite]?.owner === player.id &&
        !companyAt(game, loanSite) && game.business.loans[player.id].some(({ site }) => site === loanSite);
      const canDefer = !game.debt.overdraft && (player.overdraftUntil ?? Infinity) > game.round;
      return [
        ...financing,
        ...(canDefer ? [{ type: 'deferDebt' }] : []),
        ...(collateral ? [{ type: 'surrenderCollateral', index: loanSite }] : []),
        ...(financing.length ? [] : [{ type: 'bankrupt' }]),
      ];
    }
    case 'dividend':
      return business;
    case 'end':
      return [{ type: 'end' }, ...financeActions(game, player.id).filter(({ type }) => type === 'build' || type === 'redeem'), ...business];
    default:
      return [];
  }
}

export function matchesAction(legal, action) {
  return legal.type === action?.type && legal.index === action.index &&
    (legal.type !== 'foundCompany' || companyFormation(legal, action) !== null) && (legal.min === undefined ||
    (Number.isInteger(action.amount) && action.amount >= legal.min && action.amount <= legal.max));
}

function addLog(game, text, kind = 'turn', player = actorId(game)) {
  game.log.unshift({ round: game.round, player, kind, text });
  game.log.length = Math.min(game.log.length, 100);
}

function finishIfAlone(game) {
  const active = game.players.filter((player) => !player.out);
  if (active.length !== 1) return false;
  game.phase = 'finished';
  game.auction = game.debt = null;
  delete game.dividend;
  game.queue = [];
  game.auctions = [];
  addLog(game, `${playerName(active[0].id)} là người cuối cùng và thắng ván.`, 'win', active[0].id);
  return true;
}

function beginAuction(game, index, returnPhase = 'end') {
  const ordering = game.players.map((_, offset) => (game.current + offset) % game.players.length);
  const active = ordering.filter((id) => !game.players[id].out && game.players[id].cash >= FIRST_BID);
  if (!active.length) return;
  game.auction = { index, active, actor: active[0], leader: null, bid: 0, returnPhase };
  game.phase = 'auction';
  addLog(game, `Ngân hàng mở đấu giá ${BOARD[index].name}.`, 'event');
}

export function canAuctionBankDeed(game, id, index) {
  return game.bankDeeds?.[index] !== undefined && game.current === id && !game.players[id].out &&
    availableCash(game.players[id]) >= FIRST_BID && ['roll', 'end'].includes(game.phase);
}

export function auctionBankDeed(game, id, index) {
  if (!canAuctionBankDeed(game, id, index)) throw new Error('Hiện chưa thể mở đấu giá tài sản này.');
  const updated = structuredClone(game);
  updated.revision++;
  beginAuction(updated, index, game.phase);
  return updated;
}

function offerLastBuilding(game, id, index) {
  if (game.auction) return false;
  const hotel = game.deeds[index].level === MAX_LEVEL - 1;
  const inventory = stock(game)[hotel ? 'hotels' : 'houses'];
  if (inventory !== 1) return false;
  const others = game.players.flatMap((player) => {
    if (player.id === id) return [];
    const spaces = financeActions(game, player.id).filter((action) => action.type === 'build' &&
      (game.deeds[action.index].level === MAX_LEVEL - 1) === hotel).map((action) => action.index);
    return spaces.length ? [{ id: player.id, spaces }] : [];
  });
  if (!others.length) return false;
  game.auction = {
    index, actor: others[0].id, leader: null, leaderSite: null, bid: 0, active: [id],
    requester: id, hotel, returnPhase: game.phase,
    sites: { ...Object.fromEntries(others.map(({ id: seat, spaces }) => [seat, spaces])), [id]: [index] },
    inviting: others.map(({ id: seat }) => seat),
  };
  game.phase = 'auction';
  addLog(game, `Ngân hàng còn một ${hotel ? 'khách sạn' : 'nhà'}. Các chủ đất đủ điều kiện được đăng ký mua.`, 'event', id);
  return true;
}

function placeBuilding(game, id, index, price) {
  game.players[id].cash -= price;
  game.deeds[index].level++;
  addLog(game, `${playerName(id)} xây ${LEVEL_LABELS[game.deeds[index].level].toLowerCase()} tại ${BOARD[index].name}.`, 'buy', id);
}

function auctionStep(game, action) {
  const auction = game.auction;
  if (auction.inviting) {
    if (action.type === 'joinBuilding') auction.active.push(auction.actor);
    auction.inviting.shift();
    if (auction.inviting.length) {
      auction.actor = auction.inviting[0];
      return;
    }
    auction.inviting = null;
    if (auction.active.length === 1) {
      placeBuilding(game, auction.requester, auction.index, buildCost(auction.index));
      game.phase = auction.returnPhase;
      game.auction = null;
    } else {
      auction.actor = auction.active[0];
      addLog(game, `Ngân hàng mở đấu giá ${auction.hotel ? 'khách sạn' : 'nhà'} cuối cùng.`, 'event');
    }
    return;
  }

  if (action.type === 'bid') {
    auction.leader = auction.actor;
    auction.leaderSite = action.index;
    auction.bid = action.amount;
    addLog(game, `${playerName(auction.actor)} trả giá ${action.amount} xu.`, 'event');
  } else {
    auction.active = auction.active.filter((id) => id !== auction.actor);
  }

  const remaining = auction.active.filter((id) => id !== auction.leader && game.players[id].cash >= auction.bid + 1);
  if (remaining.length) {
    auction.actor = remaining.find((id) => id > auction.actor) ?? remaining[0];
    return;
  }
  if (auction.leader !== null && game.players[auction.leader].cash >= auction.bid) {
    if (auction.sites) placeBuilding(game, auction.leader, auction.leaderSite, auction.bid);
    else {
      game.players[auction.leader].cash -= auction.bid;
      const level = game.bankDeeds?.[auction.index] ?? 0;
      game.deeds[auction.index] = { ...book(auction.leader), level };
      if (game.bankDeeds) delete game.bankDeeds[auction.index];
      addLog(game, `${playerName(auction.leader)} thắng đấu giá ${BOARD[auction.index].name} với ${auction.bid} xu.`, 'buy', auction.leader);
    }
  } else {
    addLog(game, 'Cuộc đấu giá kết thúc mà chưa có người mua.', 'event');
  }
  game.auction = null;
  game.phase = auction.returnPhase ?? 'end';
}

function pay(game, { payer, receiver, amount, reason, loanSite }) {
  const player = game.players[payer];
  const recipient = game.players[receiver];
  if (!amount || player.out || recipient?.out) return;
  if (player.cash < amount) {
    game.debt = { payer, receiver, amount, reason, ...(loanSite === undefined ? {} : { loanSite }) };
    game.phase = 'debt';
    addLog(game, `${playerName(payer)} cần huy động ${amount - player.cash} xu để ${reason}.`, 'money', payer);
    return;
  }

  transferPayment(game, { payer, receiver, amount, loanSite });
  addLog(game, `${playerName(payer)} trả ${amount} xu để ${reason}.`, 'money', payer);
}

function transferPayment(game, { payer, receiver, amount, loanSite }) {
  game.players[payer].cash -= amount;
  if (game.players[receiver]) game.players[receiver].cash += amount;
  if (loanSite !== undefined) releaseCollateral(game, payer, loanSite);
}

function deferDebt(game) {
  const { payer, amount } = game.debt;
  const player = game.players[payer];
  const advance = amount - availableCash(player);
  player.overdraftUntil ??= game.round + OVERDRAFT_ROUNDS;
  transferPayment(game, game.debt);
  game.debt = null;
  game.phase = 'end';
  addLog(game, `Ngân hàng ứng ${advance} xu cho ${playerName(payer)}. Số dư nợ ${-player.cash} xu, hạn vòng ${player.overdraftUntil}.`, 'money', payer);
}

function clearPaidOverdrafts(game) {
  for (const player of game.players) {
    if (player.overdraftUntil !== undefined && player.cash >= 0) {
      delete player.overdraftUntil;
      addLog(game, `${playerName(player.id)} đã bù đủ khoản khất nợ.`, 'money', player.id);
    }
  }
}

function repossessDeed(game, index) {
  (game.bankDeeds ??= {})[index] = game.deeds[index].level;
  game.deeds[index] = null;
  game.auctions.push(index);
  addLog(game, `Ngân hàng thu hồi ${BOARD[index].name}.`, 'money');
}

function bankrupt(game) {
  const { payer, receiver } = game.debt;
  const player = game.players[payer];
  const recipient = game.players[receiver];
  for (const index of closeBusinessAccount(game, payer)) repossessDeed(game, index);
  const assets = assetsOf(game, payer);
  if (recipient && !recipient.out) {
    recipient.cash += availableCash(player);
    recipient.cards.push(...player.cards);
    for (const index of assets) {
      const deed = game.deeds[index];
      if (deed.mortgaged) repossessDeed(game, index);
      else {
        deed.owner = receiver;
        deed.level = 0;
      }
    }
  } else {
    for (const index of assets) repossessDeed(game, index);
    for (const type of player.cards) returnCard(game, type);
  }

  player.cash = 0;
  delete player.overdraftUntil;
  player.cards = [];
  player.out = true;
  player.jailed = false;
  player.jailTurns = 0;
  addLog(game, `${playerName(payer)} phá sản và rời ván.`, 'money', payer);
  game.debt = null;
  game.phase = 'end';
}

function move(game, player, distance, timeline) {
  if (distance) timeline?.push({ type: 'walk', player: player.id, from: player.position, distance });
  if (distance > 0 && player.position + distance >= BOARD.length) {
    player.cash += GO_BONUS;
    addLog(game, `${playerName(player.id)} qua Xuất phát và nhận ${GO_BONUS} xu.`, 'money', player.id);
  }
  player.position = (player.position + distance + BOARD.length) % BOARD.length;
}

function sendToJail(game, player, timeline) {
  timeline?.push({ type: 'transfer', player: player.id, from: player.position, to: JAIL });
  player.position = JAIL;
  player.jailed = true;
  player.jailTurns = 0;
  game.doubles = 0;
  addLog(game, `${playerName(player.id)} vào tù và kết thúc lượt.`, 'event', player.id);
}

function returnCard(game, type) {
  game.decks[type].push(DECKS[type].findIndex((card) => card.release));
}

function draw(game, player, type, timeline) {
  const index = game.decks[type].shift();
  const card = DECKS[type][index];
  if (card.release) player.cards.push(type);
  else game.decks[type].push(index);

  const amount = card.amount ? ` (${card.amount > 0 ? '+' : '−'}${Math.abs(card.amount)} xu)` : '';
  addLog(game, `${playerName(player.id)} rút thẻ “${card.text}”${amount}.`, 'event', player.id);
  if (card.jail) sendToJail(game, player, timeline);
  if (card.amount > 0) player.cash += card.amount;
  if (card.amount < 0) pay(game, { payer: player.id, receiver: null, amount: -card.amount, reason: 'thanh toán thẻ' });
  if (card.repair) {
    const amount = assetsOf(game, player.id).reduce((sum, space) => {
      const { level } = game.deeds[space];
      return sum + (level === MAX_LEVEL ? card.repair[1] : level * card.repair[0]);
    }, 0);
    pay(game, { payer: player.id, receiver: null, amount, reason: 'bảo trì công trình' });
  }
  if (card.each) {
    game.queue.unshift(...game.players.filter(({ id, out }) => id !== player.id && !out).map(({ id }) => ({
      type: 'payment', payer: card.each > 0 ? id : player.id, receiver: card.each > 0 ? player.id : id,
      amount: Math.abs(card.each), reason: 'thực hiện thẻ',
    })));
  }
  let distance;
  if (card.destination !== undefined) distance = (card.destination - player.position + BOARD.length) % BOARD.length;
  if (card.back) distance = -card.back;
  if (card.nearest) {
    distance = 1;
    while (BOARD[(player.position + distance) % BOARD.length].type !== card.nearest) distance++;
  }
  if (distance !== undefined) game.queue.unshift({ type: 'move', player: player.id, distance, special: Boolean(card.nearest) });
}

function land(game, player, random, special, timeline) {
  const index = player.position;
  const tile = BOARD[index];
  const deed = game.deeds[index];
  recordBusinessVisit(game, player.id, index);
  if (tile.price) {
    if (!deed) {
      if (game.bankDeeds?.[index] === undefined && player.cash >= tile.price) game.phase = 'buy';
      else beginAuction(game, index);
    } else if (deed.owner !== player.id && !deed.mortgaged) {
      const total = special && tile.type === 'utility' ? die(random) + die(random) : game.dice[0] + game.dice[1];
      pay(game, { payer: player.id, receiver: deed.owner, amount: rentAt(game, index, total, special), reason: `thuê ${tile.name} của ${playerName(deed.owner)}` });
    }
  } else if (tile.type === 'goJail') {
    sendToJail(game, player, timeline);
  } else if (tile.type === 'tax') {
    pay(game, { payer: player.id, receiver: null, amount: tile.amount, reason: `nộp ${tile.name.toLowerCase()}` });
  } else if (tile.type in DECKS) {
    draw(game, player, tile.type, timeline);
  }
}

function roll(game, player, random, timeline) {
  const first = die(random);
  const second = die(random);
  game.dice = [first, second];
  timeline?.push({ type: 'dice', player: player.id, values: [first, second] });
  game.phase = 'end';
  const pair = first === second;
  if (player.jailed) {
    player.jailTurns++;
    if (!pair && player.jailTurns < 3) {
      addLog(game, `${playerName(player.id)} chưa tung đôi, tiếp tục ở tù (${player.jailTurns}/3).`);
      return;
    }
    player.jailed = false;
    player.jailTurns = 0;
    if (!pair) game.queue.push({ type: 'payment', payer: player.id, receiver: null, amount: BAIL, reason: 'ra tù sau lần tung thứ ba' });
    else addLog(game, `${playerName(player.id)} tung đôi và được ra tù.`);
  } else if (pair) {
    game.doubles++;
    if (game.doubles === 3) {
      sendToJail(game, player, timeline);
      return;
    }
  } else {
    game.doubles = 0;
  }
  game.queue.push({ type: 'move', player: player.id, distance: first + second, special: false });
}

function nextTurn(game, random) {
  if (game.doubles && !game.players[game.current].out) {
    game.phase = 'roll';
    return;
  }
  const previousRound = game.round;
  do {
    game.current = (game.current + 1) % game.players.length;
    if (game.current === game.first) game.round++;
  } while (game.players[game.current].out);
  game.dice = [0, 0];
  game.doubles = 0;
  game.phase = 'roll';
  if (game.business) game.business.market.orders = 0;
  if (game.round !== previousRound) {
    const due = game.players.filter((player) => !player.out && player.overdraftUntil <= game.round)
      .map(({ id }) => ({ type: 'overdraftDue', payer: id }));
    const { dividends, payments } = game.business ?
      closeBusinessRound(game, random, (text, kind, id) => addLog(game, text, kind, id)) :
      { dividends: [], payments: [] };
    if (dividends.length || due.length || payments.length) {
      game.queue.push(...dividends, ...due, ...payments, { type: 'startTurn' });
      game.phase = 'end';
    }
  }
}

function resume(game, random, timeline) {
  while (true) {
    clearPaidOverdrafts(game);
    if (finishIfAlone(game)) return;
    if (game.debt?.overdraft) {
      if (!debtShortfall(game)) {
        game.debt = null;
        game.phase = 'end';
      } else {
        const actions = legalActions(game);
        if (actions.length !== 1 || actions[0].type !== 'bankrupt') return;
        bankrupt(game);
        continue;
      }
    }
    if (game.phase !== 'end') return;
    if (game.auctions.length) {
      beginAuction(game, game.auctions.shift());
      continue;
    }
    const task = game.queue.shift();
    if (!task) {
      if (!game.players[game.current].out) break;
      nextTurn(game, random);
    } else if (task.type === 'startTurn') {
      if (game.players[game.current].out) nextTurn(game, random);
      else game.phase = 'roll';
    } else if (task.type === 'overdraftDue') {
      const player = game.players[task.payer];
      if (!player.out && player.cash < 0) {
        game.debt = { payer: player.id, receiver: null, amount: -player.cash, reason: 'Bù số dư âm đã đến hạn', overdraft: true };
        game.phase = 'debt';
        addLog(game, `Khoản khất nợ ${-player.cash} xu của ${playerName(player.id)} đã đến hạn.`, 'money', player.id);
      }
    } else if (task.type === 'dividend') {
      beginDividend(game, task.ticker, (text, kind, id) => addLog(game, text, kind, id));
    } else if (task.type === 'payment') pay(game, task);
    else {
      const player = game.players[task.player];
      if (player.out) continue;
      move(game, player, task.distance, timeline);
      addLog(game, `${playerName(player.id)} đến ${BOARD[player.position].name}.`, 'turn', player.id);
      land(game, player, random, task.special, timeline);
    }
  }
}

function finance(game, id, { type, index }) {
  const player = game.players[id];
  const deed = game.deeds[index];
  const tile = BOARD[index];
  if (type === 'build') {
    if (!offerLastBuilding(game, id, index)) placeBuilding(game, id, index, tile.build);
  } else if (type === 'sell') {
    deed.level--;
    player.cash += Math.floor(tile.build / 2);
    addLog(game, `${playerName(id)} bán công trình tại ${tile.name}.`, 'money', id);
  } else if (type === 'clearDistrict') {
    for (const space of districts[tile.district]) {
      const property = game.deeds[space];
      if (property?.owner !== id) continue;
      player.cash += property.level * Math.floor(BOARD[space].build / 2);
      property.level = 0;
    }
    addLog(game, `${playerName(id)} bán toàn bộ công trình thuộc ${DISTRICTS[tile.district].name}.`, 'money', id);
  } else {
    deed.mortgaged = type === 'mortgage';
    player.cash += deed.mortgaged ? mortgageValue(index) : -redemptionCost(index);
    addLog(game, `${playerName(id)} ${deed.mortgaged ? 'thế chấp' : 'chuộc'} ${tile.name}.`, 'money', id);
  }
}

export function manage(game, id, action) {
  if (!financeActions(game, id).some((legal) => matchesAction(legal, action))) throw new Error('Giao dịch ngân hàng không hợp lệ.');
  const updated = structuredClone(game);
  updated.revision++;
  finance(updated, id, action);
  resume(updated, Math.random);
  return updated;
}

export function tradeRestriction(game, index) {
  if (game.deeds[index]?.mortgaged) return 'Đang thế chấp · chỉ mua qua ngân hàng sau khi thu hồi';
  const commitment = titleCommitment(game, index);
  if (commitment) return commitment;
  if (!hasDevelopments(game, index)) return '';
  return game.deeds[index]?.level ? 'Đang có công trình' : 'Bộ màu còn công trình';
}

export const tradeable = (game, id) => assetsOf(game, id).filter((index) => !tradeRestriction(game, index));

export function trade(game, proposal) {
  const updated = structuredClone(game);
  const { from, to, give, take } = proposal;
  const people = [updated.players[from], updated.players[to]];
  if (from === to || people.some((player) => !player || player.out) ||
    game.phase === 'finished' || game.phase === 'auction') throw new Error('Hiện không thể thương lượng.');

  for (const [side, player] of [[give, people[0]], [take, people[1]]]) {
    const assets = tradeable(game, player.id);
    if (!Number.isSafeInteger(side.cash) || side.cash < 0 || side.cash > availableCash(player) ||
      new Set(side.assets).size !== side.assets.length || !side.assets.every((index) => assets.includes(index)) ||
      !side.cards.every((type, i) => side.cards.slice(0, i + 1).filter((card) => card === type).length <=
        player.cards.filter((card) => card === type).length)) throw new Error('Tài sản hoặc số tiền trao đổi không hợp lệ.');
  }
  for (const [side, sender, receiver] of [[give, ...people], [take, people[1], people[0]]]) {
    sender.cash -= side.cash;
    receiver.cash += side.cash;
    for (const index of side.assets) updated.deeds[index].owner = receiver.id;
    for (const card of side.cards) receiver.cards.push(...sender.cards.splice(sender.cards.indexOf(card), 1));
  }
  updated.revision++;
  addLog(updated, `${playerName(from)} và ${playerName(to)} đã hoàn tất giao dịch tài sản.`, 'buy', from);
  resume(updated, Math.random);
  return updated;
}

/** Return an independent snapshot. An optional timeline receives dice and movement events in order. */
export function play(game, action, random = Math.random, timeline) {
  const option = legalActions(game).find((legal) => matchesAction(legal, action));
  if (!option) throw new Error('Nước đi không hợp lệ.');
  const updated = structuredClone(game);
  updated.revision++;
  const player = updated.players[actorId(updated)];
  const { index, type } = action;

  if (option.business) {
    applyBusinessAction(updated, player.id, option, action, (text, kind, id) => addLog(updated, text, kind, id));
    resume(updated, random, timeline);
    return updated;
  }

  switch (type) {
    case 'roll':
      if (updated.business && !updated.doubles) {
        const deficits = enforceMargin(updated, player.id, (text, kind, id) => addLog(updated, text, kind, id));
        if (deficits.length) {
          updated.queue.push(...deficits, { type: 'startTurn' });
          updated.phase = 'end';
          break;
        }
      }
      roll(updated, player, random, timeline);
      break;
    case 'bail':
    case 'release':
      if (type === 'bail') player.cash -= BAIL;
      else returnCard(updated, player.cards.shift());
      player.jailed = false;
      player.jailTurns = 0;
      addLog(updated, `${playerName(player.id)} ${type === 'bail' ? `nộp ${BAIL} xu` : 'dùng thẻ'} để ra tù.`, 'money');
      break;
    case 'buy':
      player.cash -= BOARD[index].price;
      updated.deeds[index] = book(player.id);
      updated.phase = 'end';
      addLog(updated, `${playerName(player.id)} mua ${BOARD[index].name} với giá ${BOARD[index].price} xu.`, 'buy');
      break;
    case 'pass':
      updated.phase = 'end';
      beginAuction(updated, player.position);
      break;
    case 'bid':
    case 'joinBuilding':
    case 'withdraw':
      auctionStep(updated, action);
      break;
    case 'pay': {
      const debt = updated.debt;
      updated.debt = null;
      updated.phase = 'end';
      if (!debt.overdraft) pay(updated, debt);
      break;
    }
    case 'deferDebt':
      deferDebt(updated);
      break;
    case 'surrenderCollateral':
      releaseCollateral(updated, player.id, index);
      repossessDeed(updated, index);
      updated.debt = null;
      updated.phase = 'end';
      break;
    case 'bankrupt':
      bankrupt(updated);
      break;
    case 'end':
      nextTurn(updated, random);
      break;
    default:
      finance(updated, player.id, action);
  }
  resume(updated, random, timeline);
  return updated;
}
