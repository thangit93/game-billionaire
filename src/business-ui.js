import { BOARD } from './board.js';
import { COMPANY_COSTS, LOAN_LTV, LOAN_RATE, LOAN_TERM, businessDebt, companyProjection, loanInterest, sectorOf } from './business.js';
import { netWorth } from './game.js';
import { MAINTENANCE, MARGIN_RATE, MARKET_FEE, ORDER_LIMIT, SECTORS, marginInfo, marketNews, orderFee } from './market.js';

export const BUSINESS_TABS = { company: 'Công ty', loans: 'Vay vốn', stocks: 'Cổ phiếu' };

const ORDER_LABELS = {
  borrow: 'Vay vốn', repayLoan: 'Trả gốc', buyStock: 'Mua cổ phiếu', sellStock: 'Bán cổ phiếu',
  openMargin: 'Mua ký quỹ', sellMargin: 'Bán ký quỹ', topUpMargin: 'Bổ sung vốn',
};

const COMPANY_LABELS = { foundCompany: 'Thành lập', expandCompany: 'Mở rộng', closeCompany: 'Thanh lý' };

function orderButton({ type, index }, label = ORDER_LABELS[type]) {
  return `<button class="button button-outline" type="button" data-business-order="${type}" data-index="${index}">${label}</button>`;
}

function companyButton({ type, index, cost, proceeds }, money) {
  const price = proceeds === undefined ? money(cost) : `+${money(proceeds)}`;
  return `<button type="button" class="button ${type === 'closeCompany' ? 'button-outline' : 'button-dark'}"
    data-business-deal="${type}" data-index="${index}">${COMPANY_LABELS[type]} · ${price}</button>`;
}

