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
