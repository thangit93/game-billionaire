import { BOARD, DISTRICTS, PEOPLE, BAIL, GO_BONUS, LEVEL_LABELS, MAX_LEVEL } from './board.js';
import {
  actorId, createGame, play, legalActions, rentAt, buildCost, assetsOf, netWorth, standings, stock,
  districts, financeActions, manage, mortgageValue, redemptionCost, tradeable, tradeRestriction, trade,
  auctionBankDeed, canAuctionBankDeed,
} from './game.js';
import { chooseBotAction } from './bot.js';
import { createModelBot } from './bot-model.js';
import { COMPANY_COSTS, COMPANY_SITE_LEVELS, COMPANY_TYPES, businessActions, companyAt, companyFormation, titleCommitment } from './business.js';
import { BUSINESS_TABS, businessDashboard, businessOrderPreview } from './business-ui.js';
import { DIVIDEND_LABELS, dividendPreview } from './dividends.js';
import { SECTORS, marginInfo } from './market.js';
import { loadEngine } from './risk.js';
import { canAnimate, diceTray, movePawn, revealConstruction, tossDice } from './motion.js';
import { restoreGame, saveGame, restoreSettings, saveSettings } from './storage.js';
import { availableCash, debtShortfall, OVERDRAFT_ROUNDS } from './debt.js';

const byId = (id) => document.getElementById(id);
const integer = new Intl.NumberFormat('vi-VN');
const money = (amount) => `${integer.format(amount)} xu`;
const escapeHTML = (text) => text.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const board = byId('board');
const turn = byId('turn');
const myCash = byId('my-cash');
const myNetWorth = byId('my-net-worth');
const myDebtDeadline = byId('my-debt-deadline');
const roster = byId('roster');
const gameLog = byId('game-log');
const details = byId('details');
const businessDialog = byId('business-dashboard');
const openBusinessButton = byId('open-business');
const dialogs = [...document.querySelectorAll('dialog')];
const isModalOpen = () => dialogs.some(({ open }) => open);
const tileIcons = {
  flag: 'M4 21V4c4-3 8 3 15 0v11c-7 3-11-3-15 0',
  train: 'M5 15V6a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3ZM5 10h14M9 21l2-3m4 3-2-3M9 14h.01m6 0h.01',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm6 5v2',
  gift: 'M4 11v9h16v-9M3 7h18v4H3zM12 20V7m0 0c-4 0-6 0-6-2 0-4 6-3 6 2Zm0 0c4 0 6 0 6-2 0-4-6-3-6 2Z',
  tree: 'M12 21v-5m-4 0H6c-3 0-4-4-1-6 0-2 1-3 3-4a4 4 0 0 1 8 0c2 1 3 2 3 4 3 2 2 6-1 6H8Z',
  receipt: 'M5 3l2 2 2-2 3 2 3-2 2 2 2-2v18l-2-2-2 2-3-2-3 2-2-2-2 2V3ZM9 9h6m-6 5h6',
  siren: 'M5 18h14v3H5zM7 18v-6a5 5 0 0 1 10 0v6m-5-4v-2m0-9v1m-7 2 1 1m13-1-1 1',
  utility: 'M13 2 4 14h7l-1 8 10-12h-7l1-8Z',
};

let game = restoreGame() ?? createGame();
let preferences = restoreSettings();
let bot = null;
let timer;
let choosing = false;
let presenting = false;
let activeTab = 'roster';
let unreadLog = false;
let audio;
let engineState = 'loading';
let turnDetailSelector;
let incomingPurchase;
let lastBotOfferRound;
let businessTab = 'company';
let businessOrder;
let mobileTurnKey = '';
let mobileTurnCollapsed = false;

const turnSize = new ResizeObserver(([{ target }]) => {
  if (target.isConnected && target.dataset.mobileDock === 'open') {
    document.documentElement.style.setProperty('--turn-dock-height', `${target.offsetHeight}px`);
  }
});
const topbarSize = new ResizeObserver(([{ target }]) => {
  document.documentElement.style.setProperty('--topbar-height', `${target.offsetHeight}px`);
});
topbarSize.observe(document.querySelector('.topbar'));

const viewport = window.visualViewport;
if (viewport) {
  const syncViewport = () => {
    const lowerGap = viewport.scale === 1 ? Math.max(0, document.documentElement.clientHeight - viewport.height - viewport.offsetTop) : 0;
    turn.style.setProperty('--turn-viewport-bottom', `${lowerGap}px`);
    turn.style.setProperty('--turn-viewport-height', `${viewport.height}px`);
  };
  viewport.addEventListener('resize', syncViewport);
  viewport.addEventListener('scroll', syncViewport);
  syncViewport();
}

function avatar(id, className = '') {
  return `<span class="avatar ${className}" style="--avatar:${PEOPLE[id].color}" aria-hidden="true">${PEOPLE[id].initials}</span>`;
}

function squarePosition(index) {
  if (index <= 10) return [11, 11 - index, 'bottom'];
  if (index <= 20) return [21 - index, 1, 'left'];
  if (index <= 30) return [1, index - 19, 'top'];
  return [index - 29, 11, 'right'];
}

function building(level, compact = false) {
  if (!level) return '';
  const hotel = level === MAX_LEVEL;
  const art = hotel ? 'hotel' : 'house';
  const image = `<img src="./assets/${art}.webp" alt="" draggable="false">`;
  return `<span class="building-art level-${level}${compact ? ' miniature' : ''}" aria-hidden="true">${image.repeat(hotel ? 1 : level)}</span>`;
}

function marker(icon) {
  if (icon === 'sparkle') return '<span class="tile-glyph" aria-hidden="true">✦</span>';
  // Small monochrome tile symbols are rasterized for reuse on the board.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.scale(64 / 24, 64 / 24);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = 'black';
  ctx.stroke(new Path2D(tileIcons[icon]));
  return `<span class="tile-glyph raster-icon" aria-hidden="true" style="--mask:url('${canvas.toDataURL()}')"></span>`;
}

const tiles = BOARD.map((tile, index) => {
  const [row, col, side] = squarePosition(index);
  const district = DISTRICTS[tile.district];
  const square = document.createElement('button');
  square.type = 'button';
  square.className = `tile side-${side} type-${tile.type}${index % 10 === 0 ? ' corner' : ''}`;
  square.style.gridArea = `${row} / ${col}`;
  if (district) square.style.setProperty('--district', district.color);
  square.dataset.tile = index;
  const price = tile.price ? `<span class="tile-price">${tile.price}<span class="tile-currency"> xu</span></span>` : '';
  const extra = tile.type === 'start' ? '+200 xu' : tile.type === 'tax' ? `−${tile.amount} xu` : '';
  const label = tile.short ? `<span class="full-name">${tile.name}</span><span class="short-name">${tile.short}</span>` : tile.name;
  square.innerHTML = `<span class="tile-development"></span>${tile.icon ? marker(tile.icon) : ''}<span class="tile-name">${label}</span>${price}
    ${extra ? `<span class="tile-extra">${extra}</span>` : ''}<span class="occupants"></span><span class="owner-mark"></span>
    <span class="company-mark" aria-hidden="true"></span>`;
  board.append(square);
  return square;
});

byId('district-key').innerHTML = Object.values(DISTRICTS).map(({ color, name }) =>
  `<span><i style="--key:${color}"></i>${name}</span>`).join('');
byId('building-guide').innerHTML = LEVEL_LABELS.slice(1).map((label, i) =>
  `<div class="guide-level">${building(i + 1)}<strong>${label}</strong></div>`).join('');

function renderBoard() {
  const positions = BOARD.map(() => []);
  for (const player of game.players) if (!player.out) positions[player.position].push(player.id);
  for (const [index, square] of tiles.entries()) {
    const occupants = positions[index];
    const deed = game.deeds[index];
    const bankLevel = game.bankDeeds?.[index];
    const level = deed?.level ?? bankLevel ?? 0;
    const company = companyAt(game, index);
    const current = actorId(game);
    const isCurrent = game.phase !== 'finished' && (game.auction ? game.auction.index === index :
      !game.players[current].out && game.players[current].position === index);
    square.classList.toggle('current-space', isCurrent);
    square.classList.toggle('owned', Boolean(deed));
    square.classList.toggle('mortgaged', Boolean(deed?.mortgaged));
    square.classList.toggle('crowded', occupants.length >= 4);
    square.style.setProperty('--owner', deed ? PEOPLE[deed.owner].color : 'transparent');
    square.querySelector('.occupants').innerHTML = occupants.map((id) =>
      `<span class="pawn${current === id ? ' pawn-active' : ''}" data-seat="${id}" style="--pawn:${PEOPLE[id].color}" aria-hidden="true">${id + 1}</span>`).join('');
    square.querySelector('.owner-mark').textContent = deed ? String(deed.owner + 1) : '';
    square.querySelector('.company-mark').textContent = company ? '▥' : '';
    const development = square.querySelector('.tile-development');
    if (development.dataset.level !== String(level)) {
      development.dataset.level = level;
      development.innerHTML = building(level, true);
    }
    const owner = deed ? `, chủ sở hữu ${PEOPLE[deed.owner].name}` : bankLevel !== undefined ? ', ngân hàng đã thu hồi' : '';
    const people = occupants.length ? `, có ${occupants.map((id) => PEOPLE[id].name).join(', ')}` : '';
    const developmentLabel = level ? `, ${LEVEL_LABELS[level]}` : deed?.mortgaged ? ', đang thế chấp' : '';
    const office = company ? `, trụ sở công ty cấp ${company.level}` : '';
    square.setAttribute('aria-label', `${BOARD[index].name}${BOARD[index].price ? `, ${money(BOARD[index].price)}` : ''}${owner}${developmentLabel}${office}${people}`);
  }
}

