/**
 * ============================================================================
 * YoungZoneShop Core – Quản lý Đăng nhập & Phiên làm việc (AuthService)
 * - Xác thực bằng SHA-256(salt + password).
 * - Duy trì trạng thái đăng nhập ổn định khi tải lại trang (localStorage / sessionStorage).
 * - Hỗ trợ đồng bộ danh sách tài khoản tùy chỉnh tại nhánh `settings/auth`.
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
  root.YZCore.AuthService = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, Utils) {
  'use strict';

  class AuthService {
    /**
     * @param {object} deps { db, getSettings, onLog }
     */
    constructor(deps) {
      this.db = deps.db;
      this.getSettings = deps.getSettings || (() => ({}));
      this.onLog = deps.onLog || (async () => {});
      this.localStore = Utils.getStorage('local');
      this.sessionStore = Utils.getStorage('session');
      this.currentUser = null;
      this._listeners = new Set();
    }

    onChange(fn) {
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    }

    _emit() {
      const snapshot = this.getCurrentUser();
      this._listeners.forEach((fn) => {
        try { fn(snapshot); } catch (e) { console.error('[AuthService] listener error:', e); }
      });
    }

    /** Gộp danh sách tài khoản mặc định + tài khoản tùy chỉnh lưu trong Firebase settings/auth */
    getUsersMap() {
      const settings = this.getSettings() || {};
      return {
        ...CONFIG.DEFAULT_USERS,
        ...(settings.auth && typeof settings.auth === 'object' ? settings.auth : {})
      };
    }

    /** Khôi phục phiên đăng nhập ổn định khi tải lại trang */
    restoreSession() {
      const raw =
        this.localStore.getItem(CONFIG.SESSION_STORAGE_KEY) ||
        this.sessionStore.getItem(CONFIG.SESSION_STORAGE_KEY);
      if (!raw) {
        this.currentUser = null;
        return null;
      }
      try {
        const session = JSON.parse(raw);
        if (!session || !session.username) {
          this.clearSessionStorage();
          return null;
        }
        if (session.expiresAt && session.expiresAt < Date.now()) {
          this.clearSessionStorage();
          this.currentUser = null;
          return null;
        }
        this.currentUser = session;
        this._emit();
        return this.getCurrentUser();
      } catch (err) {
        this.clearSessionStorage();
        this.currentUser = null;
        return null;
      }
    }

    clearSessionStorage() {
      this.localStore.removeItem(CONFIG.SESSION_STORAGE_KEY);
      this.sessionStore.removeItem(CONFIG.SESSION_STORAGE_KEY);
    }

    isAuthenticated() {
      return Boolean(this.currentUser && this.currentUser.username);
    }

    getCurrentUser() {
      return this.currentUser ? { ...this.currentUser } : null;
    }

    getLastUsername() {
      return this.localStore.getItem(CONFIG.LAST_USER_KEY) || '';
    }

    /**
     * Đăng nhập.
     * @param {string} username
     * @param {string} password
     * @param {boolean} [rememberMe=true] Giữ phiên qua localStorage (30 ngày) hay chỉ sessionStorage
     * @returns {Promise<{ ok: boolean, user?: object, error?: string }>}
     */
    async login(username, password, rememberMe) {
      const remember = rememberMe !== false;
      const uname = String(username || '').trim().toLowerCase();
      const pass = String(password || '');
      if (!uname || !pass) {
        return { ok: false, error: 'Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.' };
      }

      const users = this.getUsersMap();
      const account = users[uname];
      const inputHash = await Utils.sha256(CONFIG.AUTH_SALT + pass);

      if (!account || account.hash !== inputHash) {
        return { ok: false, error: 'Sai tên đăng nhập hoặc mật khẩu.' };
      }

      const session = {
        username: uname,
        name: account.name || uname,
        role: account.role || 'ADMIN',
        loggedInAt: Date.now(),
        expiresAt: Date.now() + CONFIG.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
        remember
      };

      this.clearSessionStorage();
      const targetStore = remember ? this.localStore : this.sessionStore;
      targetStore.setItem(CONFIG.SESSION_STORAGE_KEY, JSON.stringify(session));
      this.localStore.setItem(CONFIG.LAST_USER_KEY, uname);

      this.currentUser = session;
      this._emit();

      await this.onLog({
        action: 'login',
        entity: 'auth',
        ref: uname,
        detail: `Đăng nhập hệ thống (${session.name})`
      });

      return { ok: true, user: this.getCurrentUser() };
    }

    /** Đăng xuất và xóa phiên */
    async logout() {
      const prev = this.getCurrentUser();
      this.clearSessionStorage();
      this.currentUser = null;
      this._emit();
      if (prev) {
        await this.onLog({
          action: 'logout',
          entity: 'auth',
          ref: prev.username,
          detail: `Đăng xuất (${prev.name})`
        });
      }
      return { ok: true };
    }

    /** Tạo mới hoặc đổi mật khẩu tài khoản (lưu lên settings/auth/{username}) */
    async upsertAccount({ username, name, password, role }) {
      const uname = String(username || '').trim().toLowerCase();
      if (!/^[a-z0-9_.-]{2,30}$/.test(uname)) {
        throw new Error('Tên đăng nhập chỉ gồm chữ thường a-z, số 0-9, _ . - (2–30 ký tự).');
      }
      if (!password || String(password).length < 6) {
        throw new Error('Mật khẩu phải có ít nhất 6 ký tự.');
      }
      const hash = await Utils.sha256(CONFIG.AUTH_SALT + String(password));
      const record = {
        name: String(name || uname).trim(),
        role: role || 'ADMIN',
        hash,
        updatedAt: Date.now()
      };
      await this.db.set(`${CONFIG.DB_NODES.sidebarConfig}/yz_settings/auth/${uname}`, record);
      await this.onLog({
        action: 'update',
        entity: 'auth',
        ref: uname,
        detail: `Cập nhật tài khoản @${uname} (${record.name})`
      });
      return { username: uname, name: record.name, role: record.role };
    }
  }

  return AuthService;
});
