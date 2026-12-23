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

  const DEFAULT_SETTINGS = {
    readOnly: false, // Mode B default: allow single-click add/remove; user can toggle ON anytime
    scanFilter: 'all', // 'all' | 'fw' | 'dating'
    collapsed: false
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

  async function fetchWardrobe() {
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
        return { loggedIn: false, ownedIds: new Set(), error: '登录已过期，请重新登录网站账号' };
      }
      throw new Error(`拉取衣柜失败 (HTTP ${res.status})`);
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
   */
  async function mutateWardrobe(action, outfitId, settings) {
    if (settings && settings.readOnly) {
      throw new Error('当前处于「只读安全模式」，如需修改衣柜请先关闭只读开关');
    }
    const jwt = getJwt();
    if (!jwt) {
      throw new Error('请先登录网站账号后再操作衣柜');
    }
    if (_writeInFlight) {
      throw new Error('上一条操作正在保存中，请稍等片刻');
    }

    // Gentle 400ms minimum spacing between writes (matches human click speed)
    const now = Date.now();
    const waitMs = Math.max(0, 400 - (now - _lastWriteTs));
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }

    _writeInFlight = true;
    try {
      const endpoint = action === 'add' ? '/outfit/wardrobe/add' : '/outfit/wardrobe/remove';
      const res = await fetch(`${API_BASE}${endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${jwt}`
        },
        body: JSON.stringify({ outfitId: Number(outfitId) })
      });
      _lastWriteTs = Date.now();
      if (!res.ok) {
        throw new Error(`保存失败 (HTTP ${res.status})`);
      }
      const data = await res.json();
      return {
        ownedIds: flattenWardrobe(data.wardrobe),
        raw: data
      };
    } finally {
      _writeInFlight = false;
    }
  }

  FIL.Api = {
    loadSettings,
    saveSettings,
    getJwt,
    fetchWardrobe,
    mutateWardrobe
  };
})(typeof window !== 'undefined' ? window : globalThis);
