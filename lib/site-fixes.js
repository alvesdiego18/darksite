// Per-site CSS, injected by content.js only on the matching host (and its subdomains).
// Every rule must be gated on :root:not([data-sdm-off]) so turning the theme off removes it.
// Add a site here only after checking it in a real browser: a wrong fix is worse than none.
(function (global) {
  const SITE_FIXES = [
    {
      // Sheets and Docs paint the grid/page on <canvas>, which the engine cannot recolor
      hosts: ['docs.google.com'],
      css: `
        :root:not([data-sdm-off]) :is(.grid-container, .waffle-canvas-container, #grid-table-container, .docs-editor-container) canvas {
          filter: invert(90%) hue-rotate(180deg) !important;
        }
        :root:not([data-sdm-off]) :is(.formula-bar-separator, .grid-bottom-bar, .docs-sheet-tab-slider, .docs-material-gm-dialog, #formula-bar, .t-cell-editor-container) {
          background-color: #1a1c20 !important;
          border-color: rgba(255, 255, 255, 0.1) !important;
        }
        :root:not([data-sdm-off]) .docs-sheet-tab {
          background-color: #21242b !important;
          color: #e5e7eb !important;
        }
      `
    }
  ];

  function cssForHost(host) {
    return SITE_FIXES
      .filter(fix => fix.hosts.some(h => host === h || host.endsWith('.' + h)))
      .map(fix => fix.css)
      .join('\n');
  }

  const api = { SITE_FIXES, cssForHost };
  global.SDMSiteFixes = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
