// Fills [data-i18n*] attributes from _locales and exposes t() for the popup and options page
(function (global) {
  function t(key, subs) {
    try {
      return chrome.i18n.getMessage(key, subs) || key;
    } catch (e) {
      return key;
    }
  }

  function applyI18n(root) {
    const scope = root || document;
    scope.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
    for (const attr of ['placeholder', 'title', 'aria-label']) {
      const data = 'data-i18n-' + attr;
      scope.querySelectorAll(`[${data}]`).forEach(el => el.setAttribute(attr, t(el.getAttribute(data))));
    }
    try {
      document.documentElement.lang = chrome.i18n.getUILanguage();
    } catch (e) {}
  }

  global.SDMI18n = { t, applyI18n };
})(globalThis);