function actionButton(type, text, options = {}) {
  const { primary = false, index, icon = '', shortcut } = options;
  return `<button type="button" class="button ${primary ? 'button-dark primary-action' : 'button-outline secondary-action'}"
    data-action="${type}" ${index === undefined ? '' : `data-index="${index}"`}${shortcut ? ` aria-keyshortcuts="${shortcut}"` : ''}>
    ${icon ? `<span class="action-icon" aria-hidden="true">${icon}</span>` : ''}<span>${text}</span>
    ${shortcut ? `<kbd aria-hidden="true">${shortcut}</kbd>` : ''}</button>`;
}

const constructionLabels = { house: 'Xây nhà', hotel: 'Xây khách sạn' };
const constructionKind = (index) => game.deeds[index].level === MAX_LEVEL - 1 ? 'hotel' : 'house';

function constructionOptions() {
  return financeActions(game, 0).filter(({ type }) => type === 'build');
}

function renderConstruction() {
  if (game.players[0].out || engineState !== 'ready') return '';
  const options = constructionOptions();
  const groups = Object.entries(districts).flatMap(([id, indexes]) => {
    const missing = indexes.filter((index) => game.deeds[index]?.owner !== 0);
    if (missing.length === indexes.length) return [];
    const { name, color } = DISTRICTS[id];
    const heading = `<div class="color-set-heading"><strong><i style="--key:${color}" aria-hidden="true"></i>${name}</strong>
      <span aria-label="Sở hữu ${indexes.length - missing.length} trên ${indexes.length} ô">${indexes.length - missing.length}/${indexes.length}</span></div>`;
    const blockingDeeds = missing.length ? missing : indexes.filter((index) => game.deeds[index].mortgaged);
    if (blockingDeeds.length) {
      return [`<li>${heading}<div class="color-set-missing">
        <span>${missing.length ? 'Còn thiếu' : 'Cần chuộc'}</span>
        <div>${blockingDeeds.map((index) => {
          const owner = game.deeds[index]?.owner;
          const note = missing.length ? (owner === undefined ? 'Còn trống' : `Của ${PEOPLE[owner].name}`) : money(redemptionCost(index));
          return `<button class="missing-deed" type="button" data-turn-deed="${index}" aria-haspopup="dialog">
            <strong>${BOARD[index].name}</strong><small>${note}</small></button>`;
        }).join('')}</div></div></li>`];
    }
    return [`<li>${heading}<p class="color-set-status">${constructionStatus(indexes, options)}</p></li>`];
  });

  const buttons = Object.entries(constructionLabels).filter(([kind]) =>
    options.some(({ index }) => constructionKind(index) === kind)).map(([kind, label]) =>
    `<button type="button" class="button button-outline build-shortcut" data-construction="${kind}" aria-haspopup="dialog">
      ${building(kind === 'hotel' ? MAX_LEVEL : 1, true)}${label}</button>`).join('');
  return `<section class="turn-construction" aria-labelledby="turn-color-sets">
    ${buttons ? `<div class="construction-shortcuts">${buttons}</div>` : ''}
    <h3 id="turn-color-sets">Bộ màu của bạn</h3>
    ${groups.length ? `<ul class="color-sets">${groups.join('')}</ul>` :
      '<p class="color-set-status">Mua đủ một bộ màu để xây nhà.</p>'}
    </section>`;
}

function constructionStatus(indexes, options) {
  const option = options.find(({ index }) => indexes.includes(index));
  if (option) return constructionKind(option.index) === 'hotel' ? 'Có thể xây khách sạn' : 'Có thể xây nhà';
  const level = Math.min(...indexes.map((index) => game.deeds[index].level));
  if (level === MAX_LEVEL) return 'Đã xây khách sạn trên cả bộ';
  if (game.debt) return game.debt.payer === 0 ? 'Thanh toán khoản nợ để xây tiếp' : 'Đang xử lý khoản nợ trong ván';
  if (game.auction?.sites) return 'Đang đấu giá công trình';
  const { houses, hotels } = stock(game);
  if (level === MAX_LEVEL - 1 ? hotels === 0 : houses === 0) {
    return level === MAX_LEVEL - 1 ? 'Ngân hàng hết khách sạn' : 'Ngân hàng hết nhà';
  }
  const cost = Math.min(...indexes.filter((index) => game.deeds[index].level === level).map(buildCost));
  return `Cần thêm ${money(cost - game.players[0].cash)} để xây tiếp`;
}

function updateMobileTurn(isHuman) {
  const { phase, round, doubles, auction, debt } = game;
  const key = engineState !== 'ready' ? '' : phase === 'finished' ? 'finished' : isHuman ?
    [round, phase, doubles, game.players[0].position, auction?.bid, auction?.inviting?.length, debt?.amount, debt?.overdraft, game.dividend].join(':') : '';
  if (key !== mobileTurnKey) mobileTurnCollapsed = false;
  mobileTurnKey = key;
  return Boolean(key);
}

function paintTurn(content, { dock = false, construction = '' } = {}) {
  const dockState = dock ? (mobileTurnCollapsed ? 'collapsed' : 'open') : 'off';
  turnSize.disconnect();
  turn.innerHTML = `<div class="turn-workspace" id="turn-workspace" data-mobile-dock="${dockState}">${content}
    ${dock ? `<button type="button" class="button button-plain mobile-turn-collapse" data-mobile-turn="collapse"
      aria-label="Thu gọn bảng lượt chơi" aria-controls="turn-workspace"><span aria-hidden="true">⌄</span></button>` : ''}
    </div>${construction}
    ${dock ? `<button type="button" class="button button-dark mobile-turn-restore" data-mobile-turn="expand"
      aria-controls="turn-workspace" aria-expanded="${dockState === 'open'}"><span aria-hidden="true">⌃</span> Mở bảng lượt chơi</button>` : ''}`;
  if (dock) {
    const workspace = byId('turn-workspace');
    const shortcuts = turn.querySelector('.construction-shortcuts');
    if (shortcuts) workspace.querySelector('.mobile-turn-collapse').before(shortcuts);
    turnSize.observe(workspace);
  }
}

