const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../lib/settings.js');

test('normalizeDomain strips scheme, www, port and path', () => {
  assert.equal(S.normalizeDomain('https://www.Example.com:8080/a?b#c'), 'example.com');
  assert.equal(S.normalizeDomain(' sub.site.com.br '), 'sub.site.com.br');
  assert.equal(S.normalizeDomain('localhost'), 'localhost');
  assert.equal(S.normalizeDomain('not a domain'), '');
  assert.equal(S.normalizeDomain(''), '');
  assert.equal(S.normalizeDomain(null), '');
});

test('blacklist entries cover subdomains but not look-alikes', () => {
  assert.ok(S.isBlacklisted('www.youtube.com', ['youtube.com']));
  assert.ok(S.isBlacklisted('youtube.com', ['youtube.com']));
  assert.ok(!S.isBlacklisted('notyoutube.com', ['youtube.com']));
  assert.ok(!S.isBlacklisted('', ['youtube.com']));
});

test('isSupportedUrl only accepts regular web pages', () => {
  assert.ok(S.isSupportedUrl('https://example.com/'));
  assert.ok(S.isSupportedUrl('http://localhost:3000/'));
  for (const url of ['chrome://extensions/', 'file:///tmp/a.html', 'about:blank',
    'https://chromewebstore.google.com/detail/x', 'https://chrome.google.com/webstore/detail/x', 'not a url']) {
    assert.ok(!S.isSupportedUrl(url), url);
  }
});

test('resolveForHost: blacklist > override > global > default', () => {
  const stored = { contrast: 110, blacklist: ['blocked.com'], siteOverrides: { 'a.com': { sepia: 20 } } };
  const a = S.resolveForHost(stored, 'a.com');
  assert.equal(a.sepia, 20);
  assert.equal(a.contrast, 110);
  assert.equal(a.enabled, true);
  assert.equal(a.customized, true);
  assert.equal(S.resolveForHost(stored, 'b.com').customized, false);
  const blocked = S.resolveForHost(stored, 'x.blocked.com');
  assert.equal(blocked.enabled, false);
  assert.equal(blocked.blacklisted, true);
  assert.equal(S.resolveForHost(null, 'youtube.com').blacklisted, true, 'default blacklist applies');
});

test('global "only chosen sites" mode', () => {
  const stored = { enabled: false, siteOverrides: { 'on.com': { enabled: true } } };
  assert.equal(S.resolveForHost(stored, 'on.com').enabled, true);
  assert.equal(S.resolveForHost(stored, 'other.com').enabled, false);
});

test('diffOverride keeps only values that differ from global', () => {
  const stored = S.withDefaults({ brightness: 90 });
  assert.deepEqual(S.diffOverride(stored, { enabled: true, contrast: 100, brightness: 90, sepia: 10, force: false }), { sepia: 10 });
  assert.deepEqual(S.diffOverride(stored, { brightness: 100, force: true }), { brightness: 100, force: true });
});

test('migrate v1: full overrides become diffs, blacklist is normalized', () => {
  const v1 = {
    enabled: true, contrast: 100, brightness: 100, sepia: 0, blurEnabled: true,
    blacklist: ['youtube.com', 'www.youtube.com', 'https://Foo.com/x', 'bad domain'],
    siteOverrides: {
      'a.com': { enabled: true, contrast: 100, brightness: 90, sepia: 0, blurEnabled: true },
      'b.com': { enabled: true, contrast: 100, brightness: 100, sepia: 0, blurEnabled: true }
    }
  };
  const v2 = S.migrate(v1);
  assert.equal(v2.schemaVersion, 2);
  assert.deepEqual(v2.siteOverrides, { 'a.com': { brightness: 90 } });
  assert.deepEqual(v2.blacklist, ['youtube.com', 'foo.com']);
  assert.equal(v2.when, 'always');
});

test('migrate keeps v2 data as it is', () => {
  const v2 = S.migrate({ schemaVersion: 2, siteOverrides: { 'a.com': { enabled: true } }, blacklist: [] });
  assert.deepEqual(v2.siteOverrides, { 'a.com': { enabled: true } });
});

test('schedule windows, including across midnight', () => {
  const at = (h, m) => new Date(2026, 0, 1, h, m);
  assert.ok(S.isWithinSchedule('19:00', '07:00', at(23, 0)));
  assert.ok(S.isWithinSchedule('19:00', '07:00', at(3, 0)));
  assert.ok(!S.isWithinSchedule('19:00', '07:00', at(12, 0)));
  assert.ok(S.isWithinSchedule('08:00', '18:00', at(8, 0)));
  assert.ok(!S.isWithinSchedule('08:00', '18:00', at(18, 0)));
  assert.ok(S.isWithinSchedule('bad', '18:00', at(1, 0)), 'invalid schedule never blocks');
});

test('msUntilNextBoundary points at the next start or end', () => {
  const ms = S.msUntilNextBoundary('19:00', '07:00', new Date(2026, 0, 1, 18, 30, 0));
  assert.equal(ms, 30 * 60000);
  const wrap = S.msUntilNextBoundary('19:00', '07:00', new Date(2026, 0, 1, 19, 0, 0));
  assert.equal(wrap, 12 * 3600000);
});

test('parseImport validates and migrates backups', () => {
  const ok = S.parseImport({ sdm_settings: { contrast: 120, siteOverrides: { 'a.com': { sepia: 5, evil: 1 } }, unknown: 1, when: 'bogus' } });
  assert.equal(ok.contrast, 120);
  assert.deepEqual(ok.siteOverrides, { 'a.com': { sepia: 5 } });
  assert.equal(ok.unknown, undefined);
  assert.equal(ok.when, 'always');
  assert.throws(() => S.parseImport([]));
  assert.throws(() => S.parseImport({ blacklist: 'x' }));
  assert.throws(() => S.parseImport(null));
});
