import { BOARD, LEVEL_LABELS } from './board.js';
import {
  COMPANY_COSTS, COMPANY_SITE_LEVELS, COMPANY_TYPES, IPO_MIN_CAPITAL, LOAN_LTV, LOAN_RATE, LOAN_TERM,
  businessDebt, companyFormation, companyProjection, loanInterest,
} from './business.js';
import { DIVIDEND_LABELS, dividendTerms } from './dividends.js';
import { netWorth } from './game.js';
import {
  DIVIDEND_PERIOD, INITIAL_SHARES, IPO_MAX_PRICE, IPO_MAX_SHARES, IPO_MIN_PRICE, MAINTENANCE, MARGIN_RATE,
  MARKET_FEE, MARKET_LISTING_COUNT, ORDER_LIMIT, SECTORS, buyValue, marginInfo, marketNews, orderFee, sellValue,
} from './market.js';
import { portfolioEntries } from './portfolio.js';

export const BUSINESS_TABS = { company: 'Công ty', loans: 'Vay vốn', stocks: 'Cổ phiếu', portfolio: 'Danh mục cổ phiếu' };

const ORDER_LABELS = {
  borrow: 'Vay vốn', repayLoan: 'Trả gốc', buyStock: 'Mua cổ phiếu', sellStock: 'Bán cổ phiếu',
  openMargin: 'Mua ký quỹ', sellMargin: 'Bán ký quỹ', topUpMargin: 'Bổ sung vốn',
};

const COMPANY_LABELS = { expandCompany: 'Mở rộng', closeCompany: 'Thanh lý' };

function orderButton({ type, index }, label = ORDER_LABELS[type]) {
  return `<button class="button button-outline" type="button" data-business-order="${type}" data-index="${index}">${label}</button>`;
}

function companyButton({ type, index, cost, proceeds }, money) {
  const price = proceeds === undefined ? money(cost) : `+${money(proceeds)}`;
  return `<button type="button" class="button ${type === 'closeCompany' ? 'button-outline' : 'button-dark'}"
    data-business-deal="${type}" data-index="${index}">${COMPANY_LABELS[type]} · ${price}</button>`;
}

function formationForm(game, sites, money) {
  const canList = companyFormation(sites[0], { companyType: 'public' });
  return `<form class="business-card business-order" id="company-formation">
    <div class="business-form-grid">
      <label><span id="company-site-label">Trụ sở</span><select name="index" aria-labelledby="company-site-label">${sites.map(({ index }) =>
        `<option value="${index}">${BOARD[index].name} · ${LEVEL_LABELS[game.deeds[index].level]}</option>`).join('')}</select></label>
      <label><span id="company-sector-label">Lĩnh vực</span><select name="sector" aria-labelledby="company-sector-label">${SECTORS.map(({ name }, sector) =>
        `<option value="${sector}">${name}</option>`).join('')}</select></label>
      <label><span id="company-type-label">Loại hình</span><select name="companyType" aria-labelledby="company-type-label">
        <option value="private">Công ty TNHH</option>
        <option value="public"${canList ? '' : ' disabled'}>Công ty Cổ phần</option>
      </select></label>
    </div>
    <div class="business-form-grid" data-ipo-fields hidden>
      <label><span>Số cổ phiếu phát hành</span><input name="shares" type="number" min="${INITIAL_SHARES}" max="${IPO_MAX_SHARES}" value="${INITIAL_SHARES}" required disabled></label>
      <label><span>Giá phát hành (xu/cổ phiếu)</span><input name="issuePrice" type="number" min="${IPO_MIN_PRICE}" max="${IPO_MAX_PRICE}" value="${IPO_MIN_PRICE}" required disabled></label>
    </div>
    <p class="business-caption" id="company-formation-estimate" aria-live="polite">Vốn thành lập ${money(COMPANY_COSTS[0])}.</p>
    <button class="button button-dark" type="submit">Thành lập công ty</button>
  </form>`;
}

