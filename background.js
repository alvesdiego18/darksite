// Service worker.
// - Registers the base stylesheet and the content scripts dynamically, only on the sites where
//   dark mode can apply, so the dark base is painted before any page content and nothing runs
//   on ignored sites.
// - Keeps the schedule, the toolbar badge, the context menu, the keyboard shortcut, settings
//   migration and cross-device sync.
importScripts('lib/settings.js', 'lib/color.js');

const S = self.SDMSettings;
const KEY = S.STORAGE_KEY;
const SYNC_KEY = 'sdm_sync';
const SCRIPT_IDS = {
  css: 'sdm-base-css',
  main: 'sdm-main-world',
  content: 'sdm-content',
  mainFrames: 'sdm-main-world-frames',
  contentFrames: 'sdm-content-frames'
};
const CONTENT_FILES = ['lib/settings.js', 'lib/color.js', 'lib/site-fixes.js', 'content.js'];
// Marks an injection that only exists for frames: the scripts stop at once in a top-level page
const FRAMES_ONLY_FILE = 'lib/frames-only.js';
const SCHEDULE_ALARM = 'sdm-schedule';
const MENU_TOGGLE = 'sdm-toggle-site';
const MENU_IGNORE = 'sdm-ignore-site';
const VALID_HOST = /^[a-z0-9.-]+$/i;
const IPV4 = /^\d+(\.\d+){3}$/;

const t = (key, subs) => chrome.i18n.getMessage(key, subs) || key;

async function getSettings() {
  const result = await chrome.storage.local.get(KEY);
  return S.withDefaults(result[KEY]);
}

function saveSettings(settings) {
  return chrome.storage.local.set({ [KEY]: settings });
}

// ---------------------------------------------------------------------------
// Content script registration
// ---------------------------------------------------------------------------

function hostPatterns(host, includeSubdomains) {
  if (!host || !VALID_HOST.test(host)) return [];
  return [includeSubdomains && !IPV4.test(host) ? `*://*.${host}/*` : `*://${host}/*`];
}

// main: pages and frames whose own URL may get the theme.
// frames: the complement. A frame follows the decision of the top-level site (an ignored
// domain embedded in an active site, like a widget iframe, still gets the theme), so those
// frames need the scripts too; in top-level pages this injection stops immediately.
function computeMatches(settings) {
  const overrides = settings.siteOverrides;
  if (settings.enabled) {
    const excluded = [
      ...settings.blacklist.flatMap(d => hostPatterns(d, true)),
      ...Object.keys(overrides)
        .filter(h => overrides[h] && overrides[h].enabled === false)
        .flatMap(h => hostPatterns(h, false))
    ];
    return {
      matches: ['<all_urls>'],
      excludeMatches: excluded,
      frames: excluded.length ? { matches: excluded, excludeMatches: [] } : null
    };
  }
  const chosen = Object.keys(overrides)
    .filter(h => overrides[h] && overrides[h].enabled === true && !S.isBlacklisted(h, settings.blacklist))
    .flatMap(h => hostPatterns(h, false));
  return {
    matches: chosen,
    excludeMatches: [],
    frames: chosen.length ? { matches: ['<all_urls>'], excludeMatches: chosen } : null
  };
}

// The dark base is painted before the page only when it is known to apply right now.
// With "follow the system" the service worker cannot read the OS preference, so content.js
// inserts the stylesheet itself when the page turns out to be dark.
function cssApplies(settings) {
  if (settings.when === 'system') return false;
  if (settings.when === 'schedule') return S.isWithinSchedule(settings.scheduleStart, settings.scheduleEnd, new Date());
  return true;
}

let lastRegistrationKey = null;

async function syncRegistration() {
  const settings = await getSettings();
  const { matches, excludeMatches, frames } = computeMatches(settings);
  const withCss = cssApplies(settings);
  const key = JSON.stringify([matches, excludeMatches, frames, withCss]);
  await updateScheduleAlarm(settings);
  if (key === lastRegistrationKey) return;

  const registered = await chrome.scripting.getRegisteredContentScripts();
  const ours = registered.map(s => s.id).filter(id => Object.values(SCRIPT_IDS).includes(id));
  if (ours.length) await chrome.scripting.unregisterContentScripts({ ids: ours });

  lastRegistrationKey = key;
  if (!matches.length) return;

  const base = {
    runAt: 'document_start',
    allFrames: true,
    matchOriginAsFallback: true,
    persistAcrossSessions: true
  };
  const common = { ...base, matches };
  if (excludeMatches.length) common.excludeMatches = excludeMatches;

  const scripts = [
    { ...common, id: SCRIPT_IDS.main, js: ['main-world.js'], world: 'MAIN' },
    { ...common, id: SCRIPT_IDS.content, js: CONTENT_FILES }
  ];
  if (withCss) scripts.unshift({ ...common, id: SCRIPT_IDS.css, css: ['dark-theme.css'] });
  if (frames) {
    // No base stylesheet here: it would paint ignored top-level pages; frames insert it themselves
    const framesCommon = { ...base, matches: frames.matches };
    if (frames.excludeMatches.length) framesCommon.excludeMatches = frames.excludeMatches;
    scripts.push(
      { ...framesCommon, id: SCRIPT_IDS.mainFrames, js: [FRAMES_ONLY_FILE, 'main-world.js'], world: 'MAIN' },
      { ...framesCommon, id: SCRIPT_IDS.contentFrames, js: [FRAMES_ONLY_FILE, ...CONTENT_FILES] }
    );
  }
  try {
    await chrome.scripting.registerContentScripts(scripts);
  } catch (e) {
    lastRegistrationKey = null;
    throw e;
  }
}

