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

test('normalizeHandle: returns null when handle contains internal space', () => {
  assert.equal(normalizeHandle('@ hoge'), null);
  assert.equal(normalizeHandle('  @ hoge  '), null);
});

test('normalizeHandle: returns null when handle contains tab or newline', () => {
  assert.equal(normalizeHandle('@ho\tge'), null);
  assert.equal(normalizeHandle('@ho\nge'), null);
});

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

test('extractHandleFromUrl: returns channel: pseudo-handle for /channel/UC... URL', () => {
  assert.equal(
    extractHandleFromUrl('https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'),
    'channel:UCabcdefghijklmnopqrstuv'
  );
});

test('extractHandleFromUrl: accepts path-only /channel/UC form', () => {
  assert.equal(
    extractHandleFromUrl('/channel/UC1234567890ABCDEFGHIJKL'),
    'channel:UC1234567890ABCDEFGHIJKL'
  );
});

test('extractHandleFromUrl: returns channel: even when /channel/UC URL has trailing path', () => {
  assert.equal(
    extractHandleFromUrl('https://www.youtube.com/channel/UCxyz123_-/videos'),
    'channel:UCxyz123_-'
  );
});

test('extractHandleFromUrl: preserves UC casing (channel IDs are case-sensitive)', () => {
  assert.equal(
    extractHandleFromUrl('/channel/UCMixedCaseId'),
    'channel:UCMixedCaseId'
  );
});

test('extractHandleFromUrl: returns null for /channel/ not followed by UC', () => {
  // 防御: /channel/XX で UC 始まりでないものは無視 (将来 YouTube が別接頭辞を使う可能性も)
  assert.equal(extractHandleFromUrl('/channel/XYZ123'), null);
});

test('extractHandleFromUrl: returns null for non-youtube host with /channel/UC', () => {
  assert.equal(extractHandleFromUrl('https://example.com/channel/UCabc'), null);
});

test('extractHandleFromUrl: returns null for non-youtube host with @handle', () => {
  assert.equal(extractHandleFromUrl('https://example.com/@hoge'), null);
});

test('extractHandleFromUrl: returns null for empty / non-string', () => {
  assert.equal(extractHandleFromUrl(''), null);
  assert.equal(extractHandleFromUrl(null), null);
  assert.equal(extractHandleFromUrl(42), null);
});

const { isMixUrl } = require('../lib/handle.js');

test('isMixUrl: returns true for RDMM mix URL', () => {
  assert.equal(isMixUrl('https://www.youtube.com/watch?v=abc&list=RDMM123'), true);
});

test('isMixUrl: returns true for RD-prefixed mix URL', () => {
  assert.equal(isMixUrl('/watch?v=abc&list=RD123'), true);
});

test('isMixUrl: returns true for RDQM personalized mix URL', () => {
  assert.equal(isMixUrl('https://www.youtube.com/watch?v=abc&list=RDQM999'), true);
});

test('isMixUrl: returns false for regular playlist (PL prefix)', () => {
  assert.equal(isMixUrl('https://www.youtube.com/watch?v=abc&list=PLxyz'), false);
});

test('isMixUrl: returns false when list param is missing', () => {
  assert.equal(isMixUrl('https://www.youtube.com/watch?v=abc'), false);
});

test('isMixUrl: returns false for empty / non-string', () => {
  assert.equal(isMixUrl(''), false);
  assert.equal(isMixUrl(null), false);
  assert.equal(isMixUrl(undefined), false);
  assert.equal(isMixUrl(42), false);
});

test('isMixUrl: returns false for malformed URL', () => {
  assert.equal(isMixUrl('http://[invalid'), false);
});
