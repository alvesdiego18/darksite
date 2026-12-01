const DEFAULT_GLOBAL_SETTINGS = {
  enabled: true,
  contrast: 100,
  brightness: 100,
  sepia: 0,
  blurEnabled: true,
  blacklist: ['youtube.com'], // Sites where dark mode is excluded
  siteOverrides: {} // e.g. { "olhardigital.com.br": { enabled: true, ... } }
};

let currentHostname = '';
let globalSettings = { ...DEFAULT_GLOBAL_SETTINGS };

const toggleEnabled = document.getElementById('toggle-enabled');
const toggleBlur = document.getElementById('toggle-blur');
const sliderContrast = document.getElementById('slider-contrast');
const sliderBrightness = document.getElementById('slider-brightness');
const sliderSepia = document.getElementById('slider-sepia');

const valContrast = document.getElementById('val-contrast');
const valBrightness = document.getElementById('val-brightness');
const valSepia = document.getElementById('val-sepia');
const btnReset = document.getElementById('btn-reset');

const manualControlsSummary = document.getElementById('manual-controls-summary');

const siteHostnameEl = document.getElementById('site-hostname');
const btnToggleSite = document.getElementById('btn-toggle-site');

const inputBlockedSite = document.getElementById('input-new-blocked-site');
const btnAddBlockedSite = document.getElementById('btn-add-blocked-site');
const blacklistContainer = document.getElementById('blacklist-container');
const blacklistCount = document.getElementById('blacklist-count');
const inputSearchBlocked = document.getElementById('input-search-blocked');
const btnClearSearch = document.getElementById('btn-clear-search');

const OVERRIDE_KEYS = ['enabled', 'contrast', 'brightness', 'sepia', 'blurEnabled'];
const VALID_DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;
// Pages where browsers never run extension content scripts
const UNSUPPORTED_HOSTS = ['chromewebstore.google.com', 'microsoftedge.microsoft.com'];

let pageSupported = false;

// "https://www.Site.com:8080/path" -> "site.com"; '' when it is not a valid domain
function normalizeDomain(raw) {
  if (!raw) return '';
  const domain = raw.trim().toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#]/)[0]
    .split(':')[0];
  return VALID_DOMAIN.test(domain) ? domain : '';
}

function entryMatchesHost(host, item) {
  return host === item || host.endsWith('.' + item);
}

function isDomainBlacklisted(host) {
  if (!host || !globalSettings.blacklist) return false;
  return globalSettings.blacklist.some(item => entryMatchesHost(host, item));
}

function isSupportedUrl(url) {
  return (url.protocol === 'http:' || url.protocol === 'https:') &&
    !!url.hostname &&
    !UNSUPPORTED_HOSTS.includes(url.hostname) &&
    !(url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'));
}

function globalValue(key) {
  return globalSettings[key] !== undefined ? globalSettings[key] : DEFAULT_GLOBAL_SETTINGS[key];
}

function hasSiteOverride(host) {
  const override = host && globalSettings.siteOverrides && globalSettings.siteOverrides[host];
  return !!override && Object.keys(override).length > 0;
}

// Stores only what differs from the global settings, so later global changes still apply
function setSiteOverride(host, settings) {
  if (!globalSettings.siteOverrides) globalSettings.siteOverrides = {};
  const diff = {};
  for (const key of OVERRIDE_KEYS) {
    if (settings[key] !== undefined && settings[key] !== globalValue(key)) diff[key] = settings[key];
  }
  if (Object.keys(diff).length) globalSettings.siteOverrides[host] = diff;
  else delete globalSettings.siteOverrides[host];
}

function getEffectiveSettingsForHost(host) {
  const isBlacklisted = isDomainBlacklisted(host);
  if (isBlacklisted) {
    return {
      enabled: false,
      contrast: globalSettings.contrast,
      brightness: globalSettings.brightness,
      sepia: globalSettings.sepia,
      blurEnabled: globalSettings.blurEnabled !== undefined ? globalSettings.blurEnabled : true,
      isBlacklisted: true
    };
  }

  const override = (globalSettings.siteOverrides && globalSettings.siteOverrides[host]) || {};
  return {
    enabled: override.enabled !== undefined ? override.enabled : globalSettings.enabled,
    contrast: override.contrast !== undefined ? override.contrast : globalSettings.contrast,
    brightness: override.brightness !== undefined ? override.brightness : globalSettings.brightness,
    sepia: override.sepia !== undefined ? override.sepia : globalSettings.sepia,
    blurEnabled: override.blurEnabled !== undefined ? override.blurEnabled : (globalSettings.blurEnabled !== undefined ? globalSettings.blurEnabled : true),
    isBlacklisted: false
  };
}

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
  blacklistContainer.innerHTML = '';
  const list = globalSettings.blacklist || [];
  const term = inputSearchBlocked.value.trim().toLowerCase();
  const filtered = term ? list.filter(site => site.toLowerCase().includes(term)) : list;

  blacklistCount.textContent = term
    ? `${filtered.length} de ${list.length}`
    : `${list.length} ${list.length === 1 ? 'site' : 'sites'}`;
  btnClearSearch.hidden = !term;

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-blacklist';
    empty.textContent = term ? `Nenhum site encontrado para "${term}"` : 'Nenhum site na lista de ignorados';
    blacklistContainer.appendChild(empty);
    return;
  }

  filtered.forEach(site => {
    const item = document.createElement('div');
    item.className = 'blacklist-item';

    const span = document.createElement('span');
    appendHighlighted(span, site, term);
    span.title = site;

    const delBtn = document.createElement('button');
    delBtn.className = 'btn-remove-site';
    delBtn.innerHTML = '✖';
    delBtn.title = 'Remover da lista';
    delBtn.addEventListener('click', () => {
      removeSiteFromBlacklist(site);
    });

    item.appendChild(span);
    item.appendChild(delBtn);
    blacklistContainer.appendChild(item);
  });
}

