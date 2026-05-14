# YouTube Channel Blocker — 設計ドキュメント

- 日付: 2026-05-14
- ステータス: 設計案 (ユーザーレビュー前)
- 対象ブラウザ: Google Chrome (Manifest V3)

## 1. 目的と背景

YouTube のホームのおすすめおよび動画ページのサイドバー (関連動画) に、
チャンネル登録はしているが「おすすめには出てきて欲しくない」チャンネルの
動画が混ざる。
YouTube 公式の「興味なし」「このチャンネルをおすすめに表示しない」は
学習が不安定で、しばらくするとまた出てくる。

そこで、ローカルのブラウザ拡張機能で「指定チャンネルの動画を DOM から削除する」
ホワイトリスト管理を行う。
データはそのブラウザのローカルにのみ保存し、同期や外部送信はしない。

## 2. スコープ

### in scope

- YouTube ホーム (`youtube.com/` および `youtube.com`) のおすすめ動画グリッド
- 動画再生ページ (`youtube.com/watch?v=...`) のサイドバーにある関連動画リスト
- 動画サムネ上に「このチャンネルをブロック」ボタンを差し込む UI
- 拡張機能アイコンをクリックして開くポップアップでの一覧管理 (追加/削除)
- `chrome.storage.local` での永続化
- 開いている YouTube タブへの即時反映 (popup での変更が即時に反映される)

### out of scope (今回はやらない)

- Shorts セクション、検索結果、登録チャンネルページ等
- YouTube 公式アプリ / モバイル
- 複数デバイス間の同期 (`chrome.storage.sync` ではなく `local` を使用)
- Chrome Web Store への公開
- アイコンの本格デザイン (16/48/128 のプレースホルダのみ用意)
- 自動テストフレームワークの導入 (手動テストチェックリストのみ)

## 3. 全体アーキテクチャ

Manifest V3 拡張。service worker は不要 (常駐処理が無いため宣言しない)。

```
youtube_not_channel/
├── manifest.json
├── content.js          youtube.com に注入されるメイン処理
├── content.css         ブロックボタンのスタイル
├── popup.html
├── popup.js
├── popup.css
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
└── README.md           手動テストチェックリスト含む
```

### 権限 (manifest.json)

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
      "js": ["content.js"],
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

`activeTab` や `tabs` は不要。

## 4. コンポーネント / モジュール分割

### 4.1 `content.js` の内部構造

1 ファイルだが、論理モジュールとして以下の責務に分ける。
IIFE で囲い、各モジュールは const オブジェクトでまとめる。

| モジュール | 責務 | 主要関数 |
|---|---|---|
| storage | `chrome.storage.local` のラッパ | `loadBlocklist()` / `addToBlocklist(channel)` / `removeFromBlocklist(handle)` / `onBlocklistChanged(cb)` |
| detector | 動画カードの発見と、カードからのチャンネル情報抽出 | `findVideoCards(root)` / `extractChannel(card)` |
| hider | 1 枚のカードに対する非表示処理とブロックボタン差し込み | `hideCard(card)` / `injectBlockButton(card, onClick)` |
| observer | MutationObserver による DOM 変化監視 | `start()` / `stop()` |
| bootstrap | 初期化シーケンス | `init()` |

### 4.2 `popup.js` の責務

- `chrome.storage.local` からブロックリストを読み一覧表示
- 各行に「削除」ボタン
- 下部のテキスト入力欄に `@hoge` または `https://www.youtube.com/@hoge` を入力 + 「追加」ボタン
- 入力のバリデーション (空 / `@` で始まらない場合はエラーメッセージ)

### 4.3 ファイル間の依存関係

```
manifest.json  ── matches して ──► content.js ──► chrome.storage.local
                                       ▲                  ▲
                                       │ onChanged        │
manifest.json  ── action から ───────► popup.html
                                       │
                                       └─► popup.js ─────►┘
```

## 5. データモデル

### 5.1 チャンネル識別子の選択

YouTube のチャンネル識別子は複数存在する。

- チャンネル ID (`UCxxxxxxxxxxxxxxxxxxxxxx`、24 文字、変更不可)
- ハンドル (`@hoge`、ユーザーが変更可能だがほぼ安定)
- 表示名 (重複可、変更可)

