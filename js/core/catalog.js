/**
 * ============================================================================
 * YoungZoneShop Core – Quản lý Kho hàng, Hàng đã đăng bán, Danh mục & Voucher
 * Tự động áp dụng công thức tài chính và tách link mua hàng gốc từ văn bản.
 * ============================================================================
 */
(function (root, factory) {
  const deps =
    typeof module === 'object' && module.exports
      ? {
          CONFIG: require('./config'),
          Utils: require('./utils'),
          Finance: require('./finance')
        }
      : {
          CONFIG: root.YZCore.CONFIG,
          Utils: root.YZCore.Utils,
          Finance: root.YZCore.Finance
        };
  const api = factory(deps.CONFIG, deps.Utils, deps.Finance);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YZCore = root.YZCore || {};
  root.YZCore.CatalogService = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, Utils, Finance) {
  'use strict';
  const N = CONFIG.DB_NODES;
  const fbKeyOf = (rec, fallbackId) => String((rec && (rec._fbKey || rec.id)) || fallbackId);
  const stripMeta = (obj) => {
    const copy = Utils.clone(obj);
    delete copy._fbKey;
    return copy;
  };

  class CatalogService {
    /**
     * @param {object} deps { db, getState, logs, getCurrentUser }
     */
    constructor(deps) {
      this.db = deps.db;
      this.getState = deps.getState;
      this.logs = deps.logs;
      this.getCurrentUser = deps.getCurrentUser || (() => null);
    }

    /** Tiện ích tách link mua hàng gốc (bọc trực tiếp từ Utils để GUI gọi qua service) */
    extractPurchaseLinks(text) {
      return Utils.extractPurchaseLinks(text);
    }

    extractPrimaryPurchaseLink(text) {
      return Utils.extractPrimaryPurchaseLink(text);
    }

    /* ========================================================================
     * NỘI BỘ: Chuẩn hóa giá & link cho sản phẩm (Kho / Hàng đã đăng)
     * ======================================================================== */
    _prepareProductPayload(input, existing) {
      const settings = this.getState().settings;
      const base = existing ? Utils.clone(existing) : {};
      const data = { ...base, ...input };

      // Tự động trích xuất link mua hàng nếu có sourceText mà chưa truyền link rõ ràng
      if (data.sourceText && !input.link) {
        const extracted = Utils.extractPrimaryPurchaseLink(data.sourceText);
        if (extracted.url) data.link = extracted.url;
        if (!data.name && extracted.suggestedName) data.name = extracted.suggestedName;
      }

      data.name = String(data.name || '').trim();
      if (!data.name) throw new Error('Tên sản phẩm không được để trống.');

      data.link = String(data.link || '').trim();
      data.platform = Utils.detectPlatform(data.link);

      const currency = String(data.currency || 'RMB').toUpperCase() === 'VND' ? 'VND' : 'RMB';
      const exchangeRate =
        data.exchangeRate !== undefined
          ? Utils.toNumber(data.exchangeRate, settings.exchangeRate)
          : settings.exchangeRate;
      const profitPercent =
        data.profitPercent !== undefined
          ? Utils.toNumber(data.profitPercent, settings.defaultProfitPercent)
          : settings.defaultProfitPercent;

      const pricing = Finance.calculatePricing({
        importPrice: data.importPrice,
        cnShipFee: data.cnShipFee,
        currency,
        exchangeRate,
        profitPercent,
        vnShipFee: settings.vnShipFee,
        roundStep: settings.roundStep,
        roundMode: settings.roundMode
      });

      const autoSell = data.autoSell !== false;
      const sellPrice = autoSell
        ? pricing.sellPrice
        : Math.max(0, Utils.toNumber(data.sellPrice !== undefined ? data.sellPrice : data.sell, pricing.sellPrice));

      // Chuẩn hóa bộ nhiều ảnh (gallery) – tương thích ngược với trường `images` và `image` cũ
      let rawImages = [];
      if (Array.isArray(data.images)) rawImages = data.images.slice();
      else if (Array.isArray(data.gallery)) rawImages = data.gallery.slice();
      if (data.image && !rawImages.includes(data.image)) rawImages.unshift(data.image);
      const images = rawImages
        .map((u) => String(u || '').trim())
        .filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);
      const primaryImage = images[0] || '';

      return {
        name: data.name,
        categoryId: data.categoryId || '',
        currency,
        importPrice: pricing.importPrice,
        cnShipFee: pricing.cnShipFee,
        exchangeRate: pricing.exchangeRate,
        profitPercent: pricing.profitPercent,
        cost: pricing.importCostVnd,       // Tiền vốn nhập (CHỈ gồm giá nhập + ship nội địa TQ)
        sell: sellPrice,                   // Giá bán (đã làm tròn hàng chục nếu autoSell)
        profit: sellPrice - pricing.importCostVnd,
        autoSell,
        image: primaryImage,
        images,
        link: data.link,
        sourceUrl: data.link,              // Đồng bộ thêm trường sourceUrl cho app cũ
        platform: data.platform,
        sourceText: data.sourceText || '',
        note: data.note || ''
      };
    }

    /* ========================================================================
     * 1. KHO HÀNG (`inventory`)
     * ======================================================================== */
    listInventory(filter) {
      const f = filter || {};
      const q = String(f.search || '').trim().toLowerCase();
      return (this.getState().inventory || []).filter((item) => {
        if (f.categoryId && item.categoryId !== f.categoryId) return false;
        if (f.inStockOnly && Utils.toNumber(item.qty, 0) <= 0) return false;
        if (f.lowStockOnly && Utils.toNumber(item.qty, 0) > Utils.toNumber(item.lowStock, 1)) return false;
        if (!q) return true;
        return [item.name, item.sku, item.variant, item.note]
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
    }

    getInventoryById(id) {
      return (this.getState().inventory || []).find((i) => i.id === id) || null;
    }

    getLowStockItems() {
      return this.listInventory({ lowStockOnly: true });
    }

    async createInventoryItem(input) {
      const core = this._prepareProductPayload(input, null);
      const id = input.id || Utils.uid('I');
      const qty = Math.max(0, Math.round(Utils.toNumber(input.qty, 1)));
      const lowStock = Math.max(0, Math.round(Utils.toNumber(input.lowStock, 1)));
      const countInBalance = input.countInBalance !== false;
      const now = Date.now();
      const importTotal = qty * core.cost;

      const record = {
        id,
        ...core,
        variant: String(input.variant || '').trim(),
        sku: String(input.sku || '').trim(),
        qty,
        lowStock,
        countInBalance,
        importTotal,
        imports: {
          [Utils.uid('B')]: { ts: now, qty, unitCost: core.cost, total: importTotal }
        },
        createdAt: now,
        updatedAt: now
      };

      const state = this.getState();
      const balBefore = Finance.calculateAccountBalance(state).balance;
      const balAfter = Finance.calculateAccountBalance({
        ...state,
        inventory: [...state.inventory, record]
      }).balance;

      await this.db.set(`${N.inventory}/${id}`, stripMeta(record));

      await this.logs.write({
        action: 'create',
        entity: 'inventory',
        ref: record.name,
        detail: `Nhập kho "${record.name}" – SL: ${qty}, Vốn: ${Utils.formatVnd(core.cost)}, Giá bán: ${Utils.formatVnd(core.sell)}`,
        balanceBefore: balBefore,
        balanceAfter: balAfter
      });
      await this.logs.writeBalanceChange({
        ref: record.name,
        detail: `Chi tiền nhập kho "${record.name}" (${qty} × ${Utils.formatVnd(core.cost)})`,
        balanceBefore: balBefore,
        balanceAfter: balAfter
      });

      return record;
    }

    async updateInventoryItem(id, patch) {
      const existing = this.getInventoryById(id);
      if (!existing) throw new Error(`Không tìm thấy sản phẩm kho id="${id}".`);

      const core = this._prepareProductPayload(patch, existing);
      const newQty =
        patch.qty !== undefined
          ? Math.max(0, Math.round(Utils.toNumber(patch.qty, existing.qty)))
          : Utils.toNumber(existing.qty, 0);

      const updated = {
        ...existing,
        ...core,
        variant: patch.variant !== undefined ? String(patch.variant || '').trim() : existing.variant || '',
        sku: patch.sku !== undefined ? String(patch.sku || '').trim() : existing.sku || '',
        qty: newQty,
        lowStock:
          patch.lowStock !== undefined
            ? Math.max(0, Math.round(Utils.toNumber(patch.lowStock, existing.lowStock)))
            : Utils.toNumber(existing.lowStock, 1),
        updatedAt: Date.now()
      };

      const fbKey = fbKeyOf(existing, id);
      await this.db.set(`${N.inventory}/${fbKey}`, stripMeta(updated));
      await this.logs.write({
        action: 'update',
        entity: 'inventory',
        ref: updated.name,
        detail:
          `Cập nhật kho "${updated.name}" – Vốn: ${Utils.formatVnd(updated.cost)}, Bán: ${Utils.formatVnd(updated.sell)}` +
          (existing.qty !== newQty ? `, Tồn: ${existing.qty} → ${newQty}` : '')
      });
      return updated;
    }

    /** Nhập thêm hàng cho sản phẩm đã có trong kho (tự cập nhật importTotal & số dư) */
    async restockInventoryItem(id, addQty, unitCostOverride) {
      const existing = this.getInventoryById(id);
      if (!existing) throw new Error(`Không tìm thấy sản phẩm kho id="${id}".`);
      const qtyToAdd = Math.round(Utils.toNumber(addQty, 0));
      if (qtyToAdd <= 0) throw new Error('Số lượng nhập thêm phải lớn hơn 0.');

      const unitCost =
        unitCostOverride !== undefined
          ? Utils.toNumber(unitCostOverride, existing.cost)
          : Utils.toNumber(existing.cost, 0);
      const batchTotal = qtyToAdd * unitCost;
      const newQty = Utils.toNumber(existing.qty, 0) + qtyToAdd;
      const newImportTotal = Utils.toNumber(existing.importTotal, 0) + batchTotal;
      const batchId = Utils.uid('B');
      const now = Date.now();

      const state = this.getState();
      const balBefore = Finance.calculateAccountBalance(state).balance;
      const nextInventory = state.inventory.map((i) =>
        i.id === id ? { ...i, qty: newQty, importTotal: newImportTotal } : i
      );
      const balAfter = Finance.calculateAccountBalance({ ...state, inventory: nextInventory }).balance;

      const fbKey = fbKeyOf(existing, id);
      await this.db.update(`${N.inventory}/${fbKey}`, {
        qty: newQty,
        stock: newQty,
        importTotal: newImportTotal,
        updatedAt: now,
        [`imports/${batchId}`]: { ts: now, qty: qtyToAdd, unitCost, total: batchTotal }
      });

      await this.logs.write({
        action: 'restock',
        entity: 'inventory',
        ref: existing.name,
        detail: `Nhập thêm ${qtyToAdd} "${existing.name}" (Tồn ${existing.qty} → ${newQty}) – Chi ${Utils.formatVnd(batchTotal)}`,
        balanceBefore: balBefore,
        balanceAfter: balAfter
      });
      await this.logs.writeBalanceChange({
        ref: existing.name,
        detail: `Chi tiền nhập thêm kho "${existing.name}"`,
        balanceBefore: balBefore,
        balanceAfter: balAfter
      });

      return { ...existing, qty: newQty, importTotal: newImportTotal };
    }

    async deleteInventoryItem(id) {
      const existing = this.getInventoryById(id);
      if (!existing) throw new Error(`Không tìm thấy sản phẩm kho id="${id}".`);

      // Bảo toàn số dư tài khoản: chốt chi phí nhập kho đã chi vào settings/adjustments
      if (existing.countInBalance !== false && Utils.toNumber(existing.importTotal, 0) > 0) {
        const adjId = Utils.uid('A');
        const user = this.getCurrentUser();
        await this.db.set(`${N.sidebarConfig}/yz_settings/adjustments/${adjId}`, {
          amount: -Utils.toNumber(existing.importTotal, 0),
          note: `Chốt chi phí nhập kho "${existing.name}" (đã xóa khỏi danh sách kho)`,
          ts: Date.now(),
          user: user ? user.name : 'system'
        });
      }

      await this.db.remove(`${N.inventory}/${fbKeyOf(existing, id)}`);
      await this.logs.write({
        action: 'delete',
        entity: 'inventory',
        ref: existing.name,
        detail: `Xóa sản phẩm khỏi kho: "${existing.name}"`
      });
      return { deleted: true, id };
    }

    /* ========================================================================
     * 2. HÀNG ĐÃ ĐĂNG BÁN (`posted_items`)
     * ======================================================================== */
    listPostedItems(filter) {
      const f = filter || {};
      const q = String(f.search || '').trim().toLowerCase();
      return (this.getState().postedItems || []).filter((item) => {
        if (f.categoryId && item.categoryId !== f.categoryId) return false;
        if (f.status && item.status !== f.status) return false;
        if (!q) return true;
        return [item.name, item.platforms, item.note, item.link]
          .join(' ')
          .toLowerCase()
          .includes(q);
      });
    }

    getPostedItemById(id) {
      return (this.getState().postedItems || []).find((p) => p.id === id) || null;
    }

    async createPostedItem(input) {
      const core = this._prepareProductPayload(input, null);
      const id = input.id || Utils.uid('P');
      const now = Date.now();
      const record = {
        id,
        ...core,
        status: input.status === 'paused' ? 'paused' : 'selling',
        platforms: String(input.platforms || '').trim(),
        postedAt: now,
        createdAt: now,
        updatedAt: now
      };

      await this.db.set(`${N.postedItems}/${id}`, stripMeta(record));
      await this.logs.write({
        action: 'create',
        entity: 'posted_item',
        ref: record.name,
        detail: `Đăng bán "${record.name}" – Vốn: ${Utils.formatVnd(record.cost)}, Giá bán: ${Utils.formatVnd(record.sell)}`
      });
      return record;
    }

    async updatePostedItem(id, patch) {
      const existing = this.getPostedItemById(id);
      if (!existing) throw new Error(`Không tìm thấy hàng đã đăng id="${id}".`);
      const core = this._prepareProductPayload(patch, existing);
      const updated = {
        ...existing,
        ...core,
        status: patch.status !== undefined ? patch.status : existing.status || 'selling',
        platforms: patch.platforms !== undefined ? String(patch.platforms || '').trim() : existing.platforms || '',
        updatedAt: Date.now()
      };
      await this.db.set(`${N.postedItems}/${fbKeyOf(existing, id)}`, stripMeta(updated));
      await this.logs.write({
        action: 'update',
        entity: 'posted_item',
        ref: updated.name,
        detail: `Cập nhật hàng đã đăng "${updated.name}" – Giá bán: ${Utils.formatVnd(updated.sell)}`
      });
      return updated;
    }

    async deletePostedItem(id) {
      const existing = this.getPostedItemById(id);
      if (!existing) throw new Error(`Không tìm thấy hàng đã đăng id="${id}".`);
      await this.db.remove(`${N.postedItems}/${fbKeyOf(existing, id)}`);
      await this.logs.write({
        action: 'delete',
        entity: 'posted_item',
        ref: existing.name,
        detail: `Xóa hàng đã đăng "${existing.name}"`
      });
      return { deleted: true, id };
    }

    /* ========================================================================
     * 3. DANH MỤC (`categories`)
     * ======================================================================== */
    listCategories() {
      const state = this.getState();
      return (state.categories || []).map((cat) => ({
        ...cat,
        inventoryCount: state.inventory.filter((i) => i.categoryId === cat.id).length,
        postedCount: state.postedItems.filter((p) => p.categoryId === cat.id).length
      }));
    }

    async createCategory(name) {
      const clean = String(name || '').trim();
      if (!clean) throw new Error('Tên danh mục không được để trống.');
      const exists = (this.getState().categories || []).some(
        (c) => (c.name || '').toLowerCase() === clean.toLowerCase()
      );
      if (exists) throw new Error(`Danh mục "${clean}" đã tồn tại.`);

      const id = Utils.uid('C');
      const record = { id, name: clean, createdAt: Date.now() };
      // Đồng bộ cả youngzone_posted_categories (format cũ { items: [...], updatedAt }) & youngzone_web_categories
      const names = [...(this.getState().categories || []).map((c) => c.name), clean];
      await this.db.set(N.postedCategories, { items: names, updatedAt: Date.now() });
      await this.db.set(`${N.webCategories}/${id}`, record);
      await this.logs.write({
        action: 'create',
        entity: 'category',
        ref: clean,
        detail: `Thêm danh mục "${clean}"`
      });
      return record;
    }

    async updateCategory(id, newName) {
      const existing = (this.getState().categories || []).find((c) => c.id === id);
      if (!existing) throw new Error(`Không tìm thấy danh mục id="${id}".`);
      const clean = String(newName || '').trim();
      if (!clean) throw new Error('Tên danh mục không được để trống.');
      const names = (this.getState().categories || []).map((c) => (c.id === id ? clean : c.name));
      await this.db.set(N.postedCategories, { items: names, updatedAt: Date.now() });
      if (existing._source === 'web') {
        await this.db.update(`${N.webCategories}/${fbKeyOf(existing, id)}`, { name: clean, updatedAt: Date.now() });
      }
      await this.logs.write({
        action: 'update',
        entity: 'category',
        ref: clean,
        detail: `Đổi tên danh mục "${existing.name}" → "${clean}"`
      });
      return { ...existing, name: clean };
    }

    async deleteCategory(id) {
      const existing = (this.getState().categories || []).find((c) => c.id === id);
      if (!existing) throw new Error(`Không tìm thấy danh mục id="${id}".`);
      const names = (this.getState().categories || []).filter((c) => c.id !== id).map((c) => c.name);
      await this.db.set(N.postedCategories, { items: names, updatedAt: Date.now() });
      if (existing._source === 'web') {
        await this.db.remove(`${N.webCategories}/${fbKeyOf(existing, id)}`);
      }
      await this.logs.write({
        action: 'delete',
        entity: 'category',
        ref: existing.name,
        detail: `Xóa danh mục "${existing.name}"`
      });
      return { deleted: true, id };
    }

    /* ========================================================================
     * 4. MÃ GIẢM GIÁ (`vouchers`)
     * ======================================================================== */
    listVouchers() {
      return (this.getState().vouchers || []).slice();
    }

    findVoucherByCode(code) {
      const c = String(code || '').trim().toUpperCase();
      if (!c) return null;
      return (this.getState().vouchers || []).find((v) => (v.code || '').toUpperCase() === c) || null;
    }

    async createVoucher(input) {
      const code = String(input.code || '').trim().toUpperCase();
      if (!code) throw new Error('Mã giảm giá không được để trống.');
      if (this.findVoucherByCode(code)) throw new Error(`Mã giảm giá "${code}" đã tồn tại.`);

      const type = input.type === 'percent' ? 'percent' : 'fixed';
      const value = Utils.toNumber(input.value, 0);
      if (value <= 0) throw new Error('Giá trị giảm phải lớn hơn 0.');
      if (type === 'percent' && value > 100) throw new Error('Phần trăm giảm không được vượt quá 100%.');

      const id = input.id || Utils.uid('V');
      const record = {
        id,
        code,
        type,
        value,
        maxDiscount: Utils.toNumber(input.maxDiscount, 0),
        minOrder: Utils.toNumber(input.minOrder, 0),
        maxUses: Math.max(0, Math.round(Utils.toNumber(input.maxUses, 0))),
        expiry: input.expiry || '',
        used: 0,
        active: input.active !== false,
        createdAt: Date.now()
      };

      await this.db.set(`${N.vouchers}/${id}`, record);
      await this.logs.write({
        action: 'create',
        entity: 'voucher',
        ref: code,
        detail: `Tạo voucher ${code} (${type === 'percent' ? value + '%' : Utils.formatVnd(value)})`
      });
      return record;
    }

    async toggleVoucher(id, active) {
      const existing = (this.getState().vouchers || []).find((v) => v.id === id);
      if (!existing) throw new Error(`Không tìm thấy voucher id="${id}".`);
      const next = Boolean(active);
      await this.db.update(`${N.vouchers}/${fbKeyOf(existing, id)}`, { active: next, updatedAt: Date.now() });
      await this.logs.write({
        action: 'update',
        entity: 'voucher',
        ref: existing.code,
        detail: `${next ? 'Bật' : 'Tắt'} voucher ${existing.code}`
      });
      return { ...existing, active: next };
    }

    async deleteVoucher(id) {
      const existing = (this.getState().vouchers || []).find((v) => v.id === id);
      if (!existing) throw new Error(`Không tìm thấy voucher id="${id}".`);
      await this.db.remove(`${N.vouchers}/${fbKeyOf(existing, id)}`);
      await this.logs.write({
        action: 'delete',
        entity: 'voucher',
        ref: existing.code,
        detail: `Xóa voucher ${existing.code}`
      });
      return { deleted: true, id };
    }
  }

  return CatalogService;
});
