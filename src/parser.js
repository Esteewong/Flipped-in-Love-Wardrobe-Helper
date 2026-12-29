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

  const V2_CATEGORY_SLOTS = [
    'hair',
    'makeup',
    'top',
    'bottom',
    'dress',
    'headwear',
    'glasses',
    'necklace',
    'earrings',
    'bracelet',
    'handheld',
    'socks',
    'shoes',
    'pose'
  ];

  const V2_GUY_TO_PRINID = [400001, 400002, 400003, 400004];

  function mergeV2NamesIntoSiteData(siteData, lang, namesJson) {
    if (!siteData || !namesJson) return;
    const itemNames = Array.isArray(namesJson.items) ? namesJson.items : [];
    for (const item of siteData.scoreList) {
      const meta = siteData.metaDict[String(item.dressid)];
      if (meta && typeof meta.index === 'number' && itemNames[meta.index]) {
        if (!meta.name || typeof meta.name !== 'object') meta.name = {};
        meta.name[lang] = itemNames[meta.index];
      }
    }
    const showNames = Array.isArray(namesJson.shows) ? namesJson.shows : [];
    for (const fs of siteData.fashionShows) {
      if (typeof fs.index === 'number' && showNames[fs.index]) {
        if (!fs.name || typeof fs.name !== 'object') fs.name = {};
        fs.name[lang] = showNames[fs.index];
      }
    }
    const stageNames = Array.isArray(namesJson.stages) ? namesJson.stages : [];
    const chapMap = new Map();
    if (Array.isArray(namesJson.chapters)) {
      for (const tup of namesJson.chapters) {
        if (Array.isArray(tup) && tup.length >= 3) {
          chapMap.set(`${tup[0]}_${tup[1]}`, tup[2]);
        }
      }
    }
    for (const dl of siteData.datingLevels) {
      if (typeof dl.index === 'number' && stageNames[dl.index]) {
        if (!dl.name || typeof dl.name !== 'object') dl.name = {};
        dl.name[lang] = stageNames[dl.index];
      }
      const chName = chapMap.get(`${dl.guyId}_${dl.mapid}`);
      if (chName) {
        if (!dl.chapterName || typeof dl.chapterName !== 'object') dl.chapterName = {};
        dl.chapterName[lang] = chName;
      }
    }
    if (namesJson.styles && typeof namesJson.styles === 'object') {
      for (const [sid, val] of Object.entries(namesJson.styles)) {
        if (!siteData.styles[sid]) siteData.styles[sid] = {};
        siteData.styles[sid][lang] = val;
      }
    }
    if (namesJson.labels && typeof namesJson.labels === 'object') {
      for (const [lid, val] of Object.entries(namesJson.labels)) {
        if (!siteData.labels[lid]) siteData.labels[lid] = {};
        siteData.labels[lid][lang] = val;
      }
    }
    siteData.loadedLangs.add(lang);
  }

  async function ensureLanguageLoaded(siteData, lang) {
    if (!siteData || siteData.siteVersion !== 'v2' || !siteData.dataManifest) return;
    const target = lang === 'cn' || lang === 'tw' || lang === 'en' || lang === 'vn' ? lang : 'en';
    if (siteData.loadedLangs && siteData.loadedLangs.has(target)) return;
    const url = siteData.dataManifest[`names.${target}`];
    if (!url) return;
    try {
      const namesJson = await fetch(url).then((r) => (r.ok ? r.json() : null));
      if (namesJson) mergeV2NamesIntoSiteData(siteData, target, namesJson);
    } catch (err) {
      console.warn('[FiL Helper] Failed to load v2 language pack:', target, err);
    }
  }

  async function tryLoadV2SiteData() {
    let manifestRes;
    try {
      manifestRes = await fetch('/data.json');
    } catch (_) {
      return null;
    }
    if (!manifestRes || !manifestRes.ok) return null;
    const ct = (manifestRes.headers.get('content-type') || '').toLowerCase();
    if (!ct.includes('json')) {
      // Old SvelteKit SPA might return index.html (200) for unknown paths
      return null;
    }
    const dataManifest = await manifestRes.json().catch(() => null);
    if (!dataManifest || !dataManifest.items || !dataManifest.levels) return null;

    const curLang = getLang();
    const langsToFetch = Array.from(new Set([curLang, 'en']));
    const [itemsJson, levelsJson, ...namePacks] = await Promise.all([
      fetch(dataManifest.items).then((r) => r.json()),
      fetch(dataManifest.levels).then((r) => r.json()),
      ...langsToFetch.map((l) =>
        dataManifest[`names.${l}`] ? fetch(dataManifest[`names.${l}`]).then((r) => (r.ok ? r.json() : null)) : null
      )
    ]);

    const posesRaw = (itemsJson && itemsJson.poses) || {};
    const rawItems = Array.isArray(itemsJson && itemsJson.items) ? itemsJson.items : [];
    const scoreList = [];
    const scoreById = new Map();
    const bySlot = {};
    const metaDict = {};

    for (let idx = 0; idx < rawItems.length; idx++) {
      const row = rawItems[idx];
      if (!Array.isArray(row) || row.length < 7) continue;
      const id = Number(row[0]);
      const cat = Number(row[1]);
      const slot = V2_CATEGORY_SLOTS[cat];
      if (!slot) continue;
      const stars = Number(row[2]) || 0;
      const suitId = Number(row[3]) || 0;
      const styleOrder = Array.isArray(row[4]) ? row[4].map(String) : [];
      const scores = Array.isArray(row[5]) ? row[5].map(Number) : [];
      const labels = Array.isArray(row[6]) ? row[6].map(String) : [];
      const poseMeta = cat === 13 ? posesRaw[String(id)] || null : null;

      const itemObj = {
        dressid: id,
        type: slot,
        labels,
        scores,
        styleOrder,
        poseMeta
      };
      scoreList.push(itemObj);
      scoreById.set(id, itemObj);
      if (!bySlot[slot]) bySlot[slot] = [];
      bySlot[slot].push(itemObj);

      metaDict[String(id)] = {
        dressid: id,
        index: idx,
        type: slot,
        star: stars,
        suitid: suitId,
        label: labels,
        name: { en: `#${id}` }
      };
    }

    const fashionShows = [];
    const rawShows = Array.isArray(levelsJson && levelsJson.shows) ? levelsJson.shows : [];
    for (let idx = 0; idx < rawShows.length; idx++) {
      const row = rawShows[idx];
      if (!Array.isArray(row) || row.length < 4) continue;
      fashionShows.push({
        id: Number(row[0]),
        index: idx,
        name: { en: `Theme ${row[0]}`, cn: `主题 ${row[0]}` },
        styles: Array.isArray(row[1]) ? row[1].map(Number) : [],
        labels: Array.isArray(row[2]) ? row[2].map(Number) : [],
        star1: Array.isArray(row[3]) ? Number(row[3][0]) || 0 : 0
      });
    }

    const datingLevels = [];
    const rawDates = Array.isArray(levelsJson && levelsJson.dates) ? levelsJson.dates : [];
    for (let idx = 0; idx < rawDates.length; idx++) {
      const row = rawDates[idx];
      if (!Array.isArray(row) || row.length < 6) continue;
      const guyId = Number(row[0]);
      const prinid = V2_GUY_TO_PRINID[guyId] || 400001 + guyId;
      const mapid = Number(row[1]);
      const stageid = Number(row[2]);
      const thresholds = Array.isArray(row[5]) ? row[5] : [];
      datingLevels.push({
        id: prinid * 10000 + mapid * 100 + stageid,
        index: idx,
        guyId,
        prinid,
        partnerName: PARTNER_MAP[prinid] || { en: `Partner ${prinid}`, cn: `男主 ${prinid}` },
        mapid,
        stageid,
        chapterName: null,
        name: { en: `${mapid}-${stageid}`, cn: `${mapid}-${stageid}` },
        styles: Array.isArray(row[3]) ? row[3].map(Number) : [],
        labels: Array.isArray(row[4]) ? row[4].map(Number) : [],
        star1: Number(thresholds[0]) || 0,
        star2: Number(thresholds[1]) || 0,
        star3: Number(thresholds[2]) || 0
      });
    }

    const siteData = {
      siteVersion: 'v2',
      dataManifest,
      loadedLangs: new Set(),
      scoreList,
      scoreById,
      bySlot,
      metaDict,
      poses: posesRaw,
      styles: {},
      labels: {},
      fashionShows,
      datingLevels
    };

    langsToFetch.forEach((l, i) => {
      if (namePacks[i]) mergeV2NamesIntoSiteData(siteData, l, namePacks[i]);
    });

    return siteData;
  }

  /**
   * Load full catalog + style/label dictionaries + Fashion Show & Dating stage data.
   * Automatically detects v2 new site (/data.json) vs v1 legacy site.
   */
  let _dataPromise = null;
  async function loadSiteData() {
    if (_dataPromise) return _dataPromise;
    _dataPromise = (async () => {
      // 1. Auto-detect v2 new website (/data.json)
      const v2Data = await tryLoadV2SiteData();
      if (v2Data) return v2Data;

      // 2. Fallback: v1 legacy website (outfit.flippedinlove.app before update)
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
        siteVersion: 'v1',
        scoreList,
        scoreById,
        bySlot,
        metaDict,
        poses: {},
        styles: dicts.styles,
        labels: dicts.labels,
        fashionShows,
        datingLevels
      };
    })();
    return _dataPromise;
  }

  function getLang() {
    if (FIL.I18n && FIL.I18n.getSiteLang) return FIL.I18n.getSiteLang();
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
    ensureLanguageLoaded,
    loadSiteData,
    getLang,
    localize
  };
})(typeof window !== 'undefined' ? window : globalThis);
