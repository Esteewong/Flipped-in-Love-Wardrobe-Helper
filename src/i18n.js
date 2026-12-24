/**
 * FiL Wardrobe Helper - Internationalization (Chinese / English)
 * Automatically follows the user's selected country/language flag on
 * https://outfit.flippedinlove.app/ (stored in localStorage.fil_language).
 *
 * - 'cn' / 'tw' -> Chinese UI (while game items/styles/labels/partners use exact cn/tw)
 * - 'en' / 'vn' -> English UI (while game items/styles/labels/partners use exact en/vn)
 */
(function (global) {
  'use strict';

  const FIL = (global.__FIL_HELPER__ = global.__FIL_HELPER__ || {});

  function getSiteLang() {
    try {
      const l = localStorage.getItem('fil_language');
      if (l === 'cn' || l === 'tw' || l === 'en' || l === 'vn') return l;
    } catch (_) {}
    return 'en';
  }

  function isZh() {
    const l = getSiteLang();
    return l === 'cn' || l === 'tw';
  }

  const SLOT_NAMES = {
    zh: {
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
      shoes: 'Shoes'
    }
  };

  const PARTNER_NAMES = {
    400001: { en: 'Eric', cn: '关存', tw: '關存', vn: 'Eric' },
    400002: { en: 'Asher', cn: '顾星尘', tw: '顧星塵', vn: 'Asher' },
    400003: { en: 'Yan', cn: '言一驰', tw: '言一馳', vn: 'Yan' },
    400004: { en: 'Ethan', cn: '夏木', tw: '夏木', vn: 'Ethan' }
  };

  function getSlotName(slot) {
    const table = isZh() ? SLOT_NAMES.zh : SLOT_NAMES.en;
    return table[slot] || slot;
  }

  function getPartnerName(prinid) {
    const entry = PARTNER_NAMES[Number(prinid)];
    if (!entry) return String(prinid);
    const l = getSiteLang();
    return entry[l] || entry.en;
  }

  /**
   * Translate helper: pass (zhText, enText) or template function.
   */
  function t(zh, en) {
    return isZh() ? zh : en;
  }

  FIL.I18n = {
    getSiteLang,
    isZh,
    getSlotName,
    getPartnerName,
    PARTNER_NAMES,
    t
  };
})(typeof window !== 'undefined' ? window : globalThis);
