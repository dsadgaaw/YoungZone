/**
 * ============================================================================
 * YoungZoneShop Core – Lớp Firebase Realtime Database (SDK + REST Fallback)
 * - Database: web-ban-hang-4fd4e-default-rtdb.asia-southeast1.firebasedatabase.app
 * - Tự động chuyển sang REST API nếu Firebase SDK lỗi hoặc timeout.
 * - Bắt rõ lỗi phân quyền HTTP 401 (và 403 / PERMISSION_DENIED).
 * - Quản lý các nhánh: orders, inventory, posted_items, categories, vouchers, logs, settings.
 * - Hỗ trợ cache cục bộ & chế độ in-memory cho kiểm thử độc lập.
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
  root.YZCore.FirebaseDB = api.FirebaseDB;
  root.YZCore.FirebasePermissionError = api.FirebasePermissionError;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (CONFIG, Utils) {
  'use strict';

  /** Lỗi phân quyền chuẩn hóa khi Firebase trả HTTP 401 / 403 / PERMISSION_DENIED */
  class FirebasePermissionError extends Error {
    constructor(path, status, originalError) {
      const code = status || 401;
      const target = path ? `/${path}` : '/';
      super(
        `HTTP ${code} – Firebase Realtime Database từ chối quyền truy cập tại "${target}". ` +
          'Vui lòng kiểm tra Firebase Console → Realtime Database → Rules (.read / .write).'
      );
      this.name = 'FirebasePermissionError';
      this.code = `HTTP_${code}`;
      this.status = code;
      this.path = path || '';
      this.originalError = originalError || null;
    }
  }

  function withTimeout(promise, ms, label) {
    let timer;
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label || `Timeout sau ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
  }

  function isPermissionError(err) {
    if (!err) return false;
    if (err instanceof FirebasePermissionError) return true;
    const text = String(err.code || '') + ' ' + String(err.message || '');
    return /PERMISSION_DENIED|permission_denied|401|403|unauthorized/i.test(text);
  }

  function splitPath(path) {
    return String(path || '')
      .split('/')
      .filter(Boolean);
  }

  function getAtPath(rootObj, parts) {
    let cur = rootObj;
    for (const part of parts) {
      if (cur === null || cur === undefined || typeof cur !== 'object') return null;
      cur = cur[part];
    }
    return cur === undefined ? null : cur;
  }

  function setAtPath(rootObj, parts, value) {
    if (!parts.length) return value === undefined ? null : value;
    const clone = rootObj && typeof rootObj === 'object' ? { ...rootObj } : {};
    const [head, ...rest] = parts;
    const next = setAtPath(clone[head], rest, value);
    if (next === null || next === undefined) {
      delete clone[head];
    } else {
      clone[head] = next;
    }
    return Object.keys(clone).length ? clone : null;
  }

  class FirebaseDB {
    /**
     * @param {object} [options]
     * @param {string} [options.databaseURL] URL Firebase tùy chỉnh
     * @param {boolean} [options.inMemory] Chạy hoàn toàn trên RAM (dùng cho unit test)
     * @param {function} [options.fetchImpl] Custom fetch (dùng cho test REST/401)
     * @param {object} [options.firebaseSdk] Custom Firebase SDK object (tùy chọn)
     * @param {function} [options.onStatusChange] Callback khi trạng thái kết nối đổi
     * @param {function} [options.onPermissionError] Callback khi gặp HTTP 401/403
     */
    constructor(options) {
      const opts = options || {};
      this.inMemory = Boolean(opts.inMemory);
      this.fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
      this.firebaseSdk = opts.firebaseSdk !== undefined ? opts.firebaseSdk : (typeof globalThis.firebase !== 'undefined' ? globalThis.firebase : null);
      this.storage = Utils.getStorage('local');

      this.mode = this.inMemory ? 'memory' : 'connecting'; // connecting | sdk | rest | offline | memory
      this.baseUrl = opts.databaseURL ? opts.databaseURL.replace(/\/$/, '') : null;
      this.permissionError = null;
      this.cache = {};
      this.subscribers = {}; // node -> { callback, opts, unsub }
      this._sdkDb = null;
      this._cacheTimers = {};
      this._statusListeners = new Set();
      this._permListeners = new Set();

      if (typeof opts.onStatusChange === 'function') this._statusListeners.add(opts.onStatusChange);
      if (typeof opts.onPermissionError === 'function') this._permListeners.add(opts.onPermissionError);
    }

    onStatusChange(fn) {
      this._statusListeners.add(fn);
      return () => this._statusListeners.delete(fn);
    }

    onPermissionError(fn) {
      this._permListeners.add(fn);
      return () => this._permListeners.delete(fn);
    }

    _emitStatus(extra) {
      const payload = {
        mode: this.mode,
        baseUrl: this.baseUrl,
        permissionError: this.permissionError,
        ...(extra || {})
      };
      this._statusListeners.forEach((fn) => {
        try { fn(payload); } catch (e) { console.error('[FirebaseDB] status listener error:', e); }
      });
    }

    _recordPermissionError(err) {
      this.permissionError = err;
      this._permListeners.forEach((fn) => {
        try { fn(err); } catch (e) { console.error('[FirebaseDB] permission listener error:', e); }
      });
      this._emitStatus({ error: err });
    }

    /* ---------------- Cache cục bộ ---------------- */
    loadCache() {
      if (this.inMemory) return;
      for (const node of CONFIG.NODES) {
        try {
          const raw = this.storage.getItem('yz_cache_' + node);
          if (raw !== null) this.cache[node] = JSON.parse(raw);
        } catch (e) { /* bỏ qua cache hỏng */ }
      }
    }

    _persistCache(node) {
      if (this.inMemory) return;
      clearTimeout(this._cacheTimers[node]);
      this._cacheTimers[node] = setTimeout(() => {
        try {
          this.storage.setItem('yz_cache_' + node, JSON.stringify(this.cache[node] ?? null));
        } catch (e) { /* bỏ qua quota exceeded */ }
      }, 250);
    }

    _notifyNode(node) {
      this._persistCache(node);
      const sub = this.subscribers[node];
      if (sub && typeof sub.callback === 'function') {
        sub.callback(this.cache[node] ?? null);
      }
    }

    /* ---------------- Dò host kết nối ---------------- */
    async probeHost() {
      let savedUrl = this.storage.getItem('yz_db_url');
      // Tự động xóa URL cũ nếu máy người dùng còn cache domain database cũ
      if (savedUrl && savedUrl.includes('banhangonl-f83b4')) {
        this.storage.removeItem('yz_db_url');
        savedUrl = null;
      }
      const customUrl = this.baseUrl || savedUrl;
      const candidates = customUrl
        ? [customUrl, ...CONFIG.FIREBASE_HOST_CANDIDATES.filter((h) => h !== customUrl)]
        : CONFIG.FIREBASE_HOST_CANDIDATES;

      if (!this.fetchImpl) {
        return { host: candidates[0], ok: false, offline: true };
      }

      for (const candidate of candidates) {
        const host = candidate.replace(/\/$/, '');
        try {
          const res = await withTimeout(
            this.fetchImpl(`${host}/.json?shallow=true`, { cache: 'no-store' }),
            5000,
            'probe-timeout'
          );
          if (res.ok) return { host, ok: true };
          if (res.status === 401 || res.status === 403) {
            return { host, ok: false, status: res.status };
          }
          // Firebase đôi khi trả 404 kèm URL region thật trong body
          const bodyText = await res.text().catch(() => '');
          const match = bodyText.match(/https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.firebasedatabase\.app/i);
          if (match) return { host: match[0], ok: true, redirected: true };
        } catch (e) {
          // Thử host tiếp theo
        }
      }
      return { host: candidates[0], ok: false, offline: true };
    }

    /* ---------------- Khởi tạo kết nối ---------------- */
    async init() {
      if (this.inMemory) {
        this.mode = 'memory';
        this._emitStatus();
        Object.keys(this.subscribers).forEach((node) => this._notifyNode(node));
        return this;
      }

      this.loadCache();
      this.mode = 'connecting';
      this._emitStatus();

      const probe = await this.probeHost();
      this.baseUrl = probe.host.replace(/\/$/, '');

      if (probe.offline) {
        this.mode = 'offline';
        this._emitStatus({ message: 'Không kết nối được Firebase – đang dùng dữ liệu cache cục bộ.' });
        return this;
      }

      // Thử kết nối bằng Firebase SDK trước
      let sdkConnected = false;
      if (this.firebaseSdk && typeof this.firebaseSdk.initializeApp === 'function') {
        try {
          const app =
            this.firebaseSdk.apps && this.firebaseSdk.apps.length
              ? this.firebaseSdk.app()
              : this.firebaseSdk.initializeApp({ databaseURL: this.baseUrl });
          const db = app.database();
          sdkConnected = await withTimeout(
            new Promise((resolve) => {
              const infoRef = db.ref('.info/connected');
              const handler = (snap) => {
                if (snap.val() === true) {
                  infoRef.off('value', handler);
                  resolve(true);
                }
              };
              infoRef.on('value', handler);
            }),
            CONFIG.SDK_CONNECT_TIMEOUT_MS,
            'sdk-connect-timeout'
          ).catch(() => false);

          if (sdkConnected) {
            this._sdkDb = db;
          } else {
            try { db.goOffline(); } catch (e) {}
          }
        } catch (err) {
          sdkConnected = false;
        }
      }

      // Nếu SDK thất bại → tự động chuyển sang REST API fallback
      this.mode = sdkConnected ? 'sdk' : 'rest';
      this._emitStatus();

      // Gắn listener cho tất cả các node đã đăng ký
      Object.keys(this.subscribers).forEach((node) => this._attachNode(node));
      return this;
    }

    setCustomDatabaseUrl(url) {
      const clean = String(url || '').trim().replace(/\/$/, '');
      if (clean) {
        this.storage.setItem('yz_db_url', clean);
        this.baseUrl = clean;
      } else {
        this.storage.removeItem('yz_db_url');
        this.baseUrl = null;
      }
    }

    /* ---------------- Đăng ký lắng nghe nhánh dữ liệu ---------------- */
    subscribe(node, callback, opts) {
      this.unsubscribe(node);
      this.subscribers[node] = { callback, opts: opts || {}, unsub: null };
      if (this.cache[node] !== undefined) {
        callback(this.cache[node]);
      }
      if (this.mode !== 'connecting') {
        this._attachNode(node);
      }
      return () => this.unsubscribe(node);
    }

    unsubscribe(node) {
      const sub = this.subscribers[node];
      if (sub && sub.unsub) {
        try { sub.unsub(); } catch (e) {}
      }
      delete this.subscribers[node];
    }

    destroy() {
      Object.keys(this.subscribers).forEach((node) => this.unsubscribe(node));
      Object.values(this._cacheTimers).forEach((t) => clearTimeout(t));
    }

    _attachNode(node) {
      const sub = this.subscribers[node];
      if (!sub) return;
      if (sub.unsub) {
        try { sub.unsub(); } catch (e) {}
        sub.unsub = null;
      }
      if (this.mode === 'sdk') {
        this._attachSdk(node);
      } else if (this.mode === 'rest') {
        this._attachRest(node);
      } else if (this.mode === 'memory') {
        this._notifyNode(node);
      }
    }

    _attachSdk(node) {
      const sub = this.subscribers[node];
      let ref = this._sdkDb.ref(node);
      if (sub.opts.limitLast) {
        ref = ref.orderByKey().limitToLast(sub.opts.limitLast);
      }
      const onValue = (snap) => {
        this.cache[node] = snap.val();
        this._notifyNode(node);
      };
      const onError = (err) => {
        if (isPermissionError(err)) {
          this._recordPermissionError(new FirebasePermissionError(node, 401, err));
          return;
        }
        // SDK gặp lỗi mạng/kết nối → tự chuyển node này sang REST fallback
        this.mode = 'rest';
        this._emitStatus({ reason: 'sdk-listener-error', error: err });
        this._attachRest(node);
      };
      ref.on('value', onValue, onError);
      sub.unsub = () => ref.off('value', onValue);
    }

    _restUrl(path, query) {
      const cleanPath = String(path || '').replace(/^\/+/, '');
      return `${this.baseUrl}/${cleanPath}.json${query || ''}`;
    }

    _attachRest(node) {
      const sub = this.subscribers[node];
      const query = sub.opts.limitLast
        ? `?orderBy=%22$key%22&limitToLast=${sub.opts.limitLast}`
        : '';
      let eventSource = null;
      let pollTimer = null;
      let stopped = false;

      const startPolling = () => {
        if (pollTimer || stopped) return;
        const tick = async () => {
          try {
            this.cache[node] = await this._restGet(node, query);
            this._notifyNode(node);
          } catch (err) {
            if (err instanceof FirebasePermissionError) {
              this._recordPermissionError(err);
              clearInterval(pollTimer);
              pollTimer = null;
            }
          }
        };
        tick();
        pollTimer = setInterval(tick, CONFIG.REST_POLL_INTERVAL_MS);
      };

      // Dùng Server-Sent Events (Firebase REST Streaming) nếu môi trường hỗ trợ
      if (typeof globalThis.EventSource === 'function') {
        try {
          eventSource = new globalThis.EventSource(this._restUrl(node, query));
          const handleStream = (ev, isPatch) => {
            try {
              const payload = JSON.parse(ev.data);
              const parts = splitPath(payload.path);
              if (isPatch) {
                let current = this.cache[node];
                Object.entries(payload.data || {}).forEach(([k, v]) => {
                  current = setAtPath(current, [...parts, ...splitPath(k)], v);
                });
                this.cache[node] = current;
              } else {
                this.cache[node] = setAtPath(this.cache[node], parts, payload.data);
              }
              this._notifyNode(node);
            } catch (e) { /* bỏ qua frame lỗi */ }
          };

          eventSource.addEventListener('put', (ev) => handleStream(ev, false));
          eventSource.addEventListener('patch', (ev) => handleStream(ev, true));
          eventSource.addEventListener('cancel', () => {
            this._recordPermissionError(new FirebasePermissionError(node, 401));
            eventSource.close();
          });
          eventSource.onerror = async () => {
            if (eventSource && eventSource.readyState === globalThis.EventSource.CLOSED) {
              try {
                await this._restGet(node, query);
                startPolling();
              } catch (err) {
                if (err instanceof FirebasePermissionError) {
                  this._recordPermissionError(err);
                } else {
                  startPolling();
                }
              }
            }
          };
        } catch (e) {
          startPolling();
        }
      } else {
        startPolling();
      }

      sub.unsub = () => {
        stopped = true;
        if (eventSource) eventSource.close();
        if (pollTimer) clearInterval(pollTimer);
      };
    }

    /* ---------------- Các phép đọc/ghi REST chuẩn ---------------- */
    async _restGet(path, query) {
      if (!this.fetchImpl) throw new Error('Môi trường không hỗ trợ fetch()');
      const res = await withTimeout(
        this.fetchImpl(this._restUrl(path, query), { method: 'GET', cache: 'no-store' }),
        CONFIG.REQUEST_TIMEOUT_MS,
        `Hết thời gian đọc "${path}"`
      );
      if (res.status === 401 || res.status === 403) {
        throw new FirebasePermissionError(path, res.status);
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`REST GET /${path} lỗi HTTP ${res.status}: ${text}`);
      }
      return res.json();
    }

    async _restWrite(method, path, body) {
      if (!this.fetchImpl) throw new Error('Môi trường không hỗ trợ fetch()');
      const res = await withTimeout(
        this.fetchImpl(this._restUrl(path), {
          method,
          headers: { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body)
        }),
        CONFIG.REQUEST_TIMEOUT_MS,
        `Hết thời gian ghi "${path}"`
      );
      if (res.status === 401 || res.status === 403) {
        throw new FirebasePermissionError(path, res.status);
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`REST ${method} /${path} lỗi HTTP ${res.status}: ${text}`);
      }
      return true;
    }

    _applyLocal(path, value, isPatch) {
      const parts = splitPath(path);
      if (!parts.length) return;
      const [node, ...subParts] = parts;
      if (isPatch) {
        let current = this.cache[node];
        Object.entries(value || {}).forEach(([k, v]) => {
          current = setAtPath(current, [...subParts, ...splitPath(k)], v);
        });
        this.cache[node] = current;
      } else {
        this.cache[node] = setAtPath(this.cache[node], subParts, value);
      }
      this._notifyNode(node);
    }

    /* ---------------- Public CRUD API (async/await) ---------------- */
    async get(path) {
      const cleanPath = String(path || '').replace(/^\/+/, '');
      if (this.inMemory) {
        const [node, ...rest] = splitPath(cleanPath);
        return Utils.clone(getAtPath(this.cache[node], rest));
      }
      if (this.mode === 'sdk' && this._sdkDb) {
        try {
          const snap = await withTimeout(
            this._sdkDb.ref(cleanPath).get(),
            CONFIG.REQUEST_TIMEOUT_MS,
            'sdk-get-timeout'
          );
          return snap.val();
        } catch (err) {
          if (isPermissionError(err)) {
            const pErr = new FirebasePermissionError(cleanPath, 401, err);
            this._recordPermissionError(pErr);
            throw pErr;
          }
          // Fallback sang REST GET
          this.mode = 'rest';
          this._emitStatus({ reason: 'sdk-get-fallback' });
        }
      }
      if (this.mode === 'offline') {
        const [node, ...rest] = splitPath(cleanPath);
        return Utils.clone(getAtPath(this.cache[node], rest));
      }
      try {
        return await this._restGet(cleanPath);
      } catch (err) {
        if (err instanceof FirebasePermissionError) this._recordPermissionError(err);
        throw err;
      }
    }

    async _write(operation, path, value) {
      const cleanPath = String(path || '').replace(/^\/+/, '');
      const cleanValue = value === undefined ? null : Utils.clone(value);

      if (this.inMemory) {
        if (operation === 'remove') this._applyLocal(cleanPath, null, false);
        else this._applyLocal(cleanPath, cleanValue, operation === 'update');
        return true;
      }

      if (this.mode === 'sdk' && this._sdkDb) {
        try {
          const ref = this._sdkDb.ref(cleanPath);
          const task =
            operation === 'set'
              ? ref.set(cleanValue)
              : operation === 'update'
              ? ref.update(cleanValue)
              : ref.remove();
          await withTimeout(task, CONFIG.REQUEST_TIMEOUT_MS, 'sdk-write-timeout');
          return true;
        } catch (err) {
          if (isPermissionError(err)) {
            const pErr = new FirebasePermissionError(cleanPath, 401, err);
            this._recordPermissionError(pErr);
            throw pErr;
          }
          // SDK ghi lỗi → chuyển sang REST fallback ngay lập tức
          this.mode = 'rest';
          this._emitStatus({ reason: 'sdk-write-fallback' });
        }
      }

      if (this.mode === 'offline') {
        throw new Error('Đang ở chế độ offline – không thể ghi dữ liệu lên Firebase.');
      }

      const method = operation === 'set' ? 'PUT' : operation === 'update' ? 'PATCH' : 'DELETE';
      try {
        await this._restWrite(method, cleanPath, operation === 'remove' ? undefined : cleanValue);
      } catch (err) {
        if (err instanceof FirebasePermissionError) this._recordPermissionError(err);
        throw err;
      }

      // Cập nhật cache cục bộ ngay sau khi REST ghi thành công
      if (operation === 'remove') this._applyLocal(cleanPath, null, false);
      else this._applyLocal(cleanPath, cleanValue, operation === 'update');
      return true;
    }

    async set(path, value) {
      return this._write('set', path, value);
    }

    async update(path, partialObj) {
      return this._write('update', path, partialObj);
    }

    async remove(path) {
      return this._write('remove', path, null);
    }
  }

  return { FirebaseDB, FirebasePermissionError };
});
