// Reader mode: injected on demand by the popup into the top frame. Running it again closes it.
// Finds the main text of the page, copies a cleaned version into an overlay rendered inside a
// shadow root (isolated from the page's CSS and from the dark theme engine).
(() => {
  const HOST_ID = 'sdm-reader-host';
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    existing.__sdmClose ? existing.__sdmClose() : existing.remove();
    return;
  }

  const t = (key, subs) => {
    try { return chrome.i18n.getMessage(key, subs) || key; } catch (e) { return key; }
  };

  const KEEP_TAGS = new Set([
    'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'FIGURE',
    'FIGCAPTION', 'IMG', 'A', 'EM', 'STRONG', 'B', 'I', 'U', 'S', 'SUB', 'SUP', 'MARK', 'SMALL', 'BR', 'HR',
    'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'DL', 'DT', 'DD', 'SPAN', 'DIV',
    'SECTION', 'ARTICLE', 'PICTURE', 'TIME', 'ABBR', 'Q', 'CITE', 'KBD', 'SAMP', 'VAR', 'DEL', 'INS'
  ]);
  const DROP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'FORM', 'BUTTON', 'INPUT',
    'SELECT', 'TEXTAREA', 'NAV', 'ASIDE', 'FOOTER', 'HEADER', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO', 'DIALOG', 'MENU'
  ]);
  const NOISE = /comment|share|social|related|promo|advert|sponsor|newsletter|subscribe|footer|sidebar|breadcrumb|cookie|popup|modal|banner|menu|nav/i;

  function textLength(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim().length;
  }

  function isHidden(el) {
    const cs = getComputedStyle(el);
    return cs.display === 'none' || cs.visibility === 'hidden';
  }

  // Paragraph-density scoring: every paragraph votes for its parent and grandparent
  function findMainContent() {
    const scores = new Map();
    for (const p of document.querySelectorAll('p, pre, blockquote, li')) {
      const len = textLength(p);
      if (len < 60 || isHidden(p)) continue;
      const links = [...p.querySelectorAll('a')].reduce((sum, a) => sum + textLength(a), 0);
      if (links / len > 0.5) continue;
      const score = 1 + Math.min(len / 100, 3) + ((p.textContent.match(/,/g) || []).length * 0.1);
      const parent = p.parentElement;
      const grand = parent && parent.parentElement;
      if (parent) scores.set(parent, (scores.get(parent) || 0) + score);
      if (grand) scores.set(grand, (scores.get(grand) || 0) + score / 2);
    }
    let best = null;
    let bestScore = 0;
    for (const [el, score] of scores) {
      const signature = `${el.id} ${el.className && typeof el.className === 'string' ? el.className : ''}`;
      const adjusted = NOISE.test(signature) ? score * 0.3 : score;
      if (adjusted > bestScore) { best = el; bestScore = adjusted; }
    }
    if (!best) return document.querySelector('article, main, [role=main]') || document.body;
    // Prefer a semantic container when the best block sits inside one
    const semantic = best.closest('article, main, [role=main]');
    return semantic && textLength(semantic) < textLength(best) * 2.5 ? semantic : best;
  }

  function absoluteUrl(value) {
    try { return new URL(value, location.href).href; } catch (e) { return ''; }
  }

  function clean(node, out) {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        out.appendChild(document.createTextNode(child.textContent));
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const tag = child.tagName;
      if (DROP_TAGS.has(tag) || child.getAttribute('aria-hidden') === 'true' || child.hidden) continue;
      const signature = `${child.id} ${typeof child.className === 'string' ? child.className : ''}`;
      if (tag !== 'P' && NOISE.test(signature) && textLength(child) < 400) continue;
      if (!KEEP_TAGS.has(tag)) {
        clean(child, out);
        continue;
      }
      let copy;
      if (tag === 'IMG') {
        const src = absoluteUrl(child.currentSrc || child.src || child.getAttribute('data-src') || '');
        if (!src || /^data:image\/gif/.test(src) || (child.naturalWidth && child.naturalWidth < 48)) continue;
        copy = document.createElement('img');
        copy.src = src;
        copy.alt = child.alt || '';
        copy.loading = 'lazy';
      } else if (tag === 'PICTURE') {
        const img = child.querySelector('img');
        if (img) clean({ childNodes: [img] }, out);
        continue;
      } else {
        copy = document.createElement(['DIV', 'SECTION', 'ARTICLE', 'SPAN'].includes(tag) ? (tag === 'SPAN' ? 'span' : 'div') : tag.toLowerCase());
        if (tag === 'A') {
          const href = absoluteUrl(child.getAttribute('href') || '');
          if (/^https?:/.test(href)) {
            copy.href = href;
            copy.target = '_blank';
            copy.rel = 'noopener noreferrer';
          }
        }
        if ((tag === 'TD' || tag === 'TH') && child.colSpan > 1) copy.colSpan = child.colSpan;
        clean(child, copy);
        if (!copy.textContent.trim() && !copy.querySelector('img') && !['BR', 'HR'].includes(tag)) continue;
      }
      out.appendChild(copy);
    }
    return out;
  }

  function pageTitle(main) {
    const h1 = main.querySelector('h1') || document.querySelector('h1');
    const og = document.querySelector('meta[property="og:title"]');
    return (h1 && h1.textContent.trim()) || (og && og.content) || document.title;
  }

  const main = findMainContent();
  const title = pageTitle(main);
  const content = clean(main, document.createElement('div'));
  // The title is shown in the header; drop a leading duplicate
  const firstHeading = content.querySelector('h1');
  if (firstHeading && firstHeading.textContent.trim() === title.trim()) firstHeading.remove();
  const words = (content.textContent.trim().match(/\S+/g) || []).length;
  const minutes = Math.max(1, Math.round(words / 220));

  const PREF_KEY = 'sdm_reader_prefs';
  const prefs = { size: 19, theme: 'dark' };

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;';
  const shadow = host.attachShadow({ mode: 'closed' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .reader {
        position: fixed; inset: 0; overflow-y: auto;
        font-family: Charter, "Iowan Old Style", Georgia, Cambria, "Times New Roman", serif;
        line-height: 1.7;
        -webkit-font-smoothing: antialiased;
      }
      .reader[data-theme="dark"] { --bg: #16171a; --fg: #e4e4e7; --muted: #a1a1aa; --link: #93c5fd; --rule: #2e3036; --code: #222429; }
      .reader[data-theme="sepia"] { --bg: #f4ecd8; --fg: #433422; --muted: #7a6a55; --link: #8a4b0f; --rule: #dccfb4; --code: #eadfc6; }
      .reader[data-theme="light"] { --bg: #ffffff; --fg: #1f2328; --muted: #57606a; --link: #0969da; --rule: #d8dee4; --code: #f3f4f6; }
      .reader { background: var(--bg); color: var(--fg); }
      .bar {
        position: sticky; top: 0; display: flex; gap: 8px; justify-content: flex-end; align-items: center;
        padding: 10px 16px; background: var(--bg); border-bottom: 1px solid var(--rule);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 13px;
      }
      .bar .meta { margin-right: auto; color: var(--muted); }
      button {
        font: inherit; color: var(--fg); background: transparent; border: 1px solid var(--rule);
        border-radius: 6px; padding: 5px 10px; cursor: pointer; min-width: 34px;
      }
      button:hover { border-color: var(--muted); }
      button[aria-pressed="true"] { border-color: var(--link); color: var(--link); }
      button:focus-visible { outline: 2px solid var(--link); outline-offset: 2px; }
      article { max-width: 680px; margin: 0 auto; padding: 32px 20px 96px; font-size: var(--size); }
      h1.title { font-size: 1.9em; line-height: 1.25; margin: 0 0 8px; }
      .source { color: var(--muted); font-size: .8em; margin-bottom: 32px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
      .source a { color: inherit; }
      h1, h2, h3, h4, h5, h6 { line-height: 1.3; margin: 1.6em 0 .6em; }
      p, ul, ol, blockquote, pre, figure, table, dl { margin: 0 0 1.1em; }
      a { color: var(--link); }
      img { max-width: 100%; height: auto; border-radius: 4px; display: block; margin: 1em auto; }
      figcaption { color: var(--muted); font-size: .85em; text-align: center; }
      blockquote { border-left: 3px solid var(--rule); padding-left: 1em; color: var(--muted); margin-left: 0; }
      pre, code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .85em; background: var(--code); border-radius: 4px; }
      pre { padding: 12px; overflow-x: auto; }
      code { padding: .1em .3em; }
      pre code { padding: 0; background: none; }
      table { border-collapse: collapse; width: 100%; font-size: .9em; display: block; overflow-x: auto; }
      td, th { border: 1px solid var(--rule); padding: 6px 8px; text-align: left; }
      hr { border: none; border-top: 1px solid var(--rule); }
      @media (prefers-reduced-motion: no-preference) { .reader { scroll-behavior: smooth; } }
    </style>
    <div class="reader" role="dialog" aria-modal="true">
      <div class="bar">
        <span class="meta"></span>
        <button type="button" data-action="smaller"></button>
        <button type="button" data-action="larger"></button>
        <button type="button" data-theme="light"></button>
        <button type="button" data-theme="sepia"></button>
        <button type="button" data-theme="dark"></button>
        <button type="button" data-action="close"></button>
      </div>
      <article>
        <h1 class="title"></h1>
        <div class="source"></div>
        <div class="content"></div>
      </article>
    </div>`;

  const reader = shadow.querySelector('.reader');
  reader.setAttribute('aria-label', t('readerMode'));
  shadow.querySelector('.meta').textContent = t('readerMinutes', [String(minutes)]);
  const buttons = {
    smaller: shadow.querySelector('[data-action="smaller"]'),
    larger: shadow.querySelector('[data-action="larger"]'),
    close: shadow.querySelector('[data-action="close"]')
  };
  buttons.smaller.textContent = 'A−';
  buttons.smaller.setAttribute('aria-label', t('readerSmaller'));
  buttons.larger.textContent = 'A+';
  buttons.larger.setAttribute('aria-label', t('readerLarger'));
  buttons.close.textContent = '✕';
  buttons.close.setAttribute('aria-label', t('readerClose'));
  buttons.close.title = t('readerClose');
  for (const [theme, key] of [['light', 'readerThemeLight'], ['sepia', 'readerThemeSepia'], ['dark', 'readerThemeDark']]) {
    const button = shadow.querySelector(`button[data-theme="${theme}"]`);
    button.textContent = t(key);
  }

  shadow.querySelector('.title').textContent = title;
  const source = shadow.querySelector('.source');
  const link = document.createElement('a');
  link.href = location.href;
  link.textContent = location.hostname;
  source.appendChild(link);
  shadow.querySelector('.content').appendChild(content);

  function applyPrefs() {
    reader.dataset.theme = prefs.theme;
    reader.style.setProperty('--size', prefs.size + 'px');
    shadow.querySelectorAll('button[data-theme]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === prefs.theme)));
  }

  function savePrefs() {
    try { chrome.storage.local.set({ [PREF_KEY]: prefs }); } catch (e) {}
  }

  shadow.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    if (button.dataset.theme) prefs.theme = button.dataset.theme;
    else if (button.dataset.action === 'smaller') prefs.size = Math.max(14, prefs.size - 1);
    else if (button.dataset.action === 'larger') prefs.size = Math.min(28, prefs.size + 1);
    else if (button.dataset.action === 'close') return close();
    applyPrefs();
    savePrefs();
  });

  const previousOverflow = document.documentElement.style.overflow;
  const previousFocus = document.activeElement;

  function onKey(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  }

  function close() {
    document.removeEventListener('keydown', onKey, true);
    document.documentElement.style.overflow = previousOverflow;
    host.remove();
    if (previousFocus && previousFocus.focus) previousFocus.focus();
  }
  host.__sdmClose = close;

  document.addEventListener('keydown', onKey, true);
  document.documentElement.style.overflow = 'hidden';
  applyPrefs();
  (document.body || document.documentElement).appendChild(host);
  reader.tabIndex = -1;
  reader.focus();

  try {
    chrome.storage.local.get(PREF_KEY, result => {
      const saved = result && result[PREF_KEY];
      if (saved) {
        if (['dark', 'sepia', 'light'].includes(saved.theme)) prefs.theme = saved.theme;
        if (Number.isFinite(saved.size)) prefs.size = Math.min(28, Math.max(14, saved.size));
        applyPrefs();
      }
    });
  } catch (e) {}
})();