本拡張のキーは **ハンドル (`@xxx`)** を主とする。
理由:

- 動画カードの `a[href]` に `/@hoge` 形式で必ず入っており、抽出コストが低い
- チャンネル ID は動画カードからは直接取れず、チャンネルページに遷移しないと拾いにくい
- ハンドル変更はまれで、変わったときは popup から手動で入れ直せばよい

ハンドルが取れない古い形式のチャンネルが残っていた場合は、
そのカードはブロック対象外とする (false negative を許容、false positive を避ける)。

### 5.2 保存形式 (`chrome.storage.local`)

```json
{
  "blocklist": [
    {
      "handle": "@example1",
      "displayName": "Example チャンネル 1",
      "addedAt": 1715000000000
    }
  ]
}
```

- `handle`: 必ず先頭に `@` を含む小文字正規化済み文字列。プライマリキー
- `displayName`: 一覧表示用。実際の判定には使わない
- `addedAt`: `Date.now()`。popup の並び替えに使う

## 6. データフロー

### 6.1 初期化

```
youtube.com ロード
  │
  ▼
content.js: bootstrap.init()
  │
  ├─ storage.loadBlocklist() ─► Set<handle>
  │
  ├─ findVideoCards(document) ─► すべての既存カードを処理
  │     │
  │     ▼
  │   for each card:
  │     ch = extractChannel(card)
  │     if ch == null         → 何もしない (DOM 変化を疑う)
  │     else if ch in blocked → hideCard(card)
  │     else                  → injectBlockButton(card, onBlock)
  │
  └─ observer.start()
        │
        ▼
      DOM 変化 → 追加された card に同じ処理
```

### 6.2 ブロック追加 (動画カード上のボタンから)

```
ユーザーがカード上の「ブロック」ボタンを押す
  │
  ▼
onBlock(channel) ── 確認ダイアログ (任意。最初は出さない方針)
  │
  ▼
storage.addToBlocklist(channel)
  │
  ▼
chrome.storage.onChanged が発火
  │
  ▼
すべての content.js (各 YouTube タブ) で onBlocklistChanged が呼ばれる
  │
  ▼
全カードを再スキャン → 該当ハンドルを hideCard
```

### 6.3 popup からの追加 / 削除

```
popup でユーザーが「追加」を押す
  │
  ├─ 入力正規化 (URL なら handle 部分を抽出、小文字化)
  ├─ 妥当性チェック (@で始まる / 空でない)
  │     失敗 → エラーメッセージ表示。storage は触らない
  │
  ▼
storage.addToBlocklist({ handle, displayName: handle, addedAt: Date.now() })
  │
  ▼
storage.onChanged 経由で各 YouTube タブの content.js が再スキャン
  │
  ▼
popup 自身も自前で再描画 (onChanged を popup でも購読)
```

削除も同じ経路。

## 7. DOM 検出の詳細

### 7.1 対象セレクタ

YouTube の DOM は変更されることがあるので、複数セレクタを OR でカバーする。
ただしスコープ外 (検索結果、登録チャンネルページ等) は意図的にセレクタから外す。

- ホームのおすすめ: `ytd-rich-item-renderer`
- サイドバーの関連動画: `ytd-compact-video-renderer`

```js
const VIDEO_CARD_SELECTORS = [
  'ytd-rich-item-renderer',
  'ytd-compact-video-renderer'
].join(',');
```

### 7.2 チャンネル抽出

各カード内で、チャンネルへのリンクを以下の優先順で探す。

1. `a[href^="/@"]` のうち、テキストがチャンネル名のもの
2. `ytd-channel-name a[href]` の href

href から正規表現 `^/(@[^/?#]+)` で handle を抽出。
取れなければ `null` を返す (= ブロック判定をスキップ)。

### 7.3 非表示処理

- カード要素そのものに `style.display = 'none'` を付ける
  - `remove()` だと YouTube 側の仮想 DOM が再生成するときに復活する可能性がある
  - `display: none` なら YouTube の React に怒られず、レイアウト的にも詰まる
- 二重処理防止に `data-ync-hidden="1"` 属性を立てる

