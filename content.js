(() => {
  // Injected by the frames-only registration (see lib/frames-only.js): top-level pages of
  // excluded sites stop here, before doing anything
  const framesOnly = globalThis.__sdmFramesOnly === true;
  delete globalThis.__sdmFramesOnly;
  if (framesOnly && window.top === window) return;

  if (window.__sdmLoaded) return;
  window.__sdmLoaded = true;

  const C = globalThis.SDMColor;
  const S = globalThis.SDMSettings;
  const F = globalThis.SDMSiteFixes;
  if (!C || !S) return;

  const {
    parseColor, luminance, contrastRatio, toCss, darkBackground, lightText, darkBorder,
    rewriteGradient, rewriteShadow, LIGHT_BG_Y, LIGHT_BORDER_Y, DARK_BG_Y, MIN_TEXT_CONTRAST, BASE_BG_Y
  } = C;

  const HTML_NS = 'http://www.w3.org/1999/xhtml';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const OUR_ATTRS = ['data-sdm-bg', 'data-sdm-fg', 'data-sdm-bd', 'data-sdm-sh', 'data-sdm-pb', 'data-sdm-pa', 'data-sdm-sv'];
  const SHADOW_HOST_ATTR = 'data-sdm-host'; // set by main-world.js when a shadow root is attached
  const ICON_ATTR = 'data-sdm-inv';
  const READER_HOST_ID = 'sdm-reader-host';
  const SKIP_TAGS = new Set([
    'HTML', 'HEAD', 'BODY', 'TITLE', 'META', 'LINK', 'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE',
    'IMG', 'VIDEO', 'AUDIO', 'PICTURE', 'SOURCE', 'TRACK', 'CANVAS', 'IFRAME', 'EMBED', 'OBJECT',
    'BR', 'WBR', 'INPUT', 'TEXTAREA', 'SELECT', 'OPTION'
  ]);
  const SVG_SHAPES = new Set(['path', 'circle', 'rect', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'use']);

  const MAX_ICON_SIZE = 64;
  const MAX_RULES = 8000;
  const RECHECK_THROTTLE_MS = 300;
  const DESCENDANT_RECHECK_LIMIT = 400;

  const OBSERVER_OPTIONS = { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', SHADOW_HOST_ATTR] };

  const isTopFrame = window.top === window;
  const root = document.documentElement;
  if (!root) return;

  // Frames wait for the settings before painting dark: the base stylesheet is registered by
  // the frame's own URL, while the decision belongs to the top-level site
  if (!isTopFrame) root.setAttribute('data-sdm-off', '');

  const currentHostname = resolveTopHostname();
  const siteFixCss = F ? F.cssForHost(currentHostname) : '';

  // Frames follow the decision made for the top-level site
  function resolveTopHostname() {
    try {
      if (isTopFrame) return location.hostname;
      const ancestors = location.ancestorOrigins;
      if (ancestors && ancestors.length) return new URL(ancestors[ancestors.length - 1]).hostname;
    } catch (e) {}
    return location.hostname;
  }

  function extensionAlive() {
    try { return typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id; } catch (e) { return false; }
  }

  function sendToBackground(message) {
    if (!extensionAlive()) return Promise.resolve(null);
    try {
      return chrome.runtime.sendMessage(message).catch(() => null);
    } catch (e) {
      return Promise.resolve(null);
    }
  }

  // ---------------------------------------------------------------------------
  // Generated rules: one attribute value per resulting color
  // ---------------------------------------------------------------------------

  const varsStyle = document.createElement('style');
  varsStyle.id = 'sdm-vars';
  const colorStyle = document.createElement('style');
  colorStyle.id = 'sdm-colors';
  const shadowSheet = new CSSStyleSheet();

  // While an element is analyzed its transitions are off: otherwise getComputedStyle returns
  // mid-animation colors (e.g. Tailwind's transition-all) and the result lands as a fade
  const NO_TRANSITION_ATTR = 'data-sdm-nt';
  const NO_TRANSITION_RULE = '[data-sdm-nt], [data-sdm-nt]::before, [data-sdm-nt]::after { transition: none !important; }';
  const ICON_RULE = `[${ICON_ATTR}] { filter: invert(1) hue-rotate(180deg) !important; }`;
  shadowSheet.replaceSync(NO_TRANSITION_RULE + '\n' + ICON_RULE);

  const ruleIds = new Map();
  const pendingRules = [];
  let ruleCount = 0;
  let ruleCapWarned = false;
  let rulesText = NO_TRANSITION_RULE + '\n';

  function ensureStyles() {
    const parent = document.head || root;
    if (!parent) return;
    if (!varsStyle.isConnected) parent.appendChild(varsStyle);
    if (!colorStyle.isConnected) {
      // Rules added via insertRule are lost when the element is detached; rebuild from text
      colorStyle.textContent = rulesText;
      parent.appendChild(colorStyle);
    }
  }

  const PSEUDO_SUFFIX = { pb: '::before', pa: '::after' };

  function ruleId(kind, decl) {
    const key = kind + '|' + decl;
    let id = ruleIds.get(key);
    if (!id) {
      if (ruleCount >= MAX_RULES) {
        if (!ruleCapWarned) {
          ruleCapWarned = true;
          console.warn(`[SDM] ${MAX_RULES} color rules generated on this page; new colors are left as they are`);
        }
        return null;
      }
      id = String(++ruleCount);
      ruleIds.set(key, id);
      // :is() with an impossible id selector raises specificity so page !important rules rarely win
      pendingRules.push(`:is([data-sdm-${kind}="${id}"], #sdm-none#sdm-none)${PSEUDO_SUFFIX[kind] || ''} { ${decl} }`);
    }
    return id;
  }

  function flushRules() {
    if (!pendingRules.length) return;
    const sheet = colorStyle.sheet;
    for (const rule of pendingRules) {
      const gated = ':root:not([data-sdm-off]) ' + rule;
      rulesText += gated + '\n';
      try { if (sheet) sheet.insertRule(gated, sheet.cssRules.length); } catch (e) {}
      try { shadowSheet.insertRule(rule, shadowSheet.cssRules.length); } catch (e) {}
    }
    pendingRules.length = 0;
  }

  // ---------------------------------------------------------------------------
  // Element analysis (read phase) and commit (write phase)
  // ---------------------------------------------------------------------------

  let seen = new WeakSet();
  let bgYMap = new WeakMap(); // element -> luminance of the background it ends up painted on (NaN: an image)
  let lastAnalyzed = new WeakMap();
  let inlineSignature = new WeakMap();
  let svgPolicy = new WeakMap(); // <svg> -> true when it is a dark monochrome icon we may recolor

  function parentOf(el) {
    if (el.parentElement) return el.parentElement;
    const parent = el.parentNode;
    return parent && parent.host ? parent.host : null;
  }

  // Thin boxes (1px dividers drawn with background-color) need border-like contrast,
  // otherwise they vanish against the dark page
  function isThin(cs) {
    return parseFloat(cs.height) <= 3 || parseFloat(cs.width) <= 3;
  }

  // A photo or illustration behind text: its luminance is unknown, so text on it is left alone
  function isImageBackground(cs, image) {
    if (!image || !image.includes('url(')) return false;
    return (parseFloat(cs.width) || 0) >= 120 && (parseFloat(cs.height) || 0) >= 60;
  }

  // Background declarations for an element or pseudo-element; y is the luminance it ends up
  // painted with (undefined when not opaque, so descendants inherit from ancestors; NaN when
  // a large image is painted behind it)
  function backgroundInfo(cs) {
    let decl = '';
    let gradientY;
    let colorY;

    const image = cs.backgroundImage;
    const hasImage = image && image !== 'none';
    if (hasImage) {
      const gradient = rewriteGradient(image);
      if (gradient) {
        decl += `background-image: ${gradient.css} !important; `;
        gradientY = gradient.y;
      }
    }

    const bg = parseColor(cs.backgroundColor);
    if (bg) {
      let painted = bg;
      if (bg.a >= 0.15 && luminance(bg) > LIGHT_BG_Y) {
        painted = isThin(cs) ? darkBorder(bg) : darkBackground(bg);
        decl += `background-color: ${toCss(painted)} !important; `;
      }
      if (bg.a >= 0.5) colorY = luminance(painted);
    }

    let y = gradientY !== undefined ? gradientY : colorY;
    if (hasImage && isImageBackground(cs, image)) y = NaN;
    return { decl, y };
  }

  function borderDecl(cs) {
    let decl = '';
    for (const side of ['top', 'right', 'bottom', 'left']) {
      if (cs.getPropertyValue(`border-${side}-width`) === '0px') continue;
      const bc = parseColor(cs.getPropertyValue(`border-${side}-color`));
      if (bc && luminance(bc) > LIGHT_BORDER_Y) {
        decl += `border-${side}-color: ${toCss(darkBorder(bc))} !important; `;
      }
    }
    return decl;
  }

  function shadowDecl(cs) {
    let decl = '';
    const box = rewriteShadow(cs.boxShadow);
    if (box) decl += `box-shadow: ${box} !important; `;
    const text = rewriteShadow(cs.textShadow);
    if (text) decl += `text-shadow: ${text} !important; `;
    return decl;
  }

  function needsLightening(c, bgY, minContrast) {
    return c && bgY < DARK_BG_Y && contrastRatio(luminance(c), bgY) < minContrast;
  }

  function textDecl(cs, bgY) {
    const fg = parseColor(cs.color);
    return needsLightening(fg, bgY, MIN_TEXT_CONTRAST) ? `color: ${toCss(lightText(fg))} !important; ` : '';
  }

  // ::before / ::after: dividers, fade overlays, icon fonts
  function pseudoDecl(el, which, bgY) {
    const pcs = getComputedStyle(el, which);
    const content = pcs.content;
    if (!content || content === 'none' || content === 'normal') return '';
    const own = backgroundInfo(pcs);
    return own.decl + borderDecl(pcs) + shadowDecl(pcs) + textDecl(pcs, own.y !== undefined ? own.y : bgY);
  }

  function inheritedBackgroundY(el) {
    const chain = [];
    let y = BASE_BG_Y;
    for (let p = parentOf(el); p && p !== root && p !== document.body; p = parentOf(p)) {
      const known = bgYMap.get(p);
      if (known !== undefined) { y = known; break; }
      if (p.namespaceURI !== HTML_NS) continue;
      const own = backgroundInfo(getComputedStyle(p)).y;
      chain.push(p);
      if (own !== undefined) { y = own; break; }
    }
    for (const p of chain) bgYMap.set(p, y);
    return y;
  }

  function analyzeHtml(el) {
    const cs = getComputedStyle(el);
    const bg = backgroundInfo(cs);
    const bgY = bg.y !== undefined ? bg.y : inheritedBackgroundY(el);
    bgYMap.set(el, bgY);

    return {
      el,
      bgY,
      bg: bg.decl,
      fg: textDecl(cs, bgY),
      border: borderDecl(cs),
      shadow: shadowDecl(cs),
      before: pseudoDecl(el, '::before', bgY),
      after: pseudoDecl(el, '::after', bgY)
    };
  }

  // Inline SVG icons drawn with a fixed dark fill vanish on the dark page. Only SVGs whose
  // every fill/stroke is dark are recolored, so illustrations and charts are left untouched.
  function isRecolorableSvg(svg) {
    let policy = svgPolicy.get(svg);
    if (policy !== undefined) return policy;
    policy = true;
    const shapes = svg.querySelectorAll('path, circle, rect, ellipse, line, polyline, polygon, text, use');
    if (!shapes.length || shapes.length > 60) policy = false;
    for (let i = 0; policy && i < shapes.length; i++) {
      const cs = getComputedStyle(shapes[i]);
      for (const paint of [cs.fill, cs.stroke]) {
        if (!paint || paint === 'none') continue;
        const c = parseColor(paint);
        if (!c || luminance(c) > 0.15) { policy = false; break; }
      }
    }
    svgPolicy.set(svg, policy);
    return policy;
  }

  function analyzeSvg(el) {
    const svg = el.ownerSVGElement;
    if (!svg || !isRecolorableSvg(svg)) return { el };
    const bgY = inheritedBackgroundY(el);
    const cs = getComputedStyle(el);
    let decl = '';
    const fill = parseColor(cs.fill);
    if (needsLightening(fill, bgY, 3)) decl += `fill: ${toCss(lightText(fill))} !important; `;
    const stroke = parseColor(cs.stroke);
    if (needsLightening(stroke, bgY, 3)) decl += `stroke: ${toCss(lightText(stroke))} !important; `;
    return { el, svg: decl };
  }

  function analyze(el) {
    return el.namespaceURI === SVG_NS ? analyzeSvg(el) : analyzeHtml(el);
  }

  function clearAttrs(el) {
    for (const attr of OUR_ATTRS) el.removeAttribute(attr);
  }

  function setRule(el, attr, kind, decl) {
    if (!decl) return;
    const id = ruleId(kind, decl);
    if (id) el.setAttribute(attr, id);
  }

  function commit(r) {
    const el = r.el;
    setRule(el, 'data-sdm-bg', 'bg', r.bg);
    setRule(el, 'data-sdm-fg', 'fg', r.fg);
    setRule(el, 'data-sdm-bd', 'bd', r.border);
    setRule(el, 'data-sdm-sh', 'sh', r.shadow);
    setRule(el, 'data-sdm-pb', 'pb', r.before);
    setRule(el, 'data-sdm-pa', 'pa', r.after);
    setRule(el, 'data-sdm-sv', 'sv', r.svg);
  }

  function shouldScan(el) {
    if (el.namespaceURI === HTML_NS) return !SKIP_TAGS.has(el.tagName);
    return el.namespaceURI === SVG_NS && SVG_SHAPES.has(el.localName);
  }

  function signatureOf(el) {
    const s = el.style;
    if (!s) return '';
    return [s.color, s.background, s.backgroundColor, s.backgroundImage, s.borderColor, s.boxShadow, s.fill, s.stroke].join('|');
  }

  // When an element's background changes, text below it was measured against the old one
  function markDescendantsDirty(el) {
    const all = el.getElementsByTagName('*');
    const n = Math.min(all.length, DESCENDANT_RECHECK_LIMIT);
    for (let i = 0; i < n; i++) {
      const d = all[i];
      if (seen.has(d)) {
        bgYMap.delete(d);
        dirty.add(d);
      }
    }
  }

  // Runs the write/read/write cycle on a batch of elements
  function processBatch(batch) {
    const previousY = batch.map(el => bgYMap.get(el));
    // Writes, then reads, then writes: one style recalculation for the reads and one to
    // settle the new colors before transitions are restored
    for (const el of batch) {
      el.setAttribute(NO_TRANSITION_ATTR, '');
      clearAttrs(el);
      bgYMap.delete(el);
    }
    const now = performance.now();
    const results = batch.map(analyze);
    results.forEach(commit);
    flushRules();
    getComputedStyle(batch[0]).color;
    for (const el of batch) el.removeAttribute(NO_TRANSITION_ATTR);

    results.forEach((r, i) => {
      lastAnalyzed.set(r.el, now);
      inlineSignature.set(r.el, signatureOf(r.el));
      const before = previousY[i];
      if (before !== undefined && r.bgY !== undefined && !Object.is(before, r.bgY) &&
          !(Math.abs(before - r.bgY) < 0.05) && r.el.firstElementChild) {
        markDescendantsDirty(r.el);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Small dark icons in <img>: decoded by the service worker (it can read cross-origin pixels)
  // ---------------------------------------------------------------------------

  const iconChecked = new WeakSet();

  function checkIcon(img) {
    if (iconChecked.has(img)) return;
    if (!img.complete) {
      img.addEventListener('load', () => { if (active) checkIcon(img); }, { once: true });
      return;
    }
    const w = img.width;
    const h = img.height;
    const src = img.currentSrc || img.src;
    if (!src || !w || !h || w > MAX_ICON_SIZE || h > MAX_ICON_SIZE) return;
    iconChecked.add(img);
    const bgY = inheritedBackgroundY(img);
    if (!(bgY < DARK_BG_Y)) return;
    sendToBackground({ type: 'SDM_CHECK_ICON', url: src }).then(res => {
      if (res && res.darkIcon && active && img.isConnected) img.setAttribute(ICON_ATTR, '');
    });
  }

  // ---------------------------------------------------------------------------
  // Shadow DOM
  // ---------------------------------------------------------------------------

  let shadowRoots = new WeakSet();

  function getShadowRoot(el, anyTag) {
    if (el.shadowRoot) return el.shadowRoot;
    if ((anyTag || el.tagName.includes('-')) && typeof chrome !== 'undefined' && chrome.dom && chrome.dom.openOrClosedShadowRoot) {
      try { return chrome.dom.openOrClosedShadowRoot(el); } catch (e) {}
    }
    return null;
  }

  function attachShadowRoot(sr) {
    if (shadowRoots.has(sr)) return;
    shadowRoots.add(sr);
    try {
      if (!sr.adoptedStyleSheets.includes(shadowSheet)) {
        sr.adoptedStyleSheets = [...sr.adoptedStyleSheets, shadowSheet];
      }
    } catch (e) {}
    if (observer) observer.observe(sr, OBSERVER_OPTIONS);
    enqueueTree(sr);
  }

  // ---------------------------------------------------------------------------
  // Scheduler: work runs in requestAnimationFrame, before paint, in time-boxed chunks.
  // Subtrees are walked lazily with TreeWalkers, so a huge insertion never builds a big array.
  // ---------------------------------------------------------------------------

  const CHUNK_SIZE = 64;
  let walkers = [];
  let dirty = new Set();
  let throttled = new Set();
  let throttleTimer = null;
  let frameScheduled = false;
  let initialPassPending = false;

  function enqueueTree(node) {
    walkers.push({ walker: document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT), node, started: false });
    schedule();
  }

  function nextQueued() {
    while (walkers.length) {
      const entry = walkers[0];
      let next;
      if (!entry.started) {
        entry.started = true;
        next = entry.node.nodeType === 1 ? entry.node : entry.walker.nextNode();
      } else {
        next = entry.walker.nextNode();
      }
      if (next) return next;
      walkers.shift();
    }
    return null;
  }

  let frameHandle = 0;
  let fallbackTimer = null;

  // rAF runs right before paint; the timer keeps the queue moving where rAF is
  // throttled (background tabs, hidden frames)
  function schedule() {
    if (frameScheduled || !active) return;
    frameScheduled = true;
    frameHandle = requestAnimationFrame(runFrame);
    fallbackTimer = setTimeout(runFrame, 100);
  }

  function hasWork() {
    return dirty.size > 0 || walkers.length > 0;
  }

  function runFrame() {
    cancelAnimationFrame(frameHandle);
    clearTimeout(fallbackTimer);
    frameScheduled = false;
    if (!active) return;
    ensureStyles();

    const deadline = performance.now() + (initialPassPending ? 14 : 6);
    do {
      processChunk();
    } while (hasWork() && performance.now() < deadline);
    flushRules();

    if (hasWork()) {
      schedule();
    } else if (initialPassPending) {
      initialPassPending = false;
      releaseBlur();
    }
  }

  function scheduleThrottled() {
    if (throttleTimer) return;
    throttleTimer = setTimeout(() => {
      throttleTimer = null;
      for (const el of throttled) dirty.add(el);
      throttled.clear();
      schedule();
    }, RECHECK_THROTTLE_MS);
  }

  function processChunk() {
    const batch = [];
    const now = performance.now();

    for (const el of dirty) {
      dirty.delete(el);
      if (!el.isConnected || !shouldScan(el)) continue;
      // Elements animated through inline styles would otherwise be re-analyzed every frame
      if (now - (lastAnalyzed.get(el) || -Infinity) < RECHECK_THROTTLE_MS) {
        throttled.add(el);
        scheduleThrottled();
        continue;
      }
      batch.push(el);
      if (batch.length >= CHUNK_SIZE) break;
    }

    while (batch.length < CHUNK_SIZE) {
      const el = nextQueued();
      if (!el) break;
      if (seen.has(el) || !el.isConnected) continue;
      seen.add(el);
      if (el.id === READER_HOST_ID) continue; // reader mode styles itself
      const sr = getShadowRoot(el);
      if (sr) attachShadowRoot(sr);
      if (el.tagName === 'IMG') checkIcon(el);
      else if (shouldScan(el)) batch.push(el);
    }

    if (batch.length) processBatch(batch);
  }

  // Hover, focus and pressed states change colors without any DOM mutation: re-analyze the
  // element under the pointer (and its closest ancestors) right away, before the next paint
  function interactiveChain(target) {
    const chain = [];
    for (let el = target; el && el !== root && el !== document.body && chain.length < 3; el = parentOf(el)) {
      if (el.nodeType === 1 && seen.has(el) && shouldScan(el)) chain.push(el);
    }
    return chain;
  }

  function onStateEnter(e) {
    if (!active || !scanStarted) return;
    const chain = interactiveChain(e.composedPath ? e.composedPath()[0] : e.target);
    if (chain.length) processBatch(chain);
  }

  function onStateLeave(e) {
    if (!active || !scanStarted) return;
    const chain = interactiveChain(e.composedPath ? e.composedPath()[0] : e.target);
    if (!chain.length) return;
    // The state is only settled after this event: analyze on the next frame
    requestAnimationFrame(() => { if (active) processBatch(chain.filter(el => el.isConnected)); });
  }

  const STATE_LISTENERS = [
    ['pointerover', onStateEnter], ['focusin', onStateEnter], ['pointerdown', onStateEnter],
    ['pointerout', onStateLeave], ['focusout', onStateLeave], ['pointerup', onStateLeave]
  ];

  function setStateListeners(on) {
    for (const [type, fn] of STATE_LISTENERS) {
      if (on) document.addEventListener(type, fn, { capture: true, passive: true });
      else document.removeEventListener(type, fn, { capture: true });
    }
  }

  // ---------------------------------------------------------------------------
  // Mutation tracking
  // ---------------------------------------------------------------------------

  let observer = null;

  function isOurStyle(node) {
    return node.id === 'sdm-vars' || node.id === 'sdm-colors';
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(records => {
      let stylesChanged = false;
      for (const record of records) {
        const target = record.target;
        if (record.type === 'childList') {
          if (target.nodeName === 'STYLE' && !isOurStyle(target)) stylesChanged = true;
          for (const node of record.addedNodes) {
            if (node.nodeType !== 1) continue;
            if (node.nodeName === 'STYLE' && !isOurStyle(node)) stylesChanged = true;
            enqueueTree(node);
          }
        } else if (record.attributeName === SHADOW_HOST_ATTR) {
          // Shadow root attached after the host was scanned (e.g. custom element upgraded late)
          const sr = getShadowRoot(target, true);
          if (sr) attachShadowRoot(sr);
        } else if (seen.has(target)) {
          if (record.attributeName === 'style') {
            // Inline style changes that do not touch colors (transform, opacity, position) are ignored
            const sig = signatureOf(target);
            if (sig === inlineSignature.get(target)) continue;
            inlineSignature.set(target, sig);
          } else if (target.namespaceURI === SVG_NS && target.localName === 'svg') {
            svgPolicy.delete(target);
          }
          dirty.add(target);
        }
      }
      if (!colorStyle.isConnected || !varsStyle.isConnected) ensureStyles();
      if (stylesChanged) requestFullRecheck();
      schedule();
    });
    observer.observe(root, OBSERVER_OPTIONS);
  }

  function stopObserver() {
    if (observer) observer.disconnect();
    observer = null;
  }

  // Stylesheets that finish loading after the first pass change the colors already analyzed.
  // Bursts (CSS-in-JS libraries insert rules on every render) are coalesced, at most once a second.
  let recheckTimer = null;
  let lastRecheck = 0;
  function requestFullRecheck() {
    if (!active || !scanStarted || recheckTimer) return;
    const wait = Math.max(150, 1000 - (performance.now() - lastRecheck));
    recheckTimer = setTimeout(() => {
      recheckTimer = null;
      if (!active) return;
      lastRecheck = performance.now();
      svgPolicy = new WeakMap();
      const all = root.getElementsByTagName('*');
      for (let i = 0; i < all.length; i++) {
        if (seen.has(all[i])) dirty.add(all[i]);
      }
      schedule();
    }, wait);
  }

  document.addEventListener('load', (e) => {
    const t = e.target;
    if (t && t.tagName === 'LINK' && /stylesheet/i.test(t.rel)) requestFullRecheck();
  }, true);

  // main-world.js reports stylesheet edits made through the CSSOM (insertRule, replaceSync)
  document.addEventListener('sdm:styles', requestFullRecheck);

  // ---------------------------------------------------------------------------
  // Blur transition
  // ---------------------------------------------------------------------------

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let blurTimer = null;

  function startBlur() {
    if (reducedMotion.matches) return;
    root.setAttribute('data-sdm-blur', 'on');
    clearTimeout(blurTimer);
    blurTimer = setTimeout(releaseBlur, 1500);
  }

  function releaseBlur() {
    clearTimeout(blurTimer);
    if (root.getAttribute('data-sdm-blur') !== 'on') return;
    root.setAttribute('data-sdm-blur', 'off');
    blurTimer = setTimeout(() => root.removeAttribute('data-sdm-blur'), 350);
  }

  function stopBlur() {
    clearTimeout(blurTimer);
    root.removeAttribute('data-sdm-blur');
  }

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  const forcedColors = matchMedia('(forced-colors: active)');
  const systemDark = matchMedia('(prefers-color-scheme: dark)');

  let settings = null;
  let active = false;
  let nativeDark = false;
  let domReady = false;
  let scanStarted = false;
  let cssRequested = false;
  let printing = false;
  let scheduleTimer = null;
  let lastReportedState = null;

  // True when the first opaque background found at the viewport center (walking up) is light
  function centerIsLight() {
    try {
      let el = document.elementFromPoint(innerWidth * 0.6, innerHeight * 0.5);
      for (; el && el !== document.body && el !== root; el = parentOf(el)) {
        const c = parseColor(getComputedStyle(el).backgroundColor);
        if (c && c.a >= 0.5) return luminance(c) > LIGHT_BG_Y;
      }
    } catch (e) {}
    // Nothing opaque found: the app may not have rendered yet, so do not assume it is dark
    return true;
  }

  // Sites that are already dark are left untouched (unless the user forces the theme)
  function detectNativeDark() {
    if (settings && settings.force) return false;
    if (nativeDark) return true;
    if (!document.body) return false;
    const hadOff = root.hasAttribute('data-sdm-off');
    root.setAttribute('data-sdm-off', '');
    const bodyBg = parseColor(getComputedStyle(document.body).backgroundColor);
    const htmlBg = parseColor(getComputedStyle(root).backgroundColor);
    let dark = false;
    const bg = bodyBg && bodyBg.a >= 0.5 ? bodyBg : (htmlBg && htmlBg.a >= 0.5 ? htmlBg : null);
    // A dark chrome does not make the page dark: Gmail's dark theme keeps the sidebar dark
    // while the message pane stays white. Check what is painted at the center of the viewport.
    if (bg && luminance(bg) < 0.1) dark = !centerIsLight();
    if (!hadOff) root.removeAttribute('data-sdm-off');
    if (!dark) return false;

    nativeDark = true;
    if (active) deactivate();
    reportState();
    return true;
  }

  function gateOpen() {
    if (forcedColors.matches || printing) return false;
    if (settings.when === 'system') return systemDark.matches;
    if (settings.when === 'schedule') return S.isWithinSchedule(settings.scheduleStart, settings.scheduleEnd, new Date());
    return true;
  }

  function currentState() {
    if (!settings) return 'loading';
    if (settings.blacklisted) return 'blocked';
    if (!settings.enabled) return 'off';
    if (forcedColors.matches) return 'forced-colors';
    if (!gateOpen()) return 'waiting';
    if (nativeDark && !settings.force) return 'native';
    return 'on';
  }

  // Top frame only: the service worker shows it on the toolbar icon
  function reportState() {
    if (!isTopFrame) return;
    const state = currentState();
    if (state === lastReportedState) return;
    lastReportedState = state;
    sendToBackground({ type: 'SDM_STATUS', state });
  }

  function ensureCss() {
    if (cssRequested) return;
    if (getComputedStyle(root).getPropertyValue('--sdm-on').trim() === '1') return;
    cssRequested = true;
    sendToBackground({ type: 'SDM_INSERT_CSS' });
  }

  function updateVars() {
    const brightness = Number(settings.brightness);
    const contrast = Number(settings.contrast);
    const sepia = Number(settings.sepia);
    const text = `:root { --sdm-brightness: ${brightness}%; --sdm-contrast: ${contrast}%; --sdm-sepia: ${sepia}%; }\n` +
      `:root:not([data-sdm-off]) ${ICON_RULE}\n${siteFixCss}`;
    if (varsStyle.textContent !== text) varsStyle.textContent = text;

    const neutral = brightness === 100 && contrast === 100 && sepia === 0;
    if (neutral) root.removeAttribute('data-sdm-filter');
    else if (!root.hasAttribute('data-sdm-filter')) root.setAttribute('data-sdm-filter', '');

    if (settings.dimImages) root.setAttribute('data-sdm-dim', '');
    else root.removeAttribute('data-sdm-dim');
  }

  function startAdapting() {
    if (!active || scanStarted) return;
    scanStarted = true;
    startObserver();
    setStateListeners(true);
    initialPassPending = true;
    enqueueTree(root);
  }

  function activate() {
    active = true;
    root.removeAttribute('data-sdm-off');
    if (domReady && detectNativeDark()) return;

    ensureStyles();
    ensureCss();
    shadowSheet.disabled = false;
    if (settings.blurEnabled) startBlur();
    if (domReady) startAdapting();
  }

  function deactivate() {
    active = false;
    root.setAttribute('data-sdm-off', '');
    shadowSheet.disabled = true;
    stopBlur();
    stopObserver();
    setStateListeners(false);
    clearTimeout(recheckTimer);
    recheckTimer = null;
    clearTimeout(throttleTimer);
    throttleTimer = null;
    // Next activation re-analyzes everything (stale attributes are cleared per element)
    scanStarted = false;
    initialPassPending = false;
    seen = new WeakSet();
    bgYMap = new WeakMap();
    lastAnalyzed = new WeakMap();
    inlineSignature = new WeakMap();
    svgPolicy = new WeakMap();
    shadowRoots = new WeakSet();
    walkers = [];
    dirty = new Set();
    throttled = new Set();
  }

  function scheduleBoundaryCheck() {
    clearTimeout(scheduleTimer);
    scheduleTimer = null;
    if (!settings || settings.when !== 'schedule') return;
    const ms = S.msUntilNextBoundary(settings.scheduleStart, settings.scheduleEnd, new Date());
    if (ms) scheduleTimer = setTimeout(reapply, ms + 1000);
  }

  function reapply() {
    if (settings) applySettings(settings);
  }

  function applySettings(next) {
    settings = next;
    if (settings.force) nativeDark = false;
    ensureStyles();
    updateVars();
    if (!next.blurEnabled) stopBlur();
    scheduleBoundaryCheck();

    const shouldBeActive = next.enabled && gateOpen() && !nativeDark;
    if (shouldBeActive && !active) activate();
    else if (!shouldBeActive && active) deactivate();
    else if (!shouldBeActive) root.setAttribute('data-sdm-off', '');
    reportState();
  }

  function onDomReady() {
    domReady = true;
    if (!settings || !active) return;
    if (detectNativeDark()) return;
    startAdapting();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  } else {
    onDomReady();
  }

  // Late stylesheets can reveal that the page ships its own dark theme
  window.addEventListener('load', () => {
    if (settings && active) detectNativeDark();
  }, { once: true });

  // Single-page apps: a route can switch between a dark and a light layout without reloading
  let navigationTimer = null;
  function onNavigate() {
    clearTimeout(navigationTimer);
    navigationTimer = setTimeout(() => {
      if (!settings) return;
      if (nativeDark) {
        nativeDark = false;
        applySettings(settings); // activate() runs the detection again
      } else if (active) {
        detectNativeDark();
      }
    }, 400);
  }
  window.addEventListener('sdm:navigate', onNavigate);
  window.addEventListener('popstate', onNavigate);

  // Printing keeps the page's own colors
  window.addEventListener('beforeprint', () => { printing = true; root.setAttribute('data-sdm-off', ''); });
  window.addEventListener('afterprint', () => {
    printing = false;
    if (active) root.removeAttribute('data-sdm-off');
  });

  for (const mq of [forcedColors, systemDark]) {
    try { mq.addEventListener('change', reapply); } catch (e) {}
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get([S.STORAGE_KEY], (result) => {
      applySettings(S.resolveForHost(result && result[S.STORAGE_KEY], currentHostname));
    });

    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'local' && changes[S.STORAGE_KEY]) {
        applySettings(S.resolveForHost(changes[S.STORAGE_KEY].newValue, currentHostname));
      }
    });

    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.type === 'SDM_UPDATE_SETTINGS') {
        applySettings({ ...settings, ...message.settings });
        sendResponse({ success: true });
      } else if (message.type === 'SDM_GET_STATUS') {
        if (isTopFrame) sendResponse({ settings, nativeDark, active, state: currentState() });
      }
    });
  } else {
    applySettings(S.resolveForHost(null, currentHostname));
  }
})();
