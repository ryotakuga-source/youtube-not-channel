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

  const { extractHandleFromUrl } = globalThis.YNC.handle;

  const listEl = document.getElementById('ync-list');
  const emptyEl = document.getElementById('ync-empty');
  const inputEl = document.getElementById('ync-input');
  const addBtn = document.getElementById('ync-add-btn');
  const errorEl = document.getElementById('ync-error');
  const hideMixesEl = document.getElementById('ync-hide-mixes');
  const hideShortsEl = document.getElementById('ync-hide-shorts');
  const exportBtn = document.getElementById('ync-export-btn');
  const importBtn = document.getElementById('ync-import-btn');
  const importFile = document.getElementById('ync-import-file');
  const ioMsgEl = document.getElementById('ync-io-msg');

  async function loadBlocklist() {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    return Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
  }

  async function saveBlocklist(list) {
    await chrome.storage.local.set({ [STORAGE_KEY]: list });
  }

  function setIoMessage(text, isError) {
    ioMsgEl.textContent = text || '';
    ioMsgEl.classList.toggle('error', !!isError);
  }

  function todayStamp() {
    return new Date().toISOString().slice(0, 10);
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsText(file, 'utf-8');
    });
  }

  const DISPLAY_NAME_MAX_LENGTH = 100;

  function parseImportPayload(text) {
    // 戻り値: { ok: true, entries: [...] } | { ok: false, message: '...' }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (_e) {
      return { ok: false, message: 'JSON の読み込みに失敗しました。' };
    }
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, message: 'ファイル形式が不正です。' };
    }
    if (!Array.isArray(parsed.blocklist)) {
      return { ok: false, message: '"blocklist" 配列が見つかりません。' };
    }
    const entries = [];
    for (const raw of parsed.blocklist) {
      if (!raw || typeof raw !== 'object') continue;
      if (typeof raw.handle !== 'string' || raw.handle.length === 0) continue;

      // handle を extractHandleFromUrl で正規化 (不正なら skip)
      const normalized = extractHandleFromUrl(raw.handle);
      if (!normalized) continue;

      // displayName: 文字列かつ空でなければ採用、長さ上限を適用
      let displayName = normalized;
      if (typeof raw.displayName === 'string' && raw.displayName.trim().length > 0) {
        displayName = raw.displayName.trim().slice(0, DISPLAY_NAME_MAX_LENGTH);
      }

      entries.push({
        handle: normalized,
        displayName,
        addedAt: typeof raw.addedAt === 'number' && Number.isFinite(raw.addedAt)
          ? raw.addedAt
          : Date.now()
      });
    }
    return { ok: true, entries };
  }

  async function loadSettings() {
    const data = await chrome.storage.local.get(SETTINGS_KEY);
    return normalizeSettings(data[SETTINGS_KEY]);
  }

  async function saveSettings(settings) {
    const normalized = normalizeSettings(settings);
    await chrome.storage.local.set({ [SETTINGS_KEY]: normalized });
  }

  function renderSettings(settings) {
    hideMixesEl.checked = settings.hideMixes;
    hideShortsEl.checked = settings.hideShorts;
  }

  function render(list) {
    listEl.innerHTML = '';
    if (list.length === 0) {
      emptyEl.hidden = false;
      return;
    }
    emptyEl.hidden = true;

    // addedAt 降順 (新しいものを上に)
    const sorted = list.slice().sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
    for (const ch of sorted) {
      const li = document.createElement('li');

      const span = document.createElement('span');
      span.className = 'ync-handle';
      span.textContent = ch.displayName && ch.displayName !== ch.handle
        ? `${ch.displayName} (${ch.handle})`
        : ch.handle;
      li.appendChild(span);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '削除';
      btn.addEventListener('click', async () => {
        try {
          const current = await loadBlocklist();
          const next = current.filter(c => c.handle !== ch.handle);
          await saveBlocklist(next);
          render(next);
        } catch (e) {
          console.error('[YNC] delete failed:', e);
          setError('削除に失敗しました。');
        }
      });
      li.appendChild(btn);

      listEl.appendChild(li);
    }
  }

  function setError(msg) {
    errorEl.textContent = msg || '';
  }

  async function onAdd() {
    setError('');
    const raw = inputEl.value;
    const handle = extractHandleFromUrl(raw);
    if (!handle) {
      setError('「@xxx」または「https://www.youtube.com/@xxx」の形式で入力してください');
      return;
    }
    try {
      const current = await loadBlocklist();
      if (current.some(c => c.handle === handle)) {
        setError(`${handle} はすでに登録されています`);
        return;
      }
      const next = current.concat([{
        handle,
        displayName: handle,
        addedAt: Date.now()
      }]);
      await saveBlocklist(next);
      inputEl.value = '';
      render(next);
    } catch (e) {
      console.error('[YNC] add failed:', e);
      setError('追加に失敗しました。');
    }
  }

  addBtn.addEventListener('click', onAdd);
  hideMixesEl.addEventListener('change', async () => {
    try {
      const current = await loadSettings();
      await saveSettings({ ...current, hideMixes: hideMixesEl.checked });
    } catch (e) {
      console.error('[YNC] save hideMixes failed:', e);
      setError('設定の保存に失敗しました。');
    }
  });

  hideShortsEl.addEventListener('change', async () => {
    try {
      const current = await loadSettings();
      await saveSettings({ ...current, hideShorts: hideShortsEl.checked });
    } catch (e) {
      console.error('[YNC] save hideShorts failed:', e);
      setError('設定の保存に失敗しました。');
    }
  });

  exportBtn.addEventListener('click', async () => {
    setIoMessage('');
    try {
      const list = await loadBlocklist();
      const payload = { version: 1, blocklist: list };
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'youtube-channel-blocker-blocklist-' + todayStamp() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setIoMessage(list.length + ' 件をエクスポートしました。');
    } catch (e) {
      console.error('[YNC] export failed:', e);
      setIoMessage('エクスポートに失敗しました。', true);
    }
  });

  importBtn.addEventListener('click', () => {
    setIoMessage('');
    importFile.value = ''; // 同じファイルを連続で選んでも change が発火するようにリセット
    importFile.click();
  });

  importFile.addEventListener('change', async () => {
    const file = importFile.files && importFile.files[0];
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const result = parseImportPayload(text);
      if (!result.ok) {
        setIoMessage(result.message, true);
        return;
      }
      const current = await loadBlocklist();
      const knownHandles = new Set(current.map(c => c.handle));
      const additions = [];
      for (const entry of result.entries) {
        if (knownHandles.has(entry.handle)) continue;
        knownHandles.add(entry.handle);
        additions.push(entry);
      }
      if (additions.length > 0) {
        const next = current.concat(additions);
        await saveBlocklist(next);
        render(next);
      }
      setIoMessage(result.entries.length + ' 件中 ' + additions.length + ' 件を追加しました。');
    } catch (e) {
      console.error('[YNC] import failed:', e);
      setIoMessage('インポートに失敗しました。', true);
    }
  });

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') onAdd();
  });

  // 他タブ (= content.js) からの変更も popup に反映
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)) {
      const newList = Array.isArray(changes[STORAGE_KEY].newValue)
        ? changes[STORAGE_KEY].newValue
        : [];
      render(newList);
    }
    if (Object.prototype.hasOwnProperty.call(changes, SETTINGS_KEY)) {
      renderSettings(normalizeSettings(changes[SETTINGS_KEY].newValue));
    }
  });

  Promise.all([loadBlocklist(), loadSettings()])
    .then(([list, settings]) => {
      render(list);
      renderSettings(settings);
    });

})();
