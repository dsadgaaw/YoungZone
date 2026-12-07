/* ============================================================================
 * YoungZoneShop UI – Kho hàng, Hàng đã đăng bán, Danh mục & Voucher
 * Gắn trực tiếp vào UI.engine.catalog & YZCore.Finance.
 * ============================================================================ */
(function () {
  const UI = window.YZUI;
  const U = YZCore.Utils;
  const F = YZCore.Finance;
  const $ = UI.$;

  const filters = {
    inventory: { search: '', categoryId: '' },
    posted: { search: '', categoryId: '' }
  };

  let prodDraft = null;
  let prodEditId = null;

  /* ====================== KHO & HÀNG ĐÃ ĐĂNG ====================== */
  function createProductView(kind) {
    const isInv = kind === 'inventory';
    return {
      render() {
        const f = filters[kind];
        return `
          <div class="toolbar">
            <input type="search" class="grow" placeholder="Tìm tên sản phẩm, mã SKU, phân loại…" value="${UI.esc(f.search)}" data-input="prodSearch" data-kind="${kind}" />
            <select id="${kind}Cat" data-change="prodCat" data-kind="${kind}" class="input-sm" aria-label="Lọc danh mục"></select>
            <button class="btn btn-primary" data-act="newProduct" data-kind="${kind}">${UI.icon('plus', 'ico-sm')} ${isInv ? 'Nhập kho' : 'Đăng sản phẩm'}</button>
          </div>
          <div id="${kind}Summary" class="summary-line"></div>
          <div id="${kind}List" class="prod-grid"></div>`;
      },
      update() {
        const list = $(`#${kind}List`);
        if (!list) return;
        const f = filters[kind];
        const st = UI.engine.getState();

        $(`#${kind}Cat`).innerHTML =
          '<option value="">Tất cả danh mục</option>' +
          st.categories.map((c) => `<option value="${c.id}" ${c.id === f.categoryId ? 'selected' : ''}>${UI.esc(c.name)}</option>`).join('');

        const rows = isInv
          ? UI.engine.catalog.listInventory(f)
          : UI.engine.catalog.listPostedItems(f);

        if (isInv) {
          const totalUnits = rows.reduce((s, i) => s + U.toNumber(i.qty), 0);
          const totalVal = rows.reduce((s, i) => s + U.toNumber(i.qty) * U.toNumber(i.cost), 0);
          $('#inventorySummary').innerHTML = `
            <span><b>${rows.length}</b> mã hàng</span>
            <span><b>${totalUnits}</b> sản phẩm tồn</span>
            <span>Giá trị tồn <b>${U.formatVnd(totalVal)}</b></span>`;
        } else {
          const selling = rows.filter((p) => p.status !== 'paused').length;
          $('#postedSummary').innerHTML = `
            <span><b>${rows.length}</b> sản phẩm đã đăng</span>
            <span><b>${selling}</b> đang bán</span>`;
        }

        list.innerHTML = rows.length
          ? rows.map((p) => renderProductCard(p, kind)).join('')
          : UI.helpers.empty(isInv ? 'Kho chưa có sản phẩm nào' : 'Chưa có sản phẩm đã đăng bán', isInv ? 'inventory' : 'posted');
      }
    };
  }

  UI.views.inventory = createProductView('inventory');
  UI.views.posted = createProductView('posted');

  function renderProductCard(p, kind) {
    const isInv = kind === 'inventory';
    const profit = U.toNumber(p.sell) - U.toNumber(p.cost);
    const badge = isInv
      ? `<span class="badge ${U.toNumber(p.qty) <= 0 ? 'badge-red' : U.toNumber(p.qty) <= U.toNumber(p.lowStock, 1) ? 'badge-amber' : 'badge-green'}">Tồn ${U.toNumber(p.qty)}</span>`
      : `<span class="badge ${p.status === 'paused' ? 'badge-gray' : 'badge-green'}">${p.status === 'paused' ? 'Tạm ngừng' : 'Đang bán'}</span>`;

    const meta = [UI.helpers.catName(p.categoryId), p.variant, p.sku, p.platforms].filter(Boolean).map(UI.esc).join(' · ');
    const imgs = Array.isArray(p.images) && p.images.length ? p.images : p.image ? [p.image] : [];
    const link = p.link || p.sourceUrl || '';

    return `
      <article class="card card-hover prod-card">
        <div class="pc-top">
          ${UI.helpers.thumb(imgs[0] || '')}
          <div class="pc-info">
            <b>${UI.esc(p.name)}</b>
            ${meta ? `<small class="subtle">${meta}</small>` : ''}
            <div class="badges" style="margin-top:4px">
              ${badge}
              ${imgs.length > 0 ? `<span class="badge badge-gray">${imgs.length} ảnh</span>` : ''}
            </div>
          </div>
        </div>

        ${
          imgs.length > 0
            ? `<div class="gal-strip">${imgs
                .map(
                  (src, idx) =>
                    `<button class="gal-thumb" data-act="openProdGallery" data-kind="${kind}" data-id="${p.id}" data-idx="${idx}" title="Xem ảnh ${idx + 1}/${imgs.length}"><img src="${UI.esc(src)}" loading="lazy" alt="" /></button>`
                )
                .join('')}</div>`
            : ''
        }

        ${
          link
            ? `<div class="link-bar">
                <span class="badge badge-blue">${UI.esc(p.platform || U.detectPlatform(link))}</span>
                <a class="ellipsis" href="${UI.esc(link)}" target="_blank" rel="noopener">${UI.esc(link)}</a>
                <button class="icon-btn sm" data-act="copyText" data-text="${UI.esc(link)}" data-toast="Đã copy link hàng gốc" aria-label="Copy link hàng gốc" title="Copy link gốc">${UI.icon('copy', 'ico-sm')}</button>
              </div>`
            : ''
        }

        <div class="pc-money">
          <div>
            <small>Vốn nhập</small>
            <b>${U.formatVnd(p.cost)}</b>
            ${p.currency === 'RMB' ? `<span class="tiny subtle">${U.formatRmb(U.toNumber(p.importPrice) + U.toNumber(p.cnShipFee))}</span>` : ''}
          </div>
          <div><small>Giá bán</small><b>${U.formatVnd(p.sell)}</b></div>
          <div><small>Lãi / sp</small><b class="${profit < 0 ? 'neg' : 'pos'}">${U.formatVnd(profit)}</b></div>
        </div>

        <div class="actions">
          <button class="btn btn-sm btn-primary" data-act="newOrder" data-src="${kind}" data-id="${p.id}" ${isInv && U.toNumber(p.qty) <= 0 ? 'disabled' : ''}>${UI.icon('orders', 'ico-sm')} Lên đơn</button>
          ${isInv ? `<button class="btn btn-sm" data-act="restockProduct" data-id="${p.id}">${UI.icon('plus', 'ico-sm')} Nhập thêm</button>` : ''}
          <button class="icon-btn sm" data-act="editProduct" data-kind="${kind}" data-id="${p.id}" aria-label="Sửa sản phẩm" title="Sửa">${UI.icon('edit', 'ico-sm')}</button>
          <button class="icon-btn sm btn-danger-ghost" data-act="deleteProduct" data-kind="${kind}" data-id="${p.id}" aria-label="Xóa sản phẩm" title="Xóa">${UI.icon('trash', 'ico-sm')}</button>
        </div>
      </article>`;
  }

  /* ====================== MODAL SẢN PHẨM ====================== */
  function emptyProduct(kind) {
    const s = UI.engine.getState().settings;
    return {
      kind,
      name: '',
      categoryId: '',
      variant: '',
      sku: '',
      qty: 1,
      lowStock: 1,
      currency: 'RMB',
      importPrice: '',
      cnShipFee: '',
      exchangeRate: U.toNumber(s.exchangeRate, 3650),
      profitPercent: U.toNumber(s.defaultProfitPercent, 30),
      autoSell: true,
      sell: 0,
      image: '',
      images: [],
      link: '',
      sourceText: '',
      note: '',
      status: 'selling',
      platforms: '',
      countInBalance: true
    };
  }

  function renderProductCalc() {
    const box = $('#pdCalc');
    if (!box || !prodDraft) return;
    const s = UI.engine.getState().settings;
    const p = F.calculatePricing({
      importPrice: prodDraft.importPrice,
      cnShipFee: prodDraft.cnShipFee,
      currency: prodDraft.currency,
      exchangeRate: prodDraft.exchangeRate,
      profitPercent: prodDraft.profitPercent,
      vnShipFee: s.vnShipFee,
      roundStep: s.roundStep,
      roundMode: s.roundMode
    });
    if (prodDraft.autoSell) {
      prodDraft.sell = p.sellPrice;
      const sellEl = $('#pdSell');
      if (sellEl) sellEl.value = p.sellPrice || '';
    }
    const finalProfit = U.toNumber(prodDraft.sell) - p.importCostVnd;

    box.innerHTML = `
      <div class="kv"><span>Tiền vốn nhập ${prodDraft.currency === 'RMB' ? `(${U.formatRmb(p.originalTotal)} × ${U.toNumber(prodDraft.exchangeRate).toLocaleString('vi-VN')})` : ''}</span><b>${U.formatVnd(p.importCostVnd)}</b></div>
      <div class="kv muted"><span>Lãi ${p.profitPercent}% trên vốn</span><span>${U.formatVnd(p.percentProfit)}</span></div>
      <div class="kv muted"><span>+ Ship Việt Nam cố định</span><span>${U.formatVnd(p.vnShipFee)}</span></div>
      <div class="kv muted"><span>Giá trước làm tròn</span><span>${U.formatVnd(p.rawSellPrice)}</span></div>
      <div class="kv total"><span>Giá bán (làm tròn ${UI.shortMoney(s.roundStep)})</span><b>${U.formatVnd(p.sellPrice)}</b></div>
      <div class="kv"><span>Lãi thực tế${prodDraft.autoSell ? '' : ' (giá tự đặt)'}</span><b class="${finalProfit < 0 ? 'neg' : 'pos'}">${U.formatVnd(finalProfit)}</b></div>`;
  }

  function openProductModal(kind, item, isNew) {
    prodEditId = isNew ? null : item.id;
    prodDraft = { ...emptyProduct(kind), ...U.clone(item), kind };
    const existingImgs = Array.isArray(prodDraft.images) && prodDraft.images.length
      ? prodDraft.images.slice()
      : prodDraft.image
      ? [prodDraft.image]
      : [];
    prodDraft.images = existingImgs;
    prodDraft.link = prodDraft.link || prodDraft.sourceUrl || '';
    const isInv = kind === 'inventory';

    UI.modal.open(
      isNew ? (isInv ? 'Nhập kho sản phẩm mới' : 'Đăng sản phẩm bán') : `Sửa: ${item.name}`,
      `
        <div class="form-grid">
          <label class="span-2">Tên sản phẩm *<input data-input="pdField" data-field="name" value="${UI.esc(prodDraft.name)}" placeholder="VD: Hoodie Boxy Washed Black" /></label>
          <label>Danh mục<select data-change="pdField" data-field="categoryId">${UI.helpers.catOptions(prodDraft.categoryId)}</select></label>
          ${
            isInv
              ? `<label>Phân loại (Size / Màu)<input data-input="pdField" data-field="variant" value="${UI.esc(prodDraft.variant)}" placeholder="Đen / Size L" /></label>
                 <label>Mã SKU<input data-input="pdField" data-field="sku" value="${UI.esc(prodDraft.sku)}" placeholder="YZ-HD01" /></label>
                 <label>Số lượng tồn<input data-input="pdField" data-field="qty" data-num="1" value="${prodDraft.qty}" inputmode="numeric" /></label>
                 <label>Cảnh báo sắp hết (≤)<input data-input="pdField" data-field="lowStock" data-num="1" value="${prodDraft.lowStock}" inputmode="numeric" /></label>`
              : `<label>Trạng thái<select data-change="pdField" data-field="status">
                   <option value="selling" ${prodDraft.status !== 'paused' ? 'selected' : ''}>Đang bán</option>
                   <option value="paused" ${prodDraft.status === 'paused' ? 'selected' : ''}>Tạm ngừng</option>
                 </select></label>
                 <label class="span-2">Kênh đã đăng<input data-input="pdField" data-field="platforms" value="${UI.esc(prodDraft.platforms)}" placeholder="Instagram, Facebook, TikTok, Shopee…" /></label>`
          }
        </div>

        <h4 class="sec">Định giá (RMB → VND · Lãi % + 50k ship VN · Làm tròn hàng chục)</h4>
        <div class="form-grid g4">
          <label>Đơn vị nhập
            <select data-change="pdField" data-field="currency">
              <option value="RMB" ${prodDraft.currency === 'RMB' ? 'selected' : ''}>¥ RMB</option>
              <option value="VND" ${prodDraft.currency === 'VND' ? 'selected' : ''}>₫ VND</option>
            </select>
          </label>
          <label>Giá nhập hàng<input data-input="pdField" data-field="importPrice" value="${prodDraft.importPrice}" inputmode="decimal" placeholder="0" /></label>
          <label>Ship nội địa TQ<input data-input="pdField" data-field="cnShipFee" value="${prodDraft.cnShipFee}" inputmode="decimal" placeholder="0" /></label>
          <label>Tỷ giá (1¥)<input data-input="pdField" data-field="exchangeRate" data-num="1" value="${prodDraft.exchangeRate}" inputmode="numeric" /></label>
          <label>Lãi %<input data-input="pdField" data-field="profitPercent" data-num="1" value="${prodDraft.profitPercent}" inputmode="decimal" /></label>
          <label>Giá bán (VND)<input id="pdSell" data-input="pdSell" value="${prodDraft.sell || ''}" inputmode="numeric" /></label>
          <label class="check span-2"><input type="checkbox" data-change="pdAuto" ${prodDraft.autoSell ? 'checked' : ''} /> Tự tính giá bán theo công thức</label>
        </div>
        <div id="pdCalc" class="calc-box"></div>

        <h4 class="sec">Link hàng gốc &amp; Bộ ảnh sản phẩm</h4>
        <div class="form-grid">
          <label class="span-2">Dán văn bản chia sẻ Taobao / 1688 / Pinduoduo (tự động trích xuất link hàng gốc)
            <textarea data-input="pdSource" rows="2" placeholder="VD: 【淘宝】https://m.tb.cn/h.xxxx 「Áo khoác…」">${UI.esc(prodDraft.sourceText)}</textarea>
          </label>
          <label class="span-2">Link hàng gốc
            <div class="input-group">
              <input id="pdLink" data-input="pdField" data-field="link" value="${UI.esc(prodDraft.link)}" placeholder="https://…" />
              <button class="btn btn-sm" type="button" data-act="pdCopyLink">${UI.icon('copy', 'ico-sm')} Copy</button>
              <a class="btn btn-sm" id="pdLinkOpen" href="${UI.esc(prodDraft.link || '#')}" target="_blank" rel="noopener">Mở</a>
            </div>
          </label>
          <label class="span-2">Tải nhiều ảnh sản phẩm từ máy (tự nén mượt qua Canvas)
            <input type="file" accept="image/*" multiple data-change="pdImagesUpload" />
          </label>
          <label class="span-2">Hoặc dán nhiều link ảnh (mỗi dòng 1 link)
            <div class="input-group">
              <textarea id="pdImgUrls" rows="2" placeholder="https://.../anh-1.jpg&#10;https://.../anh-2.jpg"></textarea>
              <button class="btn btn-sm" type="button" data-act="pdAddImgUrls">＋ Thêm</button>
            </div>
          </label>
          <div class="span-2">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <span class="small muted">Bộ ảnh hiện tại (<b id="pdGalCount">${prodDraft.images.length}</b> ảnh · ảnh đầu tiên là ảnh bìa)</span>
              ${prodDraft.images.length ? '<button class="btn btn-sm btn-danger-ghost" type="button" data-act="pdGalClearAll">Xóa hết</button>' : ''}
            </div>
            <div id="pdGalEditor" class="gal-editor"></div>
          </div>
          <label class="span-2">Ghi chú<textarea data-input="pdField" data-field="note" rows="2">${UI.esc(prodDraft.note)}</textarea></label>
          ${isInv && isNew ? `<label class="check span-2"><input type="checkbox" data-change="pdField" data-field="countInBalance" data-bool="1" ${prodDraft.countInBalance ? 'checked' : ''} /> Trừ tiền nhập kho (SL × vốn) vào số dư tài khoản</label>` : ''}
        </div>

        <div class="modal-actions">
          <button class="btn btn-ghost" data-act="closeModal">Hủy</button>
          <button class="btn btn-primary" data-act="pdSave">${UI.icon('check', 'ico-sm')} Lưu sản phẩm</button>
        </div>`,
      { wide: true, onClose: () => { prodDraft = null; prodEditId = null; } }
    );
    renderProductCalc();
    renderProductGallery();
  }

  function renderProductGallery() {
    const box = $('#pdGalEditor');
    const cnt = $('#pdGalCount');
    if (!box || !prodDraft) return;
    const imgs = prodDraft.images || [];
    if (cnt) cnt.textContent = String(imgs.length);
    if (!imgs.length) {
      box.innerHTML = '<p class="small subtle" style="grid-column:1/-1;margin:4px 0">Chưa có ảnh nào. Chọn nhiều ảnh từ máy hoặc dán link ảnh ở trên.</p>';
      return;
    }
    box.innerHTML = imgs
      .map(
        (src, i) => `
      <div class="gal-item ${i === 0 ? 'is-cover' : ''}">
        ${i === 0 ? '<span class="gal-item-tag">Bìa</span>' : ''}
        <img class="gal-item-img" src="${UI.esc(src)}" alt="Ảnh ${i + 1}" data-act="pdGalView" data-idx="${i}" />
        <div class="gal-item-ctrl">
          <button type="button" data-act="pdGalMove" data-idx="${i}" data-dir="-1" ${i === 0 ? 'disabled' : ''} title="Chuyển sang trái">←</button>
          <button type="button" data-act="pdGalMove" data-idx="${i}" data-dir="1" ${i === imgs.length - 1 ? 'disabled' : ''} title="Chuyển sang phải">→</button>
          <button type="button" class="del" data-act="pdGalDel" data-idx="${i}" title="Xóa ảnh">✕</button>
        </div>
      </div>`
      )
      .join('');
  }

  /* ====================== VOUCHER & DANH MỤC ====================== */
  UI.views.catalog = {
    render() {
      return `
        <div class="grid-2">
          <section class="card">
            <div class="card-head"><h4>Mã giảm giá (Voucher)</h4></div>
            <form id="vForm" class="form-grid" onsubmit="return false">
              <label>Mã voucher *<input name="code" required placeholder="YZ10" style="text-transform:uppercase" /></label>
              <label>Loại giảm<select name="type"><option value="fixed">Số tiền cố định (đ)</option><option value="percent">Phần trăm (%)</option></select></label>
              <label>Giá trị *<input name="value" required inputmode="decimal" placeholder="20000 hoặc 10" /></label>
              <label>Giảm tối đa (đ)<input name="maxDiscount" inputmode="numeric" placeholder="Cho loại %" /></label>
              <label>Đơn tối thiểu<input name="minOrder" inputmode="numeric" placeholder="0" /></label>
              <label>Giới hạn lượt<input name="maxUses" inputmode="numeric" placeholder="0 = không giới hạn" /></label>
              <label>Hạn sử dụng<input name="expiry" type="date" /></label>
              <label class="end"><button class="btn btn-primary btn-block" data-act="saveVoucher">${UI.icon('plus', 'ico-sm')} Tạo voucher</button></label>
            </form>
            <hr/>
            <div id="vList"></div>
          </section>

          <section class="card">
            <div class="card-head"><h4>Danh mục sản phẩm</h4></div>
            <div class="input-group" style="margin-bottom:14px">
              <input id="catName" placeholder="VD: Hoodie, Tee, Cargo Pants, Accessories…" />
              <button class="btn btn-primary" data-act="addCategory">${UI.icon('plus', 'ico-sm')} Thêm</button>
            </div>
            <div id="catList"></div>
          </section>
        </div>`;
    },
    update() {
      const vl = $('#vList');
      if (!vl) return;
      const vouchers = UI.engine.catalog.listVouchers();
      vl.innerHTML = vouchers.length
        ? `<div class="mini-list">${vouchers
            .map((v) => {
              const check = F.validateVoucher(v, Number.MAX_SAFE_INTEGER);
              return `<div class="mini-row">
                <div class="ellipsis">
                  <b>${UI.esc(v.code)} <span class="badge ${check.valid ? 'badge-green' : 'badge-gray'}">${check.valid ? 'Hiệu lực' : UI.esc(check.reason)}</span></b>
                  <small>${v.type === 'percent' ? `Giảm ${v.value}%${U.toNumber(v.maxDiscount) ? ` (tối đa ${U.formatVnd(v.maxDiscount)})` : ''}` : `Giảm ${U.formatVnd(v.value)}`}
                    ${U.toNumber(v.minOrder) ? ` · Đơn từ ${U.formatVnd(v.minOrder)}` : ''}
                    · Đã dùng ${U.toNumber(v.used)}${U.toNumber(v.maxUses) ? '/' + v.maxUses : ''}
                    ${v.expiry ? ' · HSD ' + U.formatDateOnly(v.expiry) : ''}</small>
                </div>
                <div class="actions">
                  <label class="switch"><input type="checkbox" data-change="toggleVoucher" data-id="${v.id}" ${v.active !== false ? 'checked' : ''} aria-label="Bật tắt voucher ${UI.esc(v.code)}" /><span></span></label>
                  <button class="icon-btn sm btn-danger-ghost" data-act="deleteVoucher" data-id="${v.id}" aria-label="Xóa voucher">${UI.icon('trash', 'ico-sm')}</button>
                </div>
              </div>`;
            })
            .join('')}</div>`
        : UI.helpers.empty('Chưa có mã giảm giá nào', 'catalog');

      const cats = UI.engine.catalog.listCategories();
      $('#catList').innerHTML = cats.length
        ? `<div class="mini-list">${cats
            .map(
              (c) => `<div class="mini-row">
                <div><b>${UI.esc(c.name)}</b><small>${c.inventoryCount} trong kho · ${c.postedCount} đã đăng</small></div>
                <div class="actions">
                  <button class="icon-btn sm" data-act="renameCategory" data-id="${c.id}" aria-label="Đổi tên danh mục">${UI.icon('edit', 'ico-sm')}</button>
                  <button class="icon-btn sm btn-danger-ghost" data-act="deleteCategory" data-id="${c.id}" aria-label="Xóa danh mục">${UI.icon('trash', 'ico-sm')}</button>
                </div>
              </div>`
            )
            .join('')}</div>`
        : UI.helpers.empty('Chưa có danh mục nào', 'posted');
    }
  };

  /* ====================== ACTIONS ====================== */
  Object.assign(UI.actions, {
    prodSearch(el) { filters[el.dataset.kind].search = el.value; UI.views[el.dataset.kind].update(); },
    prodCat(el) { filters[el.dataset.kind].categoryId = el.value; UI.views[el.dataset.kind].update(); },
    newProduct(el) { openProductModal(el.dataset.kind, emptyProduct(el.dataset.kind), true); },
    editProduct(el) {
      const kind = el.dataset.kind;
      const item = kind === 'inventory'
        ? UI.engine.catalog.getInventoryById(el.dataset.id)
        : UI.engine.catalog.getPostedItemById(el.dataset.id);
      if (item) openProductModal(kind, item, false);
    },

    pdField(el) {
      if (!prodDraft) return;
      const f = el.dataset.field;
      prodDraft[f] = el.dataset.bool ? el.checked : el.dataset.num ? U.toNumber(el.value) : el.value;
      if (f === 'link') $('#pdLinkOpen').href = prodDraft.link || '#';
      if (f === 'image') $('#pdImgPrev').innerHTML = prodDraft.image ? `<img class="preview" src="${UI.esc(prodDraft.image)}" alt="" />` : '';
      if (['importPrice', 'cnShipFee', 'exchangeRate', 'profitPercent', 'currency'].includes(f)) renderProductCalc();
    },
    pdSell(el) {
      prodDraft.sell = U.toNumber(el.value);
      prodDraft.autoSell = false;
      const cb = $('[data-change="pdAuto"]');
      if (cb) cb.checked = false;
      renderProductCalc();
    },
    pdAuto(el) { prodDraft.autoSell = el.checked; renderProductCalc(); },
    pdSource(el) {
      prodDraft.sourceText = el.value;
      const extracted = UI.engine.catalog.extractPrimaryPurchaseLink(el.value);
      if (extracted.url) {
        prodDraft.link = extracted.url;
        $('#pdLink').value = extracted.url;
        $('#pdLinkOpen').href = extracted.url;
        if (!prodDraft.name && extracted.suggestedName) {
          prodDraft.name = extracted.suggestedName;
          const nameEl = $('[data-field="name"]');
          if (nameEl) nameEl.value = prodDraft.name;
        }
        UI.toast(`Đã trích xuất link ${extracted.platform}`, 'info', 2000);
      }
    },
    openProdGallery(el) {
      const kind = el.dataset.kind;
      const item = kind === 'inventory'
        ? UI.engine.catalog.getInventoryById(el.dataset.id)
        : UI.engine.catalog.getPostedItemById(el.dataset.id);
      if (!item) return;
      const imgs = Array.isArray(item.images) && item.images.length ? item.images : item.image ? [item.image] : [];
      UI.openGalleryLightbox(imgs, Number(el.dataset.idx) || 0, item.name);
    },
    pdCopyLink() {
      const url = (prodDraft && prodDraft.link) || $('#pdLink')?.value || '';
      if (!url) { UI.toast('Chưa có link hàng gốc', 'warn'); return; }
      UI.copy(url, 'Đã copy link hàng gốc');
    },
    async pdImagesUpload(el) {
      const files = Array.from(el.files || []);
      if (!files.length || !prodDraft) return;
      UI.toast(`Đang nén ${files.length} ảnh…`, 'info', 1800);
      prodDraft.images = prodDraft.images || [];
      for (const f of files) {
        const compressed = await UI.compressImage(f, 900, 0.78);
        if (!prodDraft.images.includes(compressed)) prodDraft.images.push(compressed);
      }
      prodDraft.image = prodDraft.images[0] || '';
      el.value = '';
      renderProductGallery();
      UI.toast(`Đã thêm ${files.length} ảnh vào bộ ảnh`, 'info');
    },
    pdAddImgUrls() {
      const ta = $('#pdImgUrls');
      if (!ta || !prodDraft) return;
      const urls = ta.value
        .split(/[\n,\s]+/)
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//i.test(s) || s.startsWith('data:image/'));
      if (!urls.length) { UI.toast('Không tìm thấy link ảnh hợp lệ (bắt đầu bằng http/https)', 'warn'); return; }
      prodDraft.images = prodDraft.images || [];
      let added = 0;
      urls.forEach((u) => { if (!prodDraft.images.includes(u)) { prodDraft.images.push(u); added++; } });
      prodDraft.image = prodDraft.images[0] || '';
      ta.value = '';
      renderProductGallery();
      UI.toast(`Đã thêm ${added} link ảnh`, 'info');
    },
    pdGalMove(el) {
      if (!prodDraft || !prodDraft.images) return;
      const i = Number(el.dataset.idx);
      const j = i + Number(el.dataset.dir);
      if (j < 0 || j >= prodDraft.images.length) return;
      const tmp = prodDraft.images[i];
      prodDraft.images[i] = prodDraft.images[j];
      prodDraft.images[j] = tmp;
      prodDraft.image = prodDraft.images[0] || '';
      renderProductGallery();
    },
    pdGalDel(el) {
      if (!prodDraft || !prodDraft.images) return;
      prodDraft.images.splice(Number(el.dataset.idx), 1);
      prodDraft.image = prodDraft.images[0] || '';
      renderProductGallery();
    },
    pdGalClearAll() {
      if (!prodDraft || !confirm('Xóa toàn bộ ảnh của sản phẩm này?')) return;
      prodDraft.images = [];
      prodDraft.image = '';
      renderProductGallery();
    },
    pdGalView(el) {
      if (!prodDraft || !prodDraft.images) return;
      UI.openGalleryLightbox(prodDraft.images, Number(el.dataset.idx) || 0, prodDraft.name || 'Bộ ảnh sản phẩm');
    },
    async pdSave() {
      if (!prodDraft) return;
      prodDraft.image = (prodDraft.images && prodDraft.images[0]) || '';
      const payload = { ...prodDraft, sellPrice: prodDraft.sell };
      const isInv = prodDraft.kind === 'inventory';
      if (isInv) {
        if (prodEditId) await UI.engine.catalog.updateInventoryItem(prodEditId, payload);
        else await UI.engine.catalog.createInventoryItem(payload);
      } else {
        if (prodEditId) await UI.engine.catalog.updatePostedItem(prodEditId, payload);
        else await UI.engine.catalog.createPostedItem(payload);
      }
      UI.modal.close();
      UI.toast('Đã lưu sản phẩm', 'info');
    },
    async restockProduct(el) {
      const item = UI.engine.catalog.getInventoryById(el.dataset.id);
      if (!item) return;
      const raw = prompt(`Nhập thêm bao nhiêu "${item.name}"? (Vốn ${U.formatVnd(item.cost)}/sp)`, '1');
      if (raw === null) return;
      const qty = U.toNumber(raw, 0);
      if (qty <= 0) { UI.toast('Số lượng phải lớn hơn 0', 'warn'); return; }
      await UI.engine.catalog.restockInventoryItem(item.id, qty);
      UI.toast(`Đã nhập thêm ${qty} sản phẩm`, 'info');
    },
    async deleteProduct(el) {
      const isInv = el.dataset.kind === 'inventory';
      const item = isInv
        ? UI.engine.catalog.getInventoryById(el.dataset.id)
        : UI.engine.catalog.getPostedItemById(el.dataset.id);
      if (!item || !confirm(`Xóa "${item.name}"?`)) return;
      if (isInv) await UI.engine.catalog.deleteInventoryItem(item.id);
      else await UI.engine.catalog.deletePostedItem(item.id);
      UI.toast('Đã xóa sản phẩm', 'info');
    },

    /* Voucher & Category */
    async saveVoucher() {
      const f = $('#vForm');
      const d = Object.fromEntries(new FormData(f).entries());
      await UI.engine.catalog.createVoucher(d);
      f.reset();
      UI.toast(`Đã tạo voucher ${d.code.toUpperCase()}`, 'info');
    },
    async toggleVoucher(el) {
      await UI.engine.catalog.toggleVoucher(el.dataset.id, el.checked);
    },
    async deleteVoucher(el) {
      if (!confirm('Xóa mã giảm giá này?')) return;
      await UI.engine.catalog.deleteVoucher(el.dataset.id);
      UI.toast('Đã xóa voucher', 'info');
    },
    async addCategory() {
      const inp = $('#catName');
      if (!inp.value.trim()) return;
      await UI.engine.catalog.createCategory(inp.value);
      inp.value = '';
      UI.toast('Đã thêm danh mục', 'info');
    },
    async renameCategory(el) {
      const c = (UI.engine.getState().categories || []).find((x) => x.id === el.dataset.id);
      const next = c && prompt('Tên danh mục mới:', c.name);
      if (!next || next.trim() === c.name) return;
      await UI.engine.catalog.updateCategory(c.id, next);
      UI.toast('Đã đổi tên danh mục', 'info');
    },
    async deleteCategory(el) {
      if (!confirm('Xóa danh mục này? (Sản phẩm thuộc danh mục sẽ thành Chưa phân loại)')) return;
      await UI.engine.catalog.deleteCategory(el.dataset.id);
      UI.toast('Đã xóa danh mục', 'info');
    }
  });
})();
