// test/content-floating-ui.test.js
// jsdom で content.js のフローティングオーバーレイ挙動を検証する。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const handle = require('../lib/handle.js');
const detector = require('../lib/detector.js');
const notInterested = require('../lib/not-interested.js');

const contentScript = fs.readFileSync(path.join(__dirname, '../content.js'), 'utf8');

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function createChromeStub() {
  return {
    runtime: {
      id: 'test-extension',
      connect() {
        return {
          onDisconnect: {
            addListener() {}
          }
        };
      }
    },
    storage: {
      local: {
        async get() {
          return {};
        },
        async set() {}
      },
      onChanged: {
        addListener() {},
        removeListener() {}
      }
    }
  };
}

function createPage() {
  const dom = new JSDOM(`<!DOCTYPE html><body>
    <ytd-rich-item-renderer id="card">
      <a href="/@PreviewChannel">Preview Channel</a>
      <button aria-label="More actions">...</button>
    </ytd-rich-item-renderer>
    <div id="preview-host"></div>
  </body>`, {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    url: 'https://www.youtube.com/'
  });

  const { window } = dom;
  window.chrome = createChromeStub();
  const detectorForWindow = {
    ...detector,
    extractChannel(card) {
      return detector.extractChannel(card, handle);
    },
    isMixCard(card) {
      return detector.isMixCard(card, handle);
    }
  };
  window.YNC = { handle, detector: detectorForWindow, notInterested };
  globalThis.YNC = window.YNC;
  window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(Date.now()), 0);
  window.eval(contentScript);

  const card = window.document.querySelector('#card');
  card.getBoundingClientRect = () => ({
    left: 100,
    top: 50,
    right: 420,
    bottom: 230,
    width: 320,
    height: 180,
    x: 100,
    y: 50,
    toJSON() {}
  });

  return { window, card };
}

test('floatingUI: プレビュー要素へ移ってもカード矩形内なら overlay を隠さない', async () => {
  const { window, card } = createPage();
  const overlay = window.document.querySelector('#ync-floating-overlay');
  const preview = window.document.querySelector('#preview-host');

  card.dispatchEvent(new window.MouseEvent('mouseover', {
    bubbles: true,
    relatedTarget: window.document.body,
    clientX: 120,
    clientY: 70
  }));
  assert.equal(overlay.style.display, 'flex');

  card.dispatchEvent(new window.MouseEvent('mouseout', {
    bubbles: true,
    relatedTarget: preview,
    clientX: 180,
    clientY: 90
  }));

  await wait(350);
  assert.equal(overlay.style.display, 'flex');
});
