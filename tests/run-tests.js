/**
 * ============================================================================
 * Bộ Unit Test tự động cho YoungZoneShop Core
 * Chạy bằng: node tests/run-tests.js
 * ============================================================================
 */
'use strict';

const assert = require('assert/strict');
const Finance = require('../js/core/finance');
const Utils = require('../js/core/utils');
const { FirebaseDB, FirebasePermissionError } = require('../js/core/firebase-db');
const YoungZoneEngine = require('../js/core/youngzone-engine');

const tests = [];
function test(name, fn) {
  tests.push({ name, fn });
}

/* ============================================================================
 * 1. CÔNG THỨC TÀI CHÍNH
 * ============================================================================ */
test('Quy đổi RMB -> VND & Tiền vốn nhập CHỈ gồm Giá nhập + Ship nội địa TQ', () => {
  // 100¥ + 10¥ ship nội địa TQ = 110¥; tỷ giá 3.650 => 401.500đ
  assert.equal(Finance.convertRmbToVnd(110, 3650), 401500);
  const cost = Finance.calculateImportCost({
    importPrice: 100,
    cnShipFee: 10,
    currency: 'RMB',
    exchangeRate: 3650
  });
  assert.equal(cost.originalTotal, 110);
  assert.equal(cost.importCostVnd, 401500);
});

test('Giá bán = làm tròn hàng chục(Vốn + Vốn * X% + 50.000đ ship VN)', () => {
  // Vốn = 401.500đ; Lãi 30% = 120.450đ; + 50.000đ ship VN = 170.450đ
  // Raw sell = 571.950đ => làm tròn lên hàng chục nghìn = 580.000đ
  // Lãi thực = 580.000 - 401.500 = 178.500đ
  const p = Finance.calculatePricing({
    importPrice: 100,
    cnShipFee: 10,
    currency: 'RMB',
    exchangeRate: 3650,
    profitPercent: 30,
    vnShipFee: 50000,
    roundStep: 10000,
    roundMode: 'ceil'
  });
  assert.equal(p.importCostVnd, 401500);
  assert.equal(p.percentProfit, 120450);
  assert.equal(p.vnShipFee, 50000);
  assert.equal(p.plannedProfit, 170450);
  assert.equal(p.rawSellPrice, 571950);
  assert.equal(p.sellPrice, 580000);
  assert.equal(p.actualProfit, 178500);

  // Kiểm tra trường hợp chia hết không bị làm tròn dư (400.000 -> 400.000)
  assert.equal(Finance.roundToTen(400000, 10000, 'ceil'), 400000);
  // Làm tròn hàng chục đơn vị (step = 10)
  assert.equal(Finance.roundToTen(572, 10, 'ceil'), 580);
  assert.equal(Finance.roundToTen(574, 10, 'round'), 570);
});

test('Trích xuất link mua hàng gốc từ văn bản chia sẻ chữ Trung / emoji', () => {
  const raw = '🔥【淘宝】7天无理由 https://m.tb.cn/h.abc123?tk=xy99 CZ0001 「Áo khoác dù Oversize」 và https://example.com/blog';
  const res = Utils.extractPrimaryPurchaseLink(raw);
  assert.equal(res.url, 'https://m.tb.cn/h.abc123?tk=xy99');
  assert.equal(res.platform, 'Taobao');
  assert.equal(res.suggestedName, 'Áo khoác dù Oversize');
  assert.equal(res.allLinks.length, 2);
});

/* ============================================================================
 * 2. NGHIỆP VỤ TOÀN LUỒNG: KHO, ĐĂNG BÁN, VOUCHER, ĐƠN HÀNG, CỌC 100%, SỐ DƯ, LOGS
 * ============================================================================ */
