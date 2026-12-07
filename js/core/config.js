/**
 * ============================================================================
 * YoungZoneShop Core – Cấu hình hệ thống & Ánh xạ 100% nhánh Firebase cũ
 * URL: https://web-ban-hang-4fd4e-default-rtdb.asia-southeast1.firebasedatabase.app
 * KHÔNG chứa bất kỳ tính năng AI nào.
 * ============================================================================
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YZCore = root.YZCore || {};
  root.YZCore.CONFIG = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Ánh xạ chính xác các nhánh dữ liệu sẵn có của App cũ để KHÔNG MẤT DỮ LIỆU
  const DB_NODES = {
    orders: 'youngzone_orders',
    inventory: 'youngzone_inventory',
    postedItems: 'youngzone_posted_items',
    postedCategories: 'youngzone_posted_categories',
    webCategories: 'youngzone_web_categories',
    vouchers: 'youngzone_web_vouchers',
    logs: 'youngzone_logs',
    rmbRate: 'youngzone_rmb_rate',
    funds: 'youngzone_funds',
    withdraws: 'youngzone_withdraws',
    customers: 'youngzone_customers',
    sidebarConfig: 'youngzone_web_sidebar_config'
  };

  const CONFIG = {
    APP_NAME: 'YoungZoneShop',
    VERSION: '4.0.0',

    // Firebase Realtime Database (URL chuẩn, cả SDK và REST fallback)
    FIREBASE_DB_NAME: 'web-ban-hang-4fd4e-default-rtdb',
    FIREBASE_DATABASE_URL: 'https://web-ban-hang-4fd4e-default-rtdb.asia-southeast1.firebasedatabase.app',
    FIREBASE_HOST_CANDIDATES: [
      'https://web-ban-hang-4fd4e-default-rtdb.asia-southeast1.firebasedatabase.app'
    ],

    DB_NODES,
    NODES: Object.values(DB_NODES),

    SDK_CONNECT_TIMEOUT_MS: 6000,
    REQUEST_TIMEOUT_MS: 9000,
    REST_POLL_INTERVAL_MS: 15000,
    LOGS_LIMIT_LAST: 500,

    // API tỷ giá CNY -> VND công khai miễn phí (fallback nhiều nguồn)
    FX_ENDPOINTS: [
      {
        name: 'open.er-api.com',
        url: 'https://open.er-api.com/v6/latest/CNY',
        parse: (d) => d && d.rates && d.rates.VND
      },
      {
        name: 'jsdelivr-currency-api',
        url: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/cny.json',
        parse: (d) => d && d.cny && d.cny.vnd
      },
      {
        name: 'exchangerate-api.com',
        url: 'https://api.exchangerate-api.com/v4/latest/CNY',
        parse: (d) => d && d.rates && d.rates.VND
      }
    ],
    FX_AUTO_REFRESH_HOURS: 6,

    // Đăng nhập & phiên ổn định
    AUTH_SALT: 'yz::',
    SESSION_STORAGE_KEY: 'yz_core_session_v1',
    LAST_USER_KEY: 'yz_core_last_user',
    SESSION_TTL_DAYS: 30,
    DEFAULT_USERS: {
      admin: {
        name: 'Admin',
        role: 'ADMIN',
        hash: '66dd6566dfa0966626c90cfc8910e2028c81837c19468fd798fe29d768e2a6aa'
      },
      khoi: {
        name: 'Khôi',
        role: 'ADMIN',
        hash: '66dd6566dfa0966626c90cfc8910e2028c81837c19468fd798fe29d768e2a6aa'
      },
      lam: {
        name: 'Lâm',
        role: 'ADMIN',
        hash: '66dd6566dfa0966626c90cfc8910e2028c81837c19468fd798fe29d768e2a6aa'
      }
    },

    // Cấu hình tài chính & tỷ giá Taobao mặc định
    DEFAULT_SETTINGS: {
      exchangeRate: 3650,       // Tỷ giá thanh toán Taobao thực tế (đồng bộ youngzone_rmb_rate)
      baseExchangeRate: 3540,   // Tỷ giá thị trường CNY -> VND gốc trước phí
      taobaoFeePercent: 3,      // % phí chênh lệch/thanh toán sàn Taobao/Alipay (VD 3%)
      taobaoFeeFixed: 0,        // Cộng thêm cố định (VND / 1 RMB) nếu cần
      autoSyncRate: true,       // Tự động cập nhật tỷ giá CNY/VND khi mở app
      rateUpdatedAt: 0,
      rateSource: '',
      defaultProfitPercent: 30, // % lãi mặc định trên tiền vốn nhập
      vnShipFee: 50000,         // Cố định 50.000đ ship VN cộng vào tiền lãi
      roundStep: 10000,         // Làm tròn giá bán đến hàng chục nghìn (VND) / hàng chục
      roundMode: 'ceil',        // 'ceil' | 'round'
      openingBalance: 0,        // Số dư đầu kỳ
      leadTime: '10–15 ngày',
      shopName: 'YoungZoneShop',
      shopPhone: '',
      shopAddress: '',
      bank: { code: '', account: '', owner: '' },
      adjustments: {}
    },

    ORDER_STATUS: {
      new:       { code: 'new',       label: 'Mới chốt' },
      ordered:   { code: 'ordered',   label: 'Đã đặt hàng' },
      shipping:  { code: 'shipping',  label: 'Đang giao' },
      delivered: { code: 'delivered', label: 'Đã giao' },
      done:      { code: 'done',      label: 'Hoàn tất' },
      cancelled: { code: 'cancelled', label: 'Đã hủy' }
    },

    PURCHASED_STATUSES: ['ordered', 'shipping', 'delivered', 'done'],

    DEPOSIT_TYPES: {
      none:    'Chưa cọc (COD)',
      partial: 'Cọc một phần',
      full:    'Cọc 100% (phân bổ lãi ngay)'
    }
  };

  return CONFIG;
});
