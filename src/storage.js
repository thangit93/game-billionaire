import { BOARD, DECKS, LEGACY_TILES, MAX_LEVEL } from './board.js';
import { SAVE_VERSION, buildCost, createGame, districts, stock } from './game.js';
import { migrateBusiness, validBusiness } from './business.js';
import { validCashBalance } from './debt.js';
import { upgradeOpeningMarketSupply } from './market.js';

const GAME_KEY = 'pho-phuong.game.v2';
const LEGACY_KEY = 'pho-phuong.game';
const SETTINGS_KEY = 'pho-phuong.settings';
const phases = ['roll', 'buy', 'auction', 'debt', 'dividend', 'end', 'finished'];
const between = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function write(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* Play can continue without storage. */ }
}

function validGame(game) {
  if (game?.version !== SAVE_VERSION || !phases.includes(game.phase) ||
    !between(game.round, 1, Number.MAX_SAFE_INTEGER) || !between(game.revision, 0, Number.MAX_SAFE_INTEGER) ||
    !between(game.doubles, 0, 2) || !Array.isArray(game.dice) || game.dice.length !== 2 ||
    !game.dice.every((value) => between(value, 0, 6)) ||
    !Array.isArray(game.players) || !between(game.players.length, 5, 9) ||
    !Array.isArray(game.deeds) || game.deeds.length !== BOARD.length ||
    !Array.isArray(game.log) || !Array.isArray(game.queue) || !Array.isArray(game.auctions)) return false;

  const seat = (id) => between(id, 0, game.players.length - 1);
  const space = (index) => between(index, 0, BOARD.length - 1);
  if (game.bankDeeds !== undefined && (!game.bankDeeds || typeof game.bankDeeds !== 'object' || Array.isArray(game.bankDeeds) ||
    !Object.entries(game.bankDeeds).every(([key, level]) => {
      const index = Number(key);
      return String(index) === key && space(index) && BOARD[index].price && game.deeds[index] === null &&
        between(level, 0, BOARD[index].district ? MAX_LEVEL : 0);
    }))) return false;
  const ticker = (index) => between(index, 0, (game.business?.market?.quotes?.length ?? 0) - 1);
  const validPayment = (payment) => seat(payment?.payer) && (payment.receiver === null || seat(payment.receiver)) &&
    between(payment.amount, 1, Number.MAX_SAFE_INTEGER) && typeof payment.reason === 'string' &&
    (payment.loanSite === undefined || (game.business && payment.receiver === null && space(payment.loanSite)));

  if (!seat(game.first) || !seat(game.current) ||
    !game.players.every((p, id) => p?.id === id && space(p.position) && validCashBalance(p, game.round) &&
      typeof p.out === 'boolean' && typeof p.jailed === 'boolean' && between(p.jailTurns, 0, 2) &&
      Array.isArray(p.cards) && p.cards.every((card) => Object.hasOwn(DECKS, card))) ||
    !game.deeds.every((deed, index) => deed === null || (deed && BOARD[index].price && seat(deed.owner) &&
      !game.players[deed.owner].out && typeof deed.mortgaged === 'boolean' &&
      between(deed.level, 0, BOARD[index].district && !deed.mortgaged ? MAX_LEVEL : 0))) ||
    !Object.keys(DECKS).every((type) => Array.isArray(game.decks?.[type]) && game.decks[type].length > 0 &&
      game.decks[type].every((card) => between(card, 0, DECKS[type].length - 1))) ||
    !game.log.every((entry) => typeof entry?.text === 'string' && seat(entry.player) && between(entry.round, 1, game.round)) ||
    !game.auctions.every((index) => space(index) && BOARD[index].price) ||
    !game.queue.every((task) => {
      if (task?.type === 'payment') return validPayment(task);
      if (task?.type === 'dividend') return ticker(task.ticker) && game.business.market.quotes[task.ticker]?.nextDividend === game.round;
      if (task?.type === 'startTurn') return true;
      if (task?.type === 'overdraftDue') return seat(task.payer);
      return task?.type === 'move' && seat(task.player) && between(task.distance, -3, BOARD.length - 1);
    })) return false;

  if (game.phase === 'auction') {
    const auction = game.auction;
    if (!auction || !space(auction.index) || (!auction.sites && game.deeds[auction.index]) ||
      !seat(auction.actor) || !Array.isArray(auction.active) || !auction.active.every(seat) ||
      (auction.inviting != null && !Array.isArray(auction.inviting)) ||
      !(auction.inviting ?? auction.active).includes(auction.actor) ||
      (auction.leader !== null && !auction.active.includes(auction.leader)) ||
      !between(auction.bid, 0, Number.MAX_SAFE_INTEGER) ||
      (!auction.sites && auction.returnPhase !== undefined && !['roll', 'end'].includes(auction.returnPhase))) return false;
    if (auction.sites && (!seat(auction.requester) || !['roll', 'buy', 'end'].includes(auction.returnPhase) ||
      (auction.inviting !== null && (!Array.isArray(auction.inviting) || !auction.inviting.every(seat))) ||
      !Object.entries(auction.sites).every(([id, sites]) => seat(Number(id)) && Array.isArray(sites) &&
        sites.every((index) => space(index) && game.deeds[index]?.owner === Number(id))))) return false;
  } else if (game.auction !== null) return false;

  if (game.phase === 'debt' ? !validPayment(game.debt) : game.debt !== null) return false;
  if (game.debt?.overdraft && (game.debt.receiver !== null || game.debt.loanSite !== undefined ||
    game.players[game.debt.payer].overdraftUntil !== game.round || game.players[game.debt.payer].cash >= 0)) return false;
  if (game.phase === 'dividend') {
    const issuer = game.business?.market?.quotes?.[game.dividend];
    if (!ticker(game.dividend) || !issuer || !seat(issuer.owner) || game.players[issuer.owner].out ||
      issuer.nextDividend !== game.round) return false;
  } else if (game.dividend !== undefined) return false;
  if (game.phase === 'buy') {
    const index = game.players[game.current].position;
    if (!BOARD[index].price || game.deeds[index] || game.bankDeeds?.[index] !== undefined) return false;
  }
  return game.log.length > 0 && validBusiness(game);
}

