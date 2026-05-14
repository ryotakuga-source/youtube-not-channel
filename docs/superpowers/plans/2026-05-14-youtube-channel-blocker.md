# YouTube Channel Blocker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** YouTube のホームのおすすめおよび動画ページ右サイドバーで、指定したチャンネルの動画カードを DOM から非表示にする Chrome 拡張機能 (Manifest V3) を作る。

**Architecture:** 単一の content script (`content.js`) を youtube.com に注入し、MutationObserver で動画カードの追加を監視。各カードからチャンネルハンドル (`@xxx`) を抽出し、`chrome.storage.local` に保存したブロックリストと突き合わせて `display: none` で隠す。動画カード hover 時に表示される「ブロック」ボタンと、拡張アイコンクリックで開く popup の両方からリスト編集できる。純粋ロジック (ハンドル正規化、URL からのハンドル抽出) は `lib/handle.js` に切り出し、Node の `node:test` で単体テスト。

**Tech Stack:**

- Chrome Extension Manifest V3
- 素の JavaScript (ES2020+、TypeScript やビルドツールは入れない)
- `chrome.storage.local` API
- DOM MutationObserver API
- Node 組み込みの `node:test` (devDependencies なし。Node 18+ が前提)

**Spec:** [`docs/superpowers/specs/2026-05-14-youtube-channel-blocker-design.md`](../specs/2026-05-14-youtube-channel-blocker-design.md)

---

## ファイル構造

```
youtube_not_channel/
├── manifest.json                拡張機能の宣言
├── lib/
│   └── handle.js                 純粋ロジック: ハンドル正規化 + URL からのハンドル抽出
├── content.js                    youtube.com に注入されるメイン処理
├── content.css                   ブロックボタンの CSS
├── popup.html
├── popup.js
├── popup.css
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── test/
│   └── handle.test.js            lib/handle.js の単体テスト
├── .gitignore
├── README.md                     手動テスト手順 + インストール手順
└── docs/superpowers/...           (既存)
```

**ファイル責務:**

- `lib/handle.js`: UMD 形式。`normalizeHandle(input)` と `extractHandleFromUrl(input)` を `globalThis.YNC.handle` および `module.exports` の両方で公開する。Node テストと content.js / popup.js の両方から再利用するため。
- `content.js`: IIFE 内で `storage` / `detector` / `hider` / `observer` / `bootstrap` モジュールを定義。globalに何も漏らさない。
- `popup.js`: popup 専用。`chrome.storage.local` の読み書き + 入力フォーム処理。`lib/handle.js` を再利用。
- `content.css` と `popup.css` は単純なスタイルシート。
- `manifest.json` の `content_scripts.js` は `["lib/handle.js", "content.js"]` の順で並べる (handle.js が先)。

---

## Task 1: プロジェクトの初期ファイル群を作る

**Files:**
- Create: `.gitignore`
- Create: `README.md`
- Create: `icons/` ディレクトリ (空)

- [ ] **Step 1: `.gitignore` を作成**

`.gitignore` を以下の内容で作成:

```gitignore
# OS
.DS_Store
Thumbs.db

# Editors
.vscode/
.idea/
*.swp

# Build outputs (将来用)
dist/
node_modules/

# Logs
*.log
```

- [ ] **Step 2: README を作成 (プレースホルダ — Task 12 で本格化させる)**

`README.md`:

```markdown
# YouTube Channel Blocker

YouTube のホーム / 動画ページサイドバーで、指定チャンネルの動画を非表示にする Chrome 拡張機能 (Manifest V3)。

詳細なインストール手順と手動テストチェックリストは Task 12 で記載する。
```

- [ ] **Step 3: `icons/` ディレクトリを作成**

```powershell
New-Item -ItemType Directory -Path icons -Force
```

`icons/.gitkeep` という空ファイルを作成して、空ディレクトリも commit に乗せる:

```powershell
New-Item -ItemType File -Path icons/.gitkeep
```

- [ ] **Step 4: コミット**

