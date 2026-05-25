# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- **Run tests**: `npm test` (handle, import-validation, detector/notInterested の全テストを実行)
- **Syntax check a content/popup script** (no build step exists): `node --check content.js`
- **Regenerate icons** (Windows, PowerShell + System.Drawing): `pwsh -File scripts/generate-icons.ps1`
- **Load into Chrome/Vivaldi**: `chrome://extensions/` → デベロッパーモード ON → 「パッケージ化されていない拡張機能を読み込む」 → repo root.
- **Manual QA after any DOM-touching change**: walk `README.md` の「手動テストチェックリスト」 (extensive — YouTube の DOM 変更で壊れやすいので毎回回すのが安全).

No `package.json`, no bundler, no lint config. Each file is shipped as-is to Chrome.

## Architecture

### Two-script content injection (order matters)

`manifest.json` loads scripts in this exact order on every `*://www.youtube.com/*` page at `document_idle`:

1. `lib/handle.js` — pure logic, UMD-wrapped so Node tests and the browser share the same code. Exposes `globalThis.YNC.handle = { normalizeHandle, extractHandleFromUrl, isMixUrl }`. **All testable logic lives here**; if you add a function that doesn't touch DOM or `chrome.*`, put it here and add a `node:test` case.
2. `content.js` — single IIFE containing every other module. Internal layout:
   - `storage` — wraps `chrome.storage.local` for `blocklist` and `settings` keys, plus `onChanged` listeners
   - `detector` — `findVideoCards`, `extractChannel`, `isMixCard`, `findShortsSections`, `extractDisplayName`
   - `hider` — adds `data-ync-hidden` / `data-ync-button` markers and inline `display: none`; injects × and ⊘ buttons
   - `notInterested` — clicks YouTube's native 3-dot menu → 「興味なし」, with multiple selector candidates per UI generation
   - `observer` — single `MutationObserver` on `document.body` calling `bootstrap.processRoot(document)` on every batch
   - `bootstrap` — wires the above; holds `blockedHandles` / `blockedDisplayNames` / `settings` as in-memory caches, kept in sync with storage via `onChanged`

### Channel-identity layers (try in order, fall back when missing)

YouTube's DOM doesn't consistently expose a channel link, so `detector.extractChannel` tries:

1. `a[href^="/@"]` → `@handle` (preferred; stable across UIs)
2. `ytd-channel-name a[href]` → handle via legacy element (older home cards)
3. `a[href*="/channel/UC"]` → `channel:UC...` pseudo-handle (newer cards that drop the `@` link)
4. If all 3 fail (e.g. `/watch` sidebar's `yt-lockup-view-model` — has *no* channel anchor at all): `detector.extractDisplayName` reads the channel-name text from `.ytContentMetadataViewModelMetadataRow` first row and matches it against `bootstrap.blockedDisplayNames` (built from existing entries' `displayName` field). These cards can only be **hidden**, not blocked from — there's no reliable identifier to write back.

When changing identification logic, also keep `handle.js` tests in sync (existing test covers `/channel/UC...` → `channel:UC...` and `/@xxx` → `@xxx`).

### Settings storage shape (don't clobber when writing)

`chrome.storage.local.settings = { hideMixes, hideShorts }` — both default `true`. The popup has multiple toggles writing to the same key; always **read current, spread, then write back** (see `popup.js` handler pattern). Adding a new field requires updating `DEFAULT_SETTINGS` + `normalizeSettings` in both `content.js` and `popup.js`.

### Blocklist entry shape

`{ handle, displayName, addedAt }` — `handle` is the only key checked for dedup in `storage.addToBlocklist`. Import accepts entries with missing `displayName` / `addedAt`. The `displayName` fallback above relies on this field being populated; don't strip it.

### MutationObserver + delayed re-scans for sidebar

`/watch` sidebar cards sometimes have their channel info inserted after the immediate rescan. After every `onBlocklistChanged`, `bootstrap` runs `rescanAll()` immediately and then again at 500ms and 2s. If you change blocklist-update flow, preserve this trio or the user will see "channel still showing after clicking ×" symptoms.

### Extension-context-invalidated guard

When the extension is reloaded but the YouTube tab isn't, the old `content.js` is still alive but `chrome.runtime.id` becomes undefined. Every async chrome.* call site checks `isExtensionContextAlive()` first and calls `handleDeadContext()` which hides the offending button and emits a one-time `console.warn`. Don't remove these guards from new click handlers.

## Conventions

- All UI strings and log prefixes are Japanese. Log prefix is `[YNC]`.
- Comments in code are in Japanese for design rationale, English-friendly only for obvious operations.
- No frameworks. Plain DOM API + `chrome.storage.local`. Don't introduce dependencies.
- The sibling project `../youtube_watch_marker` (YWM) is a separate extension with similar architecture; design choices often align but they share no code.

## Design specs

`docs/superpowers/specs/2026-05-14-youtube-channel-blocker-design.md` — sectioned by feature (§1-10 MVP, §12 ミックス, §13 興味なし, §14 export/import, §15 Shorts).
