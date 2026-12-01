const test = require('node:test');
const assert = require('node:assert/strict');
const { loadPopup, tick } = require('./helpers/fake-chrome');

test('ignoring and reactivating a www site', async () => {
  const p = loadPopup({ url: 'https://www.exemplo.com/x', stored: { blacklist: [] } });
  p.els['btn-toggle-site'].fire('click');
  assert.deepEqual(p.state.saved.blacklist, ['exemplo.com']);
  p.els['btn-toggle-site'].fire('click');
  assert.deepEqual(p.state.saved.blacklist, []);
});

test('flipping the main switch on an ignored site reactivates it', () => {
  const p = loadPopup({ url: 'https://www.exemplo.com/', stored: { blacklist: ['exemplo.com'] } });
  p.els['toggle-enabled'].checked = true;
  p.els['toggle-enabled'].fire('change');
  assert.deepEqual(p.state.saved.blacklist, []);
});

test('slider drags are flushed when the popup closes or the slider is released', () => {
  let p = loadPopup({ url: 'https://a.com/', stored: {} });
  p.els['slider-contrast'].value = '120';
  p.els['slider-contrast'].fire('input');
  assert.equal(p.state.saved, null, 'debounced while dragging');
  p.windowListeners.pagehide();
  assert.deepEqual(p.state.saved.siteOverrides['a.com'], { contrast: 120 });

  p = loadPopup({ url: 'https://a.com/', stored: {} });
  p.els['slider-sepia'].value = '10';
  p.els['slider-sepia'].fire('input');
  p.els['slider-sepia'].fire('change');
  assert.deepEqual(p.state.saved.siteOverrides['a.com'], { sepia: 10 });
});

test('overrides store only differences; reset keeps on/off and force', () => {
  const p = loadPopup({ url: 'https://a.com/', stored: { schemaVersion: 2, siteOverrides: { 'a.com': { force: true, brightness: 90 } } } });
  p.els['toggle-enabled'].checked = true;
  p.els['toggle-blur'].checked = true;
  p.els['slider-contrast'].value = '100';
  p.els['slider-brightness'].value = '90';
  p.els['slider-sepia'].value = '0';
  p.els['toggle-enabled'].fire('change');
  assert.deepEqual(p.state.saved.siteOverrides['a.com'], { force: true, brightness: 90 });
  p.els['btn-reset'].fire('click');
  assert.deepEqual(p.state.saved.siteOverrides['a.com'], { force: true });
});

test('unsupported pages disable the controls and never write settings', () => {
  for (const url of ['chrome://extensions/', 'file:///x.html', 'https://chromewebstore.google.com/detail/x']) {
    const p = loadPopup({ url, stored: { blacklist: [] } });
    p.els['btn-toggle-site'].fire('click');
    p.els['toggle-enabled'].fire('change');
    assert.equal(p.state.saved, null, url);
    assert.ok(p.els['toggle-enabled'].disabled, url);
    assert.equal(p.els['site-hostname'].textContent, 'unsupportedPage');
  }
});

test('manual domain validation', () => {
  const p = loadPopup({ url: 'https://a.com/', stored: { blacklist: ['foo.com'] } });
  const input = p.els['input-new-blocked-site'];
  input.value = 'não é domínio';
  p.els['btn-add-blocked-site'].fire('click');
  assert.equal(p.state.saved, null);
  assert.equal(p.els['add-site-message'].textContent, 'invalidDomain');
  input.value = 'https://www.Foo.com:8080/a';
  p.els['btn-add-blocked-site'].fire('click');
  assert.equal(p.state.saved, null, 'duplicate is not saved again');
  assert.equal(p.els['add-site-message'].textContent, 'domainExists:foo.com');
  input.value = 'bar.org';
  p.els['btn-add-blocked-site'].fire('click');
  assert.deepEqual(p.state.saved.blacklist, ['foo.com', 'bar.org']);
});

test('page status: native dark site offers "force", missing content script gets injected', async () => {
  let p = loadPopup({ url: 'https://dark.com/', stored: {}, statusResponse: { state: 'native' } });
  await tick(5);
  assert.equal(p.els['site-status-text'].textContent, 'statusNative');
  assert.equal(p.els['btn-force'].hidden, false);
  p.els['btn-force'].fire('click');
  assert.deepEqual(p.state.saved.siteOverrides['dark.com'], { force: true });

  p = loadPopup({ url: 'https://new.com/', stored: {} });
  await tick(250);
  assert.ok(p.state.runtimeMessages.some(m => m.type === 'SDM_ENSURE_INJECTED' && m.tabId === 7));
  assert.equal(p.els['site-status-text'].textContent, 'statusReload');
});

test('scope selector switches between all sites and chosen sites', () => {
  const p = loadPopup({ url: 'https://a.com/', stored: {} });
  p.els['select-scope'].value = 'chosen';
  p.els['select-scope'].fire('change');
  assert.equal(p.state.saved.enabled, false);
});