function companyPanel(game, options, money) {
  const company = game.business.companies[0];
  const activeOrders = options.filter(({ type }) => Object.hasOwn(COMPANY_LABELS, type));
  if (!company) {
    const sites = activeOrders.filter(({ type }) => type === 'foundCompany');
    const properties = game.deeds.filter((deed) => deed?.owner === 0 && !deed.mortgaged).length;
    return `<p class="business-caption">Thành lập một công ty với ${money(COMPANY_COSTS[0])}. Đất phố mở công ty bán lẻ, ga mở công ty vận tải và ô điện/nước mở công ty tiện ích.</p>
      ${sites.length ? `<ul class="business-list">${sites.map((site) => `<li class="business-card business-line">
        <span><strong>${BOARD[site.index].name}</strong><small>Trụ sở · ${SECTORS[sectorOf(site.index)].name}</small></span>${companyButton(site, money)}</li>`).join('')}</ul>` :
        `<p class="business-empty">${!properties ? 'Sở hữu một tài sản chưa thế chấp để đặt trụ sở.' :
          game.players[0].cash < COMPANY_COSTS[0] ? `Cần thêm ${money(COMPANY_COSTS[0] - game.players[0].cash)} vốn thành lập.` :
            'Bạn có thể thành lập công ty trong lượt của mình.'}</p>`}`;
  }

  const sector = sectorOf(company.site);
  const projected = companyProjection(company, game.business.market.quotes[sector].change * 3);
  const result = company.lastResult;
  const signed = (value) => `${value >= 0 ? '+' : '−'}${money(Math.abs(value))}`;
  return `<div class="business-card">
    <div class="business-line"><span><strong>${BOARD[company.site].name}</strong><small>Công ty ${SECTORS[sector].name.toLowerCase()}</small></span>
      <span class="business-chip">Cấp ${company.level} / ${COMPANY_COSTS.length}</span></div>
    <dl class="business-metrics"><div><dt>Lượt ghé vòng này</dt><dd>${company.visits}</dd></div>
      <div><dt>Chi phí vận hành</dt><dd>${money(projected.expense)}</dd></div>
      <div><dt>${result ? `Lãi/lỗ vòng ${result.round}` : 'Lợi nhuận dự kiến'}</dt><dd>${signed(result?.net ?? projected.net)}</dd></div></dl>
    ${!result ? '<p class="business-caption">Công ty chốt sổ sau vòng hoạt động trọn vẹn đầu tiên.</p>' :
      `<p class="business-caption">Doanh thu kỳ trước ${money(result.revenue)} · Lợi nhuận dự kiến kỳ này ${signed(projected.net)}.</p>`}
    ${activeOrders.length ? `<div class="business-actions">${activeOrders.map((option) => companyButton(option, money)).join('')}</div>` : ''}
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
  return `<span class="quote-history" role="img" aria-label="Giá ${symbol} theo vòng, ${quote.history.join(', ')} xu">
    ${quote.history.map((value) => `<i style="--height:${Math.round(26 + (value - low) * 74 / span)}%" aria-hidden="true"></i>`).join('')}</span>`;
}

function stocksPanel(game, options, money) {
  const market = game.business.market;
  const open = game.current === 0 && game.phase === 'roll' && !game.doubles;
  const window = open ? `Còn ${ORDER_LIMIT - market.orders}/${ORDER_LIMIT} lệnh trong lượt này.` :
    'Sàn mở ở đầu lượt của bạn, trước lần tung đầu tiên.';
  return `<p class="business-news">${marketNews(market)}</p>
    <p class="business-caption">${window} Phí ${MARKET_FEE}% mỗi lệnh. Lãi ký quỹ ${MARGIN_RATE}%/vòng, ngưỡng duy trì ${MAINTENANCE}%.</p>
    <ul class="business-list">${market.quotes.map((quote, index) => {
      const { name, symbol } = SECTORS[index];
      const margin = marginInfo(market, 0, index);
      const holding = market.holdings[0][index];
      const actions = options.filter((option) => option.market && option.index === index);
      return `<li class="business-card"><div class="business-line">
        <div class="quote-name"><b>${symbol}</b><strong>${name}</strong>${historyChart(quote, symbol)}</div>
        <div class="quote-price"><strong>${money(quote.price)}</strong>
        <small class="${quote.change < 0 ? 'quote-down' : 'quote-up'}">${quote.change > 0 ? '+' : ''}${quote.change.toLocaleString('vi-VN')}%</small></div>
      </div>
      <p class="business-caption">Sở hữu ${holding} cổ phiếu${margin ? ` · Ký quỹ ${margin.shares} cổ phiếu · Dư nợ ${money(margin.debt)} · Tỷ lệ vốn ${margin.ratio}%` : ''}</p>
      ${margin?.shortfall ? `<p class="business-alert">Thiếu ${money(margin.shortfall)} ký quỹ. Bổ sung vốn trước khi tung để tránh bán bắt buộc.</p>` : ''}
      ${actions.length ? `<div class="business-actions">${actions.map((option) => orderButton(option)).join('')}</div>` : ''}
      </li>`;
    }).join('')}</ul>`;
}

export function businessOrderPreview(game, option, amount, money) {
  if (!Number.isInteger(amount) || amount < option.min || amount > option.max) {
    return `Nhập số lượng từ ${option.min} đến ${option.max}.`;
  }
  const { type, index } = option;
  if (type === 'borrow') return `Nhận ${money(amount)} · Lãi ${money(loanInterest(amount))}/vòng · Hạn vòng ${game.round + LOAN_TERM}.`;
  if (type === 'repayLoan') return `Dùng ${money(amount)} để giảm tiền gốc.`;
  if (type === 'topUpMargin') return `Chuyển ${money(amount)} tiền mặt vào giảm dư nợ ký quỹ.`;
  const value = game.business.market.quotes[index].price * amount;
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
  const title = option.market ? SECTORS[index].symbol : BOARD[index].name;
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
  const panels = { company: companyPanel, loans: loansPanel, stocks: stocksPanel };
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
