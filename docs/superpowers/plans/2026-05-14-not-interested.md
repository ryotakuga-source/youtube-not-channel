# Per-Video Not-Interested Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** YouTube 動画カードの左上に「興味なし」ワンクリックボタンを追加する。クリックすると YouTube 公式の「…」→「興味なし」をプログラム的に発火させる。

**Architecture:** `content.js` に新規モジュール `notInterested` を追加し、「…」ボタンの発見、メニューの出現待ち (polling)、「興味なし」項目の発見をひとまとめにする。`hider.injectNotInterestedButton(card, onClick)` を追加して左上に円形ボタンを差し込み、`bootstrap.processRoot` / `rescanAll` の「通常カード」分岐から呼ぶ。CSS は既存ブロックボタンと共通プロパティを DRY 化しつつ位置と hover 色だけ差し替える。

**Tech Stack:** 素の JS、Chrome MV3 content script、CSS、DOM MutationObserver / setTimeout polling

**Spec:** [`docs/superpowers/specs/2026-05-14-youtube-channel-blocker-design.md`](../specs/2026-05-14-youtube-channel-blocker-design.md) §13

---

## ファイル構造の変更点

| ファイル | 変更内容 | 規模 |
|---|---|---|
| `content.js` | 新規モジュール `notInterested` (4 関数)、`hider.injectNotInterestedButton`、`bootstrap.processRoot` / `rescanAll` の更新 | +約 90 行 |
| `content.css` | `.ync-notinterested-btn` のスタイル追加、既存 `.ync-block-btn` と共通部分を DRY 化 | 微増 |
| `README.md` | 使い方 + 手動チェックリスト追記 | +8 行 |

`lib/handle.js`、`manifest.json`、`popup.*` は変更なし。

---

## Task 1: `notInterested` モジュールを `content.js` に追加

**Files:**
- Modify: `content.js`

**spec §13.4 / §13.5 / §13.7 / §13.9** の通り、DOM 探索と非同期メニュー待機を行う独立モジュールを足す。
このタスクではモジュール本体だけ追加して、まだ呼び出し側 (hider/bootstrap) は変更しない。

- [ ] **Step 1: `content.js` の `hider` モジュールの **下**、`observer` モジュールの **上** に `notInterested` を追加**

挿入位置: ファイル中盤、`// ----- observer モジュール -----` 行の直前。

```javascript
  // ----- notInterested モジュール -----
  const MENU_BUTTON_SELECTORS = [
    'ytd-menu-renderer yt-icon-button#button',
    'ytd-menu-renderer button',
    'button[aria-label="アクション メニュー"]',
    'button[aria-label="Action menu"]'
  ];

  const MENU_POPUP_SELECTOR = 'tp-yt-iron-dropdown ytd-menu-popup-renderer';

  const MENU_ITEM_SELECTORS = [
    'ytd-menu-service-item-renderer',
    'yt-list-item-view-model'
  ].join(',');

  const NOT_INTERESTED_LABELS = ['興味なし', 'Not interested'];

  const NI_BUSY_ATTR = 'data-ync-ni-busy';

  const notInterested = {
    findMenuButton(card) {
      for (const sel of MENU_BUTTON_SELECTORS) {
        const el = card.querySelector(sel);
        if (el) return el;
      }
      return null;
    },

    waitForMenu(timeoutMs) {
      const intervalMs = 50;
      const maxAttempts = Math.ceil(timeoutMs / intervalMs);
      return new Promise((resolve) => {
        let attempts = 0;
        const tick = () => {
          const popup = document.querySelector(MENU_POPUP_SELECTOR);
          // popup が DOM 上に存在し、かつ visible (aria-hidden が無い / display 等) であることを確認
          if (popup && popup.offsetParent !== null) {
            resolve(popup);
            return;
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

    findNotInterestedItem(menuRoot) {
      const items = menuRoot.querySelectorAll(MENU_ITEM_SELECTORS);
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
```

- [ ] **Step 2: 構文チェック**

```powershell
node --check content.js
```