function migrate(old) {
  if (old?.version !== 1 || !Array.isArray(old.players) || !between(old.players.length, 5, 9) ||
    !Array.isArray(old.deeds) || old.deeds.length !== LEGACY_TILES.length ||
    !old.players.every((player) => player && between(player.position, 0, LEGACY_TILES.length - 1)) ||
    !between(old.current, 0, old.players.length - 1) || !between(old.round, 1, Number.MAX_SAFE_INTEGER)) return null;

  const game = createGame(old.players.length - 1);
  const playerPosition = (position) => LEGACY_TILES[position];
  game.players = old.players.map((player) => ({ ...player, position: playerPosition(player.position), cards: [], jailTurns: 0 }));
  game.deeds = BOARD.map(() => null);
  for (const [index, deed] of old.deeds.entries()) {
    if (deed) game.deeds[LEGACY_TILES[index]] = { ...deed, mortgaged: false };
  }
  // Redistribute existing houses evenly within completed sets, preserving the total by district.
  for (const indexes of Object.values(districts)) {
    const set = indexes.map((index) => game.deeds[index]);
    if (!set.every((deed) => deed && deed.owner === set[0]?.owner)) continue;
    const houses = set.reduce((sum, deed) => sum + deed.level, 0);
    for (const [i, deed] of set.entries()) deed.level = Math.floor(houses / set.length) + Number(i < houses % set.length);
  }
  game.round = old.round;
  game.revision = old.revision;
  game.current = old.current;
  game.first = 0;
  game.phase = old.phase;
  game.dice = old.dice;
  game.doubles = old.doubles;
  if (!validGame(game)) return null;

  const { houses } = stock(game);
  for (let remaining = -houses; remaining > 0; remaining--) {
    const level = Math.max(...game.deeds.map((deed) => deed?.level ?? 0));
    const index = game.deeds.findIndex((deed) => deed?.level === level);
    const deed = game.deeds[index];
    deed.level--;
    game.players[deed.owner].cash += buildCost(index);
  }
  const note = houses < 0 ? ' Ngân hàng hoàn tiền xây cho số nhà vượt giới hạn kho.' : '';
  game.log = [
    { round: game.round, player: game.current, kind: 'event', text: `Đã chuyển tiến độ sang bàn cờ 40 ô.${note}` },
    ...(Array.isArray(old.log) ? old.log.slice(0, 99) : []),
  ];
  return validGame(game) ? game : null;
}

export function restoreGame() {
  const game = read(GAME_KEY);
  if (validGame(game)) {
    if (upgradeOpeningMarketSupply(game)) saveGame(game);
    return game;
  }
  if (game?.version === SAVE_VERSION && between(game.round, 1, Number.MAX_SAFE_INTEGER - 3) &&
    migrateBusiness(game) && validGame(game)) {
    upgradeOpeningMarketSupply(game);
    saveGame(game);
    return game;
  }
  const migrated = migrate(read(LEGACY_KEY));
  if (migrated) saveGame(migrated);
  return migrated;
}

export const saveGame = (game) => write(GAME_KEY, game);
export const saveSettings = (settings) => write(SETTINGS_KEY, settings);
export function restoreSettings() {
  const settings = read(SETTINGS_KEY);
  return { speed: [1, 2, 4].includes(settings?.speed) ? settings.speed : 1, sound: settings?.sound === true };
}
