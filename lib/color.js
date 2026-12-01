// Color math used by the content script. Pure functions only (no DOM besides the optional
// OffscreenCanvas probe), exposed on globalThis.SDMColor and as a CommonJS module for tests.
(function (global) {
  // Relative luminance thresholds (WCAG formula)
  const LIGHT_BG_Y = 0.4;
  const LIGHT_BORDER_Y = 0.3;
  const LIGHT_SHADOW_Y = 0.3;
  const DARK_BG_Y = 0.2;
  const DARK_ICON_Y = 0.06;
  const MIN_TEXT_CONTRAST = 4.5;
  const BASE_BG_Y = 0.0066; // #121316, forced on html/body by dark-theme.css

  const colorCache = new Map();
  let probeCtx = null;

  function parseColor(str) {
    if (!str || str === 'transparent' || str === 'none') return null;
    let color = colorCache.get(str);
    if (color !== undefined) return color;

    const m = str.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/);
    if (m) {
      let a = m[4] !== undefined ? parseFloat(m[4]) : 1;
      if (m[5]) a /= 100;
      color = { r: Math.round(+m[1]), g: Math.round(+m[2]), b: Math.round(+m[3]), a };
    } else if (/^#[0-9a-f]{3,8}$/i.test(str)) {
      color = parseHex(str);
    } else {
      // oklch(), lab(), color(srgb ...) etc. — let the browser convert to sRGB
      color = probeColor(str);
    }
    if (color && color.a === 0) color = null;

    if (colorCache.size > 4000) colorCache.clear();
    colorCache.set(str, color);
    return color;
  }

  function parseHex(str) {
    let hex = str.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = hex.split('').map(c => c + c).join('');
    if (hex.length !== 6 && hex.length !== 8) return null;
    const n = i => parseInt(hex.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? Math.round(n(6) / 255 * 1000) / 1000 : 1 };
  }

  function probeColor(str) {
    try {
      if (!probeCtx) {
        if (typeof OffscreenCanvas === 'undefined') return null;
        probeCtx = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
      }
      const sentinel = '#010203';
      probeCtx.fillStyle = sentinel;
      probeCtx.fillStyle = str;
      if (probeCtx.fillStyle === sentinel) return null;
      probeCtx.clearRect(0, 0, 1, 1);
      probeCtx.fillRect(0, 0, 1, 1);
      const d = probeCtx.getImageData(0, 0, 1, 1).data;
      return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
    } catch (e) {
      return null;
    }
  }

  function channel(v) {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  }

  function luminance(c) {
    return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
  }

  function contrastRatio(y1, y2) {
    return y1 > y2 ? (y1 + 0.05) / (y2 + 0.05) : (y2 + 0.05) / (y1 + 0.05);
  }

  function rgbToHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s * 100, l * 100];
  }

  function hslToRgb(h, s, l, a) {
    s /= 100; l /= 100;
    const k = n => (n + h / 30) % 12;
    const f = n => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
    return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255), a };
  }

  function toCss(c) {
    return c.a < 1
      ? `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.round(c.a * 1000) / 1000})`
      : `rgb(${c.r}, ${c.g}, ${c.b})`;
  }

  // Generated colors are quantized (hue to 2°, saturation/lightness to whole percents) so
  // pages with many near-identical colors reuse the same generated rules
  function quantized(h, s, l, a) {
    return hslToRgb(Math.round(h / 2) * 2 % 360, Math.round(s), Math.round(l), a);
  }

  // Invert lightness while keeping the hue, so semantic colors (alerts, errors, brand) survive.
  function darkBackground(c) {
    const [h, s, l] = rgbToHsl(c);
    return quantized(h, Math.min(s, 55), 8 + (100 - l) * 0.35, c.a);
  }

  function lightText(c) {
    const [h, s, l] = rgbToHsl(c);
    return quantized(h, Math.min(s, 80), Math.max(70, 92 - l * 0.35), c.a);
  }

  function darkBorder(c) {
    const [h, s, l] = rgbToHsl(c);
    return quantized(h, Math.min(s, 40), 18 + (100 - l) * 0.5, c.a);
  }

  const GRADIENT_TOKEN = /url\((?:[^()"']|"[^"]*"|'[^']*')*\)|(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi;

  // Rewrites every light color stop of a gradient, keeping alpha (fades to transparent keep working).
  // Returns null when nothing changed; y is set only when the whole layer is opaque.
  function rewriteGradient(image) {
    if (!image.includes('gradient(')) return null;
    let changed = false;
    let opaque = !image.includes('url(');
    let ySum = 0;
    let yCount = 0;
    const css = image.replace(GRADIENT_TOKEN, (token) => {
      if (token.startsWith('url(')) return token;
      const c = parseColor(token);
      if (!c) { opaque = false; return token; }
      if (c.a < 0.5) opaque = false;
      let out = c;
      if (luminance(c) > LIGHT_BG_Y) {
        out = darkBackground(c);
        changed = true;
      }
      ySum += luminance(out);
      yCount++;
      return out === c ? token : toCss(out);
    });
    if (!changed) return null;
    return { css, y: opaque && yCount ? ySum / yCount : undefined };
  }

  const SHADOW_COLOR_TOKEN = /(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi;

  // Light shadows read as a glow on a dark page: turn them into dark shadows, same geometry
  function rewriteShadow(value) {
    if (!value || value === 'none') return null;
    let changed = false;
    const css = value.replace(SHADOW_COLOR_TOKEN, (token) => {
      const c = parseColor(token);
      if (!c || luminance(c) <= LIGHT_SHADOW_Y) return token;
      changed = true;
      return `rgba(0, 0, 0, ${Math.round(Math.min(1, c.a * 0.8) * 1000) / 1000})`;
    });
    return changed ? css : null;
  }

  // True for a set of RGBA pixels that looks like a dark single-color glyph on transparency
  // (a black logo or icon that would vanish on a dark page)
  function isDarkMonochromeIcon(data) {
    let opaque = 0;
    let transparent = 0;
    let dark = 0;
    let colorful = 0;
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 32) { transparent++; continue; }
      opaque++;
      const c = { r: data[i], g: data[i + 1], b: data[i + 2] };
      if (luminance(c) < 0.15) dark++;
      const max = Math.max(c.r, c.g, c.b);
      const min = Math.min(c.r, c.g, c.b);
      if (max - min > 60) colorful++;
    }
    const total = opaque + transparent;
    if (!total || !opaque) return false;
    return transparent / total > 0.25 && dark / opaque > 0.85 && colorful / opaque < 0.1;
  }

  const api = {
    LIGHT_BG_Y, LIGHT_BORDER_Y, LIGHT_SHADOW_Y, DARK_BG_Y, DARK_ICON_Y, MIN_TEXT_CONTRAST, BASE_BG_Y,
    parseColor, luminance, contrastRatio, rgbToHsl, hslToRgb, toCss,
    darkBackground, lightText, darkBorder, rewriteGradient, rewriteShadow, isDarkMonochromeIcon
  };
  global.SDMColor = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self);
