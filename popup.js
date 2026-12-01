const S = SDMSettings;
const { t, applyI18n } = SDMI18n;

let stored = S.withDefaults(null);
let currentHostname = '';
let currentTabId = null;
let pageSupported = false;
let pageStatus; // undefined: not asked yet; null: no content script in the tab

const $ = id => document.getElementById(id);

const toggleEnabled = $('toggle-enabled');
const toggleBlur = $('toggle-blur');
const toggleDim = $('toggle-dim');
const sliders = {
  contrast: $('slider-contrast'),
  brightness: $('slider-brightness'),
  sepia: $('slider-sepia')
};
const values = {
  contrast: $('val-contrast'),
  brightness: $('val-brightness'),
  sepia: $('val-sepia')
};
const btnReset = $('btn-reset');
const manualControlsSummary = $('manual-controls-summary');
const siteHostnameEl = $('site-hostname');
const siteStatus = $('site-status');
const siteStatusText = $('site-status-text');
const btnForce = $('btn-force');
const btnToggleSite = $('btn-toggle-site');
const btnToggleSiteText = $('btn-toggle-site-text');
const btnReader = $('btn-reader');
const inputBlockedSite = $('input-new-blocked-site');
const btnAddBlockedSite = $('btn-add-blocked-site');
const addSiteMessage = $('add-site-message');
const blacklistContainer = $('blacklist-container');
const blacklistCount = $('blacklist-count');
const inputSearchBlocked = $('input-search-blocked');
const btnClearSearch = $('btn-clear-search');
const selectScope = $('select-scope');

applyI18n();

function effective() {
  return S.resolveForHost(stored, currentHostname);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function appendHighlighted(parent, text, term) {
  const index = term ? text.toLowerCase().indexOf(term) : -1;
  if (index === -1) {
    parent.textContent = text;
    return;
  }
  const mark = document.createElement('mark');
  mark.textContent = text.slice(index, index + term.length);
  parent.append(text.slice(0, index), mark, text.slice(index + term.length));
}

function renderBlacklist() {
  blacklistContainer.replaceChildren();
  const list = stored.blacklist;
  const term = inputSearchBlocked.value.trim().toLowerCase();
  const filtered = term ? list.filter(site => site.toLowerCase().includes(term)) : list;

  blacklistCount.textContent = term
    ? t('countFiltered', [String(filtered.length), String(list.length)])
    : t(list.length === 1 ? 'countSite' : 'countSites', [String(list.length)]);
  btnClearSearch.hidden = !term;

  if (filtered.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty';
    empty.textContent = term ? t('noSiteFound', [term]) : t('noIgnoredSites');
    blacklistContainer.appendChild(empty);
    return;
  }

  for (const site of filtered) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'site-name';
    appendHighlighted(name, site, term);
    name.title = site;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'icon-button btn-remove';
    remove.setAttribute('aria-label', t('removeSiteNamed', [site]));
    remove.title = t('removeFromList');
    remove.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    remove.addEventListener('click', () => removeSiteFromBlacklist(site));

    item.append(name, remove);
    blacklistContainer.appendChild(item);
  }
}

function renderStatus(settings) {
  siteStatus.className = 'status';
  btnForce.hidden = true;
  let text = '';
  if (!pageSupported) {
    text = t('statusUnsupported');
  } else if (settings.blacklisted) {
    text = t('statusBlocked');
  } else if (!settings.enabled) {
    text = t('statusOff');
  } else if (pageStatus) {
    const state = pageStatus.state;
    if (state === 'on') {
      text = settings.force ? t('statusForced') : t('statusOn');
      siteStatus.classList.add('is-on');
      if (settings.force) {
        btnForce.hidden = false;
        btnForce.textContent = t('useSiteTheme');
        btnForce.dataset.force = 'false';
      }
    } else if (state === 'native') {
      text = t('statusNative');
      btnForce.hidden = false;
      btnForce.textContent = t('forceDarkMode');
      btnForce.dataset.force = 'true';
    } else if (state === 'waiting') {
      text = stored.when === 'schedule'
        ? t('statusWaitingSchedule', [stored.scheduleStart, stored.scheduleEnd])
        : t('statusWaitingSystem');
    } else if (state === 'forced-colors') {
      text = t('statusForcedColors');
    }
  } else if (pageStatus === null && currentTabId !== null) {
    text = t('statusReload');
    siteStatus.classList.add('is-warn');
  }
  siteStatusText.textContent = text;
}

