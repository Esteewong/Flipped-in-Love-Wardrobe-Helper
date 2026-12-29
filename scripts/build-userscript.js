#!/usr/bin/env node
/**
 * Builds the single-file Userscript (dist/fil-wardrobe-helper.user.js)
 * compatible with iPhone/iPad Safari (Stay / Userscripts), Android (Tampermonkey / Firefox / Via),
 * and Desktop browsers (Tampermonkey / Violentmonkey).
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const css = fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8');
const jsFiles = ['src/i18n.js', 'src/parser.js', 'src/optimizer.js', 'src/api.js', 'src/ui.js'];

const header = `// ==UserScript==
// @name         FiL Wardrobe Helper — 怦然助手 (Unofficial)
// @name:zh-CN   怦然助手 — FiL 衣柜搭配优化器（非官方）
// @name:zh-TW   怦然助手 — FiL 衣櫃搭配優化器（非官方）
// @name:vi      Trợ lý FiL — Tối ưu hóa tủ đồ (Không chính thức)
// @namespace    https://github.com/Esteewong/Flipped-in-Love-Helper-Extension
// @version      ${manifest.version}
// @description  Unofficial local optimizer for outfit.flippedinlove.app: Top-6 13-slot scoring, Fashion Week & Dating upgrade checks, 3-star progress tracker. Works on iPhone Safari (Stay/Userscripts), Android & Desktop.
// @description:zh-CN 怦然星动配装网站本地助手：自动算最高分13部位全局搭配、时装周/约会涨分标记、未三星关卡追踪（支持电脑与 iPhone/安卓手机）。
// @author       Estee
// @match        https://outfit.flippedinlove.app/*
// @run-at       document-idle
// @grant        none
// @license      MIT
// @homepageURL  https://github.com/Esteewong/Flipped-in-Love-Helper-Extension
// @supportURL   https://buymeacoffee.com/console.log.itsestee
// @updateURL    https://github.com/Esteewong/Flipped-in-Love-Helper-Extension/releases/latest/download/fil-wardrobe-helper.user.js
// @downloadURL  https://github.com/Esteewong/Flipped-in-Love-Helper-Extension/releases/latest/download/fil-wardrobe-helper.user.js
// ==/UserScript==

(function () {
  'use strict';
  if (window.__FIL_HELPER_USERSCRIPT_LOADED__) return;
  window.__FIL_HELPER_USERSCRIPT_LOADED__ = true;

  // Inject scoped stylesheet once
  const styleId = 'filh-userscript-styles';
  if (!document.getElementById(styleId)) {
    const styleEl = document.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = ${JSON.stringify(css)};
    (document.head || document.documentElement).appendChild(styleEl);
  }
})();
`;

const parts = [header];
for (const rel of jsFiles) {
  const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  parts.push(`\n/* ==================== ${rel} ==================== */\n${code}`);
}

const outDir = path.join(ROOT, 'dist');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'fil-wardrobe-helper.user.js');
fs.writeFileSync(outFile, parts.join('\n'), 'utf8');
console.log(`✅ Built userscript: dist/fil-wardrobe-helper.user.js (${(Buffer.byteLength(parts.join('\n')) / 1024).toFixed(1)} KB)`);