function companyPanel(game, options, money) {
  const { companies, market } = game.business;
  const activeOrders = options.filter(({ type }) => Object.hasOwn(COMPANY_LABELS, type));
  const sites = options.filter(({ type }) => type === 'foundCompany');
  const formation = sites.length ? formationForm(game, sites, money) :
    '<p class="business-empty">Bạn có thể mở công ty trong lượt của mình khi đủ vốn và có đất đã xây nhà, chưa thế chấp, chưa đặt trụ sở.</p>';
  return `<p class="business-caption">Công ty TNHH cần nhà cấp ${COMPANY_SITE_LEVELS.private} trở lên và ${money(COMPANY_COSTS[0])}. Công ty cổ phần cần nhà cấp ${COMPANY_SITE_LEVELS.public} trở lên và vốn từ ${money(IPO_MIN_CAPITAL)}. Mỗi người mở tối đa một công ty cổ phần.</p>
    ${formation}
    ${companies[0].map((company) => companyCard(company, market,
      activeOrders.filter(({ index }) => index === company.site), money)).join('')}`;
}

function companyCard(company, market, actions, money) {
  const sector = SECTORS[company.sector].name;
  const quote = market.quotes[company.ticker];
  const dividend = quote ? dividendTerms(quote) : null;
  const projected = companyProjection(company, market.demand[company.sector] * 3);
  const result = company.lastResult;
  const signed = (value) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;
  return `<div class="business-card">
    <div class="business-line"><span><strong>${BOARD[company.site].name}</strong><small>Công ty ${COMPANY_TYPES[company.type]} · ${sector}${quote ? ` · ${quote.symbol}` : ''}</small></span>
      <span class="business-chip">Cấp ${company.level} / ${COMPANY_COSTS.length}</span></div>
    <dl class="business-metrics"><div><dt>Lượt ghé vòng này</dt><dd>${company.visits}</dd></div>
      <div><dt>Chi phí vận hành</dt><dd>${money(projected.expense)}</dd></div>
      <div><dt>${result ? `Lãi/lỗ vòng ${result.round}` : 'Lợi nhuận dự kiến'}</dt><dd>${signed(result?.net ?? projected.net)}</dd></div></dl>
    ${!result ? '<p class="business-caption">Công ty chốt sổ sau vòng hoạt động trọn vẹn đầu tiên.</p>' :
      `<p class="business-caption">Doanh thu kỳ trước ${money(result.revenue)} · Lợi nhuận dự kiến kỳ này ${signed(projected.net)}.</p>`}
    ${quote ? `<dl class="business-metrics">
      <div><dt>Vốn công ty</dt><dd>${money(quote.capital)}</dd></div>
      <div><dt>Cổ phiếu lưu hành</dt><dd>${quote.issued}</dd></div>
      <div><dt>Tổng cổ tức vòng ${quote.nextDividend}</dt><dd>${money(dividend.cash)} hoặc ${dividend.shares} cổ</dd></div>
      </dl>
      ${quote.arrears ? `<p class="business-alert">Phải trả kỳ tới. Khoản chuyển tiếp đã gồm lãi là ${money(quote.arrears)} hoặc ${dividend.stockArrears} cổ phiếu.</p>` : ''}
      ${quote.lastDividend ? `<p class="business-caption">Vòng ${quote.lastDividend.round} · ${quote.lastDividend.type === 'skipDividend' ? 'Không phát sinh cổ tức' : DIVIDEND_LABELS[quote.lastDividend.type]}${quote.lastDividend.issued ? ` · ${quote.lastDividend.issued} cổ phiếu mới` : quote.lastDividend.amount ? ` · ${money(quote.lastDividend.amount)}` : ''}.</p>` : ''}
      <p class="business-caption">Trả tiền mặt dùng toàn bộ lợi nhuận dương của kỳ. Tỷ lệ phát cổ phiếu tính trên lợi nhuận so với vốn đầu kỳ (${money(dividend.openingCapital)}). Mở rộng dùng vốn công ty.</p>` : ''}
    ${actions.length ? `<div class="business-actions">${actions.map((option) => companyButton(option, money)).join('')}</div>` : ''}
    </div>`;
}

