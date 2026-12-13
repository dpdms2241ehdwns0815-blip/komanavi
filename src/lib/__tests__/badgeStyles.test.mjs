import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import postcss from 'postcss';

const css = postcss.parse(fs.readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8'));
const tones = ['blue', 'yellow', 'green', 'pink', 'purple', 'amber', 'neutral', 'deepblue'];

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function badgeStyle(tone, dark) {
  const selectors = [`.crayon-${tone}-badge`];
  if (dark) selectors.push(`html[data-theme="dark"] .crayon-${tone}-badge`);
  const style = {};
  css.walkRules((rule) => {
    if (!rule.selectors.some((selector) => selectors.includes(selector))) return;
    rule.walkDecls((decl) => { style[decl.prop] = decl.value; });
  });
  return style;
}

test('flat badge tones have readable contrast in both themes', () => {
  for (const dark of [false, true]) {
    const backgrounds = new Set();
    for (const tone of tones) {
      const style = badgeStyle(tone, dark);
      const context = `${tone} (${dark ? 'dark' : 'light'})`;
      const paper = luminance(style['background-color']);
      const ink = luminance(style.color);
      assert.ok(dark ? paper < ink : paper > ink, context);
      assert.ok((Math.max(paper, ink) + 0.05) / (Math.min(paper, ink) + 0.05) >= 4.5, context);
      assert.equal(style['background-image'], undefined, context);
      assert.equal(style.border, undefined, context);
      assert.equal(style['box-shadow'], undefined, context);
      backgrounds.add(style['background-color']);
    }
    assert.equal(backgrounds.size, tones.length);
  }
});
