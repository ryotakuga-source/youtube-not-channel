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
    if (/\s/.test(trimmed)) return null;
    return trimmed.toLowerCase();
  }

  return { normalizeHandle };
}));
