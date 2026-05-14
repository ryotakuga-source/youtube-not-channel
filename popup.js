(function () {
  'use strict';

  const STORAGE_KEY = 'blocklist';
  const { extractHandleFromUrl } = globalThis.YNC.handle;

  const listEl = document.getElementById('ync-list');
  const emptyEl = document.getElementById('ync-empty');
  const inputEl = document.getElementById('ync-input');
  const addBtn = document.getElementById('ync-add-btn');
  const errorEl = document.getElementById('ync-error');

  async function loadBlocklist() {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    return Array.isArray(data[STORAGE_KEY]) ? data[STORAGE_KEY] : [];
  }

  async function saveBlocklist(list) {
    await chrome.storage.local.set({ [STORAGE_KEY]: list });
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
        const current = await loadBlocklist();
        const next = current.filter(c => c.handle !== ch.handle);
        await saveBlocklist(next);
        render(next);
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
  }

  addBtn.addEventListener('click', onAdd);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') onAdd();
  });

  // 他タブ (= content.js) からの変更も popup に反映
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (!Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY)) return;
    const newList = Array.isArray(changes[STORAGE_KEY].newValue)
      ? changes[STORAGE_KEY].newValue
      : [];
    render(newList);
  });

  loadBlocklist().then(render);

})();