async function updateScheduleAlarm(settings) {
  if (settings.when !== 'schedule') {
    await chrome.alarms.clear(SCHEDULE_ALARM);
    return;
  }
  const ms = S.msUntilNextBoundary(settings.scheduleStart, settings.scheduleEnd, new Date());
  if (ms) await chrome.alarms.create(SCHEDULE_ALARM, { when: Date.now() + ms + 1000 });
}

let syncChain = Promise.resolve();
function queueSync() {
  syncChain = syncChain.then(syncRegistration).catch(err => console.warn('[SDM] registration failed', err));
  return syncChain;
}

// ---------------------------------------------------------------------------
// Settings migration and cross-device sync
// ---------------------------------------------------------------------------

// Global preferences and the ignore list travel between devices; per-site adjustments stay
// local (chrome.storage.sync allows only 8 KB per item)
function syncPayload(settings) {
  const payload = {};
  for (const key of Object.keys(S.DEFAULTS)) {
    if (key !== 'siteOverrides' && key !== 'syncEnabled') payload[key] = settings[key];
  }
  return payload;
}

async function pushToSync(settings) {
  if (!settings.syncEnabled) return;
  const payload = syncPayload(settings);
  const current = (await chrome.storage.sync.get(SYNC_KEY))[SYNC_KEY];
  if (current && JSON.stringify(current) === JSON.stringify(payload)) return;
  if (JSON.stringify(payload).length > chrome.storage.sync.QUOTA_BYTES_PER_ITEM - 100) {
    console.warn('[SDM] settings too large to sync; keeping them on this device only');
    return;
  }
  await chrome.storage.sync.set({ [SYNC_KEY]: payload });
}

async function pullFromSync(payload) {
  if (!payload || typeof payload !== 'object') return;
  const local = await getSettings();
  if (!local.syncEnabled) return;
  if (JSON.stringify(syncPayload(local)) === JSON.stringify(syncPayload({ ...local, ...payload }))) return;
  await saveSettings(S.migrate({ ...local, ...syncPayload({ ...local, ...payload }), schemaVersion: S.SCHEMA_VERSION }));
}

async function migrateStoredSettings(reason) {
  const result = await chrome.storage.local.get(KEY);
  const stored = result[KEY];
  if (!stored && reason === 'install') {
    const remote = (await chrome.storage.sync.get(SYNC_KEY))[SYNC_KEY];
    await saveSettings(S.migrate({ ...(remote || {}), schemaVersion: S.SCHEMA_VERSION }));
    return;
  }
  if (stored && stored.schemaVersion !== S.SCHEMA_VERSION) await saveSettings(S.migrate(stored));
}

// ---------------------------------------------------------------------------
// Toolbar badge, context menu and keyboard shortcut
// ---------------------------------------------------------------------------

const BADGES = {
  on: { text: 'ON', color: '#4f46e5', title: 'statusOn' },
  native: { text: 'AUTO', color: '#475569', title: 'statusNative' },
  waiting: { text: '', title: 'statusWaiting' },
  blocked: { text: '', title: 'statusBlocked' },
  off: { text: '', title: 'statusOff' },
  'forced-colors': { text: '', title: 'statusForcedColors' }
};

function setBadge(tabId, state) {
  const badge = BADGES[state];
  if (!badge) return;
  chrome.action.setBadgeText({ tabId, text: badge.text }).catch(() => {});
  if (badge.color) chrome.action.setBadgeBackgroundColor({ tabId, color: badge.color }).catch(() => {});
  chrome.action.setTitle({ tabId, title: `${t('extName')} — ${t(badge.title)}` }).catch(() => {});
}

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: MENU_TOGGLE, title: t('menuToggleSite'), contexts: ['action', 'page'] });
    chrome.contextMenus.create({ id: MENU_IGNORE, title: t('menuIgnoreSite'), contexts: ['action', 'page'] });
  });
}

function hostOfTab(tab) {
  if (!tab || !tab.url || !S.isSupportedUrl(tab.url)) return '';
  return new URL(tab.url).hostname;
}