```powershell
git add .gitignore README.md icons/.gitkeep
git commit -m "chore: initialize project structure"
```

---

## Task 2: `lib/handle.js` の `normalizeHandle` を TDD で実装

**Files:**
- Create: `lib/handle.js`
- Create: `test/handle.test.js`

**仕様 (spec 5.1 から):**

`normalizeHandle(input)` は次のように動く:

- 入力が `"@hoge"` → `"@hoge"`
- 入力が `"@HoGe"` → `"@hoge"` (小文字化)
- 入力が `" @hoge "` → `"@hoge"` (前後のホワイトスペース除去)
- 入力が `"hoge"` (先頭の `@` なし) → `null` (不正)
- 入力が `""` または空白のみ → `null`
- 入力が `null` / `undefined` / 非文字列 → `null`
- 入力が `"@"` だけ → `null` (本体が無い)

- [ ] **Step 1: 失敗するテストを書く**

`test/handle.test.js`:

```javascript
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeHandle } = require('../lib/handle.js');

test('normalizeHandle: returns the handle unchanged when already normalized', () => {
  assert.equal(normalizeHandle('@hoge'), '@hoge');
});

test('normalizeHandle: lowercases the handle', () => {
  assert.equal(normalizeHandle('@HoGe'), '@hoge');
});

test('normalizeHandle: trims surrounding whitespace', () => {
  assert.equal(normalizeHandle('  @hoge  '), '@hoge');
});

test('normalizeHandle: returns null when no leading @', () => {
  assert.equal(normalizeHandle('hoge'), null);
});

test('normalizeHandle: returns null for empty string', () => {
  assert.equal(normalizeHandle(''), null);
});

test('normalizeHandle: returns null for whitespace only', () => {
  assert.equal(normalizeHandle('   '), null);
});

test('normalizeHandle: returns null for non-string input', () => {
  assert.equal(normalizeHandle(null), null);
  assert.equal(normalizeHandle(undefined), null);
  assert.equal(normalizeHandle(42), null);
  assert.equal(normalizeHandle({}), null);
});

test('normalizeHandle: returns null for "@" only (no body)', () => {
  assert.equal(normalizeHandle('@'), null);
});
```

- [ ] **Step 2: テストを走らせて失敗を確認**

実行:

```powershell
node --test test/handle.test.js
```

期待: `Cannot find module '../lib/handle.js'` でエラー。

- [ ] **Step 3: `lib/handle.js` の最小実装を書く**

`lib/handle.js`:

```javascript
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    (root.YNC = root.YNC || {}).handle = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {

  function normalizeHandle(input) {
    if (typeof input !== 'string') return null;
    const trimmed = input.trim();
    if (trimmed.length === 0) return null;
    if (trimmed[0] !== '@') return null;
    if (trimmed.length === 1) return null;
    return trimmed.toLowerCase();
  }

  return { normalizeHandle };
}));
```

- [ ] **Step 4: テストを再実行して全部通ることを確認**

実行:

```powershell
node --test test/handle.test.js
```

期待: 8 tests passed, 0 failed.

- [ ] **Step 5: コミット**

```powershell
git add lib/handle.js test/handle.test.js
git commit -m "feat: add normalizeHandle utility with tests"
```

---

## Task 3: `lib/handle.js` の `extractHandleFromUrl` を TDD で追加

**Files:**
- Modify: `lib/handle.js`
- Modify: `test/handle.test.js`

**仕様 (spec 7.2 + popup 入力受付):**

`extractHandleFromUrl(input)` は文字列を受け取り、`@xxx` の正規化済みハンドルを返す。

- `"https://www.youtube.com/@hoge"` → `"@hoge"`
- `"http://youtube.com/@HoGe"` → `"@hoge"`
- `"www.youtube.com/@hoge/videos"` → `"@hoge"`
- `"/@hoge"` (URL ではなくパスのみ) → `"@hoge"`
- `"@hoge"` (URLでもなくただのハンドル) → `"@hoge"` (normalizeHandle に委譲)
- `"https://www.youtube.com/channel/UCxxxx"` (channel ID 形式) → `null`
- `"https://example.com/@hoge"` (YouTube 以外) → `null`
- `""` / 不正入力 → `null`

