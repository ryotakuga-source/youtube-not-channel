# Blocklist Export/Import + Shorts Shelf Hiding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** popup から blocklist の export/import (merge) を行えるようにし、ホームの Shorts 棚をトグル ON/OFF で一括非表示にできるようにする。

**Architecture:** Feature A は popup.js だけで完結 (Blob → `<a download>` + `FileReader`)、`chrome.storage.local` への merge save 経由で content.js が自動反映。Feature B は `settings.hideShorts` を `normalizeSettings` に追加し、`detector.findShortsSections` で `ytd-rich-section-renderer` のうち `/shorts/` リンクを含むものを判定、`bootstrap.processRoot/rescanAll` で hideCard/unhideCard する (既存ヘルパ再利用)。

**Tech Stack:** Manifest V3、素の JS、`chrome.storage.local`、`File` / `FileReader` / `Blob` API、`node:test`

**Spec:** [`docs/superpowers/specs/2026-05-14-youtube-channel-blocker-design.md`](../specs/2026-05-14-youtube-channel-blocker-design.md) §14 (export/import) + §15 (Shorts)

---

## ファイル変更概観

| ファイル | 変更 | 規模 |
|---|---|---|
| `popup.html` | export/import セクション、Shorts トグル | +約 15 行 |
| `popup.css` | 新セクションのスタイル | +約 25 行 |
| `popup.js` | export/import ロジック、Shorts トグル制御 | +約 100 行 |
| `content.js` | `settings.hideShorts` 対応、`detector.findShortsSections`、bootstrap で Shorts 処理 | +約 25 行 |
| `README.md` | 機能説明 + 手動チェックリスト追記 | +約 15 行 |

`lib/handle.js`、`manifest.json` は変更なし。テスト追加もなし (DOM 操作中心)。

---

## Task 1: `content.js` の `normalizeSettings` に `hideShorts` を追加

**Files:**
- Modify: `content.js`

spec §15.3 のとおり、`settings.hideShorts` を `normalizeSettings` に対応させる。デフォルト `true`。

- [ ] **Step 1: `DEFAULT_SETTINGS` を更新**

`content.js` 冒頭の以下を:

```javascript
  const DEFAULT_SETTINGS = Object.freeze({ hideMixes: true });

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
    return {
      hideMixes: typeof raw.hideMixes === 'boolean' ? raw.hideMixes : DEFAULT_SETTINGS.hideMixes
    };
  }
```

以下に書き換え:

```javascript
  const DEFAULT_SETTINGS = Object.freeze({ hideMixes: true, hideShorts: true });

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
    return {
      hideMixes: typeof raw.hideMixes === 'boolean' ? raw.hideMixes : DEFAULT_SETTINGS.hideMixes,
      hideShorts: typeof raw.hideShorts === 'boolean' ? raw.hideShorts : DEFAULT_SETTINGS.hideShorts
    };
  }
```

- [ ] **Step 2: 構文チェック**