test('Luồng đầy đủ: Đăng nhập -> Cài đặt -> Kho -> Voucher -> Đơn cọc 100% & COD -> Trừ/hoàn kho -> Số dư -> Logs', async () => {
  const yz = new YoungZoneEngine({ inMemory: true });
  await yz.init();

  // 1. Đăng nhập & kiểm tra duy trì phiên khi tạo engine mới (mô phỏng reload)
  const badLogin = await yz.auth.login('admin', 'sai-mat-khau');
  assert.equal(badLogin.ok, false);

  const okLogin = await yz.auth.login('admin', 'pklhak2010', true);
  assert.equal(okLogin.ok, true);
  assert.equal(yz.auth.isAuthenticated(), true);

  const yzReloaded = new YoungZoneEngine({ inMemory: true });
  await yzReloaded.init();
  assert.equal(yzReloaded.auth.isAuthenticated(), true);
  assert.equal(yzReloaded.auth.getCurrentUser().username, 'admin');

  // 2. Cấu hình số dư đầu kỳ = 5.000.000đ, tỷ giá = 3.650đ
  await yz.settings.update({
    openingBalance: 5000000,
    exchangeRate: 3650,
    shopPhone: '0909123456',
    bank: { code: 'VCB', account: '1234567890', owner: 'YOUNGZONE SHOP' }
  });
  assert.equal(yz.getState().balance, 5000000);

  // 3. Tạo danh mục & nhập kho 5 cái áo (100¥ + 10¥ ship TQ = 401.500đ/cái -> bán 580.000đ)
  const cat = await yz.catalog.createCategory('Áo khoác');
  const inv = await yz.catalog.createInventoryItem({
    name: 'Áo khoác dù Oversize',
    categoryId: cat.id,
    variant: 'Đen / L',
    qty: 5,
    importPrice: 100,
    cnShipFee: 10,
    currency: 'RMB',
    profitPercent: 30,
    sourceText: '【1688】 https://detail.1688.com/offer/12345.html 「Áo khoác」'
  });
  assert.equal(inv.cost, 401500);
  assert.equal(inv.sell, 580000);
  assert.equal(inv.link, 'https://detail.1688.com/offer/12345.html');
  assert.equal(inv.platform, '1688');
  // Số dư sau khi nhập 5 cái: 5.000.000 - (5 * 401.500 = 2.007.500) = 2.992.500đ
  assert.equal(yz.getState().balance, 2992500);

  // 4. Tạo voucher giảm 10% tối đa 50.000đ, giới hạn 1 lượt
  const voucher = await yz.catalog.createVoucher({
    code: 'YZ10',
    type: 'percent',
    value: 10,
    maxDiscount: 50000,
    maxUses: 1
  });
  assert.equal(voucher.code, 'YZ10');

  // 5. Lên đơn CỌC 100% nhiều sản phẩm (kho + hàng tự nhập) + mã vận đơn + 3 ảnh chứng từ + voucher YZ10
  // Subtotal = 2 * 580.000 = 1.160.000đ; Giảm 10% max 50k = 50.000đ => Tổng = 1.110.000đ
  // Vốn = 2 * 401.500 = 803.000đ => Lãi = 1.110.000 - 803.000 = 307.000đ
  const created1 = await yz.orders.create({
    customer: { name: 'Trần Lan', phone: '0911222333', address: 'Hà Nội' },
    trackingCode: 'SF142512398',
    proofImages: {
      deposit: 'data:image/jpeg;base64,DEP',
      beforeShip: 'data:image/jpeg;base64,BEF',
      afterShip: 'data:image/jpeg;base64,AFT'
    },
    items: [{ source: 'inventory', refId: inv.id, qty: 2 }],
    voucherCode: 'YZ10',
    depositType: 'full',
    status: 'new'
  });

  const o1 = created1.order;
  assert.equal(o1.trackingCode, 'SF142512398');
  assert.equal(o1.proofImages.deposit, 'data:image/jpeg;base64,DEP');
  assert.equal(o1.proofImages.beforeShip, 'data:image/jpeg;base64,BEF');
  assert.equal(o1.proofImages.afterShip, 'data:image/jpeg;base64,AFT');
  assert.equal(o1.billImg, 'data:image/jpeg;base64,DEP');
  assert.equal(o1.receiveBillImg, 'data:image/jpeg;base64,AFT');
  assert.equal(o1.total, 1110000);
  assert.equal(o1.paid, 1110000);
  assert.equal(o1.remaining, 0);
  assert.equal(o1.profit, 307000);
  assert.equal(Finance.isProfitRecognized(o1), true); // Cọc 100% ghi nhận lãi NGAY khi chốt!
  assert.ok(o1.recognizedAt > 0);
  // Tồn kho phải tự trừ từ 5 -> 3
  assert.equal(yz.catalog.getInventoryById(inv.id).qty, 3);
  // Voucher đã dùng 1/1
  assert.equal(yz.catalog.findVoucherByCode('YZ10').used, 1);
  // Số dư: 2.992.500 + 1.110.000 = 4.102.500đ
  assert.equal(yz.getState().balance, 4102500);

  // Thử đặt thêm 4 cái (chỉ còn 3) -> phải báo lỗi không đủ tồn kho
  await assert.rejects(
    () => yz.orders.create({ items: [{ source: 'inventory', refId: inv.id, qty: 4 }] }),
    /Kho không đủ hàng/
  );

  // 6. Kiểm tra Tin nhắn chốt đơn & Delivery Payment Bill (đơn cọc 100%)
  const msg1 = yz.orders.generateOrderConfirmationMessage(o1);
  assert.match(msg1, /XÁC NHẬN ĐƠN HÀNG/);
  assert.match(msg1, /1\.110\.000đ/);
  assert.match(msg1, /Đã thanh toán đủ 100%/);

  const bill1 = yz.orders.buildDeliveryPaymentBill(o1);
  assert.equal(bill1.isPrepaid, true);
  assert.equal(bill1.totals.codAmount, 0);
  assert.equal(bill1.vietQrUrl, '');

  // 7. Lên đơn hàng đã đăng bán (order) bị LỖ để kiểm tra thống kê lỗ & bill COD có VietQR
  const posted = await yz.catalog.createPostedItem({
    name: 'Túi Tote Canvas',
    importPrice: 80,
    cnShipFee: 10,
    currency: 'RMB',
    profitPercent: 25
  });
  // Giá vốn = 90 * 3650 = 328.500đ; bán xả 300.000đ -> LỖ 28.500đ
  const created2 = await yz.orders.create({
    customer: { name: 'Lê Nam', phone: '0988777666', address: 'Đà Nẵng' },
    items: [{ source: 'posted', refId: posted.id, qty: 1, price: 300000 }],
    depositType: 'partial',
    paid: 100000,
    status: 'ordered'
  });
  const o2 = created2.order;
  assert.equal(Finance.isProfitRecognized(o2), false); // Chưa hoàn tất, chưa cọc 100%

  const bill2 = yz.orders.buildDeliveryPaymentBill(o2);
  assert.equal(bill2.isPrepaid, false);
  assert.equal(bill2.totals.codAmount, 200000);
  assert.match(bill2.vietQrUrl, /img\.vietqr\.io\/image\/VCB-1234567890/);

  // Chốt hoàn tất đơn 2 (thu đủ 300k) -> ghi nhận lỗ 28.500đ
  await yz.orders.update(o2.id, { paid: 300000, status: 'done' });
  const dash = yz.getDashboardSummary('all');
  assert.equal(dash.revenue, 1110000 + 300000);
  assert.equal(dash.capital, 803000 + 328500);
  assert.equal(dash.grossProfit, 307000);
  assert.equal(dash.loss, 28500);
  assert.equal(dash.netProfit, 307000 - 28500);

  // 8. Hủy đơn 1 -> phải hoàn lại tồn kho (3 -> 5) và hoàn lượt voucher (1 -> 0)
  await yz.orders.updateStatus(o1.id, 'cancelled');
  assert.equal(yz.catalog.getInventoryById(inv.id).qty, 5);
  assert.equal(yz.catalog.findVoucherByCode('YZ10').used, 0);

  // 10. Kiểm tra bộ nhiều ảnh (gallery) + link hàng gốc cho youngzone_posted_items
  const postedGal = await yz.catalog.createPostedItem({
    name: 'Hoodie Boxy Drip',
    importPrice: 120,
    cnShipFee: 10,
    currency: 'RMB',
    profitPercent: 30,
    images: ['https://img.yz/1.jpg', 'https://img.yz/2.jpg', 'https://img.yz/3.jpg'],
    sourceText: '【淘宝】https://m.tb.cn/h.drip999 「Hoodie Boxy」'
  });
  assert.equal(postedGal.images.length, 3);
  assert.equal(postedGal.image, 'https://img.yz/1.jpg');
  assert.equal(postedGal.link, 'https://m.tb.cn/h.drip999');
  assert.equal(postedGal.sourceUrl, 'https://m.tb.cn/h.drip999');

  // 11. Kiểm tra Vốn góp (youngzone_funds) & Công thức Vốn có sẵn = Thu đơn + Vốn - Hàng đã đặt + Phát sinh
  const f1 = await yz.funds.add({ person: 'Khôi', amount: 3000000, desc: 'Góp vốn đợt 1' });
  await yz.funds.update(f1.id, { amount: 3500000 });
  await yz.settings.addBalanceAdjustment(200000, 'Thưởng sàn / tiền phát sinh');
  // Mô phỏng rút 500k ở youngzone_withdraws
  await yz.db.set('youngzone_withdraws/W1', { amount: 500000, desc: 'Rút tiền mặt' });

  const stNow = yz.getState();
  const bd = stNow.balanceBreakdown;
  assert.equal(bd.totalContributedCapital, 3500000);
  assert.equal(bd.fundCount, 1);
  assert.equal(bd.capitalAmount, 5000000 + 3500000); // initialCapital 5tr + totalContributedCapital 3.5tr
  // Kiểm tra đúng công thức calculateYoungZoneBalances:
  // availableCapital = totalCollectedFromOrders + capitalAmount - totalOrderedGoodsCost + totalAdjustment
  // accountBalance = availableCapital (withdraws đã được tính trong totalAdjustment với type: 'withdraw')
  const expectedAvailable = Math.round(
    bd.totalCollectedFromOrders + bd.capitalAmount - bd.totalOrderedGoodsCost + bd.totalAdjustment
  );
  assert.equal(stNow.availableCapital, expectedAvailable);
  assert.equal(stNow.balance, expectedAvailable);

  // Kiểm tra trực tiếp hàm Finance.calculateYoungZoneBalances (chống cộng trùng giữa orders và inventory)
  const direct = Finance.calculateYoungZoneBalances({
    funds: { f1: { amount: 2000000 }, f2: { value: 1500000 } },
    orders: [
      { status: 'done', collectedAmount: 1000000, items: [{ source: 'inventory', qty: 1, cost: 350000 }] },
      { status: 'done', collectedAmount: 600000, items: [{ source: 'posted', qty: 1, cost: 400000 }] },
      { status: 'cancelled', collectedAmount: 999999, importCostTotal: 500000 }
    ],
    // Lô kho chỉ tính totalCost / importTotal / importedQty (350k*2 + 20k = 720k); đơn từ kho KHÔNG bị cộng trùng!
    // Tổng tiền hàng đã đặt = 400k (đơn posted) + 720k (lô kho) = 1.120.000đ
    inventory: [{ importedQty: 2, cost: 350000, cnShip: 20000 }],
    adjustments: [{ amount: 100000 }, { amount: 250000, type: 'withdraw' }],
    initialCapital: 500000
  });
  assert.equal(direct.totalContributedCapital, 3500000);
  assert.equal(direct.fundCount, 2);
  assert.equal(direct.capitalAmount, 4000000);
  assert.equal(direct.totalCollectedFromOrders, 1600000);
  assert.equal(direct.totalOrderedGoodsCost, 1120000);
  assert.equal(direct.totalAdjustment, -150000);
  assert.equal(direct.availableCapital, 4330000);
  assert.equal(direct.accountBalance, 4330000);

  // Kiểm tra parse ngày linh hoạt & phân bổ đúng tháng (không dồn về tháng 12)
  assert.equal(Utils.monthKey('15/08/2026'), '2026-08');
  assert.equal(Utils.monthKey('2026-09-03'), '2026-09');
  assert.equal(Utils.monthKey('05/10/2026 14:20'), '2026-10');
  assert.equal(Utils.monthKey('invalid-date'), '');
  assert.equal(Utils.monthKey(''), '');

  const multiMonthOrders = [
    // Đơn tạo tháng 08 nhưng bị sửa & hoàn tất ở tháng 12 -> PHẢI nằm ở tháng 08, không nhảy sang tháng 12!
    {
      id: 'M1',
      status: 'done',
      date: '15/08/2026',
      updatedAt: new Date(2026, 11, 7).getTime(),
      doneAt: new Date(2026, 11, 7).getTime(),
      recognizedAt: new Date(2026, 11, 7).getTime(),
      items: [{ qty: 1, price: 500000, cost: 300000 }],
      paid: 500000
    },
    { id: 'M2', status: 'done', date: '2026-09-20', items: [{ qty: 1, price: 700000, cost: 400000 }], paid: 700000 },
    { id: 'M3', status: 'done', date: '', items: [{ qty: 1, price: 900000, cost: 500000 }], paid: 900000 }
  ];
  assert.equal(Finance.calculateFinancialSummary(multiMonthOrders, '2026-08').revenue, 500000);
  assert.equal(Finance.calculateFinancialSummary(multiMonthOrders, '2026-08').netProfit, 200000);
  assert.equal(Finance.calculateFinancialSummary(multiMonthOrders, '2026-09').revenue, 700000);
  assert.equal(Finance.calculateFinancialSummary(multiMonthOrders, '2026-12').revenue, 0); // KHÔNG nhảy sang tháng 12!

  // Kiểm tra lưu link mua hàng (Tab Link mua hàng)
  const lk = await yz.savedLinks.add({ sourceText: '【1688】https://detail.1688.com/offer/888.html 「Áo thun boxy」' });
  assert.equal(lk.url, 'https://detail.1688.com/offer/888.html');
  assert.equal(lk.platform, '1688');
  assert.equal(yz.savedLinks.list().length, 1);

  const fundLogs = yz.logs.list({ entity: 'fund' });
  assert.ok(fundLogs.length >= 2, 'Phải có log thêm & sửa vốn góp trong youngzone_logs');

  // 12. Kiểm tra tự động đồng bộ tỷ giá CNY/VND sát Taobao & lưu vào youngzone_rmb_rate
  const fxRes = await yz.settings.syncTaobaoRate({
    taobaoFeePercent: 3,
    taobaoFeeFixed: 15,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ rates: { VND: 3500 } })
    })
  });
  // 3500 * 1.03 + 15 = 3620
  assert.equal(fxRes.baseRate, 3500);
  assert.equal(fxRes.exchangeRate, 3620);
  assert.equal(await yz.db.get('youngzone_rmb_rate'), 3620);
});