- [ ] **Step 1: 失敗するテストを `test/handle.test.js` の末尾に追記**

`test/handle.test.js` の末尾に追加:

```javascript
const { extractHandleFromUrl } = require('../lib/handle.js');

test('extractHandleFromUrl: parses youtube.com handle URL', () => {
  assert.equal(extractHandleFromUrl('https://www.youtube.com/@hoge'), '@hoge');
});

test('extractHandleFromUrl: lowercases the handle from URL', () => {
  assert.equal(extractHandleFromUrl('http://youtube.com/@HoGe'), '@hoge');
});

test('extractHandleFromUrl: accepts URL with trailing path', () => {
  assert.equal(extractHandleFromUrl('www.youtube.com/@hoge/videos'), '@hoge');
});

test('extractHandleFromUrl: accepts path-only form starting with /@', () => {
  assert.equal(extractHandleFromUrl('/@hoge'), '@hoge');
});

test('extractHandleFromUrl: accepts bare handle and delegates to normalizeHandle', () => {
  assert.equal(extractHandleFromUrl('@hoge'), '@hoge');
});

test('extractHandleFromUrl: returns null for channel-ID style URL', () => {
  assert.equal(extractHandleFromUrl('https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'), null);
});

test('extractHandleFromUrl: returns null for non-youtube host with @handle', () => {
  assert.equal(extractHandleFromUrl('https://example.com/@hoge'), null);
});

test('extractHandleFromUrl: returns null for empty / non-string', () => {
  assert.equal(extractHandleFromUrl(''), null);
  assert.equal(extractHandleFromUrl(null), null);
  assert.equal(extractHandleFromUrl(42), null);
});
```

- [ ] **Step 2: テストを走らせて失敗を確認**

実行:

```powershell
node --test test/handle.test.js
```

期待: `TypeError: extractHandleFromUrl is not a function` または undefined エラー。

- [ ] **Step 3: `lib/handle.js` を拡張**

`lib/handle.js` の factory 関数内、`normalizeHandle` の下に `extractHandleFromUrl` を追加し、`return` 文も更新:

```javascript
  function normalizeHandle(input) {
    if (typeof input !== 'string') return null;
    const trimmed = input.trim();
    if (trimmed.length === 0) return null;
    if (trimmed[0] !== '@') return null;
    if (trimmed.length === 1) return null;
    return trimmed.toLowerCase();
  }

  function extractHandleFromUrl(input) {
    if (typeof input !== 'string') return null;
    const trimmed = input.trim();
    if (trimmed.length === 0) return null;

    // すでに @ で始まっているならハンドルとして処理
    if (trimmed.startsWith('@')) {
      return normalizeHandle(trimmed);
    }

    // URL もしくはパス形式と仮定。host があれば youtube.com かチェック
    // ホスト無しのパス (/@hoge) も許容するため、URL コンストラクタを安全に使う
    let host = '';
    let pathname = trimmed;

    // スキームを補完して URL として解釈してみる
    const candidate = trimmed.startsWith('http')
      ? trimmed
      : trimmed.startsWith('/')
        ? 'https://www.youtube.com' + trimmed
        : 'https://' + trimmed;

    try {
      const u = new URL(candidate);
      host = u.hostname.toLowerCase();
      pathname = u.pathname;
    } catch (_e) {
      return null;
    }

    // ホストが youtube.com 系でなければ拒否 (trimmed が元から / 始まりだったケースは
    // 'https://www.youtube.com' を補完済みなのでここを通過する)
    if (host !== 'www.youtube.com' && host !== 'youtube.com' && host !== 'm.youtube.com') {
      return null;
    }

    // pathname の先頭セグメントが @xxx かどうか
    const match = pathname.match(/^\/(@[^/?#]+)/);
    if (!match) return null;

    return normalizeHandle(match[1]);
  }

  return { normalizeHandle, extractHandleFromUrl };
```

