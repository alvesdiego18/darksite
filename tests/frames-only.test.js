const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Runs frames-only.js followed by a script in a fake window, as the frames registration does
function run(file, { top }) {
  const win = {};
  win.top = top ? win : {};
  win.globalThis = win;
  const ctx = vm.createContext(win);
  ctx.window = ctx;
  ctx.top = top ? ctx : {};
  vm.runInContext(read('lib/frames-only.js'), ctx);
  // Stop right after the guard: replace everything past it with a marker
  const src = read(file);
  const marker = file === 'content.js' ? "if (window.__sdmLoaded) return;" : "if (window.__sdmMainPatched) return;";
  const guarded = src.slice(0, src.indexOf(marker)) + 'globalThis.__passed = true; })();';
  vm.runInContext(guarded, ctx);
  return ctx;
}

for (const file of ['content.js', 'main-world.js']) {
  test(`${file} stops in top-level pages of the frames-only injection`, () => {
    const ctx = run(file, { top: true });
    assert.equal(ctx.__passed, undefined);
    assert.equal(ctx.__sdmFramesOnly, undefined, 'flag consumed');
  });

  test(`${file} runs in frames of the frames-only injection`, () => {
    const ctx = run(file, { top: false });
    assert.equal(ctx.__passed, true);
    assert.equal(ctx.__sdmFramesOnly, undefined, 'flag consumed');
  });
}