// Same behavior as the popup's main switch: an ignored site is reactivated, otherwise the
// site's own on/off override is flipped
async function toggleSite(tab) {
  const host = hostOfTab(tab);
  if (!host) return;
  const settings = await getSettings();
  const resolved = S.resolveForHost(settings, host);
  if (resolved.blacklisted) {
    settings.blacklist = settings.blacklist.filter(item => !S.entryMatchesHost(host, item));
  } else {
    const current = settings.siteOverrides[host] || {};
    const diff = S.diffOverride(settings, { ...current, enabled: !resolved.enabled });
    if (Object.keys(diff).length) settings.siteOverrides[host] = diff;
    else delete settings.siteOverrides[host];
  }
  await saveSettings(settings);
  await ensureInjected(tab.id);
}

async function ignoreSite(tab) {
  const host = S.normalizeDomain(hostOfTab(tab));
  if (!host) return;
  const settings = await getSettings();
  if (!settings.blacklist.includes(host)) settings.blacklist.push(host);
  await saveSettings(settings);
}

// Tabs opened before the site was enabled have no content script yet
async function ensureInjected(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'SDM_GET_STATUS' }, { frameId: 0 });
  } catch (e) {
    try {
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['main-world.js'], world: 'MAIN' });
      await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: CONTENT_FILES });
    } catch (err) {
      console.warn('[SDM] could not inject into tab', err);
    }
  }
}

// ---------------------------------------------------------------------------
// Dark icon detection for <img> (the worker can read cross-origin pixels)
// ---------------------------------------------------------------------------

const iconCache = new Map();
const MAX_ICON_BYTES = 200 * 1024;

function svgIsDarkMonochrome(text) {
  if (text.length > 50000 || /<image\b|url\(/i.test(text)) return false;
  const paints = text.match(/(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*[^"';\s>)]+\)?/gi) || [];
  for (const raw of paints) {
    const value = raw.replace(/^[^:=]+[:=]\s*["']?\s*/, '').trim().toLowerCase();
    if (['none', 'currentcolor', 'transparent', 'inherit'].includes(value)) continue;
    const c = self.SDMColor.parseColor(value);
    if (!c || self.SDMColor.luminance(c) > 0.15) return false;
  }
  return true; // unspecified fills are black
}

async function rasterIsDarkMonochrome(blob) {
  const bitmap = await createImageBitmap(blob, { resizeWidth: 24, resizeHeight: 24, resizeQuality: 'medium' });
  const canvas = new OffscreenCanvas(24, 24);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return self.SDMColor.isDarkMonochromeIcon(ctx.getImageData(0, 0, 24, 24).data);
}

async function checkIcon(url) {
  if (!/^(https?:|data:image\/)/i.test(url)) return false;
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) return false;
  const blob = await response.blob();
  if (blob.size > MAX_ICON_BYTES) return false;
  if (/svg/i.test(blob.type) || /\.svg(\?|#|$)/i.test(url)) return svgIsDarkMonochrome(await blob.text());
  return rasterIsDarkMonochrome(blob);
}

function checkIconCached(url) {
  let pending = iconCache.get(url);
  if (!pending) {
    if (iconCache.size > 500) iconCache.clear();
    pending = checkIcon(url).catch(() => false);
    iconCache.set(url, pending);
  }
  return pending;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  try { await migrateStoredSettings(reason); } catch (e) { console.warn('[SDM] migration failed', e); }
  createMenus();
  queueSync();
});

chrome.runtime.onStartup.addListener(() => {
  createMenus();
  queueSync();
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes[KEY]) {
    queueSync();
    if (changes[KEY].newValue) {
      pushToSync(S.withDefaults(changes[KEY].newValue)).catch(e => console.warn('[SDM] sync push failed', e));
    }
  } else if (namespace === 'sync' && changes[SYNC_KEY]) {
    pullFromSync(changes[SYNC_KEY].newValue).catch(e => console.warn('[SDM] sync pull failed', e));
  }
});

// Tab-specific badges survive navigation; the next page reports its own state
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading' && info.url) chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
});

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === SCHEDULE_ALARM) queueSync();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === MENU_TOGGLE) toggleSite(tab);
  else if (info.menuItemId === MENU_IGNORE) ignoreSite(tab);
});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle-site') return;
  if (!tab) [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  toggleSite(tab);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return;

  // Fallback for pages loaded before the registration covered them (tabs open at install,
  // a site enabled live from the popup, or "follow the system" mode)
  if (message.type === 'SDM_INSERT_CSS' && sender.tab) {
    chrome.scripting.insertCSS({
      target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] },
      files: ['dark-theme.css']
    }).then(() => sendResponse({ success: true }), () => sendResponse({ success: false }));
    return true;
  }

  if (message.type === 'SDM_STATUS' && sender.tab && sender.frameId === 0) {
    setBadge(sender.tab.id, message.state);
    return;
  }

  if (message.type === 'SDM_CHECK_ICON' && typeof message.url === 'string') {
    checkIconCached(message.url).then(darkIcon => sendResponse({ darkIcon }));
    return true;
  }

  if (message.type === 'SDM_ENSURE_INJECTED' && typeof message.tabId === 'number') {
    ensureInjected(message.tabId).then(() => sendResponse({ success: true }));
    return true;
  }
});
