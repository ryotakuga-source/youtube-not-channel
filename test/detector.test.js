// test/detector.test.js
// jsdom で YouTube 風 DOM を作り、detector / notInterested の検出をテストする。

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const handle = require('../lib/handle.js');
const detector = require('../lib/detector.js');
const notInterestedLib = require('../lib/not-interested.js');

// --------- ヘルパー ---------
function createDOM(html) {
  const dom = new JSDOM(`<!DOCTYPE html><body>${html}</body>`);
  return dom.window.document;
}

// ========================================
// detector テスト
// ========================================

// ----- findVideoCards -----
test('detector.findVideoCards: ytd-rich-item-renderer を検出する', () => {
  const doc = createDOM('<ytd-rich-item-renderer></ytd-rich-item-renderer>');
  const cards = detector.findVideoCards(doc);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].tagName.toLowerCase(), 'ytd-rich-item-renderer');
});

test('detector.findVideoCards: ytd-compact-video-renderer を検出する', () => {
  const doc = createDOM('<ytd-compact-video-renderer></ytd-compact-video-renderer>');
  const cards = detector.findVideoCards(doc);
  assert.equal(cards.length, 1);
});

test('detector.findVideoCards: yt-lockup-view-model を検出する', () => {
  const doc = createDOM('<yt-lockup-view-model></yt-lockup-view-model>');
  const cards = detector.findVideoCards(doc);
  assert.equal(cards.length, 1);
});