期待: エラーなし。

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "feat: add notInterested module for firing YouTube native not-interested action"
```

---

## Task 2: `hider.injectNotInterestedButton` を追加

**Files:**
- Modify: `content.js`

- [ ] **Step 1: `hider` モジュール内、`injectBlockButton` の **下** に新メソッドを追加**

`hider` オブジェクトの末尾、`injectBlockButton(card, channel, onClick) { ... }` の閉じ `}` の **後にカンマを足し**、続けて以下を追加:

```javascript
    injectNotInterestedButton(card, onClick) {
      if (card.getAttribute('data-ync-ni-button') === '1') return;
      card.setAttribute('data-ync-ni-button', '1');

      const btn = document.createElement('button');
      btn.className = 'ync-notinterested-btn';
      btn.type = 'button';
      btn.title = 'この動画を興味なしにする';
      btn.textContent = '⊘'; // ⊘
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick();
      });
      card.appendChild(btn);
    }
```

注: `injectBlockButton` の末尾は `}` で終わっているはず。その後にカンマを置いて新メソッドを追加するだけ。
最終的に `hider` オブジェクトは `hideCard, unhideCard, injectBlockButton, injectNotInterestedButton` の 4 メソッドになる。

- [ ] **Step 2: 構文チェック**

```powershell
node --check content.js
```

- [ ] **Step 3: コミット**

```powershell
git add content.js
git commit -m "feat: add hider.injectNotInterestedButton to overlay top-left button"
```

---

## Task 3: `bootstrap.processRoot` / `rescanAll` で「興味なし」ボタンも差し込む

**Files:**
- Modify: `content.js`

spec §13.2: 「通常カード」(= ミックスでなく、ブロックリストにも該当しない) にのみ ⊘ ボタンを付ける。

- [ ] **Step 1: `bootstrap.processRoot` の `else` ブロックを更新**

`bootstrap.processRoot` の現状 (ミックス判定通過後の通常処理部分):

```javascript
        const ch = detector.extractChannel(card);
        if (!ch) continue;
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          // data-ync-button が既に付いていれば injectBlockButton は何もしない (idempotent)
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
        }
```

を以下に書き換え (else ブロック内に 1 行追加):

```javascript
        const ch = detector.extractChannel(card);
        if (!ch) continue;
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          // data-ync-button が既に付いていれば injectBlockButton は何もしない (idempotent)
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
          hider.injectNotInterestedButton(card, () => notInterested.trigger(card));
        }
```

- [ ] **Step 2: `bootstrap.rescanAll` の最後の `else` ブロックを更新**

`bootstrap.rescanAll` の現状の末尾近く:

```javascript
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          hider.unhideCard(card);
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
        }
```

を以下に書き換え (1 行追加):

```javascript
        if (bootstrap.blockedHandles.has(ch.handle)) {
          hider.hideCard(card);
        } else {
          hider.unhideCard(card);
          hider.injectBlockButton(card, ch, bootstrap.onBlockClicked);
          hider.injectNotInterestedButton(card, () => notInterested.trigger(card));
        }
```

- [ ] **Step 3: 構文チェック**

```powershell
node --check content.js
```

- [ ] **Step 4: コミット**

```powershell
git add content.js
git commit -m "feat: wire not-interested button into bootstrap processRoot and rescanAll"
```

---

## Task 4: `content.css` にスタイル追加 + 共通プロパティを DRY 化

**Files:**
- Modify: `content.css`

- [ ] **Step 1: `content.css` 全体を以下に置き換え**

既存のスタイルから:
- `.ync-block-btn` の宣言を `.ync-block-btn, .ync-notinterested-btn` の共通宣言に括る
- 位置・hover 色は個別宣言に分ける
- 「興味なし」用のセレクタを既存ホバー宣言にも追加

具体的には `content.css` 全体を以下に書き換える:

```css
/* YouTube Channel Blocker content script styles */

/* 動画カードを relative にして、ボタンを absolute で重ねられるようにする */
ytd-rich-item-renderer,
ytd-compact-video-renderer {
  position: relative;
}