### 7.4 ブロックボタンの差し込み

- カード右上に、半透明の小さい円形ボタンを CSS で重ねて配置
- カードに hover したときだけ visible
- クリック時はイベントの伝播を止める (動画再生に遷移させない)
- 二重差し込み防止に `data-ync-button="1"` 属性を立てる

## 8. エラーハンドリング

外側の境界 (YouTube DOM / chrome.storage API) を疑い、内部ロジックは信頼する。

| 事象 | 対応 |
|---|---|
| `extractChannel(card)` が null を返す (DOM 構造変化) | カードはそのまま放置 (誤って消さない) |
| `chrome.storage.local` の読み取り失敗 | エラーログのみ、blocklist は空として扱う。動画は全表示 (リストを壊すより良い) |
| `chrome.storage.local` の書き込み失敗 | popup でエラーメッセージ表示。UI は元に戻す |
| popup の手動追加で入力が不正 | popup 内にエラーメッセージ表示、storage には書かない |
| すでに `data-ync-hidden` が付いている | スキップ (idempotent) |
| YouTube の DOM 構造が変わってセレクタが空振り | findVideoCards は空配列を返し、何も起きない (= 安全側) |

## 9. テスト戦略

### 9.1 手動テストチェックリスト (README に記載)

- [ ] `chrome://extensions/` でデベロッパーモード読み込みできる
- [ ] youtube.com トップを開いてホームのおすすめにブロックボタンが出る
- [ ] ブロックボタンを押すとそのチャンネルのカードが消える
- [ ] ページをリロードしても消えたまま
- [ ] 動画ページに遷移してサイドバーでも同じ動作をする
- [ ] popup を開くと現在のブロックリストが出る
- [ ] popup から削除すると YouTube タブの該当チャンネルがまた表示される
- [ ] popup で `@xxx` を手動追加できる
- [ ] popup で `https://www.youtube.com/@xxx` の URL も受け付ける
- [ ] 空入力 / `@` で始まらない入力にはエラーが出る
- [ ] スクロールで読み込まれた新規カードもブロックされる
- [ ] ブラウザを完全終了して起動し直してもリストが残る

### 9.2 単体テスト (オプション、書ければ書く)

storage モジュールの追加/削除/正規化と、入力 URL からの handle 抽出は副作用なしのピュアロジックなので、`node:test` で `utils.test.js` を書ける。
ただし MVP では必須ではない。

## 10. 既知のリスク / トレードオフ

- **YouTube DOM 変更耐性**: YouTube は定期的に内部 DOM を変える。
  セレクタは複数 OR で書くが、それでも将来壊れることはある。
  「壊れたら気付いて直す」運用とする。
- **`display: none` vs `remove()`**: 削除より非表示の方が YouTube の React に
  踏まれにくいが、DOM 上は残るので CPU と検索性能はわずかに劣化する。
  個人利用なので問題視しない。
- **ハンドルが無いチャンネル**: 旧来のチャンネルではハンドルが無く、
  カードからは ID 取得できないため、そのカードはブロックできない。
  許容する (popup から ID を直接ブロックする UI は将来検討)。

## 11. 未決事項

MVP (§1-10) に関してはなし。
追加機能 §12 は MVP 実装完了後に着手する。

## 12. ミックスリスト非表示 (機能追加、2026-05-14)

### 12.1 目的

YouTube が自動生成する「ミックスリスト」(別名 Mix / Radio) はおすすめに頻繁に混ざる。
これを popup のトグルで一括非表示にする。
チャンネル単位のブロック (§4-7) とは独立した別軸の設定として共存。

### 12.2 スコープ

#### in scope

- 自動生成ミックス (YouTube が生成する Mix 系プレイリストカード) の非表示
- ホームのおすすめ + 動画ページサイドバー (既存スコープと同じ)
- popup の ON/OFF トグル
- デフォルト ON (= 非表示)

#### out of scope

- ユーザーが手動で作成したプレイリスト
- 検索結果ページのミックス
- 「あとで見る」「マイミックス」などの非自動生成系コレクション

### 12.3 ミックス判定ロジック