function updateUI(settings) {
  toggleEnabled.checked = settings.enabled;
  if (toggleBlur) toggleBlur.checked = settings.blurEnabled !== undefined ? settings.blurEnabled : true;
  sliderContrast.value = settings.contrast;
  sliderBrightness.value = settings.brightness;
  sliderSepia.value = settings.sepia;

  valContrast.textContent = `${settings.contrast}%`;
  valBrightness.textContent = `${settings.brightness}%`;
  valSepia.textContent = `${settings.sepia}%`;
  const changed = [
    Number(settings.contrast) !== 100 && `Contraste ${settings.contrast}%`,
    Number(settings.brightness) !== 100 && `Brilho ${settings.brightness}%`,
    Number(settings.sepia) !== 0 && `Sépia ${settings.sepia}%`
  ].filter(Boolean);
  const summary = changed.length ? changed.join(' · ') : 'Padrão';
  manualControlsSummary.textContent = hasSiteOverride(currentHostname) ? `${summary} (neste site)` : summary;
  manualControlsSummary.title = manualControlsSummary.textContent;

  if (!pageSupported) {
    renderBlacklist();
    return;
  }

  if (currentHostname) {
    siteHostnameEl.textContent = currentHostname;
    const isBlacklisted = isDomainBlacklisted(currentHostname);

    const btnText = document.getElementById('btn-toggle-site-text');
    const btnIcon = document.getElementById('btn-toggle-site-icon');

    if (isBlacklisted) {
      if (btnText) btnText.textContent = 'Remover da lista de ignorados (Reativar)';
      if (btnIcon) btnIcon.textContent = '✅';
      btnToggleSite.style.backgroundColor = '#166534';
      btnToggleSite.style.borderColor = '#22c55e';
      btnToggleSite.style.color = '#f0fdf4';
    } else {
      if (btnText) btnText.textContent = 'Não aplicar neste site (Ignorar)';
      if (btnIcon) btnIcon.textContent = '🚫';
      btnToggleSite.style.backgroundColor = '#7f1d1d';
      btnToggleSite.style.borderColor = '#ef4444';
      btnToggleSite.style.color = '#fef2f2';
    }
  }

  renderBlacklist();
}

let debounceTimeout = null;

