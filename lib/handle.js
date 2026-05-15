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

    // ホストが youtube.com 系でなければ拒否
    if (host !== 'www.youtube.com' && host !== 'youtube.com' && host !== 'm.youtube.com') {
      return null;
    }

    // pathname の先頭セグメントが @xxx かどうか
    const match = pathname.match(/^\/(@[^/?#]+)/);
    if (match) return normalizeHandle(match[1]);

    // フォールバック: /channel/UCxxxxxxxxxxxxxxxxxxxxxx 形式
    // YouTube は新 UI の一部 (/watch サイドバー等) で @ ハンドルを露出せず
    // channel ID リンクだけ持つカードがあるため、それも識別子化する。
    // 戻り値は "channel:UC..." の擬似ハンドル (Set のキー衝突を避ける prefix)。
    const channelMatch = pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]+)/);
    if (channelMatch) return 'channel:' + channelMatch[1];

    return null;
  }

  function isMixUrl(input) {
    if (typeof input !== 'string') return false;
    const trimmed = input.trim();
    if (trimmed.length === 0) return false;

    // パス形式 (/watch?...) も URL コンストラクタで扱えるようにホストを補完
    const candidate = trimmed.startsWith('http')
      ? trimmed
      : trimmed.startsWith('/')
        ? 'https://www.youtube.com' + trimmed
        : 'https://' + trimmed;

    let listParam = '';
    try {
      const u = new URL(candidate);
      listParam = u.searchParams.get('list') || '';
    } catch (_e) {
      return false;
    }

    return listParam.startsWith('RD');
  }

  return { normalizeHandle, extractHandleFromUrl, isMixUrl };
}));