/* ブロックボタン & 興味なしボタン 共通スタイル */
.ync-block-btn,
.ync-notinterested-btn {
  position: absolute;
  top: 6px;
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

/* ブロックボタン: 右上 */
.ync-block-btn {
  right: 6px;
}

/* 興味なしボタン: 左上 */
.ync-notinterested-btn {
  left: 6px;
}

/* hover 時 / フォーカス時に可視化 */
ytd-rich-item-renderer:hover .ync-block-btn,
ytd-rich-item-renderer:hover .ync-notinterested-btn,
ytd-compact-video-renderer:hover .ync-block-btn,
ytd-compact-video-renderer:hover .ync-notinterested-btn,
.ync-block-btn:focus,
.ync-notinterested-btn:focus {
  opacity: 1;
}

.ync-block-btn:hover {
  background-color: rgba(204, 0, 0, 0.95);
}

.ync-notinterested-btn:hover {
  background-color: rgba(120, 120, 120, 0.95);
}
```

- [ ] **Step 2: コミット**

```powershell
git add content.css
git commit -m "feat: add not-interested button style and DRY shared button properties"
```

---

## Task 5: `README.md` に追記

**Files:**
- Modify: `README.md`

- [ ] **Step 1: 「使い方」セクションに追記**

`## 使い方` セクションの最後の項目 (`- popup 上部の「ミックスリストを非表示にする」トグル...`) の **下に** 追加:

```markdown
- 動画サムネに hover すると左上に ⊘ ボタンも出る。これを押すと YouTube 公式の「興味なし」が自動でクリックされ、その動画が消える (推薦アルゴリズムにも学習シグナルが送られる)。
```

- [ ] **Step 2: 「仕様」セクションに 1 項目追記**

`## 仕様` セクションの最後の項目 (`- ミックス非表示はチャンネル別ブロックとは...`) の **下に** 追加:

```markdown
- 「興味なし」ボタンはミックスカード / ブロック済みチャンネルカードには表示されない (既に hide されているため不要)。
```

- [ ] **Step 3: 「手動テストチェックリスト」に追記**

`### 手動テストチェックリスト` セクションの最後の項目 (`- [ ] 通常の動画カードはトグル ON/OFF に関係なく従来通り表示される`) の **下に** 追加:

```markdown
- [ ] 通常の動画カードに hover すると、左上に ⊘ ボタンが出る
- [ ] ⊘ ボタンを押すとそのカードが消える (YouTube の「興味なし」結果)
- [ ] DevTools の Console に致命的エラーが出ない (警告のみは許容)
- [ ] ミックスカード / ブロック済みカードには ⊘ ボタンが出ない
```

- [ ] **Step 4: 「設計ドキュメント」セクションを置き換え**

ファイル末尾の `## 設計ドキュメント` セクション全体を以下に置き換え:

```markdown
## 設計ドキュメント

`docs/superpowers/specs/2026-05-14-youtube-channel-blocker-design.md` 参照。

- §1-10: MVP (チャンネル別ブロック)
- §12: ミックスリスト非表示 (追加機能)
- §13: 動画単位「興味なし」ボタン (追加機能)
```

- [ ] **Step 5: コミット**

```powershell
git add README.md
git commit -m "docs: document per-video not-interested button in README"
```

---

## Task 6: ユーザー手動受け入れテスト

**Files:** なし (Chrome での手動確認のみ)

- [ ] **Step 1: 拡張をリロード**

`chrome://extensions/` で本拡張のリロードアイコンを押す。

- [ ] **Step 2: 通常カードに左上ボタンが出るか確認**

youtube.com のホームを開く。通常の動画カード (= ミックスでなく、ブロックリストに該当しない) に hover すると左上に ⊘ ボタンが現れる。同時に右上には既存の × ボタンも出る。

- [ ] **Step 3: ⊘ ボタンが効くか確認**

⊘ を押す → そのカードが消える (= YouTube が「興味なし」を受け取って消した結果)。
ページをリロードしても、推薦から外れていれば再度表示されにくくなっている。

- [ ] **Step 4: Console を確認**

DevTools の Console にエラーが出ていないか確認。`[YNC] menu button not found` 等の警告が出ている場合、それは特定のカード形態 (例: 広告カード、特殊なレイアウト) で「…」が無い可能性があり、致命的ではない。

- [ ] **Step 5: ミックス / ブロック済みカードに ⊘ が出ないことを確認**

- ミックスリストカード → 既に消えているので ⊘ も見えない (正常)
- popup でブロック中のチャンネルがあれば、そのカードは消えているので ⊘ も無い (正常)
- 試しに popup でブロックを 1 つ削除して再表示させると、× と ⊘ の両方が hover で出ること

- [ ] **Step 6: 連打耐性**

⊘ ボタンを連続クリックしても複数回メニューが開かない (連打ガード `data-ync-ni-busy` が効いている) ことを確認。

- [ ] **Step 7: 自動テスト最終確認**

```powershell
node --test test/handle.test.js
```

期待: tests 25 / pass 25 / fail 0 (このタスクで新規追加は無い)

- [ ] **Step 8: git の状態確認**

```powershell
git status
```

期待: clean
