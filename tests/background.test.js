const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBackground, tick } = require('./helpers/fake-chrome');

// Objects created inside the vm context have another realm's prototypes
const plain = v => JSON.parse(JSON.stringify(v));

test('registration covers all sites minus ignored and disabled ones', async () => {
  const bg = loadBackground({ stored: { schemaVersion: 2, blacklist: ['youtube.com'], siteOverrides: { 'off.com': { enabled: false } } } });
  await bg.ctx.queueSync();
  const ids = bg.state.registered.map(s => s.id).sort();
  assert.deepEqual(plain(ids), ['sdm-base-css', 'sdm-content', 'sdm-content-frames', 'sdm-main-world', 'sdm-main-world-frames']);
  const content = bg.state.registered.find(s => s.id === 'sdm-content');
  assert.deepEqual(plain(content.matches), ['<all_urls>']);
  assert.deepEqual(plain(content.excludeMatches), ['*://*.youtube.com/*', '*://off.com/*']);
  assert.equal(bg.state.registered.find(s => s.id === 'sdm-main-world').world, 'MAIN');
});

test('"only chosen sites" registers just those hosts', async () => {
  const bg = loadBackground({ stored: { schemaVersion: 2, enabled: false, blacklist: [], siteOverrides: { 'on.com': { enabled: true }, 'x.com': { sepia: 4 } } } });
  await bg.ctx.queueSync();
  assert.deepEqual(plain(bg.state.registered.find(s => s.id === 'sdm-content').matches), ['*://on.com/*']);
  // Frames of other domains inside on.com still follow on.com
  const frames = bg.state.registered.find(s => s.id === 'sdm-content-frames');
  assert.deepEqual(plain(frames.matches), ['<all_urls>']);
  assert.deepEqual(plain(frames.excludeMatches), ['*://on.com/*']);
});

test('excluded domains get a frames-only injection without the base stylesheet', async () => {
  const bg = loadBackground({ stored: { schemaVersion: 2, blacklist: ['myaccount.site.com'], siteOverrides: { 'off.com': { enabled: false } } } });
  await bg.ctx.queueSync();
  const content = bg.state.registered.find(s => s.id === 'sdm-content-frames');
  const main = bg.state.registered.find(s => s.id === 'sdm-main-world-frames');
  assert.deepEqual(plain(content.matches), ['*://*.myaccount.site.com/*', '*://off.com/*']);
  assert.equal(content.js[0], 'lib/frames-only.js');
  assert.equal(main.js[0], 'lib/frames-only.js');
  assert.equal(main.world, 'MAIN');
  assert.ok(content.allFrames);
  assert.ok(!bg.state.registered.some(s => s.css && s.id !== 'sdm-base-css'), 'only the main registration carries CSS');
});

test('nothing excluded and nothing chosen: no frames registration', async () => {
  let bg = loadBackground({ stored: { schemaVersion: 2, blacklist: [] } });
  await bg.ctx.queueSync();
  assert.ok(!bg.state.registered.some(s => s.id.endsWith('-frames')));
  bg = loadBackground({ stored: { schemaVersion: 2, enabled: false, blacklist: [] } });
  await bg.ctx.queueSync();
  assert.equal(bg.state.registered.length, 0);
});

test('"follow the system" does not pre-register the dark base stylesheet', async () => {
  const bg = loadBackground({ stored: { schemaVersion: 2, when: 'system' } });
  await bg.ctx.queueSync();
  assert.ok(!bg.state.registered.some(s => s.id === 'sdm-base-css'));
  assert.ok(bg.state.registered.some(s => s.id === 'sdm-content'));
});

test('install migrates v1 settings', async () => {
  const bg = loadBackground({ stored: { blacklist: ['www.a.com'], siteOverrides: { 'b.com': { enabled: true, contrast: 100, brightness: 100, sepia: 0, blurEnabled: true } } } });
  await bg.listeners.installed({ reason: 'update' });
  await tick(5);
  assert.equal(bg.state.stored.schemaVersion, 2);
  assert.deepEqual(plain(bg.state.stored.blacklist), ['a.com']);
  assert.deepEqual(plain(bg.state.stored.siteOverrides), {});
});

test('keyboard shortcut toggles the site override', async () => {
  const bg = loadBackground({ stored: { schemaVersion: 2, blacklist: [] } });
  await bg.listeners.command('toggle-site', { id: 3, url: 'https://news.com/a' });
  await tick(5);
  assert.deepEqual(plain(bg.state.stored.siteOverrides), { 'news.com': { enabled: false } });
  await bg.listeners.command('toggle-site', { id: 3, url: 'https://news.com/a' });
  await tick(5);
  assert.deepEqual(plain(bg.state.stored.siteOverrides), {});
});

test('shortcut on an ignored site reactivates it', async () => {
  const bg = loadBackground({ stored: { schemaVersion: 2, blacklist: ['news.com'] } });
  await bg.listeners.command('toggle-site', { id: 3, url: 'https://www.news.com/a' });
  await tick(5);
  assert.deepEqual(plain(bg.state.stored.blacklist), []);
});

test('sync pushes global preferences but not per-site adjustments', async () => {
  const bg = loadBackground({ stored: { schemaVersion: 2 } });
  bg.listeners.storage({ sdm_settings: { newValue: { schemaVersion: 2, contrast: 110, siteOverrides: { 'a.com': { sepia: 3 } } } } }, 'local');
  await tick(10);
  assert.equal(bg.state.sync.sdm_sync.contrast, 110);
  assert.equal(bg.state.sync.sdm_sync.siteOverrides, undefined);
});

test('SVG icon detection', () => {
  const dark = bg => bg.ctx.svgIsDarkMonochrome;
  const bg = loadBackground();
  assert.equal(dark(bg)('<svg><path d="M0 0h1"/></svg>'), true, 'default fill is black');
  assert.equal(dark(bg)('<svg><path fill="#222" d="M0"/><path style="stroke: #000" d="M1"/></svg>'), true);
  assert.equal(dark(bg)('<svg><rect fill="#fff"/><path fill="#000"/></svg>'), false);
  assert.equal(dark(bg)('<svg><path fill="url(#g)"/></svg>'), false);
});

test('status messages set the toolbar badge for the top frame only', () => {
  const bg = loadBackground();
  bg.listeners.message({ type: 'SDM_STATUS', state: 'on' }, { tab: { id: 4 }, frameId: 0 });
  bg.listeners.message({ type: 'SDM_STATUS', state: 'off' }, { tab: { id: 4 }, frameId: 2 });
  assert.deepEqual(plain(bg.state.badges), [{ tabId: 4, text: 'ON' }]);
});