function renderTurn() {
  const focused = turn.contains(document.activeElement) ? document.activeElement : null;
  const { phase, dice } = game;
  const current = actorId(game);
  const player = game.players[current];
  const person = PEOPLE[current];
  const tile = BOARD[player.position];
  const isHuman = current === 0;
  const dock = updateMobileTurn(isHuman);
  if (engineState === 'failed') {
    paintTurn(`<div class="turn-heading"><h2>Không tải được WebAssembly</h2></div>
      <p>Thử tải lại bộ tính toán để tiếp tục ván chơi.</p>
      <button class="button button-dark" type="button" data-retry>Tải lại</button>`);
    return;
  }

  if (phase === 'finished') {
    const winner = standings(game)[0];
    paintTurn(`<div class="turn-heading">${avatar(winner.id, 'hero-avatar')}
      <div><h2>${winner.id === 0 ? 'Bạn thắng ván!' : `${PEOPLE[winner.id].name} thắng ván!`}</h2>
      <p class="turn-subtitle">${money(winner.worth)} tổng tài sản</p></div></div>
      <div class="turn-actions finished-actions"><button type="button" class="button button-dark primary-action" data-results>Xem kết quả</button></div>`, { dock });
    if (focused) turn.querySelector('[data-results]').focus({ preventScroll: true });
    return;
  }

  const available = legalActions(game);
  let actions = '';
  let title = isHuman ? 'Lượt của bạn' : `Lượt của ${person.name}`;
  let notice = player.jailed ? `Trong tù · ${player.jailTurns}/3 lần tung` : `Đang ở ô ${tile.name}`;
  let center = diceTray(dice);
  if (phase === 'roll' && game.doubles) notice = 'Tung đôi · Được gieo thêm';
  if (phase === 'auction') {
    const { index, bid, leader, sites, hotel, inviting } = game.auction;
    const bankLevel = sites ? 0 : game.bankDeeds?.[index];
    const unit = hotel ? 'Khách sạn' : 'Nhà';
    title = inviting ? `${unit} cuối cùng` : `Đấu giá · ${sites ? unit : BOARD[index].name}`;
    notice = inviting ? `Đăng ký mua · ${person.name}` : isHuman ? 'Đến lượt bạn đặt giá' : `Đến lượt ${person.name} đặt giá`;
    center = inviting ? `<div class="finance-summary"><strong>${unit}</strong><small>Ngân hàng đấu giá nếu có nhiều người đăng ký.</small></div>` :
      `<div class="finance-summary"><span>${leader === null ? 'Giá mở' : `Giá dẫn đầu · ${PEOPLE[leader].name}`}</span><strong>${money(bid || 10)}</strong>
        ${bankLevel ? `<small>Kèm ${LEVEL_LABELS[bankLevel].toLowerCase()} trên đất</small>` : ''}</div>`;
  }
  if (phase === 'debt') {
    const gap = debtShortfall(game);
    title = isHuman ? (game.debt.overdraft ? 'Khất nợ đến hạn' : 'Thanh toán khoản nợ') : `${person.name} đang huy động vốn`;
    notice = game.debt.receiver === null ? 'Chủ nợ · Ngân hàng' : `Chủ nợ · ${PEOPLE[game.debt.receiver].name}`;
    center = `<div class="finance-summary debt-summary"><span>Cần trả</span><strong>${money(game.debt.overdraft ? gap : game.debt.amount)}</strong>
      <small>${escapeHTML(game.debt.reason)}</small>
      <small>Tiền mặt ${money(player.cash)} · Thiếu ${money(gap)}</small>
      ${player.overdraftUntil === undefined ? '' : `<small>Hạn khất nợ · Vòng ${player.overdraftUntil}</small>`}</div>`;
  }
  if (phase === 'dividend') {
    const { market } = game.business;
    const quote = market.quotes[game.dividend];
    const { cash, shares, price, profitRate, stockArrears, personalCash, personalShares } =
      dividendPreview(market, game.dividend, 0);
    title = `Cổ tức · ${quote.symbol}`;
    notice = `${quote.name} · Vòng ${game.round}`;
    const rate = profitRate.toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 2 });
    center = `<div class="finance-summary debt-summary"><span>Lợi nhuận kỳ ${money(quote.profit)} · Tỷ suất ${rate}</span>
      ${cash || shares ? `<strong>${money(cash)} hoặc ${integer.format(shares)} cổ mới</strong>
        <small>${quote.capital >= cash ? `Trả tiền mặt · Bạn nhận ${money(personalCash)}` :
          `Vốn công ty ${money(quote.capital)} chưa đủ trả tiền mặt`}</small>
        <small>Trả cổ phiếu · Bạn nhận ${integer.format(personalShares)} cổ · Giá ${money(quote.price)} → ${money(price)}</small>
        ${quote.arrears || stockArrears ? `<small>Phải trả kỳ này · Đã gồm khoản hoãn và lãi (${money(quote.arrears)} hoặc ${integer.format(stockArrears)} cổ)</small>` :
          '<small>Có thể hoãn một kỳ, cộng 10% vào mức chi trả kỳ sau.</small>'}` :
        '<strong>Kỳ này không phát sinh cổ tức</strong>'}</div>`;
  }
  if (isHuman && engineState === 'ready') {
    if (phase === 'roll') {
      actions = actionButton('roll', player.jailed ? 'Thử tung đôi' : 'Tung xúc xắc', { primary: true, icon: '⚄', shortcut: 'R' });
      if (available.some(({ type }) => type === 'bail')) actions += actionButton('bail', `Ra tù · ${money(BAIL)}`);
      if (available.some(({ type }) => type === 'release')) actions += actionButton('release', 'Dùng thẻ ra tù');
      if (game.business) actions += '<button type="button" class="button button-outline secondary-action mobile-finance" data-turn-finance aria-haspopup="dialog">Tài chính</button>';
    } else if (phase === 'buy') {
      notice = `${tile.name} đang chờ chủ mới`;
      const label = { property: 'Mua đất', station: 'Mua ga', utility: 'Mua tiện ích' }[tile.type];
      if (available.some(({ type }) => type === 'buy')) {
        actions = actionButton('buy', `${label} · ${money(tile.price)}`, { primary: true, index: player.position });
      }
      actions += actionButton('pass', 'Đấu giá');
    } else if (phase === 'auction') {
      const offers = available.filter(({ type }) => type === 'bid');
      const bid = offers[0];
      const join = available.find(({ type }) => type === 'joinBuilding');
      const sites = offers.length > 1 ? `<label><span>Ô đặt công trình</span><select name="index">${offers.map(({ index }) =>
        `<option value="${index}">${BOARD[index].name}</option>`).join('')}</select></label>` :
        `<input type="hidden" name="index" value="${bid?.index ?? ''}">`;
      actions = join ? actionButton('joinBuilding', 'Đăng ký mua', { primary: true, index: join.index }) + actionButton('withdraw', 'Không mua') :
        `${bid ? `<form class="bid-form" id="bid-form">${sites}
        <label><span>Giá của bạn</span><input name="amount" type="number" min="${bid.min}" max="${bid.max}" value="${bid.min}" required></label>
        <button type="submit" class="button button-dark">Trả giá</button>
        </form>` : ''}${actionButton('withdraw', 'Rút khỏi đấu giá')}`;
    } else if (phase === 'debt') {
      if (available.some(({ type }) => type === 'pay')) {
        actions = actionButton('pay', 'Thanh toán', { primary: true });
      } else {
        const canDefer = available.some(({ type }) => type === 'deferDebt');
        const canLiquidate = available.some(({ type }) => ['sell', 'clearDistrict', 'mortgage'].includes(type));
        const collateral = available.find(({ type }) => type === 'surrenderCollateral');
        if (canDefer) {
          const until = player.overdraftUntil;
          actions = actionButton('deferDebt', until ? `Khất nợ đến vòng ${until}` : `Khất nợ ${OVERDRAFT_ROUNDS} vòng`, { primary: true });
        }
        if (canLiquidate) {
          const style = canDefer ? 'button-outline secondary-action' : 'button-dark primary-action';
          actions += `<button type="button" class="button ${style}" data-manage>Bán hoặc thế chấp</button>`;
        }
        if (available.some(({ business }) => business)) {
          const style = canDefer || canLiquidate ? 'button-outline secondary-action' : 'button-dark primary-action';
          actions += `<button type="button" class="button ${style}" data-business-funding>Huy động vốn</button>`;
        }
        if (collateral) {
          actions += `<button type="button" class="button button-outline secondary-action" data-surrender="${collateral.index}">Giao tài sản bảo đảm</button>`;
        }
        if (available.some(({ type }) => type === 'bankrupt')) {
          actions += '<button type="button" class="button button-outline secondary-action" data-bankrupt>Xác nhận phá sản</button>';
        }
      }
    } else if (phase === 'dividend') {
      actions = available.map(({ type, index }, option) =>
        actionButton(type, DIVIDEND_LABELS[type], { index, primary: option === 0 })).join('');
    } else {
      actions = actionButton('end', game.doubles ? 'Tiếp tục lượt' : 'Kết thúc lượt', { primary: true, icon: '→' });
    }
  } else {
    actions = `<div class="waiting"><span class="waiting-dot" aria-hidden="true"></span>
      ${engineState === 'loading' ? 'Đang tải bộ tính toán…' : `${person.name} đang quyết định…`}</div>`;
  }
  const showLastEvent = (phase === 'buy' || phase === 'end') && game.log[0]?.player === current;
  paintTurn(`<div class="turn-heading">${avatar(current, 'hero-avatar')}
    <div class="turn-identity"><h2>${title}</h2><p class="turn-subtitle">${notice}</p></div>
    ${isHuman ? '' : '<span class="turn-tag">BOT</span>'}</div>${center}
    ${showLastEvent ? `<p class="event-note">${escapeHTML(game.log[0].text)}</p>` : ''}
    <div class="turn-actions">${actions}</div>`, { dock, construction: renderConstruction() });
  if (focused) {
    const { construction, turnDeed, mobileTurn } = focused.dataset;
    const target = construction !== undefined ? turn.querySelector(`[data-construction="${construction}"]`) :
      turnDeed !== undefined ? turn.querySelector(`[data-turn-deed="${turnDeed}"]`) :
        mobileTurn ? turn.querySelector(`[data-mobile-turn="${mobileTurn}"]`) : null;
    (target?.getClientRects().length ? target : turn.querySelector('.turn-actions button, .construction-shortcuts button, .turn-construction button'))
      ?.focus({ preventScroll: true });
  }
}

