/**
 * FiL Wardrobe Helper - Resilient Data & Stage Loader (eval-free)
 * Dynamically discovers SvelteKit chunks without hardcoded hashes and parses
 * Fashion Show (时装周) & Partner Dating (约会) stage lists without eval/Function.
 */
(function (global) {
  'use strict';

  const FIL = (global.__FIL_HELPER__ = global.__FIL_HELPER__ || {});

  const PARTNER_MAP = {
    400001: { en: 'Eric', cn: '关存', tw: '關存', vn: 'Quan Tồn' },
    400002: { en: 'Asher', cn: '顾星尘', tw: '顧星塵', vn: 'Cố Tinh Trần' },
    400003: { en: 'Yan', cn: '言一驰', tw: '言一馳', vn: 'Ngôn Nhất Trì' },
    400004: { en: 'Ethan', cn: '夏木', tw: '夏木', vn: 'Hạ Mộc' }
  };

  /**
   * Minimal recursive-descent parser for JS array/object literals found in minified bundles.
   * Supports unquoted keys, single/double quotes, escape sequences, scientific/negative numbers,
   * !0 (true), !1 (false), void 0 (undefined), null, true, false, arrays, objects.
   */
  function parseJsLiteral(src) {
    let i = 0;
    const len = src.length;

    function skipWS() {
      while (i < len) {
        const ch = src.charCodeAt(i);
        if (ch === 32 || ch === 9 || ch === 10 || ch === 13 || ch === 160) {
          i++;
        } else if (src[i] === '/' && src[i + 1] === '/') {
          i += 2;
          while (i < len && src[i] !== '\n') i++;
        } else if (src[i] === '/' && src[i + 1] === '*') {
          i += 2;
          while (i < len && !(src[i] === '*' && src[i + 1] === '/')) i++;
          i += 2;
        } else {
          break;
        }
      }
    }

    function parseValue() {
      skipWS();
      if (i >= len) throw new Error('Unexpected end of literal');
      const ch = src[i];
      if (ch === '{') return parseObject();
      if (ch === '[') return parseArray();
      if (ch === '"' || ch === "'") return parseString();
      if (ch === '!') {
        if (src[i + 1] === '0') {
          i += 2;
          return true;
        }
        if (src[i + 1] === '1') {
          i += 2;
          return false;
        }
      }
      if (src.startsWith('true', i) && !isIdentChar(src[i + 4])) {
        i += 4;
        return true;
      }
      if (src.startsWith('false', i) && !isIdentChar(src[i + 5])) {
        i += 5;
        return false;
      }
      if (src.startsWith('null', i) && !isIdentChar(src[i + 4])) {
        i += 4;
        return null;
      }
      if (src.startsWith('undefined', i) && !isIdentChar(src[i + 9])) {
        i += 9;
        return undefined;
      }
      if (src.startsWith('void', i) && !isIdentChar(src[i + 4])) {
        i += 4;
        skipWS();
        parseValue();
        return undefined;
      }
      if (ch === '-' || ch === '+' || ch === '.' || (ch >= '0' && ch <= '9')) {
        return parseNumber();
      }
      // Fallback: bare identifier (e.g. undefined variable reference)
      const ident = parseIdentifier();
      if (ident) return ident;
      throw new Error('Unexpected token at ' + i + ': ' + src.slice(i, i + 20));
    }

    function isIdentChar(c) {
      if (!c) return false;
      const code = c.charCodeAt(0);
      return (
        (code >= 48 && code <= 57) ||
        (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122) ||
        c === '_' ||
        c === '$'
      );
    }

    function parseIdentifier() {
      const start = i;
      while (i < len && isIdentChar(src[i])) i++;
      return src.slice(start, i);
    }

    function parseString() {
      const quote = src[i++];
      let out = '';
      while (i < len) {
        const ch = src[i++];
        if (ch === quote) return out;
        if (ch === '\\') {
          const next = src[i++];
          if (next === 'n') out += '\n';
          else if (next === 'r') out += '\r';
          else if (next === 't') out += '\t';
          else if (next === 'b') out += '\b';
          else if (next === 'f') out += '\f';
          else if (next === 'u') {
            if (src[i] === '{') {
              const end = src.indexOf('}', i);
              out += String.fromCodePoint(parseInt(src.slice(i + 1, end), 16));
              i = end + 1;
            } else {
              out += String.fromCharCode(parseInt(src.slice(i, i + 4), 16));
              i += 4;
            }
          } else if (next === 'x') {
            out += String.fromCharCode(parseInt(src.slice(i, i + 2), 16));
            i += 2;
          } else {
            out += next;
          }
        } else {
          out += ch;
        }
      }
      throw new Error('Unterminated string');
    }

    function parseNumber() {
      const start = i;
      if (src[i] === '-' || src[i] === '+') i++;
      while (i < len && src[i] >= '0' && src[i] <= '9') i++;
      if (src[i] === '.') {
        i++;
        while (i < len && src[i] >= '0' && src[i] <= '9') i++;
      }
      if (src[i] === 'e' || src[i] === 'E') {
        i++;
        if (src[i] === '-' || src[i] === '+') i++;
        while (i < len && src[i] >= '0' && src[i] <= '9') i++;
      }
      return Number(src.slice(start, i));
    }

    function parseArray() {
      i++; // '['
      const arr = [];
      skipWS();
      if (src[i] === ']') {
        i++;
        return arr;
      }
      while (i < len) {
        skipWS();
        if (src[i] === ']') {
          i++;
          return arr;
        }
        arr.push(parseValue());
        skipWS();
        if (src[i] === ',') {
          i++;
        } else if (src[i] === ']') {
          i++;
          return arr;
        } else {
          throw new Error('Expected , or ] at ' + i + ': ' + src.slice(i, i + 20));
        }
      }
      throw new Error('Unterminated array');
    }

    function parseObject() {
      i++; // '{'
      const obj = {};
      skipWS();
      if (src[i] === '}') {
        i++;
        return obj;
      }
      while (i < len) {
        skipWS();
        if (src[i] === '}') {
          i++;
          return obj;
        }
        let key;
        if (src[i] === '"' || src[i] === "'") {
          key = parseString();
        } else if (src[i] >= '0' && src[i] <= '9') {
          key = String(parseNumber());
        } else {
          key = parseIdentifier();
        }
        skipWS();
        if (src[i] !== ':') {
          throw new Error('Expected : at ' + i + ': ' + src.slice(i, i + 20));
        }
        i++;
        obj[key] = parseValue();
        skipWS();
        if (src[i] === ',') {
          i++;
        } else if (src[i] === '}') {
          i++;
          return obj;
        } else {
          throw new Error('Expected , or } at ' + i + ': ' + src.slice(i, i + 20));
        }
      }
      throw new Error('Unterminated object');
    }

    const res = parseValue();
    return res;
  }

  /**
   * Finds the top-level JS array literal `= [ ... ]` containing a distinctive needle regex.
   * Respects string literals and nested brackets/braces so it works even if the match
   * is not in the first element and regardless of nested objects/arrays.
   */
  function extractArrayLiteralContaining(jsText, needleRegex) {
    const match = needleRegex.exec(jsText);
    if (!match) return null;
    const hitIdx = match.index;

    function findMatchingClose(startBracket) {
      let depth = 0;
      let inStr = null;
      for (let j = startBracket; j < jsText.length; j++) {
        const ch = jsText[j];
        if (inStr) {
          if (ch === '\\') {
            j++;
          } else if (ch === inStr) {
            inStr = null;
          }
        } else {
          if (ch === '"' || ch === "'") {
            inStr = ch;
          } else if (ch === '[') {
            depth++;
          } else if (ch === ']') {
            depth--;
            if (depth === 0) return j;
          }
        }
      }
      return -1;
    }

    // Search backward for `=[` (module-level const/let/var array literal assignment)
    // whose balanced closing `]` wraps hitIdx.
    let searchEnd = hitIdx;
    for (let tries = 0; tries < 200; tries++) {
      const idx = jsText.lastIndexOf('[', searchEnd);
      if (idx < 0) break;

      // Check if preceded by `=` (ignoring whitespace)
      let p = idx - 1;
      while (p >= 0 && (jsText[p] === ' ' || jsText[p] === '\n' || jsText[p] === '\r' || jsText[p] === '\t')) {
        p--;
      }
      if (p >= 0 && jsText[p] === '=') {
        const closeIdx = findMatchingClose(idx);
        if (closeIdx > hitIdx) {
          return jsText.slice(idx, closeIdx + 1);
        }
      }
      searchEnd = idx - 1;
    }
    return null;
  }

  /**
   * Finds the top-level JS object literal `= { ... }` containing a distinctive needle regex.
   * Respects string literals and nested braces/brackets.
   */
  function extractObjectLiteralContaining(jsText, needleRegex) {
    const m = needleRegex.exec(jsText);
    if (!m) return null;
    const hitIdx = m.index;

    function findMatchingClose(openIdx) {
      let depth = 0;
      let inStr = null;
      for (let j = openIdx; j < jsText.length; j++) {
        const ch = jsText[j];
        if (inStr) {
          if (ch === '\\') {
            j++;
          } else if (ch === inStr) {
            inStr = null;
          }
        } else {
          if (ch === '"' || ch === "'") {
            inStr = ch;
          } else if (ch === '{') {
            depth++;
          } else if (ch === '}') {
            depth--;
            if (depth === 0) return j;
          }
        }
      }
      return -1;
    }

    let searchEnd = hitIdx;
    for (let tries = 0; tries < 200; tries++) {
      const idx = jsText.lastIndexOf('{', searchEnd);
      if (idx < 0) break;

      let p = idx - 1;
      while (p >= 0 && (jsText[p] === ' ' || jsText[p] === '\n' || jsText[p] === '\r' || jsText[p] === '\t')) {
        p--;
      }
      if (p >= 0 && jsText[p] === '=') {
        const closeIdx = findMatchingClose(idx);
        if (closeIdx > hitIdx) {
          return jsText.slice(idx, closeIdx + 1);
        }
      }
      searchEnd = idx - 1;
    }
    return null;
  }

  /**
   * Parse dress_score-*.js purely as static data (no dynamic module loading).
   */
  function parseDressScoreSource(jsText) {
    const scoreLiteral = extractArrayLiteralContaining(jsText, /styleOrder\s*:\s*\[/);
    const dictsLiteral =
      extractObjectLiteralContaining(jsText, /styles\s*:\s*\{[\s\S]{0,600}simple/i) ||
      extractObjectLiteralContaining(jsText, /styles\s*:\s*\{[\s\S]{0,800}labels\s*:\s*\{/);
    const metaLiteral =
      extractObjectLiteralContaining(jsText, /"?\d{6}"?\s*:\s*\{\s*dressid\s*:/) ||
      extractObjectLiteralContaining(jsText, /"?61e4"?\s*:\s*\{\s*dressid\s*:/);

    const scoreList = scoreLiteral ? parseJsLiteral(scoreLiteral) : null;
    const dicts = dictsLiteral ? parseJsLiteral(dictsLiteral) : null;
    const metaDict = metaLiteral ? parseJsLiteral(metaLiteral) : null;

    return { scoreList, metaDict, dicts };
  }

  /**
   * Parse Fashion Show & Partner Dating stages from index.svelte-*.js source text.
   */
  function parseStagesFromIndexSource(jsText) {
    const fashionShows = [];
    const datingLevels = [];

    // 1. Fashion Show array (objects have `theme:` and `initial_join:`)
    const fsLiteral = extractArrayLiteralContaining(
      jsText,
      /\{\s*id\s*:\s*1\s*,\s*theme\s*:\s*\{[^}]+\}\s*,\s*style\s*:/
    ) || extractArrayLiteralContaining(jsText, /initial_join\s*:/);

    if (fsLiteral) {
      try {
        const rawFS = parseJsLiteral(fsLiteral);
        for (const e of rawFS) {
          if (!e || !e.style) continue;
          const styles = String(e.style)
            .split(',')
            .map((x) => parseInt(x, 10))
            .filter((x) => !Number.isNaN(x));
          const labels = e.label
            ? String(e.label)
                .split(',')
                .map((x) => parseInt(x, 10))
                .filter((x) => !Number.isNaN(x))
            : [];
          fashionShows.push({
            id: e.id,
            name: e.theme || { en: `Theme ${e.id}`, cn: `主题 ${e.id}` },
            styles,
            labels,
            star1: e.score || 0
          });
        }
      } catch (err) {
        console.warn('[FiL Helper] Failed to parse Fashion Show array:', err);
      }
    }

    // 2. Partner Dating levels array (objects have `prinid:400001`, `mapid`, `stageid`, `param`)
    const dlLiteral = extractArrayLiteralContaining(
      jsText,
      /prinid\s*:\s*400001\b/
    );

    if (dlLiteral) {
      try {
        const rawDL = parseJsLiteral(dlLiteral);
        // Build chapter names map from stageid === 0 headers
        const chapterNames = {};
        for (const e of rawDL) {
          if (e && e.stageid === 0) {
            chapterNames[`${e.prinid}_${e.mapid}`] = e.stagename;
          }
        }
        for (const e of rawDL) {
          if (!e || !e.param || !Array.isArray(e.param.style)) continue;
          if (!e.stageid || e.stageid === 0 || e.stageid === 999) continue;
          const styles = e.param.style
            .map((x) => parseInt(x, 10))
            .filter((x) => !Number.isNaN(x));
          const labels = Array.isArray(e.param.label)
            ? e.param.label
                .map((x) => parseInt(x, 10))
                .filter((x) => !Number.isNaN(x))
            : [];
          datingLevels.push({
            id: e.id,
            prinid: e.prinid,
            partner: PARTNER_MAP[e.prinid] || { en: String(e.prinid), cn: String(e.prinid) },
            mapid: e.mapid,
            stageid: e.stageid,
            chapterName: chapterNames[`${e.prinid}_${e.mapid}`] || null,
            name: e.stagename || { en: `${e.mapid}-${e.stageid}`, cn: `${e.mapid}-${e.stageid}` },
            styles,
            labels,
            star1: e.star1 || 0,
            star2: e.star2 || 0,
            star3: e.star3 || 0
          });
        }
      } catch (err) {
        console.warn('[FiL Helper] Failed to parse Dating Levels array:', err);
      }
    }

    return { fashionShows, datingLevels };
  }

  /**
   * Discover chunk URLs dynamically from DOM, Performance API, or root HTML / start.js
   */
  async function discoverChunks() {
    const urls = new Set();

    // 1. From <link rel="modulepreload"> & <script src>
    document.querySelectorAll('link[href*="/_app/"], script[src*="/_app/"]').forEach((el) => {
      const u = el.getAttribute('href') || el.getAttribute('src');
      if (u) urls.add(new URL(u, location.origin).href);
    });

    // 2. From Performance entries
    if (typeof performance !== 'undefined' && performance.getEntriesByType) {
      performance.getEntriesByType('resource').forEach((r) => {
        if (r.name && r.name.includes('/_app/')) urls.add(r.name);
      });
    }

    const findByPattern = (re) => {
      for (const u of urls) {
        if (re.test(u)) return u;
      }
      return null;
    };

    let dressScoreUrl = findByPattern(/\/_app\/chunks\/dress_score-[^/]+\.js/);
    let indexPageUrl = findByPattern(/\/_app\/pages\/index\.svelte-[^/]+\.js/);
    let startUrl = findByPattern(/\/_app\/start-[^/]+\.js/);

    // 3. Fallback: if index.svelte wasn't preloaded (e.g. landed directly on /explore),
    // inspect start-*.js or fetch `/` HTML to discover its current hash
    if (!dressScoreUrl || !indexPageUrl) {
      if (startUrl && !indexPageUrl) {
        try {
          const startText = await fetch(startUrl).then((r) => r.text());
          const m = startText.match(/pages\/index\.svelte-[a-zA-Z0-9_-]+\.js/);
          if (m) indexPageUrl = new URL('/_app/' + m[0], location.origin).href;
        } catch (e) {
          // fallback below
        }
      }
      if (!dressScoreUrl || !indexPageUrl) {
        try {
          const html = await fetch('/').then((r) => r.text());
          if (!dressScoreUrl) {
            const m1 = html.match(/\/_app\/chunks\/dress_score-[a-zA-Z0-9_-]+\.js/);
            if (m1) dressScoreUrl = new URL(m1[0], location.origin).href;
          }
          if (!indexPageUrl) {
            const m2 = html.match(/\/_app\/pages\/index\.svelte-[a-zA-Z0-9_-]+\.js/);
            if (m2) indexPageUrl = new URL(m2[0], location.origin).href;
          }
        } catch (e) {
          console.warn('[FiL Helper] Fallback root HTML fetch failed:', e);
        }
      }
    }

    return { dressScoreUrl, indexPageUrl };
  }

  /**
   * Load full catalog + style/label dictionaries + Fashion Show & Dating stage data.
   */
  let _dataPromise = null;
  async function loadSiteData() {
    if (_dataPromise) return _dataPromise;
    _dataPromise = (async () => {
      const { dressScoreUrl, indexPageUrl } = await discoverChunks();
      if (!dressScoreUrl) {
        throw new Error(
          FIL.I18n
            ? FIL.I18n.t(
                '无法找到 dress_score 数据文件，请刷新页面后重试',
                'Could not locate dress_score data bundle. Please refresh the page.',
                'Không tìm thấy dữ liệu trang phục (dress_score). Vui lòng tải lại trang.'
              )
            : 'Could not locate dress_score data bundle.'
        );
      }

      // Fetch & parse dress_score-*.js purely as static data (100% AMO-compliant)
      const dressJsText = await fetch(dressScoreUrl).then((r) => {
        if (!r.ok) throw new Error(`Failed to fetch dress_score (HTTP ${r.status})`);
        return r.text();
      });
      const { scoreList, metaDict, dicts } = parseDressScoreSource(dressJsText);

      if (!Array.isArray(scoreList) || !metaDict || !dicts || !dicts.styles || !dicts.labels) {
        throw new Error(
          FIL.I18n
            ? FIL.I18n.t(
                'dress_score 数据解析失败',
                'Failed to parse dress_score data.',
                'Không thể đọc dữ liệu dress_score.'
              )
            : 'Failed to parse dress_score data.'
        );
      }

      // Build fast lookup maps
      const scoreById = new Map();
      const bySlot = {};
      for (const item of scoreList) {
        scoreById.set(Number(item.dressid), item);
        if (!bySlot[item.type]) bySlot[item.type] = [];
        bySlot[item.type].push(item);
      }

      // Load stages from index.svelte-*.js
      let fashionShows = [];
      let datingLevels = [];
      if (indexPageUrl) {
        try {
          const jsText = await fetch(indexPageUrl).then((r) => r.text());
          const parsed = parseStagesFromIndexSource(jsText);
          fashionShows = parsed.fashionShows;
          datingLevels = parsed.datingLevels;
        } catch (err) {
          console.warn('[FiL Helper] Stage loading failed:', err);
        }
      }

      return {
        scoreList,
        scoreById,
        bySlot,
        metaDict,
        styles: dicts.styles,
        labels: dicts.labels,
        fashionShows,
        datingLevels
      };
    })();
    return _dataPromise;
  }

  function getLang() {
    try {
      const l = localStorage.getItem('fil_language');
      if (l === 'cn' || l === 'tw' || l === 'en' || l === 'vn') return l;
    } catch (_) {}
    return 'en';
  }

  function localize(obj, fallback = '') {
    if (!obj) return fallback;
    if (typeof obj === 'string') return obj;
    const lang = getLang();
    return obj[lang] || obj.cn || obj.tw || obj.en || obj.vn || fallback;
  }

  FIL.Parser = {
    parseJsLiteral,
    extractArrayLiteralContaining,
    extractObjectLiteralContaining,
    parseDressScoreSource,
    parseStagesFromIndexSource,
    loadSiteData,
    getLang,
    localize
  };
})(typeof window !== 'undefined' ? window : globalThis);
