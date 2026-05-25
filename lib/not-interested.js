// lib/not-interested.js
// 「興味なし」メニュー探索の純粋ロジック。
// content.js とテスト (jsdom) の両方から使えるよう UMD で公開する。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    (root.YNC = root.YNC || {}).notInterested = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  const MENU_BUTTON_LABELS = ['その他の操作', 'More actions', 'アクション メニュー', 'Action menu'];

  const MENU_ITEM_SELECTORS = [
    'ytd-menu-service-item-renderer',
    'yt-list-item-view-model',
    'tp-yt-paper-item',
    '[role="menuitem"]'
  ];

  const NOT_INTERESTED_LABELS = ['興味なし', 'Not interested'];

  const notInterestedLib = {
    MENU_BUTTON_LABELS,
    MENU_ITEM_SELECTORS,
    NOT_INTERESTED_LABELS,

    findMenuButton(card) {
      // 1. 新旧の aria-label 完全一致
      for (const label of MENU_BUTTON_LABELS) {
        const btn = card.querySelector('button[aria-label="' + label + '"]');
        if (btn) return btn;
      }
      // 2. 旧 UI: ytd-menu-renderer (後方互換)
      const legacy = card.querySelector('ytd-menu-renderer yt-icon-button#button')
        || card.querySelector('ytd-menu-renderer button');
      if (legacy) return legacy;
      // 3. 部分一致フォールバック (誤検出リスクを minimize するため最後)
      const buttons = card.querySelectorAll('button[aria-label]');
      for (const btn of buttons) {
        const aria = btn.getAttribute('aria-label') || '';
        if (aria.includes('その他の操作') || /more\s*actions?/i.test(aria)) {
          return btn;
        }
      }
      return null;
    },

    findNotInterestedItem(menuRoot) {
      // 候補セレクタを順に試して、最初にヒットした集合で判定する
      let items = [];
      for (const sel of MENU_ITEM_SELECTORS) {
        const found = menuRoot.querySelectorAll(sel);
        if (found.length > 0) {
          items = Array.from(found);
          break;
        }
      }
      for (const item of items) {
        const formatted = item.querySelector('yt-formatted-string');
        const text = (formatted ? formatted.textContent : item.textContent) || '';
        const aria = item.getAttribute('aria-label') || '';
        const haystack = (text + ' ' + aria).toLowerCase();
        for (const label of NOT_INTERESTED_LABELS) {
          if (haystack.includes(label.toLowerCase())) {
            return item;
          }
        }
      }
      return null;
    }
  };

  return notInterestedLib;
}));