const rankingHeading = '<div class="ranking-heading"><span>Hạng</span><span>Tiền mặt (tổng tài sản)</span></div>';

function rankingMoney(id, worth) {
  return `<span class="player-money"><strong><span class="sr-only">Tiền mặt </span>${money(game.players[id].cash)}</strong>
    <span class="player-worth"><span class="sr-only">Tổng tài sản </span><span aria-hidden="true">(</span>${money(worth)}<span aria-hidden="true">)</span></span></span>`;
}

function renderRoster() {
  const focused = roster.contains(document.activeElement) ? document.activeElement.dataset.player : undefined;
  const current = actorId(game);
  const rows = standings(game).map(({ id, worth, out }, index) => {
    const player = game.players[id];
    const person = PEOPLE[id];
    const active = id === current && game.phase !== 'finished';
    const companies = game.business?.companies[id] ?? [];
    const [company] = companies;
    const companyNote = companies.length > 1 ? `${companies.length} công ty` : company &&
      `${COMPANY_TYPES[company.type]} · ${SECTORS[company.sector].name} · Cấp ${company.level}`;
    const note = out ? 'Phá sản' : player.overdraftUntil ? `Hạn nợ vòng ${player.overdraftUntil}` :
      player.jailed ? 'Trong tù' : companyNote || (id === 0 ? 'Người chơi' : person.style);
    return `<li><button type="button" class="player-row${active ? ' active-player' : ''}${out ? ' bankrupt' : ''}" data-player="${id}">
      <span class="player-rank"><span class="sr-only">Hạng </span>${index + 1}</span>${avatar(id)}
      <span class="player-label"><strong>${person.name}${active ? '<i class="active-led" aria-label="Đang chơi"></i>' : ''}</strong><small>${note}</small></span>
      ${rankingMoney(id, worth)}</button></li>`;
  }).join('');
  roster.innerHTML = `${rankingHeading}<ol class="ranking-list" role="list">${rows}</ol>`;
  if (focused !== undefined) roster.querySelector(`[data-player="${focused}"]`)?.focus({ preventScroll: true });
  const scrollTop = gameLog.scrollTop;
  gameLog.innerHTML = game.log.map((entry) => `<div class="log-entry">${avatar(entry.player, 'log-avatar')}
    <div><p>${escapeHTML(entry.text)}</p><small>Vòng ${entry.round}</small></div></div>`).join('');
  gameLog.scrollTop = activeTab === 'log' ? 0 : scrollTop;
  byId('log-dot').hidden = !unreadLog;
}

function render() {
  const player = game.players[0];
  const cash = money(player.cash);
  const worth = money(netWorth(game, 0));
  if (myCash.textContent !== cash) myCash.textContent = cash;
  if (myNetWorth.textContent !== worth) myNetWorth.textContent = worth;
  myCash.classList.toggle('overdrawn', player.cash < 0);
  myDebtDeadline.hidden = player.overdraftUntil === undefined;
  if (!myDebtDeadline.hidden) myDebtDeadline.textContent = `Hạn vòng ${player.overdraftUntil}`;
  byId('round-label').textContent = `Vòng ${game.round}`;
  byId('bot-count').textContent = `${game.players.length - 1} bot`;
  byId('player-count').textContent = game.players.length;
  const { houses, hotels } = stock(game);
  byId('building-stock').innerHTML = `Kho ngân hàng <strong>${houses} nhà</strong><span>·</span><strong>${hotels} khách sạn</strong>`;
  byId('market').disabled = game.players[0].out || game.phase === 'finished' || game.phase === 'auction';
  byId('business-mode').hidden = !game.business;
  byId('business-rules').hidden = !game.business;
  openBusinessButton.hidden = !game.business;
  if (game.business) {
    const warnings = ownMarginWarning();
    const upcoming = game.business.loans[0].filter(({ due }) => due <= game.round + 1).length;
    byId('business-launch-note').textContent = warnings ? `Thiếu ký quỹ ${money(warnings)}` :
      upcoming ? `${upcoming} khoản vay sắp đến hạn` : 'Công ty · Vay vốn · Cổ phiếu';
    openBusinessButton.classList.toggle('has-business-alert', Boolean(warnings || upcoming));
  }
  renderBoard();
  renderTurn();
  renderRoster();
}

const speedValue = byId('speed-value');
const soundButton = byId('sound');
function renderPreferences() {
  speedValue.textContent = `${preferences.speed}×`;
  soundButton.setAttribute('aria-pressed', preferences.sound);
  soundButton.setAttribute('aria-label', preferences.sound ? 'Tắt âm thanh' : 'Bật âm thanh');
  soundButton.title = preferences.sound ? 'Tắt âm thanh' : 'Bật âm thanh';
  byId('help').title = 'Luật chơi';
}

function ownMarginWarning() {
  return game.business.market.quotes.reduce((sum, _, index) => sum + (marginInfo(game.business.market, 0, index)?.shortfall ?? 0), 0);
}

function selectedBusinessOrder(options) {
  return options.find(({ type, index }) => type === businessOrder?.type && index === businessOrder.index);
}

function renderBusiness(feedback = '') {
  const options = businessActions(game, 0);
  const order = selectedBusinessOrder(options);
  if (!order) businessOrder = undefined;
  byId('business-content').innerHTML = businessDashboard(game, businessTab, options, order, money);
  const message = byId('business-feedback');
  message.textContent = feedback;
  message.hidden = !feedback;
}

function showBusiness(tab) {
  if (!game.business || presenting) return;
  const overdue = game.business.loans[0].some(({ due }) => due <= game.round + 1);
  businessTab = tab ?? (ownMarginWarning() ? 'stocks' : overdue ? 'loans' : businessTab);
  businessOrder = undefined;
  renderBusiness();
  openModal(businessDialog);
}

function submitBusiness(action) {
  const revision = game.revision;
  try {
    apply(action);
    if (game.revision === revision) return;
    businessOrder = undefined;
    if (game.players[0].out) {
      businessDialog.close();
      return;
    }
    renderBusiness(game.log[0].text);
    byId('business-content').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  } catch (error) {
    byId('business-feedback').textContent = error.message;
    byId('business-feedback').hidden = false;
  }
}

openBusinessButton.addEventListener('click', () => showBusiness());
businessDialog.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const { businessTab: tab, businessDeal: type, businessOrder: order, index } = button.dataset;
  if (Object.hasOwn(BUSINESS_TABS, tab)) {
    businessTab = tab;
    businessOrder = undefined;
    renderBusiness();
    byId('business-content').querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  if (order) {
    businessOrder = { type: order, index: Number(index) };
    renderBusiness();
    byId('business-order')?.elements.amount.focus();
  }
  if (button.matches('[data-cancel-business-order]')) {
    const canceled = businessOrder;
    businessOrder = undefined;
    renderBusiness();
    byId('business-content').querySelector(`[data-business-order="${canceled.type}"][data-index="${canceled.index}"]`)?.focus();
  }
  if (type) submitBusiness({ type, index: Number(index) });
});
function formationAction(form) {
  const { index, sector, companyType, shares, issuePrice } = form.elements;
  return { type: 'foundCompany', index: Number(index.value), sector: Number(sector.value),
    companyType: companyType.value, shares: shares.valueAsNumber, issuePrice: issuePrice.valueAsNumber };
}

