/**
 * ============================================================================
 * YoungZoneShop Core – Công thức Tài chính & Dòng tiền (Pure Functions)
 *
 * QUY TẮC BẮT BUỘC:
 *  1. Quy đổi tiền tệ: VND = RMB × exchangeRate
 *  2. Tiền vốn nhập (VND): CHỈ = (Giá nhập hàng + Phí ship nội địa TQ) × Tỷ giá
 *     (KHÔNG cộng phí ship Việt Nam vào tiền vốn).
 *  3. Tiền lãi dự kiến = (Tiền vốn nhập × X%) + 50.000đ (ship Việt Nam cố định).
 *  4. Giá bán = Làm tròn(Tiền vốn nhập + Tiền lãi dự kiến) đến hàng chục
 *     (mặc định step = 10.000đ cho VND đầy đủ; hoặc step = 10 nếu nhập đơn vị nghìn/tệ).
 *  5. Lãi thực tế (sau làm tròn) = Giá bán − Tiền vốn nhập.
 *  6. Cọc 100%: phân bổ & ghi nhận lợi nhuận NGAY KHI CHỐT ĐƠN.
 * ============================================================================
 */
(function (root, factory) {
  const deps =
    typeof module === 'object' && module.exports
      ? { CONFIG: require('./config'), Utils: require('./utils') }
      : { CONFIG: root.YZCore.CONFIG, Utils: root.YZCore.Utils };
  const api = factory(deps.CONFIG, deps.Utils);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YZCore = root.YZCore || {};
  root.YZCore.Finance = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, Utils) {
  'use strict';

  const Finance = {};

  /**
   * Quy đổi Nhân dân tệ (RMB) sang VND theo tỷ giá cấu hình.
   * @param {number|string} rmbAmount
   * @param {number|string} exchangeRate
   * @returns {number} Số tiền VND (đã làm tròn nguyên đồng)
   */
  Finance.convertRmbToVnd = function (rmbAmount, exchangeRate) {
    const rmb = Utils.toNumber(rmbAmount, 0);
    const rate = Utils.toNumber(exchangeRate, CONFIG.DEFAULT_SETTINGS.exchangeRate);
    return Math.round(rmb * rate);
  };

  /**
   * Làm tròn giá bán đến hàng chục (hàng chục nghìn 10.000đ cho VND hoặc hàng chục 10 cho đơn vị k/RMB).
   * @param {number} value Giá chưa làm tròn
   * @param {number} [step=10000] Bước làm tròn (10000 cho VND, 10 cho đơn vị nghìn/tệ)
   * @param {'ceil'|'round'|'floor'} [mode='ceil'] Mặc định làm tròn lên để bảo toàn lãi
   * @returns {number}
   */
  Finance.roundToTen = function (value, step, mode) {
    const v = Utils.toNumber(value, 0);
    const s = Utils.toNumber(step, CONFIG.DEFAULT_SETTINGS.roundStep) || 10000;
    const m = mode || CONFIG.DEFAULT_SETTINGS.roundMode;
    if (v <= 0) return 0;
    const quotient = v / s;
    let rounded;
    if (m === 'round') {
      rounded = Math.round(quotient);
    } else if (m === 'floor') {
      rounded = Math.floor(quotient + 1e-9);
    } else {
      // Trừ epsilon tránh lỗi dấu phẩy động (VD: 20.0000000001 bị làm tròn lên 21)
      rounded = Math.ceil(quotient - 1e-9);
    }
    return rounded * s;
  };

  /**
   * Tính tiền vốn nhập (CHỈ gồm Giá nhập hàng + Phí ship nội địa Trung Quốc, quy đổi ra VND).
   * @param {object} input
   * @param {number|string} input.importPrice Giá nhập hàng
   * @param {number|string} [input.cnShipFee=0] Phí ship nội địa Trung Quốc
   * @param {'RMB'|'VND'} [input.currency='RMB'] Đơn vị nhập
   * @param {number|string} [input.exchangeRate] Tỷ giá 1 RMB = ? VND
   * @returns {{ currency: string, exchangeRate: number, importPrice: number, cnShipFee: number, originalTotal: number, importCostVnd: number }}
   */
  Finance.calculateImportCost = function (input) {
    const p = input || {};
    const currency = String(p.currency || 'RMB').toUpperCase() === 'VND' ? 'VND' : 'RMB';
    const exchangeRate =
      currency === 'RMB'
        ? Utils.toNumber(p.exchangeRate, CONFIG.DEFAULT_SETTINGS.exchangeRate)
        : 1;
    const importPrice = Utils.toNumber(p.importPrice, 0);
    const cnShipFee = Utils.toNumber(p.cnShipFee, 0);
    const originalTotal = importPrice + cnShipFee;
    const importCostVnd = Math.round(originalTotal * exchangeRate);

    return {
      currency,
      exchangeRate,
      importPrice,
      cnShipFee,
      originalTotal,
      importCostVnd
    };
  };

  /**
   * Tính đầy đủ: Tiền vốn nhập → Tiền lãi dự kiến (X% + 50.000đ ship VN) → Giá bán làm tròn hàng chục → Lãi thực.
   * @param {object} input
   * @param {number|string} input.importPrice Giá nhập hàng
   * @param {number|string} [input.cnShipFee=0] Phí ship nội địa TQ
   * @param {'RMB'|'VND'} [input.currency='RMB'] Đơn vị nhập
   * @param {number|string} [input.exchangeRate] Tỷ giá RMB→VND
   * @param {number|string} [input.profitPercent=30] Phần trăm lãi (X%) trên tiền vốn nhập
   * @param {number|string} [input.vnShipFee=50000] Phí ship VN cố định cộng vào tiền lãi
   * @param {number|string} [input.roundStep=10000] Bước làm tròn (10000 cho VND, 10 cho đơn vị nghìn)
   * @param {'ceil'|'round'|'floor'} [input.roundMode='ceil'] Kiểu làm tròn
   */
  Finance.calculatePricing = function (input) {
    const p = input || {};
    const costInfo = Finance.calculateImportCost(p);
    const profitPercent = Utils.toNumber(p.profitPercent, CONFIG.DEFAULT_SETTINGS.defaultProfitPercent);
    const vnShipFee =
      p.vnShipFee === undefined || p.vnShipFee === null
        ? CONFIG.DEFAULT_SETTINGS.vnShipFee
        : Utils.toNumber(p.vnShipFee, CONFIG.DEFAULT_SETTINGS.vnShipFee);
    const roundStep = Utils.toNumber(p.roundStep, CONFIG.DEFAULT_SETTINGS.roundStep);
    const roundMode = p.roundMode || CONFIG.DEFAULT_SETTINGS.roundMode;

    const percentProfit = Math.round((costInfo.importCostVnd * profitPercent) / 100);
    const plannedProfit = percentProfit + vnShipFee;
    const rawSellPrice = costInfo.importCostVnd + plannedProfit;
    const sellPrice =
      costInfo.importCostVnd > 0
        ? Finance.roundToTen(rawSellPrice, roundStep, roundMode)
        : 0;
    const actualProfit = sellPrice - costInfo.importCostVnd;

    return {
      ...costInfo,
      profitPercent,
      percentProfit,
      vnShipFee,
      plannedProfit,
      rawSellPrice,
      roundStep,
      roundMode,
      sellPrice,
      actualProfit
    };
  };

  /**
   * Kiểm tra và tính số tiền giảm của Voucher.
   * @param {object|null} voucher
   * @param {number} subtotal Tổng tiền hàng trước giảm
   * @param {number} [now=Date.now()]
   * @returns {{ valid: boolean, discount: number, reason: string }}
   */
  Finance.validateVoucher = function (voucher, subtotal, now) {
    const sub = Utils.toNumber(subtotal, 0);
    const ts = now || Date.now();
    if (!voucher) return { valid: false, discount: 0, reason: 'Không có mã giảm giá.' };
    if (voucher.active === false) return { valid: false, discount: 0, reason: 'Mã giảm giá đã tạm tắt.' };
    if (voucher.expiry) {
      const expiryEnd = new Date(voucher.expiry).getTime() + 24 * 60 * 60 * 1000 - 1;
      if (Number.isFinite(expiryEnd) && expiryEnd < ts) {
        return { valid: false, discount: 0, reason: 'Mã giảm giá đã hết hạn.' };
      }
    }
    const maxUses = Utils.toNumber(voucher.maxUses, 0);
    const used = Utils.toNumber(voucher.used, 0);
    if (maxUses > 0 && used >= maxUses) {
      return { valid: false, discount: 0, reason: 'Mã giảm giá đã hết lượt sử dụng.' };
    }
    const minOrder = Utils.toNumber(voucher.minOrder, 0);
    if (minOrder > 0 && sub < minOrder) {
      return { valid: false, discount: 0, reason: `Áp dụng cho đơn từ ${Utils.formatVnd(minOrder)}.` };
    }

    let discount =
      voucher.type === 'percent'
        ? (sub * Utils.toNumber(voucher.value, 0)) / 100
        : Utils.toNumber(voucher.value, 0);

    const maxDiscount = Utils.toNumber(voucher.maxDiscount, 0);
    if (voucher.type === 'percent' && maxDiscount > 0) {
      discount = Math.min(discount, maxDiscount);
    }

    discount = Math.min(Math.round(discount / 1000) * 1000, sub);
    discount = Math.max(0, discount);

    return { valid: true, discount, reason: '' };
  };

  /**
   * Tính toàn bộ số liệu tài chính của 1 đơn hàng.
   * @param {object} order
   */
  Finance.calculateOrderFinancials = function (order) {
    const o = order || {};
    const items = Array.isArray(o.items) ? o.items : [];

    const subtotal = items.reduce(
      (sum, it) => sum + Utils.toNumber(it.qty, 0) * Utils.toNumber(it.price, 0),
      0
    );
    const cogs = items.reduce(
      (sum, it) => sum + Utils.toNumber(it.qty, 0) * Utils.toNumber(it.cost, 0),
      0
    );
    const voucherDiscount = Utils.toNumber(o.voucherDiscount, 0);
    const manualDiscount = Utils.toNumber(o.manualDiscount, 0);
    const rawDiscount =
      o.discount !== undefined && o.discount !== null
        ? Utils.toNumber(o.discount, 0)
        : voucherDiscount + manualDiscount;
    const discount = Math.min(Math.max(0, rawDiscount), subtotal);
    const total = Math.max(0, subtotal - discount);
    const extraFee = Utils.toNumber(o.extraFee !== undefined ? o.extraFee : o.customsFee, 0);

    const isDone = o.status === 'done';
    const rawPaid = Math.max(0, Utils.toNumber(o.paid ?? o.deposit, 0));
    const isFullDeposit = o.depositType === 'full' || (total > 0 && rawPaid >= total);
    // Đơn đã hoàn tất (done) hoặc cọc 100% thì số tiền thu thực tế là đủ tổng đơn
    const paid = o.depositType === 'full' || isDone ? Math.max(total, rawPaid) : Math.min(rawPaid, total);
    const remaining = Math.max(0, total - paid);
    const profit = total - cogs - extraFee;
    const loss = profit < 0 ? -profit : 0;

    return {
      subtotal,
      cogs,
      discount,
      total,
      extraFee,
      paid,
      remaining,
      profit,
      loss,
      isFullDeposit
    };
  };

  /**
   * Đơn hàng có được ghi nhận doanh thu & lợi nhuận ngay hay không?
   * - Đơn hủy: KHÔNG.
   * - Đơn cọc 100% (depositType === 'full' hoặc đã thu đủ 100%): CÓ – phân bổ lợi nhuận NGAY khi chốt!
   * - Đơn thường / cọc một phần: CÓ khi trạng thái là 'done' (Hoàn tất).
   */
  Finance.isProfitRecognized = function (order) {
    if (!order || order.status === 'cancelled') return false;
    if (order.status === 'done') return true;
    const fin = Finance.calculateOrderFinancials(order);
    return fin.isFullDeposit;
  };

  /**
   * Lấy NGÀY TẠO ĐƠN BAN ĐẦU (createdAt / orderDate / date / created_at / timestamp).
   * TUYỆT ĐỐI KHÔNG lấy updatedAt / editedAt / lastModified / doneAt để không bị nhảy tháng khi sửa đơn.
   */
  Finance.getOrderCreatedAt = function (order) {
    if (!order) return 0;
    return (
      Utils.parseFlexibleDate(order.createdAt) ||
      Utils.parseFlexibleDate(order.orderDate) ||
      Utils.parseFlexibleDate(order.date) ||
      Utils.parseFlexibleDate(order.created_at) ||
      Utils.parseFlexibleDate(order.timestamp) ||
      0
    );
  };

  /** Thời điểm ghi nhận lợi nhuận (ưu tiên ngày tạo đơn ban đầu để không lệch tháng khi sửa đơn) */
  Finance.getRecognizedAt = function (order) {
    return Finance.getOrderCreatedAt(order);
  };

  /** Đơn hàng đã chi tiền vốn mua hàng order (không tính hàng có sẵn trong kho) */
  Finance.isOrderPurchased = function (order) {
    if (!order || order.status === 'cancelled') return false;
    return CONFIG.PURCHASED_STATUSES.includes(order.status);
  };

  /** Vốn các sản phẩm order trong đơn (hàng lấy từ kho đã trừ tiền vào số dư lúc nhập kho) */
  Finance.getOnDemandOrderCost = function (order) {
    const items = (order && order.items) || [];
    return items
      .filter((it) => it.source !== 'inventory')
      .reduce((sum, it) => sum + Utils.toNumber(it.qty, 0) * Utils.toNumber(it.cost, 0), 0);
  };

  /**
   * Tính số dư tài khoản theo thời gian thực:
   *   Số dư = Số dư đầu kỳ
   *         + Tổng điều chỉnh thủ công (settings.adjustments)
   *         + Tiền khách đã thanh toán (đơn không hủy)
   *         − Tiền vốn hàng order đã đặt mua (status thuộc PURCHASED_STATUSES)
   *         − Phí phát sinh/hải quan của đơn không hủy
   *         − Tiền vốn nhập kho (inventory có countInBalance !== false)
   *
   * @param {object} state { settings, orders, inventory }
   * @returns {{ balance: number, breakdown: object }}
   */
  /**
   * Hàm tính chuẩn hóa Vốn góp, Vốn có sẵn và Số dư tài khoản (làm tròn số nguyên VND bằng Math.round).
   */
  Finance.calculateYoungZoneBalances = function calculateYoungZoneBalances({
    funds = [],
    orders = [],
    inventory = [],
    adjustments = [],
    initialCapital = 0,
  } = {}) {
    const toList = (val) => (Array.isArray(val) ? val : val && typeof val === 'object' ? Object.values(val) : []);
    const toNum = (v) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : 0;
    };

    const fundList = toList(funds);
    const totalContributedCapital = Math.round(
      fundList.reduce((sum, item) => sum + toNum(item?.amount ?? item?.value ?? 0), 0)
    );
    const capitalAmount = Math.round(toNum(initialCapital) + totalContributedCapital);

    const orderList = toList(orders);
    const totalCollectedFromOrders = Math.round(
      orderList.reduce((sum, order) => {
        if (!order || order.status === 'cancelled' || order.isCancelled) return sum;
        const collected =
          order.collectedAmount ??
          order.paidAmount ??
          (toNum(order.depositAmount) + toNum(order.codCollectedAmount)) ??
          0;
        return sum + toNum(collected);
      }, 0)
    );

    // Chống cộng trùng giữa đơn hàng (youngzone_orders) và lô nhập kho (youngzone_inventory):
    // - Đơn lấy hàng từ kho (source === 'inventory') KHÔNG tính lại vào orderedFromOrders nếu kho đã tính lô nhập.
    // - Chỉ tính các lô kho thực sự có cờ tính vào số dư (countInBalance !== false và có totalCost/importTotal > 0).
    // - Tổng tiền hàng đã đặt = vốn hàng đặt trong đơn (không trùng kho) + vốn lô nhập kho mới ghi nhận (nếu có).
    const orderedFromOrders = orderList.reduce((sum, order) => {
      if (!order || order.status === 'cancelled' || order.isCancelled) return sum;
      if (Array.isArray(order.items) && order.items.length > 0) {
        const nonInvCost = order.items
          .filter((it) => it && it.source !== 'inventory')
          .reduce((s, it) => s + toNum(it.qty ?? 1) * toNum(it.cost ?? it.unitImportCost ?? 0), 0);
        return sum + nonInvCost;
      }
      const orderCost = toNum(order.importCostTotal ?? order.totalImportCost ?? order.costTotal ?? 0);
      return sum + orderCost;
    }, 0);

    const orderedFromInventory = toList(inventory).reduce((sum, batch) => {
      if (!batch || batch.countInBalance === false) return sum;
      // Chỉ tính lô kho có ghi nhận tổng chi nhập thực tế (importTotal / totalCost) để tránh nhân tồn kho cũ gây âm
      if (batch.totalCost != null) return sum + Math.max(0, toNum(batch.totalCost));
      if (batch.importTotal != null) return sum + Math.max(0, toNum(batch.importTotal));
      if (batch.importedQty != null) {
        const qty = toNum(batch.importedQty);
        const unitCost = toNum(batch.unitImportCost ?? batch.importPriceVnd ?? batch.cost ?? 0);
        const cnShip = toNum(batch.cnShipFeeVnd ?? batch.cnShip ?? 0);
        return sum + Math.max(0, qty * unitCost + cnShip);
      }
      return sum;
    }, 0);

    const totalOrderedGoodsCost = Math.round(orderedFromOrders + orderedFromInventory);

    const adjList = toList(adjustments);
    const totalAdjustment = Math.round(
      adjList.reduce((sum, item) => {
        if (!item) return sum;
        const raw = toNum(item.amount ?? item.value ?? 0);
        if (item.type === 'withdraw' || item.type === 'expense' || item.kind === 'withdraw') {
          return sum - Math.abs(raw);
        }
        return sum + raw;
      }, 0)
    );

    const availableCapital = Math.round(
      totalCollectedFromOrders + capitalAmount - totalOrderedGoodsCost + totalAdjustment
    );
    const accountBalance = Math.round(availableCapital);

    return {
      totalContributedCapital,
      fundCount: fundList.length,
      capitalAmount,
      totalCollectedFromOrders,
      totalOrderedGoodsCost,
      totalAdjustment,
      availableCapital,
      accountBalance,
    };
  };

  /**
   * Wrapper tính số dư từ `state` của YoungZoneEngine bằng đúng `calculateYoungZoneBalances`.
   * @param {object} state { settings, orders, inventory, funds, withdraws }
   */
  Finance.calculateAccountBalance = function (state) {
    const s = (state && state.settings) || {};
    const rawOrders = (state && state.orders) || [];
    const rawInventory = (state && state.inventory) || [];
    const funds = (state && state.funds) || [];
    const withdraws = (state && state.withdraws) || [];

    // Ánh xạ trường từ đơn hàng nội bộ sang đúng schema của calculateYoungZoneBalances
    const mappedOrders = rawOrders.map((o) => {
      if (!o) return o;
      const fin = Finance.calculateOrderFinancials(o);
      return {
        ...o,
        paidAmount: o.collectedAmount ?? o.paidAmount ?? fin.paid,
        costTotal: o.importCostTotal ?? o.totalImportCost ?? o.costTotal ?? fin.cogs
      };
    });

    // Ánh xạ lô nhập kho (bỏ qua mục đã đánh dấu không tính vào số dư)
    const mappedInventory = rawInventory
      .filter((item) => item && item.countInBalance !== false)
      .map((item) => ({
        ...item,
        totalCost: item.totalCost != null ? item.totalCost : (item.importTotal != null ? item.importTotal : undefined)
      }));

    // Gộp các khoản điều chỉnh thủ công + rút tiền (youngzone_withdraws) + phí phát sinh đơn
    const manualAdjs = Utils.snapshotToList(s.adjustments);
    const withdrawAdjs = (Array.isArray(withdraws) ? withdraws : Utils.snapshotToList(withdraws)).map((w) => ({
      ...w,
      type: 'withdraw'
    }));
    const orderFeeAdjs = rawOrders
      .filter((o) => o && o.status !== 'cancelled' && !o.isCancelled)
      .map((o) => Finance.calculateOrderFinancials(o).extraFee)
      .filter((fee) => fee > 0)
      .map((fee) => ({ amount: fee, type: 'expense' }));

    const result = Finance.calculateYoungZoneBalances({
      funds,
      orders: mappedOrders,
      inventory: mappedInventory,
      adjustments: [...manualAdjs, ...withdrawAdjs, ...orderFeeAdjs],
      initialCapital: Utils.toNumber(s.openingBalance, 0)
    });

    return {
      balance: result.accountBalance,
      availableCapital: result.availableCapital,
      contributedCapital: result.totalContributedCapital,
      capitalAmount: result.capitalAmount,
      fundCount: result.fundCount,
      breakdown: {
        ...result,
        openingBalance: Math.round(Utils.toNumber(s.openingBalance, 0)),
        fundsTotal: result.totalContributedCapital,
        contributedCapital: result.totalContributedCapital,
        collectedFromOrders: result.totalCollectedFromOrders,
        orderedGoodsCost: result.totalOrderedGoodsCost,
        incidentalAmount: result.totalAdjustment
      }
    };
  };

  /**
   * Tổng hợp báo cáo tài chính theo kỳ ('all' hoặc 'YYYY-MM'):
   * tổng doanh thu, tiền vốn, lãi thực tế, lỗ (nếu có), lợi nhuận ròng, dòng tiền thu/phải thu.
   * @param {Array} orders
   * @param {string} [month='all'] 'all' hoặc 'YYYY-MM'
   */
  Finance.calculateFinancialSummary = function (orders, month) {
    const period = month || 'all';
    const summary = {
      period,
      totalOrders: 0,
      recognizedOrders: 0,
      pendingOrders: 0,
      cancelledOrders: 0,
      revenue: 0,           // Tổng doanh thu đã ghi nhận
      capital: 0,           // Tổng tiền vốn nhập đã ghi nhận
      extraFees: 0,         // Tổng phí phát sinh/hải quan đã ghi nhận
      discountTotal: 0,     // Tổng giảm giá đã áp dụng
      grossProfit: 0,       // Tổng lãi từ các đơn có lãi (>= 0)
      loss: 0,              // Tổng lỗ từ các đơn bị lỗ (số dương)
      netProfit: 0,         // Lãi thực tế ròng = grossProfit - loss
      pendingProfit: 0,     // Lãi dự kiến từ đơn chưa ghi nhận
      collectedCash: 0,     // Tổng tiền khách đã trả trong kỳ
      receivableCash: 0     // Tổng tiền còn phải thu (COD) trong kỳ
    };

    for (const o of orders || []) {
      if (!o) continue;
      // Bắt buộc gom nhóm theo NGÀY TẠO ĐƠN BAN ĐẦU (không dùng updatedAt/doneAt)
      const orderTs = Finance.getOrderCreatedAt(o);
      const orderMonth = orderTs ? Utils.monthKey(orderTs) : '';
      const inPeriod = period === 'all' || (orderMonth !== '' && orderMonth === period);

      if (o.status === 'cancelled') {
        if (inPeriod) summary.cancelledOrders++;
        continue;
      }

      if (!inPeriod) continue;

      const fin = Finance.calculateOrderFinancials(o);
      summary.totalOrders++;
      summary.collectedCash += fin.paid;
      summary.receivableCash += fin.remaining;

      if (Finance.isProfitRecognized(o)) {
        summary.recognizedOrders++;
        summary.revenue += fin.total;
        summary.capital += fin.cogs;
        summary.extraFees += fin.extraFee;
        summary.discountTotal += fin.discount;
        if (fin.profit >= 0) {
          summary.grossProfit += fin.profit;
        } else {
          summary.loss += -fin.profit;
        }
      } else {
        summary.pendingOrders++;
        summary.pendingProfit += fin.profit;
      }
    }

    summary.netProfit = summary.grossProfit - summary.loss;
    return summary;
  };

  return Finance;
});