function updateUI() {
  const settings = effective();
  const disabled = !pageSupported;

  toggleEnabled.checked = pageSupported && settings.enabled;
  toggleBlur.checked = settings.blurEnabled;
  toggleDim.checked = settings.dimImages;
  for (const key of Object.keys(sliders)) {
    sliders[key].value = settings[key];
    values[key].textContent = `${settings[key]}%`;
  }
  for (const control of [toggleEnabled, toggleBlur, toggleDim, ...Object.values(sliders), btnReset, btnToggleSite, btnReader]) {
    control.disabled = disabled;
  }

  const changed = [
    settings.contrast !== 100 && `${t('contrast')} ${settings.contrast}%`,
    settings.brightness !== 100 && `${t('brightness')} ${settings.brightness}%`,
    settings.sepia !== 0 && `${t('sepiaShort')} ${settings.sepia}%`
  ].filter(Boolean);
  const summary = changed.length ? changed.join(' · ') : t('defaultValue');
  manualControlsSummary.textContent = settings.customized ? `${summary} ${t('onThisSiteSuffix')}` : summary;
  manualControlsSummary.title = manualControlsSummary.textContent;

  selectScope.value = stored.enabled ? 'all' : 'chosen';

  if (!pageSupported) {
    siteHostnameEl.textContent = t('unsupportedPage');
    siteHostnameEl.title = t('statusUnsupported');
    btnToggleSiteText.textContent = t('cannotApplyHere');
    $('icon-block').hidden = false;
    $('icon-check').hidden = true;
    btnToggleSite.classList.remove('is-blocked');
  } else {
    siteHostnameEl.textContent = currentHostname;
    siteHostnameEl.title = currentHostname;
    btnToggleSite.classList.toggle('is-blocked', settings.blacklisted);
    btnToggleSiteText.textContent = settings.blacklisted ? t('reactivateSite') : t('ignoreSite');
    $('icon-block').hidden = settings.blacklisted;
    $('icon-check').hidden = !settings.blacklisted;
  }

  renderStatus(settings);
  renderBlacklist();
}

// ---------------------------------------------------------------------------
// Saving and live updates
// ---------------------------------------------------------------------------

let debounceTimeout = null;

function persistNow() {
  clearTimeout(debounceTimeout);
  debounceTimeout = null;
  try {
    chrome.storage.local.set({ [S.STORAGE_KEY]: stored }, () => {
      if (chrome.runtime.lastError) console.warn('[SDM] save failed', chrome.runtime.lastError.message);
    });
  } catch (e) {
    console.warn('[SDM] save failed', e);
  }
}

// Flushes a pending debounced save; the popup can close at any moment
function flushPendingSave() {
  if (debounceTimeout) persistNow();
}

let statusTimer = null;

// immediate: discrete changes are saved at once; only continuous slider dragging is debounced
function saveAndBroadcast({ immediate = true } = {}) {
  const settings = effective();
  if (currentTabId !== null && pageSupported) {
    chrome.tabs.sendMessage(currentTabId, { type: 'SDM_UPDATE_SETTINGS', settings }).catch(() => {});
    // A site turned on in a tab that had no content script yet gets it injected now
    if (settings.enabled && immediate) {
      chrome.runtime.sendMessage({ type: 'SDM_ENSURE_INJECTED', tabId: currentTabId }).catch(() => {});
    }
  }

  if (immediate) {
    persistNow();
    clearTimeout(statusTimer);
    statusTimer = setTimeout(refreshPageStatus, 400);
  } else {
    clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(persistNow, 300);
  }
}

function setSiteOverride(values) {
  if (!currentHostname || !pageSupported) return;
  const current = stored.siteOverrides[currentHostname] || {};
  const diff = S.diffOverride(stored, { ...current, ...values });
  if (Object.keys(diff).length) stored.siteOverrides[currentHostname] = diff;
  else delete stored.siteOverrides[currentHostname];
}

function handleInputChange(event) {
  if (!pageSupported) return;
  if (effective().blacklisted) {
    // Flipping the switch on an ignored site reactivates it
    reactivateCurrentSite();
    return;
  }
  setSiteOverride({
    enabled: toggleEnabled.checked,
    blurEnabled: toggleBlur.checked,
    dimImages: toggleDim.checked,
    contrast: parseInt(sliders.contrast.value, 10),
    brightness: parseInt(sliders.brightness.value, 10),
    sepia: parseInt(sliders.sepia.value, 10)
  });
  updateUI();
  saveAndBroadcast({ immediate: !event || event.type !== 'input' });
}

function refreshAfterListChange() {
  updateUI();
  saveAndBroadcast();
}

function showAddSiteMessage(text, isInfo) {
  addSiteMessage.textContent = text;
  addSiteMessage.classList.toggle('is-info', !!isInfo);
  inputBlockedSite.setAttribute('aria-invalid', text && !isInfo ? 'true' : 'false');
}

// Returns 'added', 'exists' or 'invalid'
function addSiteToBlacklist(rawDomain) {
  const domain = S.normalizeDomain(rawDomain);
  if (!domain) return 'invalid';
  if (stored.blacklist.includes(domain)) return 'exists';
  stored.blacklist.push(domain);
  refreshAfterListChange();
  return 'added';
}

function removeSiteFromBlacklist(domain) {
  stored.blacklist = stored.blacklist.filter(item => item !== domain);
  refreshAfterListChange();
}

// Removes every entry that covers the current host: "www.site.com" is stored as "site.com",
// and a parent domain entry also disables its subdomains
function reactivateCurrentSite() {
  stored.blacklist = stored.blacklist.filter(item => !S.entryMatchesHost(currentHostname, item));
  refreshAfterListChange();
}