```powershell
node --check content.js
```

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "feat: add hideShorts to settings schema with default true"
```

---

## Task 2: `content.js` の `detector` に `findShortsSections` を追加

**Files:**
- Modify: `content.js`

- [ ] **Step 1: detector オブジェクトに新メソッドを追加**

`content.js` の detector 内、`isMixCard` の末尾 `}` の後に **カンマを足して** 新メソッドを追加:

```javascript
    isMixCard(card) {
      const anchors = card.querySelectorAll('a[href]');
      for (const a of anchors) {
        if (globalThis.YNC.handle.isMixUrl(a.getAttribute('href'))) {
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
    }
```

注: `isMixCard` の閉じ `}` の **後にカンマ** を入れて `findShortsSections` を追加する。

- [ ] **Step 2: 構文チェック**

```powershell
node --check content.js
```

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "feat: add detector.findShortsSections for matching Shorts shelves"
```

---

## Task 3: `content.js` の `bootstrap` で Shorts 処理を組み込む

**Files:**
- Modify: `content.js`

spec §15.6 のとおり、`processRoot` と `rescanAll` のループ前 (= カードループとは独立) に Shorts 処理を入れる。

- [ ] **Step 1: `processRoot` に Shorts 処理を先頭追加**

bootstrap.processRoot の現状:

```javascript
    processRoot(root) {
      const cards = detector.findVideoCards(root);
      for (const card of cards) {
        const isMix = detector.isMixCard(card);
        ...
```

以下のように書き換え (`processRoot` の冒頭、`const cards = ...` の **前** に Shorts セクション処理を挿入):

```javascript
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
```

(以降は変更なし)

- [ ] **Step 2: `rescanAll` にも同じ Shorts 処理を先頭追加**

bootstrap.rescanAll の現状:

```javascript
    rescanAll() {
      const cards = detector.findVideoCards(document);
      for (const card of cards) {
        const isMix = detector.isMixCard(card);
        ...
```

以下に書き換え:

```javascript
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
```

(以降は変更なし)

- [ ] **Step 3: 構文チェック**

```powershell
node --check content.js
```

- [ ] **Step 4: コミット**

```powershell
git add content.js
git commit -m "feat: hide Shorts shelves in processRoot and rescanAll when toggle is on"
```

---

## Task 4: `popup.html` に Shorts トグル + export/import セクションを追加

**Files:**
- Modify: `popup.html`

- [ ] **Step 1: Shorts トグル行を追加**

`popup.html` の既存:

```html
  <section class="popup-settings">
    <label class="popup-toggle">
      <input type="checkbox" id="ync-hide-mixes">
      <span>ミックスリストを非表示にする</span>
    </label>
  </section>
```

を以下に書き換え (`</section>` 直前に **新しい label** を追加):

```html
  <section class="popup-settings">
    <label class="popup-toggle">
      <input type="checkbox" id="ync-hide-mixes">
      <span>ミックスリストを非表示にする</span>
    </label>
    <label class="popup-toggle">
      <input type="checkbox" id="ync-hide-shorts">
      <span>Shorts セクションを非表示にする</span>
    </label>
  </section>
```

- [ ] **Step 2: ファイル末尾、`</body>` 直前に export/import セクションを追加**

`</ul>` および `<p id="ync-empty" ...>` の後、`<script src="lib/handle.js"></script>` の **前** に以下を挿入:

```html
  <section class="popup-io">
    <div class="popup-io-buttons">
      <button id="ync-export-btn" type="button">エクスポート</button>
      <button id="ync-import-btn" type="button">インポート</button>
      <input type="file" id="ync-import-file" accept="application/json" hidden>
    </div>
    <p id="ync-io-msg" class="popup-io-msg" aria-live="polite"></p>
  </section>
```

- [ ] **Step 3: コミット**

```powershell
git add popup.html
git commit -m "feat: add Shorts toggle and export/import section to popup"
```

---

## Task 5: `popup.css` に新セクションのスタイルを追加

**Files:**
- Modify: `popup.css`

- [ ] **Step 1: `popup.css` 末尾に追記**

```css
.popup-io {
  padding: 10px 16px;
  border-top: 1px solid #eee;
}

.popup-io-buttons {
  display: flex;
  gap: 8px;
}

.popup-io button {
  flex: 1;
  padding: 6px 8px;
  border: 1px solid #ccc;
  background: #fff;
  color: #333;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}

.popup-io button:hover {
  background: #f5f5f5;
}

.popup-io-msg {
  margin: 6px 0 0;
  font-size: 12px;
  min-height: 1em;
  color: #555;
}

.popup-io-msg.error {
  color: #cc0000;
}
```

- [ ] **Step 2: コミット**

```powershell
git add popup.css
git commit -m "feat: style popup export/import section"
```

---

## Task 6: `popup.js` の `normalizeSettings` を hideShorts 対応に更新

**Files:**
- Modify: `popup.js`

content.js 側の Task 1 と同じ変更を popup.js 側にも入れる (IIFE 分離のため再定義が必要)。

- [ ] **Step 1: `popup.js` 冒頭の DEFAULT_SETTINGS / normalizeSettings を書き換え**

`popup.js` の現状:

```javascript
  const SETTINGS_KEY = 'settings';
  const DEFAULT_SETTINGS = Object.freeze({ hideMixes: true });

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
    return {
      hideMixes: typeof raw.hideMixes === 'boolean' ? raw.hideMixes : DEFAULT_SETTINGS.hideMixes
    };
  }
```

を以下に書き換え:

```javascript
  const SETTINGS_KEY = 'settings';
  const DEFAULT_SETTINGS = Object.freeze({ hideMixes: true, hideShorts: true });

  function normalizeSettings(raw) {
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
    return {
      hideMixes: typeof raw.hideMixes === 'boolean' ? raw.hideMixes : DEFAULT_SETTINGS.hideMixes,
      hideShorts: typeof raw.hideShorts === 'boolean' ? raw.hideShorts : DEFAULT_SETTINGS.hideShorts
    };
  }
```

- [ ] **Step 2: 構文チェック**

```powershell
node --check popup.js
```

- [ ] **Step 3: コミット**

```powershell
git add popup.js
git commit -m "feat: extend popup normalizeSettings with hideShorts"
```

---

## Task 7: `popup.js` で Shorts トグルを wiring

**Files:**
- Modify: `popup.js`

- [ ] **Step 1: DOM 参照と renderSettings を更新**

`popup.js` の DOM 参照ブロック (現状 `const hideMixesEl = document.getElementById('ync-hide-mixes');` がある場所) の **直下** に追加:

```javascript
  const hideShortsEl = document.getElementById('ync-hide-shorts');
```

そして既存の renderSettings を以下に書き換え:

```javascript
  function renderSettings(settings) {
    hideMixesEl.checked = settings.hideMixes;
    hideShortsEl.checked = settings.hideShorts;
  }
```

- [ ] **Step 2: change リスナーを追加**

既存の `hideMixesEl.addEventListener('change', ...)` ブロックの **直下** に以下を追加:

```javascript
  hideShortsEl.addEventListener('change', async () => {
    const current = await loadSettings();
    await saveSettings({ ...current, hideShorts: hideShortsEl.checked });
  });
```

注: hideMixes 側の既存リスナーも `{ hideMixes: hideMixesEl.checked }` のままだと hideShorts を上書きしてしまうため、ステップ 3 で hideMixes 側も merge 方式に揃える。

- [ ] **Step 3: hideMixes 側のリスナーを merge 方式に変更**

`popup.js` の既存:

```javascript
  hideMixesEl.addEventListener('change', async () => {
    await saveSettings({ hideMixes: hideMixesEl.checked });
  });
```

を以下に書き換え:

```javascript
  hideMixesEl.addEventListener('change', async () => {
    const current = await loadSettings();
    await saveSettings({ ...current, hideMixes: hideMixesEl.checked });
  });
```

- [ ] **Step 4: 構文チェック**

```powershell
node --check popup.js
```

- [ ] **Step 5: コミット**

```powershell
git add popup.js
git commit -m "feat: wire popup Shorts toggle and switch hideMixes save to merge"
```

---

## Task 8: `popup.js` に export 機能を追加

**Files:**
- Modify: `popup.js`

- [ ] **Step 1: DOM 参照を追加**

`popup.js` の他の `const ... = document.getElementById(...)` 群の末尾に追加:

```javascript
  const exportBtn = document.getElementById('ync-export-btn');
  const importBtn = document.getElementById('ync-import-btn');
  const importFile = document.getElementById('ync-import-file');
  const ioMsgEl = document.getElementById('ync-io-msg');
```

- [ ] **Step 2: ヘルパ関数を `saveBlocklist` の下に追加**

```javascript
  function setIoMessage(text, isError) {
    ioMsgEl.textContent = text || '';
    ioMsgEl.classList.toggle('error', !!isError);
  }

  function todayStamp() {
    return new Date().toISOString().slice(0, 10);
  }
```

- [ ] **Step 3: export ハンドラを追加**

`popup.js` の `hideMixesEl.addEventListener('change', ...)` ブロックの下、または `hideShortsEl.addEventListener` の下に追加:

```javascript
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
```

- [ ] **Step 4: 構文チェック**

```powershell
node --check popup.js
```

- [ ] **Step 5: コミット**

```powershell
git add popup.js
git commit -m "feat: implement blocklist export to versioned JSON"
```

---

## Task 9: `popup.js` に import 機能を追加

**Files:**
- Modify: `popup.js`

spec §14.6 の import フローを実装。

- [ ] **Step 1: ファイル読み込みのヘルパを追加**

`todayStamp` の下に追加:

```javascript
  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('read failed'));
      reader.readAsText(file, 'utf-8');
    });
  }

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
      entries.push({
        handle: raw.handle,
        displayName: typeof raw.displayName === 'string' && raw.displayName.length > 0
          ? raw.displayName
          : raw.handle,
        addedAt: typeof raw.addedAt === 'number' && Number.isFinite(raw.addedAt)
          ? raw.addedAt
          : Date.now()
      });
    }
    return { ok: true, entries };
  }
```

- [ ] **Step 2: import ハンドラを追加**

`exportBtn.addEventListener('click', ...)` ブロックの下に追加:

```javascript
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
```

- [ ] **Step 3: 構文チェック**

```powershell
node --check popup.js
```

- [ ] **Step 4: コミット**

```powershell
git add popup.js
git commit -m "feat: implement blocklist import with merge and validation"
```

---

## Task 10: README に新機能の説明と手動テストを追記

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 「使い方」セクション末尾に追記**

`## 使い方` セクションの最後の項目 `- 動画サムネに hover すると左上に ⊘ ボタンも出る...` の **下に** 追加:

```markdown
- popup 上部の「Shorts セクションを非表示にする」トグルで、ホームの Shorts 棚を一括非表示にできる (デフォルト ON)。
- popup 下部の「エクスポート」「インポート」で、blocklist を JSON ファイルとして保存・復元できる。インポートは現在のリストに **merge** され、重複する handle はスキップされる。
```

- [ ] **Step 2: 「仕様」セクション末尾に追記**

`## 仕様` セクションの最後の項目 (`- 「興味なし」ボタンは...`) の **下に** 追加:

```markdown
- Shorts 棚判定: `ytd-rich-section-renderer` の中に `/shorts/` で始まる anchor があれば Shorts 棚と判定。
- export 形式: `{ "version": 1, "blocklist": [{ "handle", "displayName", "addedAt" }, ...] }`。`displayName` と `addedAt` は import 時に省略可能。
```

- [ ] **Step 3: 手動テストチェックリスト末尾に追記**

`### 手動テストチェックリスト` 最終項目の **下に** 追加:

```markdown
- [ ] popup を開くと「Shorts セクションを非表示」トグルがあり、初期状態は ON
- [ ] ホームに Shorts 棚があれば、それが消えている
- [ ] Shorts トグルを OFF にすると、棚が再表示される
- [ ] popup の「エクスポート」を押すと `youtube-channel-blocker-blocklist-YYYY-MM-DD.json` がダウンロードされる
- [ ] エクスポートしたファイルをそのまま「インポート」しても件数は変わらない (= 全部 merge スキップ)
- [ ] 別マシンで作った同形式の JSON をインポートすると、新規 handle だけが追加され、メッセージが「N 件中 M 件を追加しました。」と表示される
- [ ] 壊れた JSON (例: 普通のテキストファイル) をインポートするとエラーメッセージが赤字で出る
```

- [ ] **Step 4: 「設計ドキュメント」セクションを置き換え**

ファイル末尾の `## 設計ドキュメント` セクション全体を以下に置き換え:

```markdown
## 設計ドキュメント

`docs/superpowers/specs/2026-05-14-youtube-channel-blocker-design.md` 参照。

- §1-10: MVP (チャンネル別ブロック)
- §12: ミックスリスト非表示 (追加機能)
- §13: 動画単位「興味なし」ボタン (追加機能)
- §14: blocklist の export / import (追加機能)
- §15: Shorts 棚非表示 (追加機能)
```

- [ ] **Step 5: コミット**

```powershell
git add README.md
git commit -m "docs: document Shorts toggle and blocklist export/import in README"
```

---

## Task 11: ユーザー手動受け入れテスト

**Files:** なし

- [ ] **Step 1: 拡張機能リロード + YouTube タブを再オープン**

`chrome://extensions/` で本拡張をリロード。既存の YouTube タブを **全部閉じて** から youtube.com を新規に開く (古い content script を残さないため)。

- [ ] **Step 2: Shorts 棚の動作確認**

ホームに Shorts 棚があれば消えていることを確認。popup でトグルを OFF にすると再表示、再度 ON で消える。

- [ ] **Step 3: Export 動作確認**

popup の「エクスポート」を押す。`youtube-channel-blocker-blocklist-YYYY-MM-DD.json` がダウンロードされ、開くと `{ "version": 1, "blocklist": [...] }` の構造。

- [ ] **Step 4: Import (no-op) 動作確認**

直前にエクスポートした JSON をそのままインポート。メッセージが「N 件中 0 件を追加しました。」になる。

- [ ] **Step 5: Import (壊れた JSON) 動作確認**

メモ帳等で適当なテキストファイル (`hello` だけ書いた `.json`) を作ってインポート。赤字エラーメッセージ「JSON の読み込みに失敗しました。」が出ることを確認。`chrome.storage.local` の blocklist は変わっていないことを popup の一覧で確認。

- [ ] **Step 6: 自動テスト最終確認**

```powershell
node --test test/handle.test.js
```

期待: tests 25 / pass 25 / fail 0 (今回の変更で増減なし)

- [ ] **Step 7: git の状態**

```powershell
git status
```

期待: clean
