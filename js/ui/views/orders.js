/* ============================================================================
 * YoungZoneShop UI – Quản lý Đơn hàng, Form Tạo/Sửa Đơn 4 khối & Bill giao hàng
 * Gắn trực tiếp vào UI.engine.orders (100% logic từ js/core/orders.js).
 * Tối ưu thao tác nhanh trên cả PC (sticky summary) & Điện thoại (full-screen).
 * ============================================================================ */
(function () {
  const UI = window.YZUI;
  const U = YZCore.Utils;
  const F = YZCore.Finance;
  const C = YZCore.CONFIG;
  const $ = UI.$;

  let filterStatus = 'active';
  let searchQuery = '';
  let draft = null;
  let editId = null;
  let activeProofSlot = 'deposit'; // Ô đang được chọn để nhận Ctrl+V dán ảnh
  let pasteListener = null;

  const FALLBACK_LOGO_SVG =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><circle cx="60" cy="60" r="56" fill="#ffffff" stroke="#18181b" stroke-width="6"/><text x="60" y="62" text-anchor="middle" font-family="Arial Black,sans-serif" font-size="40" font-weight="900" fill="#18181b">YZ</text><text x="60" y="88" text-anchor="middle" font-family="Arial,sans-serif" font-size="15" font-weight="800" letter-spacing="2" fill="#18181b">SHOP</text></svg>'
    );

  function loadLogoDataUrl(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth || 120;
          c.height = img.naturalHeight || 120;
          c.getContext('2d').drawImage(img, 0, 0);
          resolve(c.toDataURL('image/png'));
        } catch (e) {
          resolve(FALLBACK_LOGO_SVG);
        }
      };
      img.onerror = () => resolve(FALLBACK_LOGO_SVG);
      img.src = src;
    });
  }

  /* ====================== DANH SÁCH ĐƠN HÀNG ====================== */
  UI.views.orders = {
    render() {
      const pills = [
        ['active', 'Đang xử lý'],
        ['all', 'Tất cả'],
        ...Object.entries(C.ORDER_STATUS).map(([k, v]) => [k, v.label])
      ];
      return `
        <div class="toolbar">
          <input type="search" class="grow" placeholder="Tìm mã đơn, mã vận đơn, tên khách, SĐT, sản phẩm…" value="${UI.esc(searchQuery)}" data-input="orderSearch" />
          <button class="btn btn-primary" data-act="newOrder">${UI.icon('plus', 'ico-sm')} Lên đơn</button>
        </div>
        <div class="chips" id="orderChips">
          ${pills
            .map(([k, l]) => `<button class="chip-btn ${k === filterStatus ? 'active' : ''}" data-act="orderFilter" data-f="${k}">${l}</button>`)
            .join('')}
        </div>
        <div id="orderSummary" class="summary-line"></div>
        <div id="orderList" class="cards"></div>`;
    },

    update() {
      const list = $('#orderList');
      if (!list) return;
      const st = UI.engine.getState();
      const rows = UI.engine.orders.list({ status: filterStatus, search: searchQuery });

      let total = 0, remaining = 0, profit = 0;
      rows.forEach((o) => {
        if (o.status === 'cancelled') return;
        const fin = F.calculateOrderFinancials(o);
        total += fin.total;
        remaining += fin.remaining;
        profit += fin.profit;
      });

      const bd = st.balanceBreakdown || {};
      const cancelTxt = bd.cancelledOrdersCount > 0 ? ` (đã trừ ${bd.cancelledOrdersCount} hủy)` : '';
      $('#orderSummary').innerHTML = `
        <span>Tổng tất cả đơn hợp lệ: <b>${bd.allOrdersCount || 0} đơn · ${U.formatVnd(bd.allOrdersTotalValue || 0)}</b>${cancelTxt}</span>
        <span>Đang lọc: <b>${rows.length}</b> đơn · <b>${U.formatVnd(total)}</b></span>
        <span>Còn COD <b>${U.formatVnd(remaining)}</b></span>
        <span>Lãi <b>${U.formatVnd(profit)}</b></span>`;

      list.innerHTML = rows.length
        ? rows.map(renderOrderCard).join('')
        : UI.helpers.empty(st.ready.orders ? 'Không có đơn hàng phù hợp' : 'Đang đồng bộ đơn hàng…', 'orders');
    }
  };

  function renderOrderCard(o) {
    const fin = F.calculateOrderFinancials(o);
    const itemsText = (o.items || [])
      .map((i) => `${UI.esc(i.name)}${i.variant ? ` <span class="subtle">(${UI.esc(i.variant)})</span>` : ''} <b>×${i.qty}</b>`)
      .join(' · ');

    const payBadge =
      o.depositType === 'full' || fin.isFullDeposit
        ? '<span class="badge badge-green">Cọc 100%</span>'
        : fin.paid > 0
        ? `<span class="badge badge-amber">Cọc ${UI.shortMoney(fin.paid)}</span>`
        : '<span class="badge badge-gray">COD</span>';

    const proof = o.proofImages || {};
    const depImg = proof.deposit || o.billImg || '';
    const befImg = proof.beforeShip || o.beforeShipImg || '';
    const aftImg = proof.afterShip || o.receiveBillImg || '';
    const hasAnyProof = Boolean(depImg || befImg || aftImg);
    const tracking = o.trackingCode || o.tracking || '';

    const proofBtn = (src, label) =>
      src
        ? `<button class="proof-thumb has-img" data-act="openImage" data-src="${UI.esc(src)}" data-title="${UI.esc(o.code + ' – ' + label)}" title="Xem phóng to ${label}">
             <img src="${UI.esc(src)}" loading="lazy" alt="${label}" />
             <span>${label}</span>
           </button>`
        : `<div class="proof-thumb empty-slot"><span>Chưa có ${label.toLowerCase()}</span></div>`;

    return `
      <article class="card card-hover order-card st-${o.status}">
        <div class="oc-head">
          <div class="ellipsis">
            <b>${UI.esc(o.customer?.name || 'Khách lẻ')}</b>
            ${o.customer?.phone ? `<span class="muted small"> · ${UI.esc(o.customer.phone)}</span>` : ''}
            <div class="subtle small">${UI.esc(o.code)}${o.createdAt ? ' · ' + U.formatDateTime(o.createdAt) : ''}${o.createdBy ? ' · ' + UI.esc(o.createdBy) : ''}</div>
          </div>
          <select class="status-select" data-change="orderStatus" data-id="${o.id}" aria-label="Trạng thái đơn ${UI.esc(o.code)}">
            ${Object.entries(C.ORDER_STATUS)
              .map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v.label}</option>`)
              .join('')}
          </select>
        </div>

        ${tracking ? `<div><button class="track-pill" data-act="copyText" data-text="${UI.esc(tracking)}" data-toast="Đã copy mã vận đơn ${UI.esc(tracking)}">${UI.icon('truck', 'ico-sm')} <span>${UI.esc(tracking)}</span> ${UI.icon('copy', 'ico-sm')}</button></div>` : ''}

        <div class="oc-items">${itemsText || '<span class="subtle">Chưa có sản phẩm</span>'}</div>

        ${hasAnyProof ? `<div class="proof-strip">${proofBtn(depImg, 'Ảnh cọc')}${proofBtn(befImg, 'Trước ship')}${proofBtn(aftImg, 'Sau ship')}</div>` : ''}

        <div class="oc-money">
          <div><small>Tổng đơn</small><b>${U.formatVnd(fin.total)}</b></div>
          <div><small>Đã thu</small><b>${U.formatVnd(fin.paid)}</b></div>
          <div><small>Còn COD</small><b class="${fin.remaining > 0 ? 'warn' : ''}">${U.formatVnd(fin.remaining)}</b></div>
          <div><small>Lãi thực</small><b class="${fin.profit < 0 ? 'neg' : 'pos'}">${U.formatVnd(fin.profit)}</b></div>
        </div>

        <div class="oc-foot">
          <div class="badges">
            ${payBadge}
            ${o.voucherCode ? `<span class="badge badge-violet">${UI.esc(o.voucherCode)}</span>` : ''}
            ${F.isProfitRecognized(o) ? '<span class="badge badge-mono">Đã ghi nhận lãi</span>' : ''}
          </div>
          <div class="actions">
            <button class="btn btn-sm" data-act="orderMessage" data-id="${o.id}">${UI.icon('message', 'ico-sm')} Chốt đơn</button>
            <button class="btn btn-sm" data-act="orderBill" data-id="${o.id}">${UI.icon('bill', 'ico-sm')} Bill</button>
            <button class="icon-btn sm" data-act="editOrder" data-id="${o.id}" aria-label="Sửa đơn" title="Sửa đơn">${UI.icon('edit', 'ico-sm')}</button>
            <button class="icon-btn sm btn-danger-ghost" data-act="deleteOrder" data-id="${o.id}" aria-label="Xóa đơn" title="Xóa đơn">${UI.icon('trash', 'ico-sm')}</button>
          </div>
        </div>
      </article>`;
  }

  /* ====================== FORM TẠO / SỬA ĐƠN (4 KHỐI) ====================== */
  function createEmptyDraft() {
    return {
      customer: { name: '', phone: '', address: '', social: '' },
      items: [],
      trackingCode: '',
      proofImages: { deposit: '', beforeShip: '', afterShip: '' },
      voucherCode: '',
      voucherId: '',
      voucherDiscount: 0,
      manualDiscount: 0,
      depositType: 'none',
      paid: 0,
      extraFee: 0,
      status: 'new',
      note: ''
    };
  }

  function makeItemFromSource(src, id) {
    const st = UI.engine.getState();
    const defPct = U.toNumber(st.settings.defaultProfitPercent, 30);
    if (src === 'inventory') {
      const i = st.inventory.find((x) => x.id === id);
      if (!i) return null;
      return {
        source: 'inventory',
        refId: i.id,
        name: i.name,
        variant: i.variant || '',
        qty: 1,
        importPrice: i.importPrice ?? '',
        cnShipFee: i.cnShipFee ?? '',
        profitPercent: i.profitPercent ?? defPct,
        cost: U.toNumber(i.cost),
        price: U.toNumber(i.sell)
      };
    }
    if (src === 'posted') {
      const p = st.postedItems.find((x) => x.id === id);
      if (!p) return null;
      return {
        source: 'posted',
        refId: p.id,
        name: p.name,
        variant: '',
        qty: 1,
        importPrice: p.importPrice ?? '',
        cnShipFee: p.cnShipFee ?? '',
        profitPercent: p.profitPercent ?? defPct,
        cost: U.toNumber(p.cost),
        price: U.toNumber(p.sell),
        link: p.link || p.sourceUrl || ''
      };
    }
    return {
      source: 'custom',
      refId: '',
      name: '',
      variant: '',
      qty: 1,
      importPrice: '',
      cnShipFee: '',
      profitPercent: defPct,
      cost: 0,
      price: 0
    };
  }

  function attachPasteHandler() {
    detachPasteHandler();
    pasteListener = async (e) => {
      if (!draft) return;
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          e.preventDefault();
          const targetSlot = activeProofSlot || findFirstEmptyProofSlot();
          await setProofImageFromFile(targetSlot, file);
          break;
        }
      }
    };
    window.addEventListener('paste', pasteListener);
  }

  function detachPasteHandler() {
    if (pasteListener) {
      window.removeEventListener('paste', pasteListener);
      pasteListener = null;
    }
  }

  function findFirstEmptyProofSlot() {
    const p = (draft && draft.proofImages) || {};
    if (!p.deposit) return 'deposit';
    if (!p.beforeShip) return 'beforeShip';
    if (!p.afterShip) return 'afterShip';
    return 'deposit';
  }

  async function setProofImageFromFile(slot, file) {
    if (!draft || !file) return;
    const compressed = await UI.compressImage(file, 960, 0.78);
    draft.proofImages = draft.proofImages || { deposit: '', beforeShip: '', afterShip: '' };
    draft.proofImages[slot] = compressed;
    const labels = { deposit: 'Ảnh cọc', beforeShip: 'Ảnh trước ship', afterShip: 'Ảnh sau ship' };
    renderDraftProofs();
    UI.toast(`Đã lưu ${labels[slot] || 'ảnh chứng từ'}`, 'info', 1800);
  }

  function openOrderModal(order, isNew) {
    editId = isNew ? null : order.id;
    draft = U.clone(order);
    draft.proofImages = {
      deposit: draft.proofImages?.deposit || draft.billImg || '',
      beforeShip: draft.proofImages?.beforeShip || draft.beforeShipImg || '',
      afterShip: draft.proofImages?.afterShip || draft.receiveBillImg || ''
    };
    draft.trackingCode = draft.trackingCode || draft.tracking || '';
    activeProofSlot = findFirstEmptyProofSlot();

    const c = draft.customer || {};
    const st = UI.engine.getState();
    const rate = U.toNumber(st.settings.exchangeRate, 3650);
    const activeVouchers = (st.vouchers || []).filter((v) => F.validateVoucher(v, Number.MAX_SAFE_INTEGER).valid);

    UI.modal.open(
      isNew ? 'Tạo đơn hàng mới' : `Sửa đơn ${order.code}`,
      `
        <div class="od-scroll">
          <!-- KHỐI 1: THÔNG TIN KHÁCH & VẬN ĐƠN -->
          <section class="od-section">
            <div class="od-sec-head">
              <div class="od-sec-title"><span class="od-step-num">1</span> Thông tin khách &amp; Vận đơn</div>
              <select class="status-select" data-change="odField" data-field="status" aria-label="Trạng thái đơn">
                ${Object.entries(C.ORDER_STATUS)
                  .map(([k, v]) => `<option value="${k}" ${k === draft.status ? 'selected' : ''}>${v.label}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="form-grid">
              <label>Tên khách hàng<input data-input="odField" data-field="customer.name" value="${UI.esc(c.name)}" placeholder="VD: Nguyễn Minh Anh" /></label>
              <label>Số điện thoại<input data-input="odField" data-field="customer.phone" value="${UI.esc(c.phone)}" inputmode="tel" placeholder="09xx xxx xxx" /></label>
              <label class="span-2">Địa chỉ giao hàng<input data-input="odField" data-field="customer.address" value="${UI.esc(c.address)}" placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/thành" /></label>
              <label>Mã vận đơn (Tracking)
                <div class="input-group">
                  <input id="odTracking" data-input="odField" data-field="trackingCode" value="${UI.esc(draft.trackingCode)}" placeholder="VD: SF142512398" />
                  <button class="btn btn-sm" type="button" data-act="odPasteTracking" title="Dán nhanh từ clipboard">Dán</button>
                </div>
              </label>
              <label>Ghi chú đơn<input data-input="odField" data-field="note" value="${UI.esc(draft.note)}" placeholder="Size, màu, hẹn giao…" /></label>
            </div>
          </section>

          <!-- KHỐI 2: CHỌN SẢN PHẨM -->
          <section class="od-section">
            <div class="od-sec-head">
              <div class="od-sec-title"><span class="od-step-num">2</span> Sản phẩm trong đơn <span class="badge badge-gray" id="odItemCount">${draft.items.length} món</span></div>
              <span class="subtle tiny">Tỷ giá 1¥ = ${rate.toLocaleString('vi-VN')}đ</span>
            </div>
            <div class="picker">
              <div class="input-group">
                <input id="odPick" type="search" data-input="odPick" data-act="odPickFocus" placeholder="Tìm nhanh từ Kho hoặc Hàng đã đăng…" autocomplete="off" />
                <button class="btn btn-sm" type="button" data-act="odAddCustom">${UI.icon('plus', 'ico-sm')} Món ngoài</button>
              </div>
              <div id="odPickList" class="picker-list hidden"></div>
            </div>
            <div id="odItems" class="od-items"></div>
          </section>

          <!-- KHỐI 3: THANH TOÁN & CỌC -->
          <section class="od-section">
            <div class="od-sec-head">
              <div class="od-sec-title"><span class="od-step-num">3</span> Thanh toán &amp; Cọc</div>
              <span id="odVoucherMsg" class="small subtle"></span>
            </div>

            ${
              activeVouchers.length
                ? `<div>
                    <div class="small muted" style="margin-bottom:6px">Chọn nhanh Voucher:</div>
                    <div class="quick-chips" id="odVoucherChips">
                      ${activeVouchers
                        .slice(0, 8)
                        .map(
                          (v) => `<button type="button" class="quick-chip ${draft.voucherId === v.id ? 'active' : ''}" data-act="odToggleVoucherChip" data-id="${v.id}">${UI.esc(v.code)} (${v.type === 'percent' ? `-${v.value}%` : `-${UI.shortMoney(v.value)}`})</button>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }

            <div class="pay-seg" id="odPaySeg">
              <button type="button" class="pay-opt ${draft.depositType === 'full' ? 'active' : ''}" data-act="odSetPayType" data-type="full">
                <span>Cọc 100%</span><small>Ghi nhận lãi ngay</small>
              </button>
              <button type="button" class="pay-opt ${draft.depositType === 'partial' ? 'active' : ''}" data-act="odSetPayType" data-type="partial">
                <span>Cọc 1 phần + COD</span><small>Thu phần còn lại</small>
              </button>
              <button type="button" class="pay-opt ${draft.depositType === 'none' ? 'active' : ''}" data-act="odSetPayType" data-type="none">
                <span>COD 100%</span><small>Thu khi giao hàng</small>
              </button>
            </div>

            <div id="odPartialQuick" class="quick-chips ${draft.depositType === 'partial' ? '' : 'hidden'}">
              <button type="button" class="quick-chip" data-act="odQuickDeposit" data-pct="30">Cọc 30%</button>
              <button type="button" class="quick-chip" data-act="odQuickDeposit" data-pct="50">Cọc 50%</button>
              <button type="button" class="quick-chip" data-act="odQuickDeposit" data-amt="100000">100k</button>
              <button type="button" class="quick-chip" data-act="odQuickDeposit" data-amt="200000">200k</button>
              <button type="button" class="quick-chip" data-act="odQuickDeposit" data-amt="500000">500k</button>
            </div>

            <div class="form-grid">
              <label>Khách đã cọc / thanh toán (VND)
                <input id="odPaid" data-input="odField" data-field="paid" data-num="1" value="${draft.paid || ''}" inputmode="numeric" placeholder="0" />
              </label>
              <label>Nhập mã Voucher khác
                <div class="input-group">
                  <input id="odVoucher" value="${UI.esc(draft.voucherCode)}" placeholder="VD: YZ10" style="text-transform:uppercase" />
                  <button class="btn btn-sm" type="button" data-act="odApplyVoucher">Áp dụng</button>
                </div>
              </label>
              <label>Giảm giá thêm (VND)
                <input data-input="odField" data-field="manualDiscount" data-num="1" value="${draft.manualDiscount || ''}" inputmode="numeric" placeholder="0" />
              </label>
              <label>Phí phát sinh (VND)
                <input data-input="odField" data-field="extraFee" data-num="1" value="${draft.extraFee || ''}" inputmode="numeric" placeholder="0" />
              </label>
            </div>
          </section>

          <!-- KHỐI 4: 3 ẢNH CHỨNG TỪ -->
          <section class="od-section">
            <div class="od-sec-head">
              <div class="od-sec-title"><span class="od-step-num">4</span> 3 Ảnh chứng từ đơn hàng</div>
              <span class="subtle tiny hide-mobile">Kéo thả hoặc bấm ô rồi nhấn Ctrl+V để dán ảnh</span>
            </div>
            <div id="odProofGrid" class="proof-grid"></div>
          </section>
        </div>

        <!-- THANH TÓM TẮT & LƯU CỐ ĐỊNH Ở ĐÁY -->
        <div class="od-sticky-foot">
          <div id="odKpiStrip" class="od-kpi-strip"></div>
          <div class="od-foot-bar">
            <button class="btn btn-ghost" type="button" data-act="closeModal">Hủy</button>
            <button class="btn btn-primary" type="button" data-act="odSave">${UI.icon('check', 'ico-sm')} ${isNew ? 'Lưu đơn hàng' : 'Lưu thay đổi'}</button>
          </div>
        </div>`,
      {
        cls: 'order-sheet',
        onMount: () => {
          renderDraftItems();
          renderDraftProofs();
          renderDraftSummary();
          attachPasteHandler();
        },
        onClose: () => {
          detachPasteHandler();
          draft = null;
          editId = null;
        }
      }
    );
  }

  function renderDraftItems() {
    const box = $('#odItems');
    const countEl = $('#odItemCount');
    if (countEl && draft) countEl.textContent = `${draft.items.length} món`;
    if (!box || !draft) return;
    if (!draft.items.length) {
      box.innerHTML = '<p class="subtle small center" style="padding:12px 0;margin:0">Chưa có sản phẩm. Gõ vào ô tìm kiếm phía trên hoặc bấm <b>+ Món ngoài</b>.</p>';
      return;
    }
    const st = UI.engine.getState();
    box.innerHTML = draft.items
      .map((it, idx) => {
        const badge = { inventory: 'Kho sẵn', posted: 'Đã đăng', custom: 'Món ngoài' }[it.source] || 'Món ngoài';
        let stockInfo = '';
        if (it.source === 'inventory') {
          const inv = st.inventory.find((x) => x.id === it.refId);
          if (inv) stockInfo = `<span class="subtle tiny">Tồn: ${U.toNumber(inv.qty)}</span>`;
        }
        return `
          <div class="od-item">
            <div class="od-item-head">
              <div class="badges"><span class="badge badge-mono">${badge}</span>${stockInfo}</div>
              <button class="icon-btn sm btn-danger-ghost" type="button" data-act="odRemoveItem" data-idx="${idx}" aria-label="Xóa món">${UI.icon('close', 'ico-sm')}</button>
            </div>
            <div class="form-grid g4">
              <label class="span-2">Tên món<input data-input="odItem" data-idx="${idx}" data-field="name" value="${UI.esc(it.name)}" placeholder="Tên sản phẩm" /></label>
              <label>Size / Phân loại<input data-input="odItem" data-idx="${idx}" data-field="variant" value="${UI.esc(it.variant)}" placeholder="Đen / L" /></label>
              <label>Số lượng
                <div class="qty-stepper">
                  <button type="button" data-act="odQtyStep" data-idx="${idx}" data-delta="-1" aria-label="Giảm số lượng">−</button>
                  <input id="odQty${idx}" data-input="odItem" data-idx="${idx}" data-field="qty" value="${it.qty}" inputmode="numeric" />
                  <button type="button" data-act="odQtyStep" data-idx="${idx}" data-delta="1" aria-label="Tăng số lượng">+</button>
                </div>
              </label>
              <label>Giá nhập (¥)<input data-input="odItem" data-idx="${idx}" data-field="importPrice" value="${it.importPrice ?? ''}" inputmode="decimal" placeholder="0" /></label>
              <label>Ship nội địa TQ (¥)<input data-input="odItem" data-idx="${idx}" data-field="cnShipFee" value="${it.cnShipFee ?? ''}" inputmode="decimal" placeholder="0" /></label>
              <label>Lãi %<input data-input="odItem" data-idx="${idx}" data-field="profitPercent" value="${it.profitPercent ?? ''}" inputmode="decimal" placeholder="30" /></label>
              <label>Giá vốn (VND)<input id="odCost${idx}" data-input="odItem" data-idx="${idx}" data-field="cost" value="${it.cost || ''}" inputmode="numeric" /></label>
              <label class="span-2">Giá bán (VND · tự +50k ship VN &amp; làm tròn)<input id="odPrice${idx}" data-input="odItem" data-idx="${idx}" data-field="price" value="${it.price || ''}" inputmode="numeric" /></label>
            </div>
          </div>`;
      })
      .join('');
  }

  function renderDraftProofs() {
    const box = $('#odProofGrid');
    if (!box || !draft) return;
    const slots = [
      { key: 'deposit', label: '1. Ảnh cọc' },
      { key: 'beforeShip', label: '2. Ảnh trước ship' },
      { key: 'afterShip', label: '3. Ảnh sau ship' }
    ];
    box.innerHTML = slots
      .map((s) => {
        const src = (draft.proofImages && draft.proofImages[s.key]) || '';
        const isTarget = activeProofSlot === s.key;
        return `
          <div class="proof-slot ${isTarget ? 'paste-target' : ''}" data-slot="${s.key}" data-act="odSelectProofSlot">
            <span class="proof-slot-title">${s.label}</span>
            <div class="proof-slot-box" ${src ? `data-act="openImage" data-src="${UI.esc(src)}" data-title="${s.label}"` : ''}>
              ${src ? `<img src="${UI.esc(src)}" alt="${s.label}" />` : `<span class="subtle">${UI.icon('camera', 'ico-lg')}</span>`}
            </div>
            <div class="proof-slot-actions">
              <label class="btn btn-sm" style="margin:0;flex-direction:row">
                ${src ? 'Thay ảnh' : 'Chọn ảnh'}
                <input type="file" accept="image/*" hidden data-change="odProofUpload" data-slot="${s.key}" />
              </label>
              ${src ? `<button class="icon-btn sm btn-danger-ghost" type="button" data-act="odProofClear" data-slot="${s.key}" aria-label="Xóa ${s.label}">${UI.icon('trash', 'ico-sm')}</button>` : ''}
            </div>
          </div>`;
      })
      .join('');

    // Gắn kéo thả ảnh (drag & drop) vào từng ô
    UI.$$('.proof-slot', box).forEach((slotEl) => {
      slotEl.addEventListener('dragover', (e) => {
        e.preventDefault();
        slotEl.classList.add('drag-over');
      });
      slotEl.addEventListener('dragleave', () => slotEl.classList.remove('drag-over'));
      slotEl.addEventListener('drop', async (e) => {
        e.preventDefault();
        slotEl.classList.remove('drag-over');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file && file.type.startsWith('image/')) {
          await setProofImageFromFile(slotEl.dataset.slot, file);
        }
      });
    });
  }

  function renderDraftSummary() {
    const strip = $('#odKpiStrip');
    if (!strip || !draft) return;
    const st = UI.engine.getState();
    const subtotal = draft.items.reduce((s, it) => s + U.toNumber(it.qty) * U.toNumber(it.price), 0);

    let voucherDiscount = 0;
    let voucherMsg = '';
    if (draft.voucherId) {
      const v = st.vouchers.find((x) => x.id === draft.voucherId);
      const oldOrder = editId ? UI.engine.orders.getById(editId) : null;
      const adjUsed = oldOrder && oldOrder.voucherId === draft.voucherId ? Math.max(0, U.toNumber(v?.used) - 1) : U.toNumber(v?.used);
      const check = F.validateVoucher(v ? { ...v, used: adjUsed } : null, subtotal);
      voucherDiscount = check.valid ? check.discount : 0;
      voucherMsg = check.valid ? `${v.code}: −${U.formatVnd(voucherDiscount)}` : check.reason;
    }

    draft.voucherDiscount = voucherDiscount;
    draft.discount = Math.min(subtotal, voucherDiscount + U.toNumber(draft.manualDiscount));
    const fin = F.calculateOrderFinancials(draft);

    const paidInput = $('#odPaid');
    if (paidInput) {
      paidInput.disabled = draft.depositType === 'full' || draft.depositType === 'none';
      if (draft.depositType === 'full') paidInput.value = fin.total;
      else if (draft.depositType === 'none') paidInput.value = 0;
    }

    const vm = $('#odVoucherMsg');
    if (vm) {
      vm.textContent = voucherMsg;
      vm.className = voucherDiscount > 0 ? 'pos small' : 'subtle small';
    }

    UI.$$('#odVoucherChips .quick-chip').forEach((b) =>
      b.classList.toggle('active', b.dataset.id === draft.voucherId && voucherDiscount > 0)
    );
    UI.$$('#odPaySeg .pay-opt').forEach((b) =>
      b.classList.toggle('active', b.dataset.type === draft.depositType)
    );
    const partialQuick = $('#odPartialQuick');
    if (partialQuick) partialQuick.classList.toggle('hidden', draft.depositType !== 'partial');

    strip.innerHTML = `
      <div><small>Vốn nhập</small><b>${U.formatVnd(fin.cogs)}</b></div>
      <div><small>Tổng bán</small><b>${U.formatVnd(fin.subtotal)}</b></div>
      <div><small>Giảm giá</small><b class="${fin.discount ? 'neg' : ''}">${fin.discount ? '−' + U.formatVnd(fin.discount) : '0đ'}</b></div>
      <div><small>Đã cọc</small><b class="pos">${U.formatVnd(fin.paid)}</b></div>
      <div><small>Còn COD</small><b class="${fin.remaining ? 'warn' : ''}">${U.formatVnd(fin.remaining)}</b></div>
      <div><small>Lãi dự kiến</small><b class="${fin.profit < 0 ? 'neg' : 'pos'}">${U.formatVnd(fin.profit)}</b></div>`;
  }

  function openOrderSuccessModal(order) {
    const fin = F.calculateOrderFinancials(order);
    const msg = UI.engine.orders.generateOrderConfirmationMessage(order);
    UI.modal.open(
      'Đã lưu đơn hàng thành công',
      `
        <div class="success-hero">
          <div class="success-icon">${UI.icon('check', 'ico-lg')}</div>
          <div class="ellipsis">
            <b>${UI.esc(order.code)} · ${UI.esc(order.customer?.name || 'Khách lẻ')}</b>
            <div class="small muted">Tổng ${U.formatVnd(fin.total)} · ${fin.remaining > 0 ? `Còn COD ${U.formatVnd(fin.remaining)}` : 'Đã thanh toán 100%'} · Lãi ${U.formatVnd(fin.profit)}</div>
          </div>
        </div>
        <label>Tin nhắn chốt đơn (bấm Copy để gửi ngay cho khách)
          <textarea id="msgText" class="msg-text" rows="11">${UI.esc(msg)}</textarea>
        </label>
        <div class="modal-actions">
          <button class="btn btn-ghost" data-act="newOrder">${UI.icon('plus', 'ico-sm')} Lên đơn tiếp</button>
          <button class="btn" data-act="orderBill" data-id="${order.id}">${UI.icon('bill', 'ico-sm')} Xem / Tải Bill</button>
          <button class="btn btn-primary" data-act="copyFrom" data-target="#msgText" data-toast="Đã copy tin nhắn chốt đơn">${UI.icon('copy', 'ico-sm')} Copy tin nhắn chốt đơn</button>
        </div>`
    );
  }

  function setNested(obj, path, val) {
    const keys = path.split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) cur = cur[keys[i]] = cur[keys[i]] || {};
    cur[keys[keys.length - 1]] = val;
  }

  function showPickerResults(query) {
    const box = $('#odPickList');
    if (!box) return;
    const q = String(query || '').trim().toLowerCase();
    const st = UI.engine.getState();
    const inv = st.inventory
      .filter((i) => !q || [i.name, i.variant, i.sku].join(' ').toLowerCase().includes(q))
      .slice(0, 8)
      .map((i) => ({
        src: 'inventory', id: i.id, name: i.name, image: i.image, price: i.sell,
        sub: `${i.variant || 'Kho sẵn'} · Còn ${U.toNumber(i.qty)}`,
        disabled: U.toNumber(i.qty) <= 0
      }));
    const pos = st.postedItems
      .filter((p) => !q || (p.name || '').toLowerCase().includes(q))
      .slice(0, 8)
      .map((p) => ({
        src: 'posted', id: p.id, name: p.name, image: p.image, price: p.sell,
        sub: 'Hàng đã đăng (order)', disabled: false
      }));
    const all = [...inv, ...pos];
    box.innerHTML = all.length
      ? all
          .map(
            (r) => `<button type="button" class="pick-row ${r.disabled ? 'disabled' : ''}" data-act="odAddItem" data-src="${r.src}" data-id="${r.id}">
              ${UI.helpers.thumb(r.image)}
              <div class="ellipsis"><b>${UI.esc(r.name)}</b><small>${UI.esc(r.sub)}</small></div>
              <b class="num">${U.formatVnd(r.price)}</b>
            </button>`
          )
          .join('')
      : '<p class="subtle small center" style="padding:10px">Không tìm thấy sản phẩm phù hợp.</p>';
    box.classList.remove('hidden');
  }

  /* ====================== ACTIONS ====================== */
  Object.assign(UI.actions, {
    orderSearch(el) { searchQuery = el.value; UI.views.orders.update(); },
    orderFilter(el) {
      filterStatus = el.dataset.f;
      UI.$$('#orderChips .chip-btn').forEach((b) => b.classList.toggle('active', b.dataset.f === filterStatus));
      UI.views.orders.update();
    },
    newOrder(el) {
      const d = createEmptyDraft();
      if (el && el.dataset.src) {
        const it = makeItemFromSource(el.dataset.src, el.dataset.id);
        if (it) d.items.push(it);
      }
      openOrderModal(d, true);
    },
    editOrder(el) {
      const o = UI.engine.orders.getById(el.dataset.id);
      if (o) openOrderModal({ ...createEmptyDraft(), ...o, customer: { ...createEmptyDraft().customer, ...(o.customer || {}) } }, false);
    },
    async orderStatus(el) {
      const id = el.dataset.id;
      const old = UI.engine.orders.getById(id);
      if (!old || old.status === el.value) return;
      try {
        await UI.engine.orders.updateStatus(id, el.value);
        UI.toast(`${old.code}: ${C.ORDER_STATUS[el.value].label}`, 'info');
      } catch (err) {
        el.value = old.status;
        throw err;
      }
    },
    async deleteOrder(el) {
      const o = UI.engine.orders.getById(el.dataset.id);
      if (!o || !confirm(`Xóa đơn ${o.code}? Tồn kho và lượt voucher (nếu có) sẽ tự động được hoàn lại.`)) return;
      await UI.engine.orders.delete(o.id);
      UI.toast(`Đã xóa đơn ${o.code}`, 'info');
    },

    odField(el) {
      if (!draft) return;
      const val = el.dataset.num ? U.toNumber(el.value) : el.value;
      setNested(draft, el.dataset.field, val);
      renderDraftSummary();
    },
    async odPasteTracking() {
      try {
        const text = (await navigator.clipboard.readText()).trim();
        if (!text) { UI.toast('Clipboard đang trống', 'warn'); return; }
        draft.trackingCode = text;
        const inp = $('#odTracking');
        if (inp) inp.value = text;
        UI.toast(`Đã dán mã vận đơn: ${text}`, 'info', 1800);
      } catch (e) {
        UI.toast('Trình duyệt không cho đọc clipboard – vui lòng dán bằng tay', 'warn');
      }
    },
    odPickFocus(el) { showPickerResults(el.value); },
    odPick(el) { showPickerResults(el.value); },
    odAddItem(el) {
      if (el.classList.contains('disabled')) { UI.toast('Sản phẩm đã hết hàng trong kho', 'warn'); return; }
      const existing = draft.items.find((i) => i.source === el.dataset.src && i.refId === el.dataset.id);
      if (existing) existing.qty = U.toNumber(existing.qty) + 1;
      else {
        const it = makeItemFromSource(el.dataset.src, el.dataset.id);
        if (it) draft.items.push(it);
      }
      $('#odPick').value = '';
      $('#odPickList').classList.add('hidden');
      renderDraftItems();
      renderDraftSummary();
    },
    odAddCustom() {
      draft.items.push(makeItemFromSource('custom'));
      renderDraftItems();
      renderDraftSummary();
    },
    odRemoveItem(el) {
      draft.items.splice(Number(el.dataset.idx), 1);
      renderDraftItems();
      renderDraftSummary();
    },
    odQtyStep(el) {
      if (!draft) return;
      const idx = Number(el.dataset.idx);
      const it = draft.items[idx];
      if (!it) return;
      it.qty = Math.max(1, U.toNumber(it.qty, 1) + Number(el.dataset.delta));
      const inp = $('#odQty' + idx);
      if (inp) inp.value = it.qty;
      renderDraftSummary();
    },
    odItem(el) {
      if (!draft) return;
      const idx = Number(el.dataset.idx);
      const it = draft.items[idx];
      const f = el.dataset.field;
      if (['name', 'variant', 'importPrice', 'cnShipFee', 'profitPercent'].includes(f)) it[f] = el.value;
      else it[f] = Math.max(0, U.toNumber(el.value));

      if (['importPrice', 'cnShipFee', 'profitPercent'].includes(f)) {
        const s = UI.engine.getState().settings;
        const p = F.calculatePricing({
          importPrice: it.importPrice,
          cnShipFee: it.cnShipFee,
          currency: 'RMB',
          exchangeRate: s.exchangeRate,
          profitPercent: it.profitPercent,
          vnShipFee: s.vnShipFee,
          roundStep: s.roundStep,
          roundMode: s.roundMode
        });
        if (p.importCostVnd > 0) {
          it.cost = p.importCostVnd;
          it.price = p.sellPrice;
          const cEl = $('#odCost' + idx);
          const pEl = $('#odPrice' + idx);
          if (cEl) cEl.value = p.importCostVnd;
          if (pEl) pEl.value = p.sellPrice;
        }
      }
      renderDraftSummary();
    },

    odSetPayType(el) {
      if (!draft) return;
      draft.depositType = el.dataset.type;
      if (draft.depositType === 'none') draft.paid = 0;
      renderDraftSummary();
    },
    odQuickDeposit(el) {
      if (!draft) return;
      draft.depositType = 'partial';
      const fin = F.calculateOrderFinancials({ ...draft, depositType: 'partial' });
      const val = el.dataset.pct
        ? F.roundToTen((fin.total * Number(el.dataset.pct)) / 100, 10000, 'round')
        : Number(el.dataset.amt);
      draft.paid = Math.min(fin.total, Math.max(0, val));
      const inp = $('#odPaid');
      if (inp) inp.value = draft.paid;
      renderDraftSummary();
    },
    odToggleVoucherChip(el) {
      if (!draft) return;
      const vid = el.dataset.id;
      if (draft.voucherId === vid) {
        draft.voucherId = '';
        draft.voucherCode = '';
        const inp = $('#odVoucher');
        if (inp) inp.value = '';
        renderDraftSummary();
        return;
      }
      const v = UI.engine.getState().vouchers.find((x) => x.id === vid);
      if (!v) return;
      const sub = draft.items.reduce((s, it) => s + U.toNumber(it.qty) * U.toNumber(it.price), 0);
      const check = F.validateVoucher(v, sub);
      if (!check.valid) { UI.toast(check.reason, 'warn'); return; }
      draft.voucherId = v.id;
      draft.voucherCode = v.code.toUpperCase();
      const inp = $('#odVoucher');
      if (inp) inp.value = draft.voucherCode;
      renderDraftSummary();
      UI.toast(`Áp dụng ${v.code}: −${U.formatVnd(check.discount)}`, 'info', 1800);
    },
    odApplyVoucher() {
      const code = $('#odVoucher').value.trim().toUpperCase();
      if (!code) { draft.voucherCode = ''; draft.voucherId = ''; renderDraftSummary(); return; }
      const v = UI.engine.catalog.findVoucherByCode(code);
      if (!v) { UI.toast(`Mã "${code}" không tồn tại`, 'error'); return; }
      const sub = draft.items.reduce((s, it) => s + U.toNumber(it.qty) * U.toNumber(it.price), 0);
      const oldOrder = editId ? UI.engine.orders.getById(editId) : null;
      const adjUsed = oldOrder && oldOrder.voucherId === v.id ? Math.max(0, U.toNumber(v.used) - 1) : U.toNumber(v.used);
      const check = F.validateVoucher({ ...v, used: adjUsed }, sub);
      if (!check.valid) { UI.toast(check.reason, 'warn'); return; }
      draft.voucherId = v.id;
      draft.voucherCode = v.code.toUpperCase();
      renderDraftSummary();
      UI.toast(`Áp dụng ${v.code}: −${U.formatVnd(check.discount)}`, 'info');
    },

    odSelectProofSlot(el, e) {
      if (e && e.target.closest('button, label, input')) return;
      activeProofSlot = el.dataset.slot;
      UI.$$('#odProofGrid .proof-slot').forEach((s) => s.classList.toggle('paste-target', s.dataset.slot === activeProofSlot));
    },
    async odProofUpload(el) {
      const file = el.files && el.files[0];
      if (!file) return;
      await setProofImageFromFile(el.dataset.slot, file);
      el.value = '';
    },
    odProofClear(el) {
      if (!draft || !draft.proofImages) return;
      draft.proofImages[el.dataset.slot] = '';
      renderDraftProofs();
    },

    async odSave() {
      if (!draft) return;
      const btn = $('[data-act="odSave"]');
      btn.disabled = true;
      try {
        const payload = {
          customer: draft.customer,
          items: draft.items,
          trackingCode: draft.trackingCode || '',
          proofImages: draft.proofImages || { deposit: '', beforeShip: '', afterShip: '' },
          voucherId: draft.voucherDiscount > 0 ? draft.voucherId : '',
          voucherCode: draft.voucherDiscount > 0 ? draft.voucherCode : '',
          manualDiscount: U.toNumber(draft.manualDiscount),
          depositType: draft.depositType,
          paid: U.toNumber(draft.paid),
          extraFee: U.toNumber(draft.extraFee),
          status: draft.status,
          note: draft.note
        };
        const createdNew = !editId;
        const res = editId
          ? await UI.engine.orders.update(editId, payload)
          : await UI.engine.orders.create(payload);
        UI.modal.close();
        UI.toast(createdNew ? `Đã lưu đơn ${res.order.code}` : `Đã cập nhật đơn ${res.order.code}`, 'info');
        if (createdNew) {
          setTimeout(() => openOrderSuccessModal(res.order), 120);
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    },

    /* ---------------- Tin nhắn chốt đơn ---------------- */
    orderMessage(el) {
      const text = UI.engine.orders.generateOrderConfirmationMessage(el.dataset.id);
      UI.modal.open(
        'Tin nhắn chốt đơn',
        `
          <textarea id="msgText" class="msg-text" rows="15">${UI.esc(text)}</textarea>
          <div class="modal-actions">
            <button class="btn" data-act="orderBill" data-id="${el.dataset.id}">${UI.icon('bill', 'ico-sm')} Xem Bill giao hàng</button>
            <button class="btn btn-primary" data-act="copyFrom" data-target="#msgText" data-toast="Đã copy tin nhắn chốt đơn">${UI.icon('copy', 'ico-sm')} Copy tin nhắn</button>
          </div>`
      );
    },

    /* ---------------- Bill thanh toán khi giao hàng ---------------- */
    orderBill(el) {
      const b = UI.engine.orders.buildDeliveryPaymentBill(el.dataset.id);
      UI.modal.open(
        'Bill thanh toán khi giao hàng',
        `
          <div class="bill-wrap">
            <div id="billCard" class="bill">
              <div class="bill-head">
                <img id="billLogoImg" src="./youngzoneshop.png" alt="YoungZoneShop" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='youngzoneshop.png';}else{this.onerror=null;this.src='${FALLBACK_LOGO_SVG}';}" />
                <div>
                  <b>${UI.esc(b.shop.name.toUpperCase())}</b>
                  <small>${[b.shop.phone, b.shop.address].filter(Boolean).map(UI.esc).join(' · ') || 'Streetwear & Accessories'}</small>
                </div>
              </div>
              <h3>PHIẾU GIAO HÀNG &amp; THANH TOÁN</h3>
              <div class="bill-meta"><span>Mã: <b>${UI.esc(b.orderCode)}</b></span><span>${UI.esc(b.issuedDateText)}</span></div>
              ${b.trackingCode ? `<div class="bill-meta" style="margin-top:-4px"><span>Mã vận đơn: <b>${UI.esc(b.trackingCode)}</b></span></div>` : ''}
              <div class="bill-cus">
                <div><small>Người nhận</small><b>${UI.esc(b.customer.name)}</b>${b.customer.phone ? ' · ' + UI.esc(b.customer.phone) : ''}</div>
                ${b.customer.address ? `<div style="margin-top:4px"><small>Địa chỉ</small>${UI.esc(b.customer.address)}</div>` : ''}
              </div>
              <table class="bill-table">
                <thead><tr><th>Sản phẩm</th><th>SL</th><th>Thành tiền</th></tr></thead>
                <tbody>
                  ${b.items
                    .map(
                      (i) => `<tr><td>${UI.esc(i.name)}${i.variant ? `<small>${UI.esc(i.variant)}</small>` : ''}</td><td>${i.qty}</td><td>${U.formatVnd(i.lineTotal)}</td></tr>`
                    )
                    .join('')}
                </tbody>
              </table>
              <div class="bill-sum">
                ${b.totals.discount > 0 ? `<div><span>Tạm tính</span><span>${U.formatVnd(b.totals.subtotal)}</span></div><div><span>Giảm giá${b.totals.voucherCode ? ' (' + UI.esc(b.totals.voucherCode) + ')' : ''}</span><span>−${U.formatVnd(b.totals.discount)}</span></div>` : ''}
                <div><span>Tổng đơn</span><b>${U.formatVnd(b.totals.total)}</b></div>
                <div><span>Đã thanh toán</span><span>${U.formatVnd(b.totals.paid)}</span></div>
              </div>
              <div class="bill-cod ${b.isPrepaid ? 'paid' : ''}">
                ${b.isPrepaid ? '<b>ĐÃ THANH TOÁN 100% – KHÔNG THU TIỀN</b>' : `<small>THU HỘ KHI GIAO (COD)</small><b>${U.formatVnd(b.totals.codAmount)}</b>`}
              </div>
              ${b.vietQrUrl ? `<div class="bill-qr"><img src="${b.vietQrUrl}" crossorigin="anonymous" alt="VietQR" /><small>Quét QR chuyển khoản ${U.formatVnd(b.totals.codAmount)}</small></div>` : ''}
              <p class="bill-foot">Cảm ơn bạn đã ủng hộ ${UI.esc(b.shop.name)}<br/>Vui lòng quay video khi mở hàng để được hỗ trợ đổi trả.</p>
            </div>
          </div>
          <textarea id="billPlain" hidden>${UI.esc(b.plainText)}</textarea>
          <div class="modal-actions">
            <button class="btn" data-act="copyFrom" data-target="#billPlain" data-toast="Đã copy bill dạng chữ">${UI.icon('copy', 'ico-sm')} Copy chữ</button>
            <button class="btn" data-act="printBill">${UI.icon('print', 'ico-sm')} In</button>
            <button class="btn btn-primary" data-act="saveBillImage" data-code="${UI.esc(b.orderCode)}">${UI.icon('download', 'ico-sm')} Lưu ảnh PNG</button>
          </div>`
      );
    },
    printBill() {
      document.body.classList.add('printing-bill');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-bill'), 400);
    },
    async saveBillImage(el) {
      await UI.loadScript('https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js');
      const logoImg = $('#billLogoImg');
      if (logoImg && !logoImg.src.startsWith('data:')) {
        logoImg.src = await loadLogoDataUrl(logoImg.currentSrc || './youngzoneshop.png');
      }
      const canvas = await window.html2canvas($('#billCard'), { scale: 2, useCORS: true, allowTaint: true, backgroundColor: '#ffffff' });
      const filename = `Bill-${el.dataset.code}.png`;
      canvas.toBlob(async (blob) => {
        const file = new File([blob], filename, { type: 'image/png' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: filename }); return; } catch (e) {}
        }
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3000);
        UI.toast('Đã lưu ảnh Bill PNG', 'info');
      }, 'image/png');
    }
  });

  document.addEventListener('click', (e) => {
    const list = $('#odPickList');
    if (list && !e.target.closest('.picker')) list.classList.add('hidden');
  });
})();
