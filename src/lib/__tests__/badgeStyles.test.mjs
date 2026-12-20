import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const css = postcss.parse(fs.readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8'));
const tones = ['blue', 'yellow', 'green', 'pink', 'purple', 'amber', 'neutral', 'deepblue'];
const tokens = new Map();
css.walkRules(':root', rule => {
  rule.walkDecls(/^--kn-/, decl => tokens.set(decl.prop, decl.value));
});

function resolveColor(value) {
  const token = /^var\((--kn-[\w-]+)\)$/.exec(value)?.[1];
  if (!token) return value;
  const resolved = tokens.get(token);
  assert.ok(resolved, `Missing color token ${token}`);
  return resolved;
}

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function badgeStyle(tone) {
  const selectors = [`.crayon-${tone}-badge`];
  const style = {};
  css.walkRules((rule) => {
    if (!rule.selectors.some((selector) => selectors.includes(selector))) return;
    rule.walkDecls((decl) => { style[decl.prop] = decl.value; });
  });
  return style;
}

test('flat badge tones have readable contrast in light mode and no dark-theme rules remain', () => {
  const cssSource = fs.readFileSync(new URL('../../app/globals.css', import.meta.url), 'utf8');
  assert.equal(/html\[data-theme=["']?dark["']?\]/.test(cssSource), false);

  const backgrounds = new Set();
  for (const tone of tones) {
    const style = badgeStyle(tone);
    const background = resolveColor(style['background-color']);
    const paper = luminance(background);
    const ink = luminance(resolveColor(style.color));
    assert.ok(paper > ink, tone);
    assert.ok((Math.max(paper, ink) + 0.05) / (Math.min(paper, ink) + 0.05) >= 4.5, tone);
    assert.equal(style['background-image'], undefined, tone);
    assert.equal(style.border, undefined, tone);
    assert.equal(style['box-shadow'], undefined, tone);
    backgrounds.add(background);
  }
  assert.equal(backgrounds.size, tones.length);
});

test('All 8 clear pastel timetable colors match the export palette and keep unified high-contrast ink', () => {
  const constants = fs.readFileSync(new URL('../../data/constants.ts', import.meta.url), 'utf8');
  const courseColors = [...constants.matchAll(/id: (\d+), name: '[^']+', bg: '(#[\dA-F]+)', ink: '(#[\dA-F]+)'/g)];
  assert.equal(courseColors.length, 8);
  const expectedBgs = ['#E8F3FF', '#E5F7F0', '#F1EDFF', '#FFECEE', '#FFF2E2', '#E6F6FC', '#EDF6E5', '#FEF8D6'];
  courseColors.forEach(([, id, background, ink], index) => {
    assert.equal(Number(id), index);
    assert.equal(background, expectedBgs[index]);
    assert.equal(ink, '#191F28');
    const lightStyle = {};
    css.walkRules('.kn-course-' + id, rule => {
      rule.walkDecls(decl => { lightStyle[decl.prop] = decl.value; });
    });
    assert.equal(lightStyle['background-color'], background);
    assert.equal(lightStyle.color, '#191F28');
    assert.ok((luminance(background) + 0.05) / (luminance('#191F28') + 0.05) >= 4.5);
  });

  const roomLight = {};
  css.walkRules('.kn-course-room', rule => rule.walkDecls(decl => { roomLight[decl.prop] = decl.value; }));
  assert.equal(roomLight.color, '#4E5968');
});

test('Timetable color dispersion balances across 8 colors, avoids adjacent collisions, and remaps legacy indices', async () => {
  const resolveHook = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
      const base = path.join(repoRoot, 'src', specifier.slice(2));
      for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')]) {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return nextResolve(new URL(`file:///${candidate.replace(/\\/g, '/')}`).href, context);
        }
      }
      return nextResolve(specifier, context);
    },
  });
  try {
    const {
      normalizeTimetableColorIdx,
      pickDistinctDayColor,
      resolveDisplayColorMap,
    } = await import('../../data/constants.ts');

    // Legacy 16-color indices (including old beige/gray 2, 5, 6, 7 and 8..15) map cleanly to 0..7
    for (let i = 0; i < 16; i++) {
      const mapped = normalizeTimetableColorIdx(i);
      assert.ok(mapped >= 0 && mapped < 8);
    }

    // 8 courses placed across Mon-Fri should spread across all 8 distinct colors with zero adjacent collisions
    const slots = [
      { id: 'c1', day: 0, period: 1, name: 'A' },
      { id: 'c2', day: 1, period: 1, name: 'B' },
      { id: 'c3', day: 2, period: 1, name: 'C' },
      { id: 'c4', day: 3, period: 1, name: 'D' },
      { id: 'c5', day: 4, period: 1, name: 'E' },
      { id: 'c6', day: 0, period: 2, name: 'F' },
      { id: 'c7', day: 1, period: 2, name: 'G' },
      { id: 'c8', day: 2, period: 2, name: 'H' },
    ];
    const stuckCourses = slots.map((s) => ({ ...s, colorIdx: 0 }));
    const displayMap = resolveDisplayColorMap(stuckCourses);
    assert.equal(new Set(displayMap.values()).size, 8);

    // Locked course keeps its normalized color while unlocked neighbor avoids it
    const lockedSet = resolveDisplayColorMap([
      { id: 'locked', day: 0, period: 1, colorIdx: 10, colorLocked: true, name: 'Locked' },
      { id: 'adj', day: 1, period: 1, colorIdx: 2, name: 'Adj' },
    ]);
    assert.equal(lockedSet.get('locked'), 2);
    assert.notEqual(lockedSet.get('adj'), 2);

    const picked = pickDistinctDayColor(
      [{ day: 0, period: 1, colorIdx: 0 }, { day: 1, period: 2, colorIdx: 1 }],
      1,
      [],
      { period: 1, seedKey: 'Next' }
    );
    assert.notEqual(picked, 0);
    assert.notEqual(picked, 1);
  } finally {
    resolveHook.deregister();
  }
});

test('Recruitment chat deputy badge keeps the requested gold with dark text', () => {
  const style = {};
  css.walkRules('.kn-chat-sub-manager', rule => rule.walkDecls(decl => { style[decl.prop] = decl.value; }));
  assert.equal(style['background-color'], '#FFD158');
  assert.ok((luminance(style['background-color']) + 0.05) / (luminance(style.color) + 0.05) >= 4.5);
});

test('Transit favorite star badge uses glossy pastel crayon gradient', () => {
  const style = {};
  css.walkRules('.kn-transit-star', rule => rule.walkDecls(decl => { style[decl.prop] = decl.value; }));
  assert.ok(style['background-image']?.includes('linear-gradient'));
  assert.ok(style.border);
  assert.ok(style['box-shadow']);
});
