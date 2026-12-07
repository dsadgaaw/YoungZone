/* ============================================================================
 * YoungZoneShop UI – Application Shell
 * Gắn trực tiếp vào YZCore.YoungZoneEngine (giữ 100% logic cốt lõi).
 * Giao diện cố định duy nhất: Hip Hop / Streetwear / Drip.
 * Quản lý: Router, Auth UI, Modal, Toast, Máy tính giá & Tách link nhanh.
 * ============================================================================ */
(function () {
  const UI = (window.YZUI = window.YZUI || {});

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  UI.$ = $;
  UI.$$ = $$;
  UI.views = {};
  UI.actions = {};
  UI.currentView = 'dashboard';
  UI.engine = null;

  UI.NAV = [
    { id: 'dashboard', icon: 'dashboard', label: 'Tổng quan', bottom: true },
    { id: 'orders', icon: 'orders', label: 'Đơn hàng', bottom: true },
    { id: 'inventory', icon: 'inventory', label: 'Kho hàng', short: 'Kho', bottom: true },
    { id: 'posted', icon: 'posted', label: 'Hàng đã đăng', short: 'Đã đăng', bottom: true },
    { id: 'links', icon: 'link', label: 'Link mua hàng' },
    { id: 'order_images', icon: 'image', label: 'Ảnh đơn hàng' },
    { id: 'catalog', icon: 'catalog', label: 'Voucher & Danh mục' },
    { id: 'logs', icon: 'logs', label: 'Nhật ký' },
    { id: 'settings', icon: 'settings', label: 'Cài đặt' }
  ];

  /* ---------------- Escape & Helpers ---------------- */
  UI.esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  UI.shortMoney = (n) => {
    const v = YZCore.Utils.toNumber(n, 0);
    const abs = Math.abs(v);
    if (abs >= 1e9) return (v / 1e9).toFixed(2).replace(/\.?0+$/, '') + ' tỷ';
    if (abs >= 1e6) return (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'tr';
    if (abs >= 1e3) return Math.round(v / 1e3) + 'k';
    return String(Math.round(v));
  };

  UI.toast = (msg, type = 'info', ms = 2800) => {
    let box = $('#toastBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'toastBox';
      box.setAttribute('aria-live', 'polite');
      document.body.appendChild(box);
    }
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = msg;
    box.appendChild(el);
    setTimeout(() => el.classList.add('hide'), ms);
    setTimeout(() => el.remove(), ms + 320);
  };

  UI.copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    UI.toast(label || 'Đã copy vào clipboard', 'info', 2200);
  };

  UI.compressImage = (file, maxSide = 520, quality = 0.78) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve(reader.result);
        img.onload = () => {
          const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });

  UI.loadScript = (src) =>
    new Promise((res, rej) => {
      if (Array.from(document.scripts).some((s) => s.src === src)) return res();
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error('Không tải được thư viện ' + src));
      document.head.appendChild(s);
    });

  UI.downloadFile = (filename, content, mime) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: mime }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };

  let lbImages = [];
  let lbIndex = 0;
  let lbTitle = '';

  function renderLightbox() {
    let lb = $('#yzLightbox');
    if (!lb) {
      lb = document.createElement('div');
      lb.id = 'yzLightbox';
      lb.className = 'lightbox';
      lb.addEventListener('click', (e) => { if (e.target === lb) lb.remove(); });
      document.body.appendChild(lb);
    }
    const src = lbImages[lbIndex] || '';
    const multi = lbImages.length > 1;
    lb.innerHTML = `
      <div class="lightbox-stage">
        ${multi ? `<button class="icon-btn" data-act="lbPrev" aria-label="Ảnh trước">◀</button>` : ''}
        <img src="${UI.esc(src)}" alt="${UI.esc(lbTitle || 'Ảnh')}" />
        ${multi ? `<button class="icon-btn" data-act="lbNext" aria-label="Ảnh tiếp">▶</button>` : ''}
      </div>
      <div class="lightbox-bar">
        <span>${UI.esc(lbTitle || 'Ảnh')}${multi ? ` (${lbIndex + 1}/${lbImages.length})` : ''}</span>
        <a class="btn btn-sm" href="${UI.esc(src)}" download="${UI.esc((lbTitle || 'youngzoneshop').replace(/\s+/g, '-'))}-${lbIndex + 1}.jpg">${UI.icon('download', 'ico-sm')} Tải ảnh</a>
        <button class="btn btn-sm btn-primary" data-act="closeLightbox">Đóng</button>
      </div>`;
  }

  UI.openLightbox = (src, title) => {
    if (!src) return;
    lbImages = [src];
    lbIndex = 0;
    lbTitle = title || 'Ảnh chứng từ';
    renderLightbox();
  };

  UI.openGalleryLightbox = (images, startIdx, title) => {
    const arr = (images || []).filter(Boolean);
    if (!arr.length) return;
    lbImages = arr;
    lbIndex = Math.max(0, Math.min(arr.length - 1, Number(startIdx) || 0));
    lbTitle = title || 'Bộ ảnh sản phẩm';
    renderLightbox();
  };

  /* ---------------- UI Helpers ---------------- */
  const STATUS_COLOR = {
    new: 'blue',
    ordered: 'violet',
    shipping: 'amber',
    delivered: 'green',
    done: 'mono',
    cancelled: 'red'
  };

  UI.helpers = {
    statusBadge(code) {
      const st = YZCore.CONFIG.ORDER_STATUS[code] || YZCore.CONFIG.ORDER_STATUS.new;
      return `<span class="badge badge-${STATUS_COLOR[code] || 'gray'}">${UI.esc(st.label)}</span>`;
    },
    empty(msg, iconName = 'inventory') {
      return `<div class="empty">${UI.icon(iconName)}<p>${UI.esc(msg)}</p></div>`;
    },
    thumb(url) {
      return url
        ? `<img class="thumb" src="${UI.esc(url)}" loading="lazy" alt="" onerror="this.style.display='none'"/>`
        : `<div class="thumb thumb-empty">${UI.icon('shirt')}</div>`;
    },
    catName(id) {
      const c = (UI.engine.getState().categories || []).find((x) => x.id === id);
      return c ? c.name : '';
    },
    catOptions(selectedId) {
      const cats = UI.engine.getState().categories || [];
      return (
        '<option value="">— Chưa phân loại —</option>' +
        cats
          .map((c) => `<option value="${c.id}" ${c.id === selectedId ? 'selected' : ''}>${UI.esc(c.name)}</option>`)
          .join('')
      );
    }
  };

  /* ---------------- Modal ---------------- */
  UI.modal = {
    open(title, html, opts = {}) {
      $('#modalTitle').textContent = title;
      const body = $('#modalBody');
      body.innerHTML = html;
      const modal = $('#modal');
      modal.className = 'modal' + (opts.wide ? ' wide' : '') + (opts.cls ? ' ' + opts.cls : '');
      document.body.classList.add('modal-open');
      this._onClose = opts.onClose || null;
      if (opts.onMount) opts.onMount(body);
      return body;
    },
    close() {
      const modal = $('#modal');
      modal.className = 'modal hidden';
      document.body.classList.remove('modal-open');
      $('#modalBody').innerHTML = '';
      if (this._onClose) {
        const fn = this._onClose;
        this._onClose = null;
        fn();
      }
    },
    get isOpen() {
      return !$('#modal').classList.contains('hidden');
    }
  };

  /* ---------------- Khởi động ---------------- */
  UI.start = async function () {
    this.engine = new YZCore.YoungZoneEngine();
    window.yz = this.engine; // Giữ tiện ích debug qua DevTools
    if (UI.notifications) UI.notifications.init(this.engine);

    this.bindEvents();
    this.engine.subscribe((st) => this.onStateChange(st));
    this.engine.db.onPermissionError((err) => this.showPermissionBanner(err));

    // Khôi phục phiên đăng nhập ngay để không bị nháy màn hình login
    this.engine.auth.restoreSession();
    if (this.engine.auth.isAuthenticated()) this.showApp();
    else this.showLogin();

    await this.engine.init();
    this.onStateChange(this.engine.getState());
  };

  let rafId = null;
  UI.onStateChange = function (st) {
    this.updateDbStatus(st.dbStatus);
    if (!this.engine.auth.isAuthenticated()) return;
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = null;
      const fresh = this.engine.getState();
      const chip = $('#balanceChip');
      if (chip) {
        chip.innerHTML = `${UI.icon('wallet', 'ico-sm')} <span>${YZCore.Utils.formatVnd(fresh.balance)}</span>`;
        chip.classList.toggle('neg', fresh.balance < 0);
      }
      const rateChip = $('#rateChip');
      if (rateChip) {
        const r = YZCore.Utils.toNumber(fresh.settings.exchangeRate, 3650);
        rateChip.innerHTML = `${UI.icon('refresh', 'ico-sm')} <span>1¥ = ${r.toLocaleString('vi-VN')}đ</span>`;
      }
      this.renderUserBox();
      const v = this.views[this.currentView];
      if (v && v.update) v.update();
    });
  };

  UI.updateDbStatus = function (dbStatus) {
    if (!dbStatus) return;
    const map = {
      connecting: ['Đang kết nối', ''],
      sdk: ['Realtime', 'ok'],
      rest: ['REST API', 'warn'],
      offline: ['Offline', 'err'],
      memory: ['Local', 'ok']
    };
    const [label, cls] = map[dbStatus.mode] || map.connecting;
    const chip = $('#dbStatus');
    if (chip) {
      chip.className = 'chip ' + cls;
      chip.innerHTML = `<span class="dot"></span><span>${label}</span>`;
      chip.title = (dbStatus.baseUrl || '') + (dbStatus.mode === 'rest' ? ' (REST API fallback)' : '');
    }
    const loginDb = $('#loginDbState');
    if (loginDb) loginDb.textContent = `Kết nối dữ liệu: ${label}`;
    if (dbStatus.permissionError) this.showPermissionBanner(dbStatus.permissionError);
    if (dbStatus.mode === 'rest' && !this._restNotified) {
      this._restNotified = true;
      UI.toast('Firebase SDK gián đoạn → tự động chuyển sang REST API', 'warn', 4000);
    }
  };

  UI.showPermissionBanner = function (err) {
    const banner = $('#permBanner');
    if (!banner || !err) return;
    banner.innerHTML = `
      <div>
        <strong>Lỗi phân quyền HTTP ${err.status || 401}</strong> – Firebase từ chối truy cập
        ${err.path ? `nhánh <code>/${UI.esc(err.path)}</code>` : ''}.
        Kiểm tra Firebase Console → <b>Realtime Database → Rules</b> để cấp quyền <code>.read</code> / <code>.write</code>.
      </div>
      <button class="btn btn-sm btn-ghost" data-act="dismissBanner">Ẩn</button>`;
    banner.classList.remove('hidden');
  };

  /* ---------------- Auth Views ---------------- */
  UI.showLogin = function () {
    $('#app').classList.add('hidden');
    $('#loginScreen').classList.remove('hidden');
    const last = this.engine.auth.getLastUsername();
    if (last && $('#loginUser')) {
      $('#loginUser').value = last;
      $('#loginPass').focus();
    }
  };

  UI.renderUserBox = function () {
    const box = $('#userBox');
    const user = this.engine && this.engine.auth.getCurrentUser();
    if (!box || !user) return;
    const avatars = (this.engine.getState().settings && this.engine.getState().settings.avatars) || {};
    const avatarSrc = avatars[user.username] || './youngzoneshop.png';
    box.innerHTML = `
      <img class="avatar-img" src="${UI.esc(avatarSrc)}" alt="${UI.esc(user.name)}" onerror="this.outerHTML='<span class=avatar>${UI.esc((user.name || '?')[0].toUpperCase())}</span>'" />
      <div class="ellipsis"><b>${UI.esc(user.name)}</b><small>@${UI.esc(user.username)}</small></div>`;
  };

  UI.showApp = function () {
    $('#loginScreen').classList.add('hidden');
    $('#app').classList.remove('hidden');
    this.renderUserBox();
    this.renderNav();
    const hash = location.hash.replace('#', '');
    const target = this.views[hash] ? hash : localStorage.getItem('yz_last_view') || 'dashboard';
    this.go(target);
  };

  UI.renderNav = function () {
    $('#navMain').innerHTML = this.NAV.map(
      (n) => `<a href="#${n.id}" class="nav-item" data-act="go" data-view="${n.id}">${UI.icon(n.icon)}<span>${n.label}</span></a>`
    ).join('');

    $('#bottomNav').innerHTML =
      this.NAV.filter((n) => n.bottom)
        .map(
          (n) => `<a href="#${n.id}" class="bn-item" data-act="go" data-view="${n.id}">${UI.icon(n.icon)}<span>${n.short || n.label}</span></a>`
        )
        .join('') +
      `<a href="#" class="bn-item" data-act="openSidebar">${UI.icon('menu')}<span>Thêm</span></a>`;
  };

  UI.go = function (id) {
    if (!this.views[id]) id = 'dashboard';
    this.currentView = id;
    localStorage.setItem('yz_last_view', id);
    history.replaceState(null, '', '#' + id);
    const nav = this.NAV.find((n) => n.id === id);
    $('#viewTitle').textContent = nav ? nav.label : '';
    $$('[data-view]').forEach((el) => el.classList.toggle('active', el.dataset.view === id));

    const container = $('#view');
    const view = this.views[id];
    container.innerHTML = view.render();
    // Restart smooth fade-slide animation on tab switch
    container.style.animation = 'none';
    container.offsetHeight;
    container.style.animation = '';
    if (view.mount) view.mount(container);
    if (view.update) view.update();

    document.body.classList.remove('sidebar-open');
    window.scrollTo(0, 0);
  };

  /* ---------------- Global Event Delegation ---------------- */
  UI.bindEvents = function () {
    $('#loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const res = await this.engine.auth.login(
        $('#loginUser').value,
        $('#loginPass').value,
        $('#loginRemember').checked
      );
      if (!res.ok) {
        UI.toast(res.error || 'Đăng nhập thất bại', 'error');
        return;
      }
      this.showApp();
      UI.toast(`Chào mừng trở lại, ${res.user.name}`, 'info');
    });

    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const fn = this.actions[el.dataset.act];
      if (!fn) return;
      if (el.tagName === 'A' || el.tagName === 'BUTTON') e.preventDefault();
      Promise.resolve(fn.call(this, el, e)).catch((err) => this.handleError(err));
    });

    ['input', 'change'].forEach((type) => {
      document.addEventListener(type, (e) => {
        const el = e.target.closest(`[data-${type}]`);
        if (!el) return;
        const fn = this.actions[el.dataset[type]];
        if (fn) Promise.resolve(fn.call(this, el, e)).catch((err) => this.handleError(err));
      });
    });

    $('#modal').addEventListener('mousedown', (e) => {
      if (e.target.id === 'modal') this.modal.close();
    });
    document.addEventListener('keydown', (e) => {
      if ($('#yzLightbox')) {
        if (e.key === 'Escape') { $('#yzLightbox').remove(); return; }
        if (e.key === 'ArrowLeft' && lbImages.length > 1) { lbIndex = (lbIndex - 1 + lbImages.length) % lbImages.length; renderLightbox(); return; }
        if (e.key === 'ArrowRight' && lbImages.length > 1) { lbIndex = (lbIndex + 1) % lbImages.length; renderLightbox(); return; }
      }
      if (e.key === 'Escape' && this.modal.isOpen) this.modal.close();
    });
    window.addEventListener('hashchange', () => {
      const h = location.hash.replace('#', '');
      if (this.engine.auth.isAuthenticated() && h && h !== this.currentView && this.views[h]) {
        this.go(h);
      }
    });
  };

  UI.handleError = function (err) {
    console.error(err);
    if (err instanceof YZCore.FirebasePermissionError) {
      this.showPermissionBanner(err);
    }
    UI.toast(err.message || String(err), 'error', 5000);
  };

  Object.assign(UI.actions, {
    go(el) { this.go(el.dataset.view); },
    openQuickTools() {
      const s = UI.engine.getState().settings;
      UI.modal.open(
        'Máy tính giá & Tách link nhanh',
        `
          <h4 class="sec" style="margin-top:0;border-top:none;padding-top:0">Tính giá bán (RMB → VND · Lãi % + 50k ship VN · Làm tròn)</h4>
          <div class="form-grid">
            <label>Giá nhập (¥)<input id="qtPrice" data-input="qtCalc" inputmode="decimal" placeholder="VD: 100" /></label>
            <label>Ship nội địa TQ (¥)<input id="qtShip" data-input="qtCalc" inputmode="decimal" placeholder="VD: 10" /></label>
            <label>Tỷ giá (1¥ = ?đ)<input id="qtRate" data-input="qtCalc" inputmode="numeric" value="${YZCore.Utils.toNumber(s.exchangeRate)}" /></label>
            <label>Lãi %<input id="qtPct" data-input="qtCalc" inputmode="decimal" value="${YZCore.Utils.toNumber(s.defaultProfitPercent)}" /></label>
          </div>
          <div id="qtCalcOut" class="calc-box"></div>

          <h4 class="sec">Trích xuất link mua hàng gốc</h4>
          <textarea id="qtLinkIn" data-input="qtLink" rows="3" placeholder="Dán đoạn chia sẻ Taobao / 1688 / Pinduoduo / Xianyu…"></textarea>
          <div id="qtLinkOut" style="margin-top:10px"></div>`,
        { onMount: () => UI.actions.qtCalc() }
      );
    },
    qtCalc() {
      const out = $('#qtCalcOut');
      if (!out) return;
      const s = UI.engine.getState().settings;
      const p = YZCore.Finance.calculatePricing({
        importPrice: $('#qtPrice')?.value,
        cnShipFee: $('#qtShip')?.value,
        currency: 'RMB',
        exchangeRate: $('#qtRate')?.value,
        profitPercent: $('#qtPct')?.value,
        vnShipFee: s.vnShipFee,
        roundStep: s.roundStep,
        roundMode: s.roundMode
      });
      const U = YZCore.Utils;
      out.innerHTML = `
        <div class="kv"><span>Tiền vốn nhập (${U.formatRmb(p.originalTotal)})</span><b>${U.formatVnd(p.importCostVnd)}</b></div>
        <div class="kv muted"><span>Lãi ${p.profitPercent}% + Ship VN ${U.formatVnd(p.vnShipFee)}</span><span>${U.formatVnd(p.plannedProfit)}</span></div>
        <div class="kv total"><span>Giá bán (làm tròn ${UI.shortMoney(s.roundStep)})</span><b>${U.formatVnd(p.sellPrice)}</b></div>
        <div class="kv"><span>Lãi thực tế</span><b class="pos">${U.formatVnd(p.actualProfit)}</b></div>
        ${p.sellPrice ? `<button class="btn btn-sm" style="margin-top:8px" data-act="copyText" data-text="${p.sellPrice}" data-toast="Đã copy giá bán">${UI.icon('copy', 'ico-sm')} Copy giá bán</button>` : ''}`;
    },
    qtLink(el) {
      const out = $('#qtLinkOut');
      if (!out) return;
      const links = UI.engine.catalog.extractPurchaseLinks(el.value);
      out.innerHTML = links.length
        ? `<div class="mini-list">${links
            .map(
              (l) => `<div class="mini-row">
                <div class="ellipsis"><span class="badge badge-blue">${UI.esc(l.platform)}</span> <a href="${UI.esc(l.url)}" target="_blank" rel="noopener" class="small">${UI.esc(l.url)}</a></div>
                <button class="btn btn-sm" data-act="copyText" data-text="${UI.esc(l.url)}" data-toast="Đã copy link">${UI.icon('copy', 'ico-sm')} Copy</button>
              </div>`
            )
            .join('')}</div>`
        : el.value.trim()
        ? '<p class="small subtle">Không tìm thấy đường dẫn hợp lệ trong văn bản.</p>'
        : '';
    },
    openSidebar() { document.body.classList.add('sidebar-open'); },
    closeSidebar() { document.body.classList.remove('sidebar-open'); },
    closeModal() { this.modal.close(); },
    closeLightbox() { const lb = $('#yzLightbox'); if (lb) lb.remove(); },
    lbPrev() { if (lbImages.length > 1) { lbIndex = (lbIndex - 1 + lbImages.length) % lbImages.length; renderLightbox(); } },
    lbNext() { if (lbImages.length > 1) { lbIndex = (lbIndex + 1) % lbImages.length; renderLightbox(); } },
    openImage(el) { UI.openLightbox(el.dataset.src, el.dataset.title); },
    async syncRateQuick() {
      UI.toast('Đang cập nhật tỷ giá CNY/VND sát Taobao…', 'info', 2000);
      const r = await UI.engine.settings.syncTaobaoRate();
      UI.toast(`Tỷ giá mới: 1¥ = ${r.exchangeRate.toLocaleString('vi-VN')}đ (gốc ${r.baseRate.toLocaleString('vi-VN')}đ + ${r.taobaoFeePercent}%)`, 'info', 4000);
    },
    dismissBanner() { $('#permBanner').classList.add('hidden'); },
    async logout() {
      if (!confirm('Đăng xuất khỏi YoungZoneShop?')) return;
      await this.engine.auth.logout();
      location.reload();
    },
    copyFrom(el) {
      const target = $(el.dataset.target);
      if (!target) return;
      UI.copy(target.value !== undefined ? target.value : target.innerText, el.dataset.toast || 'Đã copy vào clipboard');
    },
    copyText(el) {
      UI.copy(el.dataset.text || '', el.dataset.toast || 'Đã copy');
    }
  });
})();
