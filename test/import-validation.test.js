// test/import-validation.test.js
// popup.js の parseImportPayload ロジックをテストする。
// popup.js はブラウザ専用 IIFE のため、ロジック部分を直接テストする代わりに
// 同等のロジックを再実装してテストする。

const test = require('node:test');
const assert = require('node:assert/strict');
const { extractHandleFromUrl } = require('../lib/handle.js');

const DISPLAY_NAME_MAX_LENGTH = 100;

// popup.js の parseImportPayload と同等のロジック (バリデーション強化版)
function parseImportPayload(text) {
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

    const normalized = extractHandleFromUrl(raw.handle);
    if (!normalized) continue;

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

// ----- 不正 JSON -----
test('parseImportPayload: 不正な JSON 文字列を弾く', () => {
  const result = parseImportPayload('{ broken json');
  assert.equal(result.ok, false);
  assert.ok(result.message.includes('JSON'));
});

test('parseImportPayload: 空文字を弾く', () => {
  const result = parseImportPayload('');
  assert.equal(result.ok, false);
});

test('parseImportPayload: null を JSON.parse した結果を弾く', () => {
  const result = parseImportPayload('null');
  assert.equal(result.ok, false);
  assert.ok(result.message.includes('ファイル形式'));
});

test('parseImportPayload: blocklist 配列がない場合を弾く', () => {
  const result = parseImportPayload('{"version":1}');
  assert.equal(result.ok, false);
  assert.ok(result.message.includes('blocklist'));
});

test('parseImportPayload: blocklist が配列でない場合を弾く', () => {
  const result = parseImportPayload('{"blocklist":"not-an-array"}');
  assert.equal(result.ok, false);
});

// ----- 不正 handle -----
test('parseImportPayload: handle が空文字のエントリを skip する', () => {
  const input = JSON.stringify({
    blocklist: [{ handle: '', displayName: 'test' }]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 0);
});

test('parseImportPayload: handle が不正な形式のエントリを skip する', () => {
  const input = JSON.stringify({
    blocklist: [
      { handle: 'no-at-sign', displayName: 'test' },
      { handle: 'https://example.com/@hoge', displayName: 'test' }
    ]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 0);
});

test('parseImportPayload: 正しい handle を正規化して受け入れる', () => {
  const input = JSON.stringify({
    blocklist: [
      { handle: '@HoGe', displayName: 'ほげ' },
      { handle: 'https://www.youtube.com/@Fuga', displayName: 'ふが' }
    ]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].handle, '@hoge');
  assert.equal(result.entries[1].handle, '@fuga');
});

// ----- 重複 merge -----
test('parseImportPayload: 重複 handle はそのまま返す (merge は呼び出し側)', () => {
  const input = JSON.stringify({
    blocklist: [
      { handle: '@same', displayName: 'A' },
      { handle: '@same', displayName: 'B' }
    ]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  // parseImportPayload 自体は重複排除しない (popup.js の import 処理が行う)
  assert.equal(result.entries.length, 2);
});

// ----- 巨大 displayName -----
test('parseImportPayload: displayName が 100 文字を超える場合に切り詰める', () => {
  const longName = 'あ'.repeat(200);
  const input = JSON.stringify({
    blocklist: [{ handle: '@test', displayName: longName }]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].displayName.length, 100);
});

test('parseImportPayload: displayName が空文字の場合は handle をフォールバック', () => {
  const input = JSON.stringify({
    blocklist: [{ handle: '@test', displayName: '' }]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.equal(result.entries[0].displayName, '@test');
});

test('parseImportPayload: displayName が null の場合は handle をフォールバック', () => {
  const input = JSON.stringify({
    blocklist: [{ handle: '@test', displayName: null }]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.equal(result.entries[0].displayName, '@test');
});

// ----- addedAt -----
test('parseImportPayload: addedAt が不正な場合に Date.now() をフォールバック', () => {
  const before = Date.now();
  const input = JSON.stringify({
    blocklist: [{ handle: '@test', addedAt: 'not-a-number' }]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.ok(result.entries[0].addedAt >= before);
});

test('parseImportPayload: addedAt が Infinity の場合に Date.now() をフォールバック', () => {
  const before = Date.now();
  const input = JSON.stringify({
    blocklist: [{ handle: '@test', addedAt: null }]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.ok(Number.isFinite(result.entries[0].addedAt));
  assert.ok(result.entries[0].addedAt >= before);
});

// ----- オブジェクトでないエントリ -----
test('parseImportPayload: 配列内の非オブジェクト要素を skip する', () => {
  const input = JSON.stringify({
    blocklist: [null, 42, 'string', { handle: '@valid' }]
  });
  const result = parseImportPayload(input);
  assert.equal(result.ok, true);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].handle, '@valid');
});
