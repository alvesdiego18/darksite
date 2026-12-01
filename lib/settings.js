// Settings model shared by the service worker, the content script, the popup and the options page.
// Loaded as a classic script (importScripts / content_scripts / <script>) and as a CommonJS
// module by the tests, so it only uses plain functions and exposes them on globalThis.SDMSettings.
(function (global) {
  const SCHEMA_VERSION = 2;
  const STORAGE_KEY = 'sdm_settings';

  const DEFAULTS = Object.freeze({
    schemaVersion: SCHEMA_VERSION,
    enabled: true, // true: every site except the ignored ones; false: only sites turned on one by one
    when: 'always', // 'always' | 'system' (follow the OS dark preference) | 'schedule'
    scheduleStart: '19:00',
    scheduleEnd: '07:00',
    contrast: 100,
    brightness: 100,
    sepia: 0,
    blurEnabled: true,
    dimImages: false,
    syncEnabled: true,
    blacklist: ['youtube.com'],
    siteOverrides: {}
  });

  // Keys a site can override; everything else is global only
  const OVERRIDE_KEYS = ['enabled', 'force', 'contrast', 'brightness', 'sepia', 'blurEnabled', 'dimImages'];
  const OVERRIDE_DEFAULTS = { force: false };

  const VALID_DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;
  const VALID_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
  // Pages where browsers never run extension content scripts
  const UNSUPPORTED_HOSTS = ['chromewebstore.google.com', 'microsoftedge.microsoft.com'];

  // "https://www.Site.com:8080/path" -> "site.com"; '' when it is not a valid domain
  function normalizeDomain(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const domain = raw.trim().toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .replace(/^www\./, '')
      .split(/[/?#]/)[0]
      .split(':')[0];
    return VALID_DOMAIN.test(domain) ? domain : '';
  }

  function entryMatchesHost(host, item) {
    return !!host && !!item && (host === item || host.endsWith('.' + item));
  }

  function isBlacklisted(host, blacklist) {
    return Array.isArray(blacklist) && blacklist.some(item => entryMatchesHost(host, item));
  }

  function isSupportedUrl(url) {
    if (typeof url === 'string') {
      try { url = new URL(url); } catch (e) { return false; }
    }
    return (url.protocol === 'http:' || url.protocol === 'https:') &&
      !!url.hostname &&
      !UNSUPPORTED_HOSTS.includes(url.hostname) &&
      !(url.hostname === 'chrome.google.com' && url.pathname.startsWith('/webstore'));
  }

  function globalValue(stored, key) {
    if (stored && stored[key] !== undefined) return stored[key];
    if (DEFAULTS[key] !== undefined) return DEFAULTS[key];
    return OVERRIDE_DEFAULTS[key];
  }

  // Stored settings with every missing global filled in from the defaults
  function withDefaults(stored) {
    const out = { ...DEFAULTS, ...(stored || {}) };
    out.blacklist = Array.isArray(out.blacklist) ? [...out.blacklist] : [...DEFAULTS.blacklist];
    out.siteOverrides = out.siteOverrides && typeof out.siteOverrides === 'object' ? { ...out.siteOverrides } : {};
    return out;
  }

  // Only what differs from the global value is kept, so later global changes still apply
  function diffOverride(stored, values) {
    const diff = {};
    for (const key of OVERRIDE_KEYS) {
      if (values[key] !== undefined && values[key] !== globalValue(stored, key)) diff[key] = values[key];
    }
    return diff;
  }

  function hasOverride(stored, host) {
    const o = host && stored && stored.siteOverrides && stored.siteOverrides[host];
    return !!o && Object.keys(o).length > 0;
  }

  // Effective settings for one site: blacklist > site override > global > default
  function resolveForHost(stored, host) {
    const s = withDefaults(stored);
    const override = s.siteOverrides[host] || {};
    const pick = key => override[key] !== undefined ? override[key] : globalValue(s, key);
    const blacklisted = isBlacklisted(host, s.blacklist);
    return {
      enabled: blacklisted ? false : !!pick('enabled'),
      force: !!pick('force'),
      contrast: Number(pick('contrast')),
      brightness: Number(pick('brightness')),
      sepia: Number(pick('sepia')),
      blurEnabled: !!pick('blurEnabled'),
      dimImages: !!pick('dimImages'),
      when: s.when,
      scheduleStart: s.scheduleStart,
      scheduleEnd: s.scheduleEnd,
      blacklisted,
      customized: hasOverride(s, host)
    };
  }

  function minutesOf(time) {
    if (!VALID_TIME.test(time || '')) return null;
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
  }

  // True when `date` falls inside the daily window; windows may cross midnight (19:00-07:00)
  function isWithinSchedule(start, end, date) {
    const s = minutesOf(start);
    const e = minutesOf(end);
    if (s === null || e === null || s === e) return true;
    const now = date.getHours() * 60 + date.getMinutes();
    return s < e ? now >= s && now < e : now >= s || now < e;
  }

  // Milliseconds until the next schedule boundary (start or end), at least one minute
  function msUntilNextBoundary(start, end, date) {
    const now = date.getHours() * 60 + date.getMinutes();
    const candidates = [minutesOf(start), minutesOf(end)].filter(v => v !== null)
      .map(m => ((m - now + 1440) % 1440) || 1440);
    if (!candidates.length) return null;
    const minutes = Math.min(...candidates);
    return Math.max(60000, minutes * 60000 - date.getSeconds() * 1000 - date.getMilliseconds());
  }

  // Brings settings saved by older versions to the current schema
  function migrate(stored) {
    if (!stored || typeof stored !== 'object') return { ...withDefaults(null) };
    const out = withDefaults(stored);
    if (!stored.schemaVersion || stored.schemaVersion < 2) {
      // v1 saved every field of every site it touched; keep only the real differences
      for (const host of Object.keys(out.siteOverrides)) {
        const diff = diffOverride(out, out.siteOverrides[host] || {});
        if (Object.keys(diff).length) out.siteOverrides[host] = diff;
        else delete out.siteOverrides[host];
      }
      out.blacklist = [...new Set(out.blacklist.map(normalizeDomain).filter(Boolean))];
    }
    out.schemaVersion = SCHEMA_VERSION;
    return out;
  }

  // Validates an imported JSON object; returns the migrated settings or throws
  function parseImport(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid');
    const settings = data[STORAGE_KEY] && typeof data[STORAGE_KEY] === 'object' ? data[STORAGE_KEY] : data;
    if (settings.blacklist !== undefined && !Array.isArray(settings.blacklist)) throw new Error('invalid');
    if (settings.siteOverrides !== undefined && (typeof settings.siteOverrides !== 'object' || Array.isArray(settings.siteOverrides))) {
      throw new Error('invalid');
    }
    const clean = {};
    for (const key of Object.keys(DEFAULTS)) {
      if (settings[key] !== undefined) clean[key] = settings[key];
    }
    if (clean.siteOverrides) {
      const overrides = {};
      for (const [host, o] of Object.entries(clean.siteOverrides)) {
        if (!o || typeof o !== 'object') continue;
        const picked = {};
        for (const key of OVERRIDE_KEYS) if (o[key] !== undefined) picked[key] = o[key];
        overrides[host] = picked;
      }
      clean.siteOverrides = overrides;
    }
    if (clean.when && !['always', 'system', 'schedule'].includes(clean.when)) delete clean.when;
    for (const key of ['scheduleStart', 'scheduleEnd']) {
      if (clean[key] !== undefined && minutesOf(clean[key]) === null) delete clean[key];
    }
    return migrate({ ...clean, schemaVersion: settings.schemaVersion || 1 });
  }

  const api = {
    SCHEMA_VERSION, STORAGE_KEY, DEFAULTS, OVERRIDE_KEYS,
    normalizeDomain, entryMatchesHost, isBlacklisted, isSupportedUrl,
    withDefaults, diffOverride, hasOverride, resolveForHost,
    isWithinSchedule, msUntilNextBoundary, migrate, parseImport
  };
  global.SDMSettings = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