/* ============================================================================
 * 3. FIREBASE REST API FALLBACK & BẮT LỖI PHÂN QUYỀN HTTP 401
 * ============================================================================ */
test('FirebaseDB: tự chuyển REST API fallback khi không có SDK và bắt rõ lỗi HTTP 401', async () => {
  const calls = [];
  let permCaught = null;

  // Giả lập fetch: probeHost trả 200, nhưng truy cập /youngzone_orders trả HTTP 401
  const mockFetch = async (url, init) => {
    calls.push({ url, method: (init && init.method) || 'GET' });
    if (url.includes('shallow=true')) {
      return { ok: true, status: 200, json: async () => ({}), text: async () => '{}' };
    }
    if (url.includes('/youngzone_orders.json')) {
      return { ok: false, status: 401, json: async () => ({ error: 'Permission denied' }), text: async () => 'Permission denied' };
    }
    return { ok: true, status: 200, json: async () => 3700, text: async () => '3700' };
  };

  const db = new FirebaseDB({
    firebaseSdk: null, // ép không có SDK để kích hoạt REST fallback
    fetchImpl: mockFetch,
    onPermissionError: (err) => { permCaught = err; }
  });

  await db.init();
  assert.equal(db.mode, 'rest');
  assert.equal(db.baseUrl, 'https://web-ban-hang-4fd4e-default-rtdb.asia-southeast1.firebasedatabase.app');

  // Đọc youngzone_rmb_rate thành công qua REST
  const rate = await db.get('youngzone_rmb_rate');
  assert.equal(rate, 3700);

  // Đọc youngzone_orders gặp HTTP 401 -> ném đúng FirebasePermissionError
  await assert.rejects(
    () => db.get('youngzone_orders'),
    (err) => err instanceof FirebasePermissionError && err.status === 401 && err.path === 'youngzone_orders'
  );
  assert.ok(permCaught instanceof FirebasePermissionError);
  assert.equal(permCaught.status, 401);
  assert.ok(calls.some((c) => c.url.includes('/youngzone_orders.json')));
  db.destroy();
});

/* ============================================================================
 * CHẠY TOÀN BỘ TEST
 * ============================================================================ */
(async () => {
  let passed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log(`✅ PASS: ${t.name}`);
      passed++;
    } catch (err) {
      console.error(`❌ FAIL: ${t.name}`);
      console.error(err);
      process.exitCode = 1;
    }
  }
  console.log(`\nKết quả: ${passed}/${tests.length} bài test đạt.`);
})();