function submitBlockedSite() {
  const raw = inputBlockedSite.value;
  if (!raw.trim()) return;
  const result = addSiteToBlacklist(raw);
  if (result === 'invalid') {
    showAddSiteMessage(t('invalidDomain'));
    inputBlockedSite.focus();
  } else if (result === 'exists') {
    showAddSiteMessage(t('domainExists', [S.normalizeDomain(raw)]), true);
  } else {
    showAddSiteMessage('');
    inputBlockedSite.value = '';
  }
}

// ---------------------------------------------------------------------------
// Page status (what the content script is actually doing)
// ---------------------------------------------------------------------------

function askStatus() {
  return chrome.tabs.sendMessage(currentTabId, { type: 'SDM_GET_STATUS' }, { frameId: 0 })
    .then(response => response || null)
    .catch(() => null);
}

// Tabs opened before the extension was installed or the site was enabled have no content
// script: inject it once and ask again
async function refreshPageStatus() {
  if (currentTabId === null || !pageSupported) return;
  let status = await askStatus();
  if (!status && effective().enabled) {
    await chrome.runtime.sendMessage({ type: 'SDM_ENSURE_INJECTED', tabId: currentTabId }).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 150));
    status = await askStatus();
  }
  pageStatus = status;
  updateUI();
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

toggleEnabled.addEventListener('change', handleInputChange);
toggleBlur.addEventListener('change', handleInputChange);
toggleDim.addEventListener('change', handleInputChange);
for (const slider of Object.values(sliders)) {
  slider.addEventListener('input', handleInputChange);
  slider.addEventListener('change', flushPendingSave);
}

// Last chance to persist a debounced slider change before the popup is torn down
window.addEventListener('pagehide', flushPendingSave);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushPendingSave();
});

btnToggleSite.addEventListener('click', () => {
  if (!pageSupported) return;
  if (effective().blacklisted) reactivateCurrentSite();
  else addSiteToBlacklist(currentHostname);
});

btnForce.addEventListener('click', () => {
  setSiteOverride({ force: btnForce.dataset.force === 'true' });
  updateUI();
  saveAndBroadcast();
});

btnReader.addEventListener('click', async () => {
  if (currentTabId === null || !pageSupported) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: currentTabId }, files: ['reader.js'] });
    window.close();
  } catch (e) {
    console.warn('[SDM] reader mode failed', e);
  }
});

btnAddBlockedSite.addEventListener('click', submitBlockedSite);
inputBlockedSite.addEventListener('input', () => showAddSiteMessage(''));
inputBlockedSite.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitBlockedSite();
});

// Accordions remember whether they were left open
document.querySelectorAll('details[data-store-key]').forEach(section => {
  const key = section.dataset.storeKey;
  try {
    section.open = localStorage.getItem(key) === '1';
  } catch (e) {}
  section.addEventListener('toggle', () => {
    try {
      localStorage.setItem(key, section.open ? '1' : '0');
    } catch (e) {}
  });
});

inputSearchBlocked.addEventListener('input', renderBlacklist);
inputSearchBlocked.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && inputSearchBlocked.value) {
    e.preventDefault();
    inputSearchBlocked.value = '';
    renderBlacklist();
  }
});

btnClearSearch.addEventListener('click', () => {
  inputSearchBlocked.value = '';
  renderBlacklist();
  inputSearchBlocked.focus();
});

btnReset.addEventListener('click', () => {
  // Keeps the site's on/off and "force" choices; only the visual adjustments go back to global
  const current = stored.siteOverrides[currentHostname] || {};
  const kept = {};
  for (const key of ['enabled', 'force']) if (current[key] !== undefined) kept[key] = current[key];
  if (Object.keys(kept).length) stored.siteOverrides[currentHostname] = kept;
  else delete stored.siteOverrides[currentHostname];
  updateUI();
  saveAndBroadcast();
});

selectScope.addEventListener('change', () => {
  stored.enabled = selectScope.value === 'all';
  updateUI();
  saveAndBroadcast();
});

$('btn-options').addEventListener('click', () => chrome.runtime.openOptionsPage());

// Settings changed elsewhere (options page, shortcut, another device)
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace !== 'local' || !changes[S.STORAGE_KEY] || debounceTimeout) return;
  stored = S.withDefaults(changes[S.STORAGE_KEY].newValue);
  updateUI();
});

// Detect current tab domain & load settings
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  const tab = tabs && tabs[0];
  if (tab && tab.url) {
    try {
      const url = new URL(tab.url);
      pageSupported = S.isSupportedUrl(url);
      currentHostname = pageSupported ? url.hostname : '';
      currentTabId = typeof tab.id === 'number' ? tab.id : null;
    } catch (e) {
      currentHostname = '';
    }
  }

  chrome.storage.local.get([S.STORAGE_KEY], (result) => {
    stored = S.withDefaults(result && result[S.STORAGE_KEY]);
    updateUI();
    refreshPageStatus();
  });
});
