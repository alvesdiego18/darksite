const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../lib/color.js');

const hex = h => C.parseColor(h);

test('parseColor reads rgb, rgba, slash alpha and hex', () => {
  assert.deepEqual(C.parseColor('rgb(255, 0, 10)'), { r: 255, g: 0, b: 10, a: 1 });
  assert.deepEqual(C.parseColor('rgba(1, 2, 3, 0.5)'), { r: 1, g: 2, b: 3, a: 0.5 });
  assert.deepEqual(C.parseColor('rgb(1 2 3 / 50%)'), { r: 1, g: 2, b: 3, a: 0.5 });
  assert.deepEqual(hex('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.equal(C.parseColor('rgba(0, 0, 0, 0)'), null);
  assert.equal(C.parseColor('transparent'), null);
});

test('luminance and contrast follow WCAG', () => {
  assert.equal(C.luminance(hex('#000')), 0);
  assert.equal(C.luminance(hex('#fff')), 1);
  assert.equal(Math.round(C.contrastRatio(1, 0) * 10) / 10, 21);
});

test('darkBackground turns light backgrounds dark and keeps the hue', () => {
  const out = C.darkBackground(hex('#ffeeee'));
  assert.ok(C.luminance(out) < C.DARK_BG_Y);
  assert.ok(out.r > out.g, 'still reddish');
  assert.ok(C.luminance(C.darkBackground(hex('#ffffff'))) < 0.02);
});

test('lightText gives readable text on the base background', () => {
  for (const c of ['#000000', '#333333', '#1a0dab', '#5f6368']) {
    const out = C.lightText(hex(c));
    assert.ok(C.contrastRatio(C.luminance(out), C.BASE_BG_Y) >= C.MIN_TEXT_CONTRAST, c);
  }
});

test('generated colors are quantized so near-identical inputs share rules', () => {
  assert.deepEqual(C.darkBackground(hex('#fafafa')), C.darkBackground(hex('#fbfbfb')));
});

test('rewriteGradient darkens light stops and keeps transparent fades', () => {
  const g = C.rewriteGradient('linear-gradient(rgb(255, 255, 255), rgba(255, 255, 255, 0))');
  assert.ok(g);
  assert.ok(!g.css.includes('rgb(255, 255, 255)'));
  assert.ok(/rgba\(\d+, \d+, \d+, 0\)/.test(g.css), 'alpha 0 stop kept');
  assert.equal(g.y, undefined, 'not opaque');
  assert.equal(C.rewriteGradient('linear-gradient(rgb(0, 0, 0), rgb(10, 10, 10))'), null);
  const opaque = C.rewriteGradient('linear-gradient(rgb(255, 255, 255), rgb(240, 240, 240))');
  assert.ok(opaque.y < C.DARK_BG_Y);
  const withUrl = C.rewriteGradient('linear-gradient(rgb(255, 255, 255), rgb(240, 240, 240)), url("a(1).png")');
  assert.ok(withUrl.css.includes('url("a(1).png")'));
  assert.equal(withUrl.y, undefined);
});

test('rewriteShadow turns light shadows dark', () => {
  assert.equal(C.rewriteShadow('rgb(255, 255, 255) 0px 1px 2px 0px'), 'rgba(0, 0, 0, 0.8) 0px 1px 2px 0px');
  assert.equal(C.rewriteShadow('rgba(0, 0, 0, 0.2) 0px 1px 2px 0px'), null);
  assert.equal(C.rewriteShadow('none'), null);
});

test('isDarkMonochromeIcon recognizes black glyphs on transparency only', () => {
  const pixels = (fn) => {
    const data = new Uint8ClampedArray(16 * 16 * 4);
    for (let i = 0; i < 256; i++) data.set(fn(i), i * 4);
    return data;
  };
  const blackGlyph = pixels(i => (i % 16 > 4 && i % 16 < 11) ? [0, 0, 0, 255] : [0, 0, 0, 0]);
  assert.ok(C.isDarkMonochromeIcon(blackGlyph));
  const photo = pixels(i => [i % 255, 120, 200, 255]);
  assert.ok(!C.isDarkMonochromeIcon(photo));
  const colorLogo = pixels(i => (i % 2) ? [220, 30, 30, 255] : [0, 0, 0, 0]);
  assert.ok(!C.isDarkMonochromeIcon(colorLogo));
  const whiteGlyph = pixels(i => (i % 2) ? [255, 255, 255, 255] : [0, 0, 0, 0]);
  assert.ok(!C.isDarkMonochromeIcon(whiteGlyph));
});
