/**
 * FiL Wardrobe Helper - Internationalization (CN / TW / EN / VN)
 * Automatically follows the user's selected country/language flag on
 * https://outfit.flippedinlove.app/ (stored in localStorage.fil_language).
 *
 * Slot names, partner names, styles, labels, and stage names match the exact
 * localized terminology used by outfit.flippedinlove.app across all 4 flags.
 */
(function (global) {
  'use strict';

  const FIL = (global.__FIL_HELPER__ = global.__FIL_HELPER__ || {});

  function getSiteLang() {
    try {
      const l = localStorage.getItem('fil_language');
      if (l === 'cn' || l === 'tw' || l === 'en' || l === 'vn') return l;
    } catch (_) {}
    try {
      const htmlLang = (document.documentElement && document.documentElement.lang || '').toLowerCase();
      if (htmlLang.startsWith('zh-hant') || htmlLang === 'zh-tw') return 'tw';
      if (htmlLang.startsWith('zh')) return 'cn';
      if (htmlLang.startsWith('vi')) return 'vn';
    } catch (_) {}
    return 'en';
  }

  function isZh() {
    const l = getSiteLang();
    return l === 'cn' || l === 'tw';
  }

  function isVn() {
    return getSiteLang() === 'vn';
  }

  // Exact 13 slot names extracted from outfit.flippedinlove.app
  const SLOT_NAMES = {
    cn: {
      hair: '发型',
      makeup: '妆容',
      top: '上装',
      bottom: '下装',
      dress: '连身装',
      headwear: '头饰',
      glasses: '面饰',
      necklace: '颈饰',
      earrings: '耳饰',
      bracelet: '手饰',
      handheld: '手提',
      socks: '袜子',
      shoes: '鞋子',
      pose: '动作'
    },
    tw: {
      hair: '髮型',
      makeup: '妝容',
      top: '上裝',
      bottom: '下裝',
      dress: '連身裝',
      headwear: '頭飾',
      glasses: '面飾',
      necklace: '頸飾',
      earrings: '耳飾',
      bracelet: '手飾',
      handheld: '手提',
      socks: '襪子',
      shoes: '鞋子',
      pose: '動作'
    },
    en: {
      hair: 'Hairstyles',
      makeup: 'Makeup',
      top: 'Tops',
      bottom: 'Bottoms',
      dress: 'Dresses',
      headwear: 'Headwear',
      glasses: 'Glasses',
      necklace: 'Neckwear',
      earrings: 'Earrings',
      bracelet: 'Wristwear',
      handheld: 'Others',
      socks: 'Legwear',
      shoes: 'Shoes',
      pose: 'Poses'
    },
    vn: {
      hair: 'Kiểu tóc',
      makeup: 'Trang điểm',
      top: 'Áo',
      bottom: 'Quần váy',
      dress: 'Đầm',
      headwear: 'Đầu',
      glasses: 'Mặt',
      necklace: 'Cổ',
      earrings: 'Tai',
      bracelet: 'Tay',
      handheld: 'Cầm tay',
      socks: 'Tất',
      shoes: 'Giày',
      pose: 'Tư thế'
    }
  };

  // Exact 4 male lead names extracted from outfit.flippedinlove.app
  const PARTNER_NAMES = {
    400001: { en: 'Eric', cn: '关存', tw: '關存', vn: 'Quan Tồn' },
    400002: { en: 'Asher', cn: '顾星尘', tw: '顧星塵', vn: 'Cố Tinh Trần' },
    400003: { en: 'Yan', cn: '言一驰', tw: '言一馳', vn: 'Ngôn Nhất Trì' },
    400004: { en: 'Ethan', cn: '夏木', tw: '夏木', vn: 'Hạ Mộc' }
  };

  function getSlotName(slot) {
    const l = getSiteLang();
    const table = SLOT_NAMES[l] || SLOT_NAMES.en;
    return table[slot] || slot;
  }

  function getPartnerName(prinid) {
    const entry = PARTNER_NAMES[Number(prinid)];
    if (!entry) return String(prinid);
    const l = getSiteLang();
    return entry[l] || entry.en;
  }

  /**
   * 3-way UI translation helper: (zh, en, vn)
   * Uses zh for 'cn'/'tw', vn for 'vn', en for 'en'.
   */
  function t(zh, en, vn) {
    const l = getSiteLang();
    if (l === 'cn' || l === 'tw') return zh;
    if (l === 'vn') return vn !== undefined ? vn : en;
    return en;
  }

  FIL.I18n = {
    getSiteLang,
    isZh,
    isVn,
    getSlotName,
    getPartnerName,
    SLOT_NAMES,
    PARTNER_NAMES,
    t
  };
})(typeof window !== 'undefined' ? window : globalThis);
