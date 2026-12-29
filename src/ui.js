/**
 * FiL Wardrobe Helper - UI Overlay & Live Page Integration (CN / TW / EN / VN)
 *
 * Automatically follows the user's selected country/language flag on
 * https://outfit.flippedinlove.app/ (localStorage.fil_language).
 *
 * Works seamlessly across:
 *  - /explore (Outfit Explorer): Batch scan page badges, Detail Modal full Fashion Week +
 *    Dating/Label decision panel, and safe one-click Add/Remove Wardrobe.
 *  - / (Tag Explorer): Exact 13-slot Global Optimal Outfit solver, Dress vs Top+Bottom
 *    comparison, and live full-outfit delta badges on candidate items.
 */
(function (global) {
  'use strict';

  const FIL = (global.__FIL_HELPER__ = global.__FIL_HELPER__ || {});
  const { I18n, Parser, Optimizer, Api } = FIL;
  const t = (zh, en, vn) => I18n.t(zh, en, vn);

  const initialOverrides = Api.loadStageProgressOverrides();

  let state = {
    ready: false,
    loading: true,
    error: null,
    siteData: null,
    loggedIn: false,
    ownedIds: new Set(),
    autoClearedIds: new Set(),
    manualClearedIds: initialOverrides.manualClearedIds,
    manualUnclearedIds: initialOverrides.manualUnclearedIds,
    clearedIds: new Set(initialOverrides.manualClearedIds),
    evaluator: null,
    settings: Api.loadSettings(),
    lastScanSummary: '',
    exploreScanActive: false,
    currentPath: location.pathname,
    currentLang: I18n.getSiteLang(),
    rerenderOptimalDrawer: null,
    rerenderProgressDrawer: null
  };

  function isV2Site() {
    return Boolean(state.siteData && state.siteData.siteVersion === 'v2');
  }

  function recomputeClearedIds() {
    if (state.evaluator && state.loggedIn && state.ownedIds.size > 0) {
      state.autoClearedIds = state.evaluator.getAutoClearedIds();
    } else {
      state.autoClearedIds = new Set();
    }
    const effective = new Set();
    for (const id of state.autoClearedIds) {
      if (!state.manualUnclearedIds.has(id)) effective.add(id);
    }
    for (const id of state.manualClearedIds) {
      if (!state.manualUnclearedIds.has(id)) effective.add(id);
    }
    state.clearedIds = effective;
    if (state.evaluator) {
      state.evaluator.setStageProgress(state.clearedIds, state.settings.focusUncleared);
    }
  }

  function setStageCleared(stageId, cleared) {
    const id = Number(stageId);
    if (cleared) {
      state.manualUnclearedIds.delete(id);
      if (!state.autoClearedIds.has(id)) {
        state.manualClearedIds.add(id);
      } else {
        state.manualClearedIds.delete(id);
      }
    } else {
      state.manualClearedIds.delete(id);
      if (state.autoClearedIds.has(id)) {
        state.manualUnclearedIds.add(id);
      } else {
        state.manualUnclearedIds.delete(id);
      }
    }
  }

  function syncStageProgress() {
    recomputeClearedIds();
    Api.saveStageProgressOverrides(state.manualClearedIds, state.manualUnclearedIds, state.clearedIds);
    Api.saveSettings(state.settings);
    renderToolbar();
    if (document.querySelector('.filh-card-badge')) {
      scanExplorePage();
    }
    refreshOpenModalPanel();
    if (typeof state.rerenderProgressDrawer === 'function') {
      state.rerenderProgressDrawer();
    }
  }

  async function handleLanguageChanged() {
    const nextLang = I18n.getSiteLang();
    if (nextLang === state.currentLang) return;
    state.currentLang = nextLang;
    if (isV2Site() && Parser.ensureLanguageLoaded) {
      await Parser.ensureLanguageLoaded(state.siteData, nextLang);
    }
    state.lastScanSummary = '';
    renderToolbar();
    if (state.exploreScanActive || document.querySelector('.filh-card-badge')) {
      scanExplorePage(false);
    }
    refreshOpenModalPanel();
    if (document.querySelector('.filh-cand-delta')) {
      annotateTagExplorerCandidates(false);
    }
    if (typeof state.rerenderOptimalDrawer === 'function') {
      state.rerenderOptimalDrawer();
    }
    if (typeof state.rerenderProgressDrawer === 'function') {
      state.rerenderProgressDrawer();
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(msg, duration = 2400) {
    document.querySelectorAll('.filh-toast').forEach((n) => n.remove());
    const el = document.createElement('div');
    el.className = 'filh-toast';
    el.textContent = msg;
    const openDialogs = document.querySelectorAll('dialog[open]');
    const host = openDialogs.length > 0 ? openDialogs[openDialogs.length - 1] : document.body;
    host.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.remove();
    }, duration);
  }

  function createDrawerBackdrop(extraClass, onClose) {
    const useNativeDialog =
      typeof HTMLDialogElement !== 'undefined' &&
      typeof document.createElement('dialog').showModal === 'function';
    const backdrop = document.createElement(useNativeDialog ? 'dialog' : 'div');
    backdrop.className = `filh-drawer-backdrop ${useNativeDialog ? 'filh-native-dialog ' : ''}${extraClass}`;

    function close() {
      if (typeof onClose === 'function') onClose();
      if (useNativeDialog && backdrop.open) {
        try {
          backdrop.close();
        } catch (_) {}
      }
      backdrop.remove();
    }

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    if (useNativeDialog) {
      backdrop.addEventListener('cancel', (e) => {
        e.preventDefault();
        close();
      });
    }

    return {
      backdrop,
      close,
      open() {
        document.body.appendChild(backdrop);
        if (useNativeDialog) {
          try {
            backdrop.showModal();
          } catch (_) {}
        }
      }
    };
  }

  function getItemName(dressid) {
    const meta = state.siteData && state.siteData.metaDict[String(dressid)];
    return meta ? Parser.localize(meta.name, `#${dressid}`) : `#${dressid}`;
  }

  function quoteItem(dressid) {
    const name = getItemName(dressid);
    return I18n.isZh() ? `「${name}」` : `"${name}"`;
  }

  function getStyleName(styleId) {
    const d = state.siteData && state.siteData.styles[String(styleId)];
    return d ? Parser.localize(d, String(styleId)) : String(styleId);
  }

  function getLabelName(labelId) {
    const d = state.siteData && state.siteData.labels[String(labelId)];
    return d ? Parser.localize(d, String(labelId)) : String(labelId);
  }

  function joinLabels(labelIds) {
    const sep = I18n.isZh() ? '、' : ', ';
    return labelIds.map(getLabelName).join(sep);
  }

  function formatDatingStageName(dl) {
    const raw = Parser.localize(dl.name, '');
    const prefix = `${dl.mapid}-${dl.stageid}`;
    if (!raw) return prefix;
    if (raw.startsWith(prefix)) return raw;
    return `${prefix} ${raw}`;
  }

  function getDatingStars(score, stage) {
    if (!stage || (!stage.star1 && !stage.star2 && !stage.star3)) return -1;
    if (stage.star3 > 0 && score >= stage.star3) return 3;
    if (stage.star2 > 0 && score >= stage.star2) return 2;
    if (stage.star1 > 0 && score >= stage.star1) return 1;
    return 0;
  }

  function formatStarIcons(n) {
    if (n < 0) return '';
    return `${n}★`;
  }

  function renderDatingStarLine(oldScore, newScore, stage) {
    const oldS = getDatingStars(oldScore, stage);
    const newS = getDatingStars(newScore, stage);
    if (oldS < 0) return '';

    const s3Str = stage.star3 ? stage.star3.toLocaleString() : '';
    const starLabel = t('星级：', 'Stars: ', 'Số sao: ');
    if (oldS === 3) {
      const s3Note = s3Str ? t(`，3★线 ${s3Str}`, `, 3★ target ${s3Str}`, `, mốc 3★ ${s3Str}`) : '';
      return `<div style="margin-top:3px;color:#6b7280;">⭐ ${starLabel}${oldS}★ → ${newS}★${t(
        `（已满 3★${s3Note}）`,
        ` (Already 3★${s3Note})`,
        ` (Đã đạt 3★${s3Note})`
      )}</div>`;
    }
    const color = newS > oldS ? '#15803d' : '#b45309';
    const s3Note = s3Str ? t(`，3★线 ${s3Str}`, `, 3★ target ${s3Str}`, `, mốc 3★ ${s3Str}`) : '';
    return `<div style="margin-top:3px;color:${color};font-weight:700;">⭐ ${starLabel}${oldS}★ → ${newS}★${t(
      `（未满 3★${s3Note}）`,
      ` (Under 3★${s3Note})`,
      ` (Chưa đủ 3★${s3Note})`
    )}</div>`;
  }

  function extractDressIdFromElement(el) {
    if (!el) return null;
    if (el.dataset && el.dataset.item) {
      const idNum = parseInt(el.dataset.item, 10);
      if (!Number.isNaN(idNum) && idNum > 0) return idNum;
    }
    const img = el.querySelector('img[src*="outfits/"]');
    if (img) {
      const m = (img.getAttribute('src') || '').match(/outfits\/(\d+)\.png/);
      if (m) return parseInt(m[1], 10);
    }
    const bgEls = el.querySelectorAll('[style*="outfits/"]');
    for (const bg of bgEls) {
      const m = (bg.getAttribute('style') || '').match(/outfits\/(\d+)\.png/);
      if (m) return parseInt(m[1], 10);
    }
    const ownStyle = el.getAttribute('style') || '';
    const mSelf = ownStyle.match(/outfits\/(\d+)\.png/);
    if (mSelf) return parseInt(mSelf[1], 10);
    return null;
  }

  function extractV2DialogDressId(dialogEl) {
    if (!dialogEl) return null;
    const img =
      dialogEl.querySelector('header .head .portrait img[src*="outfits/"]') ||
      dialogEl.querySelector('header img[src*="outfits/"]');
    if (img) {
      const m = (img.getAttribute('src') || '').match(/outfits\/(\d+)\.png/);
      if (m) return parseInt(m[1], 10);
    }
    return null;
  }

  /**
   * Describe exactly what changed between baselineOutfit and withOutfit when equipping `cand`.
   */
  function describeOutfitDiff(cand, baselineOutfit, withOutfit) {
    const slot = cand.type;
    const slotName = I18n.getSlotName(slot);
    const dressLabel = I18n.getSlotName('dress');
    const parts = [];

    if (slot === 'dress') {
      if (baselineOutfit.dress) {
        parts.push(
          t(
            `替换原连身装${quoteItem(baselineOutfit.dress.dressid)}`,
            `Replaces Dress ${quoteItem(baselineOutfit.dress.dressid)}`,
            `Thay ${dressLabel} ${quoteItem(baselineOutfit.dress.dressid)}`
          )
        );
      } else if (baselineOutfit.top || baselineOutfit.bottom) {
        const tbNames = [baselineOutfit.top, baselineOutfit.bottom]
          .filter(Boolean)
          .map((x) => quoteItem(x.dressid))
          .join(' + ');
        parts.push(
          t(
            `由上下装 ${tbNames} 切换为本连身装`,
            `Switches from Top+Bottom (${tbNames}) to this Dress`,
            `Đổi từ Áo+Quần váy (${tbNames}) sang Đầm này`
          )
        );
      } else {
        parts.push(t('填补空缺的连身装槽位', 'Fills empty Dress slot', 'Lấp ô Đầm còn trống'));
      }
    } else if (slot === 'top' || slot === 'bottom') {
      const partnerSlot = slot === 'top' ? 'bottom' : 'top';
      const partnerName = withOutfit[partnerSlot]
        ? t(
            `（搭配${quoteItem(withOutfit[partnerSlot].dressid)}）`,
            ` (paired with ${quoteItem(withOutfit[partnerSlot].dressid)})`,
            ` (phối cùng ${quoteItem(withOutfit[partnerSlot].dressid)})`
          )
        : '';
      if (baselineOutfit.dress) {
        parts.push(
          t(
            `由连身装${quoteItem(baselineOutfit.dress.dressid)}切换为上下装${partnerName}`,
            `Switches from Dress ${quoteItem(baselineOutfit.dress.dressid)} to Top+Bottom${partnerName}`,
            `Đổi từ Đầm ${quoteItem(baselineOutfit.dress.dressid)} sang Áo+Quần váy${partnerName}`
          )
        );
      } else if (baselineOutfit[slot]) {
        parts.push(
          t(
            `替换原${slotName}${quoteItem(baselineOutfit[slot].dressid)}${partnerName}`,
            `Replaces ${slotName} ${quoteItem(baselineOutfit[slot].dressid)}${partnerName}`,
            `Thay ${slotName} ${quoteItem(baselineOutfit[slot].dressid)}${partnerName}`
          )
        );
      } else {
        parts.push(
          t(
            `填补空缺的${slotName}槽位${partnerName}`,
            `Fills empty ${slotName} slot${partnerName}`,
            `Lấp ô ${slotName} còn trống${partnerName}`
          )
        );
      }
    } else {
      if (baselineOutfit[slot]) {
        parts.push(
          t(
            `替换原${slotName}${quoteItem(baselineOutfit[slot].dressid)}`,
            `Replaces ${slotName} ${quoteItem(baselineOutfit[slot].dressid)}`,
            `Thay ${slotName} ${quoteItem(baselineOutfit[slot].dressid)}`
          )
        );
      } else {
        parts.push(
          t(
            `填补空缺的${slotName}槽位`,
            `Fills empty ${slotName} slot`,
            `Lấp ô ${slotName} còn trống`
          )
        );
      }
    }

    let shiftedOthers = 0;
    const allSlots = [...Optimizer.SLOTS, 'pose'];
    for (const s of allSlots) {
      if (s === slot) continue;
      if ((slot === 'dress' || slot === 'top' || slot === 'bottom') && (s === 'top' || s === 'bottom' || s === 'dress')) {
        continue;
      }
      const bId = baselineOutfit[s] ? baselineOutfit[s].dressid : null;
      const wId = withOutfit[s] ? withOutfit[s].dressid : null;
      if (bId !== wId) shiftedOthers++;
    }
    if (shiftedOthers > 0) {
      parts.push(
        t(
          `联动调整 ${shiftedOthers} 件其他部位以凑齐 Top-6 风格`,
          `synergy-adjusts ${shiftedOthers} other slot${shiftedOthers > 1 ? 's' : ''} for Top-6 styles`,
          `tối ưu đổi thêm ${shiftedOthers} phụ kiện khác để gom Top-6 kiểu dáng`
        )
      );
    }

    return parts.join(t('；', '; ', '; '));
  }

  /**
   * Read currently selected Styles & Labels from `/` Tag Explorer DOM.
   */
  function readTagExplorerSelection() {
    const styles = [];
    const labels = [];
    if (!state.siteData) return { styles, labels };

    const styleByText = new Map();
    for (const [id, names] of Object.entries(state.siteData.styles)) {
      for (const v of Object.values(names)) {
        if (v) styleByText.set(String(v).trim().toLowerCase(), parseInt(id, 10));
      }
    }
    const labelByText = new Map();
    for (const [id, names] of Object.entries(state.siteData.labels)) {
      for (const v of Object.values(names)) {
        if (v) labelByText.set(String(v).trim().toLowerCase(), parseInt(id, 10));
      }
    }

    document.querySelectorAll('.style-picker .selected-tags .selected-tag.style').forEach((el) => {
      const txt = (el.textContent || '').trim().toLowerCase();
      if (styleByText.has(txt)) styles.push(styleByText.get(txt));
    });
    document.querySelectorAll('.style-picker .selected-tags .selected-tag.label').forEach((el) => {
      const txt = (el.textContent || '').trim().toLowerCase();
      if (labelByText.has(txt)) labels.push(labelByText.get(txt));
    });

    return {
      styles: Array.from(new Set(styles)),
      labels: Array.from(new Set(labels))
    };
  }

  // ==================== Floating AssistiveTouch Toolbar (Edge-Snapping) ====================

  let toolbarEl = null;
  let _toolbarDragBound = false;

  function applyToolbarPosition(animate = false) {
    if (!toolbarEl) return;
    const side = state.settings.floatSide === 'left' ? 'left' : 'right';
    const topPct = Math.max(8, Math.min(86, Number(state.settings.floatTopPct) || 72));
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const isCollapsed = !!state.settings.collapsed;
    const rect = toolbarEl.getBoundingClientRect();
    const w = rect.width || (isCollapsed ? 48 : Math.min(272, vw - 16));
    const h = rect.height || (isCollapsed ? 48 : 340);
    const padX = isCollapsed ? 8 : 10;
    const leftPx = side === 'left' ? padX : Math.max(padX, vw - w - padX);
    let topPx = Math.round((topPct / 100) * vh - h / 2);
    const minTop = 52;
    const maxTop = Math.max(minTop, vh - h - (vw <= 640 ? 64 : 16));
    topPx = Math.max(minTop, Math.min(maxTop, topPx));

    toolbarEl.classList.toggle('filh-snapping', !!animate);
    toolbarEl.style.left = `${leftPx}px`;
    toolbarEl.style.top = `${topPx}px`;
    toolbarEl.style.right = 'auto';
    toolbarEl.style.bottom = 'auto';
    if (animate) {
      setTimeout(() => {
        if (toolbarEl) toolbarEl.classList.remove('filh-snapping');
      }, 240);
    }
  }

  function bindToolbarDrag() {
    if (!toolbarEl || _toolbarDragBound) return;
    _toolbarDragBound = true;

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;
    let activePointerId = null;
    let suppressNextClickUntil = 0;

    // Swallow trailing synthetic click events right after expanding the orb or ending a drag
    toolbarEl.addEventListener(
      'click',
      (e) => {
        if (Date.now() < suppressNextClickUntil) {
          e.stopPropagation();
          e.preventDefault();
        }
      },
      true
    );

    toolbarEl.addEventListener('pointerdown', (e) => {
      const isCollapsed = !!state.settings.collapsed;
      const inHeader = e.target && e.target.closest && e.target.closest('.filh-toolbar-header');
      const onCloseBtn = e.target && e.target.closest && e.target.closest('[data-action="toggle-collapse"]');
      if (!isCollapsed && (!inHeader || onCloseBtn)) return;

      dragging = true;
      moved = false;
      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      const rect = toolbarEl.getBoundingClientRect();
      origLeft = rect.left;
      origTop = rect.top;
      toolbarEl.classList.remove('filh-snapping');
      try {
        toolbarEl.setPointerCapture(e.pointerId);
      } catch (_) {}
    });

    toolbarEl.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== activePointerId) return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (!moved && Math.hypot(dx, dy) >= 6) {
        moved = true;
        toolbarEl.classList.add('filh-dragging');
      }
      if (!moved) return;

      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      const rect = toolbarEl.getBoundingClientRect();
      const nextLeft = Math.max(4, Math.min(vw - rect.width - 4, origLeft + dx));
      const nextTop = Math.max(8, Math.min(vh - rect.height - 8, origTop + dy));
      toolbarEl.style.left = `${nextLeft}px`;
      toolbarEl.style.top = `${nextTop}px`;
    });

    const finishDrag = (e) => {
      if (!dragging || e.pointerId !== activePointerId) return;
      dragging = false;
      activePointerId = null;
      toolbarEl.classList.remove('filh-dragging');
      try {
        toolbarEl.releasePointerCapture(e.pointerId);
      } catch (_) {}

      if (!moved) {
        // Treat clean tap on collapsed orb as expand, and block the trailing click from hitting inner buttons!
        if (state.settings.collapsed) {
          suppressNextClickUntil = Date.now() + 380;
          if (e && typeof e.preventDefault === 'function') e.preventDefault();
          state.settings.collapsed = false;
          Api.saveSettings(state.settings);
          renderToolbar();
        }
        return;
      }

      suppressNextClickUntil = Date.now() + 260;

      // Snap magnetically to nearest horizontal edge (left or right) like iPhone AssistiveTouch!
      const rect = toolbarEl.getBoundingClientRect();
      const vw = window.innerWidth || 1024;
      const vh = window.innerHeight || 768;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      state.settings.floatSide = centerX < vw / 2 ? 'left' : 'right';
      state.settings.floatTopPct = Math.max(8, Math.min(86, Math.round((centerY / vh) * 100)));
      Api.saveSettings(state.settings);
      applyToolbarPosition(true);
    };

    toolbarEl.addEventListener('pointerup', finishDrag);
    toolbarEl.addEventListener('pointercancel', finishDrag);
    window.addEventListener('resize', () => applyToolbarPosition(false));
  }

  function renderToolbar() {
    if (!toolbarEl) {
      toolbarEl = document.createElement('div');
      toolbarEl.className = 'filh-toolbar';
      document.body.appendChild(toolbarEl);
      bindToolbarDrag();
    }
    toolbarEl.classList.toggle('filh-collapsed', !!state.settings.collapsed);

    const v2 = isV2Site();
    const isExplore = location.pathname.startsWith('/explore');
    const isHome = location.pathname === '/' || location.pathname === '';

    let statusDot = 'warn';
    let statusText = t('正在加载数据...', 'Loading catalog...', 'Đang tải dữ liệu...');
    if (state.error) {
      statusDot = 'err';
      statusText = state.error;
    } else if (state.ready) {
      if (state.loggedIn) {
        statusDot = 'ok';
        statusText = t(
          `已同步衣柜 ${state.ownedIds.size} 件`,
          `Wardrobe: ${state.ownedIds.size} items`,
          `Tủ đồ: ${state.ownedIds.size} món`
        );
      } else {
        statusDot = 'warn';
        statusText = t('未登录账号（请先登录）', 'Not signed in', 'Chưa đăng nhập');
      }
    }

    if (state.settings.collapsed) {
      toolbarEl.title = t(
        '怦然助手（点击展开，按住拖动可吸附左右边）',
        'FiL Helper (Tap to open, drag to snap left/right)',
        'Trợ Lý FiL (Nhấn mở, kéo để dính cạnh trái/phải)'
      );
      toolbarEl.innerHTML = `
        <div class="filh-fab-inner">
          <span>✨</span>
          <span class="filh-fab-dot ${statusDot}"></span>
        </div>
      `;
      applyToolbarPosition(false);
      return;
    }

    toolbarEl.title = '';
    const totalDating = state.siteData ? state.siteData.datingLevels.length : 0;

    const primaryActionRow = v2
      ? isExplore
        ? `
          <div class="filh-btn-row">
            <button class="filh-btn filh-btn-primary" data-action="scan-explore" ${!state.ready ? 'disabled' : ''}>
              ${
                state.exploreScanActive
                  ? `🔄 ${t('刷新扫页角标', 'Re-scan Badges', 'Quét lại trang')}`
                  : `🔍 ${t('扫描本页涨分', 'Scan Page', 'Quét trang này')}`
              }
            </button>
            ${
              state.exploreScanActive
                ? `<button class="filh-btn filh-btn-secondary" data-action="clear-explore-badges" style="flex:0 0 auto;">✕</button>`
                : ''
            }
          </div>
        `
        : `
          <button class="filh-btn filh-btn-primary" style="width:100%;" data-action="open-optimizer" ${!state.ready ? 'disabled' : ''}>
            ⚡ ${t('查关卡最优 / 对比', 'Stage Optimal Solver', 'Tra bộ tối ưu')}
          </button>
        `
      : isExplore
      ? `
        <div class="filh-btn-row">
          <button class="filh-btn filh-btn-primary" data-action="scan-explore" ${!state.ready ? 'disabled' : ''}>
            ${
              state.exploreScanActive
                ? `🔄 ${t('刷新扫页角标', 'Re-scan Badges', 'Quét lại trang')}`
                : `🔍 ${t('扫描本页涨分', 'Scan Page', 'Quét trang này')}`
            }
          </button>
          ${
            state.exploreScanActive
              ? `<button class="filh-btn filh-btn-secondary" data-action="clear-explore-badges" style="flex:0 0 auto;">✕</button>`
              : `<button class="filh-btn filh-btn-secondary" data-action="open-optimizer" ${!state.ready ? 'disabled' : ''}>⚡ ${t('查关卡最优', 'Stage Best', 'Tra điểm ải')}</button>`
          }
        </div>
      `
      : `
        <div class="filh-btn-row">
          <button class="filh-btn filh-btn-primary" data-action="open-optimizer" ${!state.ready ? 'disabled' : ''}>⚡ ${t('算最优搭配', 'Best Outfit', 'Phối đồ tối ưu')}</button>
          ${
            isHome
              ? `<button class="filh-btn filh-btn-secondary" data-action="annotate-candidates" ${!state.ready ? 'disabled' : ''}>📊 ${t('标候选差值', 'Score Deltas', 'Chênh lệch điểm')}</button>`
              : `<button class="filh-btn filh-btn-secondary" data-action="open-optimizer" ${!state.ready ? 'disabled' : ''}>⚡ ${t('查关卡最优', 'Stage Best', 'Tra điểm ải')}</button>`
          }
        </div>
      `;

    toolbarEl.innerHTML = `
      <div class="filh-toolbar-header" title="${escapeHtml(
        t('按住标题栏拖动可贴靠左右边缘', 'Drag header to snap left or right edge', 'Kéo tiêu đề để dính cạnh trái hoặc phải')
      )}">
        <div class="filh-toolbar-title">
          <span>✨ ${t('怦然助手', 'FiL Helper', 'Trợ Lý Tủ Đồ')}</span>
        </div>
        <button type="button" class="filh-toolbar-close-btn" data-action="toggle-collapse" title="${escapeHtml(
          t('收起为边缘悬浮球', 'Collapse to edge button', 'Thu gọn thành nút nổi')
        )}">—</button>
      </div>
      <div class="filh-toolbar-body">
        <div class="filh-status-row">
          <span><span class="filh-status-dot ${statusDot}"></span>${escapeHtml(statusText)}</span>
          <button class="filh-btn filh-btn-secondary" style="padding:3px 7px;font-size:11px;" data-action="refresh" title="${escapeHtml(
            t('重新从账号同步衣柜', 'Re-sync wardrobe from your account', 'Đồng bộ lại tủ quần áo')
          )}">🔄</button>
        </div>

        ${primaryActionRow}

        <button class="filh-btn filh-btn-secondary" style="width:100%;" data-action="open-progress" ${!state.ready ? 'disabled' : ''}>
          📋 ${t('约会三星进度', '3★ Stage Progress', 'Tiến độ 3★ Ải')}${
            totalDating > 0
              ? t(
                  `（已3★ ${state.clearedIds.size}/${totalDating}）`,
                  ` (${state.clearedIds.size}/${totalDating})`,
                  ` (${state.clearedIds.size}/${totalDating})`
                )
              : ''
          }
        </button>

        ${
          isExplore
            ? `
          <div class="filh-select-row">
            <span>${t('角标判断范围：', 'Badge scope:', 'Phạm vi gắn nhãn:')}</span>
            <select class="filh-select" data-action="scan-filter">
              <option value="all" ${state.settings.scanFilter === 'all' ? 'selected' : ''}>${t('时装周 + 约会', 'Fashion Show + Dating', 'Tuần Lễ TT + Ải')}</option>
              <option value="fw" ${state.settings.scanFilter === 'fw' ? 'selected' : ''}>${t('仅时装周 (纯风格)', 'Fashion Show only', 'Chỉ Tuần Lễ TT')}</option>
              <option value="dating" ${state.settings.scanFilter === 'dating' ? 'selected' : ''}>${t('仅约会 (风格+标签)', 'Dating only', 'Chỉ Ải cốt truyện')}</option>
            </select>
          </div>
        `
            : ''
        }

        <label class="filh-toggle-row" title="${escapeHtml(
          t(
            '开启后，图鉴扫页与详情弹窗的约会判断只聚焦你尚未 3★ 通关的关卡',
            'When enabled, dating checks only focus on stages not yet cleared with 3★',
            'Khi bật, chỉ ưu tiên kiểm tra các ải chưa đạt 3★'
          )
        )}">
          <span>🎯 ${t('约会仅聚焦未三星关卡', 'Focus uncleared 3★ stages', 'Chỉ xem ải chưa đủ 3★')}</span>
          <input type="checkbox" data-action="toggle-focus-uncleared" ${state.settings.focusUncleared ? 'checked' : ''} />
        </label>

        <label class="filh-toggle-row" title="${escapeHtml(
          t(
            '开启后绝不向网站发送任何新增/删除衣柜请求，100%纯本地只读算分',
            'Disables all Add/Remove wardrobe requests (100% local read-only)',
            'Tắt hoàn toàn thao tác thêm/xóa tủ đồ (100% chỉ đọc cục bộ)'
          )
        )}">
          <span>🔒 ${t('只读安全模式（禁止改衣柜）', 'Read-only safe mode', 'Chế độ chỉ đọc an toàn')}</span>
          <input type="checkbox" data-action="toggle-readonly" ${state.settings.readOnly ? 'checked' : ''} />
        </label>

        <a class="filh-support-link" href="https://buymeacoffee.com/console.log.itsestee" target="_blank" rel="noopener noreferrer" title="${escapeHtml(
          t('觉得好用可以请作者喝杯咖啡，感谢支持！', 'Enjoying this helper? Buy me a coffee!', 'Thấy hữu ích? Ủng hộ tác giả ly cà phê nhé!')
        )}">
          ☕ ${t('觉得好用？请作者喝杯咖啡', 'Enjoying this? Buy me a coffee', 'Ủng hộ tác giả ly cà phê')}
        </a>
      </div>
    `;

    const collapseBtn = toolbarEl.querySelector('[data-action="toggle-collapse"]');
    if (collapseBtn) {
      collapseBtn.onclick = (e) => {
        e.stopPropagation();
        state.settings.collapsed = true;
        Api.saveSettings(state.settings);
        renderToolbar();
      };
    }

    const refreshBtn = toolbarEl.querySelector('[data-action="refresh"]');
    if (refreshBtn) {
      refreshBtn.onclick = async () => {
        await refreshWardrobe(true);
      };
    }

    const scanBtn = toolbarEl.querySelector('[data-action="scan-explore"]');
    if (scanBtn) {
      scanBtn.onclick = () => {
        state.exploreScanActive = true;
        scanExplorePage(true);
      };
    }

    const clearBadgesBtn = toolbarEl.querySelector('[data-action="clear-explore-badges"]');
    if (clearBadgesBtn) {
      clearBadgesBtn.onclick = () => {
        state.exploreScanActive = false;
        state.lastScanSummary = '';
        document.querySelectorAll('.filh-card-badge').forEach((el) => el.remove());
        renderToolbar();
      };
    }

    const optBtn = toolbarEl.querySelector('[data-action="open-optimizer"]');
    if (optBtn) {
      optBtn.onclick = () => openOptimalDrawer();
    }

    const candBtn = toolbarEl.querySelector('[data-action="annotate-candidates"]');
    if (candBtn) {
      candBtn.onclick = () => annotateTagExplorerCandidates(true);
    }

    const progBtn = toolbarEl.querySelector('[data-action="open-progress"]');
    if (progBtn) {
      progBtn.onclick = () => openProgressDrawer();
    }

    const focusCheck = toolbarEl.querySelector('[data-action="toggle-focus-uncleared"]');
    if (focusCheck) {
      focusCheck.onchange = (e) => {
        state.settings.focusUncleared = !!e.target.checked;
        syncStageProgress();
        showToast(
          state.settings.focusUncleared
            ? t('🎯 已开启「约会仅聚焦未三星关卡」', '🎯 Now focusing only on uncleared 3★ stages', '🎯 Đang chỉ lọc các ải chưa đủ 3★')
            : t('已切换为显示全部带标签约会关卡', 'Showing all labeled dating stages', 'Đang hiển thị tất cả ải có nhãn')
        );
      };
    }

    const filterSel = toolbarEl.querySelector('[data-action="scan-filter"]');
    if (filterSel) {
      filterSel.onchange = (e) => {
        state.settings.scanFilter = e.target.value;
        Api.saveSettings(state.settings);
        if (state.exploreScanActive || document.querySelector('.filh-card-badge')) {
          scanExplorePage(false);
        }
      };
    }

    const roCheck = toolbarEl.querySelector('[data-action="toggle-readonly"]');
    if (roCheck) {
      roCheck.onchange = (e) => {
        state.settings.readOnly = !!e.target.checked;
        Api.saveSettings(state.settings);
        showToast(
          state.settings.readOnly
            ? t('🔒 已开启只读安全模式（不会发送任何修改衣柜请求）', '🔒 Read-only mode ON (no wardrobe writes)', '🔒 Đã bật chế độ chỉ đọc (không sửa tủ đồ)')
            : t('✅ 已开启快捷入库按钮（仅手动点击触发）', '✅ Quick Add/Remove wardrobe buttons enabled', '✅ Đã bật nút thêm/xóa nhanh tủ đồ')
        );
        if (state.settings.readOnly) {
          document.querySelectorAll('.filh-card-quickbtn').forEach((el) => el.remove());
        }
        if (state.exploreScanActive || document.querySelector('.filh-card-badge')) {
          scanExplorePage(false);
        } else if (isV2Site() && location.pathname.startsWith('/explore')) {
          badgeNewVirtualizedCards();
        }
        refreshOpenModalPanel();
      };
    }

    applyToolbarPosition(false);
  }

  // ==================== /explore Batch Page Scanner (v1 + v2 Virtualized) ====================

  function isMiniV2Card(card) {
    if (!card) return false;
    const w = card.offsetWidth || card.getBoundingClientRect().width || 0;
    return w > 0 && w < 76;
  }

  function createUpgradeBadgeForItem(dressid, isV2, isMini = false) {
    const filter = state.settings.scanFilter;
    const summary = state.evaluator.evaluateItemSummary(dressid);
    if (!summary) return null;

    const realFw = summary.maxFwDelta;
    const realDating = summary.maxDatingStageDelta;
    const selfPure = summary.ownPureDelta > 0 ? summary.ownPureDelta : 0;
    const selfLabel = summary.ownLabelDelta > 0 ? summary.ownLabelDelta : 0;

    const showFw = filter !== 'dating' && realFw > 0;
    const showDating = filter !== 'fw' && realDating > 0;
    const showSelfBonus =
      (filter !== 'dating' && selfPure > 0) || (filter !== 'fw' && selfLabel > 0);

    const badge = document.createElement('div');
    badge.className = isMini
      ? 'filh-card-badge filh-v2-badge filh-mini-dot'
      : isV2
      ? 'filh-card-badge filh-v2-badge'
      : 'filh-card-badge';
    badge.dataset.dressid = String(dressid);
    badge.dataset.mini = isMini ? '1' : '0';

    let kind = 'skip';
    if (showFw && showDating) {
      kind = 'both';
      badge.classList.add('both');
      badge.textContent = isMini ? '' : t('双涨', 'Both+', 'Tăng kép');
      badge.title = t(
        `时装周 +${realFw} / 约会关卡 +${realDating}`,
        `Fashion Show +${realFw} / Dating +${realDating}`,
        `Tuần Lễ TT +${realFw} / Ải +${realDating}`
      );
    } else if (showFw) {
      kind = 'fw';
      badge.classList.add('fw');
      badge.textContent = isMini ? '' : t('时装周', 'FW+', 'Tuần Lễ+');
      badge.title = t(`时装周最高 +${realFw}`, `Fashion Show max +${realFw}`, `Tuần Lễ Thời Trang tối đa +${realFw}`);
    } else if (showDating) {
      kind = 'dating';
      badge.classList.add('dating');
      badge.textContent = isMini ? '' : t('约会', 'Date+', 'Ải+');
      badge.title = t(`约会关卡最高 +${realDating}`, `Dating stage max +${realDating}`, `Ải cốt truyện tối đa +${realDating}`);
    } else if (showSelfBonus) {
      kind = 'bonus';
      badge.classList.add('bonus');
      badge.textContent = isMini ? '' : t('加分', 'Tag+', 'Cộng điểm');
      const tipParts = [];
      if (selfPure > 0) tipParts.push(t(`自身纯风格 +${selfPure}`, `Own styles +${selfPure}`, `Kiểu dáng riêng +${selfPure}`));
      if (selfLabel > 0) tipParts.push(t(`自身风格+标签 +${selfLabel}`, `Own styles+labels +${selfLabel}`, `Kiểu dáng+Nhãn riêng +${selfLabel}`));
      badge.title = t(
        `现有主题/关卡无涨分，但${tipParts.join('、')}`,
        `No stage upgrade, but ${tipParts.join(', ')}`,
        `Chưa tăng điểm ải hiện có, nhưng ${tipParts.join(', ')}`
      );
    } else {
      badge.classList.add('skip');
      badge.textContent = isMini ? '' : t('已有平替', 'Skip', 'Bỏ qua');
      badge.title = t('未拥有（已有平替，可省钱）', 'Unowned (Skip — already covered)', 'Chưa sở hữu (Bỏ qua)');
    }

    return { badge, kind, realFw, realDating };
  }

  function createQuickWardrobeBtn(dressid, owned, v2) {
    // On v2, parent card is a <button>, so use <span role="button"> to avoid invalid nested <button>
    const qbtn = document.createElement(v2 ? 'span' : 'button');
    if (v2) {
      qbtn.setAttribute('role', 'button');
      qbtn.setAttribute('tabindex', '0');
    }
    qbtn.className = `filh-card-quickbtn ${v2 ? 'filh-v2-quickbtn ' : ''}${owned ? 'owned' : 'add'}`;
    qbtn.dataset.dressid = String(dressid);
    qbtn.dataset.owned = owned ? '1' : '0';
    qbtn.textContent = owned ? '✓' : '+';
    qbtn.title = owned
      ? t('已在衣柜（点击移出）', 'In wardrobe (click to remove)', 'Đã có trong tủ (nhấn để xóa)')
      : t('一键加入我的衣柜', 'Add to My Wardrobe', 'Thêm vào Tủ quần áo của tôi');
    const swallow = (e) => {
      e.stopPropagation();
      e.preventDefault();
    };
    if (v2) {
      qbtn.addEventListener('pointerdown', swallow);
      qbtn.addEventListener('mousedown', swallow);
      qbtn.addEventListener('mouseup', swallow);
    }
    qbtn.onclick = async (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (qbtn.dataset.busy === '1') return;
      await handleWardrobeToggle(dressid, qbtn);
    };
    return qbtn;
  }

  function scanExplorePage(notifyEmpty = true) {
    if (!state.ready || !state.evaluator) return;
    const v2 = isV2Site();
    const cards = v2
      ? Array.from(document.querySelectorAll('main button[data-item], section button[data-item], article button[data-item]')).filter(
          (el) => !el.closest('dialog')
        )
      : Array.from(document.querySelectorAll('.selected-outfit .outfit-item'));

    if (cards.length === 0) {
      if (notifyEmpty) {
        showToast(
          t(
            '当前页面没有检测到服饰卡片，请切换到图鉴分类页',
            'No outfit cards found on this page.',
            'Không tìm thấy thẻ trang phục nào trên trang này.'
          )
        );
      }
      return;
    }

    const t0 = performance.now();
    let totalUnowned = 0;
    let worthCount = 0;
    let bonusCount = 0;
    let fwWorthCount = 0;
    let datingWorthCount = 0;

    cards.forEach((card) => {
      const dressid = extractDressIdFromElement(card);
      if (!dressid) return;

      const isMini = v2 && isMiniV2Card(card);
      const picTarget = v2
        ? card.querySelector('.tile .picture') || card.querySelector('.picture') || card
        : card;
      card.querySelectorAll('.filh-card-badge, .filh-card-quickbtn').forEach((el) => el.remove());

      const owned = state.ownedIds.has(dressid);

      if (v2) {
        if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
        if (picTarget && getComputedStyle(picTarget).position === 'static') {
          picTarget.style.position = 'relative';
        }
      }

      // Quick + button:
      // - On v1: show + / ✓ on all cards when not Read-Only
      // - On v2: show + only on full-size unowned cards (skip tiny collapsed suit thumbnails & skip redundant ✓ on owned cards since v2 shows its own hanger icon)
      if (!state.settings.readOnly && state.loggedIn) {
        if (!v2 || (!owned && !isMini)) {
          picTarget.appendChild(createQuickWardrobeBtn(dressid, owned, v2));
        }
      }

      if (owned) return;
      totalUnowned++;

      const built = createUpgradeBadgeForItem(dressid, v2, isMini);
      if (!built) return;
      if (built.realFw > 0) fwWorthCount++;
      if (built.realDating > 0) datingWorthCount++;
      if (built.kind === 'both' || built.kind === 'fw' || built.kind === 'dating') worthCount++;
      else if (built.kind === 'bonus') bonusCount++;

      card.appendChild(built.badge);
    });

    renderToolbar();
  }

  /**
   * Incrementally attach quick +/✓ buttons and (when scanning) upgrade badges on /explore cards (both v1 & v2).
   */
  function badgeNewVirtualizedCards() {
    if (!state.ready || !state.evaluator) return;
    if (!location.pathname.startsWith('/explore')) return;
    const v2 = isV2Site();
    const cards = v2
      ? document.querySelectorAll('main button[data-item], section button[data-item], article button[data-item]')
      : document.querySelectorAll('.selected-outfit .outfit-item');
    const showQuick = !state.settings.readOnly && state.loggedIn;

    cards.forEach((card) => {
      if (v2 && card.closest('dialog')) return;
      const dressid = extractDressIdFromElement(card);
      if (!dressid) return;
      const isMini = v2 && isMiniV2Card(card);
      const picTarget = v2
        ? card.querySelector('.tile .picture') || card.querySelector('.picture') || card
        : card;
      const owned = state.ownedIds.has(dressid);

      const wantQuickBtn = showQuick && (!v2 || (!owned && !isMini));
      if (wantQuickBtn) {
        const existingBtn = card.querySelector('.filh-card-quickbtn');
        if (
          !existingBtn ||
          existingBtn.dataset.dressid !== String(dressid) ||
          existingBtn.dataset.owned !== (owned ? '1' : '0')
        ) {
          if (existingBtn) existingBtn.remove();
          if (v2 && picTarget && getComputedStyle(picTarget).position === 'static') {
            picTarget.style.position = 'relative';
          }
          picTarget.appendChild(createQuickWardrobeBtn(dressid, owned, v2));
        }
      } else {
        card.querySelectorAll('.filh-card-quickbtn').forEach((el) => el.remove());
      }

      if (!state.exploreScanActive) return;
      const existing = card.querySelector('.filh-card-badge');
      if (owned) {
        if (existing) existing.remove();
        return;
      }
      if (existing && existing.dataset.dressid === String(dressid) && existing.dataset.mini === (isMini ? '1' : '0')) {
        return;
      }
      if (existing) existing.remove();
      const built = createUpgradeBadgeForItem(dressid, v2, isMini);
      if (!built) return;
      if (v2 && getComputedStyle(card).position === 'static') {
        card.style.position = 'relative';
      }
      card.appendChild(built.badge);
    });
  }

  // ==================== Detail Modal Decision Panel ====================

  let _activeModalDressId = null;

  function renderModalDecisionPanel(getwayBox, dressid) {
    if (!state.ready || !state.evaluator) return;
    const evalData = state.evaluator.evaluateItemFull(dressid);
    if (!evalData) return;

    _activeModalDressId = dressid;
    const existing = getwayBox.querySelector('.filh-modal-panel');
    if (existing) existing.remove();

    const panel = document.createElement('div');
    panel.className = 'filh-modal-panel';
    panel.dataset.dressid = String(dressid);

    const {
      cand,
      owned,
      ownTop2Styles,
      ownLabels,
      fwUpgrades,
      fwClosest,
      ownPureEval,
      ownLabelEval,
      datingUpgrades,
      datingClosest,
      maxFwDelta,
      maxDatingStageDelta,
      maxDatingDelta
    } = evalData;

    const top2Text = ownTop2Styles.map(getStyleName).join(' + ');
    const labelsText = ownLabels.length > 0 ? joinLabels(ownLabels) : t('无标签', 'No Label', 'Không nhãn');

    const hasRealUpgrade = fwUpgrades.length > 0 || datingUpgrades.length > 0;
    const hasOnlySelfBonus =
      !hasRealUpgrade &&
      (ownPureEval.delta > 0 || (ownLabels.length > 0 && ownLabelEval.delta > 0));

    let verdictClass = owned
      ? 'owned'
      : hasRealUpgrade
      ? 'buy'
      : hasOnlySelfBonus
      ? 'bonus'
      : 'skip';
    let verdictTitle = '';
    if (owned) {
      verdictTitle = t(
        '✅ 你已拥有这件服饰（以下为当前配装强度参考）',
        '✅ You already own this item (reference comparison below)',
        '✅ Bạn đã sở hữu món này (so sánh tham khảo bên dưới)'
      );
    } else if (!state.loggedIn) {
      verdictTitle = t(
        '⚠️ 尚未登录账号：请先登录网站账号以对比你自己的衣柜',
        '⚠️ Not signed in: sign in to compare against your own wardrobe',
        '⚠️ Chưa đăng nhập: hãy đăng nhập để so sánh với tủ đồ của bạn'
      );
    } else if (hasRealUpgrade) {
      verdictTitle = t(
        '🟢 建议入手！装进整套 13 部位后可打破你当前衣柜最高分',
        '🟢 Worth buying! Upgrades your 13-slot global max outfit score',
        '🟢 Đáng mua! Tăng Điểm tổng hợp cao nhất toàn bộ 13 món'
      );
    } else if (hasOnlySelfBonus) {
      verdictTitle = t(
        '🟠 仅自身主风格(+标签)加分：现有时装周主题与约会关卡均无涨分，可按需备选',
        '🟠 Own-tag bonus only: no current Fashion Show or Dating stage upgrades',
        '🟠 Chỉ cộng điểm bộ kiểu dáng/nhãn riêng: chưa tăng điểm Tuần Lễ TT hay Ải hiện tại'
      );
    } else {
      verdictTitle = t(
        '⚪ 可以省钱：全部 64 个时装周主题、约会关卡及自身主风格+标签均无提升',
        '⚪ Safe to skip: no upgrade across all Fashion Shows, Dating stages, or own tags',
        '⚪ Có thể bỏ qua: không tăng điểm ở Tuần Lễ TT, Ải cốt truyện hay nhãn riêng'
      );
    }

    const fwChip =
      fwUpgrades.length > 0
        ? `<span class="filh-chip green">🏆 ${t(
            `时装周：${fwUpgrades.length} 主题涨分 (最高 +${maxFwDelta})`,
            `Fashion Show: ${fwUpgrades.length} themes (max +${maxFwDelta})`,
            `Tuần Lễ TT: ${fwUpgrades.length} chủ đề (tối đa +${maxFwDelta})`
          )}</span>`
        : ownPureEval.delta > 0
        ? `<span class="filh-chip amber">✨ ${t(`自身纯风格：+${ownPureEval.delta}`, `Own Styles: +${ownPureEval.delta}`, `Kiểu dáng riêng: +${ownPureEval.delta}`)}</span>`
        : `<span class="filh-chip gray">🏆 ${t('时装周：无提升', 'Fashion Show: No upgrade', 'Tuần Lễ TT: Không tăng')}</span>`;

    const datingChip =
      datingUpgrades.length > 0
        ? `<span class="filh-chip pink">💕 ${t(
            `约会关卡：${datingUpgrades.length} 关涨分 (最高 +${maxDatingStageDelta})`,
            `Dating: ${datingUpgrades.length} stages (max +${maxDatingStageDelta})`,
            `Ải: ${datingUpgrades.length} ải tăng điểm (tối đa +${maxDatingStageDelta})`
          )}</span>`
        : ownLabels.length > 0 && ownLabelEval.delta > 0
        ? `<span class="filh-chip amber">✨ ${t(`自身风格+标签：+${ownLabelEval.delta}`, `Own Styles+Labels: +${ownLabelEval.delta}`, `Kiểu dáng+Nhãn riêng: +${ownLabelEval.delta}`)}</span>`
        : `<span class="filh-chip gray">💕 ${t('约会/标签：无提升', 'Dating: No upgrade', 'Ải/Nhãn: Không tăng')}</span>`;

    const defaultTab = fwUpgrades.length > 0 || maxDatingDelta === 0 ? 'fw' : 'dating';

    function renderBodyCompareHtml(bc, titleLabel) {
      if (!bc) return '';
      const noneTxt = t('无', 'None', 'Không có');
      const pairNames =
        bc.ownedPairItems.length > 0
          ? bc.ownedPairItems.map((x) => escapeHtml(quoteItem(x.dressid))).join(' + ')
          : noneTxt;
      const dressName = bc.ownedDressItem
        ? escapeHtml(quoteItem(bc.ownedDressItem.dressid))
        : noneTxt;
      const candNames = bc.candBodyItems.map((x) => escapeHtml(quoteItem(x.dressid))).join(' + ');
      const deltaStr = bc.bodyDelta > 0 ? '+' + bc.bodyDelta : bc.bodyDelta;
      return `
        <div class="filh-body-box">
          <strong>👗 ${t(
            `连身装 vs 上下装专项对比（${escapeHtml(titleLabel)}）：`,
            `Dress vs Top+Bottom (${escapeHtml(titleLabel)}):`,
            `So sánh Đầm vs Áo+Quần váy (${escapeHtml(titleLabel)}):`
          )}</strong><br/>
          • ${t('你现有最强连身装：', 'Your best Dress: ', 'Đầm mạnh nhất hiện có: ')}${dressName} = <b>${bc.ownedDressScore}</b>${t(' 分', '', ' đ')}<br/>
          • ${t('你现有最强上下装：', 'Your best Top+Bottom: ', 'Áo+Quần váy mạnh nhất: ')}${pairNames} = <b>${bc.ownedPairScore}</b>${t(' 分', '', ' đ')}<br/>
          • ${t('买入此件最优穿法：', 'Best with this item: ', 'Cách phối tối ưu với món này: ')}${candNames} = <b>${bc.candBodyScore}</b>${t(' 分', '', ' đ')}
          ${t('（净差 ', ' (diff ', ' (chênh ')}<span class="${bc.bodyDelta > 0 ? 'filh-delta-pos' : 'filh-delta-neg'}">${deltaStr}</span>${t('）', ')', ')')}
        </div>
      `;
    }

    const clickHint = t(
      '👆 点击查看最高分全部 13 部位搭配 ▸',
      '👆 Click to view full 13-slot optimal outfit ▸',
      '👆 Nhấn để xem bộ 13 món điểm cao nhất ▸'
    );

    // Tab 1: Fashion Week
    let fwTabHtml = '';
    fwTabHtml += `
      <div class="filh-row-card filh-clickable" data-open-kind="custom" data-styles="${ownTop2Styles.join(',')}" data-labels="" data-title="${escapeHtml(
        t(`纯主风格：${top2Text}`, `Own Top-2 Styles: ${top2Text}`, `2 Kiểu dáng chính: ${top2Text}`)
      )}" style="background:#f8f5ff;border-color:#ddd0f7;margin-bottom:7px;">
        <div class="filh-row-top">
          <span>📌 ${t(
            `自身前 2 主风格纯风格测试（${escapeHtml(top2Text)}）`,
            `Own Top-2 Styles Only (${escapeHtml(top2Text)})`,
            `Kiểm tra 2 kiểu dáng chính (${escapeHtml(top2Text)})`
          )}</span>
          <span class="${ownPureEval.delta > 0 ? 'filh-delta-pos' : 'filh-delta-neg'}">
            ${ownPureEval.baselineScore} → ${ownPureEval.withScore} (${
              ownPureEval.delta > 0 ? '+' + ownPureEval.delta : ownPureEval.delta
            })
          </span>
        </div>
        <div class="filh-row-sub">${escapeHtml(
          describeOutfitDiff(cand, ownPureEval.baselineOutfit, ownPureEval.withOutfit)
        )}</div>
        <div class="filh-row-hint">${clickHint}</div>
      </div>
    `;
    if (ownPureEval.bodyCompare) {
      fwTabHtml += renderBodyCompareHtml(
        ownPureEval.bodyCompare,
        t(`纯风格 ${top2Text}`, `Styles ${top2Text}`, `Kiểu dáng ${top2Text}`)
      );
    }

    if (fwUpgrades.length > 0) {
      fwTabHtml += `<div class="filh-list">`;
      for (const rec of fwUpgrades) {
        const stText = rec.stage.styles.map(getStyleName).join(' + ');
        fwTabHtml += `
          <div class="filh-row-card filh-clickable" data-open-kind="fs" data-stage-id="${rec.stage.id}">
            <div class="filh-row-top">
              <span>🏆 ${escapeHtml(Parser.localize(rec.stage.name))} <small style="color:#7c6d96">[${escapeHtml(stText)}]</small></span>
              <span class="filh-delta-pos">+${rec.delta} <small style="color:#625678;font-weight:500">(${rec.baselineScore}→${rec.withScore})</small></span>
            </div>
            <div class="filh-row-sub">${escapeHtml(
              describeOutfitDiff(cand, rec.baselineOutfit, rec.withOutfit)
            )}</div>
            <div class="filh-row-hint">${clickHint}</div>
          </div>
        `;
      }
      fwTabHtml += `</div>`;
    } else {
      fwTabHtml += `<div style="color:#6b7280;margin:4px 0 6px;">${t(
        `在全部 ${state.siteData.fashionShows.length} 个时装周主题中均无法超过你现有衣柜最高分。最接近的 3 个主题（点击可看当前最高分全套搭配）：`,
        `No upgrade across all ${state.siteData.fashionShows.length} Fashion Show themes. Closest 3 themes (click to inspect):`,
        `Không vượt điểm ở cả ${state.siteData.fashionShows.length} chủ đề Tuần Lễ Thời Trang. 3 chủ đề gần nhất (nhấn để xem):`
      )}</div><div class="filh-list">`;
      for (const rec of fwClosest) {
        const stText = rec.stage.styles.map(getStyleName).join(' + ');
        fwTabHtml += `
          <div class="filh-row-card filh-clickable" data-open-kind="fs" data-stage-id="${rec.stage.id}">
            <div class="filh-row-top">
              <span>${escapeHtml(Parser.localize(rec.stage.name))} <small style="color:#7c6d96">[${escapeHtml(stText)}]</small></span>
              <span class="filh-delta-neg">${rec.delta === 0 ? t('持平 (0)', 'Tie (0)', 'Hòa (0)') : rec.delta} <small>(${rec.baselineScore} vs ${rec.withScore})</small></span>
            </div>
            <div class="filh-row-sub">${escapeHtml(
              describeOutfitDiff(cand, rec.baselineOutfit, rec.withOutfit)
            )}</div>
            <div class="filh-row-hint">${clickHint}</div>
          </div>
        `;
      }
      fwTabHtml += `</div>`;
    }

    // Tab 2: Dating / Label-matching scenarios
    let datingTabHtml = '';
    datingTabHtml += `
      <div class="filh-focus-banner ${state.settings.focusUncleared ? 'active' : ''}">
        <span>${
          state.settings.focusUncleared
            ? t(
                `🎯 已开启「仅看未三星约会关卡」（已过滤 ${state.clearedIds.size} 个已3★关）`,
                `🎯 Focusing on uncleared 3★ stages (${state.clearedIds.size} cleared hidden)`,
                `🎯 Đang chỉ lọc ải chưa đủ 3★ (đã ẩn ${state.clearedIds.size} ải 3★)`
              )
            : t(
                '📋 当前显示全部带标签约会关卡（未三星优先置顶）',
                '📋 Showing all labeled dating stages (uncleared first)',
                '📋 Hiển thị tất cả ải có nhãn (ưu tiên ải chưa đủ 3★ lên đầu)'
              )
        }</span>
        <button class="filh-btn filh-btn-secondary" style="padding:3px 8px;font-size:11px;flex-shrink:0;" data-action="modal-open-progress">${t('管理三星进度', '3★ Progress', 'Tiến độ 3★')}</button>
      </div>
    `;
    datingTabHtml += `
      <div class="filh-row-card filh-clickable" data-open-kind="custom" data-styles="${ownTop2Styles.join(',')}" data-labels="${ownLabels.join(',')}" data-title="${escapeHtml(
        t(
          `主风格+标签：${top2Text} · ${labelsText}`,
          `Own Styles + Labels: ${top2Text} · ${labelsText}`,
          `Kiểu dáng + Nhãn riêng: ${top2Text} · ${labelsText}`
        )
      )}" style="background:#fdf2f8;border-color:#fbcfe8;margin-bottom:7px;">
        <div class="filh-row-top">
          <span>🏷️ ${t(
            `自身主风格 + 标签测试（${escapeHtml(top2Text)} · ${escapeHtml(labelsText)}）`,
            `Own Top-2 Styles + Labels (${escapeHtml(top2Text)} · ${escapeHtml(labelsText)})`,
            `Kiểm tra Kiểu dáng + Nhãn riêng (${escapeHtml(top2Text)} · ${escapeHtml(labelsText)})`
          )}</span>
          <span class="${ownLabelEval.delta > 0 ? 'filh-delta-pos' : 'filh-delta-neg'}">
            ${ownLabelEval.baselineScore} → ${ownLabelEval.withScore} (${
              ownLabelEval.delta > 0 ? '+' + ownLabelEval.delta : ownLabelEval.delta
            })
          </span>
        </div>
        <div class="filh-row-sub">${escapeHtml(
          describeOutfitDiff(cand, ownLabelEval.baselineOutfit, ownLabelEval.withOutfit)
        )}</div>
        <div class="filh-row-hint">${clickHint}</div>
      </div>
    `;
    if (ownLabelEval.bodyCompare) {
      datingTabHtml += renderBodyCompareHtml(ownLabelEval.bodyCompare, `${top2Text} + ${labelsText}`);
    }

    if (datingUpgrades.length > 0) {
      const showLimit = 25;
      const limitHint =
        datingUpgrades.length > showLimit
          ? t(`，当前显示前 ${showLimit} 关`, `, showing top ${showLimit}`, `, hiển thị ${showLimit} ải đầu`)
          : '';
      const listScopeText = state.settings.focusUncleared
        ? t('实测可涨分的未三星约会关卡', 'Uncleared Dating stages upgraded', 'Các ải chưa đủ 3★ được tăng điểm')
        : t('实测可涨分的带标签约会关卡', 'Labeled Dating stages upgraded', 'Các ải có nhãn được tăng điểm');
      datingTabHtml += `<div style="font-weight:600;margin:6px 0 4px;">${t(
        `${listScopeText}（共 ${datingUpgrades.length} 关${limitHint}，点击可看全套搭配）：`,
        `${listScopeText} (${datingUpgrades.length} total${limitHint}, click to inspect):`,
        `${listScopeText} (tổng ${datingUpgrades.length} ải${limitHint}, nhấn để xem):`
      )}</div><div class="filh-list">`;
      for (const rec of datingUpgrades.slice(0, showLimit)) {
        const partner = I18n.getPartnerName(rec.stage.prinid);
        const stageName = formatDatingStageName(rec.stage);
        const stText = rec.stage.styles.map(getStyleName).join('+');
        const lbText = joinLabels(rec.stage.labels);
        const lbHtml =
          rec.stage.labels.length > 0
            ? `<span class="filh-hl">${t('标签：', 'Label: ', 'Nhãn: ')}${escapeHtml(lbText)}</span>`
            : '';
        const star3Tag = rec.crossesStar3
          ? `<span class="filh-chip green" style="margin-left:4px;">⭐ ${t('可冲 3★!', 'Reaches 3★!', 'Đạt 3★!')}</span>`
          : '';
        const clearedTag = rec.isCleared
          ? `<span class="filh-chip gray" style="margin-left:4px;">✅ ${t('已三星', '3★ Done', 'Đã 3★')}</span>`
          : '';
        const starLineHtml = renderDatingStarLine(rec.baselineScore, rec.withScore, rec.stage);
        datingTabHtml += `
          <div class="filh-row-card filh-clickable" data-open-kind="dl" data-stage-id="${rec.stage.id}">
            <div class="filh-row-top">
              <span>💕 ${escapeHtml(partner)} ${escapeHtml(stageName)} ${star3Tag}${clearedTag}</span>
              <span class="filh-delta-pos">+${rec.delta} <small style="color:#625678;font-weight:500">(${rec.baselineScore}→${rec.withScore})</small></span>
            </div>
            <div class="filh-row-sub">
              ${t('要求：', 'Req: ', 'Yêu cầu: ')}${escapeHtml(stText)}${lbHtml}
              ${starLineHtml}
              <div style="margin-top:2px;">${escapeHtml(describeOutfitDiff(cand, rec.baselineOutfit, rec.withOutfit))}</div>
            </div>
            <div class="filh-row-hint">${clickHint}</div>
          </div>
        `;
      }
      datingTabHtml += `</div>`;
    } else if (!state.settings.focusUncleared && ownLabels.length === 0) {
      datingTabHtml += `<div style="color:#6b7280;margin-top:6px;">${t(
        '这件服饰没有特殊标签，主要看「时装周（纯风格）」表现即可。',
        'This item has no special label—check the Fashion Show (styles-only) tab.',
        'Trang phục này không có nhãn đặc biệt—chỉ cần xem tab Tuần Lễ Thời Trang.'
      )}</div>`;
    } else {
      const emptyMsg = state.settings.focusUncleared
        ? t(
            '在你尚未 3★ 通关的约会关卡中，该服饰均无额外涨分。最接近的未三星关卡（点击可看全套搭配）：',
            'No upgrades among your uncleared 3★ dating stages. Closest uncleared stages:',
            'Không tăng điểm ở các ải chưa đủ 3★ của bạn. Các ải gần nhất:'
          )
        : t(
            '在现有已收录的带标签约会关卡中，该服饰均无额外涨分。最接近的关卡（点击可看全套搭配）：',
            'No upgrades among labeled dating stages. Closest stages:',
            'Không tăng điểm ở các ải có nhãn hiện có. Các ải gần nhất:'
          );
      datingTabHtml += `<div style="color:#6b7280;margin:4px 0 6px;">${emptyMsg}</div><div class="filh-list">`;
      for (const rec of datingClosest) {
        const partner = I18n.getPartnerName(rec.stage.prinid);
        const stageName = formatDatingStageName(rec.stage);
        const clearedTag = rec.isCleared
          ? `<span class="filh-chip gray" style="margin-left:4px;">✅ ${t('已三星', '3★ Done', 'Đã 3★')}</span>`
          : '';
        const starLineHtml = renderDatingStarLine(rec.baselineScore, rec.withScore, rec.stage);
        datingTabHtml += `
          <div class="filh-row-card filh-clickable" data-open-kind="dl" data-stage-id="${rec.stage.id}">
            <div class="filh-row-top">
              <span>${escapeHtml(partner)} ${escapeHtml(stageName)} ${clearedTag}</span>
              <span class="filh-delta-neg">${rec.delta === 0 ? t('持平 (0)', 'Tie (0)', 'Hòa (0)') : rec.delta} <small>(${rec.baselineScore} vs ${rec.withScore})</small></span>
            </div>
            <div class="filh-row-sub">${starLineHtml}</div>
            <div class="filh-row-hint">${clickHint}</div>
          </div>
        `;
      }
      datingTabHtml += `</div>`;
    }

    // Wardrobe Action button (v1 legacy site only; v2 new site has native Add/Remove Wardrobe right below!)
    const v2 = isV2Site();
    let actionHtml = '';
    if (!v2) {
      if (!state.loggedIn) {
        actionHtml = `<span style="font-size:11.5px;color:#7c6d96;">${t(
          '登录后可使用一键加入衣柜与个人对比',
          'Sign in to compare with your wardrobe & quick-add items',
          'Đăng nhập để so sánh với tủ đồ & thêm nhanh trang phục'
        )}</span>`;
      } else if (state.settings.readOnly) {
        actionHtml = `<span style="font-size:11.5px;color:#6b7280;">🔒 ${t(
          '只读安全模式已开启（不发送任何修改请求）',
          'Read-only mode is ON (no wardrobe writes)',
          'Chế độ chỉ đọc đang bật (không sửa tủ đồ)'
        )}</span>`;
      } else if (owned) {
        actionHtml = `
          <span style="font-size:12px;color:#15803d;font-weight:600;">✓ ${t('已在你的衣柜中', 'In My Wardrobe', 'Đã có trong tủ đồ')}</span>
          <button class="filh-btn filh-btn-danger-outline" data-action="modal-wardrobe-toggle">${t('移出衣柜', 'Remove', 'Xóa khỏi tủ')}</button>
        `;
      } else {
        actionHtml = `
          <span style="font-size:12px;color:#5b4c73;">${t('买完顺手点一下直接入库：', 'Bought it? Quick-save to wardrobe:', 'Đã mua? Lưu nhanh vào tủ đồ:')}</span>
          <button class="filh-btn filh-btn-success" data-action="modal-wardrobe-toggle">➕ ${t('加入我的衣柜', 'Add to Wardrobe', 'Thêm vào tủ đồ')}</button>
        `;
      }
    }

    panel.innerHTML = `
      <div class="filh-verdict ${verdictClass}">
        <div>${verdictTitle}</div>
        <div class="filh-chips">${fwChip}${datingChip}</div>
      </div>

      <div class="filh-tabs">
        <button class="filh-tab ${defaultTab === 'fw' ? 'active' : ''}" data-tab="fw">
          🏆 ${t(`时装周 (${fwUpgrades.length} 主题涨分)`, `Fashion Show (${fwUpgrades.length})`, `Tuần Lễ TT (${fwUpgrades.length})`)}
        </button>
        <button class="filh-tab ${defaultTab === 'dating' ? 'active' : ''}" data-tab="dating">
          💕 ${t(`约会 / 标签 (${datingUpgrades.length} 关涨分)`, `Dating / Labels (${datingUpgrades.length})`, `Ải / Nhãn (${datingUpgrades.length})`)}
        </button>
      </div>

      <div class="filh-tab-content" data-pane="fw" style="display:${defaultTab === 'fw' ? 'block' : 'none'}">
        ${fwTabHtml}
      </div>
      <div class="filh-tab-content" data-pane="dating" style="display:${defaultTab === 'dating' ? 'block' : 'none'}">
        ${datingTabHtml}
      </div>

      ${actionHtml ? `<div class="filh-modal-actions">${actionHtml}</div>` : ''}
    `;

    panel.querySelectorAll('.filh-tab').forEach((btn) => {
      btn.onclick = () => {
        const target = btn.dataset.tab;
        panel.querySelectorAll('.filh-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
        panel.querySelectorAll('.filh-tab-content').forEach((p) => {
          p.style.display = p.dataset.pane === target ? 'block' : 'none';
        });
      };
    });

    panel.querySelectorAll('.filh-row-card.filh-clickable').forEach((card) => {
      card.onclick = () => {
        const kind = card.dataset.openKind;
        if (kind === 'fs') {
          const fsId = parseInt(card.dataset.stageId, 10);
          openOptimalDrawer({ mode: 'fs', fsId, compareCandidate: cand });
        } else if (kind === 'dl') {
          const dlId = parseInt(card.dataset.stageId, 10);
          openOptimalDrawer({ mode: 'dl', dlId, compareCandidate: cand });
        } else if (kind === 'custom') {
          const styles = (card.dataset.styles || '')
            .split(',')
            .filter(Boolean)
            .map((x) => parseInt(x, 10));
          const labels = (card.dataset.labels || '')
            .split(',')
            .filter(Boolean)
            .map((x) => parseInt(x, 10));
          openOptimalDrawer({
            mode: 'custom',
            styles,
            labels,
            title: card.dataset.title || t('自定义条件', 'Custom Tags', 'Điều kiện tùy chỉnh'),
            compareCandidate: cand
          });
        }
      };
    });

    const modalProgBtn = panel.querySelector('[data-action="modal-open-progress"]');
    if (modalProgBtn) {
      modalProgBtn.onclick = () => openProgressDrawer();
    }

    const toggleBtn = panel.querySelector('[data-action="modal-wardrobe-toggle"]');
    if (toggleBtn) {
      toggleBtn.onclick = async (e) => {
        e.stopPropagation();
        e.preventDefault();
        await handleWardrobeToggle(dressid, toggleBtn);
      };
    }

    if (isV2Site()) {
      const tagsEl = getwayBox.querySelector('.tags');
      if (tagsEl && tagsEl.parentNode === getwayBox) {
        tagsEl.insertAdjacentElement('afterend', panel);
      } else {
        getwayBox.insertBefore(panel, getwayBox.firstChild);
      }
    } else {
      const closeBtn = getwayBox.querySelector('button.close');
      if (closeBtn) {
        getwayBox.insertBefore(panel, closeBtn);
      } else {
        getwayBox.appendChild(panel);
      }
    }
  }

  function findOpenModalContainer() {
    if (isV2Site()) {
      const dialog = document.querySelector('dialog[open]:not(.filh-native-dialog)');
      if (!dialog) return null;
      const body = dialog.querySelector('div.sheet > div.body') || dialog.querySelector('.body');
      const dressid = extractV2DialogDressId(dialog);
      if (!body || !dressid) return null;
      return { container: body, dressid };
    }
    const getwayBox = document.querySelector('[role="dialog"] .getway-box');
    if (!getwayBox) return null;
    const dressid = extractDressIdFromElement(getwayBox);
    if (!dressid) return null;
    return { container: getwayBox, dressid };
  }

  function refreshOpenModalPanel() {
    const target = findOpenModalContainer();
    if (target) {
      renderModalDecisionPanel(target.container, target.dressid);
    }
  }

  // ==================== Wardrobe Mutate Handler ====================

  async function handleWardrobeToggle(dressid, btnEl) {
    const isOwned = state.ownedIds.has(Number(dressid));
    const action = isOwned ? 'remove' : 'add';
    const prevText = btnEl.textContent;
    btnEl.disabled = true;
    btnEl.dataset.busy = '1';
    btnEl.classList.add('busy');
    if (btnEl.classList.contains('filh-card-quickbtn')) {
      btnEl.textContent = '…';
    } else {
      btnEl.textContent =
        action === 'add'
          ? t('正在加入...', 'Adding...', 'Đang thêm...')
          : t('正在移出...', 'Removing...', 'Đang xóa...');
    }

    try {
      const v2 = isV2Site();
      const res = await Api.mutateWardrobe(action, dressid, state.settings, v2 ? 'v2' : 'v1');
      state.ownedIds = res.ownedIds;
      state.evaluator.setWardrobe(state.ownedIds);
      recomputeClearedIds();
      const nowOwned = state.ownedIds.has(Number(dressid));
      showToast(
        res.alreadySynced
          ? t(
              `🔄 已自动同步最新衣柜状态（共 ${state.ownedIds.size} 件）`,
              `🔄 Synced latest wardrobe state (${state.ownedIds.size} items)`,
              `🔄 Đã đồng bộ tủ đồ mới nhất (${state.ownedIds.size} món)`
            )
          : nowOwned
          ? t(
              `✅ 已将${quoteItem(dressid)}加入衣柜（共 ${state.ownedIds.size} 件）`,
              `✅ Added ${quoteItem(dressid)} (${state.ownedIds.size} items)`,
              `✅ Đã thêm ${quoteItem(dressid)} (${state.ownedIds.size} món)`
            )
          : t(
              `已将${quoteItem(dressid)}移出衣柜（共 ${state.ownedIds.size} 件）`,
              `Removed ${quoteItem(dressid)} (${state.ownedIds.size} items)`,
              `Đã xóa ${quoteItem(dressid)} (${state.ownedIds.size} món)`
            )
      );
      renderToolbar();

      if (v2) {
        badgeNewVirtualizedCards();
      } else {
        document.querySelectorAll('.selected-outfit .outfit-item').forEach((card) => {
          if (extractDressIdFromElement(card) === Number(dressid)) {
            card.classList.toggle('owned', nowOwned);
          }
        });
      }

      if (state.exploreScanActive || document.querySelector('.filh-card-badge')) {
        scanExplorePage(false);
      } else if (location.pathname.startsWith('/explore')) {
        badgeNewVirtualizedCards();
      }
      refreshOpenModalPanel();
      if (typeof state.rerenderProgressDrawer === 'function') {
        state.rerenderProgressDrawer();
      }
    } catch (err) {
      showToast('❌ ' + (err.message || t('操作失败', 'Update failed', 'Thao tác thất bại')));
      btnEl.textContent = prevText;
      btnEl.disabled = false;
      btnEl.dataset.busy = '0';
      btnEl.classList.remove('busy');
    }
  }

  // ==================== Tag Explorer Candidate Delta Badges ====================

  function annotateTagExplorerCandidates(notify = false) {
    if (!state.ready || !state.evaluator) return;
    const { styles, labels } = readTagExplorerSelection();
    if (styles.length === 0 && labels.length === 0) {
      if (notify) {
        showToast(
          t(
            '请先在页面上方选择风格或关卡，再点「标候选差值」',
            'Select styles or a stage above first, then click Score Deltas.',
            'Hãy chọn kiểu dáng hoặc cấp độ ở trên trước, rồi nhấn Chênh lệch điểm.'
          )
        );
      }
      return;
    }

    const ctx = state.evaluator.getContext(styles, labels);
    const candEls = document.querySelectorAll('.outfits > .outfit');
    let count = 0;

    candEls.forEach((el) => {
      const scoreEl = el.querySelector('.outfit-bottom .score');
      if (!scoreEl) return;
      const dressid = extractDressIdFromElement(el);
      if (!dressid) return;
      const cand = state.siteData.scoreById.get(dressid);
      if (!cand) return;

      el.querySelectorAll('.filh-cand-delta').forEach((n) => n.remove());

      const res = Optimizer.evaluateCandidateInContext(ctx, cand);
      const badge = document.createElement('span');
      badge.className = 'filh-cand-delta';
      if (res.delta > 0) {
        badge.classList.add('up');
        badge.textContent = t(`整套 +${res.delta}`, `Full +${res.delta}`, `Cả bộ +${res.delta}`);
        badge.title = t(
          `装入你的最优 13 部位后：${res.baselineScore} → ${res.withScore} (+${res.delta})`,
          `Full 13-slot score: ${res.baselineScore} → ${res.withScore} (+${res.delta})`,
          `Điểm tổng hợp 13 món: ${res.baselineScore} → ${res.withScore} (+${res.delta})`
        );
      } else if (res.delta === 0) {
        badge.classList.add('eq');
        badge.textContent = t('整套持平', 'Full Tie', 'Cả bộ hòa');
        badge.title = t(
          `与你当前衣柜最优整套同分 (${res.baselineScore})`,
          `Ties your current best full outfit (${res.baselineScore})`,
          `Bằng điểm bộ tối ưu hiện tại (${res.baselineScore})`
        );
      } else {
        badge.classList.add('down');
        badge.textContent = t(`整套 ${res.delta}`, `Full ${res.delta}`, `Cả bộ ${res.delta}`);
        badge.title = t(
          `装入最优整套后为 ${res.withScore}，低于当前最优 ${res.baselineScore}`,
          `Full 13-slot score ${res.withScore}, below your best ${res.baselineScore}`,
          `Điểm tổng hợp 13 món là ${res.withScore}, thấp hơn mức tối ưu ${res.baselineScore}`
        );
      }
      scoreEl.appendChild(badge);
      count++;
    });

    if (notify) {
      showToast(
        t(
          `已为 ${count} 件可见候选服饰标出「整套 13 部位真实分差」（基准 ${ctx.baselineScore.display} 分）`,
          `Annotated ${count} visible items with full 13-slot deltas (baseline ${ctx.baselineScore.display})`,
          `Đã gắn chênh lệch điểm 13 món cho ${count} trang phục (mốc ${ctx.baselineScore.display})`
        )
      );
    }
  }

  // ==================== Global Optimal Outfit Drawer ====================

  function openOptimalDrawer(opts = {}) {
    if (!state.ready || !state.evaluator) return;

    const existing = document.querySelector('.filh-optimal-backdrop');
    if (existing) existing.remove();

    const partnerOrder = [400001, 400002, 400003, 400004];
    const detected = readTagExplorerSelection();

    let category = opts.mode || (detected.styles.length > 0 ? 'custom' : 'fs');
    let selectedFsId =
      opts.fsId ||
      (state.siteData.fashionShows[0] ? state.siteData.fashionShows[0].id : null);
    let selectedPartnerId = 400001;
    let selectedDlId = opts.dlId || null;
    let onlyLabeledDating = false;

    let compareCandidate =
      opts.compareCandidate && !state.ownedIds.has(Number(opts.compareCandidate.dressid))
        ? opts.compareCandidate
        : null;
    let viewVariant = compareCandidate ? 'withCand' : 'baseline';

    let activeStyles = [];
    let activeLabels = [];
    let customTitle = opts.title || '';

    if (opts.mode === 'fs' && selectedFsId) {
      const fs = state.siteData.fashionShows.find((x) => x.id === selectedFsId);
      if (fs) {
        activeStyles = fs.styles;
        activeLabels = fs.labels;
      }
    } else if (opts.mode === 'dl' && selectedDlId) {
      const dl = state.siteData.datingLevels.find((x) => x.id === selectedDlId);
      if (dl) {
        selectedPartnerId = dl.prinid;
        activeStyles = dl.styles;
        activeLabels = dl.labels;
      }
    } else if (opts.mode === 'custom' && opts.styles) {
      activeStyles = opts.styles;
      activeLabels = opts.labels || [];
    } else if (detected.styles.length > 0 || detected.labels.length > 0) {
      category = 'custom';
      activeStyles = detected.styles;
      activeLabels = detected.labels;
      customTitle = '';
    } else if (state.siteData.fashionShows[0]) {
      category = 'fs';
      const fs = state.siteData.fashionShows[0];
      selectedFsId = fs.id;
      activeStyles = fs.styles;
      activeLabels = fs.labels;
    }

    function computeActiveTitle() {
      if (category === 'fs') {
        const fs = state.siteData.fashionShows.find((x) => x.id === selectedFsId);
        if (fs) return `🏆 ${t('时装周：', 'Fashion Show: ', 'Tuần Lễ Thời Trang: ')}${Parser.localize(fs.name)}`;
      } else if (category === 'dl') {
        const dl = state.siteData.datingLevels.find((x) => x.id === selectedDlId);
        if (dl) {
          return `💕 ${t('约会：', 'Dating: ', 'Ải: ')}${I18n.getPartnerName(dl.prinid)} ${formatDatingStageName(dl)}`;
        }
      }
      return customTitle || t('当前页面所选条件', 'Selected Page Tags', 'Điều kiện đang chọn');
    }

    function getPartnerStages(prinid, onlyLabeled) {
      return state.siteData.datingLevels
        .filter((dl) => dl.prinid === prinid && (!onlyLabeled || dl.labels.length > 0))
        .sort((a, b) => a.mapid - b.mapid || a.stageid - b.stageid);
    }

    const dlg = createDrawerBackdrop('filh-optimal-backdrop', () => {
      state.rerenderOptimalDrawer = null;
    });
    const backdrop = dlg.backdrop;
    const closeDrawer = dlg.close;

    const drawer = document.createElement('div');
    drawer.className = 'filh-drawer';
    backdrop.appendChild(drawer);
    dlg.open();

    function renderDrawerContent() {
      if (!backdrop.isConnected) {
        state.rerenderOptimalDrawer = null;
        return;
      }
      const ctx = state.evaluator.getContext(activeStyles, activeLabels);
      const candEval = compareCandidate
        ? Optimizer.evaluateCandidateInContext(ctx, compareCandidate)
        : null;

      const showingWithCand = Boolean(candEval && viewVariant === 'withCand');
      const displayOutfit = showingWithCand ? candEval.withOutfit : ctx.baselineOutfit;
      const displayScore = showingWithCand ? candEval.withScore : ctx.baselineScore.display;

      const activeTitle = computeActiveTitle();
      const stylesStr = activeStyles.map(getStyleName).join(' + ') || t('无', 'None', 'Không có');
      const labelsStr = joinLabels(activeLabels);
      const catSelectValue = category === 'dl' ? 'dl' : 'fs';

      let subSelectorHtml = '';
      if (catSelectValue === 'fs') {
        const fsOptions = state.siteData.fashionShows
          .map((fs) => {
            const sel = fs.id === selectedFsId && category === 'fs' ? 'selected' : '';
            return `<option value="${fs.id}" ${sel}>${escapeHtml(Parser.localize(fs.name))} [${escapeHtml(
              fs.styles.map(getStyleName).join(' + ')
            )}]</option>`;
          })
          .join('');
        subSelectorHtml = `
          <div class="filh-cascade-row">
            <span class="filh-cascade-label">${t('选择主题', 'Theme', 'Chủ đề')}</span>
            <select class="filh-select" data-action="pick-fs">
              ${
                category !== 'fs'
                  ? `<option value="" selected>${t('-- 请选择时装周主题 --', '-- Select Fashion Show theme --', '-- Chọn chủ đề Tuần Lễ Thời Trang --')}</option>`
                  : ''
              }
              ${fsOptions}
            </select>
          </div>
        `;
      } else {
        const partnerOptions = partnerOrder
          .map((pid) => {
            const cnt = getPartnerStages(pid, onlyLabeledDating).length;
            const sel = pid === selectedPartnerId ? 'selected' : '';
            return `<option value="${pid}" ${sel}>${escapeHtml(I18n.getPartnerName(pid))}${t(
              `（${cnt} 关）`,
              ` (${cnt} stages)`,
              ` (${cnt} ải)`
            )}</option>`;
          })
          .join('');

        const stages = getPartnerStages(selectedPartnerId, onlyLabeledDating);
        if (!stages.some((x) => x.id === selectedDlId) && stages.length > 0) {
          selectedDlId = stages[0].id;
        }
        const dlOptions = stages
          .map((dl) => {
            const sel = dl.id === selectedDlId && category === 'dl' ? 'selected' : '';
            const st = dl.styles.map(getStyleName).join('+');
            const lb = dl.labels.length > 0 ? ' · 🏷️' + joinLabels(dl.labels) : '';
            return `<option value="${dl.id}" ${sel}>${escapeHtml(formatDatingStageName(dl))} [${escapeHtml(st)}${escapeHtml(lb)}]</option>`;
          })
          .join('');

        subSelectorHtml = `
          <div class="filh-cascade-row">
            <span class="filh-cascade-label">${t('选择角色', 'Partner', 'Nhân vật')}</span>
            <select class="filh-select" data-action="pick-partner">${partnerOptions}</select>
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#554670;cursor:pointer;white-space:nowrap;">
              <input type="checkbox" data-action="toggle-only-labeled" ${onlyLabeledDating ? 'checked' : ''} />
              ${t('仅看带标签关卡', 'Labeled only', 'Chỉ ải có nhãn')}
            </label>
          </div>
          <div class="filh-cascade-row">
            <span class="filh-cascade-label">${t('选择关卡', 'Stage', 'Cấp độ')}</span>
            <select class="filh-select" data-action="pick-dl">${dlOptions}</select>
          </div>
        `;
      }

      const compareTabsHtml = candEval
        ? `
          <div class="filh-compare-tabs">
            <button class="filh-compare-tab ${!showingWithCand ? 'active' : ''}" data-action="view-variant" data-variant="baseline">
              📦 ${t(
                `当前衣柜最高搭配：${candEval.baselineScore.toLocaleString()} 分`,
                `Current Best: ${candEval.baselineScore.toLocaleString()}`,
                `Tối ưu hiện tại: ${candEval.baselineScore.toLocaleString()}`
              )}
            </button>
            <button class="filh-compare-tab ${showingWithCand ? 'active' : ''}" data-action="view-variant" data-variant="withCand">
              ✨ ${t(
                `穿上${escapeHtml(quoteItem(compareCandidate.dressid))}后：${candEval.withScore.toLocaleString()} 分 (${
                  candEval.delta > 0 ? '+' + candEval.delta : candEval.delta
                })`,
                `With ${escapeHtml(quoteItem(compareCandidate.dressid))}: ${candEval.withScore.toLocaleString()} (${
                  candEval.delta > 0 ? '+' + candEval.delta : candEval.delta
                })`,
                `Khi mặc ${escapeHtml(quoteItem(compareCandidate.dressid))}: ${candEval.withScore.toLocaleString()} (${
                  candEval.delta > 0 ? '+' + candEval.delta : candEval.delta
                })`
              )}
            </button>
          </div>
        `
        : '';

      const slotCardsHtml = [...Optimizer.SLOTS, 'pose']
        .filter((s) => displayOutfit[s])
        .map((s) => {
          const it = displayOutfit[s];
          const single = Optimizer.computeSingleItemScore(it, activeStyles, activeLabels).display;
          const isChanged =
            showingWithCand &&
            (!ctx.baselineOutfit[s] || ctx.baselineOutfit[s].dressid !== it.dressid);
          const changedTag = isChanged
            ? it.dressid === compareCandidate.dressid
              ? t(' · ✨新衣', ' · ✨New', ' · ✨Mới')
              : t(' · 🔄联动', ' · 🔄Synergy', ' · 🔄Đổi phối')
            : '';
          let subMeta = `${escapeHtml(I18n.getSlotName(s))} · ${t('单件', 'Item', 'Đơn')} ${single}`;
          if (s === 'pose' && Array.isArray(it.poseMeta)) {
            const mult = Optimizer.getPoseMultiplier
              ? Math.round((Optimizer.getPoseMultiplier(it, activeStyles, activeLabels) - 1) * 100)
              : Number(it.poseMeta[0]) || 0;
            subMeta = `${escapeHtml(I18n.getSlotName(s))} · +${mult}%${single > 0 ? ` (+${single})` : ''}`;
          }
          return `
            <div class="filh-slot-item ${isChanged ? 'filh-changed' : ''}">
              <img src="/outfits/${it.dressid}.png" alt="" />
              <div class="filh-slot-meta">
                <div class="filh-slot-type">${subMeta}${changedTag}</div>
                <div class="filh-slot-name" title="${escapeHtml(getItemName(it.dressid))}">${escapeHtml(
                  getItemName(it.dressid)
                )}</div>
              </div>
            </div>
          `;
        })
        .join('');

      const activeDlStage =
        category === 'dl'
          ? state.siteData.datingLevels.find((x) => x.id === selectedDlId)
          : null;
      let drawerStarHtml = '';
      if (activeDlStage && (activeDlStage.star1 || activeDlStage.star2 || activeDlStage.star3)) {
        const curStars = getDatingStars(displayScore, activeDlStage);
        drawerStarHtml = `
          <div style="font-weight:600;font-size:12px;margin-top:6px;">
            ⭐ ${t('当前评星：', 'Stars: ', 'Số sao: ')}${formatStarIcons(curStars)}<span class="filh-hl">${t(
              '分数线：',
              'Targets: ',
              'Mốc điểm: '
            )}1★ ${activeDlStage.star1.toLocaleString()} · 2★ ${activeDlStage.star2.toLocaleString()} · 3★ ${activeDlStage.star3.toLocaleString()}</span>
          </div>
        `;
      }

      const partnerListLabel = partnerOrder.map((p) => I18n.getPartnerName(p)).join(' / ');

      drawer.innerHTML = `
        <div class="filh-drawer-header">
          <h3>⚡ ${t(
            '13 部位全局最优搭配',
            'Optimal 13-Slot Outfit',
            'Bộ 13 món tối ưu nhất'
          )}</h3>
          <button class="filh-drawer-close" data-action="close">×</button>
        </div>
        <div class="filh-drawer-body">
          <div class="filh-cascade-bar">
            <div class="filh-cascade-row">
              <span class="filh-cascade-label">${t('选择模式', 'Mode', 'Chế độ')}</span>
              <select class="filh-select" data-action="pick-category">
                <option value="fs" ${catSelectValue === 'fs' ? 'selected' : ''}>🏆 ${t(
                  `时装周（纯风格 · 共 ${state.siteData.fashionShows.length} 主题）`,
                  `Fashion Show (Styles only · ${state.siteData.fashionShows.length} themes)`,
                  `Tuần Lễ Thời Trang (${state.siteData.fashionShows.length} chủ đề)`
                )}</option>
                <option value="dl" ${catSelectValue === 'dl' ? 'selected' : ''}>💕 ${t(
                  `约会（${partnerListLabel}）`,
                  `Dating (${partnerListLabel})`,
                  `Ải cốt truyện (${partnerListLabel})`
                )}</option>
              </select>
            </div>
            ${subSelectorHtml}
          </div>

          ${compareTabsHtml}

          <div class="filh-verdict ${showingWithCand ? 'buy' : 'owned'}" style="margin-bottom:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <span>${escapeHtml(activeTitle)}${
                showingWithCand && compareCandidate
                  ? ` <span class="filh-chip green" style="margin-left:4px;">✨ ${t(
                      `含未拥有试穿${escapeHtml(quoteItem(compareCandidate.dressid))}`,
                      `Preview with unowned ${escapeHtml(quoteItem(compareCandidate.dressid))}`,
                      `Thử món chưa sở hữu ${escapeHtml(quoteItem(compareCandidate.dressid))}`
                    )}</span>`
                  : ''
              }</span>
              <span style="font-size:17px;">${
                showingWithCand
                  ? t('试穿综合分', 'Preview Score', 'Điểm thử đồ')
                  : t('最高综合分', 'Combined Score', 'Điểm tổng hợp')
              }${t('：', ': ', ': ')}<b>${displayScore.toLocaleString()}</b></span>
            </div>
            <div style="font-weight:500;font-size:12px;margin-top:5px;">
              ${t('风格：', 'Styles: ', 'Kiểu dáng: ')}${escapeHtml(stylesStr)}${
                activeLabels.length > 0
                  ? `<span class="filh-hl">${t('标签：', 'Label: ', 'Nhãn: ')}${escapeHtml(labelsStr)}</span>`
                  : ''
              }
            </div>
            ${drawerStarHtml}
          </div>

          ${
            state.ownedIds.size === 0
              ? `<div style="color:#b45309;font-size:12.5px;">⚠️ ${t(
                  '当前衣柜为空或未登录，请先登录账号并同步衣柜后再计算。',
                  'Wardrobe is empty or not signed in. Please sign in and sync first.',
                  'Tủ quần áo trống hoặc chưa đăng nhập. Vui lòng đăng nhập và đồng bộ trước.'
                )}</div>`
              : `<div class="filh-outfit-grid">${slotCardsHtml}</div>`
          }
        </div>
      `;

      drawer.querySelector('[data-action="close"]').onclick = () => closeDrawer();

      const catSel = drawer.querySelector('[data-action="pick-category"]');
      if (catSel) {
        catSel.onchange = (e) => {
          const val = e.target.value;
          compareCandidate = null;
          viewVariant = 'baseline';
          if (val === 'fs') {
            category = 'fs';
            const fs =
              state.siteData.fashionShows.find((x) => x.id === selectedFsId) ||
              state.siteData.fashionShows[0];
            if (fs) {
              selectedFsId = fs.id;
              activeStyles = fs.styles;
              activeLabels = fs.labels;
            }
          } else {
            category = 'dl';
            const stages = getPartnerStages(selectedPartnerId, onlyLabeledDating);
            const dl = stages.find((x) => x.id === selectedDlId) || stages[0];
            if (dl) {
              selectedDlId = dl.id;
              activeStyles = dl.styles;
              activeLabels = dl.labels;
            }
          }
          renderDrawerContent();
        };
      }

      const fsSel = drawer.querySelector('[data-action="pick-fs"]');
      if (fsSel) {
        fsSel.onchange = (e) => {
          const id = parseInt(e.target.value, 10);
          const fs = state.siteData.fashionShows.find((x) => x.id === id);
          if (fs) {
            compareCandidate = null;
            viewVariant = 'baseline';
            category = 'fs';
            selectedFsId = fs.id;
            activeStyles = fs.styles;
            activeLabels = fs.labels;
            renderDrawerContent();
          }
        };
      }

      const partnerSel = drawer.querySelector('[data-action="pick-partner"]');
      if (partnerSel) {
        partnerSel.onchange = (e) => {
          compareCandidate = null;
          viewVariant = 'baseline';
          selectedPartnerId = parseInt(e.target.value, 10);
          category = 'dl';
          const stages = getPartnerStages(selectedPartnerId, onlyLabeledDating);
          if (stages.length > 0) {
            const dl = stages[0];
            selectedDlId = dl.id;
            activeStyles = dl.styles;
            activeLabels = dl.labels;
          }
          renderDrawerContent();
        };
      }

      const onlyLabCheck = drawer.querySelector('[data-action="toggle-only-labeled"]');
      if (onlyLabCheck) {
        onlyLabCheck.onchange = (e) => {
          compareCandidate = null;
          viewVariant = 'baseline';
          onlyLabeledDating = !!e.target.checked;
          const stages = getPartnerStages(selectedPartnerId, onlyLabeledDating);
          if (stages.length > 0 && !stages.some((x) => x.id === selectedDlId)) {
            const dl = stages[0];
            selectedDlId = dl.id;
            activeStyles = dl.styles;
            activeLabels = dl.labels;
          }
          renderDrawerContent();
        };
      }

      const dlSel = drawer.querySelector('[data-action="pick-dl"]');
      if (dlSel) {
        dlSel.onchange = (e) => {
          const id = parseInt(e.target.value, 10);
          const dl = state.siteData.datingLevels.find((x) => x.id === id);
          if (dl) {
            compareCandidate = null;
            viewVariant = 'baseline';
            category = 'dl';
            selectedDlId = dl.id;
            activeStyles = dl.styles;
            activeLabels = dl.labels;
            renderDrawerContent();
          }
        };
      }

      drawer.querySelectorAll('[data-action="view-variant"]').forEach((btn) => {
        btn.onclick = () => {
          viewVariant = btn.dataset.variant;
          renderDrawerContent();
        };
      });
    }

    state.rerenderOptimalDrawer = renderDrawerContent;
    renderDrawerContent();
  }

  // ==================== 3-Star Progress Manager Drawer ====================

  function openProgressDrawer() {
    if (!state.ready || !state.evaluator) return;

    const existing = document.querySelector('.filh-progress-backdrop');
    if (existing) existing.remove();

    const partnerOrder = [400001, 400002, 400003, 400004];

    let activePartner = 400001;
    let filterMode = state.clearedIds.size > 0 ? 'uncleared' : 'all';

    const dlg = createDrawerBackdrop('filh-progress-backdrop', () => {
      state.rerenderProgressDrawer = null;
    });
    const backdrop = dlg.backdrop;
    const closeProgress = dlg.close;

    const drawer = document.createElement('div');
    drawer.className = 'filh-drawer';
    drawer.style.width = 'min(760px, 96vw)';
    backdrop.appendChild(drawer);
    dlg.open();

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.style.display = 'none';
    backdrop.appendChild(fileInput);

    fileInput.onchange = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const imported = Api.parseProgressImportJson(text);
        if (imported.manualClearedIds && imported.manualUnclearedIds) {
          state.manualClearedIds = imported.manualClearedIds;
          state.manualUnclearedIds = imported.manualUnclearedIds;
        } else {
          // Legacy v1 JSON: align overrides relative to current auto-detected 3★ set
          const nextManualCleared = new Set();
          const nextManualUncleared = new Set();
          for (const id of imported.clearedIds) {
            if (!state.autoClearedIds.has(id)) nextManualCleared.add(id);
          }
          for (const id of state.autoClearedIds) {
            if (!imported.clearedIds.has(id)) nextManualUncleared.add(id);
          }
          state.manualClearedIds = nextManualCleared;
          state.manualUnclearedIds = nextManualUncleared;
        }
        if (imported.focusUncleared !== null) {
          state.settings.focusUncleared = imported.focusUncleared;
        }
        syncStageProgress();
        showToast(
          t(
            `📥 已成功导入三星进度：共 ${state.clearedIds.size} 关已三星！`,
            `📥 Imported 3★ progress: ${state.clearedIds.size} stages cleared!`,
            `📥 Đã nhập tiến độ 3★: ${state.clearedIds.size} ải đã hoàn thành!`
          )
        );
      } catch (err) {
        showToast('❌ ' + t('导入失败：', 'Import failed: ', 'Nhập thất bại: ') + (err.message || 'Invalid JSON'));
      } finally {
        fileInput.value = '';
      }
    };

    function triggerExportJson() {
      const jsonStr = Api.buildProgressExportJson(
        state.clearedIds,
        state.settings,
        state.manualClearedIds,
        state.manualUnclearedIds
      );
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      a.href = url;
      a.download = `fil-3star-progress-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(
        t(
          `📤 已导出进度文件（已三星 ${state.clearedIds.size} 关）`,
          `📤 Exported progress (${state.clearedIds.size} 3★ stages)`,
          `📤 Đã xuất tiến độ (${state.clearedIds.size} ải 3★)`
        )
      );
    }

    function renderProgressBody() {
      if (!backdrop.isConnected) {
        state.rerenderProgressDrawer = null;
        return;
      }
      const progressList = state.evaluator.scanAllDatingProgress();
      const progressById = new Map();
      for (const p of progressList) progressById.set(p.stage.id, p);

      const allStages = state.siteData.datingLevels;
      const totalAll = allStages.length;
      const clearedAll = allStages.filter((dl) => state.clearedIds.has(dl.id)).length;
      const unclearedAll = totalAll - clearedAll;

      const partnerTabsHtml = partnerOrder
        .map((pid) => {
          const list = allStages.filter((dl) => dl.prinid === pid);
          const done = list.filter((dl) => state.clearedIds.has(dl.id)).length;
          return `
            <button class="filh-tab ${activePartner === pid ? 'active' : ''}" data-action="prog-partner" data-pid="${pid}">
              ${escapeHtml(I18n.getPartnerName(pid))} (${done}/${list.length})
            </button>
          `;
        })
        .join('');

      const partnerStages = allStages
        .filter((dl) => dl.prinid === activePartner)
        .sort((a, b) => a.mapid - b.mapid || a.stageid - b.stageid);

      const pCleared = partnerStages.filter((dl) => state.clearedIds.has(dl.id)).length;
      const pUncleared = partnerStages.length - pCleared;

      const filtered = partnerStages.filter((dl) => {
        const isC = state.clearedIds.has(dl.id);
        if (filterMode === 'uncleared') return !isC;
        if (filterMode === 'cleared') return isC;
        return true;
      });

      const chaptersMap = new Map();
      for (const dl of filtered) {
        if (!chaptersMap.has(dl.mapid)) chaptersMap.set(dl.mapid, []);
        chaptersMap.get(dl.mapid).push(dl);
      }

      let chaptersHtml = '';
      if (filtered.length === 0) {
        chaptersHtml = `<div style="text-align:center;color:#6b7280;padding:24px 0;">${
          filterMode === 'uncleared'
            ? t(
                '🎉 太棒了！当前角色的关卡已经全部标为三星通关啦！',
                '🎉 Awesome! All stages for this partner are marked 3★ cleared!',
                '🎉 Tuyệt vời! Tất cả các ải của nhân vật này đã đạt 3★!'
              )
            : t('当前筛选下没有关卡。', 'No stages match this filter.', 'Không có ải nào phù hợp bộ lọc.')
        }</div>`;
      } else {
        for (const [mapid, list] of chaptersMap.entries()) {
          const allInChapter = partnerStages.filter((dl) => dl.mapid === mapid);
          const doneInChapter = allInChapter.filter((dl) => state.clearedIds.has(dl.id)).length;
          const allChapterCleared = doneInChapter === allInChapter.length;

          const rowsHtml = list
            .map((dl) => {
              const isC = state.clearedIds.has(dl.id);
              const prog = progressById.get(dl.id);
              const stText = dl.styles.map(getStyleName).join(' + ');
              const lbHtml =
                dl.labels.length > 0
                  ? `<span class="filh-hl">${t('标签：', 'Label: ', 'Nhãn: ')}${escapeHtml(joinLabels(dl.labels))}</span>`
                  : '';

              let scoreHtml = '';
              if (prog) {
                if (prog.stars === 3) {
                  scoreHtml = `<div class="filh-stage-score star3">${t('衣柜可 3★', 'Can 3★', 'Đủ 3★')}<br/><small style="font-weight:500;">${prog.score.toLocaleString()} / ${dl.star3.toLocaleString()}</small></div>`;
                } else {
                  scoreHtml = `<div class="filh-stage-score under3">${t(`衣柜 ${prog.stars}★`, `Now ${prog.stars}★`, `Hiện ${prog.stars}★`)}<br/><small style="font-weight:500;">${t(
                    `差 ${prog.gapTo3.toLocaleString()} 分满3★`,
                    `Need +${prog.gapTo3.toLocaleString()} for 3★`,
                    `Thiếu ${prog.gapTo3.toLocaleString()} đ để 3★`
                  )}</small></div>`;
                }
              }

              return `
                <div class="filh-stage-row ${isC ? 'cleared' : ''}">
                  <label class="filh-stage-left">
                    <input type="checkbox" data-action="toggle-stage" data-stage-id="${dl.id}" ${isC ? 'checked' : ''} />
                    <div class="filh-stage-info">
                      <div class="filh-stage-title">${escapeHtml(formatDatingStageName(dl))}</div>
                      <div class="filh-stage-sub">${escapeHtml(stText)}${lbHtml}</div>
                    </div>
                  </label>
                  ${scoreHtml}
                  <button class="filh-btn filh-btn-secondary" style="padding:4px 8px;font-size:11px;flex-shrink:0;" data-action="prog-open-stage" data-stage-id="${dl.id}">${t('搭配 ▸', 'Outfit ▸', 'Phối đồ ▸')}</button>
                </div>
              `;
            })
            .join('');

          chaptersHtml += `
            <div class="filh-chapter-group">
              <div class="filh-chapter-header">
                <span>${t(
                  `第 ${mapid} 章（已三星 ${doneInChapter} / ${allInChapter.length}）`,
                  `Chapter ${mapid} (3★: ${doneInChapter} / ${allInChapter.length})`,
                  `Chương ${mapid} (3★: ${doneInChapter} / ${allInChapter.length})`
                )}</span>
                <button class="filh-btn filh-btn-secondary" style="padding:3px 8px;font-size:11px;" data-action="toggle-chapter" data-mapid="${mapid}" data-mark="${allChapterCleared ? '0' : '1'}">
                  ${
                    allChapterCleared
                      ? t('取消本章', 'Unmark Chapter', 'Bỏ chọn chương')
                      : t('本章全标三星', 'Mark Chapter 3★', 'Chọn cả chương 3★')
                  }
                </button>
              </div>
              ${rowsHtml}
            </div>
          `;
        }
      }

      drawer.innerHTML = `
        <div class="filh-drawer-header">
          <h3>📋 ${t(
            '约会三星通关进度管理（1★/2★ 均计为未通关）',
            '3★ Dating Stage Progress (1★/2★ count as uncleared)',
            'Quản lý tiến độ 3★ Ải (1★/2★ tính là chưa qua)'
          )}</h3>
          <button class="filh-drawer-close" data-action="close">×</button>
        </div>
        <div class="filh-drawer-body">
          <div class="filh-progress-summary">
            <div>
              <div style="font-weight:700;font-size:13.5px;">${t(
                `总进度：已三星 ${clearedAll} / ${totalAll} 关（还差 <span style="color:#b45309;">${unclearedAll}</span> 关待三星）`,
                `Total 3★: ${clearedAll} / ${totalAll} (<span style="color:#b45309;">${unclearedAll}</span> remaining)`,
                `Tổng tiến độ: ${clearedAll} / ${totalAll} ải 3★ (còn <span style="color:#b45309;">${unclearedAll}</span> ải chưa đủ 3★)`
              )}</div>
              <label style="display:inline-flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;color:#4c1d95;font-weight:600;cursor:pointer;">
                <input type="checkbox" data-action="prog-toggle-focus" ${state.settings.focusUncleared ? 'checked' : ''} />
                🎯 ${t(
                  '开启「约会仅聚焦未三星关卡」（扫页角标 & 弹窗只看未三星）',
                  'Focus only on uncleared 3★ stages (for page scan & modals)',
                  'Bật chế độ chỉ lọc ải chưa đủ 3★ (cho quét trang & chi tiết)'
                )}
              </label>
            </div>
            <div class="filh-progress-actions">
              <button class="filh-btn filh-btn-primary" data-action="auto-detect-3star" title="${escapeHtml(
                t(
                  '清除手动勾选差异，按当前衣柜分数重新自动识别所有已达 3★ 线的关卡',
                  'Reset manual overrides and re-detect all stages where your wardrobe reaches 3★',
                  'Đặt lại chỉnh sửa thủ công và tự nhận diện lại các ải đủ điểm 3★'
                )
              )}">⚡ ${t('按衣柜重置 3★ 识别', 'Reset to Wardrobe 3★', 'Đặt lại theo tủ đồ')}</button>
              <button class="filh-btn filh-btn-secondary" data-action="export-progress">📤 ${t('导出进度', 'Export', 'Xuất file')}</button>
              <button class="filh-btn filh-btn-secondary" data-action="import-progress">📥 ${t('导入进度', 'Import', 'Nhập file')}</button>
            </div>
          </div>

          <div class="filh-tabs" style="margin-bottom:0;">${partnerTabsHtml}</div>

          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <div class="filh-pill-filter">
              <button class="filh-pill-btn ${filterMode === 'uncleared' ? 'active' : ''}" data-action="prog-filter" data-mode="uncleared">🎯 ${t('仅看未三星', 'Uncleared', 'Chưa đủ 3★')} (${pUncleared})</button>
              <button class="filh-pill-btn ${filterMode === 'all' ? 'active' : ''}" data-action="prog-filter" data-mode="all">${t('全部', 'All', 'Tất cả')} (${partnerStages.length})</button>
              <button class="filh-pill-btn ${filterMode === 'cleared' ? 'active' : ''}" data-action="prog-filter" data-mode="cleared">✅ ${t('已三星', '3★ Done', 'Đã 3★')} (${pCleared})</button>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="filh-btn filh-btn-secondary" style="padding:4px 9px;font-size:11.5px;" data-action="partner-mark-all">${t('本角色全标三星', 'Mark All 3★', 'Chọn hết 3★')}</button>
              <button class="filh-btn filh-btn-secondary" style="padding:4px 9px;font-size:11.5px;" data-action="partner-clear-all">${t('本角色清空', 'Clear All', 'Bỏ chọn hết')}</button>
            </div>
          </div>

          <div class="filh-progress-list">
            ${chaptersHtml}
          </div>
        </div>
      `;

      drawer.querySelector('[data-action="close"]').onclick = () => closeProgress();

      drawer.querySelector('[data-action="prog-toggle-focus"]').onchange = (e) => {
        state.settings.focusUncleared = !!e.target.checked;
        syncStageProgress();
        showToast(
          state.settings.focusUncleared
            ? t('🎯 已开启「约会仅聚焦未三星关卡」', '🎯 Focusing only on uncleared 3★ stages', '🎯 Đang chỉ lọc các ải chưa đủ 3★')
            : t('已关闭未三星聚焦', 'Uncleared stage focus OFF', 'Đã tắt lọc ải chưa đủ 3★')
        );
      };

      drawer.querySelector('[data-action="auto-detect-3star"]').onclick = () => {
        if (!state.loggedIn || state.ownedIds.size === 0) {
          showToast(
            t(
              '⚠️ 请先登录账号并同步衣柜后再自动识别',
              '⚠️ Sign in and sync your wardrobe before auto-detecting',
              '⚠️ Vui lòng đăng nhập và đồng bộ tủ đồ trước khi tự nhận diện'
            )
          );
          return;
        }
        state.manualClearedIds.clear();
        state.manualUnclearedIds.clear();
        filterMode = 'uncleared';
        syncStageProgress();
        const reached3 = state.clearedIds.size;
        const under3 = allStages.length - reached3;
        showToast(
          t(
            `⚡ 已按当前衣柜重新识别：${reached3} 关已满 3★，还剩 ${under3} 关待三星`,
            `⚡ Synced from wardrobe: ${reached3} stages at 3★, ${under3} remaining`,
            `⚡ Đã đồng bộ theo tủ đồ: ${reached3} ải đạt 3★, còn ${under3} ải chưa đủ 3★`
          )
        );
      };

      drawer.querySelector('[data-action="export-progress"]').onclick = () => triggerExportJson();
      drawer.querySelector('[data-action="import-progress"]').onclick = () => fileInput.click();

      drawer.querySelectorAll('[data-action="prog-partner"]').forEach((btn) => {
        btn.onclick = () => {
          activePartner = parseInt(btn.dataset.pid, 10);
          renderProgressBody();
        };
      });

      drawer.querySelectorAll('[data-action="prog-filter"]').forEach((btn) => {
        btn.onclick = () => {
          filterMode = btn.dataset.mode;
          renderProgressBody();
        };
      });

      drawer.querySelectorAll('[data-action="partner-mark-all"]').forEach((btn) => {
        btn.onclick = () => {
          for (const dl of partnerStages) setStageCleared(dl.id, true);
          syncStageProgress();
        };
      });

      drawer.querySelectorAll('[data-action="partner-clear-all"]').forEach((btn) => {
        btn.onclick = () => {
          for (const dl of partnerStages) setStageCleared(dl.id, false);
          syncStageProgress();
        };
      });

      drawer.querySelectorAll('[data-action="toggle-chapter"]').forEach((btn) => {
        btn.onclick = () => {
          const mapid = parseInt(btn.dataset.mapid, 10);
          const mark = btn.dataset.mark === '1';
          for (const dl of partnerStages) {
            if (dl.mapid === mapid) {
              setStageCleared(dl.id, mark);
            }
          }
          syncStageProgress();
        };
      });

      drawer.querySelectorAll('[data-action="toggle-stage"]').forEach((cb) => {
        cb.onchange = (e) => {
          const sid = parseInt(cb.dataset.stageId, 10);
          setStageCleared(sid, !!e.target.checked);
          syncStageProgress();
        };
      });

      drawer.querySelectorAll('[data-action="prog-open-stage"]').forEach((btn) => {
        btn.onclick = () => {
          const sid = parseInt(btn.dataset.stageId, 10);
          openOptimalDrawer({ mode: 'dl', dlId: sid });
        };
      });
    }

    state.rerenderProgressDrawer = renderProgressBody;
    renderProgressBody();
  }

  // ==================== Observers & Lifecycle ====================

  async function refreshWardrobe(notify = false) {
    try {
      const res = await Api.fetchWardrobe(isV2Site() ? 'v2' : 'v1');
      state.loggedIn = res.loggedIn;
      state.ownedIds = res.ownedIds;
      state.error = res.error || null;
      if (state.siteData) {
        if (!state.evaluator) {
          state.evaluator = new Optimizer.WardrobeEvaluator(
            state.siteData,
            state.ownedIds,
            state.clearedIds,
            state.settings.focusUncleared
          );
        } else {
          state.evaluator.setWardrobe(state.ownedIds);
        }
        recomputeClearedIds();
      }
      renderToolbar();
      if (state.exploreScanActive || document.querySelector('.filh-card-badge')) {
        scanExplorePage(false);
      } else if (location.pathname.startsWith('/explore')) {
        badgeNewVirtualizedCards();
      }
      if (typeof state.rerenderProgressDrawer === 'function') {
        state.rerenderProgressDrawer();
      }
      if (notify) {
        showToast(
          state.loggedIn
            ? t(
                `🔄 已同步最新衣柜：共 ${state.ownedIds.size} 件`,
                `🔄 Wardrobe synced: ${state.ownedIds.size} items`,
                `🔄 Đã đồng bộ tủ đồ: ${state.ownedIds.size} món`
              )
            : t('⚠️ 当前未登录，请先登录网站账号', '⚠️ Not signed in', '⚠️ Chưa đăng nhập')
        );
      }
      refreshOpenModalPanel();
    } catch (err) {
      state.error = err.message;
      renderToolbar();
      if (notify) showToast('❌ ' + err.message);
    }
  }

  function startObservers() {
    let modalDebounce = null;
    let candDebounce = null;
    let v2BadgeDebounce = null;
    let v2SyncDebounce = null;

    const mo = new MutationObserver((mutations) => {
      if (location.pathname !== state.currentPath) {
        state.currentPath = location.pathname;
        state.lastScanSummary = '';
        if (!location.pathname.startsWith('/explore')) {
          state.exploreScanActive = false;
        }
        renderToolbar();
      }

      if (I18n.getSiteLang() !== state.currentLang) {
        handleLanguageChanged();
      }

      let hasDomChange = false;
      for (const m of mutations) {
        if (m.addedNodes.length > 0 || (m.type === 'attributes' && (m.attributeName === 'open' || m.attributeName === 'src'))) {
          hasDomChange = true;
          break;
        }
      }
      if (!hasDomChange) return;

      // Detect v1 or v2 item detail modal (including in-place Alternative item switches inside v2 <dialog open>)
      const modalTarget = findOpenModalContainer();
      if (modalTarget) {
        const existingPanel = modalTarget.container.querySelector('.filh-modal-panel');
        if (!existingPanel || existingPanel.dataset.dressid !== String(modalTarget.dressid)) {
          clearTimeout(modalDebounce);
          modalDebounce = setTimeout(() => {
            const fresh = findOpenModalContainer();
            if (!fresh) return;
            const cur = fresh.container.querySelector('.filh-modal-panel');
            if (!cur || cur.dataset.dressid !== String(fresh.dressid)) {
              renderModalDecisionPanel(fresh.container, fresh.dressid);
            }
          }, 45);
        }
      }

      // Live /explore card sync for BOTH v1 (category tab switches) and v2 (virtualized scroll)
      if (
        location.pathname.startsWith('/explore') &&
        (state.exploreScanActive || (!state.settings.readOnly && state.loggedIn))
      ) {
        clearTimeout(v2BadgeDebounce);
        v2BadgeDebounce = setTimeout(() => badgeNewVirtualizedCards(), 60);
      }

      // v1 Tag Explorer candidate delta updates
      if (
        !isV2Site() &&
        (location.pathname === '/' || location.pathname === '') &&
        document.querySelector('.filh-cand-delta')
      ) {
        clearTimeout(candDebounce);
        candDebounce = setTimeout(() => annotateTagExplorerCandidates(false), 180);
      }
    });

    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open', 'src']
    });
    if (document.documentElement) {
      const langMo = new MutationObserver(() => {
        if (I18n.getSiteLang() !== state.currentLang) {
          handleLanguageChanged();
        }
      });
      langMo.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['lang']
      });
    }

    window.addEventListener('popstate', () => {
      state.currentPath = location.pathname;
      state.lastScanSummary = '';
      if (!location.pathname.startsWith('/explore')) {
        state.exploreScanActive = false;
      }
      renderToolbar();
    });

    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('.explore-outfits .outfit-tabs .tab')) {
        state.lastScanSummary = '';
        renderToolbar();
      }
      // On v2 site, only re-sync /api/account when user actually clicks a native wardrobe-mutating button
      if (isV2Site() && e.target && e.target.closest) {
        if (e.target.closest('.filh-card-quickbtn')) return;
        const btn = e.target.closest('button');
        if (btn && !btn.closest('.filh-toolbar') && !btn.closest('.filh-modal-panel') && !btn.closest('.filh-drawer')) {
          const isItemCardClick = btn.hasAttribute('data-item');
          const inSiteDialog = Boolean(btn.closest('dialog[open]:not(.filh-native-dialog)'));
          const btnText = (btn.textContent || '').trim();
          const looksLikeWardrobeWrite =
            /wardrobe|衣柜|衣櫃|tủ|加入|移出|add|remove/i.test(btnText);
          const shouldSync =
            (inSiteDialog && !isItemCardClick && looksLikeWardrobeWrite) ||
            (location.pathname.startsWith('/wardrobe') && isItemCardClick) ||
            (location.pathname.startsWith('/explore') && !isItemCardClick && looksLikeWardrobeWrite);
          if (shouldSync) {
            clearTimeout(v2SyncDebounce);
            v2SyncDebounce = setTimeout(() => {
              if (state.ready) refreshWardrobe(false);
            }, 650);
          }
        }
      }
      setTimeout(() => {
        if (I18n.getSiteLang() !== state.currentLang) {
          handleLanguageChanged();
        }
      }, 60);
    });
  }

  async function init() {
    state.currentLang = I18n.getSiteLang();
    renderToolbar();
    try {
      state.siteData = await Parser.loadSiteData();
      await refreshWardrobe(false);
      state.ready = true;
      state.loading = false;
      renderToolbar();
      startObservers();
      if (location.pathname.startsWith('/explore')) {
        badgeNewVirtualizedCards();
      }
    } catch (err) {
      state.loading = false;
      state.error = err.message || t('初始化失败', 'Initialization failed', 'Khởi tạo thất bại');
      renderToolbar();
      console.error('[FiL Helper] Init error:', err);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
