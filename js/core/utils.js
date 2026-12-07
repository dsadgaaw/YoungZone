/**
 * ============================================================================
 * YoungZoneShop Core – Tiện ích thuần (Utils)
 * Bao gồm: parse số, định dạng tiền tệ, ngày tháng, SHA-256, storage an toàn,
 * trích xuất link mua hàng gốc từ văn bản chia sẻ (Taobao/1688/PDD/Shopee...).
 * ============================================================================
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YZCore = root.YZCore || {};
  root.YZCore.Utils = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const Utils = {};

  /** Tạo ID duy nhất theo thời gian + ngẫu nhiên */
  Utils.uid = function (prefix) {
    const p = prefix || '';
    return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };

  /** Sinh mã đơn hàng ngắn gọn dạng YZ261207-482 */
  Utils.generateOrderCode = function (dateInput) {
    const d = dateInput ? new Date(dateInput) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(2);
    const mm = pad(d.getMonth() + 1);
    const dd = pad(d.getDate());
    const rand = Math.floor(100 + Math.random() * 900);
    return `YZ${yy}${mm}${dd}-${rand}`;
  };

  /** Parse số an toàn, hỗ trợ định dạng "1.250.000", "1,250,000", "12.5", "-50000" */
  Utils.toNumber = function (value, fallback) {
    const fb = typeof fallback === 'number' ? fallback : 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : fb;
    if (value === null || value === undefined || value === '') return fb;
    let s = String(value).trim().replace(/[^\d.,-]/g, '');
    if (!s || s === '-') return fb;
    // Nếu dạng phân cách hàng nghìn (VD: 1.250.000 hoặc 1,250,000)
    if (/^-?\d{1,3}([.,]\d{3})+$/.test(s)) {
      s = s.replace(/[.,]/g, '');
    } else {
      s = s.replace(',', '.');
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : fb;
  };

  /** Định dạng VND (VD: 350.000đ) */
  Utils.formatVnd = function (amount) {
    return Math.round(Utils.toNumber(amount, 0)).toLocaleString('vi-VN') + 'đ';
  };

  /** Định dạng RMB (VD: ¥128,5) */
  Utils.formatRmb = function (amount) {
    const rounded = Math.round(Utils.toNumber(amount, 0) * 100) / 100;
    return '¥' + rounded.toLocaleString('vi-VN');
  };

  /** Định dạng ngày giờ Việt Nam */
  Utils.formatDateTime = function (ts) {
    if (!ts) return '';
    const d = new Date(ts);
    return (
      d.toLocaleDateString('vi-VN') +
      ' ' +
      d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    );
  };

  Utils.formatDateOnly = function (ts) {
    if (!ts) return '';
    return new Date(ts).toLocaleDateString('vi-VN');
  };

  /**
   * Parse linh hoạt mọi định dạng ngày/timestamp cũ & mới:
   *  - Number (ms hoặc Unix seconds 10 chữ số)
   *  - ISO: "2026-08-15", "2026-08-15T10:30:00Z", "2026/08/15"
   *  - Việt Nam: "15/08/2026", "15-08-2026", "15/08/2026 14:30", "14:30 15/08/2026"
   * Trả về 0 nếu thiếu hoặc sai định dạng (KHÔNG fallback về Date.now() để tránh dồn vào tháng hiện tại).
   */
  Utils.parseFlexibleDate = function (val) {
    if (val === null || val === undefined || val === '') return 0;
    if (val instanceof Date) return Number.isFinite(val.getTime()) ? val.getTime() : 0;
    if (typeof val === 'number') {
      if (!Number.isFinite(val) || val <= 0) return 0;
      return val < 1e11 ? Math.round(val * 1000) : Math.round(val);
    }
    const s = String(val).trim();
    if (!s) return 0;
    // Chuỗi số thuần (timestamp)
    if (/^\d{10,13}$/.test(s)) {
      const n = Number(s);
      return n < 1e11 ? n * 1000 : n;
    }
    // Định dạng YYYY-MM-DD hoặc YYYY/MM/DD (có thể kèm giờ)
    let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return new Date(y, mo - 1, d, Number(m[4] || 12), Number(m[5] || 0), Number(m[6] || 0)).getTime();
      }
    }
    // Định dạng Việt Nam DD/MM/YYYY hoặc DD-MM-YYYY (có thể đứng trước hoặc sau HH:mm)
    m = s.match(/(?:(\d{1,2}):(\d{2})\s+)?(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (m) {
      const d = Number(m[3]), mo = Number(m[4]), y = Number(m[5]);
      const hh = Number(m[1] ?? m[6] ?? 12);
      const mm = Number(m[2] ?? m[7] ?? 0);
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return new Date(y, mo - 1, d, hh, mm, 0).getTime();
      }
    }
    const parsed = Date.parse(s);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  /** Khóa tháng YYYY-MM dùng cho lọc & thống kê (trả về '' nếu timestamp không hợp lệ) */
  Utils.monthKey = function (ts) {
    if (ts === undefined) {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    }
    const ms = Utils.parseFlexibleDate(ts);
    if (!ms) return '';
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  };

  /** Deep clone dữ liệu JSON thuần */
  Utils.clone = function (obj) {
    if (obj === undefined) return undefined;
    return JSON.parse(JSON.stringify(obj));
  };

  /** Chuyển snapshot object của Firebase { key: val } thành mảng có trường id */
  Utils.snapshotToList = function (snapshotVal) {
    if (!snapshotVal) return [];
    if (Array.isArray(snapshotVal)) {
      return snapshotVal
        .map((item, idx) => (item && typeof item === 'object' ? { ...item, id: item.id || String(idx) } : null))
        .filter(Boolean);
    }
    if (typeof snapshotVal !== 'object') return [];
    return Object.entries(snapshotVal)
      .map(([key, val]) => (val && typeof val === 'object' ? { ...val, id: key } : null))
      .filter(Boolean);
  };

  /** Storage adapter an toàn (localStorage/sessionStorage hoặc memory fallback trong Node/private mode) */
  Utils.createMemoryStorage = function () {
    const map = new Map();
    return {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
      clear: () => map.clear()
    };
  };

  Utils.getStorage = function (type) {
    try {
      const target = type === 'session' ? globalThis.sessionStorage : globalThis.localStorage;
      if (!target) throw new Error('no-web-storage');
      const probeKey = '__yz_probe__';
      target.setItem(probeKey, '1');
      target.removeItem(probeKey);
      return target;
    } catch (err) {
      if (type === 'session') {
        Utils._memSession = Utils._memSession || Utils.createMemoryStorage();
        return Utils._memSession;
      }
      Utils._memLocal = Utils._memLocal || Utils.createMemoryStorage();
      return Utils._memLocal;
    }
  };

  /**
   * Hash SHA-256 trả về chuỗi hex 64 ký tự.
   * Hoạt động ở: Browser HTTPS (crypto.subtle), Node.js (node:crypto),
   * và cả trình duyệt HTTP thường (pure-JS fallback).
   */
  Utils.sha256 = async function (text) {
    const str = String(text ?? '');
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
      const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
      return Array.from(new Uint8Array(buf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
    if (typeof require === 'function') {
      try {
        const nodeCrypto = require('crypto');
        return nodeCrypto.createHash('sha256').update(str, 'utf8').digest('hex');
      } catch (e) { /* fallback pure JS */ }
    }
    return sha256PureJs(str);
  };

  /* Pure-JS SHA-256 fallback (phòng trường hợp chạy HTTP không có crypto.subtle) */
  function sha256PureJs(ascii) {
    const rightRotate = (value, amount) => (value >>> amount) | (value << (32 - amount));
    const maxWord = Math.pow(2, 32);
    const words = [];
    const bytes = new TextEncoder().encode(ascii);
    const asciiBitLength = bytes.length * 8;

    const hash = [];
    const k = [];
    let primeCounter = 0;
    const isComposite = {};
    for (let candidate = 2; primeCounter < 64; candidate++) {
      if (!isComposite[candidate]) {
        for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
        hash[primeCounter] = (Math.pow(candidate, 0.5) * maxWord) | 0;
        k[primeCounter++] = (Math.pow(candidate, 1 / 3) * maxWord) | 0;
      }
    }

    const padded = Array.from(bytes);
    padded.push(0x80);
    while ((padded.length % 64) !== 56) padded.push(0);
    for (let i = 0; i < padded.length; i++) {
      words[i >> 2] |= padded[i] << ((3 - (i % 4)) * 8);
    }
    words[words.length] = (asciiBitLength / maxWord) | 0;
    words[words.length] = asciiBitLength;

    for (let j = 0; j < words.length;) {
      const w = words.slice(j, (j += 16));
      const oldHash = hash.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15];
        const w2 = w[i - 2];
        const a = hash[0];
        const e = hash[4];
        const temp1 =
          hash[7] +
          (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
          ((e & hash[5]) ^ (~e & hash[6])) +
          k[i] +
          (w[i] =
            i < 16
              ? w[i]
              : (w[i - 16] +
                  (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                  w[i - 7] +
                  (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
                0);
        const temp2 =
          (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
          ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash.unshift((temp1 + temp2) | 0);
        hash[4] = (hash[4] + temp1) | 0;
        hash.pop();
      }
      for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }

    let result = '';
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j + 1; j--) {
        const b = (hash[i] >> (j * 8)) & 255;
        result += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return result;
  }

  /* ==========================================================================
   * TRÍCH XUẤT LINK MUA HÀNG GỐC TỪ VĂN BẢN CHIA SẺ
   * ========================================================================== */
  const SHOP_DOMAINS = [
    'taobao.com',
    'tmall.com',
    'tb.cn',
    '1688.com',
    'pinduoduo.com',
    'yangkeduo.com',
    'jd.com',
    'weidian.com',
    'goofish.com',
    'xianyu',
    'dewu.com',
    'poizon.com',
    'shopee.vn',
    'lazada.vn',
    'tiktok.com',
    'aliexpress.com',
    'alibaba.com'
  ];

  /** Nhận diện sàn TMĐT từ URL */
  Utils.detectPlatform = function (url) {
    const u = String(url || '').toLowerCase();
    if (!u) return '';
    if (/taobao|tb\.cn/.test(u)) return 'Taobao';
    if (/tmall/.test(u)) return 'Tmall';
    if (/1688\.com/.test(u)) return '1688';
    if (/pinduoduo|yangkeduo/.test(u)) return 'Pinduoduo';
    if (/goofish|xianyu/.test(u)) return 'Xianyu';
    if (/dewu|poizon/.test(u)) return 'Dewu';
    if (/weidian/.test(u)) return 'Weidian';
    if (/jd\.com/.test(u)) return 'JD';
    if (/shopee/.test(u)) return 'Shopee';
    if (/lazada/.test(u)) return 'Lazada';
    if (/tiktok/.test(u)) return 'TikTok';
    if (/alibaba|aliexpress/.test(u)) return 'Alibaba';
    return 'Web';
  };

  /**
   * Trích xuất danh sách link mua hàng từ văn bản dán vào
   * (VD: "【淘宝】7天无理由 https://m.tb.cn/h.abc123?tk=xyz CZ001 「Áo khoác」").
   * Ưu tiên xếp các link sàn TMĐT lên đầu, loại bỏ ký tự rác/chữ Trung dính cuối link.
   * @param {string} text
   * @returns {Array<{ url: string, platform: string, isMarketplace: boolean }>}
   */
  Utils.extractPurchaseLinks = function (text) {
    if (!text) return [];
    const regex = /https?:\/\/[^\s<>"'`，。、「」【】（）()\u4e00-\u9fff]+/gi;
    const rawMatches = String(text).match(regex) || [];
    const seen = new Set();
    const cleaned = [];

    for (const raw of rawMatches) {
      const url = raw.replace(/[.,;:!?)\]}>]+$/, '');
      if (!url || seen.has(url)) continue;
      seen.add(url);
      const isMarketplace = SHOP_DOMAINS.some((d) => url.toLowerCase().includes(d));
      cleaned.push({
        url,
        platform: Utils.detectPlatform(url),
        isMarketplace
      });
    }

    cleaned.sort((a, b) => Number(b.isMarketplace) - Number(a.isMarketplace));
    return cleaned;
  };

  /** Lấy link mua hàng chính (ưu tiên sàn TMĐT), kèm gợi ý tên SP nếu có trong 「...」 */
  Utils.extractPrimaryPurchaseLink = function (text) {
    const links = Utils.extractPurchaseLinks(text);
    const primary = links[0] || null;
    let suggestedName = '';
    if (text) {
      const m = String(text).match(/「([^」]+)」/) || String(text).match(/】\s*([^\n]+?)\s*https?:/);
      if (m && m[1]) suggestedName = m[1].trim().slice(0, 150);
    }
    return {
      url: primary ? primary.url : '',
      platform: primary ? primary.platform : '',
      allLinks: links,
      suggestedName
    };
  };

  /** Chuyển mảng 2 chiều thành chuỗi CSV có BOM UTF-8 (mở tiếng Việt chuẩn trên Excel) */
  Utils.toCsv = function (rows) {
    return (
      '\uFEFF' +
      rows
        .map((row) =>
          row
            .map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`)
            .join(',')
        )
        .join('\n')
    );
  };

  return Utils;
});