test('detector.findVideoCards: 混在する複数カードを全て検出する', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer></ytd-rich-item-renderer>
    <ytd-compact-video-renderer></ytd-compact-video-renderer>
    <yt-lockup-view-model></yt-lockup-view-model>
  `);
  const cards = detector.findVideoCards(doc);
  assert.equal(cards.length, 3);
});

test('detector.findVideoCards: 無関係な要素は検出しない', () => {
  const doc = createDOM('<div><span>test</span></div>');
  const cards = detector.findVideoCards(doc);
  assert.equal(cards.length, 0);
});

// ----- extractChannel (ホーム: ytd-rich-item-renderer) -----
test('detector.extractChannel: /@xxx リンクからハンドルを抽出する (ホーム)', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <a href="/@TestChannel">テストチャンネル</a>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  const ch = detector.extractChannel(card, handle);
  assert.ok(ch);
  assert.equal(ch.handle, '@testchannel');
  assert.equal(ch.displayName, 'テストチャンネル');
});

// ----- extractChannel (サイドバー: ytd-compact-video-renderer) -----
test('detector.extractChannel: ytd-channel-name 経由でフォールバック (サイドバー)', () => {
  const doc = createDOM(`
    <ytd-compact-video-renderer>
      <ytd-channel-name>
        <a href="/@SidebarCh">サイドバーCh</a>
      </ytd-channel-name>
    </ytd-compact-video-renderer>
  `);
  const card = doc.querySelector('ytd-compact-video-renderer');
  const ch = detector.extractChannel(card, handle);
  assert.ok(ch);
  assert.equal(ch.handle, '@sidebarch');
  assert.equal(ch.displayName, 'サイドバーCh');
});

// ----- extractChannel (新 UI: yt-lockup-view-model) -----
test('detector.extractChannel: /channel/UC リンクから擬似ハンドルを抽出する (新 UI)', () => {
  const doc = createDOM(`
    <yt-lockup-view-model>
      <a href="/channel/UCabcdefghijklmnopqrstuv">チャンネル名</a>
    </yt-lockup-view-model>
  `);
  const card = doc.querySelector('yt-lockup-view-model');
  const ch = detector.extractChannel(card, handle);
  assert.ok(ch);
  assert.equal(ch.handle, 'channel:UCabcdefghijklmnopqrstuv');
  assert.equal(ch.displayName, 'チャンネル名');
});

test('detector.extractChannel: リンクが無いカードでは null を返す', () => {
  const doc = createDOM(`
    <yt-lockup-view-model>
      <span>テキストのみ</span>
    </yt-lockup-view-model>
  `);
  const card = doc.querySelector('yt-lockup-view-model');
  const ch = detector.extractChannel(card, handle);
  assert.equal(ch, null);
});

test('detector.extractChannel: /@xxx を ytd-channel-name より優先する', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <a href="/@preferred">優先チャンネル</a>
      <ytd-channel-name>
        <a href="/@fallback">フォールバック</a>
      </ytd-channel-name>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  const ch = detector.extractChannel(card, handle);
  assert.equal(ch.handle, '@preferred');
});

// ----- isMixCard -----
test('detector.isMixCard: RD プレフィックスの list パラメータを検出する', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <a href="/watch?v=abc&list=RDMMxyz">ミックス動画</a>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  assert.equal(detector.isMixCard(card, handle), true);
});

test('detector.isMixCard: PL プレフィックスの通常プレイリストは false', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <a href="/watch?v=abc&list=PLxyz">通常プレイリスト</a>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  assert.equal(detector.isMixCard(card, handle), false);
});

test('detector.isMixCard: リンクが無いカードは false', () => {
  const doc = createDOM(`<ytd-rich-item-renderer><span>テキスト</span></ytd-rich-item-renderer>`);
  const card = doc.querySelector('ytd-rich-item-renderer');
  assert.equal(detector.isMixCard(card, handle), false);
});

// ----- findShortsSections -----
test('detector.findShortsSections: Shorts リンクを含む ytd-rich-section-renderer を検出する', () => {
  const doc = createDOM(`
    <ytd-rich-section-renderer>
      <a href="/shorts/abc123">Short</a>
    </ytd-rich-section-renderer>
    <ytd-rich-section-renderer>
      <a href="/watch?v=normal">通常動画</a>
    </ytd-rich-section-renderer>
  `);
  const sections = detector.findShortsSections(doc);
  assert.equal(sections.length, 1);
});

test('detector.findShortsSections: Shorts が無い場合は空配列', () => {
  const doc = createDOM('<div><a href="/watch?v=abc">動画</a></div>');
  const sections = detector.findShortsSections(doc);
  assert.equal(sections.length, 0);
});

// ----- extractDisplayName -----
test('detector.extractDisplayName: メタデータ行からチャンネル名を抽出する', () => {
  const doc = createDOM(`
    <yt-lockup-view-model>
      <yt-content-metadata-view-model>
        <span class="ytContentMetadataViewModelMetadataRow">チャンネル太郎</span>
        <span class="ytContentMetadataViewModelMetadataRow">10万回再生</span>
      </yt-content-metadata-view-model>
    </yt-lockup-view-model>
  `);
  const card = doc.querySelector('yt-lockup-view-model');
  const name = detector.extractDisplayName(card);
  assert.equal(name, 'チャンネル太郎');
});

test('detector.extractDisplayName: メタデータ行が無い場合は null', () => {
  const doc = createDOM(`
    <yt-lockup-view-model>
      <span>関係ない要素</span>
    </yt-lockup-view-model>
  `);
  const card = doc.querySelector('yt-lockup-view-model');
  assert.equal(detector.extractDisplayName(card), null);
});

// ========================================
// notInterested テスト
// ========================================

// ----- findMenuButton -----
test('notInterested.findMenuButton: aria-label 完全一致で検出する', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <button aria-label="その他の操作">...</button>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  const btn = notInterestedLib.findMenuButton(card);
  assert.ok(btn);
  assert.equal(btn.getAttribute('aria-label'), 'その他の操作');
});

test('notInterested.findMenuButton: "More actions" でも検出する', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <button aria-label="More actions">...</button>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  const btn = notInterestedLib.findMenuButton(card);
  assert.ok(btn);
});

test('notInterested.findMenuButton: メニューボタンが無い場合は null', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <button>普通のボタン</button>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  assert.equal(notInterestedLib.findMenuButton(card), null);
});

test('notInterested.findMenuButton: 旧 UI の ytd-menu-renderer を検出する', () => {
  const doc = createDOM(`
    <ytd-rich-item-renderer>
      <ytd-menu-renderer>
        <button>メニュー</button>
      </ytd-menu-renderer>
    </ytd-rich-item-renderer>
  `);
  const card = doc.querySelector('ytd-rich-item-renderer');
  const btn = notInterestedLib.findMenuButton(card);
  assert.ok(btn);
});

// ----- findNotInterestedItem -----
test('notInterested.findNotInterestedItem: 「興味なし」を含むメニューアイテムを検出する', () => {
  const doc = createDOM(`
    <div>
      <ytd-menu-service-item-renderer>
        <yt-formatted-string>興味なし</yt-formatted-string>
      </ytd-menu-service-item-renderer>
      <ytd-menu-service-item-renderer>
        <yt-formatted-string>後で見る</yt-formatted-string>
      </ytd-menu-service-item-renderer>
    </div>
  `);
  const menu = doc.querySelector('div');
  const item = notInterestedLib.findNotInterestedItem(menu);
  assert.ok(item);
  assert.ok(item.textContent.includes('興味なし'));
});

test('notInterested.findNotInterestedItem: "Not interested" (英語) も検出する', () => {
  const doc = createDOM(`
    <div>
      <div role="menuitem">Not interested</div>
      <div role="menuitem">Save</div>
    </div>
  `);
  const menu = doc.querySelector('div');
  const item = notInterestedLib.findNotInterestedItem(menu);
  assert.ok(item);
  assert.ok(item.textContent.includes('Not interested'));
});

test('notInterested.findNotInterestedItem: 該当アイテムが無い場合は null', () => {
  const doc = createDOM(`
    <div>
      <ytd-menu-service-item-renderer>
        <yt-formatted-string>後で見る</yt-formatted-string>
      </ytd-menu-service-item-renderer>
    </div>
  `);
  const menu = doc.querySelector('div');
  assert.equal(notInterestedLib.findNotInterestedItem(menu), null);
});

test('notInterested.findNotInterestedItem: aria-label からも検出する', () => {
  const doc = createDOM(`
    <div>
      <div role="menuitem" aria-label="興味なし">メニュー項目</div>
    </div>
  `);
  const menu = doc.querySelector('div');
  const item = notInterestedLib.findNotInterestedItem(menu);
  assert.ok(item);
});

test('notInterested.findNotInterestedItem: 空のメニューでは null', () => {
  const doc = createDOM('<div></div>');
  const menu = doc.querySelector('div');
  assert.equal(notInterestedLib.findNotInterestedItem(menu), null);
});
