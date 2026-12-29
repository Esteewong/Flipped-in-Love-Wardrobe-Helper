/**
 * FiL Wardrobe Helper - Safe Wardrobe API Wrapper
 *
 * - Read-only scoring requires ZERO extra server calls once wardrobe is loaded.
 * - Add/Remove only runs on explicit user click, respects Read-Only Mode, and throttles
 *   requests to avoid ever hitting rate limits.
 */
(function (global) {
  'use strict';

  const FIL = (global.__FIL_HELPER__ = global.__FIL_HELPER__ || {});

  const API_BASE = 'https://api.flippedinlove.app';
  const SETTINGS_KEY = 'fil_helper_settings_v1';
  const CLEARED_KEY = 'fil_helper_cleared_stages_v1';

  const DEFAULT_SETTINGS = {
    readOnly: false, // Mode B default (v1 site): allow single-click add/remove; user can toggle ON anytime
    scanFilter: 'all', // 'all' | 'fw' | 'dating'
    collapsed: true, // Start cleanly as compact AssistiveTouch edge button so nothing is blocked
    focusUncleared: false, // When true, dating scan & badges focus only on stages NOT yet 3-starred
    floatSide: 'right', // 'left' | 'right'
    floatTopPct: 72 // 8..88 (% of viewport height)
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) return Object.assign({}, DEFAULT_SETTINGS, JSON.parse(raw));
    } catch (_) {}
    return Object.assign({}, DEFAULT_SETTINGS);
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (_) {}
  }

  function loadStageProgressOverrides() {
    try {
      const raw = localStorage.getItem(CLEARED_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && !Array.isArray(parsed) && Number(parsed.version) >= 2) {
          const manualCleared = Array.isArray(parsed.manualClearedIds) ? parsed.manualClearedIds : [];
          const manualUncleared = Array.isArray(parsed.manualUnclearedIds) ? parsed.manualUnclearedIds : [];
          return {
            manualClearedIds: new Set(manualCleared.map(Number).filter((n) => !Number.isNaN(n))),
            manualUnclearedIds: new Set(manualUncleared.map(Number).filter((n) => !Number.isNaN(n)))
          };
        }
        const ids = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.clearedIds) ? parsed.clearedIds : [];
        return {
          manualClearedIds: new Set(ids.map(Number).filter((n) => !Number.isNaN(n))),
          manualUnclearedIds: new Set()
        };
      }
    } catch (_) {}
    return {
      manualClearedIds: new Set(),
      manualUnclearedIds: new Set()
    };
  }

  function saveStageProgressOverrides(manualClearedSet, manualUnclearedSet, effectiveClearedSet) {
    try {
      const toSorted = (s) => Array.from(s || []).map(Number).sort((a, b) => a - b);
      const payload = {
        version: 2,
        updatedAt: new Date().toISOString(),
        manualClearedIds: toSorted(manualClearedSet),
        manualUnclearedIds: toSorted(manualUnclearedSet),
        clearedIds: toSorted(effectiveClearedSet)
      };
      localStorage.setItem(CLEARED_KEY, JSON.stringify(payload));
    } catch (_) {}
  }

  function loadClearedStages() {
    return loadStageProgressOverrides().manualClearedIds;
  }

  function saveClearedStages(clearedSet) {
    saveStageProgressOverrides(clearedSet, new Set(), clearedSet);
  }

  function buildProgressExportJson(clearedSet, settings, manualClearedSet, manualUnclearedSet) {
    const toSorted = (s) => Array.from(s || []).map(Number).sort((a, b) => a - b);
    const payload = {
      app: 'FiL-Pengran-Helper',
      version: 2,
      exportedAt: new Date().toISOString(),
      focusUncleared: !!(settings && settings.focusUncleared),
      clearedCount: clearedSet.size,
      clearedIds: toSorted(clearedSet)
    };
    if (manualClearedSet && manualUnclearedSet) {
      payload.manualClearedIds = toSorted(manualClearedSet);
      payload.manualUnclearedIds = toSorted(manualUnclearedSet);
    }
    return JSON.stringify(payload, null, 2);
  }

  const _t = (zh, en, vn) => (FIL.I18n ? FIL.I18n.t(zh, en, vn) : en);

  function parseProgressImportJson(text) {
    const parsed = JSON.parse(text);
    const ids = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.clearedIds)
      ? parsed.clearedIds
      : null;
    if (!ids) {
      throw new Error(
        _t(
          '文件格式不正确：找不到 clearedIds 列表',
          'Invalid JSON format: clearedIds list not found',
          'Định dạng JSON không hợp lệ: không tìm thấy danh sách clearedIds'
        )
      );
    }
    const hasOverrides =
      parsed &&
      !Array.isArray(parsed) &&
      Array.isArray(parsed.manualClearedIds) &&
      Array.isArray(parsed.manualUnclearedIds);
    return {
      clearedIds: new Set(ids.map(Number).filter((n) => !Number.isNaN(n))),
      manualClearedIds: hasOverrides
        ? new Set(parsed.manualClearedIds.map(Number).filter((n) => !Number.isNaN(n)))
        : null,
      manualUnclearedIds: hasOverrides
        ? new Set(parsed.manualUnclearedIds.map(Number).filter((n) => !Number.isNaN(n)))
        : null,
      focusUncleared:
        parsed && typeof parsed.focusUncleared === 'boolean' ? parsed.focusUncleared : null
    };
  }

  function getJwt() {
    try {
      return localStorage.getItem('fil_jwt') || '';
    } catch (_) {
      return '';
    }
  }

  function flattenWardrobe(wardrobe2D) {
    const set = new Set();
    if (Array.isArray(wardrobe2D)) {
      for (const arr of wardrobe2D) {
        if (Array.isArray(arr)) {
          for (const id of arr) {
            set.add(Number(id));
          }
        }
      }
    }
    return set;
  }

  let _lastWriteTs = 0;
  let _writeInFlight = false;

  async function fetchWardrobe(siteVersion = 'v1') {
    // v2 site schema: cookie-based GET /api/account
    if (siteVersion === 'v2') {
      try {
        const res = await fetch('/api/account', {
          method: 'GET',
          credentials: 'same-origin'
        });
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          return { loggedIn: false, ownedIds: new Set() };
        }
        if (!res.ok) {
          throw new Error(
            _t(
              `拉取衣柜失败 (HTTP ${res.status})`,
              `Failed to load wardrobe (HTTP ${res.status})`,
              `Không thể tải tủ quần áo (HTTP ${res.status})`
            )
          );
        }
        const data = await res.json().catch(() => null);
        if (!data || (!Array.isArray(data.owned) && !data.name)) {
          return { loggedIn: false, ownedIds: new Set() };
        }
        const ownedIds = new Set((data.owned || []).map(Number).filter((n) => !Number.isNaN(n)));
        return {
          loggedIn: true,
          ownedIds,
          accountName: data.name || '',
          raw: data
        };
      } catch (err) {
        return { loggedIn: false, ownedIds: new Set(), error: err && err.message ? err.message : null };
      }
    }

    // v1 legacy site: JWT Bearer token in localStorage.fil_jwt
    const jwt = getJwt();
    if (!jwt) {
      return { loggedIn: false, ownedIds: new Set() };
    }
    const res = await fetch(`${API_BASE}/outfit/wardrobe/`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${jwt}`
      }
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        return {
          loggedIn: false,
          ownedIds: new Set(),
          error: _t(
            '登录已过期，请重新登录网站账号',
            'Session expired. Please sign in again.',
            'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
          )
        };
      }
      throw new Error(
        _t(
          `拉取衣柜失败 (HTTP ${res.status})`,
          `Failed to load wardrobe (HTTP ${res.status})`,
          `Không thể tải tủ quần áo (HTTP ${res.status})`
        )
      );
    }
    const data = await res.json();
    return {
      loggedIn: true,
      ownedIds: flattenWardrobe(data.wardrobe),
      raw: data
    };
  }

  /**
   * Safely add or remove a single outfitId (only when NOT in readOnly mode).
   * Supports both v1 legacy API (POST /outfit/wardrobe/add|remove) and v2 API (PATCH /api/wardrobe).
   */
  async function mutateWardrobe(action, outfitId, settings, siteVersion = 'v1') {
    if (settings && settings.readOnly) {
      throw new Error(
        _t(
          '当前处于「只读安全模式」，如需修改衣柜请先关闭只读开关',
          'Read-Only Mode is ON. Disable it to add/remove wardrobe items.',
          'Chế độ Chỉ đọc đang bật. Hãy tắt để thêm/xóa trang phục.'
        )
      );
    }
    const numericId = Number(outfitId);
    if (!Number.isFinite(numericId) || numericId <= 0) {
      throw new Error(
        _t(
          `无法识别服饰 ID (${outfitId})`,
          `Invalid outfit ID (${outfitId})`,
          `ID trang phục không hợp lệ (${outfitId})`
        )
      );
    }
    if (_writeInFlight) {
      throw new Error(
        _t(
          '上一条操作正在保存中，请稍等片刻',
          'Previous update is still saving, please wait.',
          'Thao tác trước đang lưu, vui lòng đợi một chút.'
        )
      );
    }

    // Gentle 400ms minimum spacing between writes (matches human click speed)
    const now = Date.now();
    const waitMs = Math.max(0, 400 - (now - _lastWriteTs));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }

    _writeInFlight = true;
    try {
      if (siteVersion === 'v2') {
        const payload = action === 'add' ? { add: [numericId], remove: [] } : { add: [], remove: [numericId] };
        const res = await fetch('/api/wardrobe', {
          method: 'PATCH',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(payload)
        });
        _lastWriteTs = Date.now();
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          const cleanDetail = String(errText || '').trim().slice(0, 140);
          throw new Error(
            _t(
              `保存失败 (HTTP ${res.status}${cleanDetail ? `: ${cleanDetail}` : ''})`,
              `Save failed (HTTP ${res.status}${cleanDetail ? `: ${cleanDetail}` : ''})`,
              `Lưu thất bại (HTTP ${res.status}${cleanDetail ? `: ${cleanDetail}` : ''})`
            )
          );
        }
        const synced = await fetchWardrobe('v2');
        return {
          ownedIds: synced && synced.loggedIn ? synced.ownedIds : new Set(),
          raw: synced ? synced.raw : null
        };
      }

      const jwt = getJwt();
      if (!jwt) {
        throw new Error(
          _t(
            '请先登录网站账号后再操作衣柜',
            'Please sign in first to update your wardrobe.',
            'Vui lòng đăng nhập trước để cập nhật tủ quần áo.'
          )
        );
      }
      const endpoint = action === 'add' ? '/outfit/wardrobe/add' : '/outfit/wardrobe/remove';
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`
        },
        body: JSON.stringify({ outfitId: numericId })
      });
      _lastWriteTs = Date.now();
      if (!res.ok) {
        let detail = '';
        try {
          const errText = await res.text();
          try {
            const errJson = JSON.parse(errText);
            detail = errJson.message || errJson.error || errJson.detail || errText;
          } catch (_) {
            detail = errText;
          }
        } catch (_) {}
        const cleanDetail = String(detail || '').trim().slice(0, 140);
        // If server reports item already added / not in wardrobe (e.g. stale multi-tab state), auto-resync!
        if (res.status === 400 && /already|exist|duplicate|not found|not in/i.test(cleanDetail)) {
          const synced = await fetchWardrobe('v1');
          if (synced && synced.loggedIn) {
            return { ownedIds: synced.ownedIds, raw: synced.raw, alreadySynced: true };
          }
        }
        throw new Error(
          _t(
            `保存失败 (HTTP ${res.status}${cleanDetail ? `: ${cleanDetail}` : ''})`,
            `Save failed (HTTP ${res.status}${cleanDetail ? `: ${cleanDetail}` : ''})`,
            `Lưu thất bại (HTTP ${res.status}${cleanDetail ? `: ${cleanDetail}` : ''})`
          )
        );
      }
      const data = await res.json().catch(() => ({}));
      if (data && Array.isArray(data.wardrobe)) {
        return {
          ownedIds: flattenWardrobe(data.wardrobe),
          raw: data
        };
      }
      const synced = await fetchWardrobe('v1');
      return {
        ownedIds: synced && synced.loggedIn ? synced.ownedIds : new Set(),
        raw: data
      };
    } finally {
      _writeInFlight = false;
    }
  }

  FIL.Api = {
    loadSettings,
    saveSettings,
    loadStageProgressOverrides,
    saveStageProgressOverrides,
    loadClearedStages,
    saveClearedStages,
    buildProgressExportJson,
    parseProgressImportJson,
    getJwt,
    fetchWardrobe,
    mutateWardrobe
  };
})(typeof window !== 'undefined' ? window : globalThis);