businessDialog.addEventListener('input', (event) => {
  const form = event.target.form;
  if (form?.id === 'company-formation') {
    const site = Number(form.elements.index.value);
    const option = businessActions(game, 0).find(({ type, index }) => type === 'foundCompany' && index === site);
    const companyType = form.elements.companyType;
    const listing = companyType.querySelector('option[value="public"]');
    listing.disabled = !(option && companyFormation(option, { companyType: 'public' }));
    const resetToPrivate = listing.disabled && companyType.value === 'public';
    if (resetToPrivate) companyType.value = 'private';
    const action = formationAction(form);
    const listed = action.companyType === 'public';
    form.querySelector('[data-ipo-fields]').hidden = !listed;
    form.elements.shares.disabled = form.elements.issuePrice.disabled = !listed;
    const formation = option && companyFormation(option, action);
    form.querySelector('[type="submit"]').disabled = !formation;
    const capital = listed ? action.shares * action.issuePrice : COMPANY_COSTS[0];
    byId('company-formation-estimate').textContent = resetToPrivate ?
      `Đã chọn Công ty TNHH. Trụ sở công ty cổ phần cần nhà cấp ${COMPANY_SITE_LEVELS.public} trở lên. Vốn thành lập ${money(capital)}.` :
      !Number.isFinite(capital) ? 'Nhập số cổ phiếu và giá phát hành.' :
      `Vốn thành lập ${money(capital)}.${formation ? (listed ? ` Bạn nắm giữ toàn bộ ${action.shares} cổ phiếu. Kho sàn ban đầu có 0 cổ.` : '') :
        capital > game.players[0].cash ? ` Thiếu ${money(capital - game.players[0].cash)} tiền mặt.` : ' Kiểm tra số cổ phiếu và giá phát hành.'}`;
    return;
  }
  if (event.target.name !== 'amount') return;
  const option = selectedBusinessOrder(businessActions(game, 0));
  if (option) byId('business-order-estimate').textContent = businessOrderPreview(game, option, event.target.valueAsNumber, money);
});
businessDialog.addEventListener('submit', (event) => {
  if (event.target.id === 'company-formation') {
    event.preventDefault();
    submitBusiness(formationAction(event.target));
    return;
  }
  if (event.target.id !== 'business-order') return;
  event.preventDefault();
  const option = selectedBusinessOrder(businessActions(game, 0));
  if (option) submitBusiness({ type: option.type, index: option.index, amount: event.target.elements.amount.valueAsNumber });
});

function chime(type) {
  if (!preferences.sound || !globalThis.AudioContext) return;
  audio ??= new AudioContext();
  if (audio.state === 'suspended') audio.resume().catch(() => {});
  const notes = type === 'buy' || type === 'build' ? [523, 659, 784] : type === 'roll' ? [260, 390] : [440];
  const start = audio.currentTime;
  for (const [index, hz] of notes.entries()) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const when = start + index * 0.07;
    oscillator.type = 'sine';
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(0.055, when);
    gain.gain.exponentialRampToValueAtTime(0.001, when + 0.12);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(when);
    oscillator.stop(when + 0.13);
  }
}

async function presentTurn(before, timeline) {
  const roll = timeline.find(({ type }) => type === 'dice');
  const movements = timeline.filter(({ type }) => type !== 'dice');
  const { player } = timeline[0];
  const name = PEOPLE[player].name;
  const speed = player === 0 ? 1 : preferences.speed;
  const construction = turn.querySelector('.turn-construction');
  paintTurn(`<div class="turn-heading">${avatar(player, 'hero-avatar')}
    <div class="turn-identity"><h2>${player ? `Lượt của ${name}` : 'Lượt của bạn'}</h2>
    <p class="turn-subtitle">${BOARD[before.players[player].position].name}</p></div>
    ${player ? '<span class="turn-tag">BOT</span>' : ''}</div>${diceTray(before.dice)}
    <div class="turn-actions"><p class="waiting motion-status">${roll ? 'Đang tung xúc xắc…' : 'Đang di chuyển…'}</p></div>`, { dock: player === 0 });
  if (construction) {
    construction.inert = true;
    turn.append(construction);
  }
  if (roll) await tossDice(turn.querySelector('.dice-tray'), roll.values, speed);
  if (movements.length && canAnimate()) {
    turn.querySelector('.motion-status').textContent = 'Đang di chuyển…';
    const location = turn.querySelector('.turn-subtitle');
    await movePawn(board, tiles, { id: player, color: PEOPLE[player].color }, movements, speed, (index) => {
      location.textContent = BOARD[index].name;
    });
  }
}

function commit(updated, type, timeline = []) {
  const before = game;
  const olderEntry = before.log[0];
  const previous = actorId(before);
  game = updated;
  saveGame(game);
  if (activeTab !== 'log' && (game.log[0].text !== olderEntry?.text || game.log[0].round !== olderEntry?.round)) unreadLog = true;
  const built = updated.deeds.flatMap((deed, index) =>
    deed?.level > (before.deeds[index]?.level ?? before.bankDeeds?.[index] ?? 0) ? [index] : []);
  chime(built.length ? 'build' : type);

  function finish() {
    render();
    for (const index of built) {
      const deed = game.deeds[index];
      revealConstruction(tiles[index], deed.level === MAX_LEVEL, deed.owner === 0 ? 1 : preferences.speed);
    }
    const actor = actorId(game);
    if (previous === 0 || actor === 0 || game.phase === 'finished') {
      byId('announcement').textContent = game.phase === 'finished' ? game.log[0].text :
        previous !== actor ? `Lượt của ${PEOPLE[actor].name}.` : game.log[0].text;
    }
    schedule();
  }

  if (!timeline.length || !canAnimate()) {
    finish();
    return;
  }

  clearTimeout(timer);
  presenting = true;
  const hadTurnFocus = turn.contains(document.activeElement);
  const locked = [board, roster, byId('new-game'), byId('portfolio'), byId('market'), openBusinessButton];
  for (const control of locked) control.inert = true;
  board.setAttribute('aria-busy', 'true');
  presentTurn(before, timeline).catch((error) => console.error('Chuyển động bàn cờ:', error)).finally(() => {
    for (const control of locked) control.inert = false;
    board.removeAttribute('aria-busy');
    presenting = false;
    finish();
    if (hadTurnFocus && document.activeElement === document.body && !isModalOpen()) {
      turn.querySelector('button')?.focus({ preventScroll: true });
    }
  });
}

function apply(action, snapshot = game) {
  if (presenting) return;
  const timeline = [];
  commit(play(snapshot, action, Math.random, timeline), action.type, timeline);
}

function schedule() {
  clearTimeout(timer);
  if (!bot || choosing || presenting || actorId(game) === 0 || game.phase === 'finished' || isModalOpen()) return;
  const wait = { roll: 610, buy: 480, auction: 285, debt: 325, dividend: 490, end: 335 }[game.phase];
  timer = setTimeout(async () => {
    const snapshot = game;
    choosing = true;
    let action;
    let next;
    let offer;
    try {
      action = await chooseBotAction(bot, snapshot);
      if (action?.type === 'end') {
        if (lastBotOfferRound !== snapshot.round) offer = bot.suggestPlayerPurchase(snapshot);
        if (!offer) next = bot.suggestTrade(snapshot);
      }
    } catch (error) {
      console.error('Bot:', error);
      action = legalActions(snapshot)[0];
    } finally {
      choosing = false;
    }
    if (action && game === snapshot && !isModalOpen()) {
      if (offer) {
        lastBotOfferRound = snapshot.round;
        incomingPurchase = { snapshot, offer };
        showBotPurchase(offer);
      } else apply(action, next ?? snapshot);
    } else schedule();
  }, wait / preferences.speed);
}

async function startEngine() {
  const engine = byId('engine-status');
  engineState = 'loading';
  engine.innerHTML = '<i></i> Đang tải WebAssembly';
  engine.classList.remove('engine-ready');
  renderTurn();
  try {
    const { projectedRisk, scoreActions } = await loadEngine();
    bot = createModelBot(projectedRisk, scoreActions);
    engineState = 'ready';
    engine.innerHTML = scoreActions ? '<i></i> WebAssembly · Model bot' : '<i></i> WebAssembly';
    engine.classList.add('engine-ready');
  } catch (error) {
    console.error(error);
    engineState = 'failed';
    engine.innerHTML = '<i></i> Lỗi WebAssembly';
  }
  renderTurn();
  schedule();
}

function openModal(dialog) {
  clearTimeout(timer);
  dialog.showModal();
}

function detail(title, subtitle, contents) {
  details.innerHTML = `<div class="dialog-title"><div>${subtitle ? `<p class="eyebrow">${subtitle}</p>` : ''}<h2 id="details-title">${title}</h2></div>
    <button type="button" class="dialog-close" data-close aria-label="Đóng">×</button></div>${contents}`;
  if (details.open) details.querySelector('[data-close]').focus();
  else openModal(details);
}