function loansPanel(game, options, money) {
  const loans = game.business.loans[0];
  const offers = options.filter(({ type }) => type === 'borrow');
  const repayment = options.filter(({ type }) => type === 'repayLoan');
  return `<p class="business-caption">Vay tối đa ${LOAN_LTV}% giá tài sản bảo đảm. Lãi ${LOAN_RATE}% mỗi vòng, kỳ hạn ${LOAN_TERM} vòng. Có thể trả trước hạn.</p>
    ${loans.length ? `<ul class="business-list">${loans.map((loan) => {
      const action = repayment.find(({ index }) => index === loan.site);
      return `<li class="business-card business-line"><span><strong>${BOARD[loan.site].name}</strong>
        <small>Gốc ${money(loan.principal)} · Lãi ${money(loanInterest(loan.principal))}/vòng · Hạn vòng ${loan.due}</small></span>
        ${action ? orderButton(action) : ''}</li>`;
    }).join('')}</ul>` : '<p class="business-caption">Chưa có khoản vay.</p>'}
    ${offers.length ? `<h3 class="business-subhead">Tài sản có thể bảo đảm</h3><ul class="business-list">${offers.map((option) =>
      `<li class="business-card business-line"><span><strong>${BOARD[option.index].name}</strong>
        <small>Hạn mức ${money(option.max)}</small></span>${orderButton(option)}</li>`).join('')}</ul>` :
      '<p class="business-empty">Tài sản đủ điều kiện vay sẽ xuất hiện trong lượt của bạn hoặc khi cần thanh toán nợ.</p>'}`;
}

function historyChart(quote, symbol) {
  if (quote.history.length < 2) return '';
  const low = Math.min(...quote.history) - 1;
  const span = Math.max(...quote.history) - low;
  return `<span class="quote-history" role="img" aria-label="Giá ${symbol} theo vòng, ${quote.history.map((price) => price.toLocaleString('vi-VN', { maximumFractionDigits: 3 })).join(', ')} xu">
    ${quote.history.map((value) => `<i style="--height:${Math.round(26 + (value - low) * 74 / span)}%" aria-hidden="true"></i>`).join('')}</span>`;
}

function stocksPanel(game, options, money) {
  const market = game.business.market;
  const open = game.current === 0 && game.phase === 'roll' && !game.doubles;
  const window = open ? `Còn ${ORDER_LIMIT - market.orders}/${ORDER_LIMIT} lệnh trong lượt này.` :
    'Sàn mở ở đầu lượt của bạn, trước lần tung đầu tiên.';
  const cards = market.quotes.map((quote, index) => {
    const { name, symbol, sector, nextDividend, available } = quote;
    const emptySupply = index < MARKET_LISTING_COUNT ? 'Hết cổ phiếu trên sàn' : 'Kho sàn trống, chờ cổ phiếu được bán lên sàn';
    const supply = available ? `${available.toLocaleString('vi-VN')} cổ phiếu có thể mua` : emptySupply;
    const margin = marginInfo(market, 0, index);
    const holding = market.holdings[0][index] + (margin?.shares ?? 0);
    const actions = options.filter((option) => option.market && option.index === index);
    return `<li class="business-card"><div class="business-line">
      <div class="quote-name"><b>${symbol}</b><strong>${name}</strong>${historyChart(quote, symbol)}</div>
      <div class="quote-price"><strong>${money(quote.price)}</strong>
      <small class="${quote.change < 0 ? 'quote-down' : 'quote-up'}">${quote.change > 0 ? '+' : ''}${quote.change.toLocaleString('vi-VN')}%</small></div>
    </div>
    <p class="business-caption">${SECTORS[sector].name} · ${supply} · Cổ tức vòng ${nextDividend}</p>
    ${quote.lastDividend?.type === 'dividendStock' && quote.lastDividend.round === game.round ?
      '<p class="business-caption">Giá tham chiếu đã điều chỉnh sau khi phát cổ tức cổ phiếu. Phần trăm bên trên là biến động thị trường.</p>' : ''}
    <p class="business-caption">Bạn sở hữu ${holding} cổ phiếu${margin ? ` · Ký quỹ ${margin.shares} cổ phiếu · Dư nợ ${money(margin.debt)} · Tỷ lệ vốn ${margin.ratio}%` : ''}</p>
    ${margin?.shortfall ? `<p class="business-alert">Thiếu ${money(margin.shortfall)} ký quỹ. Bổ sung vốn trước khi tung để tránh bán bắt buộc.</p>` : ''}
    ${actions.length ? `<div class="business-actions">${actions.map((option) => orderButton(option)).join('')}</div>` : ''}
    </li>`;
  });
  const marketCards = cards.slice(0, MARKET_LISTING_COUNT);
  const playerCards = cards.slice(MARKET_LISTING_COUNT);
  return `<p class="business-news">${marketNews(market)}</p>
    <p class="business-caption">${market.quotes.length} mã niêm yết. Giá cập nhật mỗi vòng. Cổ tức tính theo số cổ bạn giữ tại kỳ chốt, cứ ${DIVIDEND_PERIOD} vòng một lần.</p>
    <p class="business-caption">${window} Phí ${MARKET_FEE}% mỗi lệnh. Lãi ký quỹ ${MARGIN_RATE}%/vòng, ngưỡng duy trì ${MAINTENANCE}%.</p>
    <h3 class="business-subhead">Mã có sẵn đầu ván</h3>
    <ul class="business-list">${marketCards.join('')}</ul>
    ${playerCards.length ? `<h3 class="business-subhead">Mã do người chơi niêm yết</h3>
      <ul class="business-list">${playerCards.join('')}</ul>` : ''}`;
}