YouTube のミックスは、動画リンクのクエリパラメータ `list` の値が `RD` で始まる
という共通点を持つ。

| プレフィックス | 種類 |
|---|---|
| `RDMM` | Music Mix (アーティスト系) |
| `RDQM` | Personalized Mix (個人化ミックス) |
| `RDEM` | Easy Mix |
| `RD<videoId>` | 単一動画起点のミックス |
| `PL...` / `LL...` / `WL` 等 | 通常プレイリスト・あとで見る (非ミックス、判定対象外) |

これを利用し、ピュア関数 `isMixUrl(href)` を `lib/handle.js` に追加する。

- href から URL を組み立てて `searchParams.get('list')` を取得
- 値が空でなく `RD` で始まれば `true`
- それ以外 (取得失敗、空、`PL` 等) は `false`

カード単位の判定 `detector.isMixCard(card)` は、カード内の `a[href]` を走査し、
1 つでも `isMixUrl(href) === true` のリンクがあれば mix カードと判定する。

### 12.4 ストレージスキーマ拡張

`chrome.storage.local` に `settings` キーを追加。

```json
{
  "blocklist": [ ... ],
  "settings": {
    "hideMixes": true
  }
}
```

- `settings` キーが存在しない場合は `{ hideMixes: true }` をデフォルトとして扱う
- `settings.hideMixes` が真偽値以外の場合も `true` にフォールバック
- 将来別設定を増やすことを想定し、フラットなトップレベル `hideMixes` ではなく
  `settings` ネストにする

### 12.5 popup UI

popup ヘッダーの直下、チャンネル追加欄の上に独立した「設定」セクションを追加。

```
┌───────────────────────────┐
│ ブロック中のチャンネル        │  ← ヘッダー (既存)
├───────────────────────────┤
│ [✓] ミックスリストを非表示    │  ← 新規
├───────────────────────────┤
│ [@hoge ... ] [追加]         │  ← 既存
│ (チャンネル一覧)              │
└───────────────────────────┘
```

- `<input type="checkbox">` + ラベル
- ID 例: `ync-hide-mixes`
- 切替時、即座に `chrome.storage.local.set({ settings: { hideMixes: <bool> } })` を呼ぶ
- 起動時に現在の設定を読んで checkbox の `checked` を反映
- `storage.onChanged` で他コンテキスト (= 他タブの popup) の変更も拾う

### 12.6 既存モジュールへの影響

| モジュール | 変更内容 |
|---|---|
| `lib/handle.js` | `isMixUrl(href)` を追加 (export, UMD で公開) |
| `content.js: storage` | `loadSettings()` / `saveSettings(s)` / `onSettingsChanged(cb)` を追加 (blocklist と並列) |
| `content.js: detector` | `isMixCard(card)` を追加 |
| `content.js: bootstrap` | `settings` を state に持ち、init() で読み込み、`onSettingsChanged` を購読。`processRoot` / `rescanAll` でミックス判定を組み込む |

### 12.7 処理フロー (追加分)

`processRoot` の更新版:

```
for each card:
  channel = extractChannel(card)
  isMix = detector.isMixCard(card)

  if isMix && bootstrap.settings.hideMixes:
    hideCard(card)
    continue                     // ブロックボタンは付けない

  if channel == null:
    continue                     // 既存挙動

  if channel in blocked:
    hideCard(card)
  else:
    injectBlockButton(card, channel, onBlockClicked)
```

`rescanAll` も同様にミックス判定を最初に行う。
ミックスかつ `hideMixes=true` ならカードを隠す。`hideMixes=false` に切り替わったら
ミックスカードは `unhideCard` する (ブロックリストに該当しない限り)。

### 12.8 エラーハンドリング

| 事象 | 対応 |
|---|---|
| `settings` キーが無い | デフォルト `{ hideMixes: true }` を使う |
| `settings.hideMixes` が真偽値以外 | `true` にフォールバック |
| `isMixUrl` の URL parse 失敗 | `false` を返す (= 安全側、通常カード扱い) |
| カード内に `a[href]` が無い | 非ミックスとして扱う |

### 12.9 テスト

#### 単体テスト (node:test)

`isMixUrl` は副作用なしのピュア関数なので `test/handle.test.js` に追加:

