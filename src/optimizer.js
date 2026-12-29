/**
 * FiL Wardrobe Helper - Exact Global Top-6 Outfit Optimizer
 *
 * Implements the exact scoring formula of outfit.flippedinlove.app:
 *   - 12 styles in 6 opposite pairs (oppositeId = 100 - styleId)
 *   - Rank multipliers [12, 9, 6.5, 5, 4.05, 3.25] for styleOrder[0..5]
 *   - Label multiplier c0 = 1 if item has ALL target labels, else 0.1
 *   - Global Combined Score = Math.ceil(sum of Top 6 style buckets across all equipped slots)
 *
 * Exact global optimization theorem:
 *   max_{outfit} max_{|S|=6} sum_{s in S} H[s]
 *     === max_{|S|=6} sum_{slot k} max_{item_k} sum_{s in S} contrib(item_k, s)
 * With lossless Pareto dominance pruning per slot, this finds the 100% provably
 * exact global maximum across all 13 slots in < 0.2ms per scenario!
 */
(function (global) {
  'use strict';

  const FIL = (global.__FIL_HELPER__ = global.__FIL_HELPER__ || {});

  const SLOTS = [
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
    'shoes'
  ];

  const NON_BODY_SLOTS = [
    'hair',
    'makeup',
    'headwear',
    'glasses',
    'necklace',
    'earrings',
    'bracelet',
    'handheld',
    'socks',
    'shoes'
  ];

  const SLOT_LABELS_CN = {
    hair: '发型',
    makeup: '妆容',
    top: '上衣',
    bottom: '下装',
    dress: '连身装',
    headwear: '头饰',
    glasses: '眼镜',
    necklace: '颈饰',
    earrings: '耳饰',
    bracelet: '手饰',
    handheld: '其他/手提',
    socks: '袜子',
    shoes: '鞋子'
  };

  const RANK_MULT = [12, 9, 6.5, 5, 4.05, 3.25];
  const ALL_STYLES = [1, 2, 3, 4, 5, 6, 94, 95, 96, 97, 98, 99];
  const STYLE_TO_IDX = {};
  ALL_STYLES.forEach((s, idx) => {
    STYLE_TO_IDX[s] = idx;
  });

  // Cache of all k-combinations of indices
  const _combCache = new Map();
  function getCombinations(arr, k) {
    const key = arr.join(',') + '|' + k;
    if (_combCache.has(key)) return _combCache.get(key);
    const res = [];
    const cur = new Array(k);
    function bt(start, depth) {
      if (depth === k) {
        res.push(cur.slice());
        return;
      }
      const limit = arr.length - (k - depth);
      for (let i = start; i <= limit; i++) {
        cur[depth] = arr[i];
        bt(i + 1, depth + 1);
      }
    }
    if (arr.length <= k) {
      res.push(arr.slice());
    } else {
      bt(0, 0);
    }
    _combCache.set(key, res);
    return res;
  }

  /**
   * Compute the 12-length contribution vector for a single item under (targetStyles, targetLabels).
   */
  function computeItemVector(item, targetStyles, targetLabels) {
    let matchedLabels = 0;
    const itemLabels = item.labels || [];
    for (let i = 0; i < targetLabels.length; i++) {
      if (itemLabels.includes(String(targetLabels[i]))) {
        matchedLabels++;
      }
    }
    const c0 = matchedLabels >= targetLabels.length ? 1 : 0.1;

    const vec = new Float64Array(12);
    const order = item.styleOrder;
    const scores = item.scores;
    for (let idx = 0; idx < order.length; idx++) {
      const styleId = parseInt(order[idx], 10);
      const sIdx = STYLE_TO_IDX[styleId];
      if (sIdx === undefined) continue;
      let contrib;
      if (targetStyles.includes(styleId)) {
        contrib = scores[idx] * RANK_MULT[idx] * c0;
      } else if (targetStyles.includes(100 - styleId)) {
        contrib = 0;
      } else {
        contrib = scores[idx] * c0;
      }
      vec[sIdx] += contrib;
    }
    return vec;
  }

  /**
   * Compute single-item displayed score (matches website `Math.ceil(sum(styleScore))`).
   */
  function computeSingleItemScore(item, targetStyles, targetLabels) {
    const vec = computeItemVector(item, targetStyles, targetLabels);
    let sum = 0;
    for (let i = 0; i < 12; i++) sum += vec[i];
    return { raw: sum, display: Math.ceil(sum), vec };
  }

  /**
   * Compute Pose multiplicative bonus matching the v2 site schema:
   * poseMeta = [alwaysPct, extraPct, styles[], labels[]]
   * mult = 1 + (alwaysPct + (hitsStyleOrLabel ? extraPct : 0)) / 100
   */
  function getPoseMultiplier(poseItem, targetStyles, targetLabels) {
    if (!poseItem || !Array.isArray(poseItem.poseMeta)) return 1;
    const alwaysPct = Number(poseItem.poseMeta[0]) || 0;
    const extraPct = Number(poseItem.poseMeta[1]) || 0;
    const pStyles = Array.isArray(poseItem.poseMeta[2]) ? poseItem.poseMeta[2] : [];
    const pLabels = Array.isArray(poseItem.poseMeta[3]) ? poseItem.poseMeta[3] : [];
    const hitsStyle = pStyles.some((s) => targetStyles.includes(Number(s)));
    const hitsLabel = pLabels.some((l) => targetLabels.includes(Number(l)));
    const pct = alwaysPct + (hitsStyle || hitsLabel ? extraPct : 0);
    return 1 + pct / 100;
  }

  /**
   * Compute exact Combined Score of a list of items (matches both v1 and v2 with Pose bonus).
   */
  function computeCombinedScore(items, targetStyles, targetLabels) {
    const totals = new Float64Array(12);
    let poseMult = 1;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!it) continue;
      if (it.type === 'pose' && it.poseMeta) {
        poseMult = getPoseMultiplier(it, targetStyles, targetLabels);
      }
      const vec = it._vec || computeItemVector(it, targetStyles, targetLabels);
      for (let s = 0; s < 12; s++) {
        totals[s] += vec[s];
      }
    }
    // Sort descending and sum top 6, then apply Pose multiplier
    const arr = Array.from(totals).sort((a, b) => b - a);
    let raw = 0;
    for (let i = 0; i < 6; i++) raw += arr[i];
    const finalRaw = raw * poseMult;
    return { raw: finalRaw, display: Math.ceil(finalRaw), totals, poseMult };
  }

  /**
   * Lossless Pareto pruning for items in a single slot under active style indices.
   * Removes item A if another item B has vec[s] >= vec_A[s] for all active styles s.
   */
  function paretoPrune(entries, activeIdx) {
    if (entries.length <= 1) return entries;
    // Sort descending by total sum across activeIdx so strong items prune weak ones early
    entries.sort((a, b) => b.total - a.total);
    const frontier = [];
    const m = activeIdx.length;

    for (let i = 0; i < entries.length; i++) {
      const cand = entries[i];
      const cv = cand.vec;
      let dominated = false;
      for (let j = 0; j < frontier.length; j++) {
        const fv = frontier[j].vec;
        let geAll = true;
        for (let k = 0; k < m; k++) {
          const s = activeIdx[k];
          if (fv[s] < cv[s] - 1e-12) {
            geAll = false;
            break;
          }
        }
        if (geAll) {
          dominated = true;
          break;
        }
      }
      if (!dominated) {
        frontier.push(cand);
      }
    }
    return frontier;
  }

  /**
   * Precompute exact scenario baseline for a given wardrobe & (targetStyles, targetLabels).
   * Once built, evaluating ANY candidate item (whether Dress, Top, Bottom, or accessory)
   * takes < 0.05ms!
   */
  function buildScenarioContext(ownedBySlot, targetStyles, targetLabels, ownedPoses = []) {
    // Determine which of the 12 style indices can be non-zero
    const activeIdx = [];
    for (let i = 0; i < 12; i++) {
      const st = ALL_STYLES[i];
      if (targetStyles.includes(st) || !targetStyles.includes(100 - st)) {
        activeIdx.push(i);
      }
    }

    const subsets = getCombinations(activeIdx, 6);
    const numS = subsets.length;

    // Build Pareto frontier per slot
    const frontierBySlot = {};
    for (const slot of SLOTS) {
      const list = ownedBySlot[slot] || [];
      const entries = new Array(list.length);
      for (let i = 0; i < list.length; i++) {
        const item = list[i];
        const vec = computeItemVector(item, targetStyles, targetLabels);
        let total = 0;
        for (let k = 0; k < activeIdx.length; k++) total += vec[activeIdx[k]];
        entries[i] = { item, vec, total };
      }
      frontierBySlot[slot] = paretoPrune(entries, activeIdx);
    }

    // For each subset S, find best owned item & score per slot
    const bestSlotVal = {};
    const bestSlotItem = {};
    for (const slot of SLOTS) {
      bestSlotVal[slot] = new Float64Array(numS);
      bestSlotItem[slot] = new Array(numS);
    }

    const nonBodySum = new Float64Array(numS);
    const bodyBestVal = new Float64Array(numS);
    const bodyBestIsDress = new Uint8Array(numS);

    for (let si = 0; si < numS; si++) {
      const S = subsets[si];
      const sLen = S.length;
      let nbSum = 0;

      for (const slot of SLOTS) {
        const f = frontierBySlot[slot];
        let bestV = 0;
        let bestIt = null;
        for (let i = 0; i < f.length; i++) {
          const v = f[i].vec;
          let sum = 0;
          for (let k = 0; k < sLen; k++) sum += v[S[k]];
          if (sum > bestV) {
            bestV = sum;
            bestIt = f[i].item;
          }
        }
        bestSlotVal[slot][si] = bestV;
        bestSlotItem[slot][si] = bestIt;
        if (slot !== 'top' && slot !== 'bottom' && slot !== 'dress') {
          nbSum += bestV;
        }
      }

      nonBodySum[si] = nbSum;
      const tb = bestSlotVal.top[si] + bestSlotVal.bottom[si];
      const dr = bestSlotVal.dress[si];
      if (dr > tb) {
        bodyBestVal[si] = dr;
        bodyBestIsDress[si] = 1;
      } else {
        bodyBestVal[si] = tb;
        bodyBestIsDress[si] = 0;
      }
    }

    // Prepare owned poses (v2 new site)
    const poseEntries = (ownedPoses || []).map((p) => ({
      item: p,
      vec: computeItemVector(p, targetStyles, targetLabels),
      mult: getPoseMultiplier(p, targetStyles, targetLabels)
    }));

    // Extract overall baseline optimal outfit (including best owned pose if any)
    let bestSIdx = 0;
    let bestTotalRaw = -1;
    let bestBaselinePose = null;
    let bestBodyOnlyTBIdx = 0;
    let bestBodyOnlyTBRaw = -1;
    let bestBodyOnlyDrIdx = 0;
    let bestBodyOnlyDrRaw = -1;

    for (let si = 0; si < numS; si++) {
      const S = subsets[si];
      const clothesTotal = nonBodySum[si] + bodyBestVal[si];
      let total = clothesTotal;
      let winPose = null;
      if (poseEntries.length > 0) {
        for (let pi = 0; pi < poseEntries.length; pi++) {
          const pe = poseEntries[pi];
          let pSum = 0;
          for (let k = 0; k < S.length; k++) pSum += pe.vec[S[k]];
          const withP = (clothesTotal + pSum) * pe.mult;
          if (withP > total) {
            total = withP;
            winPose = pe.item;
          }
        }
      }
      if (total > bestTotalRaw) {
        bestTotalRaw = total;
        bestSIdx = si;
        bestBaselinePose = winPose;
      }
      const tb = bestSlotVal.top[si] + bestSlotVal.bottom[si];
      if (tb > bestBodyOnlyTBRaw) {
        bestBodyOnlyTBRaw = tb;
        bestBodyOnlyTBIdx = si;
      }
      const dr = bestSlotVal.dress[si];
      if (dr > bestBodyOnlyDrRaw) {
        bestBodyOnlyDrRaw = dr;
        bestBodyOnlyDrIdx = si;
      }
    }

    function reconstructOutfit(si, forceMode, poseItem = bestBaselinePose) {
      const outfit = {};
      for (const slot of NON_BODY_SLOTS) {
        if (bestSlotItem[slot][si]) outfit[slot] = bestSlotItem[slot][si];
      }
      const useDress =
        forceMode === 'dress'
          ? true
          : forceMode === 'tb'
          ? false
          : bodyBestIsDress[si] === 1;
      if (useDress) {
        if (bestSlotItem.dress[si]) outfit.dress = bestSlotItem.dress[si];
      } else {
        if (bestSlotItem.top[si]) outfit.top = bestSlotItem.top[si];
        if (bestSlotItem.bottom[si]) outfit.bottom = bestSlotItem.bottom[si];
      }
      if (poseItem) outfit.pose = poseItem;
      return outfit;
    }

    const baselineOutfit = reconstructOutfit(bestSIdx, undefined, bestBaselinePose);
    const baselineScore = computeCombinedScore(
      Object.values(baselineOutfit),
      targetStyles,
      targetLabels
    );

    // Also compute best pure Top+Bottom (2 pieces) and best pure Dress (1 piece)
    const bestPairItems = [
      bestSlotItem.top[bestBodyOnlyTBIdx],
      bestSlotItem.bottom[bestBodyOnlyTBIdx]
    ].filter(Boolean);
    const bestPairScore = computeCombinedScore(bestPairItems, targetStyles, targetLabels);

    const bestDressItem = bestSlotItem.dress[bestBodyOnlyDrIdx] || null;
    const bestDressScore = bestDressItem
      ? computeCombinedScore([bestDressItem], targetStyles, targetLabels)
      : { raw: 0, display: 0 };

    return {
      targetStyles,
      targetLabels,
      activeIdx,
      subsets,
      poseEntries,
      bestSlotVal,
      bestSlotItem,
      nonBodySum,
      bodyBestVal,
      bodyBestIsDress,
      baselineOutfit,
      baselineScore,
      bestPairItems,
      bestPairScore,
      bestDressItem,
      bestDressScore,
      reconstructOutfit
    };
  }

  /**
   * Evaluate equipping a candidate item `cand` into the user's owned wardrobe for a prebuilt scenario.
   * Supports all 13 clothing slots AND Pose items (category 13) with exact multiplicative synergy!
   */
  function evaluateCandidateInContext(ctx, cand) {
    const slot = cand.type;
    const vec = computeItemVector(cand, ctx.targetStyles, ctx.targetLabels);
    const subsets = ctx.subsets;
    const numS = subsets.length;
    const poseEntries = ctx.poseEntries || [];

    let bestSIdx = 0;
    let bestWithRaw = -1;
    let bestWithPose = null;

    // Also track body-only (Dress vs Top+Bottom) best when cand is body slot
    let bestBodySIdx = 0;
    let bestBodyWithRaw = -1;

    const candPoseMult = slot === 'pose' ? getPoseMultiplier(cand, ctx.targetStyles, ctx.targetLabels) : 1;

    for (let si = 0; si < numS; si++) {
      const S = subsets[si];
      let candVal = 0;
      for (let k = 0; k < S.length; k++) candVal += vec[S[k]];

      let total;
      let winPose = null;

      if (slot === 'pose') {
        const clothesTotal = ctx.nonBodySum[si] + ctx.bodyBestVal[si];
        total = (clothesTotal + candVal) * candPoseMult;
        winPose = cand;
      } else {
        let clothesTotal;
        if (slot === 'dress') {
          clothesTotal = ctx.nonBodySum[si] + candVal;
          if (candVal > bestBodyWithRaw) {
            bestBodyWithRaw = candVal;
            bestBodySIdx = si;
          }
        } else if (slot === 'top') {
          const pairVal = candVal + ctx.bestSlotVal.bottom[si];
          clothesTotal = ctx.nonBodySum[si] + pairVal;
          if (pairVal > bestBodyWithRaw) {
            bestBodyWithRaw = pairVal;
            bestBodySIdx = si;
          }
        } else if (slot === 'bottom') {
          const pairVal = ctx.bestSlotVal.top[si] + candVal;
          clothesTotal = ctx.nonBodySum[si] + pairVal;
          if (pairVal > bestBodyWithRaw) {
            bestBodyWithRaw = pairVal;
            bestBodySIdx = si;
          }
        } else {
          clothesTotal = ctx.nonBodySum[si] - ctx.bestSlotVal[slot][si] + candVal + ctx.bodyBestVal[si];
        }

        total = clothesTotal;
        if (poseEntries.length > 0) {
          for (let pi = 0; pi < poseEntries.length; pi++) {
            const pe = poseEntries[pi];
            let pSum = 0;
            for (let k = 0; k < S.length; k++) pSum += pe.vec[S[k]];
            const withP = (clothesTotal + pSum) * pe.mult;
            if (withP > total) {
              total = withP;
              winPose = pe.item;
            }
          }
        }
      }

      if (total > bestWithRaw) {
        bestWithRaw = total;
        bestSIdx = si;
        bestWithPose = winPose;
      }
    }

    // Reconstruct exact winning full outfit with `cand`
    const withOutfit = {};
    for (const s of NON_BODY_SLOTS) {
      if (s === slot) {
        withOutfit[s] = cand;
      } else if (ctx.bestSlotItem[s][bestSIdx]) {
        withOutfit[s] = ctx.bestSlotItem[s][bestSIdx];
      }
    }
    if (slot === 'dress') {
      withOutfit.dress = cand;
    } else if (slot === 'top') {
      withOutfit.top = cand;
      if (ctx.bestSlotItem.bottom[bestSIdx]) withOutfit.bottom = ctx.bestSlotItem.bottom[bestSIdx];
    } else if (slot === 'bottom') {
      if (ctx.bestSlotItem.top[bestSIdx]) withOutfit.top = ctx.bestSlotItem.top[bestSIdx];
      withOutfit.bottom = cand;
    } else {
      if (ctx.bodyBestIsDress[bestSIdx] === 1) {
        if (ctx.bestSlotItem.dress[bestSIdx]) withOutfit.dress = ctx.bestSlotItem.dress[bestSIdx];
      } else {
        if (ctx.bestSlotItem.top[bestSIdx]) withOutfit.top = ctx.bestSlotItem.top[bestSIdx];
        if (ctx.bestSlotItem.bottom[bestSIdx]) withOutfit.bottom = ctx.bestSlotItem.bottom[bestSIdx];
      }
    }
    if (bestWithPose) withOutfit.pose = bestWithPose;

    const withScore = computeCombinedScore(
      Object.values(withOutfit),
      ctx.targetStyles,
      ctx.targetLabels
    );
    const delta = withScore.display - ctx.baselineScore.display;
    const rawDelta = withScore.raw - ctx.baselineScore.raw;

    // Body-only comparison info (especially helpful for Dress vs Top+Bottom intuition)
    let bodyCompare = null;
    if (slot === 'dress' || slot === 'top' || slot === 'bottom') {
      let candBodyItems;
      if (slot === 'dress') {
        candBodyItems = [cand];
      } else if (slot === 'top') {
        candBodyItems = [cand, ctx.bestSlotItem.bottom[bestBodySIdx]].filter(Boolean);
      } else {
        candBodyItems = [ctx.bestSlotItem.top[bestBodySIdx], cand].filter(Boolean);
      }
      const candBodyScore = computeCombinedScore(
        candBodyItems,
        ctx.targetStyles,
        ctx.targetLabels
      );
      const ownedBestBodyDisplay = Math.max(
        ctx.bestPairScore.display,
        ctx.bestDressScore.display
      );
      bodyCompare = {
        candBodyItems,
        candBodyScore: candBodyScore.display,
        ownedPairItems: ctx.bestPairItems,
        ownedPairScore: ctx.bestPairScore.display,
        ownedDressItem: ctx.bestDressItem,
        ownedDressScore: ctx.bestDressScore.display,
        bodyDelta: candBodyScore.display - ownedBestBodyDisplay
      };
    }

    return {
      baselineScore: ctx.baselineScore.display,
      withScore: withScore.display,
      delta,
      rawDelta,
      baselineOutfit: ctx.baselineOutfit,
      withOutfit,
      bodyCompare
    };
  }

  /**
   * High-level Wardrobe Evaluator with automatic scenario caching.
   */
  class WardrobeEvaluator {
    constructor(siteData, ownedIdsSet, clearedStageIds = new Set(), focusUncleared = false) {
      this.siteData = siteData;
      this.scenarioCache = new Map();
      this._datingProgress = null;
      this._autoClearedIds = null;
      this.clearedStageIds = new Set(clearedStageIds);
      this.focusUncleared = !!focusUncleared;
      this.setWardrobe(ownedIdsSet);
    }

    setStageProgress(clearedStageIds, focusUncleared) {
      this.clearedStageIds = new Set(clearedStageIds);
      this.focusUncleared = !!focusUncleared;
    }

    /**
     * Evaluate current wardrobe's exact 13-slot optimal score & star rating for all dating stages.
     * Cached until setWardrobe() is called.
     */
    scanAllDatingProgress() {
      if (this._datingProgress) return this._datingProgress;
      const results = [];
      for (const dl of this.siteData.datingLevels) {
        const ctx = this.getContext(dl.styles, dl.labels);
        const score = ctx.baselineScore.display;
        let stars = 0;
        if (dl.star3 > 0 && score >= dl.star3) stars = 3;
        else if (dl.star2 > 0 && score >= dl.star2) stars = 2;
        else if (dl.star1 > 0 && score >= dl.star1) stars = 1;
        const gapTo3 = dl.star3 > 0 ? Math.max(0, dl.star3 - score) : 0;
        results.push({ stage: dl, score, stars, gapTo3 });
      }
      this._datingProgress = results;
      return results;
    }

    /**
     * Automatically identify all dating stages where current wardrobe already reaches 3★.
     */
    getAutoClearedIds() {
      if (this._autoClearedIds) return new Set(this._autoClearedIds);
      if (!this.ownedIds || this.ownedIds.size === 0) {
        return new Set();
      }
      const set = new Set();
      const progress = this.scanAllDatingProgress();
      for (const p of progress) {
        if (p.stars === 3) {
          set.add(Number(p.stage.id));
        }
      }
      this._autoClearedIds = set;
      return new Set(set);
    }

    setWardrobe(ownedIdsSet) {
      this.ownedIds = new Set(ownedIdsSet);
      this.ownedBySlot = {};
      this.ownedPoses = [];
      for (const slot of SLOTS) this.ownedBySlot[slot] = [];
      for (const item of this.siteData.scoreList) {
        if (this.ownedIds.has(Number(item.dressid))) {
          if (item.type === 'pose') {
            this.ownedPoses.push(item);
          } else if (this.ownedBySlot[item.type]) {
            this.ownedBySlot[item.type].push(item);
          }
        }
      }
      this.scenarioCache.clear();
      this._datingProgress = null;
      this._autoClearedIds = null;
    }

    getContext(targetStyles, targetLabels) {
      const sNorm = Array.from(new Set(targetStyles.map(Number))).sort((a, b) => a - b);
      const lNorm = Array.from(new Set(targetLabels.map(Number))).sort((a, b) => a - b);
      const key = sNorm.join(',') + '|' + lNorm.join(',');
      if (!this.scenarioCache.has(key)) {
        this.scenarioCache.set(key, buildScenarioContext(this.ownedBySlot, sNorm, lNorm, this.ownedPoses));
      }
      return this.scenarioCache.get(key);
    }

    /**
     * Full purchase evaluation for a single candidate item:
     *  1. All 64 Fashion Week themes (styles-only, no labels)
     *  2. Item's own Top-2 primary styles (pure style fallback)
     *  3. Item's own Top-2 primary styles + all its own labels (general Dating evaluation)
     *  4. All real in-game Dating stages (Eric/Asher/Yan/Ethan) where it upgrades your score
     */
    evaluateItemFull(dressid) {
      const cand = this.siteData.scoreById.get(Number(dressid));
      if (!cand) return null;

      const owned = this.ownedIds.has(Number(dressid));
      let ownTop2Styles = cand.styleOrder.slice(0, 2).map((s) => parseInt(s, 10));
      if (ownTop2Styles.length === 0 && Array.isArray(cand.poseMeta) && Array.isArray(cand.poseMeta[2])) {
        ownTop2Styles = cand.poseMeta[2].slice(0, 2).map((s) => parseInt(s, 10));
      }
      const ownLabels = Array.from(
        new Set(
          (cand.labels || [])
            .concat(Array.isArray(cand.poseMeta) && Array.isArray(cand.poseMeta[3]) ? cand.poseMeta[3] : [])
            .map((l) => parseInt(l, 10))
            .filter((x) => !Number.isNaN(x))
        )
      );

      // 1. All 64 Fashion Week themes
      const fwUpgrades = [];
      const fwClosest = [];
      const seenFSKeys = new Map();

      for (const fs of this.siteData.fashionShows) {
        const ctx = this.getContext(fs.styles, fs.labels);
        const key = ctx.targetStyles.join(',') + '|' + ctx.targetLabels.join(',');
        let evalRes = seenFSKeys.get(key);
        if (!evalRes) {
          evalRes = evaluateCandidateInContext(ctx, cand);
          seenFSKeys.set(key, evalRes);
        }
        const record = { stage: fs, ...evalRes };
        if (evalRes.delta > 0) {
          fwUpgrades.push(record);
        } else {
          fwClosest.push(record);
        }
      }
      fwUpgrades.sort((a, b) => b.delta - a.delta || b.withScore - a.withScore);
      fwClosest.sort((a, b) => b.delta - a.delta || b.withScore - a.withScore);

      // 2. Item's own Top-2 styles (pure style, Fashion Week style)
      const ownPureCtx = this.getContext(ownTop2Styles, []);
      const ownPureEval = evaluateCandidateInContext(ownPureCtx, cand);

      // 3. Item's own Top-2 styles + own labels (Dating general evaluation)
      const ownLabelCtx = this.getContext(ownTop2Styles, ownLabels);
      const ownLabelEval = evaluateCandidateInContext(ownLabelCtx, cand);

      // 4. All real Dating levels (关存 / 顾星尘 / 言一驰 / 夏木)
      // When focusUncleared is ON: only evaluate stages NOT marked 3★ cleared (includes both labeled & pure-style uncleared stages!).
      // When focusUncleared is OFF: evaluate all labeled dating stages and sort uncleared stages first.
      const datingUpgrades = [];
      const datingClosest = [];
      const seenDLKeys = new Map();

      for (const dl of this.siteData.datingLevels) {
        const isCleared = this.clearedStageIds.has(Number(dl.id));
        if (this.focusUncleared && isCleared) continue;

        if (!this.focusUncleared && dl.labels.length === 0) continue;

        // If stage requires labels, check if cand matches all required labels (Poses apply globally via alwaysPct/style bonus)
        if (cand.type !== 'pose') {
          let labelOk = true;
          for (let i = 0; i < dl.labels.length; i++) {
            if (!cand.labels.includes(String(dl.labels[i]))) {
              labelOk = false;
              break;
            }
          }
          if (!labelOk) continue;
        }

        const ctx = this.getContext(dl.styles, dl.labels);
        const key = ctx.targetStyles.join(',') + '|' + ctx.targetLabels.join(',');
        let evalRes = seenDLKeys.get(key);
        if (!evalRes) {
          evalRes = evaluateCandidateInContext(ctx, cand);
          seenDLKeys.set(key, evalRes);
        }
        const crossesStar3 =
          dl.star3 > 0 && evalRes.baselineScore < dl.star3 && evalRes.withScore >= dl.star3;
        const record = { stage: dl, isCleared, crossesStar3, ...evalRes };
        if (evalRes.delta > 0) {
          datingUpgrades.push(record);
        } else {
          datingClosest.push(record);
        }
      }
      datingUpgrades.sort(
        (a, b) =>
          (a.isCleared ? 1 : 0) - (b.isCleared ? 1 : 0) ||
          (b.crossesStar3 ? 1 : 0) - (a.crossesStar3 ? 1 : 0) ||
          b.delta - a.delta
      );
      datingClosest.sort(
        (a, b) => (a.isCleared ? 1 : 0) - (b.isCleared ? 1 : 0) || b.delta - a.delta
      );

      const maxFwDelta = fwUpgrades.length > 0 ? fwUpgrades[0].delta : 0;
      const maxDatingStageDelta = datingUpgrades.length > 0 ? datingUpgrades[0].delta : 0;
      const maxDatingDelta = Math.max(
        maxDatingStageDelta,
        ownLabels.length > 0 ? Math.max(0, ownLabelEval.delta) : 0
      );

      return {
        cand,
        owned,
        ownTop2Styles,
        ownLabels,
        fwUpgrades,
        fwClosest: fwClosest.slice(0, 3),
        ownPureEval,
        ownLabelEval,
        datingUpgrades,
        datingClosest: datingClosest.slice(0, 3),
        maxFwDelta,
        maxDatingStageDelta,
        maxDatingDelta,
        isWorthBuying: maxFwDelta > 0 || maxDatingDelta > 0 || ownPureEval.delta > 0
      };
    }

    /**
     * Fast summary evaluation for batch-scanning an entire /explore tab (100+ items in < 150ms).
     */
    evaluateItemSummary(dressid) {
      const full = this.evaluateItemFull(dressid);
      if (!full) return null;
      return {
        dressid: Number(dressid),
        owned: full.owned,
        fwCount: full.fwUpgrades.length,
        maxFwDelta: full.maxFwDelta,
        ownPureDelta: full.ownPureEval.delta,
        datingCount: full.datingUpgrades.length,
        maxDatingStageDelta: full.maxDatingStageDelta,
        maxDatingDelta: full.maxDatingDelta,
        ownLabelDelta: full.ownLabels.length > 0 ? full.ownLabelEval.delta : 0,
        isWorthBuying: full.isWorthBuying
      };
    }
  }

  FIL.Optimizer = {
    SLOTS,
    NON_BODY_SLOTS,
    SLOT_LABELS_CN,
    ALL_STYLES,
    RANK_MULT,
    getPoseMultiplier,
    computeItemVector,
    computeSingleItemScore,
    computeCombinedScore,
    buildScenarioContext,
    evaluateCandidateInContext,
    WardrobeEvaluator
  };
})(typeof window !== 'undefined' ? window : globalThis);
