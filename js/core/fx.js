/**
 * ============================================================================
 * YoungZoneShop Core – Dịch vụ Tỷ giá CNY -> VND sát thanh toán Taobao
 * - Lấy tỷ giá CNY/VND thời gian thực từ nhiều nguồn công khai miễn phí (fallback).
 * - Tính tỷ giá thanh toán thực tế trên Taobao = baseRate * (1 + fee%/100) + feeFixed.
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
  root.YZCore.FxService = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, Utils) {
  'use strict';

  const FxService = {};

  /**
   * Tính tỷ giá thanh toán thực tế trên Taobao từ tỷ giá gốc + phí chênh lệch.
   * @param {number} baseRate Tỷ giá thị trường CNY -> VND
   * @param {number} [taobaoFeePercent=3] % phí thanh toán sàn/Alipay
   * @param {number} [taobaoFeeFixed=0] Số VND cộng thêm cố định trên 1 RMB
   * @returns {number} Tỷ giá thanh toán Taobao (làm tròn nguyên đồng)
   */
  FxService.computeTaobaoRate = function (baseRate, taobaoFeePercent, taobaoFeeFixed) {
    const base = Utils.toNumber(baseRate, 0);
    if (base <= 0) return 0;
    const pct = Utils.toNumber(taobaoFeePercent, 0);
    const fixed = Utils.toNumber(taobaoFeeFixed, 0);
    return Math.round(base * (1 + pct / 100) + fixed);
  };

  /**
   * Gọi lần lượt các API tỷ giá miễn phí để lấy tỷ giá CNY -> VND thực tế.
   * @param {object} [options] { fetchImpl, timeoutMs }
   * @returns {Promise<{ baseRate: number, source: string, fetchedAt: number }>}
   */
  FxService.fetchLiveCnyVnd = async function (options) {
    const opts = options || {};
    const fetchFn = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!fetchFn) throw new Error('Môi trường không hỗ trợ fetch() để cập nhật tỷ giá.');
    const timeoutMs = opts.timeoutMs || 6000;
    const errors = [];

    for (const ep of CONFIG.FX_ENDPOINTS) {
      let timer;
      try {
        const res = await Promise.race([
          fetchFn(ep.url, { method: 'GET', cache: 'no-store' }),
          new Promise((_, rej) => {
            timer = setTimeout(() => rej(new Error('timeout')), timeoutMs);
          })
        ]);
        clearTimeout(timer);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const rawRate = Utils.toNumber(ep.parse(json), 0);
        // Kiểm tra ngưỡng hợp lý cho tỷ giá 1 CNY -> VND (2.000đ – 6.000đ)
        if (rawRate >= 2000 && rawRate <= 6000) {
          return {
            baseRate: Math.round(rawRate),
            source: ep.name,
            fetchedAt: Date.now()
          };
        }
        throw new Error(`Tỷ giá ngoài ngưỡng hợp lý (${rawRate})`);
      } catch (err) {
        clearTimeout(timer);
        errors.push(`${ep.name}: ${err.message}`);
      }
    }

    throw new Error('Không lấy được tỷ giá CNY/VND tự động (' + errors.join('; ') + ')');
  };

  return FxService;
});