- [ ] **Step 4: テストを再実行**

実行:

```powershell
node --test test/handle.test.js
```

期待: 16 tests passed (8 + 8), 0 failed.

- [ ] **Step 5: コミット**

```powershell
git add lib/handle.js test/handle.test.js
git commit -m "feat: add extractHandleFromUrl utility with tests"
```

---

## Task 4: `manifest.json` を作る

**Files:**
- Create: `manifest.json`

- [ ] **Step 1: `manifest.json` を作成**

```json
{
  "manifest_version": 3,
  "name": "YouTube Channel Blocker",
  "version": "0.1.0",
  "description": "登録中だがおすすめに出したくない YouTube チャンネルを非表示にする",
  "permissions": ["storage"],
  "host_permissions": ["*://www.youtube.com/*"],
  "action": {
    "default_popup": "popup.html",
    "default_icon": {
      "16": "icons/icon16.png",
      "48": "icons/icon48.png",
      "128": "icons/icon128.png"
    }
  },
  "content_scripts": [
    {
      "matches": ["*://www.youtube.com/*"],
      "js": ["lib/handle.js", "content.js"],
      "css": ["content.css"],
      "run_at": "document_idle"
    }
  ],
  "icons": {
    "16": "icons/icon16.png",
    "48": "icons/icon48.png",
    "128": "icons/icon128.png"
  }
}
```

- [ ] **Step 2: JSON の妥当性を確認**

実行:

```powershell
Get-Content manifest.json | ConvertFrom-Json | Out-Null
```

期待: 何も出力されず、エラーも出ない (JSON として妥当)。

- [ ] **Step 3: コミット**

```powershell
git add manifest.json
git commit -m "feat: add Manifest V3 manifest"
```

---

## Task 5: アイコンのプレースホルダを用意する

**Files:**
- Create: `icons/icon16.png`
- Create: `icons/icon48.png`
- Create: `icons/icon128.png`
- Delete: `icons/.gitkeep`

Chrome 拡張は manifest で参照するアイコン PNG が無いと読み込み時にエラーを出す。
本プロジェクトはローカル用なので、無地の単色 PNG をプレースホルダとして用意する。

- [ ] **Step 1: PowerShell で 3 サイズの PNG を生成**