function chooseConstruction(kind, builtIndex) {
  const options = constructionOptions().filter(({ index }) => constructionKind(index) === kind);
  const built = game.deeds[builtIndex];
  const confirmation = built ? `<p class="build-confirmation" role="status">${building(built.level, true)}
    <span>Đã xây ${LEVEL_LABELS[built.level].toLowerCase()} tại <strong>${BOARD[builtIndex].name}</strong>.</span></p>` : '';
  const list = options.map(({ index }) => {
    const tile = BOARD[index];
    const level = game.deeds[index].level + 1;
    return `<li><button type="button" class="construction-choice" data-finance="build" data-index="${index}" data-construction-choice="${kind}"
      aria-label="Xây ${LEVEL_LABELS[level].toLowerCase()} tại ${tile.name}, ${money(buildCost(index))}">
      ${building(level, true)}<span><strong>${tile.name}</strong><small>${DISTRICTS[tile.district].name} · ${LEVEL_LABELS[level]}</small></span>
      <strong>${money(buildCost(index))}</strong></button></li>`;
  }).join('');
  detail(constructionLabels[kind], '', `${confirmation}
    ${list ? `<ul class="asset-list">${list}</ul>` : '<p class="detail-copy">Hiện chưa có ô phù hợp để xây tiếp.</p>'}
    <div class="dialog-actions"><button type="button" class="button button-outline" data-close>Hoàn tất</button></div>`);
  if (built) revealConstruction(details.querySelector('.build-confirmation'), built.level === MAX_LEVEL);
}

const descriptions = {
  start: `Mỗi lần đi qua hoặc dừng tại đây, bạn nhận ${money(GO_BONUS)}.`,
  chance: 'Rút một thẻ Cơ hội và thực hiện nội dung trên thẻ.',
  fund: 'Rút một thẻ Quỹ phố và thực hiện nội dung trên thẻ.',
  park: 'Ô nghỉ. Người chơi có thể kết thúc lượt tại đây.',
  jail: 'Dừng ở đây theo lượt đi thì chỉ ghé thăm. Người bị đưa vào tù có tối đa ba lượt để tung đôi.',
  goJail: 'Đi thẳng tới ô Thăm tù và kết thúc lượt. Bạn có thể dùng thẻ, nộp phí hoặc thử tung đôi ở lượt sau.',
};

function assetButtons(index) {
  const labels = {
    build: `Xây ${LEVEL_LABELS[(game.deeds[index]?.level ?? 0) + 1]?.toLowerCase()} · ${money(buildCost(index))}`,
    sell: `Bán công trình · +${money(Math.floor(buildCost(index) / 2))}`,
    clearDistrict: 'Thanh lý công trình cả bộ',
    mortgage: `Thế chấp · +${money(mortgageValue(index))}`,
    redeem: `Chuộc · ${money(redemptionCost(index))}`,
  };
  return financeActions(game, 0).filter((action) => action.index === index).map(({ type }) =>
    `<button type="button" class="button ${type === 'build' ? 'button-dark' : 'button-outline'}" data-finance="${type}" data-index="${index}">${labels[type]}</button>`).join('');
}

function inspectTile(index, justBuilt = false) {
  const tile = BOARD[index];
  const deed = game.deeds[index];
  const district = DISTRICTS[tile.district];
  const here = game.players.filter((p) => !p.out && p.position === index);
  const bankLevel = game.bankDeeds?.[index];
  const level = deed?.level ?? bankLevel ?? 0;
  const commitment = titleCommitment(game, index);
  const rent = tile.type === 'utility' ? '4× hoặc 10× xúc xắc' : money(deed ? rentAt(game, index) : tile.rent);
  const stats = tile.price ? `<dl class="stat-list">
    <div><dt>Giá niêm yết</dt><dd>${money(tile.price)}</dd></div>
    <div><dt>Chủ sở hữu</dt><dd>${deed ? PEOPLE[deed.owner].name : bankLevel !== undefined ? 'Ngân hàng đã thu hồi' : 'Còn trống'}</dd></div>
    <div><dt>Tiền thuê</dt><dd>${deed?.mortgaged ? 'Đang thế chấp' : rent}</dd></div>
    <div><dt>Giá trị thế chấp</dt><dd>${money(mortgageValue(index))}</dd></div>
    ${commitment ? `<div><dt>Tình trạng</dt><dd>${commitment}</dd></div>` : ''}
    ${district ? `<div><dt>Công trình</dt><dd>${LEVEL_LABELS[level]} ${building(level, true)}</dd></div>` : ''}
    </dl>` : `<p class="detail-copy">${tile.type === 'tax' ? `Nộp ${money(tile.amount)} cho ngân hàng.` : descriptions[tile.type]}</p>`;
  const amounts = tile.rents ? `<div class="deed-rents"><h3 class="detail-subhead">Biểu giá thuê</h3>
    <div class="deed-track">${tile.rents.slice(1).map((value, i) =>
      `<div class="guide-level ${level === i + 1 ? 'current-development' : ''}">${building(i + 1)}<strong>${LEVEL_LABELS[i + 1]}</strong><small>${money(value)}</small></div>`).join('')}</div></div>` : '';
  const actions = deed?.owner === 0 ? assetButtons(index) : '';
  const offer = deed?.owner > 0 ? propertyOffer(index, deed.owner) : '';
  const auction = bankLevel === undefined ? '' : `<p class="detail-copy">Người thắng đấu giá nhận đất${level ? ' và toàn bộ công trình trên đất' : ''}.</p>
    ${canAuctionBankDeed(game, 0, index) ? `<div class="dialog-actions asset-actions">
      <button type="button" class="button button-dark" data-bank-auction="${index}">Mở đấu giá</button></div>` : ''}`;
  detail(tile.name, district?.name ?? ({ station: 'Nhà ga', utility: 'Tiện ích' }[tile.type] ?? 'Ô đặc biệt'),
    stats + offer + auction + amounts + (actions ? `<div class="dialog-actions asset-actions">${actions}</div>` : '') +
    (here.length ? `<p class="detail-copy"><strong>Đang ở đây</strong> · ${here.map((p) => PEOPLE[p.id].name).join(', ')}</p>` : ''));
  if (justBuilt) revealConstruction(details.querySelector('.current-development'), level === MAX_LEVEL);
}

function propertyOffer(index, owner) {
  const restriction = tradeRestriction(game, index);
  if (restriction) return `<p class="detail-copy">${restriction}.</p>`;
  const cash = availableCash(game.players[0]);
  if (byId('market').disabled || !cash) return '';
  return `<form id="property-offer" data-partner="${owner}" data-index="${index}">
    <div class="dialog-actions asset-actions bid-form">
      <label class="trade-cash"><span>Giá đề nghị (xu)</span><input type="number" name="amount" min="1" max="${cash}" value="${Math.min(BOARD[index].price, cash)}" required></label>
      <button type="submit" class="button button-dark">Trả giá mua lại</button>
    </div>
    <p class="field-note" role="status" id="trade-feedback"></p>
  </form>`;
}

function inspectPlayer(id) {
  const player = game.players[id];
  const assets = assetsOf(game, id);
  const financial = new Set(financeActions(game, id).map(({ index }) => index));
  const liquidating = game.debt?.payer === id && debtShortfall(game) > 0;
  const relevant = liquidating ? assets.filter((index) => financial.has(index)) : assets;
  const companies = game.business?.companies[id] ?? [];
  const debt = game.business?.loans[id].reduce((sum, loan) => sum + loan.principal, 0);
  const holdings = game.business?.market.holdings[id].map((qty, index) =>
    qty + (game.business.market.margins[id][index]?.shares ?? 0));
  detail(id ? PEOPLE[id].name : 'Danh mục của bạn', id ? 'NHÀ ĐẦU TƯ BOT' : '', `<dl class="stat-list">
      <div><dt>Tiền mặt</dt><dd>${money(player.cash)}</dd></div><div><dt>Tổng tài sản</dt><dd>${money(netWorth(game, id))}</dd></div>
      <div><dt>Vị trí</dt><dd>${player.out ? 'Đã phá sản' : BOARD[player.position].name}</dd></div>
      ${player.overdraftUntil ? `<div><dt>Khất nợ</dt><dd>${money(-player.cash)} · Hạn vòng ${player.overdraftUntil}</dd></div>` : ''}
      ${companies.map((company) => `<div><dt>Công ty ${COMPANY_TYPES[company.type]}</dt><dd>${BOARD[company.site].name} · Cấp ${company.level}</dd></div>`).join('')}
      ${debt ? `<div><dt>Gốc vay ngân hàng</dt><dd>${money(debt)}</dd></div>` : ''}
      ${holdings?.some(Boolean) ? `<div><dt>Cổ phiếu</dt><dd>${holdings.map((qty, index) =>
        qty ? `${qty} ${game.business.market.quotes[index].symbol}` : '').filter(Boolean).join(' · ')}</dd></div>` : ''}
      ${player.cards.length ? `<div><dt>Thẻ ra tù</dt><dd>${player.cards.length}</dd></div>` : ''}</dl>
    ${id === 0 && game.business ?
      '<div class="dialog-actions"><button type="button" class="button button-outline" data-stock-portfolio>Danh mục cổ phiếu của tôi</button></div>' : ''}
    <h3 class="detail-subhead">${liquidating ? 'Tài sản có thể huy động vốn' : 'Tài sản sở hữu'}</h3>
    ${relevant.length ? `<ul class="asset-list">${relevant.map((index) => `<li><button type="button" data-inspect="${index}">
      <span>${BOARD[index].name}</span><strong>${game.deeds[index].mortgaged ? 'Đang thế chấp' :
        game.deeds[index].level ? LEVEL_LABELS[game.deeds[index].level] : 'Xem tài sản'}</strong></button></li>`).join('')}</ul>` :
    '<p class="detail-copy">Danh mục trống.</p>'}
    ${id && !player.out && !game.players[0].out && !byId('market').disabled ?
      `<div class="dialog-actions"><button type="button" class="button button-dark" data-trade-with="${id}">Thương lượng</button></div>` : ''}`);
}