- `isMixUrl('https://www.youtube.com/watch?v=abc&list=RDMM123')` → `true`
- `isMixUrl('https://www.youtube.com/watch?v=abc&list=PLxyz')` → `false`
- `isMixUrl('/watch?v=abc&list=RD123')` → `true` (パス形式)
- `isMixUrl('https://www.youtube.com/watch?v=abc')` → `false` (list 無し)
- `isMixUrl(null) / isMixUrl('')` → `false`

#### 手動テスト (README 追記)

- [ ] popup を開くと「ミックスリストを非表示」トグルがあり、初期状態は ON
- [ ] トグル ON のとき、ホームと再生ページのミックスカードが消える
- [ ] トグルを OFF にすると、ミックスカードが再表示される
- [ ] トグルを再度 ON にすると、また消える
- [ ] ページをリロードしてもトグルの設定が保持される
- [ ] ミックスカードにはブロックボタン (×) は表示されない
- [ ] 通常の動画カードはトグル ON/OFF に関係なく従来通り表示される

## 13. 動画単位「興味なし」ボタン (機能追加、2026-05-14)

### 13.1 目的

チャンネル単位のブロック (§4-7) ほど厳しくはないが「この動画は見たくない」というケースが多い。
YouTube 公式の「…」→「興味なし」は手数が多くて使う気が起きないので、
カード左上にワンクリックボタンを追加し、公式の「興味なし」を内部的に発火させる。

YouTube の推薦アルゴリズムに「興味なし」のシグナルを送ることで類似コンテンツの出現も
中長期的に減らせる、というのが「ローカル非表示」案ではなく公式発火を採用した理由。

### 13.2 スコープ

#### in scope

- ホームのおすすめおよび動画ページサイドバーの動画カード (= 既存スコープと同じ)
- カード左上に「興味なし」ボタンを差し込む
- ボタンクリックで YouTube 公式の「興味なし」操作を自動実行
- ミックスカード / ブロック済みチャンネルカードにはボタンを出さない (既に hide されるため意味なし)

#### out of scope

- ローカル非表示フォールバック
- 「興味なし」結果の永続記録 (YouTube 側のアカウントが保持する)
- popup での個別動画ブラックリスト管理 UI
- 「興味なし」のキャンセル/取り消し操作

### 13.3 UI

- 位置: カード左上 (`top: 6px; left: 6px;`) — 既存ブロックボタン (右上) と被らない
- 形状・サイズ: 既存ブロックボタンと同じ円形 (28×28、半透明黒背景)
- アイコン: Unicode 記号「⊘」(U+2298, circled division slash) を `textContent` に入れる
- `title` 属性: "この動画を興味なしにする"
- 表示条件: カードに hover した時のみ visible (既存ブロックボタンと同じ流儀)
- hover 時の色: 灰色 (`rgba(120, 120, 120, 0.95)`)
- CSS クラス: `.ync-notinterested-btn`
- 二重差し込み防止属性: `data-ync-ni-button="1"`

### 13.4 動作フロー

```
ユーザーがボタンをクリック
  │
  ▼
notInterested.trigger(card)
  │
  ├─ card.getAttribute('data-ync-ni-busy') === '1' ?
  │     → yes: 何もせず終了 (連打ガード)
  │     → no: setAttribute('data-ync-ni-busy', '1') してから続行
  │
  ├─ findMenuButton(card)
  │     │
  │     ├─ 見つかった → click()
  │     └─ 見つからない → console.warn + finally で busy 解除
  │
  ├─ waitForMenu(timeoutMs=1000)
  │     │
  │     ├─ メニュー要素が出現 → 続行
  │     └─ タイムアウト → console.warn + finally で busy 解除
  │
  ├─ findNotInterestedItem(menuRoot)
  │     │
  │     ├─ 「興味なし」/「Not interested」項目を発見 → click()
  │     └─ 見つからない → ESC キーでメニューを閉じて console.warn
  │
  └─ finally: busy 解除 (= removeAttribute('data-ync-ni-busy'))
        (以降は YouTube がカードを消す/置換する)
```

### 13.5 YouTube DOM への依存