このコマンドは System.Drawing で赤 (#cc0000、YouTube 色) の単色 PNG を 3 サイズ作る:

```powershell
Add-Type -AssemblyName System.Drawing
foreach ($size in 16, 48, 128) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::FromArgb(204, 0, 0))
  $bmp.Save("icons/icon$size.png", [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}
```

- [ ] **Step 2: ファイルが生成されたことを確認**

実行:

```powershell
Get-ChildItem icons/*.png | Select-Object Name, Length
```

期待: `icon16.png`, `icon48.png`, `icon128.png` が表示され、それぞれ Length > 0。

- [ ] **Step 3: 不要になった `.gitkeep` を削除**

```powershell
Remove-Item icons/.gitkeep
```

- [ ] **Step 4: コミット**

```powershell
git add icons/
git commit -m "feat: add placeholder icons (solid red squares)"
```

---

## Task 6: `content.css` を作る

**Files:**
- Create: `content.css`

ブロックボタン用のスタイル。動画カードの右上に置き、hover 時のみ可視化する。

- [ ] **Step 1: `content.css` を作成**

```css
/* YouTube Channel Blocker content script styles */

/* 動画カードを relative にして、ボタンを absolute で重ねられるようにする */
ytd-rich-item-renderer,
ytd-compact-video-renderer {
  position: relative;
}

/* ブロックボタン本体 */
.ync-block-btn {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  border: none;
  background-color: rgba(0, 0, 0, 0.75);
  color: #fff;
  font-size: 16px;
  line-height: 28px;
  text-align: center;
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease;
  z-index: 10;
  padding: 0;
}

ytd-rich-item-renderer:hover .ync-block-btn,
ytd-compact-video-renderer:hover .ync-block-btn,
.ync-block-btn:focus {
  opacity: 1;
}

.ync-block-btn:hover {
  background-color: rgba(204, 0, 0, 0.95);
}
```

- [ ] **Step 2: コミット**

```powershell
git add content.css
git commit -m "feat: add content.css for block button styling"
```

---

## Task 7: `content.js` 骨格 (storage モジュール) を実装

**Files:**
- Create: `content.js`

content.js は単一 IIFE。まずは `storage` モジュールだけ書いて、コンソールから動作確認できる状態にする。

- [ ] **Step 1: `content.js` の骨格 + storage モジュールを作成**

```javascript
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
```

- [ ] **Step 2: Chrome に拡張を読み込んで動作確認**

手動手順:

1. `chrome://extensions/` を開く
2. 右上「デベロッパーモード」を ON
3. 「パッケージ化されていない拡張機能を読み込む」をクリック
4. `Z:\自作ツール\youtube_not_channel` を選択
5. youtube.com を開いて DevTools の Console を見る

期待: コンソールに `[YNC] content.js loaded` が出ている。

DevTools の Console で以下を実行:

```javascript
await __YNC_DEBUG__.storage.addToBlocklist({ handle: '@test', displayName: 'Test', addedAt: Date.now() });
await __YNC_DEBUG__.storage.loadBlocklist();
```

期待: `[{ handle: '@test', displayName: 'Test', addedAt: ... }]` が返る。

```javascript
await __YNC_DEBUG__.storage.removeFromBlocklist('@test');
await __YNC_DEBUG__.storage.loadBlocklist();
```

期待: `[]` が返る。

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "feat: add content.js skeleton with storage module"
```

---

## Task 8: detector モジュール (DOM からのチャンネル抽出)

**Files:**
- Modify: `content.js`

- [ ] **Step 1: detector モジュールを追加 + デバッグフックを更新**

`content.js` の `console.log('[YNC] content.js loaded');` の上に以下を挿入:

```javascript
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
      // 1. ytd-channel-name 内の <a> を優先
      let anchor = card.querySelector('ytd-channel-name a[href]');

      // 2. それが無ければカード内の /@xxx 形式の <a> を探す
      if (!anchor) {
        anchor = card.querySelector('a[href^="/@"]');
      }

      if (!anchor) return null;

      const href = anchor.getAttribute('href') || '';
      const handle = globalThis.YNC.handle.extractHandleFromUrl(href);
      if (!handle) return null;

      const displayName = (anchor.textContent || '').trim() || handle;
      return { handle, displayName };
    }
  };
```

同じファイル末尾の `window.__YNC_DEBUG__` 行を以下に書き換える:

```javascript
  window.__YNC_DEBUG__ = { storage, detector };
```

- [ ] **Step 2: 動作確認 (手動)**

拡張を `chrome://extensions/` でリロード → youtube.com のホームを再読み込み → DevTools Console で:

```javascript
const cards = __YNC_DEBUG__.detector.findVideoCards(document);
console.log('カード数:', cards.length);
console.log('1枚目から抽出:', __YNC_DEBUG__.detector.extractChannel(cards[0]));
```

期待:

- カード数が 1 以上 (ホームに動画が読み込まれていれば)
- 1 枚目から `{ handle: '@xxxx', displayName: '...' }` が返る (DOM 構造変化等で null が返るカードも一部許容)

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "feat: add detector module for finding cards and extracting channel info"
```

---

## Task 9: hider モジュール (非表示処理 + ブロックボタン差し込み)

**Files:**
- Modify: `content.js`

- [ ] **Step 1: hider モジュールを追加 + デバッグフックを更新**

`content.js` の detector の下に以下を挿入:

```javascript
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
```

同じファイル末尾の `window.__YNC_DEBUG__` 行を以下に書き換える:

```javascript
  window.__YNC_DEBUG__ = { storage, detector, hider };
