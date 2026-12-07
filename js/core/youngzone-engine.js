/**
 * ============================================================================
 * YoungZoneShop Core – Engine Trung tâm (Facade)
 * Đồng bộ 100% đúng nhánh Firebase của App cũ để KHÔNG MẤT DỮ LIỆU:
 *   youngzone_orders, youngzone_inventory, youngzone_posted_items,
 *   youngzone_posted_categories, youngzone_web_categories, youngzone_web_vouchers,
 *   youngzone_logs, youngzone_rmb_rate, youngzone_funds, youngzone_withdraws,
 *   youngzone_customers, youngzone_web_sidebar_config.
 * Tích hợp tự động cập nhật tỷ giá CNY/VND sát tỷ giá thanh toán Taobao.
 * ============================================================================
 */
(function (root, factory) {
  const deps =
    typeof module === 'object' && module.exports
      ? {
          CONFIG: require('./config'),
          Utils: require('./utils'),
          Finance: require('./finance'),
          FxService: require('./fx'),
          FirebaseDB: require('./firebase-db').FirebaseDB,
          AuthService: require('./auth'),
          LogService: require('./logs'),
          CatalogService: require('./catalog'),
          OrderService: require('./orders')
        }
      : {
          CONFIG: root.YZCore.CONFIG,
          Utils: root.YZCore.Utils,
          Finance: root.YZCore.Finance,
          FxService: root.YZCore.FxService,
          FirebaseDB: root.YZCore.FirebaseDB,
          AuthService: root.YZCore.AuthService,
          LogService: root.YZCore.LogService,
          CatalogService: root.YZCore.CatalogService,
          OrderService: root.YZCore.OrderService
        };
  const api = factory(deps);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YZCore = root.YZCore || {};
  root.YZCore.YoungZoneEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (deps) {
  'use strict';

  const {
    CONFIG,
    Utils,
    Finance,
    FxService,
    FirebaseDB,
    AuthService,
    LogService,
    CatalogService,
    OrderService
  } = deps;
  const N = CONFIG.DB_NODES;

  /* ==========================================================================
   * ADAPTER TƯƠNG THÍCH NGƯỢC VỚI DỮ LIỆU APP CŨ
   * ========================================================================== */
  const LEGACY_STATUS_MAP = {
    'mới': 'new',
    'mới chốt': 'new',
    'chờ đặt': 'new',
    'đã đặt': 'ordered',
    'đã đặt hàng': 'ordered',
    'đang về': 'shipping',
    'đang giao': 'shipping',
    'đã giao': 'delivered',
    'hoàn tất': 'done',
    'hoàn thành': 'done',
    'đã hủy': 'cancelled',
    'hủy': 'cancelled'
  };

  function normalizeStatus(raw) {
    if (!raw) return 'new';
    const s = String(raw).trim();
    if (CONFIG.ORDER_STATUS[s]) return s;
    const low = s.toLowerCase();
    if (LEGACY_STATUS_MAP[low]) return LEGACY_STATUS_MAP[low];
    // Tương thích chuỗi trạng thái dài của App cũ (VD: "✅ Đã bán - Hoàn tất", "Hoàn hàng", "Shop giao sai đơn")
    if (low.includes('hoàn tất') || low.includes('hoàn thành') || low.includes('đã bán')) return 'done';
    if (low.includes('hủy') || low.includes('hoàn hàng') || low.includes('sai đơn')) return 'cancelled';
    if (low.includes('đã giao')) return 'delivered';
    if (low.includes('đang giao') || low.includes('đang về') || low.includes('vận chuyển')) return 'shipping';
    if (low.includes('đã đặt') || low.includes('đặt hàng')) return 'ordered';
    return 'new';
  }

  function parseTimestamp(val) {
    return Utils.parseFlexibleDate(val);
  }

  function normalizeLegacyOrder(raw, fbKey) {
    if (!raw || typeof raw !== 'object') return null;
    const customer =
      raw.customer && typeof raw.customer === 'object'
        ? {
            name: String(raw.customer.name || ''),
            phone: String(raw.customer.phone || raw.phone || ''),
            address: String(raw.customer.address || raw.address || ''),
            social: String(raw.customer.social || raw.social || '')
          }
        : {
            name: String(raw.customer || raw.customerName || 'Khách lẻ'),
            phone: String(raw.phone || ''),
            address: String(raw.address || ''),
            social: String(raw.social || '')
          };

    let items = Array.isArray(raw.items) ? raw.items : [];
    if (!items.length && (raw.product || raw.productName || raw.total)) {
      const qty = Math.max(1, Utils.toNumber(raw.qty ?? raw.quantity, 1));
      const total = Utils.toNumber(raw.total ?? raw.price, 0);
      const unitPrice = Utils.toNumber(raw.unitPrice, total / qty);
      const unitCost = Utils.toNumber(raw.unitCost ?? raw.cost, 0) / (raw.unitCost ? 1 : qty);
      items = [
        {
          source: raw.source || 'custom',
          refId: raw.refId || '',
          name: String(raw.product || raw.productName || 'Sản phẩm'),
          variant: String(raw.variant || raw.size || ''),
          qty,
          cost: Math.round(unitCost),
          price: Math.round(unitPrice)
        }
      ];
    }

    const trackingCode = String(raw.trackingCode || raw.tracking || '').trim();
    const proof = raw.proofImages || {};
    const proofImages = {
      deposit: String(proof.deposit || raw.billImg || ''),
      beforeShip: String(proof.beforeShip || raw.beforeShipImg || ''),
      afterShip: String(proof.afterShip || raw.receiveBillImg || raw.afterShipImg || '')
    };

    const status = normalizeStatus(raw.status);
    const total = Utils.toNumber(raw.total, items.reduce((s, i) => s + Utils.toNumber(i.qty, 1) * Utils.toNumber(i.price, 0), 0));
    const rawPaid = Utils.toNumber(raw.paid ?? raw.deposit, 0);
    // Đơn cũ đã hoàn tất ("Đã bán - Hoàn tất") thì tiền thu thực tế là đủ tổng đơn
    const paid = status === 'done' ? Math.max(total, rawPaid) : rawPaid;
    const depositType =
      raw.depositType ||
      (total > 0 && paid >= total ? 'full' : paid > 0 ? 'partial' : 'none');

    const createdAt =
      parseTimestamp(raw.createdAt) ||
      parseTimestamp(raw.orderDate) ||
      parseTimestamp(raw.date) ||
      parseTimestamp(raw.timestamp) ||
      parseTimestamp(raw.created_at) ||
      0;

    return {
      ...raw,
      id: String(raw.id || fbKey),
      _fbKey: String(fbKey),
      code: String(raw.code || raw.id || fbKey),
      createdAt,
      status,
      customer,
      items,
      trackingCode,
      tracking: trackingCode,
      proofImages,
      depositType,
      paid
    };
  }

  function normalizeLegacyProduct(raw, fbKey, kind) {
    if (!raw || typeof raw !== 'object') return null;
    const cost = Utils.toNumber(raw.cost ?? raw.importCost ?? raw.costVnd, 0);
    const sell = Utils.toNumber(raw.sell ?? raw.sellPrice ?? raw.priceVnd ?? raw.price, 0);
    const qty = Utils.toNumber(raw.qty ?? raw.stock ?? raw.quantity, 0);
    const rawArr = Array.isArray(raw.images)
      ? raw.images.slice()
      : Array.isArray(raw.gallery)
      ? raw.gallery.slice()
      : [];
    const singleImg = String(raw.image || raw.img || raw.thumb || '').trim();
    if (singleImg && !rawArr.includes(singleImg)) rawArr.unshift(singleImg);
    const images = rawArr
      .map((u) => String(u || '').trim())
      .filter((u, i, a) => Boolean(u) && a.indexOf(u) === i);
    const link = String(raw.link || raw.sourceUrl || raw.url || '').trim();
    return {
      ...raw,
      id: String(raw.id || fbKey),
      _fbKey: String(fbKey),
      name: String(raw.name || raw.title || 'Sản phẩm'),
      categoryId: String(raw.categoryId || raw.category || raw.cat || ''),
      variant: String(raw.variant || raw.size || ''),
      sku: String(raw.sku || ''),
      cost,
      sell,
      qty: kind === 'inventory' ? qty : undefined,
      image: images[0] || '',
      images,
      link,
      sourceUrl: link,
      createdAt: parseTimestamp(raw.createdAt || raw.date || raw.postedAt) || 0
    };
  }

  function normalizeCategories(postedRaw, webRaw) {
    const map = new Map();
    const add = (id, name, source, fbKey) => {
      const clean = String(name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { id: String(id || clean), name: clean, _source: source, _fbKey: String(fbKey || id || clean) });
      }
    };

    // 1. youngzone_web_categories (object/array)
    if (webRaw && typeof webRaw === 'object') {
      const entries = Array.isArray(webRaw) ? webRaw.map((v, i) => [String(i), v]) : Object.entries(webRaw);
      entries.forEach(([k, v]) => {
        if (typeof v === 'string') add(k, v, 'web', k);
        else if (v && typeof v === 'object') add(v.id || k, v.name || v.title, 'web', k);
      });
    }

    // 2. youngzone_posted_categories ({ items: [...] } hoặc array/object)
    const pList = postedRaw && Array.isArray(postedRaw.items) ? postedRaw.items : postedRaw;
    if (pList && typeof pList === 'object') {
      const entries = Array.isArray(pList) ? pList.map((v, i) => [String(i), v]) : Object.entries(pList);
      entries.forEach(([k, v]) => {
        if (typeof v === 'string') add(v, v, 'posted', k);
        else if (v && typeof v === 'object') add(v.id || v.name || k, v.name || v.title, 'posted', k);
      });
    }

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }

  function normalizeVoucher(raw, fbKey) {
    if (!raw || typeof raw !== 'object') return null;
    const code = String(raw.code || fbKey || '').trim().toUpperCase();
    if (!code) return null;
    return {
      ...raw,
      id: String(raw.id || fbKey),
      _fbKey: String(fbKey),
      code,
      type: raw.type === 'percent' ? 'percent' : 'fixed',
      value: Utils.toNumber(raw.value ?? raw.discount ?? raw.amount, 0),
      maxDiscount: Utils.toNumber(raw.maxDiscount, 0),
      minOrder: Utils.toNumber(raw.minOrder, 0),
      maxUses: Utils.toNumber(raw.maxUses, 0),
      used: Utils.toNumber(raw.used, 0),
      active: raw.active !== false
    };
  }

  function normalizeMoneyRecordList(raw) {
    if (raw === null || raw === undefined) return [];
    if (typeof raw === 'number' || typeof raw === 'string') {
      const amt = Utils.toNumber(raw, 0);
      return amt !== 0 ? [{ id: '0', _fbKey: '0', amount: amt, desc: 'Đồng bộ từ Firebase' }] : [];
    }
    if (typeof raw === 'object' && !Array.isArray(raw) && ('amount' in raw || 'value' in raw || 'total' in raw)) {
      return [{ ...raw, id: '0', _fbKey: '0', amount: Utils.toNumber(raw.amount ?? raw.value ?? raw.total, 0) }];
    }
    const entries = Array.isArray(raw) ? raw.map((v, i) => [String(i), v]) : Object.entries(raw);
    return entries
      .map(([k, v]) => {
        if (v === null || v === undefined) return null;
        if (typeof v === 'number' || typeof v === 'string') {
          return { id: k, _fbKey: k, amount: Utils.toNumber(v, 0) };
        }
        return { ...v, id: String(v.id || k), _fbKey: k, amount: Utils.toNumber(v.amount ?? v.value ?? v.total, 0) };
      })
      .filter(Boolean);
  }

  class YoungZoneEngine {
    constructor(options) {
      const opts = options || {};
      this.db = new FirebaseDB(opts);
      this._rawPostedCats = null;
      this._rawWebCats = null;
      this._rawRmbRate = null;
      this._rawSidebarCfg = null;

      this.state = {
        orders: [],
        inventory: [],
        postedItems: [],
        categories: [],
        vouchers: [],
        logs: [],
        funds: [],
        withdraws: [],
        customers: [],
        savedLinks: [],
        settings: Utils.clone(CONFIG.DEFAULT_SETTINGS),
        dbStatus: { mode: this.db.mode, baseUrl: this.db.baseUrl, permissionError: null },
        ready: {}
      };

      this._stateListeners = new Set();

      const getState = () => this.state;
      const getCurrentUser = () => (this.auth ? this.auth.getCurrentUser() : null);

      this.logs = new LogService({ db: this.db, getState, getCurrentUser });
      this.auth = new AuthService({
        db: this.db,
        getSettings: () => this.state.settings,
        onLog: (entry) => this.logs.write(entry).catch(() => {})
      });
      this.catalog = new CatalogService({ db: this.db, getState, logs: this.logs, getCurrentUser });
      this.orders = new OrderService({ db: this.db, getState, logs: this.logs, getCurrentUser });

      this.finance = Finance;
      this.fx = FxService;
      this.utils = Utils;
      this.config = CONFIG;

      this.settings = {
        get: () => Utils.clone(this.state.settings),
        update: (patch, logDetail) => this._updateSettings(patch, logDetail),
        setExchangeRate: (rate) => this._setExchangeRate(rate),
        syncTaobaoRate: (syncOpts) => this._syncTaobaoRate(syncOpts),
        addBalanceAdjustment: (amount, note) => this._addBalanceAdjustment(amount, note),
        removeBalanceAdjustment: (id) => this._removeBalanceAdjustment(id)
      };

      // Quản lý Vốn góp (đồng bộ trực tiếp nhánh youngzone_funds + ghi nhật ký youngzone_logs)
      this.funds = {
        list: () => (this.state.funds || []).slice(),
        add: (input) => this._addFund(input),
        update: (id, patch) => this._updateFund(id, patch),
        remove: (id) => this._removeFund(id)
      };

      // Quản lý Link mua hàng lưu riêng (youngzone_web_sidebar_config/yz_saved_links)
      this.savedLinks = {
        list: () => (this.state.savedLinks || []).slice(),
        add: (input) => this._upsertSavedLink(null, input),
        update: (id, input) => this._upsertSavedLink(id, input),
        remove: (id) => this._removeSavedLink(id)
      };

      this.db.onStatusChange((st) => {
        this.state.dbStatus = st;
        this._emitState('dbStatus');
      });
    }

    subscribe(listener) {
      this._stateListeners.add(listener);
      return () => this._stateListeners.delete(listener);
    }

    _emitState(changedSlice) {
      const snapshot = this.getState();
      this._stateListeners.forEach((fn) => {
        try { fn(snapshot, changedSlice); } catch (e) { console.error('[YoungZoneEngine] listener error:', e); }
      });
    }

    _rebuildSettings() {
      const sub =
        this._rawSidebarCfg && this._rawSidebarCfg.yz_settings && typeof this._rawSidebarCfg.yz_settings === 'object'
          ? this._rawSidebarCfg.yz_settings
          : {};
      const rateFromNode =
        typeof this._rawRmbRate === 'number' || typeof this._rawRmbRate === 'string'
          ? Utils.toNumber(this._rawRmbRate, 0)
          : this._rawRmbRate && typeof this._rawRmbRate === 'object'
          ? Utils.toNumber(this._rawRmbRate.rate ?? this._rawRmbRate.exchangeRate, 0)
          : 0;

      const merged = {
        ...Utils.clone(CONFIG.DEFAULT_SETTINGS),
        ...sub,
        bank: {
          ...CONFIG.DEFAULT_SETTINGS.bank,
          ...(sub.bank && typeof sub.bank === 'object' ? sub.bank : {})
        },
        adjustments: sub.adjustments && typeof sub.adjustments === 'object' ? sub.adjustments : {}
      };

      if (rateFromNode > 0) merged.exchangeRate = rateFromNode;
      this.state.settings = merged;
      const rawLinks = this._rawSidebarCfg && this._rawSidebarCfg.yz_saved_links;
      this.state.savedLinks = Utils.snapshotToList(rawLinks).sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
      this.state.ready.settings = true;
      this._emitState('settings');
    }

    async init() {
      this.auth.restoreSession();

      const sortDesc = (a, b) => (b.createdAt || 0) - (a.createdAt || 0);
      const mapEntries = (val, fn) => {
        if (!val || typeof val !== 'object') return [];
        const entries = Array.isArray(val) ? val.map((v, i) => [String(i), v]) : Object.entries(val);
        return entries.map(([k, v]) => fn(v, k)).filter(Boolean);
      };

      // Đăng ký đúng 12 nhánh dữ liệu của App cũ
      this.db.subscribe(N.orders, (val) => {
        this.state.orders = mapEntries(val, normalizeLegacyOrder).sort(sortDesc);
        this.state.ready.orders = true;
        this._emitState('orders');
      });

      this.db.subscribe(N.inventory, (val) => {
        this.state.inventory = mapEntries(val, (v, k) => normalizeLegacyProduct(v, k, 'inventory')).sort(sortDesc);
        this.state.ready.inventory = true;
        this._emitState('inventory');
      });

      this.db.subscribe(N.postedItems, (val) => {
        this.state.postedItems = mapEntries(val, (v, k) => normalizeLegacyProduct(v, k, 'posted')).sort(sortDesc);
        this.state.ready.postedItems = true;
        this._emitState('postedItems');
      });

      this.db.subscribe(N.postedCategories, (val) => {
        this._rawPostedCats = val;
        this.state.categories = normalizeCategories(this._rawPostedCats, this._rawWebCats);
        this.state.ready.categories = true;
        this._emitState('categories');
      });

      this.db.subscribe(N.webCategories, (val) => {
        this._rawWebCats = val;
        this.state.categories = normalizeCategories(this._rawPostedCats, this._rawWebCats);
        this.state.ready.categories = true;
        this._emitState('categories');
      });

      this.db.subscribe(N.vouchers, (val) => {
        this.state.vouchers = mapEntries(val, normalizeVoucher).sort(sortDesc);
        this.state.ready.vouchers = true;
        this._emitState('vouchers');
      });

      this.db.subscribe(
        N.logs,
        (val) => {
          this.state.logs = Utils.snapshotToList(val).sort((a, b) => (b.ts || 0) - (a.ts || 0));
          this.state.ready.logs = true;
          this._emitState('logs');
        },
        { limitLast: CONFIG.LOGS_LIMIT_LAST }
      );

      this.db.subscribe(N.rmbRate, (val) => {
        this._rawRmbRate = val;
        this._rebuildSettings();
      });

      this.db.subscribe(N.sidebarConfig, (val) => {
        this._rawSidebarCfg = val;
        this._rebuildSettings();
      });

      this.db.subscribe(N.funds, (val) => {
        this.state.funds = normalizeMoneyRecordList(val);
        this._emitState('funds');
      });

      this.db.subscribe(N.withdraws, (val) => {
        this.state.withdraws = normalizeMoneyRecordList(val);
        this._emitState('withdraws');
      });

      this.db.subscribe(N.customers, (val) => {
        this.state.customers = Utils.snapshotToList(val);
        this._emitState('customers');
      });

      await this.db.init();

      // Tự động cập nhật tỷ giá CNY/VND sát Taobao ở nền nếu đã quá chu kỳ làm mới
      if (!this.db.inMemory && this.state.settings.autoSyncRate !== false) {
        const lastAt = Utils.toNumber(this.state.settings.rateUpdatedAt, 0);
        const staleMs = CONFIG.FX_AUTO_REFRESH_HOURS * 60 * 60 * 1000;
        if (Date.now() - lastAt > staleMs) {
          this._syncTaobaoRate({ silent: true }).catch(() => {});
        }
      }

      return this;
    }

    destroy() {
      this.db.destroy();
      this._stateListeners.clear();
    }

    getState() {
      const balanceInfo = Finance.calculateAccountBalance(this.state);
      return {
        ...this.state,
        user: this.auth.getCurrentUser(),
        balance: balanceInfo.balance,
        availableCapital: balanceInfo.availableCapital,
        contributedCapital: balanceInfo.contributedCapital,
        balanceBreakdown: balanceInfo.breakdown
      };
    }

    getDashboardSummary(month) {
      const balanceInfo = Finance.calculateAccountBalance(this.state);
      const summary = Finance.calculateFinancialSummary(this.state.orders, month || 'all');
      const inventoryUnits = this.state.inventory.reduce((s, i) => s + Utils.toNumber(i.qty, 0), 0);
      const inventoryValue = this.state.inventory.reduce(
        (s, i) => s + Utils.toNumber(i.qty, 0) * Utils.toNumber(i.cost, 0),
        0
      );
      return {
        ...summary,
        balance: balanceInfo.balance,
        availableCapital: balanceInfo.availableCapital,
        contributedCapital: balanceInfo.contributedCapital,
        balanceBreakdown: balanceInfo.breakdown,
        inventoryCount: this.state.inventory.length,
        inventoryUnits,
        inventoryValue,
        lowStockCount: this.catalog.getLowStockItems().length,
        postedCount: this.state.postedItems.length
      };
    }

    /* ---------------- Settings, Tỷ giá Taobao & Số dư ---------------- */
    async _updateSettings(patch, logDetail) {
      const before = Finance.calculateAccountBalance(this.state).balance;
      const nextSettings = { ...this.state.settings, ...patch };
      const after = Finance.calculateAccountBalance({ ...this.state, settings: nextSettings }).balance;

      // Lưu cấu hình vào nhánh youngzone_web_sidebar_config/yz_settings (không đụng key cũ)
      await this.db.update(`${N.sidebarConfig}/yz_settings`, patch);

      // Nếu có cập nhật tỷ giá -> ghi đồng bộ số thuần lên youngzone_rmb_rate (tương thích ngược app cũ)
      if (patch.exchangeRate !== undefined && Utils.toNumber(patch.exchangeRate, 0) > 0) {
        await this.db.set(N.rmbRate, Math.round(Utils.toNumber(patch.exchangeRate)));
      }

      await this.logs.write({
        action: 'update',
        entity: 'settings',
        ref: 'settings',
        detail: logDetail || `Cập nhật cài đặt: ${Object.keys(patch).join(', ')}`,
        ...(before !== after ? { balanceBefore: before, balanceAfter: after } : {})
      });
      if (before !== after) {
        await this.logs.writeBalanceChange({
          ref: 'settings',
          detail: logDetail || 'Cập nhật số dư đầu kỳ / cài đặt',
          balanceBefore: before,
          balanceAfter: after
        });
      }
      return this.settings.get();
    }

    async _setExchangeRate(rate) {
      const num = Math.round(Utils.toNumber(rate, 0));
      if (num <= 0) throw new Error('Tỷ giá RMB phải lớn hơn 0.');
      const prev = this.state.settings.exchangeRate;
      return this._updateSettings(
        { exchangeRate: num, rateUpdatedAt: Date.now(), rateSource: 'manual' },
        `Nhập tay tỷ giá RMB: ${prev} → ${num}`
      );
    }

    /**
     * Tự động lấy tỷ giá CNY -> VND thời gian thực + cộng phí chênh lệch sàn Taobao,
     * rồi lưu vào `youngzone_rmb_rate` & metadata vào `youngzone_web_sidebar_config/yz_settings`.
     */
    async _syncTaobaoRate(syncOpts) {
      const opts = syncOpts || {};
      const live = await FxService.fetchLiveCnyVnd({ fetchImpl: opts.fetchImpl });
      const s = this.state.settings;
      const feePct = opts.taobaoFeePercent !== undefined ? Utils.toNumber(opts.taobaoFeePercent, 0) : Utils.toNumber(s.taobaoFeePercent, 3);
      const feeFixed = opts.taobaoFeeFixed !== undefined ? Utils.toNumber(opts.taobaoFeeFixed, 0) : Utils.toNumber(s.taobaoFeeFixed, 0);
      const effectiveRate = FxService.computeTaobaoRate(live.baseRate, feePct, feeFixed);

      const patch = {
        exchangeRate: effectiveRate,
        baseExchangeRate: live.baseRate,
        taobaoFeePercent: feePct,
        taobaoFeeFixed: feeFixed,
        rateUpdatedAt: live.fetchedAt,
        rateSource: live.source
      };

      await this.db.set(N.rmbRate, effectiveRate);
      await this.db.update(`${N.sidebarConfig}/yz_settings`, patch);

      if (!opts.silent) {
        await this.logs.write({
          action: 'update',
          entity: 'settings',
          ref: N.rmbRate,
          detail: `Tự động cập nhật tỷ giá Taobao: gốc ${live.baseRate}đ + phí ${feePct}%${feeFixed ? ` + ${feeFixed}đ` : ''} = ${effectiveRate}đ (${live.source})`
        });
      }

      return { ...live, taobaoFeePercent: feePct, taobaoFeeFixed: feeFixed, exchangeRate: effectiveRate };
    }

    async _addBalanceAdjustment(amount, note) {
      const num = Utils.toNumber(amount, 0);
      if (num === 0) throw new Error('Số tiền điều chỉnh phải khác 0.');
      const user = this.auth.getCurrentUser();
      const id = Utils.uid('A');
      const record = {
        id,
        amount: Math.round(num),
        note: String(note || '').trim(),
        ts: Date.now(),
        user: user ? user.name : 'system'
      };
      const before = Finance.calculateAccountBalance(this.state).balance;
      await this.db.set(`${N.sidebarConfig}/yz_settings/adjustments/${id}`, record);
      await this.logs.writeBalanceChange({
        action: 'adjust',
        ref: record.note || id,
        detail: `Điều chỉnh số dư ${record.amount > 0 ? '+' : ''}${Utils.formatVnd(record.amount)}${record.note ? ' – ' + record.note : ''}`,
        balanceBefore: before,
        balanceAfter: before + record.amount
      });
      return record;
    }

    async _removeBalanceAdjustment(id) {
      const existing = this.state.settings.adjustments && this.state.settings.adjustments[id];
      if (!existing) throw new Error(`Không tìm thấy khoản điều chỉnh id="${id}".`);
      const before = Finance.calculateAccountBalance(this.state).balance;
      const amt = Utils.toNumber(existing.amount, 0);
      await this.db.remove(`${N.sidebarConfig}/yz_settings/adjustments/${id}`);
      await this.logs.writeBalanceChange({
        action: 'delete',
        ref: existing.note || id,
        detail: `Xóa điều chỉnh số dư ${Utils.formatVnd(amt)} (${existing.note || ''})`,
        balanceBefore: before,
        balanceAfter: before - amt
      });
      return { deleted: true, id };
    }

    /* ---------------- Quản lý Vốn góp (`youngzone_funds`) ---------------- */
    async _addFund(input) {
      const amount = Math.round(Utils.toNumber(input && input.amount, 0));
      if (amount === 0) throw new Error('Số tiền vốn góp phải khác 0.');
      const user = this.auth.getCurrentUser();
      const now = Date.now();
      const id = (input && input.id) || Utils.uid('F');
      const person = String((input && input.person) || (user ? user.name : 'Chủ shop')).trim();
      const desc = String((input && (input.desc || input.note)) || 'Góp vốn kinh doanh').trim();
      const date = String((input && input.date) || new Date(now).toISOString().slice(0, 10));

      const record = { id, date, person, amount, desc, ts: now, user: user ? user.name : 'system' };
      const before = Finance.calculateAccountBalance(this.state).balance;
      const after = before + amount;

      await this.db.set(`${N.funds}/${id}`, record);
      await this.logs.write({
        action: 'create',
        entity: 'fund',
        ref: person,
        detail: `Ghi nhận vốn góp ${amount > 0 ? '+' : ''}${Utils.formatVnd(amount)} – ${person}${desc ? ' (' + desc + ')' : ''}`,
        balanceBefore: before,
        balanceAfter: after
      });
      await this.logs.writeBalanceChange({
        action: 'fund',
        ref: person,
        detail: `Vốn góp từ ${person}${desc ? ' – ' + desc : ''}`,
        balanceBefore: before,
        balanceAfter: after
      });
      return record;
    }

    async _updateFund(id, patch) {
      const existing = (this.state.funds || []).find((f) => f.id === id);
      if (!existing) throw new Error(`Không tìm thấy khoản vốn góp id="${id}".`);
      const nextAmount = patch.amount !== undefined ? Math.round(Utils.toNumber(patch.amount, existing.amount)) : Utils.toNumber(existing.amount, 0);
      if (nextAmount === 0) throw new Error('Số tiền vốn góp phải khác 0.');

      const updated = {
        ...existing,
        person: patch.person !== undefined ? String(patch.person || '').trim() || existing.person : existing.person,
        desc: patch.desc !== undefined ? String(patch.desc || '').trim() : existing.desc || '',
        date: patch.date !== undefined ? String(patch.date || '') : existing.date || '',
        amount: nextAmount,
        updatedAt: Date.now()
      };
      const fbKey = String(existing._fbKey || existing.id);
      const saveObj = Utils.clone(updated);
      delete saveObj._fbKey;

      const before = Finance.calculateAccountBalance(this.state).balance;
      const delta = nextAmount - Utils.toNumber(existing.amount, 0);
      const after = before + delta;

      await this.db.set(`${N.funds}/${fbKey}`, saveObj);
      await this.logs.write({
        action: 'update',
        entity: 'fund',
        ref: updated.person || fbKey,
        detail: `Sửa vốn góp (${updated.person || 'Vốn'}): ${Utils.formatVnd(existing.amount)} → ${Utils.formatVnd(nextAmount)}${updated.desc ? ' – ' + updated.desc : ''}`,
        balanceBefore: before,
        balanceAfter: after
      });
      if (delta !== 0) {
        await this.logs.writeBalanceChange({
          action: 'fund',
          ref: updated.person || fbKey,
          detail: `Điều chỉnh khoản vốn góp (${updated.person || 'Vốn'})`,
          balanceBefore: before,
          balanceAfter: after
        });
      }
      return updated;
    }

    async _removeFund(id) {
      const existing = (this.state.funds || []).find((f) => f.id === id);
      if (!existing) throw new Error(`Không tìm thấy khoản vốn góp id="${id}".`);
      const fbKey = String(existing._fbKey || existing.id);
      const amt = Utils.toNumber(existing.amount, 0);
      const before = Finance.calculateAccountBalance(this.state).balance;
      const after = before - amt;

      await this.db.remove(`${N.funds}/${fbKey}`);
      await this.logs.write({
        action: 'delete',
        entity: 'fund',
        ref: existing.person || fbKey,
        detail: `Xóa khoản vốn góp ${Utils.formatVnd(amt)} (${existing.person || ''}${existing.desc ? ' – ' + existing.desc : ''})`,
        balanceBefore: before,
        balanceAfter: after
      });
      await this.logs.writeBalanceChange({
        action: 'delete',
        ref: existing.person || fbKey,
        detail: `Xóa khoản vốn góp (${existing.person || 'Vốn'})`,
        balanceBefore: before,
        balanceAfter: after
      });
      return { deleted: true, id };
    }

    /* ---------------- Quản lý Link mua hàng lưu riêng ---------------- */
    async _upsertSavedLink(id, input) {
      const extracted = input.sourceText ? Utils.extractPrimaryPurchaseLink(input.sourceText) : { url: '', suggestedName: '' };
      const url = String(input.url || input.link || extracted.url || '').trim();
      if (!url) throw new Error('Vui lòng nhập hoặc dán link mua hàng hợp lệ.');
      const existing = id ? (this.state.savedLinks || []).find((x) => x.id === id) : null;
      const recId = existing ? existing.id : Utils.uid('LK');
      const now = Date.now();
      const record = {
        id: recId,
        title: String(input.title || input.name || extracted.suggestedName || Utils.detectPlatform(url) || 'Nguồn hàng').trim(),
        url,
        platform: Utils.detectPlatform(url),
        priceHint: String(input.priceHint || '').trim(),
        note: String(input.note || '').trim(),
        createdAt: existing ? existing.createdAt || now : now,
        updatedAt: now
      };
      await this.db.set(`${N.sidebarConfig}/yz_saved_links/${recId}`, record);
      await this.logs.write({
        action: existing ? 'update' : 'create',
        entity: 'link',
        ref: record.title,
        detail: `${existing ? 'Sửa' : 'Lưu'} link mua hàng "${record.title}" (${record.platform})`
      });
      return record;
    }

    async _removeSavedLink(id) {
      const existing = (this.state.savedLinks || []).find((x) => x.id === id);
      if (!existing) throw new Error('Không tìm thấy link cần xóa.');
      await this.db.remove(`${N.sidebarConfig}/yz_saved_links/${id}`);
      await this.logs.write({
        action: 'delete',
        entity: 'link',
        ref: existing.title,
        detail: `Xóa link mua hàng "${existing.title}"`
      });
      return { deleted: true, id };
    }
  }

  return YoungZoneEngine;
});