function tradeFields(id, side, legend) {
  const player = game.players[id];
  const assets = assetsOf(game, id);
  return `<fieldset class="trade-side"><legend>${legend}</legend>
    <label class="trade-cash"><span>Tiền mặt</span><input type="number" name="${side}-cash" min="0" max="${availableCash(player)}" value="0" required></label>
    <div class="trade-options">${assets.map((index) => {
      const restriction = tradeRestriction(game, index);
      return `<label class="trade-asset">
        <input type="checkbox" name="${side}-asset" value="${index}"${restriction ? ' disabled' : ''}>
        <span>${BOARD[index].name}${restriction ? `<small>${restriction}</small>` : ''}</span></label>`;
    }).join('')}
    ${player.cards.map((type) => `<label><input type="checkbox" name="${side}-card" value="${type}"> Thẻ ra tù · ${type === 'fund' ? 'Quỹ phố' : 'Cơ hội'}</label>`).join('')}
    ${assets.length || player.cards.length ? '' : '<p class="field-note">Chưa có bất động sản hoặc thẻ.</p>'}
    </div></fieldset>`;
}

function showTrade(id) {
  if (id === undefined) {
    detail('Thương lượng', '', `<ul class="asset-list">${game.players.filter((p) => p.id && !p.out).map((p) => {
      const total = assetsOf(game, p.id).length;
      const eligible = tradeable(game, p.id).length;
      const label = eligible === total ? `${total} tài sản` : `${eligible}/${total} có thể trao đổi`;
      return `<li><button type="button" data-trade-with="${p.id}"><span>${PEOPLE[p.id].name}</span><strong>${label}</strong></button></li>`;
    }).join('')}</ul>`);
    return;
  }
  detail(`Thương lượng với ${PEOPLE[id].name}`, '', `<form id="trade-form" data-partner="${id}">
    <div class="trade-columns">${tradeFields(0, 'give', 'Bạn đưa')}${tradeFields(id, 'take', 'Bạn nhận')}</div>
    <p class="field-note" role="status" id="trade-feedback"></p>
    <div class="dialog-actions"><button type="button" class="button button-outline" data-trade-list>Đổi đối tác</button>
    <button type="submit" class="button button-dark">Gửi đề nghị</button></div></form>`);
}

function showBotPurchase({ from, give, take }) {
  const index = take.assets[0];
  const tile = BOARD[index];
  const completesSet = tile.district && districts[tile.district].every((site) =>
    site === index || game.deeds[site]?.owner === from);
  detail(`${PEOPLE[from].name} muốn mua tài sản`, '', `<dl class="stat-list">
    <div><dt>Bạn bán</dt><dd>${tile.name}</dd></div>
    <div><dt>Bạn nhận</dt><dd>${money(give.cash)}</dd></div></dl>
    ${completesSet ? `<p class="detail-copy">Giao dịch này giúp ${PEOPLE[from].name} hoàn tất bộ màu ${DISTRICTS[tile.district].name}.</p>` : ''}
    <p class="field-note" id="bot-offer-feedback" role="status"></p>
    <div class="dialog-actions">
      <button type="button" class="button button-outline" data-close>Từ chối</button>
      <button type="button" class="button button-dark" data-accept-bot-offer>Đồng ý bán</button>
    </div>`);
}

function showResults() {
  detail('Kết quả ván', `SAU ${game.round} VÒNG`, `${rankingHeading}<ol class="results-list">${standings(game).map(({ id, worth, out }, index) =>
    `<li><span class="player-rank"><span class="sr-only">Hạng </span>${index + 1}</span>${avatar(id)}
      <span class="player-label"><strong>${PEOPLE[id].name}</strong>${out ? '<small>Phá sản</small>' : ''}</span>
      ${rankingMoney(id, worth)}</li>`).join('')}</ol>
    <div class="dialog-actions"><button type="button" class="button button-dark" data-new>Chơi ván mới</button></div>`);
}

function optionSet(target, name, values, selected, label) {
  byId(target).innerHTML = values.map((value) => `<label class="option"><input type="radio" name="${name}" value="${value}" ${value === selected ? 'checked' : ''}><span>${label(value)}</span></label>`).join('');
}

function updateSetupTotal() {
  const form = new FormData(byId('setup'));
  const total = Number(form.get('bots')) + 1;
  byId('setup-total').textContent = `Bạn sẽ chơi trong bàn ${total} người.`;
  byId('mode-note').textContent = form.get('mode') === 'business' ?
    'Mở công ty, vay ngân hàng và giao dịch cổ phiếu cùng bot.' : 'Mua đất, thu tiền thuê và xây nhà theo bộ màu.';
}

function openSetup() {
  optionSet('mode-options', 'mode', ['classic', 'business'], game.business ? 'business' : 'classic',
    (mode) => mode === 'business' ? 'Kinh doanh' : 'Cổ điển');
  optionSet('bot-options', 'bots', [4, 5, 6, 7, 8], game.players.length - 1, (value) => value);
  byId('replace-note').hidden = game.revision === 0 || game.phase === 'finished';
  updateSetupTotal();
  openModal(byId('settings'));
}

function selectTab(selected, focus = false) {
  activeTab = selected;
  const inRoster = selected === 'roster';
  for (const [id, active] of [['roster-tab', inRoster], ['log-tab', !inRoster]]) {
    const tab = byId(id);
    tab.setAttribute('aria-selected', active);
    tab.tabIndex = active ? 0 : -1;
    if (active && focus) tab.focus();
  }
  roster.hidden = !inRoster;
  gameLog.hidden = inRoster;
  if (!inRoster) unreadLog = false;
  byId('log-dot').hidden = !unreadLog;
}

