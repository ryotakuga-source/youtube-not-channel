(function () {
  'use strict';

  const STORAGE_KEY = 'blocklist';
  const SETTINGS_KEY = 'settings';
  const DEFAULT_SETTINGS = Object.freeze({ hideMixes: true, hideShorts: true });

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
    return {
      hideMixes: typeof raw.hideMixes === 'boolean' ? raw.hideMixes : DEFAULT_SETTINGS.hideMixes,
      hideShorts: typeof raw.hideShorts === 'boolean' ? raw.hideShorts : DEFAULT_SETTINGS.hideShorts
    };
  }

  // 拡張機能リロード後に古い content script が残ったままになると
  // chrome.* API が無効化される (Extension context invalidated)。
  // クリック時にこれを検知して、古いボタンを自爆させてユーザーに通知する。
  function isExtensionContextAlive() {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch (_e) {
      return false;
    }
  }

  let deadContextNoticeShown = false;
  function handleDeadContext(btn) {
    if (btn) btn.style.display = 'none';
    if (deadContextNoticeShown) return;
    deadContextNoticeShown = true;
    console.warn('[YNC] extension was reloaded; please reload this YouTube tab to re-enable buttons');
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

    // read-modify-write を最大 retries 回リトライする。
    // 複数タブで同時にブロックした場合、chrome.storage.onChanged で検知した
    // 直後の再 load で最新値を取り直すことで競合を緩和する。
    async addToBlocklist(channel, retries = 2) {
      // channel = { handle, displayName, addedAt }
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const list = await storage.loadBlocklist();
          if (list.some(c => c.handle === channel.handle)) {
            return list; // すでに存在
          }
          const next = list.concat([channel]);
          await chrome.storage.local.set({ [STORAGE_KEY]: next });
          // 書き込み後に再 load して、自分の追加が反映されているか確認
          const verify = await storage.loadBlocklist();
          if (verify.some(c => c.handle === channel.handle)) {
            return verify;
          }
          // 別タブが同時に書き込んで上書きされた可能性 → リトライ
        } catch (e) {
          if (attempt >= retries) {
            console.error('[YNC] addToBlocklist failed:', e);
            return null;
          }
        }
      }
      console.warn('[YNC] addToBlocklist: retries exhausted for', channel.handle);
      return null;
    },

    async removeFromBlocklist(handle, retries = 2) {
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          const list = await storage.loadBlocklist();
          const next = list.filter(c => c.handle !== handle);
          await chrome.storage.local.set({ [STORAGE_KEY]: next });
          // 書き込み後に確認
          const verify = await storage.loadBlocklist();
          if (!verify.some(c => c.handle === handle)) {
            return verify;
          }
          // 別タブが同時に書き戻した可能性 → リトライ
        } catch (e) {
          if (attempt >= retries) {
            console.error('[YNC] removeFromBlocklist failed:', e);
            return null;
          }
        }
      }
      console.warn('[YNC] removeFromBlocklist: retries exhausted for', handle);
      return null;
    },

    // リスナーを追跡して一括解除できるようにする
    _listeners: [],

    onBlocklistChanged(cb) {
      const handler = (changes, area) => {
        if (area !== 'local') return;
        if (!Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)) return;
        const newList = Array.isArray(changes[STORAGE_KEY].newValue)
          ? changes[STORAGE_KEY].newValue
          : [];
        cb(newList);
      };
      chrome.storage.onChanged.addListener(handler);
      storage._listeners.push(handler);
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
      const handler = (changes, area) => {
        if (area !== 'local') return;
        if (!Object.prototype.hasOwnProperty.call(changes, SETTINGS_KEY)) return;
        cb(normalizeSettings(changes[SETTINGS_KEY].newValue));
      };
      chrome.storage.onChanged.addListener(handler);
      storage._listeners.push(handler);
    },

    removeAllListeners() {
      for (const handler of storage._listeners) {
        try {
          chrome.storage.onChanged.removeListener(handler);
        } catch (_e) { /* context が無効なら無視 */ }
      }
      storage._listeners.length = 0;
    }
  };

  // 後続タスクで hider / observer / bootstrap を追加していく

  // ----- detector モジュール (lib/detector.js から取得) -----
  const detector = globalThis.YNC.detector;
  const VIDEO_CARD_SELECTORS = detector.VIDEO_CARD_SELECTORS;

  // ----- hider モジュール -----
  const HIDDEN_ATTR = 'data-ync-hidden';
  const BUTTON_ATTR = 'data-ync-button';
  const FLOATING_BOUND_ATTR = 'data-ync-floating-bound';

  const hider = {
    hideCard(card) {
      if (card.getAttribute(HIDDEN_ATTR) === '1') return;
      card.setAttribute(HIDDEN_ATTR, '1');
      card.style.display = 'none';
      if (floatingUI.currentCard === card) floatingUI.hide();
    },

    unhideCard(card) {
      if (card.getAttribute(HIDDEN_ATTR) !== '1') return;
      card.removeAttribute(HIDDEN_ATTR);
      card.style.display = '';
    },

    injectBlockButton(card, channel, onClick) {
      if (card.getAttribute(BUTTON_ATTR) === '1') {
        floatingUI.observeCard(card);
        return;
      }
      card.setAttribute(BUTTON_ATTR, '1');

      const btn = document.createElement('button');
      btn.className = 'ync-block-btn';
      btn.type = 'button';
      btn.title = `${channel.displayName} (${channel.handle}) をブロック`;
      btn.textContent = '×';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isExtensionContextAlive()) {
          handleDeadContext(btn);
          return;
        }
        onClick(channel);
      });
      card.appendChild(btn);
      floatingUI.observeCard(card);
    },

    injectNotInterestedButton(card, onClick) {
      if (card.getAttribute('data-ync-ni-button') === '1') return;
      // メニューボタンを取れないカード (新しい yt-lockup-view-model の一部など) では
      // 押しても trigger() が即失敗するので、最初からボタンを出さない。
      // YouTube の DOM が変わって findMenuButton が対応したら自動的に復活する。
      if (!notInterested.findMenuButton(card)) return;
      card.setAttribute('data-ync-ni-button', '1');

      const btn = document.createElement('button');
      btn.className = 'ync-notinterested-btn';
      btn.type = 'button';
      btn.title = 'この動画を興味なしにする';
      btn.textContent = '⊘';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isExtensionContextAlive()) {
          handleDeadContext(btn);
          return;
        }
        onClick();
      });
      card.appendChild(btn);
    }
  };

  // ----- notInterested モジュール -----
  // 純粋ロジック (findMenuButton / findNotInterestedItem) は lib/not-interested.js に切り出し済み
  const notInterestedLib = globalThis.YNC.notInterested;

  const MENU_POPUP_SELECTORS = [
    // 新 UI: tp-yt-iron-dropdown 内の yt-sheet-view-model (2026-05 時点のホーム)
    'ytd-popup-container tp-yt-iron-dropdown yt-sheet-view-model',
    // 旧 UI: ytd-menu-popup-renderer
    'ytd-popup-container tp-yt-iron-dropdown ytd-menu-popup-renderer',
    'tp-yt-iron-dropdown ytd-menu-popup-renderer',
    // 汎用フォールバック: 開いている tp-yt-iron-dropdown 自体
    'ytd-popup-container tp-yt-iron-dropdown'
  ];

  const NI_BUSY_ATTR = 'data-ync-ni-busy';

  const notInterested = {
    findMenuButton: notInterestedLib.findMenuButton,
    findNotInterestedItem: notInterestedLib.findNotInterestedItem,

    waitForMenu(timeoutMs) {
      // position:fixed の要素は offsetParent が null になるため、
      // visible 判定は getBoundingClientRect().width/height で行う
      const intervalMs = 50;
      const maxAttempts = Math.ceil(timeoutMs / intervalMs);
      return new Promise((resolve) => {
        let attempts = 0;
        const tick = () => {
          for (const sel of MENU_POPUP_SELECTORS) {
            const popup = document.querySelector(sel);
            if (popup) {
              const rect = popup.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                resolve(popup);
                return;
              }
            }
          }
          attempts++;
          if (attempts >= maxAttempts) {
            resolve(null);
            return;
          }
          setTimeout(tick, intervalMs);
        };
        tick();
      });
    },

    async trigger(card) {
      // 連打ガード
      if (card.getAttribute(NI_BUSY_ATTR) === '1') return;
      card.setAttribute(NI_BUSY_ATTR, '1');

      try {
        const menuButton = notInterested.findMenuButton(card);
        if (!menuButton) {
          console.warn('[YNC] menu button not found on card');
          return;
        }
        menuButton.click();

        const menu = await notInterested.waitForMenu(1000);
        if (!menu) {
          console.warn('[YNC] menu did not open in time');
          return;
        }

        const item = notInterested.findNotInterestedItem(menu);
        if (!item) {
          console.warn('[YNC] not-interested item not found');
          document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return;
        }
        item.click();
      } catch (e) {
        console.error('[YNC] notInterested.trigger failed:', e);
      } finally {
        card.removeAttribute(NI_BUSY_ATTR);
      }
    }
  };

  // ----- observer モジュール -----
  let mutationObserver = null;
  let rafPending = false;

  const observer = {
    start(processRoot) {
      if (mutationObserver) return;
      mutationObserver = new MutationObserver((mutations) => {
        // ボタン追加自体が mutation を発火する無限ループを防ぐため、
        // addedNodes に VIDEO_CARD_SELECTORS にマッチする要素が含まれるか
        // を先にチェックし、関係ない mutation は無視する。
        let hasRelevantNode = false;
        outer:
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            if (node.nodeType !== Node.ELEMENT_NODE) continue;
            // 追加されたノード自体がカードか、子孫にカードを含むか
            if (node.matches && node.matches(VIDEO_CARD_SELECTORS)) {
              hasRelevantNode = true;
              break outer;
            }
            if (node.querySelector && node.querySelector(VIDEO_CARD_SELECTORS)) {
              hasRelevantNode = true;
              break outer;
            }
          }
        }
        if (!hasRelevantNode) return;

        // requestAnimationFrame で debounce: 同一フレーム内の連続 mutation を 1 回に集約
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          processRoot(document);
        });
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
      rafPending = false;
    }
  };

  // ----- bootstrap -----
  function buildBlockedDisplayNames(list) {
    const s = new Set();
    for (const c of list) {
      const name = (c && typeof c.displayName === 'string') ? c.displayName.trim() : '';
      if (name) s.add(name);
    }
    return s;
  }

  const bootstrap = {
    blockedHandles: new Set(),
    blockedDisplayNames: new Set(),
    settings: { ...DEFAULT_SETTINGS },

    async init() {
      const [list, settings] = await Promise.all([
        storage.loadBlocklist(),
        storage.loadSettings()
      ]);
      bootstrap.blockedHandles = new Set(list.map(c => c.handle));
      bootstrap.blockedDisplayNames = buildBlockedDisplayNames(list);
      bootstrap.settings = settings;

      // 既存カードを処理
      bootstrap.processRoot(document);

      // 監視開始
      observer.start(bootstrap.processRoot);

      // storage 変化を購読
      storage.onBlocklistChanged((newList) => {
        bootstrap.blockedHandles = new Set(newList.map(c => c.handle));
        bootstrap.blockedDisplayNames = buildBlockedDisplayNames(newList);
        bootstrap.rescanAll();
        // セーフティネット: 動画ページの右サイドバー等では、× を押した直後の
        // 即時 rescan 時点で extractChannel が一時的に null を返すカードがある
        // (チャンネル情報が遅れて DOM に挿入される)。500ms / 2s 後に再スキャン
        // して取りこぼしを救済する。
        setTimeout(() => {
          if (isExtensionContextAlive()) bootstrap.rescanAll();
        }, 500);
        setTimeout(() => {
          if (isExtensionContextAlive()) bootstrap.rescanAll();
        }, 2000);
      });
      storage.onSettingsChanged((newSettings) => {
        bootstrap.settings = newSettings;
        bootstrap.rescanAll();
      });
    },

    processRoot(root) {
      // Shorts 棚: トグルに応じて hide/unhide
      const shortsSections = detector.findShortsSections(root);
      for (const section of shortsSections) {
        if (bootstrap.settings.hideShorts) {
          hider.hideCard(section);
        } else {
          hider.unhideCard(section);
        }
      }

      const cards = detector.findVideoCards(root);
      for (const card of cards) {
        const isMix = detector.isMixCard(card);

        // ミックス判定を最優先 (ブロックリストとは独立した軸)
        if (bootstrap.settings.hideMixes && isMix) {
          hider.hideCard(card);
          continue;
        }
        // hideMixes=false でもミックスカードには各種ボタンを差し込まない
        if (isMix) {
          continue;
        }

        const ch = detector.extractChannel(card);
        if (!ch) {
          // <a> が無いカード (/watch サイドバーの yt-lockup-view-model 等) は
          // テキスト表示名で blocklist の displayName とマッチさせる。
          const textName = detector.extractDisplayName(card);
          if (textName && bootstrap.blockedDisplayNames.has(textName)) {
            hider.hideCard(card);
          }
          continue;
        }
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
          hider.injectNotInterestedButton(card, () => notInterested.trigger(card));
        }
      }
    },

    rescanAll() {
      // Shorts 棚: トグルに応じて hide/unhide
      const shortsSections = detector.findShortsSections(document);
      for (const section of shortsSections) {
        if (bootstrap.settings.hideShorts) {
          hider.hideCard(section);
        } else {
          hider.unhideCard(section);
        }
      }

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

        if (!ch) {
          // テキスト名フォールバック (サイドバー等)
          const textName = detector.extractDisplayName(card);
          if (textName && bootstrap.blockedDisplayNames.has(textName)) {
            hider.hideCard(card);
          } else {
            hider.unhideCard(card);
          }
          continue;
        }

        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          hider.unhideCard(card);
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
          hider.injectNotInterestedButton(card, () => notInterested.trigger(card));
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

  // ----- floatingUI モジュール -----
  // カード内の子要素は YouTube の CSS containment でスタッキングコンテキストに
  // 閉じ込められ、動画プレビューの上に出せない。そのためボタンを document.body
  // 直下に fixed で配置し、ホバー中のカード位置に追従させる。
  const floatingUI = {
    overlay: null,
    blockBtn: null,
    niBtn: null,
    currentCard: null,
    currentChannel: null,
    hideTimer: null,

    init() {
      const el = document.createElement('div');
      el.id = 'ync-floating-overlay';

      const blockBtn = document.createElement('button');
      blockBtn.textContent = '×';
      blockBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isExtensionContextAlive()) return;
        if (this.currentChannel) bootstrap.onBlockClicked(this.currentChannel);
      });

      const niBtn = document.createElement('button');
      niBtn.textContent = '⊘';
      niBtn.title = 'この動画を興味なしにする';
      niBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!isExtensionContextAlive()) return;
        if (this.currentCard) notInterested.trigger(this.currentCard);
      });

      el.appendChild(blockBtn);
      el.appendChild(niBtn);
      document.body.appendChild(el);

      this.overlay = el;
      this.blockBtn = blockBtn;
      this.niBtn = niBtn;

      document.addEventListener('mouseover', (e) => {
        const card = e.target.closest(VIDEO_CARD_SELECTORS);
        if (card) { this.cancelHide(); this.show(card); return; }
        if (this.overlay.contains(e.target)) { this.cancelHide(); }
      });

      document.addEventListener('mouseout', (e) => {
        if (!e.relatedTarget) { this.scheduleHide(); return; }
        const card = e.target.closest(VIDEO_CARD_SELECTORS);
        if (card) {
          if (card.contains(e.relatedTarget)) return;
          if (this.overlay.contains(e.relatedTarget)) return;
          // YouTube のプレビューはカード外の別 DOM が pointer target になることがある。
          // DOM 上は mouseleave でも、座標がカード矩形内なら hover 継続として扱う。
          if (this.isPointerInsideCardRect(e, card)) {
            this.cancelHide();
            this.reposition();
            return;
          }
          this.scheduleHide();
          return;
        }
        if (this.overlay.contains(e.target)) {
          if (this.currentCard && this.currentCard.contains(e.relatedTarget)) return;
          this.scheduleHide();
        }
      });

      let scrollRAF = null;
      document.addEventListener('scroll', () => {
        if (!this.currentCard || this.overlay.style.display === 'none') return;
        if (scrollRAF) return;
        scrollRAF = requestAnimationFrame(() => {
          scrollRAF = null;
          this.reposition();
        });
      }, { passive: true, capture: true });

      document.addEventListener('mousemove', (e) => {
        if (!this.currentCard || this.overlay.style.display === 'none') return;
        if (this.currentCard.contains(e.target) || this.overlay.contains(e.target)) {
          this.cancelHide();
          return;
        }
        if (this.isPointerInsideCardRect(e, this.currentCard)) {
          this.cancelHide();
          this.reposition();
          return;
        }
        this.scheduleHide();
      }, { passive: true });
    },

    show(card) {
      if (card === this.currentCard) return;
      const ch = detector.extractChannel(card);
      if (!ch || bootstrap.blockedHandles.has(ch.handle) || detector.isMixCard(card)) {
        this.hide();
        return;
      }
      if (this.currentCard) this.currentCard.classList.remove('ync-hovered');
      this.currentCard = card;
      this.currentChannel = ch;
      card.classList.add('ync-hovered');
      this.blockBtn.title = `${ch.displayName} (${ch.handle}) をブロック`;
      this.niBtn.style.display = notInterested.findMenuButton(card) ? '' : 'none';
      this.reposition();
      this.overlay.style.display = 'flex';
    },

    observeCard(card) {
      if (card.getAttribute(FLOATING_BOUND_ATTR) === '1') return;
      card.setAttribute(FLOATING_BOUND_ATTR, '1');

      card.addEventListener('mouseenter', () => {
        this.cancelHide();
        this.show(card);
      });

      card.addEventListener('mouseleave', (e) => {
        if (this.overlay.contains(e.relatedTarget)) return;
        // プレビュー再生中は別 DOM への mouseleave が発生しても、
        // ポインタがサムネイル領域内に残っていれば表示を維持する。
        if (this.isPointerInsideCardRect(e, card)) {
          this.cancelHide();
          this.reposition();
          return;
        }
        this.scheduleHide();
      });
    },

    reposition() {
      if (!this.currentCard) return;
      const rect = this.currentCard.getBoundingClientRect();
      this.overlay.style.left = (rect.left + 6) + 'px';
      this.overlay.style.top = (rect.top + 6) + 'px';
    },

    isPointerInsideCardRect(event, card) {
      if (!card || typeof event.clientX !== 'number' || typeof event.clientY !== 'number') {
        return false;
      }
      const rect = card.getBoundingClientRect();
      return (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      );
    },

    hide() {
      this.overlay.style.display = 'none';
      if (this.currentCard) this.currentCard.classList.remove('ync-hovered');
      this.currentCard = null;
      this.currentChannel = null;
    },

    cancelHide() {
      if (this.hideTimer) { clearTimeout(this.hideTimer); this.hideTimer = null; }
    },

    scheduleHide() {
      this.cancelHide();
      this.hideTimer = setTimeout(() => this.hide(), 300);
    }
  };

  floatingUI.init();
  bootstrap.init();

  // extension context 無効時に observer と storage listener を安全に停止する。
  // chrome.runtime.connect が即座に切断される性質を利用して検知する。
  try {
    const port = chrome.runtime.connect({ name: 'ync-lifecycle' });
    port.onDisconnect.addListener(() => {
      observer.stop();
      storage.removeAllListeners();
    });
  } catch (_e) {
    // 接続時点で既に無効なら即クリーンアップ
    observer.stop();
    storage.removeAllListeners();
  }

})();
