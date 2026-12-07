/**
 * ============================================================================
 * YoungZoneShop Core – Quản lý Đơn hàng, Tin nhắn chốt đơn & Bill giao hàng
 * - Tạo / sửa / đổi trạng thái / xóa đơn hàng.
 * - Tự động áp dụng voucher & cập nhật lượt dùng.
 * - Tự động trừ tồn kho khi lên đơn & hoàn kho khi hủy/xóa/giảm số lượng.
 * - Hỗ trợ cọc 100% (phân bổ lợi nhuận ngay khi chốt).
 * - Ghi log đầy đủ thao tác đơn hàng & biến động số dư tài khoản.
 * - Sinh tin nhắn chốt đơn ngắn gọn & dữ liệu Delivery Payment Bill chuẩn hóa.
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
  root.YZCore.OrderService = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, Utils, Finance) {
  'use strict';

  const N = CONFIG.DB_NODES;
  const fbKeyOf = (rec, fallbackId) => String((rec && (rec._fbKey || rec.id)) || fallbackId);
  const stripMeta = (obj) => {
    const copy = Utils.clone(obj);
    delete copy._fbKey;
    return copy;
  };

  /** Tính bản đồ { inventoryId: tổng SL đang bị giữ } của 1 đơn hàng (đơn hủy = không giữ) */
  function getInventoryHoldMap(order) {
    const map = {};
    if (!order || order.status === 'cancelled') return map;
    for (const item of order.items || []) {
      if (item && item.source === 'inventory' && item.refId) {
        map[item.refId] = (map[item.refId] || 0) + Utils.toNumber(item.qty, 0);
      }
    }
    return map;
  }

  /** Lấy voucherId đang được sử dụng bởi đơn hàng (đơn hủy = không dùng) */
  function getActiveVoucherId(order) {
    if (!order || order.status === 'cancelled') return null;
    return order.voucherId || null;
  }

  class OrderService {
    /**
     * @param {object} deps { db, getState, logs, getCurrentUser }
     */
    constructor(deps) {
      this.db = deps.db;
      this.getState = deps.getState;
      this.logs = deps.logs;
      this.getCurrentUser = deps.getCurrentUser || (() => null);
    }

    list(filter) {
      const f = filter || {};
      const q = String(f.search || '').trim().toLowerCase();
      return (this.getState().orders || []).filter((o) => {
        if (f.status === 'active' && ['done', 'cancelled'].includes(o.status)) return false;
        if (f.status && !['all', 'active'].includes(f.status) && o.status !== f.status) return false;
        if (f.month && f.month !== 'all' && Utils.monthKey(o.createdAt) !== f.month) return false;
        if (!q) return true;
        const hay = [
          o.code,
          o.trackingCode,
          o.tracking,
          o.vnTracking,
          o.customer && o.customer.name,
          o.customer && o.customer.phone,
          o.customer && o.customer.address,
          ...(o.items || []).map((i) => i.name)
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
    }

    getById(id) {
      return (this.getState().orders || []).find((o) => o.id === id) || null;
    }

    /** Chuẩn hóa từng dòng sản phẩm trong đơn từ inventory / posted_items / custom */
    _normalizeItems(rawItems) {
      const state = this.getState();
      const settings = state.settings;
      const items = [];

      for (const raw of rawItems || []) {
        if (!raw) continue;
        const qty = Math.max(0, Math.round(Utils.toNumber(raw.qty, 1)));
        if (qty <= 0) continue;

        const source = raw.source || (raw.inventoryId ? 'inventory' : raw.postedItemId ? 'posted' : 'custom');

        if (source === 'inventory') {
          const refId = raw.refId || raw.inventoryId;
          const inv = state.inventory.find((i) => i.id === refId);
          const name = String(raw.name || (inv ? inv.name : '')).trim();
          if (!name) continue;
          items.push({
            source: 'inventory',
            refId: refId || '',
            name,
            variant: raw.variant !== undefined ? String(raw.variant) : inv ? inv.variant || '' : '',
            qty,
            cost: raw.cost !== undefined ? Utils.toNumber(raw.cost, 0) : inv ? Utils.toNumber(inv.cost, 0) : 0,
            price: raw.price !== undefined ? Utils.toNumber(raw.price, 0) : inv ? Utils.toNumber(inv.sell, 0) : 0,
            image: raw.image || (inv ? inv.image || '' : '')
          });
        } else if (source === 'posted') {
          const refId = raw.refId || raw.postedItemId;
          const pos = state.postedItems.find((p) => p.id === refId);
          const name = String(raw.name || (pos ? pos.name : '')).trim();
          if (!name) continue;
          items.push({
            source: 'posted',
            refId: refId || '',
            name,
            variant: String(raw.variant || ''),
            qty,
            cost: raw.cost !== undefined ? Utils.toNumber(raw.cost, 0) : pos ? Utils.toNumber(pos.cost, 0) : 0,
            price: raw.price !== undefined ? Utils.toNumber(raw.price, 0) : pos ? Utils.toNumber(pos.sell, 0) : 0,
            image: raw.image || (pos ? pos.image || '' : ''),
            link: raw.link || (pos ? pos.link || '' : '')
          });
        } else {
          // Hàng tự nhập: nếu có importPrice (RMB/VND) mà chưa truyền cost/price → tự tính theo công thức
          const name = String(raw.name || '').trim();
          if (!name) continue;
          let cost = Utils.toNumber(raw.cost, 0);
          let price = Utils.toNumber(raw.price, 0);
          if (raw.importPrice !== undefined && (raw.cost === undefined || raw.price === undefined)) {
            const calc = Finance.calculatePricing({
              importPrice: raw.importPrice,
              cnShipFee: raw.cnShipFee || 0,
              currency: raw.currency || 'RMB',
              exchangeRate: raw.exchangeRate || settings.exchangeRate,
              profitPercent:
                raw.profitPercent !== undefined ? raw.profitPercent : settings.defaultProfitPercent,
              vnShipFee: settings.vnShipFee,
              roundStep: settings.roundStep,
              roundMode: settings.roundMode
            });
            if (raw.cost === undefined) cost = calc.importCostVnd;
            if (raw.price === undefined) price = calc.sellPrice;
          }
          items.push({
            source: 'custom',
            refId: '',
            name,
            variant: String(raw.variant || ''),
            qty,
            cost,
            price,
            image: raw.image || '',
            link: raw.link || ''
          });
        }
      }
      return items;
    }

    /** Chuẩn hóa toàn bộ object đơn hàng + tính voucher + tính tài chính */
    _prepareOrder(input, oldOrder) {
      const state = this.getState();
      const user = this.getCurrentUser();
      const now = Date.now();
      const base = oldOrder ? Utils.clone(oldOrder) : {};

      const items = this._normalizeItems(input.items !== undefined ? input.items : base.items);
      if (!items.length) throw new Error('Đơn hàng phải có ít nhất 1 sản phẩm hợp lệ.');

      const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);

      // Xử lý Voucher (nếu truyền voucherCode hoặc voucherId)
      const requestedCode =
        input.voucherCode !== undefined
          ? String(input.voucherCode || '').trim().toUpperCase()
          : base.voucherCode || '';
      const requestedVoucherId =
        input.voucherId !== undefined ? input.voucherId : base.voucherId || '';

      let voucher = null;
      if (requestedVoucherId) {
        voucher = state.vouchers.find((v) => v.id === requestedVoucherId) || null;
      } else if (requestedCode) {
        voucher = state.vouchers.find((v) => (v.code || '').toUpperCase() === requestedCode) || null;
        if (!voucher) throw new Error(`Mã giảm giá "${requestedCode}" không tồn tại.`);
      }

      let voucherId = '';
      let voucherCode = '';
      let voucherDiscount = 0;

      if (voucher) {
        // Nếu đơn cũ đã dùng đúng voucher này, tạm trừ 1 lượt used khi kiểm tra lại
        const adjustedUsed =
          oldOrder && getActiveVoucherId(oldOrder) === voucher.id
            ? Math.max(0, Utils.toNumber(voucher.used, 0) - 1)
            : Utils.toNumber(voucher.used, 0);
        const check = Finance.validateVoucher({ ...voucher, used: adjustedUsed }, subtotal);
        if (!check.valid) throw new Error(`Không áp dụng được voucher ${voucher.code}: ${check.reason}`);
        voucherId = voucher.id;
        voucherCode = voucher.code.toUpperCase();
        voucherDiscount = check.discount;
      }

      const manualDiscount = Math.max(
        0,
        Utils.toNumber(
          input.manualDiscount !== undefined ? input.manualDiscount : base.manualDiscount,
          0
        )
      );
      const discount = Math.min(subtotal, voucherDiscount + manualDiscount);
      const status = input.status || base.status || 'new';
      if (!CONFIG.ORDER_STATUS[status]) {
        throw new Error(`Trạng thái đơn hàng không hợp lệ: "${status}".`);
      }

      const depositType = input.depositType || base.depositType || 'none';
      const extraFee = Math.max(
        0,
        Utils.toNumber(
          input.extraFee !== undefined
            ? input.extraFee
            : input.customsFee !== undefined
            ? input.customsFee
            : base.extraFee,
          0
        )
      );

      const rawPaid =
        input.paid !== undefined ? Utils.toNumber(input.paid, 0) : Utils.toNumber(base.paid, 0);

      const customer = {
        name: String((input.customer && input.customer.name) ?? (base.customer && base.customer.name) ?? '').trim(),
        phone: String((input.customer && input.customer.phone) ?? (base.customer && base.customer.phone) ?? '').trim(),
        address: String((input.customer && input.customer.address) ?? (base.customer && base.customer.address) ?? '').trim(),
        social: String((input.customer && input.customer.social) ?? (base.customer && base.customer.social) ?? '').trim()
      };

      const trackingCode = String(
        input.trackingCode !== undefined
          ? input.trackingCode
          : input.tracking !== undefined
          ? input.tracking
          : base.trackingCode || base.tracking || ''
      ).trim();

      const baseProof = base.proofImages || {};
      const inProof = input.proofImages || {};
      const proofImages = {
        deposit:
          inProof.deposit !== undefined
            ? String(inProof.deposit || '')
            : String(baseProof.deposit || base.billImg || ''),
        beforeShip:
          inProof.beforeShip !== undefined
            ? String(inProof.beforeShip || '')
            : String(baseProof.beforeShip || base.beforeShipImg || ''),
        afterShip:
          inProof.afterShip !== undefined
            ? String(inProof.afterShip || '')
            : String(baseProof.afterShip || base.receiveBillImg || base.afterShipImg || '')
      };

      // Luôn giữ nguyên tuyệt đối ngày tạo đơn gốc khi sửa đơn
      const preservedCreatedAt = oldOrder
        ? Finance.getOrderCreatedAt(oldOrder) || oldOrder.createdAt || 0
        : Utils.parseFlexibleDate(input.createdAt) || now;

      const order = {
        ...base,
        id: oldOrder ? oldOrder.id : input.id || Utils.uid('O'),
        code: oldOrder ? oldOrder.code : input.code || Utils.generateOrderCode(now),
        createdAt: preservedCreatedAt,
        updatedAt: now,
        createdBy: oldOrder ? oldOrder.createdBy : input.createdBy || (user ? user.name : 'system'),
        customer,
        items,
        trackingCode,
        tracking: trackingCode,
        proofImages,
        billImg: proofImages.deposit,
        beforeShipImg: proofImages.beforeShip,
        receiveBillImg: proofImages.afterShip,
        voucherId,
        voucherCode,
        voucherDiscount,
        manualDiscount,
        discount,
        extraFee,
        depositType,
        paid: depositType === 'full' ? Math.max(0, subtotal - discount) : rawPaid,
        status,
        note: String(input.note !== undefined ? input.note : base.note || '').trim()
      };

      // Tính và gắn các trường tài chính tổng hợp
      const fin = Finance.calculateOrderFinancials(order);
      order.subtotal = fin.subtotal;
      order.cogs = fin.cogs;
      order.total = fin.total;
      order.paid = fin.paid;
      order.remaining = fin.remaining;
      order.profit = fin.profit;
      order.loss = fin.loss;
      order.isFullDeposit = fin.isFullDeposit;

      // Mốc thời gian hoàn tất & phân bổ lợi nhuận (cọc 100% ghi nhận NGAY khi chốt)
      order.doneAt = status === 'done' ? (oldOrder && oldOrder.doneAt ? oldOrder.doneAt : now) : null;
      order.recognizedAt = Finance.isProfitRecognized(order)
        ? oldOrder && oldOrder.recognizedAt
          ? oldOrder.recognizedAt
          : now
        : null;

      return order;
    }

    /**
     * Lõi đồng bộ nguyên tử: ghi đơn + trừ/hoàn kho + cập nhật lượt voucher + ghi log đơn & log số dư.
     */
    async _commitOrderChange(newOrder, oldOrder, action) {
      const state = this.getState();

      // 1. Tính chênh lệch tồn kho và kiểm tra đủ hàng trước khi ghi
      const beforeHold = getInventoryHoldMap(oldOrder);
      const afterHold = getInventoryHoldMap(newOrder);
      const invIds = new Set([...Object.keys(beforeHold), ...Object.keys(afterHold)]);
      const stockChanges = [];

      for (const invId of invIds) {
        const delta = (afterHold[invId] || 0) - (beforeHold[invId] || 0); // > 0 nghĩa là cần trừ thêm kho
        if (delta === 0) continue;
        const invItem = state.inventory.find((i) => i.id === invId);
        if (!invItem) continue;
        const currentQty = Utils.toNumber(invItem.qty, 0);
        const nextQty = currentQty - delta;
        if (nextQty < 0) {
          throw new Error(
            `Kho không đủ hàng: "${invItem.name}" chỉ còn ${currentQty}, cần thêm ${delta}.`
          );
        }
        stockChanges.push({ id: invId, name: invItem.name, from: currentQty, to: nextQty });
      }

      // 2. Tính số dư trước và sau thao tác
      const balBefore = Finance.calculateAccountBalance(state).balance;
      const targetId = (newOrder || oldOrder).id;
      const nextOrders = state.orders.filter((o) => o.id !== targetId);
      if (newOrder) nextOrders.push(newOrder);
      const nextInventory = state.inventory.map((i) => {
        const sc = stockChanges.find((x) => x.id === i.id);
        return sc ? { ...i, qty: sc.to } : i;
      });
      const balAfter = Finance.calculateAccountBalance({
        ...state,
        orders: nextOrders,
        inventory: nextInventory
      }).balance;

      // 3. Ghi đơn hàng lên Firebase (nhánh youngzone_orders, giữ nguyên _fbKey cũ nếu có)
      if (newOrder) {
        const orderKey = fbKeyOf(oldOrder || newOrder, newOrder.id);
        await this.db.set(`${N.orders}/${orderKey}`, stripMeta(newOrder));
      } else {
        await this.db.remove(`${N.orders}/${fbKeyOf(oldOrder, oldOrder.id)}`);
      }

      // 4. Cập nhật tồn kho (nhánh youngzone_inventory)
      for (const sc of stockChanges) {
        const invItem = state.inventory.find((i) => i.id === sc.id);
        const invKey = fbKeyOf(invItem, sc.id);
        await this.db.update(`${N.inventory}/${invKey}`, { qty: sc.to, stock: sc.to, updatedAt: Date.now() });
      }

      // 5. Cập nhật lượt sử dụng Voucher (nhánh youngzone_web_vouchers)
      const oldVoucherId = getActiveVoucherId(oldOrder);
      const newVoucherId = getActiveVoucherId(newOrder);
      if (oldVoucherId !== newVoucherId) {
        const adjustVoucher = async (vid, delta) => {
          const v = state.vouchers.find((x) => x.id === vid);
          if (!v) return;
          const nextUsed = Math.max(0, Utils.toNumber(v.used, 0) + delta);
          await this.db.update(`${N.vouchers}/${fbKeyOf(v, vid)}`, { used: nextUsed, updatedAt: Date.now() });
        };
        if (oldVoucherId) await adjustVoucher(oldVoucherId, -1);
        if (newVoucherId) await adjustVoucher(newVoucherId, +1);
      }

      // 6. Ghi nhật ký đơn hàng + nhật ký biến động số dư
      const refOrder = newOrder || oldOrder;
      const fin = Finance.calculateOrderFinancials(refOrder);
      const actionLabels = {
        create: 'Tạo đơn',
        update: 'Sửa đơn',
        status: 'Đổi trạng thái đơn',
        delete: 'Xóa đơn'
      };
      let detail = `${actionLabels[action] || action} ${refOrder.code} – ${refOrder.customer?.name || 'Khách lẻ'} – Tổng ${Utils.formatVnd(fin.total)}`;
      if (action === 'status' && oldOrder && newOrder) {
        detail += ` (${CONFIG.ORDER_STATUS[oldOrder.status]?.label} → ${CONFIG.ORDER_STATUS[newOrder.status]?.label})`;
      }
      if (stockChanges.length) {
        detail +=
          ' | Tồn kho: ' + stockChanges.map((s) => `${s.name} ${s.from}→${s.to}`).join(', ');
      }

      await this.logs.write({
        action,
        entity: 'order',
        ref: refOrder.code,
        detail,
        balanceBefore: balBefore,
        balanceAfter: balAfter
      });

      await this.logs.writeBalanceChange({
        ref: refOrder.code,
        detail: `Biến động số dư từ ${actionLabels[action] || action} ${refOrder.code}`,
        balanceBefore: balBefore,
        balanceAfter: balAfter
      });

      return {
        order: newOrder,
        stockChanges,
        balanceBefore: balBefore,
        balanceAfter: balAfter,
        balanceDelta: balAfter - balBefore
      };
    }

    async create(input) {
      const order = this._prepareOrder(input, null);
      return this._commitOrderChange(order, null, 'create');
    }

    async update(id, patch) {
      const oldOrder = this.getById(id);
      if (!oldOrder) throw new Error(`Không tìm thấy đơn hàng id="${id}".`);
      const nextOrder = this._prepareOrder(patch, oldOrder);
      return this._commitOrderChange(nextOrder, oldOrder, 'update');
    }

    async updateStatus(id, newStatus) {
      const oldOrder = this.getById(id);
      if (!oldOrder) throw new Error(`Không tìm thấy đơn hàng id="${id}".`);
      if (oldOrder.status === newStatus) {
        const bal = Finance.calculateAccountBalance(this.getState()).balance;
        return { order: oldOrder, stockChanges: [], balanceBefore: bal, balanceAfter: bal, balanceDelta: 0 };
      }
      const nextOrder = this._prepareOrder({ status: newStatus }, oldOrder);
      return this._commitOrderChange(nextOrder, oldOrder, 'status');
    }

    async delete(id) {
      const oldOrder = this.getById(id);
      if (!oldOrder) throw new Error(`Không tìm thấy đơn hàng id="${id}".`);
      return this._commitOrderChange(null, oldOrder, 'delete');
    }

    /* ========================================================================
     * TIN NHẮN CHỐT ĐƠN NGẮN GỌN
     * ======================================================================== */
    generateOrderConfirmationMessage(orderOrId, customSettings) {
      const order = typeof orderOrId === 'string' ? this.getById(orderOrId) : orderOrId;
      if (!order) throw new Error('Không tìm thấy đơn hàng để tạo tin nhắn.');
      const settings = { ...this.getState().settings, ...(customSettings || {}) };
      const fin = Finance.calculateOrderFinancials(order);
      const cus = order.customer || {};
      const bank = settings.bank || {};

      const lines = [];
      lines.push(`🛍 ${(settings.shopName || CONFIG.APP_NAME).toUpperCase()} – XÁC NHẬN ĐƠN HÀNG`);
      lines.push(`Mã đơn: ${order.code} (${Utils.formatDateOnly(order.createdAt)})`);
      if (cus.name || cus.phone) {
        lines.push(`👤 ${[cus.name, cus.phone].filter(Boolean).join(' – ')}`);
      }
      if (cus.address) lines.push(`📍 ${cus.address}`);
      lines.push('');
      lines.push('📦 Sản phẩm:');
      (order.items || []).forEach((it, idx) => {
        const lineTotal = Utils.toNumber(it.qty, 0) * Utils.toNumber(it.price, 0);
        lines.push(
          `${idx + 1}. ${it.name}${it.variant ? ` (${it.variant})` : ''} x${it.qty} = ${Utils.formatVnd(lineTotal)}`
        );
      });
      lines.push('');
      if (fin.discount > 0) {
        lines.push(`Tạm tính: ${Utils.formatVnd(fin.subtotal)}`);
        lines.push(
          `🎟 Giảm giá${order.voucherCode ? ' (' + order.voucherCode + ')' : ''}: -${Utils.formatVnd(fin.discount)}`
        );
      }
      lines.push(`💰 TỔNG CỘNG: ${Utils.formatVnd(fin.total)}`);
      if (fin.isFullDeposit || fin.remaining === 0) {
        lines.push('✅ Đã thanh toán đủ 100% – nhận hàng KHÔNG cần thanh toán thêm.');
      } else {
        if (fin.paid > 0) lines.push(`✅ Đã cọc: ${Utils.formatVnd(fin.paid)}`);
        lines.push(`👉 Còn lại (COD): ${Utils.formatVnd(fin.remaining)} – thanh toán khi nhận hàng`);
      }
      if (order.status === 'new' || order.status === 'ordered') {
        lines.push(`⏳ Dự kiến hàng về: ${settings.leadTime || '10–15 ngày'}`);
      }
      if (fin.remaining > 0 && bank.code && bank.account) {
        lines.push(
          `🏦 CK: ${bank.code} – ${bank.account}${bank.owner ? ' – ' + bank.owner : ''} (ND: ${order.code})`
        );
      }
      lines.push(`Cảm ơn bạn đã ủng hộ ${settings.shopName || CONFIG.APP_NAME} ❤️`);
      return lines.join('\n');
    }

    /* ========================================================================
     * DỮ LIỆU BILL THANH TOÁN KHI GIAO HÀNG (DELIVERY PAYMENT BILL)
     * Trả về object chuẩn hóa để GUI dễ dàng render HTML/PDF/ảnh hoặc gửi shipper.
     * ======================================================================== */
    buildDeliveryPaymentBill(orderOrId, customSettings) {
      const order = typeof orderOrId === 'string' ? this.getById(orderOrId) : orderOrId;
      if (!order) throw new Error('Không tìm thấy đơn hàng để tạo bill.');
      const settings = { ...this.getState().settings, ...(customSettings || {}) };
      const fin = Finance.calculateOrderFinancials(order);
      const cus = order.customer || {};
      const bank = settings.bank || {};
      const issuedAt = Date.now();

      const items = (order.items || []).map((it, index) => {
        const qty = Utils.toNumber(it.qty, 0);
        const unitPrice = Utils.toNumber(it.price, 0);
        return {
          index: index + 1,
          name: it.name,
          variant: it.variant || '',
          qty,
          unitPrice,
          lineTotal: qty * unitPrice
        };
      });

      const isPrepaid = fin.remaining <= 0;
      const vietQrUrl =
        !isPrepaid && bank.code && bank.account
          ? `https://img.vietqr.io/image/${encodeURIComponent(bank.code)}-${encodeURIComponent(bank.account)}-compact2.png?amount=${Math.round(fin.remaining)}&addInfo=${encodeURIComponent(order.code)}&accountName=${encodeURIComponent(bank.owner || '')}`
          : '';

      const plainTextLines = [
        `🧾 BILL GIAO HÀNG – ${order.code}`,
        order.trackingCode ? `Mã vận đơn: ${order.trackingCode}` : '',
        `Ngày lập: ${Utils.formatDateOnly(issuedAt)}`,
        `Người nhận: ${cus.name || 'Khách lẻ'}${cus.phone ? ' – ' + cus.phone : ''}`,
        cus.address ? `Địa chỉ: ${cus.address}` : '',
        '---',
        ...items.map(
          (i) =>
            `${i.index}. ${i.name}${i.variant ? ` (${i.variant})` : ''} x${i.qty} = ${Utils.formatVnd(i.lineTotal)}`
        ),
        '---',
        fin.discount > 0 ? `Tạm tính: ${Utils.formatVnd(fin.subtotal)} | Giảm: -${Utils.formatVnd(fin.discount)}` : '',
        `Tổng đơn: ${Utils.formatVnd(fin.total)} | Đã thanh toán: ${Utils.formatVnd(fin.paid)}`,
        isPrepaid
          ? '✅ ĐÃ THANH TOÁN 100% – KHÔNG THU TIỀN KHI GIAO'
          : `💵 TIỀN THU HỘ KHI GIAO (COD): ${Utils.formatVnd(fin.remaining)}`,
        `— ${settings.shopName || CONFIG.APP_NAME}${settings.shopPhone ? ' (' + settings.shopPhone + ')' : ''}`
      ].filter(Boolean);

      return {
        billCode: `BILL-${order.code}`,
        orderId: order.id,
        orderCode: order.code,
        trackingCode: order.trackingCode || order.tracking || '',
        issuedAt,
        issuedDateText: Utils.formatDateOnly(issuedAt),
        shop: {
          name: settings.shopName || CONFIG.APP_NAME,
          phone: settings.shopPhone || '',
          address: settings.shopAddress || '',
          bank: { code: bank.code || '', account: bank.account || '', owner: bank.owner || '' }
        },
        customer: {
          name: cus.name || 'Khách lẻ',
          phone: cus.phone || '',
          address: cus.address || ''
        },
        items,
        totals: {
          subtotal: fin.subtotal,
          discount: fin.discount,
          voucherCode: order.voucherCode || '',
          total: fin.total,
          paid: fin.paid,
          codAmount: fin.remaining
        },
        isPrepaid,
        codLabel: isPrepaid ? 'ĐÃ THANH TOÁN – KHÔNG THU TIỀN' : `THU HỘ (COD): ${Utils.formatVnd(fin.remaining)}`,
        vietQrUrl,
        plainText: plainTextLines.join('\n')
      };
    }
  }

  return OrderService;
});