turn.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.mobileTurn) {
    mobileTurnCollapsed = button.dataset.mobileTurn === 'collapse';
    const workspace = byId('turn-workspace');
    workspace.dataset.mobileDock = mobileTurnCollapsed ? 'collapsed' : 'open';
    const restore = turn.querySelector('[data-mobile-turn="expand"]');
    restore.setAttribute('aria-expanded', String(!mobileTurnCollapsed));
    const target = mobileTurnCollapsed ? restore : workspace.querySelector('.turn-actions button, .mobile-turn-collapse');
    target?.focus({ preventScroll: true });
    return;
  }
  if (button.matches('[data-results]')) showResults();
  if (button.matches('[data-retry]')) startEngine();
  if (button.dataset.construction) {
    turnDetailSelector = `[data-construction="${button.dataset.construction}"]`;
    chooseConstruction(button.dataset.construction);
    return;
  }
  if (button.dataset.turnDeed) {
    turnDetailSelector = `[data-turn-deed="${button.dataset.turnDeed}"]`;
    inspectTile(Number(button.dataset.turnDeed));
    return;
  }
  if (actorId(game) !== 0 || engineState !== 'ready') return;
  if (button.matches('[data-turn-finance]')) showBusiness();
  if (button.matches('[data-business-funding]')) showBusiness(businessActions(game, 0).some(({ market }) => market) ? 'stocks' : 'loans');
  if (button.matches('[data-manage]')) inspectPlayer(0);
  if (button.matches('[data-surrender]')) {
    const index = Number(button.dataset.surrender);
    detail('Giao tài sản bảo đảm', '', `<p class="detail-copy">Ngân hàng sẽ thu hồi ${BOARD[index].name} cùng công trình trên đất để tất toán khoản vay.</p>
      <div class="dialog-actions"><button type="button" class="button button-outline" data-close>Quay lại</button>
      <button type="button" class="button button-dark" data-confirm-surrender="${index}">Xác nhận giao đất</button></div>`);
  }
  if (button.matches('[data-bankrupt]')) detail('Xác nhận phá sản', '', `<p class="detail-copy">Bạn sẽ rời ván. Tài sản còn lại được chuyển theo khoản nợ đang chờ.</p>
    <div class="dialog-actions"><button type="button" class="button button-outline" data-close>Quay lại</button>
    <button type="button" class="button button-dark" data-confirm-bankrupt>Phá sản</button></div>`);
  if (button.dataset.action) {
    const { action, index } = button.dataset;
    apply({ type: action, index: index === undefined ? undefined : Number(index) });
  }
});
turn.addEventListener('submit', (event) => {
  if (event.target.id !== 'bid-form') return;
  event.preventDefault();
  if (game.phase === 'auction' && actorId(game) === 0) {
    const form = new FormData(event.target);
    apply({ type: 'bid', index: Number(form.get('index')), amount: Number(form.get('amount')) });
  }
});
board.addEventListener('click', (event) => {
  const tile = event.target.closest('[data-tile]');
  if (tile) inspectTile(Number(tile.dataset.tile));
});
roster.addEventListener('click', (event) => {
  const row = event.target.closest('[data-player]');
  if (row) inspectPlayer(Number(row.dataset.player));
});
details.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.matches('[data-accept-bot-offer]') && incomingPurchase?.snapshot === game) {
    try {
      const { offer } = incomingPurchase;
      const updated = trade(game, offer);
      incomingPurchase = undefined;
      details.close();
      apply({ type: 'end' }, updated);
      byId('announcement').textContent = `Bạn đã bán ${BOARD[offer.take.assets[0]].name} cho ${PEOPLE[offer.from].name} với giá ${money(offer.give.cash)}.`;
    } catch (error) {
      byId('bot-offer-feedback').textContent = error.message;
    }
    return;
  }
  if (button.matches('[data-inspect]')) {
    // Replace the visible detail in the same dialog without restarting the bot.
    inspectTile(Number(button.dataset.inspect));
  }
  if (button.matches('[data-finance]')) {
    const index = Number(button.dataset.index);
    const type = button.dataset.finance;
    const previousLevel = game.deeds[index].level;
    commit(manage(game, 0, { type, index }), type);
    if (game.players[0].out || game.auction?.sites) details.close();
    else if (button.dataset.constructionChoice) chooseConstruction(button.dataset.constructionChoice, index);
    else inspectTile(index, game.deeds[index].level > previousLevel);
  }
  if (button.matches('[data-confirm-bankrupt]')) {
    details.close();
    apply({ type: 'bankrupt' });
  }
  if (button.matches('[data-confirm-surrender]')) {
    details.close();
    apply({ type: 'surrenderCollateral', index: Number(button.dataset.confirmSurrender) });
  }
  if (button.matches('[data-stock-portfolio]')) {
    details.close();
    showBusiness('portfolio');
  }
  if (button.matches('[data-trade-with]')) showTrade(Number(button.dataset.tradeWith));
  if (button.matches('[data-trade-list]')) showTrade();
  if (button.matches('[data-bank-auction]')) {
    const index = Number(button.dataset.bankAuction);
    if (!canAuctionBankDeed(game, 0, index)) return inspectTile(index);
    details.close();
    commit(auctionBankDeed(game, 0, index), 'auction');
  }
  if (button.matches('[data-new]')) {
    details.close();
    openSetup();
  }
});
details.addEventListener('close', () => {
  const declined = incomingPurchase;
  incomingPurchase = undefined;
  if (declined?.snapshot === game) apply({ type: 'end' });
  if (!turnDetailSelector) return;
  const target = turn.querySelector(turnDetailSelector) ?? turn.querySelector('button');
  turnDetailSelector = undefined;
  if (!isModalOpen()) target?.focus({ preventScroll: true });
});
details.addEventListener('submit', (event) => {
  const property = event.target.id === 'property-offer';
  if (!property && event.target.id !== 'trade-form') return;
  event.preventDefault();
  const form = new FormData(event.target);
  const id = Number(event.target.dataset.partner);
  const side = (prefix) => ({
    cash: Number(form.get(`${prefix}-cash`)),
    assets: form.getAll(`${prefix}-asset`).map(Number),
    cards: form.getAll(`${prefix}-card`),
  });
  const index = Number(event.target.dataset.index);
  const give = property ? { cash: Number(form.get('amount')), assets: [], cards: [] } : side('give');
  const take = property ? { cash: 0, assets: [index], cards: [] } : side('take');
  const feedback = byId('trade-feedback');
  if (property && !(give.cash >= 1)) {
    feedback.textContent = 'Nhập mức giá ít nhất 1 xu.';
    return;
  }
  if (![give, take].some(({ cash, assets, cards }) => cash || assets.length || cards.length)) {
    feedback.textContent = 'Chọn tiền, tài sản hoặc thẻ để thương lượng.';
    return;
  }
  if (!bot) {
    feedback.textContent = 'Chờ bộ tính toán sẵn sàng rồi gửi đề nghị.';
    return;
  }
  try {
    const after = trade(game, { from: 0, to: id, give, take });
    if (!bot.acceptTrade({ before: game, after, id })) {
      feedback.textContent = `${PEOPLE[id].name} từ chối mức đề nghị này.`;
      return;
    }
    commit(after, 'buy');
    const result = property ? `Bạn đã mua ${BOARD[index].name} từ ${PEOPLE[id].name} với giá ${money(give.cash)}.` :
      `${PEOPLE[id].name} đã chấp nhận đề nghị.`;
    detail('Đã hoàn tất giao dịch', '', `<p class="detail-copy">${result}</p>
      <div class="dialog-actions"><button type="button" class="button button-dark" data-close>Hoàn tất</button></div>`);
  } catch (error) {
    feedback.textContent = error.message;
  }
});
byId('portfolio').addEventListener('click', () => inspectPlayer(0));
byId('market').addEventListener('click', () => showTrade());

byId('new-game').addEventListener('click', openSetup);
byId('help').addEventListener('click', () => openModal(byId('rules')));
for (const dialog of dialogs) {
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]')) dialog.close();
  });
  dialog.addEventListener('close', () => {
    schedule();
  });
}
byId('setup').addEventListener('change', updateSetupTotal);
byId('setup').addEventListener('submit', (event) => {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  game = createGame(Number(form.get('bots')), Math.random, form.get('mode'));
  incomingPurchase = undefined;
  lastBotOfferRound = undefined;
  mobileTurnKey = '';
  mobileTurnCollapsed = false;
  businessTab = 'company';
  businessOrder = undefined;
  saveGame(game);
  byId('settings').close();
  unreadLog = false;
  selectTab('roster');
  render();
  byId('announcement').textContent = game.log[0].text;
  turn.querySelector('button')?.focus({ preventScroll: true });
  schedule();
});
byId('roster-tab').addEventListener('click', () => selectTab('roster'));
byId('log-tab').addEventListener('click', () => selectTab('log'));
document.querySelector('.tabbar').addEventListener('keydown', (event) => {
  if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    const next = event.key === 'Home' ? 'roster' : event.key === 'End' ? 'log' : activeTab === 'roster' ? 'log' : 'roster';
    selectTab(next, true);
  }
});
byId('speed').addEventListener('click', () => {
  preferences.speed = preferences.speed === 4 ? 1 : preferences.speed * 2;
  saveSettings(preferences);
  renderPreferences();
  schedule();
});
soundButton.addEventListener('click', () => {
  preferences.sound = !preferences.sound;
  saveSettings(preferences);
  renderPreferences();
  if (preferences.sound) chime('toggle');
});
document.addEventListener('keydown', (event) => {
  if (event.key.toLowerCase() !== 'r' || event.repeat || event.ctrlKey || event.metaKey ||
    event.altKey || isModalOpen() || event.target.matches('input, select, textarea, [contenteditable]')) return;
  document.querySelector('button[data-action="roll"]')?.click();
});

saveGame(game);
renderPreferences();
render();
startEngine();

// Mobile: xếp hạng và công trình mở dạng bảng trượt, không cần cuộn trang.
{
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  document.body.append(backdrop);
  const sheets = ['roster-panel', 'construction-panel'].map((cls) => document.querySelector('.' + cls));
  const close = () => { sheets.forEach((s) => s?.classList.remove('sheet-open')); backdrop.classList.remove('on'); };
  sheets.forEach((panel) => {
    if (!panel) return;
    const x = document.createElement('button');
    x.type = 'button'; x.className = 'sheet-close'; x.setAttribute('aria-label', 'Đóng'); x.textContent = '×';
    x.addEventListener('click', close);
    panel.prepend(x);
  });
  document.querySelectorAll('[data-sheet]').forEach((btn) => btn.addEventListener('click', () => {
    close();
    document.querySelector('.' + btn.dataset.sheet)?.classList.add('sheet-open');
    backdrop.classList.add('on');
  }));
  backdrop.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  matchMedia('(min-width: 691px)').addEventListener('change', close);
}
