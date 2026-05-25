// lib/detector.js
// YouTube ページ上の動画カードからチャンネル情報を検出する純粋ロジック。
// content.js とテスト (jsdom) の両方から使えるよう UMD で公開する。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    (root.YNC = root.YNC || {}).detector = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  const VIDEO_CARD_SELECTORS = [
    'ytd-rich-item-renderer',
    'ytd-compact-video-renderer',
    'yt-lockup-view-model'
  ].join(',');

  function getHandleModule() {
    // ブラウザでは globalThis.YNC.handle、Node では require で渡す
    if (typeof globalThis !== 'undefined' && globalThis.YNC && globalThis.YNC.handle) {
      return globalThis.YNC.handle;
    }
    return null;
  }

  const detector = {
    VIDEO_CARD_SELECTORS,

    findVideoCards(root) {
      return Array.from(root.querySelectorAll(VIDEO_CARD_SELECTORS));
    },

    extractChannel(card, handleMod) {
      const h = handleMod || getHandleModule();
      if (!h) return null;

      // 1. /@xxx 形式の <a> を優先 (ハンドル抽出が確実)
      let anchor = card.querySelector('a[href^="/@"]');

      // 2. それが無ければ ytd-channel-name の <a> にフォールバック
      if (!anchor) {
        anchor = card.querySelector('ytd-channel-name a[href]');
      }

      // 3. それも無ければ /channel/UC... 形式のリンクを拾う
      //    (新 UI の /watch サイドバー等で @ ハンドルが露出しないカード対策)
      if (!anchor) {
        anchor = card.querySelector('a[href*="/channel/UC"]');
      }

      if (!anchor) return null;

      const href = anchor.getAttribute('href') || '';
      const handle = h.extractHandleFromUrl(href);
      if (!handle) return null;

      const displayName = (anchor.textContent || '').trim() || handle;
      return { handle, displayName };
    },

    isMixCard(card, handleMod) {
      const h = handleMod || getHandleModule();
      if (!h) return false;

      const anchors = card.querySelectorAll('a[href]');
      for (const a of anchors) {
        if (h.isMixUrl(a.getAttribute('href'))) {
          return true;
        }
      }
      return false;
    },

    findShortsSections(root) {
      const sections = root.querySelectorAll('ytd-rich-section-renderer');
      const matches = [];
      for (const section of sections) {
        if (section.querySelector('a[href^="/shorts/"]')) {
          matches.push(section);
        }
      }
      return matches;
    },

    // /watch サイドバーの yt-lockup-view-model はチャンネルへのリンクを一切持たず、
    // チャンネル名はテキストとしてのみ存在する。チャンネル名 (= 表示名) を取り出して
    // blocklist の displayName と照合できるようにする。
    extractDisplayName(card) {
      // yt-content-metadata-view-model の 1 行目はチャンネル名 (2 行目以降は再生数等)
      const row = card.querySelector(
        'yt-content-metadata-view-model .ytContentMetadataViewModelMetadataRow'
      );
      if (!row) return null;
      const text = (row.textContent || '').trim();
      return text || null;
    }
  };

  return detector;
}));
