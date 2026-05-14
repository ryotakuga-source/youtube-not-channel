(function () {
  'use strict';

  const STORAGE_KEY = 'blocklist';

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
    }
  };

  // 後続タスクで detector / hider / observer / bootstrap を追加していく
  console.log('[YNC] content.js loaded');

  // 動作確認用にウィンドウから storage を触れるようにする (Task 11 で消す)
  window.__YNC_DEBUG__ = { storage };

})();
