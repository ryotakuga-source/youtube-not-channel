(function () {
  'use strict';

  const STORAGE_KEY = 'blocklist';
  const SETTINGS_KEY = 'settings';
  const DEFAULT_SETTINGS = Object.freeze({ hideMixes: true });

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
    return {
      hideMixes: typeof raw.hideMixes === 'boolean' ? raw.hideMixes : DEFAULT_SETTINGS.hideMixes
    };
  }

  // ----- storage モジュール -----
  const storage = {
    async loadBlocklist() {
      try {
        const data = await chrome.storage.local.get(STORAGE_KEY);
        const list = Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
        return list;
      } catch (e) {
        console.error('[YNC] loadBlocklist failed:', e);
        return [];
      }
    },

    async addToBlocklist(channel) {
      // channel = { handle, displayName, addedAt }
      try {
        const list = await storage.loadBlocklist();
        if (list.some(c => c.handle === channel.handle)) {
          return list; // すでに存在
        }
        const next = list.concat([channel]);
        await chrome.storage.local.set({ [STORAGE_KEY]: next });
        return next;
      } catch (e) {
        console.error('[YNC] addToBlocklist failed:', e);
        return null;
      }
    },

    async removeFromBlocklist(handle) {
      try {
        const list = await storage.loadBlocklist();
        const next = list.filter(c => c.handle !== handle);
        await chrome.storage.local.set({ [STORAGE_KEY]: next });
        return next;
      } catch (e) {
        console.error('[YNC] removeFromBlocklist failed:', e);
        return null;
      }
    },

    onBlocklistChanged(cb) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (!Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)) return;
        const newList = Array.isArray(changes[STORAGE_KEY].newValue)
          ? changes[STORAGE_KEY].newValue
          : [];
        cb(newList);
      });
    },

    async loadSettings() {
      try {
        const data = await chrome.storage.local.get(SETTINGS_KEY);
        return normalizeSettings(data[SETTINGS_KEY]);
      } catch (e) {
        console.error('[YNC] loadSettings failed:', e);
        return { ...DEFAULT_SETTINGS };
      }
    },

    async saveSettings(settings) {
      try {
        const normalized = normalizeSettings(settings);
        await chrome.storage.local.set({ [SETTINGS_KEY]: normalized });
        return normalized;
      } catch (e) {
        console.error('[YNC] saveSettings failed:', e);
        return null;
      }
    },

    onSettingsChanged(cb) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (!Object.prototype.hasOwnProperty.call(changes, SETTINGS_KEY)) return;
        cb(normalizeSettings(changes[SETTINGS_KEY].newValue));
      });
    }
  };

  // 後続タスクで hider / observer / bootstrap を追加していく

  // ----- detector モジュール -----
  const VIDEO_CARD_SELECTORS = [
    'ytd-rich-item-renderer',
    'ytd-compact-video-renderer'
  ].join(',');

  const detector = {
    findVideoCards(root) {
      return Array.from(root.querySelectorAll(VIDEO_CARD_SELECTORS));
    },

    extractChannel(card) {
      // 1. /@xxx 形式の <a> を優先 (ハンドル抽出が確実)
      let anchor = card.querySelector('a[href^="/@"]');

      // 2. それが無ければ ytd-channel-name の <a> にフォールバック
      if (!anchor) {
        anchor = card.querySelector('ytd-channel-name a[href]');
      }

      if (!anchor) return null;

      const href = anchor.getAttribute('href') || '';
      const handle = globalThis.YNC.handle.extractHandleFromUrl(href);
      if (!handle) return null;

      const displayName = (anchor.textContent || '').trim() || handle;
      return { handle, displayName };
    },

    isMixCard(card) {
      const anchors = card.querySelectorAll('a[href]');
      for (const a of anchors) {
        if (globalThis.YNC.handle.isMixUrl(a.getAttribute('href'))) {
          return true;
        }
      }
      return false;
    }
  };

  // ----- hider モジュール -----
  const HIDDEN_ATTR = 'data-ync-hidden';
  const BUTTON_ATTR = 'data-ync-button';

  const hider = {
    hideCard(card) {
      if (card.getAttribute(HIDDEN_ATTR) === '1') return;
      card.setAttribute(HIDDEN_ATTR, '1');
      card.style.display = 'none';
    },

    unhideCard(card) {
      if (card.getAttribute(HIDDEN_ATTR) !== '1') return;
      card.removeAttribute(HIDDEN_ATTR);
      card.style.display = '';
    },

    injectBlockButton(card, channel, onClick) {
      if (card.getAttribute(BUTTON_ATTR) === '1') return;
      card.setAttribute(BUTTON_ATTR, '1');

      const btn = document.createElement('button');
      btn.className = 'ync-block-btn';
      btn.type = 'button';
      btn.title = `${channel.displayName} (${channel.handle}) をブロック`;
      btn.textContent = '×';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick(channel);
      });
      card.appendChild(btn);
    }
  };

  // ----- observer モジュール -----
  let mutationObserver = null;

  const observer = {
    start(processRoot) {
      if (mutationObserver) return;
      mutationObserver = new MutationObserver((mutations) => {
        // 追加されたノード集合のうち、まだ未処理のカードを処理
        // 効率より「漏れなく」を優先し、ドキュメント全体を再スキャンする
        // (頻度はそれほど高くないので問題にならない)
        processRoot(document);
      });
      mutationObserver.observe(document.body, {
        childList: true,
        subtree: true
      });
    },

    stop() {
      if (!mutationObserver) return;
      mutationObserver.disconnect();
      mutationObserver = null;
    }
  };

  // ----- bootstrap -----
  const bootstrap = {
    blockedHandles: new Set(),
    settings: { ...DEFAULT_SETTINGS },

    async init() {
      const [list, settings] = await Promise.all([
        storage.loadBlocklist(),
        storage.loadSettings()
      ]);
      bootstrap.blockedHandles = new Set(list.map(c => c.handle));
      bootstrap.settings = settings;

      // 既存カードを処理
      bootstrap.processRoot(document);

      // 監視開始
      observer.start(bootstrap.processRoot);

      // storage 変化を購読
      storage.onBlocklistChanged((newList) => {
        bootstrap.blockedHandles = new Set(newList.map(c => c.handle));
        bootstrap.rescanAll();
      });
      storage.onSettingsChanged((newSettings) => {
        bootstrap.settings = newSettings;
        bootstrap.rescanAll();
      });
    },

    processRoot(root) {
      const cards = detector.findVideoCards(root);
      for (const card of cards) {
        // ミックス判定を最優先 (ブロックリストとは独立した軸)
        if (bootstrap.settings.hideMixes && detector.isMixCard(card)) {
          hider.hideCard(card);
          continue;
        }

        const ch = detector.extractChannel(card);
        if (!ch) continue;
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          // data-ync-button が既に付いていれば injectBlockButton は何もしない (idempotent)
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
        }
      }
    },

    rescanAll() {
      const cards = detector.findVideoCards(document);
      for (const card of cards) {
        const isMix = detector.isMixCard(card);

        if (bootstrap.settings.hideMixes && isMix) {
          hider.hideCard(card);
          continue;
        }

        const ch = detector.extractChannel(card);

        if (isMix) {
          // ミックスだが hideMixes=false の場合は表示
          hider.unhideCard(card);
          continue;
        }

        if (!ch) continue;

        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          hider.unhideCard(card);
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
        }
      }
    },

    async onBlockClicked(channel) {
      await storage.addToBlocklist({
        handle: channel.handle,
        displayName: channel.displayName,
        addedAt: Date.now()
      });
      // onBlocklistChanged 経由で rescanAll が呼ばれる
    }
  };

  bootstrap.init();

  console.log('[YNC] content.js loaded');

})();