```

- [ ] **Step 2: 動作確認 (手動)**

拡張をリロード + youtube.com 再読み込み。Console で:

```javascript
const cards = __YNC_DEBUG__.detector.findVideoCards(document);
__YNC_DEBUG__.hider.hideCard(cards[0]);
```

期待: 1 枚目のカードが消えてレイアウトが詰まる。

```javascript
__YNC_DEBUG__.hider.unhideCard(cards[0]);
```

期待: 1 枚目が再表示される。

```javascript
const ch = __YNC_DEBUG__.detector.extractChannel(cards[1]);
__YNC_DEBUG__.hider.injectBlockButton(cards[1], ch, (c) => console.log('Block clicked:', c));
```

期待: 2 枚目のサムネ右上に半透明の × ボタンが現れる (hover で可視)。クリックでログ出力 (動画ページに遷移しない)。

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "feat: add hider module for hiding cards and injecting block button"
```

---

## Task 10: observer + bootstrap で全部つなぐ

**Files:**
- Modify: `content.js`

- [ ] **Step 1: observer モジュールと bootstrap を hider の下に追加**

```javascript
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

    async init() {
      const list = await storage.loadBlocklist();
      bootstrap.blockedHandles = new Set(list.map(c => c.handle));

      // 既存カードを処理
      bootstrap.processRoot(document);

      // 監視開始
      observer.start(bootstrap.processRoot);

      // storage 変化を購読
      storage.onBlocklistChanged((newList) => {
        bootstrap.blockedHandles = new Set(newList.map(c => c.handle));
        bootstrap.rescanAll();
      });
    },

    processRoot(root) {
      const cards = detector.findVideoCards(root);
      for (const card of cards) {
        const ch = detector.extractChannel(card);
        if (!ch) continue;
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          // 表示中で、かつまだボタンを差し込んでいないカードにボタンを差し込む
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
        }
      }
    },

    rescanAll() {
      const cards = detector.findVideoCards(document);
      for (const card of cards) {
        const ch = detector.extractChannel(card);
        if (!ch) continue;
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          hider.unhideCard(card);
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
```

- [ ] **Step 2: もう `__YNC_DEBUG__` は不要だが、Task 11 で消すので一旦残す**

(content.js の末尾は変更なし。`window.__YNC_DEBUG__ = { storage, detector, hider };` のまま)

- [ ] **Step 3: 動作確認 (手動)**

拡張をリロード + youtube.com 再読み込み。

- ホームの動画カードを hover すると右上に × ボタンが出る
- × ボタンを押すとそのチャンネルのカードがすべて消える
- ページを再読み込みしてもブロック済みカードは消えたまま
- 動画を開いて再生ページに遷移し、サイドバーの関連動画でも同じ動作

DevTools の Console で `chrome.storage.local.get('blocklist')` を呼べばリストが見られる。

問題がある場合は、Console のエラーを確認しつつ修正 (DOM セレクタの取りこぼし等)。

- [ ] **Step 4: コミット**

```powershell
git add content.js
git commit -m "feat: wire observer and bootstrap to make the extension end-to-end functional"
```

---

## Task 11: デバッグフックを除去

**Files:**
- Modify: `content.js`

- [ ] **Step 1: `window.__YNC_DEBUG__` 行を削除**

`content.js` 末尾付近の以下を削除:

```javascript
  window.__YNC_DEBUG__ = { storage, detector, hider };
```

- [ ] **Step 2: 動作確認 (手動)**

拡張をリロード + youtube.com 再読み込み。Console で:

```javascript
typeof window.__YNC_DEBUG__
```

期待: `'undefined'`

