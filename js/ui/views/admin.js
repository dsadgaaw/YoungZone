/* ============================================================================
 * YoungZoneShop UI – Nhật ký hệ thống (Logs) & Cài đặt (Settings)
 * Gắn trực tiếp vào UI.engine.logs, UI.engine.settings, UI.engine.auth, UI.engine.db.
 * ============================================================================ */
(function () {
  const UI = window.YZUI;
  const U = YZCore.Utils;
  const F = YZCore.Finance;
  const C = YZCore.CONFIG;
  const $ = UI.$;

  const logFilter = { entity: '', search: '' };
  const ENTITY_LABEL = {
    order: 'Đơn hàng',
    balance: 'Số dư',
    fund: 'Vốn góp',
    inventory: 'Kho hàng',
    posted_item: 'Hàng đã đăng',
    voucher: 'Voucher',
    category: 'Danh mục',
    settings: 'Cài đặt',
    auth: 'Đăng nhập'
  };
  const ENTITY_ICON = {
    order: 'orders',
    balance: 'wallet',
    fund: 'wallet',
    inventory: 'inventory',
    posted_item: 'posted',
    voucher: 'catalog',
    category: 'posted',
    settings: 'settings',
    auth: 'check'
  };
  const ACTION_LABEL = {
    create: 'Tạo',
    update: 'Sửa',
    delete: 'Xóa',
    status: 'Trạng thái',
    balance: 'Biến động',
    restock: 'Nhập thêm',
    adjust: 'Điều chỉnh',
    fund: 'Vốn góp',
    login: 'Đăng nhập',
    logout: 'Đăng xuất'
  };

  /* ====================== NHẬT KÝ HỆ THỐNG ====================== */
  UI.views.logs = {
    render() {
      return `
        <div class="toolbar">
          <input type="search" class="grow" placeholder="Tìm mã đơn, nội dung, người thao tác…" value="${UI.esc(logFilter.search)}" data-input="logSearch" />
          <select data-change="logEntity" class="input-sm" aria-label="Lọc nhóm nhật ký">
            <option value="">Tất cả nhóm</option>
            ${Object.entries(ENTITY_LABEL)
              .map(([k, v]) => `<option value="${k}" ${k === logFilter.entity ? 'selected' : ''}>${v}</option>`)
              .join('')}
          </select>
          <button class="btn" data-act="exportLogs">${UI.icon('download', 'ico-sm')} Xuất CSV</button>
        </div>
        <div id="logList" class="log-list"></div>`;
    },
    update() {
      const box = $('#logList');
      if (!box) return;
      const rows = UI.engine.logs.list(logFilter);
      box.innerHTML = rows.length
        ? rows
            .map(
              (l) => `
          <div class="log-row ${l.entity === 'balance' ? 'is-balance' : ''}">
            <div class="log-icon">${UI.icon(ENTITY_ICON[l.entity] || 'logs', 'ico-sm')}</div>
            <div class="log-body">
              <div><span class="badge badge-gray">${UI.esc(ACTION_LABEL[l.action] || l.action)}</span> ${UI.esc(l.detail)}</div>
              <small class="subtle">${U.formatDateTime(l.ts)} · ${UI.esc(l.user || 'system')}</small>
            </div>
            ${
              l.balanceBefore !== undefined
                ? `<div class="log-bal">
                    <small>${U.formatVnd(l.balanceBefore)} → ${U.formatVnd(l.balanceAfter)}</small>
                    <b class="${U.toNumber(l.balanceDelta) < 0 ? 'neg' : 'pos'}">${U.toNumber(l.balanceDelta) > 0 ? '+' : ''}${U.formatVnd(l.balanceDelta)}</b>
                   </div>`
                : ''
            }
          </div>`
            )
            .join('')
        : UI.helpers.empty('Chưa có nhật ký thao tác nào', 'logs');
    }
  };

  /* ====================== CÀI ĐẶT ====================== */
  UI.views.settings = {
    render() {
      const st = UI.engine.getState();
      const s = st.settings;
      const bank = s.bank || {};
      const user = st.user || { name: '', username: '' };
      const modeMap = { sdk: 'SDK Realtime', rest: 'REST API (fallback)', offline: 'Offline (cache)', connecting: 'Đang kết nối', memory: 'In-Memory' };

      return `
        <div class="grid-2">
          <section class="card">
            <div class="card-head">
              <h4>Tỷ giá Taobao &amp; Công thức định giá</h4>
              <button class="btn btn-sm btn-primary" data-act="syncTaobaoRateNow">${UI.icon('refresh', 'ico-sm')} Cập nhật tỷ giá</button>
            </div>
            <div class="formula" style="margin-bottom:12px">
              <b>Tỷ giá áp dụng (youngzone_rmb_rate): 1¥ = ${U.toNumber(s.exchangeRate).toLocaleString('vi-VN')}đ</b><br/>
              <span class="subtle">
                ${s.baseExchangeRate ? `Tỷ giá gốc: ${U.toNumber(s.baseExchangeRate).toLocaleString('vi-VN')}đ` : 'Chưa đồng bộ API'}
                · Phí Taobao: +${U.toNumber(s.taobaoFeePercent)}%${U.toNumber(s.taobaoFeeFixed) ? ` + ${U.toNumber(s.taobaoFeeFixed)}đ` : ''}
                ${s.rateUpdatedAt ? ` · Cập nhật: ${U.formatDateTime(s.rateUpdatedAt)} (${UI.esc(s.rateSource || 'manual')})` : ''}
              </span>
            </div>
            <form id="finForm" class="form-grid" onsubmit="return false">
              <label>Tỷ giá thanh toán (nhập tay hoặc tự động)<input id="finRateInput" name="exchangeRate" inputmode="numeric" value="${U.toNumber(s.exchangeRate)}" /></label>
              <label>Phí chênh lệch Taobao (%)<input name="taobaoFeePercent" inputmode="decimal" value="${U.toNumber(s.taobaoFeePercent, 3)}" placeholder="VD: 3" /></label>
              <label>Phí cộng thêm cố định (đ/¥)<input name="taobaoFeeFixed" inputmode="numeric" value="${U.toNumber(s.taobaoFeeFixed, 0)}" placeholder="0" /></label>
              <label>Lãi mặc định (%)<input name="defaultProfitPercent" inputmode="decimal" value="${U.toNumber(s.defaultProfitPercent)}" /></label>
              <label>Ship VN cộng vào lãi (VND)<input name="vnShipFee" inputmode="numeric" value="${U.toNumber(s.vnShipFee)}" /></label>
              <label>Làm tròn giá bán
                <select name="roundStep">
                  ${[10, 1000, 5000, 10000, 50000]
                    .map((v) => `<option value="${v}" ${U.toNumber(s.roundStep) === v ? 'selected' : ''}>${v === 10 ? '10 (hàng chục)' : v.toLocaleString('vi-VN') + 'đ'}</option>`)
                    .join('')}
                </select>
              </label>
              <label>Kiểu làm tròn
                <select name="roundMode">
                  <option value="ceil" ${s.roundMode !== 'round' ? 'selected' : ''}>Làm tròn lên (bảo toàn lãi)</option>
                  <option value="round" ${s.roundMode === 'round' ? 'selected' : ''}>Làm tròn gần nhất</option>
                </select>
              </label>
              <label>Số dư đầu kỳ (VND)<input name="openingBalance" inputmode="numeric" value="${U.toNumber(s.openingBalance)}" /></label>
              <label class="span-2">Thời gian hàng về (in trong tin nhắn chốt đơn)<input name="leadTime" value="${UI.esc(s.leadTime || '')}" /></label>
              <label class="check span-2"><input type="checkbox" name="autoSyncRate" ${s.autoSyncRate !== false ? 'checked' : ''} /> Tự động cập nhật tỷ giá CNY/VND sát thanh toán Taobao khi mở app</label>
              <div class="span-2 formula">
                Vốn = (Giá nhập + Ship nội địa TQ) × Tỷ giá · Giá bán = Làm tròn(Vốn + Vốn × X% + ${U.formatVnd(s.vnShipFee)})
              </div>
              <button class="btn btn-primary span-2" data-act="saveFinance">${UI.icon('check', 'ico-sm')} Lưu cài đặt tài chính</button>
            </form>
          </section>

          <section class="card">
            <div class="card-head"><h4>Điều chỉnh số dư thủ công</h4></div>
            <p class="small muted" style="margin:0 0 12px">Ghi nhận chi phí ngoài đơn (túi gói hàng, chạy ads…) hoặc nạp/rút vốn. Nhập số âm cho khoản chi.</p>
            <div class="form-grid" style="margin-bottom:10px">
              <label>Số tiền (± VND)<input id="adjAmount" inputmode="numeric" placeholder="-200000" /></label>
              <label>Ghi chú<input id="adjNote" placeholder="VD: Mua túi zip &amp; hộp" /></label>
            </div>
            <button class="btn" data-act="addAdjust">${UI.icon('plus', 'ico-sm')} Ghi nhận điều chỉnh</button>
            <hr/>
            <div id="adjList"></div>
          </section>

          <section class="card">
            <div class="card-head"><h4>Thông tin Shop &amp; Ngân hàng (VietQR)</h4></div>
            <form id="shopForm" class="form-grid" onsubmit="return false">
              <label class="span-2">Tên shop<input name="shopName" value="${UI.esc(s.shopName || 'YoungZoneShop')}" /></label>
              <label>Số điện thoại<input name="shopPhone" value="${UI.esc(s.shopPhone || '')}" /></label>
              <label>Địa chỉ<input name="shopAddress" value="${UI.esc(s.shopAddress || '')}" /></label>
              <label>Mã ngân hàng (VietQR)<input name="bankCode" value="${UI.esc(bank.code || '')}" placeholder="VCB, MB, TCB, ACB…" /></label>
              <label>Số tài khoản<input name="bankAccount" value="${UI.esc(bank.account || '')}" /></label>
              <label class="span-2">Chủ tài khoản<input name="bankOwner" value="${UI.esc(bank.owner || '')}" style="text-transform:uppercase" /></label>
              <button class="btn btn-primary span-2" data-act="saveShop">${UI.icon('check', 'ico-sm')} Lưu thông tin shop</button>
            </form>
          </section>

          <section class="card">
            <div class="card-head"><h4>Firebase Realtime Database</h4></div>
            <div class="kv"><span class="muted">Trạng thái kết nối</span><b id="setDbMode">${modeMap[st.dbStatus.mode] || st.dbStatus.mode}</b></div>
            <div class="kv"><span class="muted">Database URL</span><code class="small ellipsis">${UI.esc(st.dbStatus.baseUrl || '')}</code></div>
            <label style="margin-top:8px">URL tùy chỉnh (để trống = dùng mặc định)
              <input id="dbUrl" value="${UI.esc(localStorage.getItem('yz_db_url') || '')}" placeholder="https://web-ban-hang-4fd4e-default-rtdb.asia-southeast1.firebasedatabase.app" />
            </label>
            <div class="actions" style="margin-top:10px">
              <button class="btn" data-act="saveDbUrl">Lưu &amp; kết nối lại</button>
            </div>
            <details class="small" style="margin-top:12px">
              <summary style="cursor:pointer;font-weight:600">Xem mẫu Firebase Rules (xử lý lỗi HTTP 401)</summary>
<pre>{
  "rules": {
    "youngzone_orders":            { ".read": true, ".write": true },
    "youngzone_inventory":         { ".read": true, ".write": true },
    "youngzone_posted_items":      { ".read": true, ".write": true },
    "youngzone_posted_categories": { ".read": true, ".write": true },
    "youngzone_web_categories":    { ".read": true, ".write": true },
    "youngzone_web_vouchers":      { ".read": true, ".write": true },
    "youngzone_logs":              { ".read": true, ".write": true },
    "youngzone_rmb_rate":          { ".read": true, ".write": true },
    "youngzone_funds":             { ".read": true, ".write": true },
    "youngzone_withdraws":         { ".read": true, ".write": true },
    "youngzone_customers":         { ".read": true, ".write": true },
    "youngzone_web_sidebar_config":{ ".read": true, ".write": true }
  }
}</pre>
            </details>
          </section>

          <section class="card span-2">
            <div class="card-head"><h4>Tài khoản, Avatar &amp; Sao lưu dữ liệu</h4><span class="badge badge-gray">v${C.VERSION}</span></div>
            <div class="grid-2" style="margin-bottom:0">
              <form id="pwForm" class="form-grid" onsubmit="return false">
                <div class="span-2" style="display:flex;align-items:center;gap:12px">
                  <img class="avatar-img lg" src="${UI.esc((s.avatars && s.avatars[user.username]) || './youngzoneshop.png')}" alt="${UI.esc(user.name)}" />
                  <div style="flex:1">
                    <div class="small" style="font-weight:700">${UI.esc(user.name)} (@${UI.esc(user.username)})</div>
                    <div class="actions" style="margin-top:6px">
                      <label class="btn btn-sm" style="margin:0;flex-direction:row">Đổi ảnh Avatar<input type="file" accept="image/*" hidden data-change="uploadAvatar" /></label>
                      ${s.avatars && s.avatars[user.username] ? '<button class="btn btn-sm btn-ghost" type="button" data-act="resetAvatar">Dùng logo mặc định</button>' : ''}
                    </div>
                  </div>
                </div>
                <label>Tên đăng nhập<input name="username" value="${UI.esc(user.username)}" autocomplete="username" /></label>
                <label>Tên hiển thị<input name="name" value="${UI.esc(user.name)}" /></label>
                <label>Mật khẩu mới<input name="pass" type="password" autocomplete="new-password" placeholder="Tối thiểu 6 ký tự" /></label>
                <label>Nhập lại mật khẩu<input name="pass2" type="password" autocomplete="new-password" /></label>
                <button class="btn btn-primary span-2" data-act="savePassword">Lưu tài khoản / Đổi mật khẩu</button>
              </form>
              <div style="display:flex;flex-direction:column;justify-content:space-between;gap:12px">
                <div>
                  <p class="small muted" style="margin:0 0 10px">Xuất toàn bộ dữ liệu hoặc danh sách đơn hàng để lưu trữ / đối soát trên Excel.</p>
                  <div class="actions">
                    <button class="btn" data-act="exportBackup">${UI.icon('download', 'ico-sm')} Sao lưu JSON</button>
                    <button class="btn" data-act="exportOrders">${UI.icon('download', 'ico-sm')} Đơn hàng CSV</button>
                  </div>
                </div>
                <div class="actions">
                  <button class="btn btn-danger-ghost" data-act="logout">${UI.icon('logout', 'ico-sm')} Đăng xuất</button>
                </div>
              </div>
            </div>
          </section>
        </div>`;
    },
    update() {
      const box = $('#adjList');
      if (!box) return;
      const st = UI.engine.getState();
      const adj = U.snapshotToList(st.settings.adjustments).sort((a, b) => (b.ts || 0) - (a.ts || 0));
      box.innerHTML = adj.length
        ? `<div class="mini-list">${adj
            .slice(0, 25)
            .map(
              (a) => `<div class="mini-row">
                <div><b class="num ${U.toNumber(a.amount) < 0 ? 'neg' : 'pos'}">${U.toNumber(a.amount) > 0 ? '+' : ''}${U.formatVnd(a.amount)}</b>
                  <small>${UI.esc(a.note || 'Điều chỉnh')} · ${U.formatDateOnly(a.ts)} · ${UI.esc(a.user || '')}</small></div>
                <button class="icon-btn sm btn-danger-ghost" data-act="delAdjust" data-id="${a.id}" aria-label="Xóa điều chỉnh">${UI.icon('trash', 'ico-sm')}</button>
              </div>`
            )
            .join('')}</div>`
        : '<p class="small subtle">Chưa có khoản điều chỉnh nào.</p>';
    }
  };

  Object.assign(UI.actions, {
    logSearch(el) { logFilter.search = el.value; UI.views.logs.update(); },
    logEntity(el) { logFilter.entity = el.value; UI.views.logs.update(); },
    exportLogs() {
      UI.downloadFile(`nhatky-${U.monthKey()}.csv`, UI.engine.logs.exportCsv(logFilter), 'text/csv;charset=utf-8');
      UI.toast('Đã xuất nhật ký CSV', 'info');
    },

    async syncTaobaoRateNow() {
      const f = $('#finForm');
      const d = f ? Object.fromEntries(new FormData(f).entries()) : {};
      UI.toast('Đang lấy tỷ giá CNY/VND thời gian thực…', 'info', 2000);
      const r = await UI.engine.settings.syncTaobaoRate({
        taobaoFeePercent: d.taobaoFeePercent !== undefined ? U.toNumber(d.taobaoFeePercent) : undefined,
        taobaoFeeFixed: d.taobaoFeeFixed !== undefined ? U.toNumber(d.taobaoFeeFixed) : undefined
      });
      UI.go('settings');
      UI.toast(`Đã cập nhật tỷ giá Taobao: 1¥ = ${r.exchangeRate.toLocaleString('vi-VN')}đ`, 'info', 3500);
    },
    async saveFinance() {
      const f = $('#finForm');
      const d = Object.fromEntries(new FormData(f).entries());
      const patch = {
        exchangeRate: U.toNumber(d.exchangeRate),
        taobaoFeePercent: U.toNumber(d.taobaoFeePercent, 3),
        taobaoFeeFixed: U.toNumber(d.taobaoFeeFixed, 0),
        autoSyncRate: Boolean(f.autoSyncRate && f.autoSyncRate.checked),
        defaultProfitPercent: U.toNumber(d.defaultProfitPercent),
        vnShipFee: U.toNumber(d.vnShipFee),
        roundStep: U.toNumber(d.roundStep),
        roundMode: d.roundMode,
        openingBalance: U.toNumber(d.openingBalance),
        leadTime: d.leadTime
      };
      if (patch.exchangeRate <= 0) { UI.toast('Tỷ giá RMB phải lớn hơn 0', 'warn'); return; }
      await UI.engine.settings.update(patch, `Cập nhật tài chính (tỷ giá ${patch.exchangeRate}đ, phí Taobao ${patch.taobaoFeePercent}%, ship VN ${U.formatVnd(patch.vnShipFee)})`);
      UI.toast('Đã lưu cài đặt tài chính', 'info');
    },
    async addAdjust() {
      const raw = $('#adjAmount').value.trim();
      const abs = Math.abs(U.toNumber(raw));
      const signed = raw.startsWith('-') ? -abs : abs;
      if (!signed) { UI.toast('Nhập số tiền điều chỉnh', 'warn'); return; }
      await UI.engine.settings.addBalanceAdjustment(signed, $('#adjNote').value);
      $('#adjAmount').value = '';
      $('#adjNote').value = '';
      UI.toast('Đã ghi nhận điều chỉnh số dư', 'info');
    },
    async delAdjust(el) {
      if (!confirm('Xóa khoản điều chỉnh số dư này?')) return;
      await UI.engine.settings.removeBalanceAdjustment(el.dataset.id);
      UI.toast('Đã xóa điều chỉnh', 'info');
    },
    async saveShop() {
      const d = Object.fromEntries(new FormData($('#shopForm')).entries());
      await UI.engine.settings.update(
        {
          shopName: d.shopName.trim() || 'YoungZoneShop',
          shopPhone: d.shopPhone.trim(),
          shopAddress: d.shopAddress.trim(),
          bank: {
            code: d.bankCode.trim().toUpperCase(),
            account: d.bankAccount.trim(),
            owner: d.bankOwner.trim().toUpperCase()
          }
        },
        'Cập nhật thông tin shop & ngân hàng'
      );
      UI.toast('Đã lưu thông tin shop', 'info');
    },
    saveDbUrl() {
      const url = $('#dbUrl').value.trim();
      if (url && !/^https:\/\/.+(firebaseio\.com|firebasedatabase\.app)$/.test(url.replace(/\/$/, ''))) {
        UI.toast('URL Firebase không hợp lệ', 'warn');
        return;
      }
      UI.engine.db.setCustomDatabaseUrl(url);
      location.reload();
    },
    async uploadAvatar(el) {
      const file = el.files && el.files[0];
      const user = UI.engine.auth.getCurrentUser();
      if (!file || !user) return;
      const dataUrl = await UI.compressImage(file, 256, 0.82);
      const avatars = { ...(UI.engine.getState().settings.avatars || {}), [user.username]: dataUrl };
      await UI.engine.settings.update({ avatars }, `Cập nhật ảnh avatar cho @${user.username}`);
      UI.go('settings');
      UI.toast('Đã cập nhật ảnh Avatar', 'info');
    },
    async resetAvatar() {
      const user = UI.engine.auth.getCurrentUser();
      if (!user) return;
      const avatars = { ...(UI.engine.getState().settings.avatars || {}) };
      delete avatars[user.username];
      await UI.engine.settings.update({ avatars }, `Đặt lại avatar mặc định cho @${user.username}`);
      UI.go('settings');
      UI.toast('Đã đặt lại avatar mặc định', 'info');
    },
    async savePassword() {
      const d = Object.fromEntries(new FormData($('#pwForm')).entries());
      if (d.pass !== d.pass2) { UI.toast('Mật khẩu nhập lại không khớp', 'warn'); return; }
      await UI.engine.auth.upsertAccount({ username: d.username, name: d.name, password: d.pass });
      $('#pwForm').reset();
      UI.toast('Đã cập nhật tài khoản', 'info');
    },
    exportBackup() {
      const st = UI.engine.getState();
      const safeSettings = U.clone(st.settings);
      delete safeSettings.auth;
      const data = {
        exportedAt: new Date().toISOString(),
        orders: st.orders,
        inventory: st.inventory,
        posted_items: st.postedItems,
        categories: st.categories,
        vouchers: st.vouchers,
        settings: safeSettings,
        logs: st.logs
      };
      UI.downloadFile(`youngzoneshop-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2), 'application/json');
      UI.toast('Đã tải bản sao lưu JSON', 'info');
    },
    exportOrders() {
      const st = UI.engine.getState();
      const rows = [
        ['Mã đơn', 'Ngày tạo', 'Khách hàng', 'SĐT', 'Địa chỉ', 'Sản phẩm', 'Tạm tính', 'Giảm giá', 'Tổng', 'Đã thu', 'Còn COD', 'Vốn', 'Phí phát sinh', 'Lãi thực', 'Trạng thái'],
        ...st.orders.map((o) => {
          const fin = F.calculateOrderFinancials(o);
          return [
            o.code,
            U.formatDateTime(o.createdAt),
            o.customer?.name || '',
            o.customer?.phone || '',
            o.customer?.address || '',
            (o.items || []).map((i) => `${i.name}${i.variant ? ' (' + i.variant + ')' : ''} x${i.qty}`).join('; '),
            fin.subtotal,
            fin.discount,
            fin.total,
            fin.paid,
            fin.remaining,
            fin.cogs,
            fin.extraFee,
            fin.profit,
            C.ORDER_STATUS[o.status]?.label || o.status
          ];
        })
      ];
      UI.downloadFile(`donhang-${U.monthKey()}.csv`, U.toCsv(rows), 'text/csv;charset=utf-8');
      UI.toast('Đã xuất danh sách đơn hàng CSV', 'info');
    }
  });
})();
