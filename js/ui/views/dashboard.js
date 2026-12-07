/* ============================================================================
 * YoungZoneShop UI – Tổng quan (Dashboard)
 * Hiển thị: Vốn có sẵn, Số dư tài khoản, Vốn góp (CRUD trực tiếp),
 * Doanh thu, Lãi thực tế, Lỗ, Biểu đồ 6 tháng, Đơn gần đây & Cảnh báo kho.
 * ============================================================================ */
(function () {
  const UI = window.YZUI;
  const U = YZCore.Utils;
  const F = YZCore.Finance;
  const $ = UI.$;

  let selectedMonth = U.monthKey();

  function getMonthOptions(orders) {
    const set = new Set([U.monthKey()]);
    (orders || []).forEach((o) => {
      const m = U.monthKey(o.createdAt || o.orderDate || o.date || o.timestamp);
      if (m) set.add(m);
    });
    return ['all', ...Array.from(set).sort().reverse()];
  }

  UI.views.dashboard = {
    render() {
      return `
        <div class="toolbar">
          <select id="dashMonth" data-change="dashMonth" class="input-sm" aria-label="Chọn kỳ thống kê"></select>
          <div style="flex:1"></div>
          <button class="btn" data-act="openFundModal">${UI.icon('plus', 'ico-sm')} Ghi vốn góp</button>
          <button class="btn btn-primary" data-act="newOrder">${UI.icon('plus', 'ico-sm')} Lên đơn nhanh</button>
        </div>

        <div id="dashCards" class="stat-grid"></div>

        <div class="grid-2">
          <section class="card">
            <div class="card-head">
              <h4>Vốn có sẵn &amp; Số dư tài khoản</h4>
              <a href="#logs" data-act="go" data-view="logs" class="link">Nhật ký ${UI.icon('arrowRight', 'ico-sm')}</a>
            </div>
            <div id="dashBalance"></div>
          </section>

          <section class="card">
            <div class="card-head">
              <h4>Vốn góp <span id="dashFundsTotalBadge" class="badge badge-mono">0đ</span></h4>
              <button class="btn btn-sm btn-primary" data-act="openFundModal">${UI.icon('plus', 'ico-sm')} Thêm vốn góp</button>
            </div>
            <div id="dashFunds"></div>
          </section>
        </div>

        <div class="grid-2">
          <section class="card">
            <div class="card-head">
              <h4>Doanh thu &amp; Lãi 6 tháng</h4>
              <span class="badge badge-gray">Theo ngày tạo đơn</span>
            </div>
            <div id="dashChart"></div>
          </section>

          <section class="card">
            <div class="card-head">
              <h4>Đơn hàng gần đây</h4>
              <a href="#orders" data-act="go" data-view="orders" class="link">Xem tất cả ${UI.icon('arrowRight', 'ico-sm')}</a>
            </div>
            <div id="dashRecent"></div>
          </section>
        </div>

        <section class="card">
          <div class="card-head">
            <h4>Cảnh báo tồn kho</h4>
            <a href="#inventory" data-act="go" data-view="inventory" class="link">Vào kho ${UI.icon('arrowRight', 'ico-sm')}</a>
          </div>
          <div id="dashLow"></div>
        </section>`;
    },

    update() {
      const sel = $('#dashMonth');
      if (!sel) return;
      const st = UI.engine.getState();
      const dash = UI.engine.getDashboardSummary(selectedMonth);
      const b = dash.balanceBreakdown;

      sel.innerHTML = getMonthOptions(st.orders)
        .map(
          (m) =>
            `<option value="${m}" ${m === selectedMonth ? 'selected' : ''}>${
              m === 'all' ? 'Toàn thời gian' : 'Tháng ' + m.split('-').reverse().join('/')
            }</option>`
        )
        .join('');

      const stat = (label, value, sub, extraCls = '') =>
        `<div class="stat ${extraCls}"><small>${label}</small><b>${value}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;

      const cancelNote = b.cancelledOrdersCount > 0 ? ` · Đã trừ ${b.cancelledOrdersCount} đơn hủy` : ' · Toàn bộ đơn hợp lệ';
      $('#dashCards').innerHTML = [
        stat('Số dư tài khoản', U.formatVnd(dash.balance), 'Khớp vốn có sẵn', 'stat-hero'),
        stat('Vốn có sẵn', U.formatVnd(dash.availableCapital), 'Thu hoàn thành + Cọc/COD + Vốn góp − Hàng đặt', 'stat-accent'),
        stat('Tổng tất cả các đơn hàng', U.formatVnd(b.allOrdersTotalValue), `${b.allOrdersCount} đơn${cancelNote}`),
        stat('Vốn đã góp', U.formatVnd(b.totalContributedCapital), `${b.fundCount} khoản góp (youngzone_funds)`),
        stat('Doanh thu (kỳ)', U.formatVnd(dash.revenue), `${dash.recognizedOrders} đơn ghi nhận`),
        stat('Lãi thực tế (kỳ)', U.formatVnd(dash.netProfit), dash.loss > 0 ? `Lãi ${UI.shortMoney(dash.grossProfit)} · Lỗ ${UI.shortMoney(dash.loss)}` : 'Không có đơn lỗ'),
        stat('Vốn nhập (kỳ)', U.formatVnd(dash.capital), 'Giá nhập + ship nội địa TQ'),
        stat('Tồn kho', U.formatVnd(dash.inventoryValue), `${dash.inventoryUnits} sp · ${dash.lowStockCount} sắp hết`)
      ].join('');

      // Phân rã công thức Vốn có sẵn & Số dư tài khoản (đúng 4 thành phần)
      const kv = (label, val, sign = '') => {
        const cls = sign === '-' || val < 0 ? 'neg' : sign === '+' && val > 0 ? 'pos' : '';
        const prefix = sign === '-' && val > 0 ? '−' : sign === '+' && val > 0 ? '+' : '';
        return `<div class="kv"><span class="muted">${label}</span><b class="${cls}">${prefix}${U.formatVnd(Math.abs(val))}</b></div>`;
      };

      $('#dashBalance').innerHTML = `
        ${kv(`Thu từ đơn đã hoàn thành (${b.completedOrdersCount} đơn)`, b.completedOrdersCollected, '+')}
        ${kv(`Cọc / COD đơn chưa hoàn thành (${b.incompleteOrdersCount} đơn)`, b.incompleteOrdersCollected, '+')}
        ${kv(`Tiền vốn đã góp (${b.fundCount} khoản)`, b.totalContributedCapital, '+')}
        ${kv(`Tiền hàng đã đặt tất cả các đơn (${b.allOrdersCount} đơn)`, b.totalOrderedGoodsCost, '-')}
        <div class="kv total"><span>= Vốn có sẵn</span><b class="${dash.availableCapital < 0 ? 'neg' : 'pos'}">${U.formatVnd(dash.availableCapital)}</b></div>
        <div class="kv total" style="border-top-style:dashed"><span>= Số dư tài khoản</span><b class="${dash.balance < 0 ? 'neg' : ''}">${U.formatVnd(dash.balance)}</b></div>`;

      // Khu vực Vốn góp (youngzone_funds)
      const badge = $('#dashFundsTotalBadge');
      if (badge) badge.textContent = U.formatVnd(b.totalContributedCapital);

      const funds = (st.funds || []).slice().sort((a, b2) => (b2.ts || Date.parse(b2.date) || 0) - (a.ts || Date.parse(a.date) || 0));
      $('#dashFunds').innerHTML = funds.length
        ? `<div class="mini-list">${funds
            .slice(0, 12)
            .map(
              (f) => `<div class="mini-row">
                <div class="ellipsis">
                  <b>${UI.esc(f.person || 'Vốn góp')} · <span class="num ${U.toNumber(f.amount) < 0 ? 'neg' : 'pos'}">${U.toNumber(f.amount) > 0 ? '+' : ''}${U.formatVnd(f.amount)}</span></b>
                  <small>${UI.esc(f.desc || 'Góp vốn kinh doanh')}${f.date ? ' · ' + UI.esc(f.date) : ''}</small>
                </div>
                <div class="actions">
                  <button class="icon-btn sm" data-act="openFundModal" data-id="${f.id}" aria-label="Sửa vốn góp" title="Sửa">${UI.icon('edit', 'ico-sm')}</button>
                  <button class="icon-btn sm btn-danger-ghost" data-act="deleteFund" data-id="${f.id}" aria-label="Xóa vốn góp" title="Xóa">${UI.icon('trash', 'ico-sm')}</button>
                </div>
              </div>`
            )
            .join('')}</div>`
        : UI.helpers.empty('Chưa có khoản vốn góp nào. Bấm "Thêm vốn góp" để ghi nhận.', 'wallet');

      // Biểu đồ 6 tháng
      const months = [];
      const now = new Date();
      for (let i = 5; i >= 0; i--) {
        months.push(U.monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
      }
      const series = months.map((m) => ({ m, ...F.calculateFinancialSummary(st.orders, m) }));
      const maxVal = Math.max(1, ...series.map((x) => Math.max(x.revenue, Math.abs(x.netProfit))));

      $('#dashChart').innerHTML = `
        <div class="bars">
          ${series
            .map(
              (x) => `
            <div class="bar-col" title="Tháng ${x.m}: Doanh thu ${U.formatVnd(x.revenue)} · Lãi thực ${U.formatVnd(x.netProfit)}">
              <div class="bar-stack">
                <div class="bar bar-rev" style="height:${Math.max(2, (x.revenue / maxVal) * 100)}%"></div>
                <div class="bar bar-pro ${x.netProfit < 0 ? 'neg' : ''}" style="height:${Math.max(2, (Math.abs(x.netProfit) / maxVal) * 100)}%"></div>
              </div>
              <small>${x.m.slice(5)}/${x.m.slice(2, 4)}</small>
              <b>${UI.shortMoney(x.revenue)}</b>
            </div>`
            )
            .join('')}
        </div>
        <div class="legend">
          <span><i class="lg lg-rev"></i>Doanh thu</span>
          <span><i class="lg lg-pro"></i>Lãi thực tế</span>
        </div>`;

      // Đơn gần đây
      const recent = st.orders.slice(0, 6);
      $('#dashRecent').innerHTML = recent.length
        ? `<div class="mini-list">${recent
            .map((o) => {
              const fin = F.calculateOrderFinancials(o);
              return `<div class="mini-row" data-act="editOrder" data-id="${o.id}">
                <div class="ellipsis"><b>${UI.esc(o.customer?.name || 'Khách lẻ')}</b><small>${UI.esc(o.code)}${o.trackingCode ? ' · ' + UI.esc(o.trackingCode) : ''} · ${U.formatDateOnly(o.createdAt)}</small></div>
                <div class="right">${UI.helpers.statusBadge(o.status)}<b class="num" style="margin-top:4px">${U.formatVnd(fin.total)}</b></div>
              </div>`;
            })
            .join('')}</div>`
        : UI.helpers.empty('Chưa có đơn hàng nào', 'orders');

      // Sắp hết hàng
      const low = UI.engine.catalog.getLowStockItems().slice(0, 6);
      $('#dashLow').innerHTML = low.length
        ? `<div class="mini-list">${low
            .map(
              (item) => `<div class="mini-row" data-act="editProduct" data-kind="inventory" data-id="${item.id}">
                <div class="ellipsis"><b>${UI.esc(item.name)}</b><small>${UI.esc(item.variant || item.sku || 'Kho sẵn')}</small></div>
                <span class="badge ${U.toNumber(item.qty) <= 0 ? 'badge-red' : 'badge-amber'}">Còn ${U.toNumber(item.qty)}</span>
              </div>`
            )
            .join('')}</div>`
        : UI.helpers.empty('Tồn kho đang ổn định', 'check');
    }
  };

  Object.assign(UI.actions, {
    dashMonth(el) {
      selectedMonth = el.value;
      UI.views.dashboard.update();
    },
    openFundModal(el) {
      const id = el && el.dataset && el.dataset.id ? el.dataset.id : '';
      const existing = id ? (UI.engine.getState().funds || []).find((f) => f.id === id) : null;
      const user = UI.engine.auth.getCurrentUser();
      const today = new Date().toISOString().slice(0, 10);

      UI.modal.open(
        existing ? 'Chỉnh sửa khoản vốn góp' : 'Ghi nhận vốn góp mới',
        `
          <form id="fundForm" class="form-grid" onsubmit="return false">
            <input type="hidden" name="id" value="${UI.esc(id)}" />
            <label>Người góp vốn *<input name="person" required value="${UI.esc(existing ? existing.person : user ? user.name : '')}" placeholder="VD: Khôi / Lâm / Quỹ chung" /></label>
            <label>Số tiền vốn góp (VND) *<input name="amount" required inputmode="numeric" value="${existing ? U.toNumber(existing.amount) : ''}" placeholder="VD: 5000000" /></label>
            <label>Ngày ghi nhận<input name="date" type="date" value="${UI.esc(existing ? existing.date || today : today)}" /></label>
            <label>Ghi chú / Mô tả<input name="desc" value="${UI.esc(existing ? existing.desc || '' : '')}" placeholder="VD: Góp vốn đợt 1 nhập hàng" /></label>
          </form>
          <div class="modal-actions">
            <button class="btn btn-ghost" data-act="closeModal">Hủy</button>
            <button class="btn btn-primary" data-act="saveFund">${UI.icon('check', 'ico-sm')} ${existing ? 'Cập nhật vốn góp' : 'Lưu vốn góp'}</button>
          </div>`
      );
    },
    async saveFund() {
      const d = Object.fromEntries(new FormData($('#fundForm')).entries());
      const raw = String(d.amount || '').trim();
      const signed = raw.startsWith('-') ? -Math.abs(U.toNumber(raw)) : U.toNumber(raw);
      if (!signed) { UI.toast('Vui lòng nhập số tiền vốn góp hợp lệ', 'warn'); return; }
      if (d.id) {
        await UI.engine.funds.update(d.id, { person: d.person, amount: signed, date: d.date, desc: d.desc });
        UI.toast('Đã cập nhật khoản vốn góp', 'info');
      } else {
        await UI.engine.funds.add({ person: d.person, amount: signed, date: d.date, desc: d.desc });
        UI.toast(`Đã ghi nhận vốn góp ${U.formatVnd(signed)}`, 'info');
      }
      UI.modal.close();
    },
    async deleteFund(el) {
      const f = (UI.engine.getState().funds || []).find((x) => x.id === el.dataset.id);
      if (!f || !confirm(`Xóa khoản vốn góp ${U.formatVnd(f.amount)} (${f.person || ''})?`)) return;
      await UI.engine.funds.remove(f.id);
      UI.toast('Đã xóa khoản vốn góp', 'info');
    }
  });
})();