function persistNow() {
  clearTimeout(debounceTimeout);
  debounceTimeout = null;
  try {
    chrome.storage.local.set({ sdm_settings: globalSettings }, () => {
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

// immediate: discrete changes (switches, slider release, list edits) are saved at once;
// only continuous slider dragging is debounced
function saveAndBroadcast(settings, { immediate = true } = {}) {
  if (currentHostname && pageSupported && !isDomainBlacklisted(currentHostname)) {
    setSiteOverride(currentHostname, settings);
  }

  // Real-time broadcast to active tab
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs && tabs[0] && tabs[0].id) {
      chrome.tabs.sendMessage(tabs[0].id, {
        type: 'SDM_UPDATE_SETTINGS',
        settings
      }).catch(() => {});
    }
  });

  if (immediate) {
    persistNow();
  } else {
    clearTimeout(debounceTimeout);
    debounceTimeout = setTimeout(persistNow, 300);
  }
}

function handleInputChange(event) {
  if (!pageSupported) return;
  if (isDomainBlacklisted(currentHostname)) {
    // If user explicitly flips the switch while blacklisted, remove from blacklist
    reactivateCurrentSite();
    return;
  }

  const effective = {
    enabled: toggleEnabled.checked,
    blurEnabled: toggleBlur ? toggleBlur.checked : true,
    contrast: parseInt(sliderContrast.value, 10),
    brightness: parseInt(sliderBrightness.value, 10),
    sepia: parseInt(sliderSepia.value, 10)
  };
  updateUI(effective);
  saveAndBroadcast(effective, { immediate: !event || event.type !== 'input' });
}

// Returns false when the text is not a valid domain
function addSiteToBlacklist(rawDomain) {
  const cleanDomain = normalizeDomain(rawDomain);
  if (!cleanDomain) return false;
  if (!globalSettings.blacklist) globalSettings.blacklist = [];

  if (!globalSettings.blacklist.includes(cleanDomain)) {
    globalSettings.blacklist.push(cleanDomain);
  }

  refreshAfterListChange();
  return true;
}

function refreshAfterListChange() {
  const effective = getEffectiveSettingsForHost(currentHostname);
  updateUI(effective);
  saveAndBroadcast(effective);
}

function removeSiteFromBlacklist(domain) {
  if (!globalSettings.blacklist) return;
  globalSettings.blacklist = globalSettings.blacklist.filter(item => item !== domain);
  refreshAfterListChange();
}

// Removes every entry that covers the current host: "www.site.com" is stored as "site.com",
// and a parent domain entry also disables its subdomains
function reactivateCurrentSite() {
  if (!globalSettings.blacklist) return;
  globalSettings.blacklist = globalSettings.blacklist.filter(item => !entryMatchesHost(currentHostname, item));
  refreshAfterListChange();
}

toggleEnabled.addEventListener('change', handleInputChange);
if (toggleBlur) toggleBlur.addEventListener('change', handleInputChange);
for (const slider of [sliderContrast, sliderBrightness, sliderSepia]) {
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
  if (isDomainBlacklisted(currentHostname)) {
    reactivateCurrentSite();
  } else {
    addSiteToBlacklist(currentHostname);
  }
});

function submitBlockedSite() {
  if (!inputBlockedSite.value.trim()) return;
  if (addSiteToBlacklist(inputBlockedSite.value)) {
    inputBlockedSite.setCustomValidity('');
    inputBlockedSite.value = '';
  } else {
    inputBlockedSite.setCustomValidity('Digite um domínio válido, ex: exemplo.com');
    inputBlockedSite.reportValidity();
  }
}

btnAddBlockedSite.addEventListener('click', submitBlockedSite);

inputBlockedSite.addEventListener('input', () => inputBlockedSite.setCustomValidity(''));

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
  if (currentHostname && globalSettings.siteOverrides && globalSettings.siteOverrides[currentHostname]) {
    delete globalSettings.siteOverrides[currentHostname];
  }
  const defaultEffective = {
    enabled: globalSettings.enabled,
    contrast: globalSettings.contrast,
    brightness: globalSettings.brightness,
    sepia: globalSettings.sepia,
    blurEnabled: globalSettings.blurEnabled !== undefined ? globalSettings.blurEnabled : true
  };
  updateUI(defaultEffective);
  saveAndBroadcast(defaultEffective);
});

// chrome://, file://, the extension stores and similar pages never run the content script
function showUnsupportedPage() {
  for (const control of [toggleEnabled, toggleBlur, sliderContrast, sliderBrightness, sliderSepia, btnReset, btnToggleSite]) {
    if (control) control.disabled = true;
  }
  siteHostnameEl.textContent = 'Página não suportada';
  siteHostnameEl.title = 'O modo escuro não pode ser aplicado nesta página';
  const btnText = document.getElementById('btn-toggle-site-text');
  const btnIcon = document.getElementById('btn-toggle-site-icon');
  if (btnText) btnText.textContent = 'O modo escuro não pode ser aplicado aqui';
  if (btnIcon) btnIcon.textContent = 'ℹ️';
  btnToggleSite.style.cursor = 'not-allowed';
  btnToggleSite.style.opacity = '0.6';
}

// Detect current tab domain & load settings
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  if (tabs && tabs[0] && tabs[0].url) {
    try {
      const url = new URL(tabs[0].url);
      pageSupported = isSupportedUrl(url);
      currentHostname = pageSupported ? url.hostname : '';
    } catch (e) {
      currentHostname = '';
    }
  }
  if (!pageSupported) showUnsupportedPage();

  chrome.storage.local.get(['sdm_settings'], (result) => {
    if (result && result.sdm_settings) {
      globalSettings = { ...DEFAULT_GLOBAL_SETTINGS, ...result.sdm_settings };
      if (!globalSettings.blacklist) {
        globalSettings.blacklist = [...DEFAULT_GLOBAL_SETTINGS.blacklist];
      }
    }
    const effective = getEffectiveSettingsForHost(currentHostname);
    updateUI(effective);
  });
});
