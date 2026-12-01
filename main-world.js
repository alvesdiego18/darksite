// Runs in the page's own JS world (content scripts cannot see page-created shadow roots or
// CSSOM edits as they happen). Only sets attributes and dispatches DOM events, which the
// isolated content script listens to:
// - marks every shadow host so content.js can adopt roots attached late;
// - "sdm:styles" on document when stylesheets are edited through the CSSOM (CSS-in-JS);
// - "sdm:navigate" on window when a single-page app changes its URL.
(() => {
  const framesOnly = window.__sdmFramesOnly === true;
  try { delete window.__sdmFramesOnly; } catch (e) {}
  if (framesOnly && window.top === window) return;
  if (window.__sdmMainPatched) return;
  Object.defineProperty(window, '__sdmMainPatched', { value: true });

  function patch(proto, name, wrap) {
    const original = proto && proto[name];
    if (typeof original !== 'function') return;
    const patched = wrap(original);
    Object.defineProperty(patched, 'toString', { value: () => original.toString() });
    Object.defineProperty(proto, name, { value: patched, writable: true, configurable: true });
  }

  patch(Element.prototype, 'attachShadow', original => function attachShadow(init) {
    const shadowRoot = original.call(this, init);
    try { this.setAttribute('data-sdm-host', ''); } catch (e) {}
    return shadowRoot;
  });

  // Coalesced: libraries can insert hundreds of rules in one render
  let stylesPending = false;
  function notifyStyles() {
    if (stylesPending) return;
    stylesPending = true;
    setTimeout(() => {
      stylesPending = false;
      document.dispatchEvent(new Event('sdm:styles'));
    }, 50);
  }

  for (const name of ['insertRule', 'deleteRule', 'replace', 'replaceSync']) {
    patch(CSSStyleSheet.prototype, name, original => function () {
      const result = original.apply(this, arguments);
      notifyStyles();
      return result;
    });
  }

  let lastPath = location.pathname + location.search;
  function notifyNavigation() {
    const path = location.pathname + location.search;
    if (path === lastPath) return;
    lastPath = path;
    window.dispatchEvent(new Event('sdm:navigate'));
  }

  for (const name of ['pushState', 'replaceState']) {
    patch(History.prototype, name, original => function () {
      const result = original.apply(this, arguments);
      try { notifyNavigation(); } catch (e) {}
      return result;
    });
  }
})();