function portfolioPanel(game, _options, money) {
  const { market } = game.business;
  const positions = portfolioEntries(market, 0);
  const hasUnknownCost = positions.some(({ shares, averageCost }) => shares && averageCost === null);
  return `<h3 class="business-subhead">Danh mục cổ phiếu của tôi</h3>
    ${!positions.length ? `<p class="business-empty">Bạn chưa nắm giữ cổ phiếu hoặc nhận cổ tức.</p>
      <button class="button button-outline" type="button" data-business-tab="stocks">Xem sàn cổ phiếu</button>` :
        `<p class="business-caption">Giá vốn gồm phí mua. Lãi/lỗ tạm tính bằng giá trị cổ phiếu đang giữ trừ giá vốn, chưa tính phí bán và lãi vay ký quỹ.</p>
        ${market.portfolioSince === undefined ? '' : '<p class="business-caption">Cổ tức được ghi nhận kể từ khi ván lưu được nâng cấp.</p>'}
        ${hasUnknownCost ? '<p class="business-caption">Ván lưu cũ thiếu lịch sử mua của một số mã. Các mã đó sẽ có giá vốn mới sau khi bạn bán hết và mua lại.</p>' : ''}
        <ul class="business-list">${positions.map((entry) => portfolioCard(entry, money)).join('')}</ul>`}`;
}

function portfolioCard({ symbol, name, price, shares, pledged, averageCost, profit, cashDividends, stockDividends }, money) {
  const displayedProfit = profit === null ? null : Math.round(profit * 1000) / 1000;
  const amount = (value) => value === null ? '—' : money(value);
  return `<li class="business-card">
    <div class="business-line">
      <div class="quote-name"><b>${symbol}</b><strong>${name}</strong></div>
    </div>
    <dl class="business-metrics portfolio-metrics">
      <div><dt>Đang nắm giữ</dt><dd>${shares.toLocaleString('vi-VN')} cổ
        ${pledged ? `<small>Gồm ${pledged.toLocaleString('vi-VN')} cổ ký quỹ</small>` : ''}</dd></div>
      <div><dt>Giá vốn trung bình</dt><dd>${amount(averageCost)}</dd></div>
      <div><dt>Giá hiện tại</dt><dd>${money(price)}</dd></div>
      <div><dt>Lãi/lỗ tạm tính</dt><dd class="${displayedProfit > 0 ? 'quote-up' : displayedProfit < 0 ? 'quote-down' : ''}">${displayedProfit > 0 ? '+' : ''}${amount(displayedProfit)}</dd></div>
      <div><dt>Cổ tức tiền mặt đã nhận</dt><dd>${money(cashDividends)}</dd></div>
      <div><dt>Cổ tức cổ phiếu đã nhận</dt><dd>${stockDividends.toLocaleString('vi-VN')} cổ</dd></div>
    </dl>
  </li>`;
}