YouTube は内部 DOM を変更することがあるので、複数のセレクタを OR で試す方針。

#### カード内「…」ボタンの候補セレクタ

優先順:
1. `ytd-menu-renderer yt-icon-button#button` (現行の最も典型的な形)
2. `ytd-menu-renderer button` (上記でだめなときの汎用フォールバック)
3. `button[aria-label="アクション メニュー"]` / `button[aria-label="Action menu"]` (言語別)

最初にマッチした 1 つを使う。

#### ポップアップメニューの待機

「…」ボタンを click すると、メニューは body 直下の `ytd-popup-container` に
非同期で生成される。50ms 間隔で `document.querySelector('tp-yt-iron-dropdown ytd-menu-popup-renderer')`
を polling し、見つかった時点で次に進む。
最大 1000ms (20 回) で諦める。

#### メニュー項目の候補セレクタとテキスト判定

メニュー内の各項目は `ytd-menu-service-item-renderer` または
`yt-list-item-view-model` (新 UI)。

各項目から:
- `yt-formatted-string` の `textContent`
- もしくはルート要素の `aria-label`

を取り出して、以下のいずれかを含むか判定:
- "興味なし" (日本語)
- "Not interested" (英語)

最初にマッチした項目を click。

### 13.6 既存モジュールへの影響

| モジュール | 変更内容 |
|---|---|
| `content.js: notInterested` | 新規モジュール (`findMenuButton`, `waitForMenu`, `findNotInterestedItem`, `trigger`) |
| `content.js: hider` | `injectNotInterestedButton(card, onClick)` を追加 |
| `content.js: bootstrap` | `processRoot` / `rescanAll` の「ブロックされていない通常カード」分岐で `injectNotInterestedButton` も呼ぶ |
| `content.css` | `.ync-notinterested-btn` のスタイル追加。既存 `.ync-block-btn` と共通プロパティをセレクタ列挙で DRY 化 |
| `README.md` | 使い方 + 手動チェックリストに追記 |

`lib/handle.js`、`manifest.json`、popup.* には変更なし。

### 13.7 エラーハンドリング

| 事象 | 対応 |
|---|---|
| 「…」ボタンが見つからない | `console.warn('[YNC] menu button not found')`、何もしない |
| メニューが 1000ms 以内に出現しない | `console.warn('[YNC] menu did not open in time')` |
| 「興味なし」項目が見つからない | メニューを閉じるため body に `Escape` の KeyboardEvent を dispatch、`console.warn('[YNC] not-interested item not found')` |
| ボタンクリック時の例外 | try/catch で握り潰し、`console.error` |

ローカルフォールバックは行わない (= YouTube が DOM 変更した場合は壊れたまま、ユーザーが気づいた時点で修正)。

### 13.8 テスト

#### 単体テスト

DOM 操作中心で副作用が不可避なため、ピュア関数として切り出せるものがない。
自動テストは追加しない。

#### 手動テストチェックリスト (README 追記)

- [ ] 通常の動画カードに hover すると、左上に ⊘ ボタンが出る
- [ ] ⊘ ボタンを押すとそのカードが消える (YouTube の「興味なし」結果)
- [ ] Console にエラーが出ない (警告のみは許容)
- [ ] ミックスカード (hideMixes ON 時) には ⊘ ボタンが出ない (そもそも hide されているため)
- [ ] チャンネル別ブロック済みカードには ⊘ ボタンが出ない (同上)
- [ ] ⊘ ボタンを押した直後、押下処理が完了する前に同じカードを連打しても複数回発火しない (idempotent)

### 13.9 既知のリスク

- **YouTube DOM 変更**: メニューの実装は YouTube 内部で時折変わる。
  特に「…」ボタンやメニュー項目のテキストが変わると壊れる。
  「壊れたら気付いて直す」運用は §10 と一貫。
- **言語依存**: 「興味なし」のテキスト判定は日英のみ対応。
  他言語の YouTube UI では効かない。優先度低 (個人利用)。
- **連打時の挙動**: メニューが開く前に再クリックすると複数回メニューを開く可能性。
  ガード属性 `data-ync-ni-busy` を立てて trigger 中は無視する設計で防ぐ。
