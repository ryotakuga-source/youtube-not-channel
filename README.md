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
- popup 上部の「ミックスリストを非表示にする」トグルで、YouTube が自動生成するミックス (ラジオ/Mix) の一括非表示を切り替えられる (デフォルト ON)。

## 仕様

- 対象範囲: ホームのおすすめ (`ytd-rich-item-renderer`) + 動画ページサイドバー (`ytd-compact-video-renderer`)。
- 検索結果や登録チャンネルページは対象外。
- チャンネル識別子はハンドル (`@xxx`)。ハンドルが無い古いチャンネルはブロック不可。
- データ保存先: `chrome.storage.local` (このブラウザのみ)。
- ミックスリスト判定: 動画リンクのクエリパラメータ `list` が `RD` で始まるものをミックスと判定。
- ミックス非表示はチャンネル別ブロックとは独立した設定で、`chrome.storage.local.settings.hideMixes` に保存。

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
- [ ] popup を開くと「ミックスリストを非表示」トグルがあり、初期状態は ON
- [ ] トグル ON のとき、ホームと再生ページサイドバーのミックスカードが消える
- [ ] トグルを OFF にすると、ミックスカードが再表示される
- [ ] トグルを再度 ON にすると、また消える
- [ ] ページをリロードしてもトグルの設定が保持される
- [ ] ミックスカードにはブロックボタン (×) は表示されない
- [ ] 通常の動画カードはトグル ON/OFF に関係なく従来通り表示される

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

- §1-10: MVP (チャンネル別ブロック)
- §12: ミックスリスト非表示 (追加機能)
