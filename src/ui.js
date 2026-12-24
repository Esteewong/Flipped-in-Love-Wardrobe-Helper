/**
 * FiL Wardrobe Helper - UI Overlay & Live Page Integration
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
  const { Parser, Optimizer, Api } = FIL;

  let state = {
    ready: false,
    loading: true,
    error: null,
    siteData: null,
    loggedIn: false,
    ownedIds: new Set(),
    clearedIds: Api.loadClearedStages(),
    evaluator: null,
    settings: Api.loadSettings(),
    lastScanSummary: '',
    currentPath: location.pathname
  };

  function syncStageProgress() {
    Api.saveClearedStages(state.clearedIds);
    Api.saveSettings(state.settings);
    if (state.evaluator) {
      state.evaluator.setStageProgress(state.clearedIds, state.settings.focusUncleared);
    }
    renderToolbar();
    if (document.querySelector('.filh-card-badge')) {
      scanExplorePage();
    }
    refreshOpenModalPanel();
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
    const existing = document.querySelector('.filh-toast');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.className = 'filh-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.remove();
    }, duration);
  }

  function getItemName(dressid) {
    const meta = state.siteData && state.siteData.metaDict[String(dressid)];
    return meta ? Parser.localize(meta.name, `#${dressid}`) : `#${dressid}`;
  }

  function getStyleName(styleId) {
    const d = state.siteData && state.siteData.styles[String(styleId)];
    return d ? Parser.localize(d, String(styleId)) : String(styleId);
  }

  function getLabelName(labelId) {
    const d = state.siteData && state.siteData.labels[String(labelId)];
    return d ? Parser.localize(d, String(labelId)) : String(labelId);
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

    const s3Text = stage.star3 ? `，3★线 ${stage.star3.toLocaleString()}` : '';
    if (oldS === 3) {
      return `<div style="margin-top:3px;color:#6b7280;">⭐ 星级：${oldS}★ → ${newS}★（已满 3★${s3Text}）</div>`;
    }
    const color = newS > oldS ? '#15803d' : '#b45309';
    return `<div style="margin-top:3px;color:${color};font-weight:700;">⭐ 星级：${oldS}★ → ${newS}★（未满 3★${s3Text}）</div>`;
  }

  function extractDressIdFromElement(el) {
    if (!el) return null;
    const img = el.querySelector('img[src*="outfits/"]');
    if (img) {
      const m = img.getAttribute('src').match(/outfits\/(\d+)\.png/);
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

  /**
   * Describe exactly what changed between baselineOutfit and withOutfit when equipping `cand`.
   */
  function describeOutfitDiff(cand, baselineOutfit, withOutfit) {
    const slot = cand.type;
    const parts = [];

    if (slot === 'dress') {
      if (baselineOutfit.dress) {
        parts.push(`替换原连身装「${getItemName(baselineOutfit.dress.dressid)}」`);
      } else if (baselineOutfit.top || baselineOutfit.bottom) {
        const tbNames = [baselineOutfit.top, baselineOutfit.bottom]
          .filter(Boolean)
          .map((x) => `「${getItemName(x.dressid)}」`)
          .join(' + ');
        parts.push(`由上下装 ${tbNames} 切换为本连身装`);
      } else {
        parts.push('填补空缺的连身装槽位');
      }
    } else if (slot === 'top' || slot === 'bottom') {
      const partnerSlot = slot === 'top' ? 'bottom' : 'top';
      const partnerName = withOutfit[partnerSlot]
        ? `（搭配「${getItemName(withOutfit[partnerSlot].dressid)}」）`
        : '';
      if (baselineOutfit.dress) {
        parts.push(`由连身装「${getItemName(baselineOutfit.dress.dressid)}」切换为上下装${partnerName}`);
      } else if (baselineOutfit[slot]) {
        parts.push(`替换原${Optimizer.SLOT_LABELS_CN[slot]}「${getItemName(baselineOutfit[slot].dressid)}」${partnerName}`);
      } else {
        parts.push(`填补空缺的${Optimizer.SLOT_LABELS_CN[slot]}槽位${partnerName}`);
      }
    } else {
      if (baselineOutfit[slot]) {
        parts.push(`替换原${Optimizer.SLOT_LABELS_CN[slot]}「${getItemName(baselineOutfit[slot].dressid)}」`);
      } else {
        parts.push(`填补空缺的${Optimizer.SLOT_LABELS_CN[slot]}槽位`);
      }
    }

    // Count how many OTHER slots shifted to optimize Top-6 style synergy
    let shiftedOthers = 0;
    for (const s of Optimizer.SLOTS) {
      if (s === slot || s === 'top' || s === 'bottom' || s === 'dress') continue;
      const bId = baselineOutfit[s] ? baselineOutfit[s].dressid : null;
      const wId = withOutfit[s] ? withOutfit[s].dressid : null;
      if (bId !== wId) shiftedOthers++;
    }
    if (shiftedOthers > 0) {
      parts.push(`联动调整 ${shiftedOthers} 件其他部位以凑齐 Top-6 风格`);
    }

    return parts.join('；');
  }

  /**
   * Read currently selected Styles & Labels from `/` Tag Explorer DOM.
   */
  function readTagExplorerSelection() {
    const styles = [];
    const labels = [];
    if (!state.siteData) return { styles, labels };

    // Build reverse lookup maps across all 4 languages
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

  // ==================== Floating Toolbar ====================

  let toolbarEl = null;

  function renderToolbar() {
    if (!toolbarEl) {
      toolbarEl = document.createElement('div');
      toolbarEl.className = 'filh-toolbar';
      document.body.appendChild(toolbarEl);
    }
    toolbarEl.classList.toggle('filh-collapsed', !!state.settings.collapsed);

    const isExplore = location.pathname.startsWith('/explore');
    const isHome = location.pathname === '/' || location.pathname === '';

    let statusDot = 'warn';
    let statusText = '正在加载数据...';
    if (state.error) {
      statusDot = 'err';
      statusText = state.error;
    } else if (state.ready) {
      if (state.loggedIn) {
        statusDot = 'ok';
        statusText = `已同步衣柜 ${state.ownedIds.size} 件`;
      } else {
        statusDot = 'warn';
        statusText = '未登录账号（请先登录）';
      }
    }

    toolbarEl.innerHTML = `
      <div class="filh-toolbar-header" data-action="toggle-collapse">
        <div class="filh-toolbar-title">
          <span>✨ 怦然助手</span>
        </div>
        <span>${state.settings.collapsed ? '▲' : '▼'}</span>
      </div>
      <div class="filh-toolbar-body">
        <div class="filh-status-row">
          <span><span class="filh-status-dot ${statusDot}"></span>${escapeHtml(statusText)}</span>
          <button class="filh-btn filh-btn-secondary" style="padding:3px 7px;font-size:11px;" data-action="refresh" title="重新从账号同步衣柜">🔄</button>
        </div>

        <div class="filh-btn-row">
          ${
            isExplore
              ? `<button class="filh-btn filh-btn-primary" data-action="scan-explore" ${!state.ready ? 'disabled' : ''}>🔍 扫描本页涨分</button>`
              : `<button class="filh-btn filh-btn-primary" data-action="open-optimizer" ${!state.ready ? 'disabled' : ''}>⚡ 算最优搭配</button>`
          }
          ${
            isHome
              ? `<button class="filh-btn filh-btn-secondary" data-action="annotate-candidates" ${!state.ready ? 'disabled' : ''}>📊 标候选差值</button>`
              : `<button class="filh-btn filh-btn-secondary" data-action="open-optimizer" ${!state.ready ? 'disabled' : ''}>⚡ 查关卡最优</button>`
          }
        </div>

        <button class="filh-btn filh-btn-secondary" style="width:100%;" data-action="open-progress" ${!state.ready ? 'disabled' : ''}>
          📋 约会三星进度${
            state.siteData && state.siteData.datingLevels.length > 0
              ? `（已3★ ${state.clearedIds.size}/${state.siteData.datingLevels.length}）`
              : ''
          }
        </button>

        ${
          isExplore
            ? `
          <div class="filh-select-row">
            <span>角标判断范围：</span>
            <select class="filh-select" data-action="scan-filter">
              <option value="all" ${state.settings.scanFilter === 'all' ? 'selected' : ''}>时装周 + 约会</option>
              <option value="fw" ${state.settings.scanFilter === 'fw' ? 'selected' : ''}>仅时装周 (纯风格)</option>
              <option value="dating" ${state.settings.scanFilter === 'dating' ? 'selected' : ''}>仅约会 (风格+标签)</option>
            </select>
          </div>
        `
            : ''
        }

        <label class="filh-toggle-row" title="开启后，图鉴扫页与详情弹窗的约会判断只聚焦你尚未 3★ 通关的关卡">
          <span>🎯 约会仅聚焦未三星关卡</span>
          <input type="checkbox" data-action="toggle-focus-uncleared" ${state.settings.focusUncleared ? 'checked' : ''} />
        </label>

        <label class="filh-toggle-row" title="开启后绝不向网站发送任何新增/删除衣柜请求，100%纯本地只读算分">
          <span>🔒 只读安全模式（禁止改衣柜）</span>
          <input type="checkbox" data-action="toggle-readonly" ${state.settings.readOnly ? 'checked' : ''} />
        </label>

        ${
          state.lastScanSummary && isExplore
            ? `<div class="filh-scan-summary">${escapeHtml(state.lastScanSummary)}</div>`
            : ''
        }

        <a class="filh-support-link" href="https://buymeacoffee.com/console.log.itsestee" target="_blank" rel="noopener noreferrer" title="觉得好用可以请作者喝杯咖啡，感谢支持！">
          ☕ 觉得好用？请作者喝杯咖啡
        </a>
      </div>
    `;

    // Bind toolbar events
    toolbarEl.querySelector('[data-action="toggle-collapse"]').onclick = () => {
      state.settings.collapsed = !state.settings.collapsed;
      Api.saveSettings(state.settings);
      renderToolbar();
    };

    const refreshBtn = toolbarEl.querySelector('[data-action="refresh"]');
    if (refreshBtn) {
      refreshBtn.onclick = async () => {
        await refreshWardrobe(true);
      };
    }

    const scanBtn = toolbarEl.querySelector('[data-action="scan-explore"]');
    if (scanBtn) {
      scanBtn.onclick = () => scanExplorePage();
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
            ? '🎯 已开启「约会仅聚焦未三星关卡」'
            : '已切换为显示全部带标签约会关卡'
        );
      };
    }

    const filterSel = toolbarEl.querySelector('[data-action="scan-filter"]');
    if (filterSel) {
      filterSel.onchange = (e) => {
        state.settings.scanFilter = e.target.value;
        Api.saveSettings(state.settings);
        if (document.querySelector('.filh-card-badge')) {
          scanExplorePage();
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
            ? '🔒 已开启只读安全模式（不会发送任何修改衣柜请求）'
            : '✅ 已开启快捷入库按钮（仅手动点击触发）'
        );
        // Refresh card quick buttons & modal if open
        if (document.querySelector('.filh-card-badge')) {
          scanExplorePage();
        }
        refreshOpenModalPanel();
      };
    }
  }

  // ==================== /explore Batch Page Scanner ====================

  function scanExplorePage() {
    if (!state.ready || !state.evaluator) return;
    const cards = document.querySelectorAll('.selected-outfit .outfit-item');
    if (cards.length === 0) {
      showToast('当前页面没有检测到服饰卡片，请切换到图鉴分类页');
      return;
    }

    const t0 = performance.now();
    const filter = state.settings.scanFilter;
    let totalUnowned = 0;
    let worthCount = 0;
    let bonusCount = 0;
    let fwWorthCount = 0;
    let datingWorthCount = 0;

    cards.forEach((card) => {
      const dressid = extractDressIdFromElement(card);
      if (!dressid) return;

      // Clear old helper elements on this card
      card.querySelectorAll('.filh-card-badge, .filh-card-quickbtn').forEach((el) => el.remove());

      const owned = state.ownedIds.has(dressid);

      // Quick Add/Remove button (Mode B, hidden when readOnly or logged out)
      if (!state.settings.readOnly && state.loggedIn) {
        const qbtn = document.createElement('button');
        qbtn.className = `filh-card-quickbtn ${owned ? 'owned' : 'add'}`;
        qbtn.textContent = owned ? '✓' : '+';
        qbtn.title = owned ? '已在衣柜（点击移出）' : '一键加入我的衣柜';
        qbtn.onclick = async (e) => {
          e.stopPropagation();
          e.preventDefault();
          await handleWardrobeToggle(dressid, qbtn);
        };
        card.appendChild(qbtn);
      }

      if (owned) return;
      totalUnowned++;

      const summary = state.evaluator.evaluateItemSummary(dressid);
      if (!summary) return;

      const realFw = summary.maxFwDelta;
      const realDating = summary.maxDatingStageDelta;
      const selfPure = summary.ownPureDelta > 0 ? summary.ownPureDelta : 0;
      const selfLabel = summary.ownLabelDelta > 0 ? summary.ownLabelDelta : 0;

      const showFw = filter !== 'dating' && realFw > 0;
      const showDating = filter !== 'fw' && realDating > 0;
      const showSelfBonus =
        (filter !== 'dating' && selfPure > 0) || (filter !== 'fw' && selfLabel > 0);

      if (realFw > 0) fwWorthCount++;
      if (realDating > 0) datingWorthCount++;

      const badge = document.createElement('div');
      badge.className = 'filh-card-badge';

      if (showFw && showDating) {
        worthCount++;
        badge.classList.add('both');
        badge.textContent = '双涨';
        badge.title = `时装周 +${realFw} / 约会关卡 +${realDating}`;
      } else if (showFw) {
        worthCount++;
        badge.classList.add('fw');
        badge.textContent = '时装周';
        badge.title = `时装周最高 +${realFw}`;
      } else if (showDating) {
        worthCount++;
        badge.classList.add('dating');
        badge.textContent = '约会';
        badge.title = `约会关卡最高 +${realDating}`;
      } else if (showSelfBonus) {
        bonusCount++;
        badge.classList.add('bonus');
        badge.textContent = '加分';
        const tipParts = [];
        if (selfPure > 0) tipParts.push(`自身纯风格 +${selfPure}`);
        if (selfLabel > 0) tipParts.push(`自身风格+标签 +${selfLabel}`);
        badge.title = `现有主题/关卡无涨分，但${tipParts.join('、')}`;
      } else {
        badge.classList.add('skip');
        badge.textContent = '已有平替';
      }

      card.appendChild(badge);
    });

    const elapsed = Math.round(performance.now() - t0);
    const skipCount = totalUnowned - worthCount - bonusCount;
    state.lastScanSummary = `已扫描 ${totalUnowned} 件未拥有（${elapsed}ms）：实战涨分 ${worthCount} 件（时装周 ${fwWorthCount} / 约会 ${datingWorthCount}），仅自身加分 ${bonusCount} 件，已有平替 ${skipCount} 件`;
    renderToolbar();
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
      maxDatingDelta,
      isWorthBuying
    } = evalData;

    const top2Text = ownTop2Styles.map(getStyleName).join(' + ');
    const labelsText = ownLabels.length > 0 ? ownLabels.map(getLabelName).join('、') : '无标签';

    const hasRealUpgrade = fwUpgrades.length > 0 || datingUpgrades.length > 0;
    const hasOnlySelfBonus =
      !hasRealUpgrade &&
      (ownPureEval.delta > 0 || (ownLabels.length > 0 && ownLabelEval.delta > 0));

    // Verdict banner
    let verdictClass = owned
      ? 'owned'
      : hasRealUpgrade
      ? 'buy'
      : hasOnlySelfBonus
      ? 'bonus'
      : 'skip';
    let verdictTitle = '';
    if (owned) {
      verdictTitle = '✅ 你已拥有这件服饰（以下为当前配装强度参考）';
    } else if (!state.loggedIn) {
      verdictTitle = '⚠️ 尚未登录账号：请先登录网站账号以对比你自己的衣柜';
    } else if (hasRealUpgrade) {
      verdictTitle = '🟢 建议入手！装进整套 13 部位后可打破你当前衣柜最高分';
    } else if (hasOnlySelfBonus) {
      verdictTitle = '🟠 仅自身主风格(+标签)加分：现有时装周主题与约会关卡均无涨分，可按需备选';
    } else {
      verdictTitle = '⚪ 可以省钱：全部 64 个时装周主题、约会关卡及自身主风格+标签均无提升';
    }

    const fwChip =
      fwUpgrades.length > 0
        ? `<span class="filh-chip green">🏆 时装周：${fwUpgrades.length} 主题涨分 (最高 +${maxFwDelta})</span>`
        : ownPureEval.delta > 0
        ? `<span class="filh-chip amber">✨ 自身纯风格：+${ownPureEval.delta}</span>`
        : `<span class="filh-chip gray">🏆 时装周：无提升</span>`;

    const datingChip =
      datingUpgrades.length > 0
        ? `<span class="filh-chip pink">💕 约会关卡：${datingUpgrades.length} 关涨分 (最高 +${maxDatingStageDelta})</span>`
        : ownLabels.length > 0 && ownLabelEval.delta > 0
        ? `<span class="filh-chip amber">✨ 自身风格+标签：+${ownLabelEval.delta}</span>`
        : `<span class="filh-chip gray">💕 约会/标签：无提升</span>`;

    // Default active tab: if FW upgrades exist -> 'fw', else if Dating upgrades exist -> 'dating', else 'fw'
    const defaultTab = fwUpgrades.length > 0 || maxDatingDelta === 0 ? 'fw' : 'dating';

    // Build Body Compare HTML helper (Dress vs Top+Bottom)
    function renderBodyCompareHtml(bc, titleLabel) {
      if (!bc) return '';
      const pairNames =
        bc.ownedPairItems.length > 0
          ? bc.ownedPairItems.map((x) => `「${escapeHtml(getItemName(x.dressid))}」`).join(' + ')
          : '无';
      const dressName = bc.ownedDressItem
        ? `「${escapeHtml(getItemName(bc.ownedDressItem.dressid))}」`
        : '无';
      const candNames = bc.candBodyItems
        .map((x) => `「${escapeHtml(getItemName(x.dressid))}」`)
        .join(' + ');
      return `
        <div class="filh-body-box">
          <strong>👗 连身装 vs 上下装专项对比（${escapeHtml(titleLabel)}）：</strong><br/>
          • 你现有最强连身装：${dressName} = <b>${bc.ownedDressScore}</b> 分<br/>
          • 你现有最强上下装：${pairNames} = <b>${bc.ownedPairScore}</b> 分<br/>
          • 买入此件最优穿法：${candNames} = <b>${bc.candBodyScore}</b> 分
          （净差 <span class="${bc.bodyDelta > 0 ? 'filh-delta-pos' : 'filh-delta-neg'}">${
            bc.bodyDelta > 0 ? '+' + bc.bodyDelta : bc.bodyDelta
          }</span>）
        </div>
      `;
    }

    // Tab 1: Fashion Week (64 themes + own Top-2 pure styles)
    let fwTabHtml = '';
    fwTabHtml += `
      <div class="filh-row-card filh-clickable" data-open-kind="custom" data-styles="${ownTop2Styles.join(',')}" data-labels="" data-title="${escapeHtml(`纯主风格：${top2Text}`)}" style="background:#f8f5ff;border-color:#ddd0f7;margin-bottom:7px;">
        <div class="filh-row-top">
          <span>📌 自身前 2 主风格纯风格测试（${escapeHtml(top2Text)}）</span>
          <span class="${ownPureEval.delta > 0 ? 'filh-delta-pos' : 'filh-delta-neg'}">
            ${ownPureEval.baselineScore} → ${ownPureEval.withScore} (${
              ownPureEval.delta > 0 ? '+' + ownPureEval.delta : ownPureEval.delta
            })
          </span>
        </div>
        <div class="filh-row-sub">${escapeHtml(
          describeOutfitDiff(cand, ownPureEval.baselineOutfit, ownPureEval.withOutfit)
        )}</div>
        <div class="filh-row-hint">👆 点击查看当前最高分全部 13 部位搭配 ▸</div>
      </div>
    `;
    if (ownPureEval.bodyCompare) {
      fwTabHtml += renderBodyCompareHtml(ownPureEval.bodyCompare, `纯风格 ${top2Text}`);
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
            <div class="filh-row-hint">👆 点击查看最高分全部 13 部位搭配 ▸</div>
          </div>
        `;
      }
      fwTabHtml += `</div>`;
    } else {
      fwTabHtml += `<div style="color:#6b7280;margin:4px 0 6px;">在全部 ${state.siteData.fashionShows.length} 个时装周主题中均无法超过你现有衣柜最高分。最接近的 3 个主题（点击可看当前最高分全套搭配）：</div><div class="filh-list">`;
      for (const rec of fwClosest) {
        const stText = rec.stage.styles.map(getStyleName).join(' + ');
        fwTabHtml += `
          <div class="filh-row-card filh-clickable" data-open-kind="fs" data-stage-id="${rec.stage.id}">
            <div class="filh-row-top">
              <span>${escapeHtml(Parser.localize(rec.stage.name))} <small style="color:#7c6d96">[${escapeHtml(stText)}]</small></span>
              <span class="filh-delta-neg">${rec.delta === 0 ? '持平 (0)' : rec.delta} <small>(${rec.baselineScore} vs ${rec.withScore})</small></span>
            </div>
            <div class="filh-row-sub">${escapeHtml(
              describeOutfitDiff(cand, rec.baselineOutfit, rec.withOutfit)
            )}</div>
            <div class="filh-row-hint">👆 点击查看最高分全部 13 部位搭配 ▸</div>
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
            ? `🎯 已开启「仅看未三星约会关卡」（已过滤 ${state.clearedIds.size} 个已3★关）`
            : `📋 当前显示全部带标签约会关卡（未三星优先置顶）`
        }</span>
        <button class="filh-btn filh-btn-secondary" style="padding:3px 8px;font-size:11px;flex-shrink:0;" data-action="modal-open-progress">管理三星进度</button>
      </div>
    `;
    datingTabHtml += `
      <div class="filh-row-card filh-clickable" data-open-kind="custom" data-styles="${ownTop2Styles.join(',')}" data-labels="${ownLabels.join(',')}" data-title="${escapeHtml(`主风格+标签：${top2Text} · ${labelsText}`)}" style="background:#fdf2f8;border-color:#fbcfe8;margin-bottom:7px;">
        <div class="filh-row-top">
          <span>🏷️ 自身主风格 + 标签测试（${escapeHtml(top2Text)} · ${escapeHtml(labelsText)}）</span>
          <span class="${ownLabelEval.delta > 0 ? 'filh-delta-pos' : 'filh-delta-neg'}">
            ${ownLabelEval.baselineScore} → ${ownLabelEval.withScore} (${
              ownLabelEval.delta > 0 ? '+' + ownLabelEval.delta : ownLabelEval.delta
            })
          </span>
        </div>
        <div class="filh-row-sub">${escapeHtml(
          describeOutfitDiff(cand, ownLabelEval.baselineOutfit, ownLabelEval.withOutfit)
        )}</div>
        <div class="filh-row-hint">👆 点击查看当前最高分全部 13 部位搭配 ▸</div>
      </div>
    `;
    if (ownLabelEval.bodyCompare) {
      datingTabHtml += renderBodyCompareHtml(ownLabelEval.bodyCompare, `${top2Text} + ${labelsText}`);
    }

    if (datingUpgrades.length > 0) {
      const showLimit = 25;
      const limitHint =
        datingUpgrades.length > showLimit ? `，当前显示前 ${showLimit} 关` : '';
      const listScopeText = state.settings.focusUncleared
        ? '实测可涨分的未三星约会关卡'
        : '实测可涨分的带标签约会关卡';
      datingTabHtml += `<div style="font-weight:600;margin:6px 0 4px;">${listScopeText}（共 ${datingUpgrades.length} 关${limitHint}，点击可看全套搭配）：</div><div class="filh-list">`;
      for (const rec of datingUpgrades.slice(0, showLimit)) {
        const partner = Parser.localize(rec.stage.partner);
        const stageName = formatDatingStageName(rec.stage);
        const stText = rec.stage.styles.map(getStyleName).join('+');
        const lbText = rec.stage.labels.map(getLabelName).join('、');
        const lbHtml =
          rec.stage.labels.length > 0
            ? `<span class="filh-hl">标签：${escapeHtml(lbText)}</span>`
            : '';
        const star3Tag = rec.crossesStar3
          ? `<span class="filh-chip green" style="margin-left:4px;">⭐ 可冲 3★!</span>`
          : '';
        const clearedTag = rec.isCleared
          ? `<span class="filh-chip gray" style="margin-left:4px;">✅ 已三星</span>`
          : '';
        const starLineHtml = renderDatingStarLine(rec.baselineScore, rec.withScore, rec.stage);
        datingTabHtml += `
          <div class="filh-row-card filh-clickable" data-open-kind="dl" data-stage-id="${rec.stage.id}">
            <div class="filh-row-top">
              <span>💕 ${escapeHtml(partner)} ${escapeHtml(stageName)} ${star3Tag}${clearedTag}</span>
              <span class="filh-delta-pos">+${rec.delta} <small style="color:#625678;font-weight:500">(${rec.baselineScore}→${rec.withScore})</small></span>
            </div>
            <div class="filh-row-sub">
              要求：${escapeHtml(stText)}${lbHtml}
              ${starLineHtml}
              <div style="margin-top:2px;">${escapeHtml(describeOutfitDiff(cand, rec.baselineOutfit, rec.withOutfit))}</div>
            </div>
            <div class="filh-row-hint">👆 点击查看最高分全部 13 部位搭配 ▸</div>
          </div>
        `;
      }
      datingTabHtml += `</div>`;
    } else if (!state.settings.focusUncleared && ownLabels.length === 0) {
      datingTabHtml += `<div style="color:#6b7280;margin-top:6px;">这件服饰没有特殊标签，主要看「时装周（纯风格）」表现即可。</div>`;
    } else {
      const emptyMsg = state.settings.focusUncleared
        ? '在你尚未 3★ 通关的约会关卡中，该服饰均无额外涨分。最接近的未三星关卡（点击可看全套搭配）：'
        : '在现有已收录的带标签约会关卡中，该服饰均无额外涨分。最接近的关卡（点击可看全套搭配）：';
      datingTabHtml += `<div style="color:#6b7280;margin:4px 0 6px;">${emptyMsg}</div><div class="filh-list">`;
      for (const rec of datingClosest) {
        const partner = Parser.localize(rec.stage.partner);
        const stageName = formatDatingStageName(rec.stage);
        const clearedTag = rec.isCleared
          ? `<span class="filh-chip gray" style="margin-left:4px;">✅ 已三星</span>`
          : '';
        const starLineHtml = renderDatingStarLine(rec.baselineScore, rec.withScore, rec.stage);
        datingTabHtml += `
          <div class="filh-row-card filh-clickable" data-open-kind="dl" data-stage-id="${rec.stage.id}">
            <div class="filh-row-top">
              <span>${escapeHtml(partner)} ${escapeHtml(stageName)} ${clearedTag}</span>
              <span class="filh-delta-neg">${rec.delta === 0 ? '持平 (0)' : rec.delta} <small>(${rec.baselineScore} vs ${rec.withScore})</small></span>
            </div>
            <div class="filh-row-sub">${starLineHtml}</div>
            <div class="filh-row-hint">👆 点击查看最高分全部 13 部位搭配 ▸</div>
          </div>
        `;
      }
      datingTabHtml += `</div>`;
    }

    // Wardrobe Action button (Mode B)
    let actionHtml = '';
    if (!state.loggedIn) {
      actionHtml = `<span style="font-size:11.5px;color:#7c6d96;">登录后可使用一键加入衣柜与个人对比</span>`;
    } else if (state.settings.readOnly) {
      actionHtml = `<span style="font-size:11.5px;color:#6b7280;">🔒 只读安全模式已开启（不发送任何修改请求）</span>`;
    } else if (owned) {
      actionHtml = `
        <span style="font-size:12px;color:#15803d;font-weight:600;">✓ 已在你的衣柜中</span>
        <button class="filh-btn filh-btn-danger-outline" data-action="modal-wardrobe-toggle">移出衣柜</button>
      `;
    } else {
      actionHtml = `
        <span style="font-size:12px;color:#5b4c73;">买完顺手点一下直接入库：</span>
        <button class="filh-btn filh-btn-success" data-action="modal-wardrobe-toggle">➕ 加入我的衣柜</button>
      `;
    }

    panel.innerHTML = `
      <div class="filh-verdict ${verdictClass}">
        <div>${verdictTitle}</div>
        <div class="filh-chips">${fwChip}${datingChip}</div>
      </div>

      <div class="filh-tabs">
        <button class="filh-tab ${defaultTab === 'fw' ? 'active' : ''}" data-tab="fw">
          🏆 时装周 (${fwUpgrades.length} 主题涨分)
        </button>
        <button class="filh-tab ${defaultTab === 'dating' ? 'active' : ''}" data-tab="dating">
          💕 约会 / 标签 (${datingUpgrades.length} 关涨分)
        </button>
      </div>

      <div class="filh-tab-content" data-pane="fw" style="display:${defaultTab === 'fw' ? 'block' : 'none'}">
        ${fwTabHtml}
      </div>
      <div class="filh-tab-content" data-pane="dating" style="display:${defaultTab === 'dating' ? 'block' : 'none'}">
        ${datingTabHtml}
      </div>

      <div class="filh-modal-actions">${actionHtml}</div>
    `;

    // Wire tab switching
    panel.querySelectorAll('.filh-tab').forEach((btn) => {
      btn.onclick = () => {
        const target = btn.dataset.tab;
        panel.querySelectorAll('.filh-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === target));
        panel.querySelectorAll('.filh-tab-content').forEach((p) => {
          p.style.display = p.dataset.pane === target ? 'block' : 'none';
        });
      };
    });

    // Wire clickable stage cards -> open 13-slot Global Optimal Outfit Drawer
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
            title: card.dataset.title || '自定义条件',
            compareCandidate: cand
          });
        }
      };
    });

    // Wire progress manager button inside modal
    const modalProgBtn = panel.querySelector('[data-action="modal-open-progress"]');
    if (modalProgBtn) {
      modalProgBtn.onclick = () => openProgressDrawer();
    }

    // Wire wardrobe toggle
    const toggleBtn = panel.querySelector('[data-action="modal-wardrobe-toggle"]');
    if (toggleBtn) {
      toggleBtn.onclick = async () => {
        await handleWardrobeToggle(dressid, toggleBtn);
      };
    }

    const closeBtn = getwayBox.querySelector('button.close');
    if (closeBtn) {
      getwayBox.insertBefore(panel, closeBtn);
    } else {
      getwayBox.appendChild(panel);
    }
  }

  function refreshOpenModalPanel() {
    const getwayBox = document.querySelector('[role="dialog"] .getway-box');
    if (!getwayBox) return;
    const dressid = extractDressIdFromElement(getwayBox);
    if (dressid) {
      renderModalDecisionPanel(getwayBox, dressid);
    }
  }

  // ==================== Wardrobe Mutate Handler ====================

  async function handleWardrobeToggle(dressid, btnEl) {
    const isOwned = state.ownedIds.has(Number(dressid));
    const action = isOwned ? 'remove' : 'add';
    const prevText = btnEl.textContent;
    btnEl.disabled = true;
    btnEl.classList.add('busy');
    if (btnEl.classList.contains('filh-card-quickbtn')) {
      btnEl.textContent = '…';
    } else {
      btnEl.textContent = action === 'add' ? '正在加入...' : '正在移出...';
    }

    try {
      const res = await Api.mutateWardrobe(action, dressid, state.settings);
      state.ownedIds = res.ownedIds;
      state.evaluator.setWardrobe(state.ownedIds);
      showToast(
        action === 'add'
          ? `✅ 已将「${getItemName(dressid)}」加入衣柜（共 ${state.ownedIds.size} 件）`
          : `已将「${getItemName(dressid)}」移出衣柜（共 ${state.ownedIds.size} 件）`
      );
      renderToolbar();

      // Sync visual .owned class on /explore cards immediately
      document.querySelectorAll('.selected-outfit .outfit-item').forEach((card) => {
        if (extractDressIdFromElement(card) === Number(dressid)) {
          card.classList.toggle('owned', action === 'add');
        }
      });

      // Re-run badges if already scanned, and refresh modal if open
      if (document.querySelector('.filh-card-badge')) {
        scanExplorePage();
      }
      refreshOpenModalPanel();
    } catch (err) {
      showToast('❌ ' + (err.message || '操作失败'));
      btnEl.textContent = prevText;
      btnEl.disabled = false;
      btnEl.classList.remove('busy');
    }
  }

  // ==================== Tag Explorer Candidate Delta Badges ====================

  function annotateTagExplorerCandidates(notify = false) {
    if (!state.ready || !state.evaluator) return;
    const { styles, labels } = readTagExplorerSelection();
    if (styles.length === 0 && labels.length === 0) {
      if (notify) showToast('请先在页面上方选择风格或关卡，再点「标候选差值」');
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
        badge.textContent = `整套 +${res.delta}`;
        badge.title = `装入你的最优 13 部位后：${res.baselineScore} → ${res.withScore} (+${res.delta})`;
      } else if (res.delta === 0) {
        badge.classList.add('eq');
        badge.textContent = '整套持平';
        badge.title = `与你当前衣柜最优整套同分 (${res.baselineScore})`;
      } else {
        badge.classList.add('down');
        badge.textContent = `整套 ${res.delta}`;
        badge.title = `装入最优整套后为 ${res.withScore}，低于当前最优 ${res.baselineScore}`;
      }
      scoreEl.appendChild(badge);
      count++;
    });

    if (notify) {
      showToast(`已为 ${count} 件可见候选服饰标出「整套 13 部位真实分差」（基准 ${ctx.baselineScore.display} 分）`);
    }
  }

  // ==================== Global Optimal Outfit Drawer ====================

  function openOptimalDrawer(opts = {}) {
    if (!state.ready || !state.evaluator) return;

    const existing = document.querySelector('.filh-optimal-backdrop');
    if (existing) existing.remove();

    const partnerOrder = [400001, 400002, 400003, 400004];
    const partnerLabels = {
      400001: '关存',
      400002: '顾星尘',
      400003: '言一驰',
      400004: '夏木'
    };

    const detected = readTagExplorerSelection();

    // Cascading selector state:
    // category: 'fs' (时装周) | 'dl' (约会) | 'custom' (仅从当前页/单品自测打开时作为初始态)
    let category = opts.mode || (detected.styles.length > 0 ? 'custom' : 'fs');
    let selectedFsId =
      opts.fsId ||
      (state.siteData.fashionShows[0] ? state.siteData.fashionShows[0].id : null);
    let selectedPartnerId = 400001;
    let selectedDlId = opts.dlId || null;
    let onlyLabeledDating = false;

    // Optional candidate comparison (when clicked from a specific outfit's modal!)
    let compareCandidate = opts.compareCandidate || null;
    let viewVariant = 'baseline'; // 'baseline' (当前衣柜最高) | 'withCand' (穿上候选件后最高)

    let activeStyles = [];
    let activeLabels = [];
    let activeTitle = '';

    // Initialize from opts
    if (opts.mode === 'fs' && selectedFsId) {
      const fs = state.siteData.fashionShows.find((x) => x.id === selectedFsId);
      if (fs) {
        activeStyles = fs.styles;
        activeLabels = fs.labels;
        activeTitle = `🏆 时装周：${Parser.localize(fs.name)}`;
      }
    } else if (opts.mode === 'dl' && selectedDlId) {
      const dl = state.siteData.datingLevels.find((x) => x.id === selectedDlId);
      if (dl) {
        selectedPartnerId = dl.prinid;
        activeStyles = dl.styles;
        activeLabels = dl.labels;
        activeTitle = `💕 约会：${Parser.localize(dl.partner)} ${formatDatingStageName(dl)}`;
      }
    } else if (opts.mode === 'custom' && opts.styles) {
      activeStyles = opts.styles;
      activeLabels = opts.labels || [];
      activeTitle = opts.title || '自定义条件';
    } else if (detected.styles.length > 0 || detected.labels.length > 0) {
      category = 'custom';
      activeStyles = detected.styles;
      activeLabels = detected.labels;
      activeTitle = '当前页面所选条件';
    } else if (state.siteData.fashionShows[0]) {
      category = 'fs';
      const fs = state.siteData.fashionShows[0];
      selectedFsId = fs.id;
      activeStyles = fs.styles;
      activeLabels = fs.labels;
      activeTitle = `🏆 时装周：${Parser.localize(fs.name)}`;
    }

    function getPartnerStages(prinid, onlyLabeled) {
      return state.siteData.datingLevels
        .filter((dl) => dl.prinid === prinid && (!onlyLabeled || dl.labels.length > 0))
        .sort((a, b) => a.mapid - b.mapid || a.stageid - b.stageid);
    }

    const backdrop = document.createElement('div');
    backdrop.className = 'filh-drawer-backdrop filh-optimal-backdrop';
    backdrop.onclick = (e) => {
      if (e.target === backdrop) backdrop.remove();
    };

    const drawer = document.createElement('div');
    drawer.className = 'filh-drawer';
    backdrop.appendChild(drawer);
    document.body.appendChild(backdrop);

    function renderDrawerContent() {
      const ctx = state.evaluator.getContext(activeStyles, activeLabels);
      const candEval = compareCandidate
        ? Optimizer.evaluateCandidateInContext(ctx, compareCandidate)
        : null;

      const showingWithCand = Boolean(candEval && viewVariant === 'withCand');
      const displayOutfit = showingWithCand ? candEval.withOutfit : ctx.baselineOutfit;
      const displayScore = showingWithCand ? candEval.withScore : ctx.baselineScore.display;

      // Also compute forced-Dress optimal full outfit vs forced-Top+Bottom optimal full outfit
      let bestFullDressRaw = -1;
      let bestFullDressIdx = 0;
      let bestFullTBRaw = -1;
      let bestFullTBIdx = 0;
      for (let si = 0; si < ctx.subsets.length; si++) {
        const dVal = ctx.nonBodySum[si] + ctx.bestSlotVal.dress[si];
        if (dVal > bestFullDressRaw) {
          bestFullDressRaw = dVal;
          bestFullDressIdx = si;
        }
        const tbVal = ctx.nonBodySum[si] + ctx.bestSlotVal.top[si] + ctx.bestSlotVal.bottom[si];
        if (tbVal > bestFullTBRaw) {
          bestFullTBRaw = tbVal;
          bestFullTBIdx = si;
        }
      }
      const fullDressScore = Optimizer.computeCombinedScore(
        Object.values(ctx.reconstructOutfit(bestFullDressIdx, 'dress')),
        activeStyles,
        activeLabels
      ).display;
      const fullTBScore = Optimizer.computeCombinedScore(
        Object.values(ctx.reconstructOutfit(bestFullTBIdx, 'tb')),
        activeStyles,
        activeLabels
      ).display;

      const stylesStr = activeStyles.map(getStyleName).join(' + ') || '无';
      const labelsStr = activeLabels.map(getLabelName).join('、') || '无（纯风格）';

      // Cascading Dropdown HTML:
      // 1) Category selector: 时装周 / 约会
      // 2a) If 时装周 -> Fashion Show theme dropdown
      // 2b) If 约会 -> Character dropdown (关存 / 顾星尘 / 言一驰 / 夏木) + Stage dropdown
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
            <span class="filh-cascade-label">选择主题</span>
            <select class="filh-select" data-action="pick-fs">
              ${category !== 'fs' ? '<option value="" selected>-- 请选择时装周主题 --</option>' : ''}
              ${fsOptions}
            </select>
          </div>
        `;
      } else {
        const partnerOptions = partnerOrder
          .map((pid) => {
            const cnt = getPartnerStages(pid, onlyLabeledDating).length;
            const sel = pid === selectedPartnerId ? 'selected' : '';
            return `<option value="${pid}" ${sel}>${escapeHtml(partnerLabels[pid])}（${cnt} 关）</option>`;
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
            const lb = dl.labels.length > 0 ? ' · 🏷️' + dl.labels.map(getLabelName).join('、') : '';
            return `<option value="${dl.id}" ${sel}>${escapeHtml(formatDatingStageName(dl))} [${escapeHtml(st)}${escapeHtml(lb)}]</option>`;
          })
          .join('');

        subSelectorHtml = `
          <div class="filh-cascade-row">
            <span class="filh-cascade-label">选择角色</span>
            <select class="filh-select" data-action="pick-partner">${partnerOptions}</select>
            <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#554670;cursor:pointer;white-space:nowrap;">
              <input type="checkbox" data-action="toggle-only-labeled" ${onlyLabeledDating ? 'checked' : ''} />
              仅看带标签关卡
            </label>
          </div>
          <div class="filh-cascade-row">
            <span class="filh-cascade-label">选择关卡</span>
            <select class="filh-select" data-action="pick-dl">${dlOptions}</select>
          </div>
        `;
      }

      // Candidate vs Baseline toggle tabs (when opened from a specific outfit's modal)
      const compareTabsHtml = candEval
        ? `
          <div class="filh-compare-tabs">
            <button class="filh-compare-tab ${!showingWithCand ? 'active' : ''}" data-action="view-variant" data-variant="baseline">
              📦 当前衣柜最高搭配：${candEval.baselineScore.toLocaleString()} 分
            </button>
            <button class="filh-compare-tab ${showingWithCand ? 'active' : ''}" data-action="view-variant" data-variant="withCand">
              ✨ 穿上「${escapeHtml(getItemName(compareCandidate.dressid))}」后：${candEval.withScore.toLocaleString()} 分 (${
                candEval.delta > 0 ? '+' + candEval.delta : candEval.delta
              })
            </button>
          </div>
        `
        : '';

      const slotCardsHtml = Optimizer.SLOTS.filter((s) => displayOutfit[s])
        .map((s) => {
          const it = displayOutfit[s];
          const single = Optimizer.computeSingleItemScore(it, activeStyles, activeLabels).display;
          const isChanged =
            showingWithCand &&
            (!ctx.baselineOutfit[s] || ctx.baselineOutfit[s].dressid !== it.dressid);
          const changedTag = isChanged
            ? it.dressid === compareCandidate.dressid
              ? ' · ✨新衣'
              : ' · 🔄联动'
            : '';
          return `
            <div class="filh-slot-item ${isChanged ? 'filh-changed' : ''}">
              <img src="./outfits/${it.dressid}.png" alt="" />
              <div class="filh-slot-meta">
                <div class="filh-slot-type">${escapeHtml(Optimizer.SLOT_LABELS_CN[s])} · 单件 ${single}${changedTag}</div>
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
            ⭐ 当前评星：${formatStarIcons(curStars)}<span class="filh-hl">分数线：1★ ${activeDlStage.star1.toLocaleString()} · 2★ ${activeDlStage.star2.toLocaleString()} · 3★ ${activeDlStage.star3.toLocaleString()}</span>
          </div>
        `;
      }

      drawer.innerHTML = `
        <div class="filh-drawer-header">
          <h3>⚡ 13 部位全局最优搭配（精确 Top-6 算分）</h3>
          <button class="filh-drawer-close" data-action="close">×</button>
        </div>
        <div class="filh-drawer-body">
          <div class="filh-cascade-bar">
            <div class="filh-cascade-row">
              <span class="filh-cascade-label">选择模式</span>
              <select class="filh-select" data-action="pick-category">
                <option value="fs" ${catSelectValue === 'fs' ? 'selected' : ''}>🏆 时装周（纯风格 · 共 ${state.siteData.fashionShows.length} 主题）</option>
                <option value="dl" ${catSelectValue === 'dl' ? 'selected' : ''}>💕 约会（关存 / 顾星尘 / 言一驰 / 夏木）</option>
              </select>
            </div>
            ${subSelectorHtml}
          </div>

          ${compareTabsHtml}

          <div class="filh-verdict owned" style="margin-bottom:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <span>${escapeHtml(activeTitle)}</span>
              <span style="font-size:17px;">${showingWithCand ? '试穿综合分' : '最高综合分'}：<b>${displayScore.toLocaleString()}</b></span>
            </div>
            <div style="font-weight:500;font-size:12px;margin-top:5px;">
              风格：${escapeHtml(stylesStr)}${
                activeLabels.length > 0
                  ? `<span class="filh-hl">标签：${escapeHtml(labelsStr)}</span>`
                  : ''
              }
            </div>
            ${drawerStarHtml}
          </div>

          ${
            !showingWithCand
              ? `
            <div class="filh-body-box" style="margin-bottom:0;">
              <b>👗 你当前衣柜「连身装」 vs 「上衣 + 下装」整套最终总分对比：</b><br/>
              • 穿连身装方案整套最高：<b>${fullDressScore.toLocaleString()}</b> 分（连身装单件最高 ${ctx.bestDressScore.display}）<br/>
              • 穿上下装方案整套最高：<b>${fullTBScore.toLocaleString()}</b> 分（上下装两件最优组合 ${ctx.bestPairScore.display}）<br/>
              👉 推荐：<b>${fullDressScore >= fullTBScore ? '穿连身装' : '穿上下装'}</b>（领先 ${Math.abs(
                fullDressScore - fullTBScore
              )} 分）
            </div>
          `
              : ''
          }

          ${
            state.ownedIds.size === 0
              ? `<div style="color:#b45309;font-size:12.5px;">⚠️ 当前衣柜为空或未登录，请先登录账号并同步衣柜后再计算。</div>`
              : `<div class="filh-outfit-grid">${slotCardsHtml}</div>`
          }
        </div>
      `;

      drawer.querySelector('[data-action="close"]').onclick = () => backdrop.remove();

      // 1. Category changed (时装周 <-> 约会)
      const catSel = drawer.querySelector('[data-action="pick-category"]');
      if (catSel) {
        catSel.onchange = (e) => {
          const val = e.target.value;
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
              activeTitle = `🏆 时装周：${Parser.localize(fs.name)}`;
            }
          } else {
            category = 'dl';
            const stages = getPartnerStages(selectedPartnerId, onlyLabeledDating);
            const dl = stages.find((x) => x.id === selectedDlId) || stages[0];
            if (dl) {
              selectedDlId = dl.id;
              activeStyles = dl.styles;
              activeLabels = dl.labels;
              activeTitle = `💕 约会：${Parser.localize(dl.partner)} ${formatDatingStageName(dl)}`;
            }
          }
          renderDrawerContent();
        };
      }

      // 2a. Fashion Show theme changed
      const fsSel = drawer.querySelector('[data-action="pick-fs"]');
      if (fsSel) {
        fsSel.onchange = (e) => {
          const id = parseInt(e.target.value, 10);
          const fs = state.siteData.fashionShows.find((x) => x.id === id);
          if (fs) {
            category = 'fs';
            selectedFsId = fs.id;
            activeStyles = fs.styles;
            activeLabels = fs.labels;
            activeTitle = `🏆 时装周：${Parser.localize(fs.name)}`;
            renderDrawerContent();
          }
        };
      }

      // 2b. Partner changed (关存 / 顾星尘 / 言一驰 / 夏木)
      const partnerSel = drawer.querySelector('[data-action="pick-partner"]');
      if (partnerSel) {
        partnerSel.onchange = (e) => {
          selectedPartnerId = parseInt(e.target.value, 10);
          category = 'dl';
          const stages = getPartnerStages(selectedPartnerId, onlyLabeledDating);
          if (stages.length > 0) {
            const dl = stages[0];
            selectedDlId = dl.id;
            activeStyles = dl.styles;
            activeLabels = dl.labels;
            activeTitle = `💕 约会：${Parser.localize(dl.partner)} ${formatDatingStageName(dl)}`;
          }
          renderDrawerContent();
        };
      }

      // 2c. Only labeled dating stages checkbox
      const onlyLabCheck = drawer.querySelector('[data-action="toggle-only-labeled"]');
      if (onlyLabCheck) {
        onlyLabCheck.onchange = (e) => {
          onlyLabeledDating = !!e.target.checked;
          const stages = getPartnerStages(selectedPartnerId, onlyLabeledDating);
          if (stages.length > 0 && !stages.some((x) => x.id === selectedDlId)) {
            const dl = stages[0];
            selectedDlId = dl.id;
            activeStyles = dl.styles;
            activeLabels = dl.labels;
            activeTitle = `💕 约会：${Parser.localize(dl.partner)} ${formatDatingStageName(dl)}`;
          }
          renderDrawerContent();
        };
      }

      // 2d. Specific dating stage changed
      const dlSel = drawer.querySelector('[data-action="pick-dl"]');
      if (dlSel) {
        dlSel.onchange = (e) => {
          const id = parseInt(e.target.value, 10);
          const dl = state.siteData.datingLevels.find((x) => x.id === id);
          if (dl) {
            category = 'dl';
            selectedDlId = dl.id;
            activeStyles = dl.styles;
            activeLabels = dl.labels;
            activeTitle = `💕 约会：${Parser.localize(dl.partner)} ${formatDatingStageName(dl)}`;
            renderDrawerContent();
          }
        };
      }

      // 3. Variant toggle (Baseline vs With Candidate)
      drawer.querySelectorAll('[data-action="view-variant"]').forEach((btn) => {
        btn.onclick = () => {
          viewVariant = btn.dataset.variant;
          renderDrawerContent();
        };
      });
    }

    renderDrawerContent();
  }

  // ==================== 3-Star Progress Manager Drawer ====================

  function openProgressDrawer() {
    if (!state.ready || !state.evaluator) return;

    const existing = document.querySelector('.filh-progress-backdrop');
    if (existing) existing.remove();

    const partnerOrder = [400001, 400002, 400003, 400004];
    const partnerLabels = {
      400001: '关存',
      400002: '顾星尘',
      400003: '言一驰',
      400004: '夏木'
    };

    // Compute live wardrobe score & stars for every dating stage once (< 35ms)
    const progressList = state.evaluator.scanAllDatingProgress();
    const progressById = new Map();
    for (const p of progressList) progressById.set(p.stage.id, p);

    let activePartner = 400001;
    let filterMode = state.clearedIds.size > 0 ? 'uncleared' : 'all'; // 'uncleared' | 'all' | 'cleared'

    const backdrop = document.createElement('div');
    backdrop.className = 'filh-drawer-backdrop filh-progress-backdrop';
    backdrop.onclick = (e) => {
      if (e.target === backdrop) backdrop.remove();
    };

    const drawer = document.createElement('div');
    drawer.className = 'filh-drawer';
    drawer.style.width = 'min(760px, 96vw)';
    backdrop.appendChild(drawer);
    document.body.appendChild(backdrop);

    // Hidden file input for importing progress JSON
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
        state.clearedIds = imported.clearedIds;
        if (imported.focusUncleared !== null) {
          state.settings.focusUncleared = imported.focusUncleared;
        }
        syncStageProgress();
        showToast(`📥 已成功导入三星进度：共 ${state.clearedIds.size} 关已三星！`);
        renderProgressBody();
      } catch (err) {
        showToast('❌ 导入失败：' + (err.message || 'JSON 格式错误'));
      } finally {
        fileInput.value = '';
      }
    };

    function triggerExportJson() {
      const jsonStr = Api.buildProgressExportJson(state.clearedIds, state.settings);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date();
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      a.href = url;
      a.download = `pengran-3star-progress-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`📤 已导出进度文件（已三星 ${state.clearedIds.size} 关）`);
    }

    function renderProgressBody() {
      const allStages = state.siteData.datingLevels;
      const totalAll = allStages.length;
      const clearedAll = allStages.filter((dl) => state.clearedIds.has(dl.id)).length;
      const unclearedAll = totalAll - clearedAll;

      // Per-partner tab stats
      const partnerTabsHtml = partnerOrder
        .map((pid) => {
          const list = allStages.filter((dl) => dl.prinid === pid);
          const done = list.filter((dl) => state.clearedIds.has(dl.id)).length;
          return `
            <button class="filh-tab ${activePartner === pid ? 'active' : ''}" data-action="prog-partner" data-pid="${pid}">
              ${escapeHtml(partnerLabels[pid])} (${done}/${list.length})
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

      // Group filtered stages by chapter (mapid)
      const chaptersMap = new Map();
      for (const dl of filtered) {
        if (!chaptersMap.has(dl.mapid)) chaptersMap.set(dl.mapid, []);
        chaptersMap.get(dl.mapid).push(dl);
      }

      let chaptersHtml = '';
      if (filtered.length === 0) {
        chaptersHtml = `<div style="text-align:center;color:#6b7280;padding:24px 0;">${
          filterMode === 'uncleared'
            ? '🎉 太棒了！当前角色的关卡已经全部标为三星通关啦！'
            : '当前筛选下没有关卡。'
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
                  ? `<span class="filh-hl">标签：${escapeHtml(dl.labels.map(getLabelName).join('、'))}</span>`
                  : '';

              let scoreHtml = '';
              if (prog) {
                if (prog.stars === 3) {
                  scoreHtml = `<div class="filh-stage-score star3">衣柜可 3★<br/><small style="font-weight:500;">${prog.score.toLocaleString()} / ${dl.star3.toLocaleString()}</small></div>`;
                } else {
                  scoreHtml = `<div class="filh-stage-score under3">衣柜 ${prog.stars}★<br/><small style="font-weight:500;">差 ${prog.gapTo3.toLocaleString()} 分满3★</small></div>`;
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
                  <button class="filh-btn filh-btn-secondary" style="padding:4px 8px;font-size:11px;flex-shrink:0;" data-action="prog-open-stage" data-stage-id="${dl.id}">搭配 ▸</button>
                </div>
              `;
            })
            .join('');

          chaptersHtml += `
            <div class="filh-chapter-group">
              <div class="filh-chapter-header">
                <span>第 ${mapid} 章（已三星 ${doneInChapter} / ${allInChapter.length}）</span>
                <button class="filh-btn filh-btn-secondary" style="padding:3px 8px;font-size:11px;" data-action="toggle-chapter" data-mapid="${mapid}" data-mark="${allChapterCleared ? '0' : '1'}">
                  ${allChapterCleared ? '取消本章' : '本章全标三星'}
                </button>
              </div>
              ${rowsHtml}
            </div>
          `;
        }
      }

      drawer.innerHTML = `
        <div class="filh-drawer-header">
          <h3>📋 约会三星通关进度管理（1★/2★ 均计为未通关）</h3>
          <button class="filh-drawer-close" data-action="close">×</button>
        </div>
        <div class="filh-drawer-body">
          <div class="filh-progress-summary">
            <div>
              <div style="font-weight:700;font-size:13.5px;">总进度：已三星 ${clearedAll} / ${totalAll} 关（还差 <span style="color:#b45309;">${unclearedAll}</span> 关待三星）</div>
              <label style="display:inline-flex;align-items:center;gap:6px;margin-top:6px;font-size:12px;color:#4c1d95;font-weight:600;cursor:pointer;">
                <input type="checkbox" data-action="prog-toggle-focus" ${state.settings.focusUncleared ? 'checked' : ''} />
                🎯 开启「约会仅聚焦未三星关卡」（扫页角标 & 弹窗只看未三星）
              </label>
            </div>
            <div class="filh-progress-actions">
              <button class="filh-btn filh-btn-primary" data-action="auto-detect-3star" title="用你当前衣柜分数自动勾选所有已达 3★ 线的关卡">⚡ 按衣柜自动识别 3★</button>
              <button class="filh-btn filh-btn-secondary" data-action="export-progress">📤 导出进度</button>
              <button class="filh-btn filh-btn-secondary" data-action="import-progress">📥 导入进度</button>
            </div>
          </div>

          <div class="filh-tabs" style="margin-bottom:0;">${partnerTabsHtml}</div>

          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
            <div class="filh-pill-filter">
              <button class="filh-pill-btn ${filterMode === 'uncleared' ? 'active' : ''}" data-action="prog-filter" data-mode="uncleared">🎯 仅看未三星 (${pUncleared})</button>
              <button class="filh-pill-btn ${filterMode === 'all' ? 'active' : ''}" data-action="prog-filter" data-mode="all">全部 (${partnerStages.length})</button>
              <button class="filh-pill-btn ${filterMode === 'cleared' ? 'active' : ''}" data-action="prog-filter" data-mode="cleared">✅ 已三星 (${pCleared})</button>
            </div>
            <div style="display:flex;gap:6px;">
              <button class="filh-btn filh-btn-secondary" style="padding:4px 9px;font-size:11.5px;" data-action="partner-mark-all">本角色全标三星</button>
              <button class="filh-btn filh-btn-secondary" style="padding:4px 9px;font-size:11.5px;" data-action="partner-clear-all">本角色清空</button>
            </div>
          </div>

          <div class="filh-progress-list">
            ${chaptersHtml}
          </div>
        </div>
      `;

      drawer.querySelector('[data-action="close"]').onclick = () => backdrop.remove();

      drawer.querySelector('[data-action="prog-toggle-focus"]').onchange = (e) => {
        state.settings.focusUncleared = !!e.target.checked;
        syncStageProgress();
        showToast(
          state.settings.focusUncleared
            ? '🎯 已开启「约会仅聚焦未三星关卡」'
            : '已关闭未三星聚焦'
        );
      };

      drawer.querySelector('[data-action="auto-detect-3star"]').onclick = () => {
        if (!state.loggedIn || state.ownedIds.size === 0) {
          showToast('⚠️ 请先登录账号并同步衣柜后再自动识别');
          return;
        }
        const nextSet = new Set();
        let reached3 = 0;
        let under3 = 0;
        for (const p of progressList) {
          if (p.stars === 3) {
            nextSet.add(p.stage.id);
            reached3++;
          } else {
            under3++;
          }
        }
        state.clearedIds = nextSet;
        state.settings.focusUncleared = true;
        filterMode = 'uncleared';
        syncStageProgress();
        showToast(`⚡ 自动识别完成：${reached3} 关已满 3★，还剩 ${under3} 关待三星（已自动开启聚焦模式）`);
        renderProgressBody();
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

      drawer.querySelector('[data-action="partner-mark-all"]').onclick = () => {
        for (const dl of partnerStages) state.clearedIds.add(dl.id);
        syncStageProgress();
        renderProgressBody();
      };

      drawer.querySelector('[data-action="partner-clear-all"]').onclick = () => {
        for (const dl of partnerStages) state.clearedIds.delete(dl.id);
        syncStageProgress();
        renderProgressBody();
      };

      drawer.querySelectorAll('[data-action="toggle-chapter"]').forEach((btn) => {
        btn.onclick = () => {
          const mapid = parseInt(btn.dataset.mapid, 10);
          const mark = btn.dataset.mark === '1';
          for (const dl of partnerStages) {
            if (dl.mapid === mapid) {
              if (mark) state.clearedIds.add(dl.id);
              else state.clearedIds.delete(dl.id);
            }
          }
          syncStageProgress();
          renderProgressBody();
        };
      });

      drawer.querySelectorAll('[data-action="toggle-stage"]').forEach((cb) => {
        cb.onchange = (e) => {
          const sid = parseInt(cb.dataset.stageId, 10);
          if (e.target.checked) state.clearedIds.add(sid);
          else state.clearedIds.delete(sid);
          syncStageProgress();
          renderProgressBody();
        };
      });

      drawer.querySelectorAll('[data-action="prog-open-stage"]').forEach((btn) => {
        btn.onclick = () => {
          const sid = parseInt(btn.dataset.stageId, 10);
          openOptimalDrawer({ mode: 'dl', dlId: sid });
        };
      });
    }

    renderProgressBody();
  }

  // ==================== Observers & Lifecycle ====================

  async function refreshWardrobe(notify = false) {
    try {
      const res = await Api.fetchWardrobe();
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
          state.evaluator.setStageProgress(state.clearedIds, state.settings.focusUncleared);
        }
      }
      renderToolbar();
      if (notify) {
        showToast(
          state.loggedIn
            ? `🔄 已同步最新衣柜：共 ${state.ownedIds.size} 件`
            : '⚠️ 当前未登录，请先登录网站账号'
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

    const mo = new MutationObserver((mutations) => {
      // Detect SPA route change
      if (location.pathname !== state.currentPath) {
        state.currentPath = location.pathname;
        state.lastScanSummary = '';
        renderToolbar();
      }

      for (const m of mutations) {
        if (m.addedNodes.length === 0) continue;

        // Check if detail modal opened
        const getwayBox = document.querySelector('[role="dialog"] .getway-box');
        if (getwayBox && !getwayBox.querySelector('.filh-modal-panel')) {
          const did = extractDressIdFromElement(getwayBox);
          if (did) {
            clearTimeout(modalDebounce);
            modalDebounce = setTimeout(() => {
              const box = document.querySelector('[role="dialog"] .getway-box');
              if (box && !box.querySelector('.filh-modal-panel')) {
                renderModalDecisionPanel(box, did);
              }
            }, 40);
          }
        }

        // If on `/` and user already triggered candidate annotation, auto-annotate newly lazy-loaded items on scroll
        if (
          (location.pathname === '/' || location.pathname === '') &&
          document.querySelector('.filh-cand-delta')
        ) {
          clearTimeout(candDebounce);
          candDebounce = setTimeout(() => annotateTagExplorerCandidates(false), 180);
        }
      }
    });

    mo.observe(document.body, { childList: true, subtree: true });

    // Also detect SPA tab switch via popstate & clear stale explore summary on category switch
    window.addEventListener('popstate', () => {
      state.currentPath = location.pathname;
      state.lastScanSummary = '';
      renderToolbar();
    });

    document.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('.explore-outfits .outfit-tabs .tab')) {
        state.lastScanSummary = '';
        renderToolbar();
      }
    });
  }

  async function init() {
    renderToolbar();
    try {
      state.siteData = await Parser.loadSiteData();
      await refreshWardrobe(false);
      state.ready = true;
      state.loading = false;
      renderToolbar();
      startObservers();
    } catch (err) {
      state.loading = false;
      state.error = err.message || '初始化失败';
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