ブロック追加/解除が引き続き動くことも確認 (Task 10 と同じ手動シナリオ)。

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "chore: remove debug hook from content.js"
```

---

## Task 12: `popup.html` と `popup.css` を作る

**Files:**
- Create: `popup.html`
- Create: `popup.css`

- [ ] **Step 1: `popup.html` を作成**

```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <title>YouTube Channel Blocker</title>
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <header class="popup-header">
    <h1>ブロック中のチャンネル</h1>
  </header>

  <section class="popup-add">
    <input type="text" id="ync-input" placeholder="@hoge または https://www.youtube.com/@hoge">
    <button id="ync-add-btn" type="button">追加</button>
    <p id="ync-error" class="ync-error" aria-live="polite"></p>
  </section>

  <ul id="ync-list" class="popup-list"></ul>

  <p id="ync-empty" class="popup-empty" hidden>ブロック中のチャンネルはありません</p>

  <script src="lib/handle.js"></script>
  <script src="popup.js"></script>
</body>
</html>
```

- [ ] **Step 2: `popup.css` を作成**

```css
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 14px;
  min-width: 320px;
  max-width: 360px;
  background: #fff;
  color: #111;
}

.popup-header {
  padding: 12px 16px;
  border-bottom: 1px solid #eee;
}

.popup-header h1 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}

.popup-add {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 12px 16px;
  border-bottom: 1px solid #eee;
}

.popup-add input[type="text"] {
  flex: 1 1 200px;
  padding: 6px 8px;
  border: 1px solid #ccc;
  border-radius: 4px;
  font-size: 13px;
}

.popup-add button {
  padding: 6px 12px;
  border: none;
  background-color: #cc0000;
  color: #fff;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}

.popup-add button:hover {
  background-color: #aa0000;
}

.ync-error {
  flex: 1 1 100%;
  margin: 4px 0 0;
  color: #cc0000;
  font-size: 12px;
  min-height: 1em;
}

.popup-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 360px;
  overflow-y: auto;
}

.popup-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid #f3f3f3;
}