export function businessOrderPreview(game, option, amount, money) {
  if (!Number.isInteger(amount) || amount < option.min || amount > option.max) {
    return `Nhập số lượng từ ${option.min} đến ${option.max}.`;
  }
  const { type, index } = option;
  if (type === 'borrow') return `Nhận ${money(amount)} · Lãi ${money(loanInterest(amount))}/vòng · Hạn vòng ${game.round + LOAN_TERM}.`;
  if (type === 'repayLoan') return `Dùng ${money(amount)} để giảm tiền gốc.`;
  if (type === 'topUpMargin') return `Chuyển ${money(amount)} tiền mặt vào giảm dư nợ ký quỹ.`;
  const { price } = game.business.market.quotes[index];
  const buying = type === 'buyStock' || type === 'openMargin';
  const value = buying ? buyValue(price, amount) : sellValue(price, amount);
  const fee = orderFee(value);
  if (type === 'buyStock') return `Thanh toán ${money(value + fee)}, gồm ${money(fee)} phí.`;
  if (type === 'openMargin') return `Trừ tiền mặt ${money(Math.ceil(value / 2) + fee)}, gồm ${money(fee)} phí · Vay ${money(Math.floor(value / 2))}.`;
  if (type === 'sellStock') return `Nhận ${money(value - fee)} sau ${money(fee)} phí.`;
  const debt = game.business.market.margins[0][index].debt;
  const shortfall = amount === game.business.market.margins[0][index].shares ? Math.max(0, debt - value + fee) : 0;
  return `Thu ${money(value - fee)} sau phí · Giảm nợ ${money(Math.min(debt, value - fee))}.${shortfall ? ` Bù thêm ${money(shortfall)} để đóng vị thế.` : ''}`;
}

function orderPanel(game, option, money) {
  if (!option) return '';
  const { type, index, min, max } = option;
  const title = option.market ? game.business.market.quotes[index].symbol : BOARD[index].name;
  const shares = ['buyStock', 'sellStock', 'openMargin', 'sellMargin'].includes(type);
  const amount = ['borrow', 'repayLoan'].includes(type) ? max :
    type === 'topUpMargin' ? Math.min(max, marginInfo(game.business.market, 0, index).shortfall || min) : min;
  return `<form class="business-card business-order" id="business-order" data-type="${type}" data-index="${index}">
    <div class="business-line"><strong>${ORDER_LABELS[type]} · ${title}</strong>
    <button type="button" class="button button-plain" data-cancel-business-order>Hủy</button></div>
    <label><span>${shares ? 'Số cổ phiếu' : 'Số xu'}</span>
      <input type="number" name="amount" min="${min}" max="${max}" value="${amount}" required></label>
    <p class="business-caption" id="business-order-estimate">${businessOrderPreview(game, option, amount, money)}</p>
    <button type="submit" class="button button-dark">Xác nhận ${ORDER_LABELS[type].toLowerCase()}</button>
    </form>`;
}

export function businessDashboard(game, tab, options, order, money) {
  const { principal, margin, payable, overdraft } = businessDebt(game, 0);
  const panels = { company: companyPanel, loans: loansPanel, stocks: stocksPanel, portfolio: portfolioPanel };
  return `<dl class="business-overview business-metrics">
    <div><dt>Tiền mặt</dt><dd>${money(game.players[0].cash)}</dd></div>
    <div><dt>Tài sản ròng</dt><dd>${money(netWorth(game, 0))}</dd></div>
    <div><dt>Tổng dư nợ</dt><dd>${money(principal + margin + payable + overdraft)}</dd></div>
    </dl>
    <nav class="business-nav" aria-label="Quản lý tài chính">${Object.entries(BUSINESS_TABS).map(([id, label]) =>
      `<button class="button button-plain" type="button" data-business-tab="${id}" aria-pressed="${id === tab}">${label}</button>`).join('')}</nav>
    ${orderPanel(game, order, money)}
    <section class="business-pane" aria-label="${BUSINESS_TABS[tab]}">${panels[tab](game, options, money)}</section>`;
}
