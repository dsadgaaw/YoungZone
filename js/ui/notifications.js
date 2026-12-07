/* ============================================================================
 * YoungZoneShop UI – Trung tâm Thông báo (Notification Center – PC & Mobile)
 * Tự động ghi nhận thông báo cho: đơn hàng, tồn kho, tỷ giá RMB/Taobao,
 * vốn góp/phát sinh và lỗi kết nối/phân quyền Firebase HTTP 401.
 * ============================================================================ */
(function () {
  const UI = (window.YZUI = window.YZUI || {});
  const U = YZCore.Utils;
  const $ = UI.$;
  const LS_KEY = 'yz_notifications_v1';
  const MAX_ITEMS = 100;

  let items = [];
  let filterUnreadOnly = false;

  const ENTITY_VIEW_MAP = {
    order: 'orders',
    inventory: 'inventory',
    posted_item: 'posted',
    fund: 'dashboard',
    balance: 'dashboard',
    settings: 'settings',
    link: 'links',
    voucher: 'catalog',
    category: 'catalog'
  };

  const ENTITY_TITLE_MAP = {
    order: 'Đơn hàng',
    inventory: 'Tồn kho',
    posted_item: 'Hàng đã đăng',
    fund: 'Vốn góp',
    balance: 'Biến động số dư',
    settings: 'Cài đặt & Tỷ giá',
    link: 'Link mua hàng',
    voucher: 'Mã giảm giá',
    category: 'Danh mục',
    system: 'Hệ thống'
  };

  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      items = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(items)) items = [];
    } catch (e) {
      items = [];
    }
  }

  function save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
    } catch (e) {}
  }

  function updateBadge() {
    const unread = items.filter((n) => !n.read).length;
    UI.$$('.notif-badge').forEach((el) => {
      el.textContent = unread > 99 ? '99+' : String(unread);
      el.classList.toggle('hidden', unread === 0);
    });
  }

  function renderModalList() {
    const box = $('#notifList');
    if (!box) return;
    const list = filterUnreadOnly ? items.filter((n) => !n.read) : items;
    if (!list.length) {
      box.innerHTML = UI.helpers.empty(
        filterUnreadOnly ? 'Không có thông báo chưa đọc' : 'Chưa có thông báo nào',
        'bell'
      );
      return;
    }
    box.innerHTML = `<div class="notif-list">${list
      .map(
        (n) => `
      <div class="notif-item ${n.read ? '' : 'unread'} type-${UI.esc(n.type || 'info')}" data-act="notifClick" data-id="${UI.esc(n.id)}">
        <div class="notif-dot"></div>
        <div class="notif-content">
          <div class="notif-title"><b>${UI.esc(n.title)}</b><small class="subtle">${U.formatDateTime(n.ts)}</small></div>
          <p>${UI.esc(n.message)}</p>
        </div>
        <button class="icon-btn sm btn-danger-ghost" data-act="notifDeleteOne" data-id="${UI.esc(n.id)}" aria-label="Xóa thông báo">${UI.icon('close', 'ico-sm')}</button>
      </div>`
      )
      .join('')}</div>`;
  }

  UI.notifications = {
    init(engine) {
      load();
      updateBadge();

      // Hook vào engine.logs.write để tự động phát thông báo cho mọi thao tác nghiệp vụ
      if (engine && engine.logs && !engine.logs._notifHooked) {
        engine.logs._notifHooked = true;
        const origWrite = engine.logs.write.bind(engine.logs);
        engine.logs.write = async (entry) => {
          const res = await origWrite(entry);
          if (entry && entry.entity !== 'auth' && entry.entity !== 'balance') {
            this.push({
              type: entry.action === 'delete' ? 'warn' : 'info',
              title: ENTITY_TITLE_MAP[entry.entity] || 'Cập nhật',
              message: entry.detail || `${entry.action} ${entry.ref || ''}`,
              view: ENTITY_VIEW_MAP[entry.entity] || 'dashboard'
            });
          }
          return res;
        };
      }

      // Hook cảnh báo lỗi kết nối & phân quyền Firebase HTTP 401
      if (engine && engine.db) {
        engine.db.onPermissionError((err) => {
          this.push({
            type: 'error',
            title: `Lỗi quyền Firebase HTTP ${err.status || 401}`,
            message: err.message,
            view: 'settings'
          });
        });
        engine.db.onStatusChange((st) => {
          if (st.mode === 'offline' && !this._offlinePushed) {
            this._offlinePushed = true;
            this.push({
              type: 'warn',
              title: 'Mất kết nối Firebase',
              message: 'Đang hiển thị dữ liệu cache cục bộ. Kiểm tra lại mạng hoặc URL Firebase.',
              view: 'settings'
            });
          } else if (st.mode === 'sdk' || st.mode === 'rest') {
            this._offlinePushed = false;
          }
        });
      }
    },

    push({ type = 'info', title = 'Thông báo', message = '', view = '' }) {
      const rec = {
        id: U.uid('N'),
        type,
        title: String(title),
        message: String(message),
        view: String(view || ''),
        ts: Date.now(),
        read: false
      };
      items.unshift(rec);
      if (items.length > MAX_ITEMS) items = items.slice(0, MAX_ITEMS);
      save();
      updateBadge();
      if ($('#notifList')) renderModalList();
    },

    openModal() {
      filterUnreadOnly = false;
      UI.modal.open(
        'Trung tâm Thông báo',
        `
          <div class="toolbar" style="margin-bottom:12px">
            <div class="chips" style="margin:0">
              <button class="chip-btn active" data-act="notifFilter" data-mode="all">Tất cả (${items.length})</button>
              <button class="chip-btn" data-act="notifFilter" data-mode="unread">Chưa đọc (${items.filter((x) => !x.read).length})</button>
            </div>
            <div style="flex:1"></div>
            <button class="btn btn-sm" data-act="notifReadAll">${UI.icon('check', 'ico-sm')} Đọc tất cả</button>
            <button class="btn btn-sm btn-danger-ghost" data-act="notifClearAll">${UI.icon('trash', 'ico-sm')} Xóa hết</button>
          </div>
          <div id="notifList"></div>`,
        { onMount: () => renderModalList() }
      );
    }
  };

  Object.assign(UI.actions, {
    openNotifications() { UI.notifications.openModal(); },
    notifFilter(el) {
      filterUnreadOnly = el.dataset.mode === 'unread';
      UI.$$('[data-act="notifFilter"]').forEach((b) => b.classList.toggle('active', b === el));
      renderModalList();
    },
    notifClick(el, e) {
      if (e && e.target.closest('[data-act="notifDeleteOne"]')) return;
      const n = items.find((x) => x.id === el.dataset.id);
      if (!n) return;
      n.read = true;
      save();
      updateBadge();
      if (n.view && UI.views[n.view]) {
        UI.modal.close();
        UI.go(n.view);
      } else {
        renderModalList();
      }
    },
    notifDeleteOne(el, e) {
      if (e) e.stopPropagation();
      items = items.filter((x) => x.id !== el.dataset.id);
      save();
      updateBadge();
      renderModalList();
    },
    notifReadAll() {
      items.forEach((n) => (n.read = true));
      save();
      updateBadge();
      renderModalList();
      UI.toast('Đã đánh dấu đọc tất cả thông báo', 'info', 1800);
    },
    notifClearAll() {
      if (!items.length || !confirm('Xóa toàn bộ thông báo?')) return;
      items = [];
      save();
      updateBadge();
      renderModalList();
    }
  });
})();