.popup-list li .ync-handle {
  flex: 1;
  font-family: ui-monospace, monospace;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.popup-list li button {
  border: 1px solid #ccc;
  background: #fff;
  color: #333;
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}

.popup-list li button:hover {
  background: #f5f5f5;
}

.popup-empty {
  padding: 16px;
  margin: 0;
  color: #888;
  font-size: 13px;
  text-align: center;
}
```

- [ ] **Step 3: コミット**

```powershell
git add popup.html popup.css
git commit -m "feat: add popup.html and popup.css for blocklist management UI"
```

---

## Task 13: `popup.js` を実装

**Files:**
- Create: `popup.js`

- [ ] **Step 1: `popup.js` を作成**

```javascript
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
```

- [ ] **Step 2: 動作確認 (手動)**

拡張をリロード。Chrome のツールバーの拡張機能アイコンをクリックして popup を開く。

- 何もブロックしていない状態だと「ブロック中のチャンネルはありません」が出る
- youtube.com で何かをブロックすると popup を開き直すと一覧に表示される
- popup の「@example」と入力して「追加」を押すと一覧に追加される
- popup の「削除」を押すと一覧から消え、YouTube タブをリロードすると該当チャンネルが再表示される
- 不正入力 (`hoge` や空) ではエラーメッセージが出る
- URL 形式 (`https://www.youtube.com/@example`) も受け付ける
- youtube.com で新規ブロック → popup を開いたまま、自動的にリストが更新される

- [ ] **Step 3: コミット**

```powershell
git add popup.js
git commit -m "feat: add popup.js for blocklist management"
```

---

## Task 14: README を仕上げる

**Files:**
- Modify: `README.md`

- [ ] **Step 1: README を上書き**

```markdown
# YouTube Channel Blocker

YouTube のホーム / 動画ページサイドバーで、指定したチャンネルの動画を非表示にする Chrome 拡張機能 (Manifest V3)。
データはそのブラウザのローカル (`chrome.storage.local`) にのみ保存され、外部送信や同期は一切行わない。

## インストール手順 (デベロッパーモード)

1. Chrome で `chrome://extensions/` を開く。
2. 右上の「デベロッパーモード」を ON。
3. 「パッケージ化されていない拡張機能を読み込む」をクリック。
4. このリポジトリのルート (`youtube_not_channel/`) を選択。
5. ツールバーに赤いアイコンが出れば成功。

## 使い方

- youtube.com を開くと、動画サムネに hover したときに右上に × ボタンが出る。
- × を押すとそのチャンネルの動画カードが全部消える (ホームのおすすめ + 動画ページのサイドバー)。
- ツールバーの拡張アイコンをクリックすると、現在ブロック中のチャンネル一覧が出る。
- popup の入力欄から `@xxx` または `https://www.youtube.com/@xxx` を入れて手動追加もできる。
- popup の「削除」を押せばブロック解除。

## 仕様

- 対象範囲: ホームのおすすめ (`ytd-rich-item-renderer`) + 動画ページサイドバー (`ytd-compact-video-renderer`)。
- 検索結果や登録チャンネルページは対象外。
- チャンネル識別子はハンドル (`@xxx`)。ハンドルが無い古いチャンネルはブロック不可。
- データ保存先: `chrome.storage.local` (このブラウザのみ)。

## 開発

### 単体テストの実行

純粋ロジック (`lib/handle.js`) は Node 18+ の組み込み test runner で動く。

```powershell
node --test test/handle.test.js
```

### 手動テストチェックリスト

実装変更後 / YouTube の DOM 変更を疑ったときに走らせる。

- [ ] `chrome://extensions/` でリロードして読み込みエラーが出ない
- [ ] youtube.com トップを開いてホームのおすすめにブロックボタンが出る
- [ ] ブロックボタンを押すとそのチャンネルのカードが消える
- [ ] ページをリロードしても消えたまま
- [ ] 動画ページに遷移してサイドバーでも同じ動作をする
- [ ] popup を開くと現在のブロックリストが出る
- [ ] popup から削除すると YouTube タブの該当チャンネルがまた表示される
- [ ] popup で `@xxx` を手動追加できる
- [ ] popup で `https://www.youtube.com/@xxx` の URL 形式も受け付ける
- [ ] 空入力 / `@` で始まらない入力にはエラーが出る
- [ ] スクロールで読み込まれた新規カードもブロックされる
- [ ] ブラウザを完全終了して起動し直してもリストが残る

## ファイル構成

| ファイル | 役割 |
|---|---|
| `manifest.json` | Manifest V3 宣言 |
| `lib/handle.js` | ハンドル正規化 / URL からのハンドル抽出 (UMD) |
| `content.js` | youtube.com に注入される本体 (storage / detector / hider / observer / bootstrap) |
| `content.css` | ブロックボタンのスタイル |
| `popup.html` / `popup.css` / `popup.js` | ツールバーから開く管理 UI |
| `icons/` | プレースホルダの単色 PNG (16/48/128) |
| `test/handle.test.js` | `lib/handle.js` の単体テスト |

## 設計ドキュメント

`docs/superpowers/specs/2026-05-14-youtube-channel-blocker-design.md` 参照。
```

- [ ] **Step 2: コミット**

```powershell
git add README.md
git commit -m "docs: complete README with install, usage, dev, and manual test checklist"
```

---

## Task 15: 最終受け入れテスト

**Files:** (なし、手動テストのみ)

README の手動テストチェックリストを順番に全部実行し、各項目に ✓ を付ける。

- [ ] **Step 1: 拡張を一度削除して再インストール**

`chrome://extensions/` で本拡張の「削除」を押し、その後「パッケージ化されていない拡張機能を読み込む」で再度ルートを選択。エラー無く読み込めることを確認。

- [ ] **Step 2: README のチェックリストを全項目走らせる**

12 項目すべて成功することを目視確認。失敗した項目があれば、新しいタスクを起こして修正してからこの Task に戻る。

- [ ] **Step 3: 単体テストを最終実行**

```powershell
node --test test/handle.test.js
```

期待: 16 tests passed, 0 failed.

- [ ] **Step 4: git の状態をクリーンに**

```powershell
git status
```

期待: `nothing to commit, working tree clean`

- [ ] **Step 5: 最終コミット (もしあれば)**

最終確認過程で修正が入った場合のみ:

```powershell
git add -A
git commit -m "fix: address issues found during final acceptance test"
```
