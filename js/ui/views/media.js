/* ============================================================================
 * YoungZoneShop UI – Tab "Link mua hàng" & Tab "Ảnh đơn hàng"
 * Hoạt động mượt trên cả PC và Điện thoại (Mobile Cards + Fullscreen Lightbox).
 * ============================================================================ */
(function () {
  const UI = window.YZUI;
  const U = YZCore.Utils;
  const $ = UI.$;

  /* ==========================================================================
   * 1. TAB LINK MUA HÀNG (`links`)
   * ========================================================================== */
  const linkFilter = { search: '', platform: '' };

  function collectAllPurchaseLinks() {
    const st = UI.engine.getState();
    const list = [];

    // 1. Link lưu riêng (có thể sửa/xóa trực tiếp)
    (st.savedLinks || []).forEach((lk) => {
      if (!lk || !lk.url) return;
      list.push({
        id: lk.id,
        editable: true,
        sourceType: 'saved',
        sourceLabel: 'Link đã lưu',
        title: lk.title || lk.platform || 'Nguồn hàng',
        url: lk.url,
        platform: lk.platform || U.detectPlatform(lk.url),
        priceHint: lk.priceHint || '',
        note: lk.note || '',
        ts: lk.updatedAt || lk.createdAt || 0
      });
    });

    // 2. Link từ Hàng đã đăng bán
    (st.postedItems || []).forEach((p) => {
      const url = p.link || p.sourceUrl || '';
      if (!url) return;
      list.push({
        id: p.id,
        editable: false,
        sourceType: 'posted',
        sourceLabel: 'Hàng đã đăng',
        title: p.name,
        url,
        platform: p.platform || U.detectPlatform(url),
        priceHint: p.cost ? `Vốn ${U.formatVnd(p.cost)} · Bán ${U.formatVnd(p.sell)}` : '',
        note: p.note || '',
        ts: p.updatedAt || p.createdAt || 0
      });
    });

    // 3. Link từ Kho hàng
    (st.inventory || []).forEach((i) => {
      const url = i.link || i.sourceUrl || '';
      if (!url) return;
      list.push({
        id: i.id,
        editable: false,
        sourceType: 'inventory',
        sourceLabel: 'Kho hàng',
        title: `${i.name}${i.variant ? ' (' + i.variant + ')' : ''}`,
        url,
        platform: i.platform || U.detectPlatform(url),
        priceHint: `Tồn ${U.toNumber(i.qty)} · Vốn ${U.formatVnd(i.cost)}`,
        note: i.note || '',
        ts: i.updatedAt || i.createdAt || 0
      });
    });

    // 4. Link từ từng sản phẩm trong Đơn hàng
    (st.orders || []).forEach((o) => {
      (o.items || []).forEach((it, idx) => {
        if (!it || !it.link) return;
        list.push({
          id: `${o.id}_${idx}`,
          orderId: o.id,
          editable: false,
          sourceType: 'order',
          sourceLabel: `Đơn ${o.code}`,
          title: it.name || 'Sản phẩm trong đơn',
          url: it.link,
          platform: U.detectPlatform(it.link),
          priceHint: o.customer?.name ? `Khách: ${o.customer.name}` : '',
          note: '',
          ts: o.createdAt || 0
        });
      });
    });

    return list.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }

  UI.views.links = {
    render() {
      return `
        <div class="toolbar">
          <input type="search" class="grow" placeholder="Tìm tên sản phẩm, sàn (Taobao/1688/Pinduoduo), URL…" value="${UI.esc(linkFilter.search)}" data-input="lkSearch" />
          <select id="lkPlatform" data-change="lkPlatform" class="input-sm" aria-label="Lọc nền tảng">
            <option value="">Tất cả sàn</option>
            <option value="Taobao" ${linkFilter.platform === 'Taobao' ? 'selected' : ''}>Taobao</option>
            <option value="1688" ${linkFilter.platform === '1688' ? 'selected' : ''}>1688</option>
            <option value="Tmall" ${linkFilter.platform === 'Tmall' ? 'selected' : ''}>Tmall</option>
            <option value="Pinduoduo" ${linkFilter.platform === 'Pinduoduo' ? 'selected' : ''}>Pinduoduo</option>
            <option value="Xianyu" ${linkFilter.platform === 'Xianyu' ? 'selected' : ''}>Xianyu</option>
            <option value="Shopee" ${linkFilter.platform === 'Shopee' ? 'selected' : ''}>Shopee</option>
            <option value="Web" ${linkFilter.platform === 'Web' ? 'selected' : ''}>Web khác</option>
          </select>
          <button class="btn btn-primary" data-act="openLinkModal">${UI.icon('plus', 'ico-sm')} Thêm link nguồn</button>
        </div>
        <div id="lkSummary" class="summary-line"></div>
        <div id="lkList" class="cards"></div>`;
    },
    update() {
      const box = $('#lkList');
      if (!box) return;
      const all = collectAllPurchaseLinks();
      const q = linkFilter.search.trim().toLowerCase();
      const rows = all.filter((r) => {
        if (linkFilter.platform && r.platform !== linkFilter.platform) return false;
        if (!q) return true;
        return [r.title, r.url, r.platform, r.sourceLabel, r.note].join(' ').toLowerCase().includes(q);
      });

      $('#lkSummary').innerHTML = `
        <span>Tổng <b>${rows.length}</b> link mua hàng</span>
        <span>Taobao/Tmall <b>${rows.filter((x) => x.platform === 'Taobao' || x.platform === 'Tmall').length}</b></span>
        <span>1688 <b>${rows.filter((x) => x.platform === '1688').length}</b></span>`;

      box.innerHTML = rows.length
        ? rows
            .map(
              (r) => `
          <article class="card card-hover" style="display:flex;flex-direction:column;gap:10px">
            <div class="oc-head">
              <div class="ellipsis">
                <b>${UI.esc(r.title)}</b>
                <div class="badges" style="margin-top:5px">
                  <span class="badge badge-blue">${UI.esc(r.platform)}</span>
                  <span class="badge badge-gray">${UI.esc(r.sourceLabel)}</span>
                </div>
              </div>
              ${
                r.editable
                  ? `<div class="actions">
                      <button class="icon-btn sm" data-act="openLinkModal" data-id="${r.id}" aria-label="Sửa link">${UI.icon('edit', 'ico-sm')}</button>
                      <button class="icon-btn sm btn-danger-ghost" data-act="deleteSavedLink" data-id="${r.id}" aria-label="Xóa link">${UI.icon('trash', 'ico-sm')}</button>
                    </div>`
                  : r.sourceType === 'posted' || r.sourceType === 'inventory'
                  ? `<button class="btn btn-sm" data-act="editProduct" data-kind="${r.sourceType}" data-id="${r.id}">${UI.icon('edit', 'ico-sm')} Sửa SP</button>`
                  : r.orderId
                  ? `<button class="btn btn-sm" data-act="editOrder" data-id="${r.orderId}">Xem đơn</button>`
                  : ''
              }
            </div>
            ${r.priceHint ? `<div class="small muted">${UI.esc(r.priceHint)}</div>` : ''}
            ${r.note ? `<div class="small subtle">${UI.esc(r.note)}</div>` : ''}
            <div class="link-bar">
              <a class="ellipsis" href="${UI.esc(r.url)}" target="_blank" rel="noopener">${UI.esc(r.url)}</a>
              <button class="btn btn-sm" data-act="copyText" data-text="${UI.esc(r.url)}" data-toast="Đã copy link mua hàng">${UI.icon('copy', 'ico-sm')} Copy</button>
              <a class="btn btn-sm btn-primary" href="${UI.esc(r.url)}" target="_blank" rel="noopener">Mở</a>
            </div>
          </article>`
            )
            .join('')
        : UI.helpers.empty('Chưa có link mua hàng nào. Bấm "Thêm link nguồn" hoặc gắn link trong sản phẩm.', 'link');
    }
  };

  /* ==========================================================================
   * 2. TAB ẢNH ĐƠN HÀNG (`order_images`)
   * ========================================================================== */
  const imgFilter = { type: 'all', search: '' };
  const IMG_TYPES = [
    { key: 'all', label: 'Tất cả ảnh' },
    { key: 'deposit', label: 'Ảnh cọc' },
    { key: 'beforeShip', label: 'Ảnh trước ship' },
    { key: 'afterShip', label: 'Ảnh sau ship' }
  ];

  function collectAllOrderImages() {
    const orders = UI.engine.getState().orders || [];
    const list = [];
    orders.forEach((o) => {
      const p = o.proofImages || {};
      const slots = [
        { type: 'deposit', label: 'Ảnh cọc', src: p.deposit || o.billImg || '' },
        { type: 'beforeShip', label: 'Ảnh trước ship', src: p.beforeShip || o.beforeShipImg || '' },
        { type: 'afterShip', label: 'Ảnh sau ship', src: p.afterShip || o.receiveBillImg || '' }
      ];
      slots.forEach((s) => {
        if (!s.src) return;
        list.push({
          orderId: o.id,
          orderCode: o.code || o.id,
          customerName: o.customer?.name || 'Khách lẻ',
          trackingCode: o.trackingCode || o.tracking || '',
          createdAt: o.createdAt || 0,
          type: s.type,
          typeLabel: s.label,
          src: s.src
        });
      });
    });
    return list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }

  UI.views.order_images = {
    render() {
      return `
        <div class="toolbar">
          <input type="search" class="grow" placeholder="Tìm mã đơn, mã vận đơn, tên khách hàng…" value="${UI.esc(imgFilter.search)}" data-input="oiSearch" />
        </div>
        <div class="chips" id="oiChips">
          ${IMG_TYPES.map((t) => `<button class="chip-btn ${t.key === imgFilter.type ? 'active' : ''}" data-act="oiFilter" data-t="${t.key}">${t.label}</button>`).join('')}
        </div>
        <div id="oiSummary" class="summary-line"></div>
        <div id="oiGrid" class="oi-grid"></div>`;
    },
    update() {
      const grid = $('#oiGrid');
      if (!grid) return;
      const all = collectAllOrderImages();
      const q = imgFilter.search.trim().toLowerCase();
      const rows = all.filter((r) => {
        if (imgFilter.type !== 'all' && r.type !== imgFilter.type) return false;
        if (!q) return true;
        return [r.orderCode, r.trackingCode, r.customerName, r.typeLabel].join(' ').toLowerCase().includes(q);
      });

      $('#oiSummary').innerHTML = `
        <span>Tổng <b>${rows.length}</b> ảnh</span>
        <span>Ảnh cọc <b>${all.filter((x) => x.type === 'deposit').length}</b></span>
        <span>Trước ship <b>${all.filter((x) => x.type === 'beforeShip').length}</b></span>
        <span>Sau ship <b>${all.filter((x) => x.type === 'afterShip').length}</b></span>`;

      grid.innerHTML = rows.length
        ? rows
            .map(
              (r, idx) => `
          <article class="card card-hover oi-card">
            <button class="oi-img-wrap" data-act="oiZoom" data-idx="${idx}" title="Xem phóng to">
              <img src="${UI.esc(r.src)}" loading="lazy" alt="${UI.esc(r.typeLabel)}" />
              <span class="badge ${r.type === 'deposit' ? 'badge-green' : r.type === 'beforeShip' ? 'badge-amber' : 'badge-blue'} oi-badge">${r.typeLabel}</span>
            </button>
            <div class="oi-meta">
              <div class="ellipsis"><b>${UI.esc(r.customerName)}</b></div>
              <small class="subtle">${UI.esc(r.orderCode)}${r.createdAt ? ' · ' + U.formatDateOnly(r.createdAt) : ''}</small>
              ${r.trackingCode ? `<div style="margin-top:4px"><button class="track-pill" style="padding:3px 8px;font-size:11px" data-act="copyText" data-text="${UI.esc(r.trackingCode)}" data-toast="Đã copy mã vận đơn">${UI.icon('truck', 'ico-sm')} ${UI.esc(r.trackingCode)}</button></div>` : ''}
              <div style="margin-top:8px"><button class="btn btn-sm btn-block" data-act="editOrder" data-id="${r.orderId}">Mở đơn hàng</button></div>
            </div>
          </article>`
            )
            .join('')
        : UI.helpers.empty('Chưa có ảnh đơn hàng nào phù hợp. Tải 3 ảnh (Cọc / Trước ship / Sau ship) trong form đơn hàng.', 'image');

      UI._oiCurrentRows = rows;
    }
  };

  Object.assign(UI.actions, {
    lkSearch(el) { linkFilter.search = el.value; UI.views.links.update(); },
    lkPlatform(el) { linkFilter.platform = el.value; UI.views.links.update(); },
    openLinkModal(el) {
      const id = el && el.dataset && el.dataset.id ? el.dataset.id : '';
      const existing = id ? UI.engine.savedLinks.list().find((x) => x.id === id) : null;
      UI.modal.open(
        existing ? 'Sửa link mua hàng' : 'Thêm link mua hàng gốc',
        `
          <form id="lkForm" class="form-grid" onsubmit="return false">
            <input type="hidden" name="id" value="${UI.esc(id)}" />
            <label class="span-2">Dán văn bản chia sẻ Taobao / 1688 / Pinduoduo (tự động trích xuất link)
              <textarea name="sourceText" data-input="lkExtract" rows="2" placeholder="VD: 【淘宝】https://m.tb.cn/h.xxxx 「Tên sản phẩm」"></textarea>
            </label>
            <label class="span-2">Tên sản phẩm / Nguồn hàng<input id="lkTitle" name="title" value="${UI.esc(existing ? existing.title : '')}" placeholder="VD: Xưởng Hoodie Boxy 1688" /></label>
            <label class="span-2">Link mua hàng gốc *<input id="lkUrl" name="url" required value="${UI.esc(existing ? existing.url : '')}" placeholder="https://…" /></label>
            <label>Giá tham khảo<input name="priceHint" value="${UI.esc(existing ? existing.priceHint || '' : '')}" placeholder="VD: 85¥ + 8¥ ship" /></label>
            <label>Ghi chú<input name="note" value="${UI.esc(existing ? existing.note || '' : '')}" placeholder="Tùy chọn" /></label>
          </form>
          <div class="modal-actions">
            <button class="btn btn-ghost" data-act="closeModal">Hủy</button>
            <button class="btn btn-primary" data-act="saveLinkItem">${UI.icon('check', 'ico-sm')} Lưu link</button>
          </div>`
      );
    },
    lkExtract(el) {
      const r = UI.engine.catalog.extractPrimaryPurchaseLink(el.value);
      if (r.url) {
        $('#lkUrl').value = r.url;
        if (!$('#lkTitle').value.trim() && r.suggestedName) $('#lkTitle').value = r.suggestedName;
        UI.toast(`Đã trích xuất link ${r.platform}`, 'info', 1800);
      }
    },
    async saveLinkItem() {
      const d = Object.fromEntries(new FormData($('#lkForm')).entries());
      if (d.id) await UI.engine.savedLinks.update(d.id, d);
      else await UI.engine.savedLinks.add(d);
      UI.modal.close();
      UI.toast('Đã lưu link mua hàng', 'info');
    },
    async deleteSavedLink(el) {
      if (!confirm('Xóa link mua hàng này?')) return;
      await UI.engine.savedLinks.remove(el.dataset.id);
      UI.toast('Đã xóa link', 'info');
    },

    oiSearch(el) { imgFilter.search = el.value; UI.views.order_images.update(); },
    oiFilter(el) {
      imgFilter.type = el.dataset.t;
      UI.$$('#oiChips .chip-btn').forEach((b) => b.classList.toggle('active', b.dataset.t === imgFilter.type));
      UI.views.order_images.update();
    },
    oiZoom(el) {
      const rows = UI._oiCurrentRows || [];
      const idx = Number(el.dataset.idx) || 0;
      if (!rows.length) return;
      UI.openGalleryLightbox(
        rows.map((r) => r.src),
        idx,
        `${rows[idx].orderCode} – ${rows[idx].typeLabel} (${rows[idx].customerName})`
      );
    }
  });
})();
