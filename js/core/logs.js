/**
 * ============================================================================
 * YoungZoneShop Core – Nhật ký hệ thống (LogService)
 * Tự động ghi nhận mọi thao tác tạo/sửa/xóa đơn hàng, biến động số dư tài khoản,
 * nhập/xuất kho, voucher, danh mục, cài đặt, đăng nhập.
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
  root.YZCore.LogService = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, Utils) {
  'use strict';

  class LogService {
    /**
     * @param {object} deps { db, getState, getCurrentUser }
     */
    constructor(deps) {
      this.db = deps.db;
      this.getState = deps.getState;
      this.getCurrentUser = deps.getCurrentUser || (() => null);
    }

    /**
     * Ghi 1 bản ghi nhật ký vào nhánh `logs/{id}`.
     * @param {object} entry
     * @param {string} entry.action create | update | delete | status | balance | restock | adjust | login | logout
     * @param {string} entry.entity order | balance | inventory | posted_item | voucher | category | settings | auth
     * @param {string} [entry.ref] Mã đơn / tên đối tượng tham chiếu
     * @param {string} entry.detail Mô tả chi tiết
     * @param {number} [entry.balanceBefore] Số dư trước thao tác
     * @param {number} [entry.balanceAfter] Số dư sau thao tác
     * @param {object} [entry.meta] Dữ liệu bổ sung (tùy chọn)
     */
    async write(entry) {
      const user = this.getCurrentUser();
      const id = 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const record = {
        id,
        ts: Date.now(),
        user: user ? user.name : 'system',
        username: user ? user.username : 'system',
        action: entry.action || 'info',
        entity: entry.entity || 'system',
        ref: entry.ref || '',
        detail: entry.detail || ''
      };

      if (entry.balanceBefore !== undefined && entry.balanceAfter !== undefined) {
        record.balanceBefore = Math.round(Utils.toNumber(entry.balanceBefore, 0));
        record.balanceAfter = Math.round(Utils.toNumber(entry.balanceAfter, 0));
        record.balanceDelta = record.balanceAfter - record.balanceBefore;
      }

      if (entry.meta !== undefined) {
        record.meta = entry.meta;
      }

      await this.db.set(`${CONFIG.DB_NODES.logs}/${id}`, record);
      return record;
    }

    /**
     * Ghi riêng 1 bản ghi biến động số dư nếu số dư thay đổi.
     */
    async writeBalanceChange({ ref, detail, balanceBefore, balanceAfter, action }) {
      const before = Math.round(Utils.toNumber(balanceBefore, 0));
      const after = Math.round(Utils.toNumber(balanceAfter, 0));
      if (before === after) return null;
      return this.write({
        action: action || 'balance',
        entity: 'balance',
        ref: ref || '',
        detail: detail || `Biến động số dư ${after > before ? '+' : ''}${Utils.formatVnd(after - before)}`,
        balanceBefore: before,
        balanceAfter: after
      });
    }

    /**
     * Lọc danh sách nhật ký hiện có trong state.
     * @param {object} [filter] { entity, action, search, fromTs, toTs, limit }
     */
    list(filter) {
      const f = filter || {};
      const q = String(f.search || '').trim().toLowerCase();
      let rows = (this.getState().logs || []).slice();

      if (f.entity) rows = rows.filter((l) => l.entity === f.entity);
      if (f.action) rows = rows.filter((l) => l.action === f.action);
      if (f.fromTs) rows = rows.filter((l) => (l.ts || 0) >= f.fromTs);
      if (f.toTs) rows = rows.filter((l) => (l.ts || 0) <= f.toTs);
      if (q) {
        rows = rows.filter((l) =>
          [l.detail, l.ref, l.user, l.action, l.entity].join(' ').toLowerCase().includes(q)
        );
      }
      if (f.limit && f.limit > 0) {
        rows = rows.slice(0, f.limit);
      }
      return rows;
    }

    /** Xuất nhật ký ra chuỗi CSV chuẩn UTF-8 BOM */
    exportCsv(filter) {
      const rows = this.list(filter);
      const header = ['Thời gian', 'Người thao tác', 'Nhóm', 'Hành động', 'Tham chiếu', 'Chi tiết', 'Số dư trước', 'Số dư sau', 'Chênh lệch'];
      const body = rows.map((l) => [
        Utils.formatDateTime(l.ts),
        l.user || '',
        l.entity || '',
        l.action || '',
        l.ref || '',
        l.detail || '',
        l.balanceBefore ?? '',
        l.balanceAfter ?? '',
        l.balanceDelta ?? ''
      ]);
      return Utils.toCsv([header, ...body]);
    }
  }

  return LogService;
});
