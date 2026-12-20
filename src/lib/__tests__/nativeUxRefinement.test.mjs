import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');

function loadModule(relativePath, globals, imports = {}) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const loadedModule = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loadedModule,
    exports: loadedModule.exports,
    require: (name) => {
      if (name in imports) return imports[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
    ...globals,
  });
  return loadedModule.exports;
}

// Exercise the production handlers with deterministic hook, DOM and clock boundaries.
// This does not emulate browser layout or native gesture delivery.
function mountCommunitySwipe(reduced = false) {
  class Element {
    style = {};
    contains = () => true;
    closest = () => null;
  }
  const { useCategorySwipe, useCommunitySwipe: mountHandlers } = loadModule('../../components/koma/useCommunitySwipe.ts', {
    Element, window: { matchMedia: () => ({ matches: reduced }) },
  }, { react: { useRef: (current) => ({ current }) } });
  const calls = [];
  const panel = new Element();
  const root = new Element();
  root.querySelector = () => panel;
  const event = (x, y = 0) => {
    const point = { clientX: x, clientY: y };
    return {
      ...point, pointerId: 5, pointerType: 'mouse', button: 0, currentTarget: root, target: panel,
      touches: [point], changedTouches: [point], stopPropagation() {},
    };
  };
  const api = mountHandlers({ left: () => calls.push('left'), right: () => calls.push('right') });
  return { api, calls, event, panel, useCategorySwipe };
}

test('Community swipe navigates once per horizontal gesture and suppresses the synthetic click', () => {
  const { api, calls, event, panel } = mountCommunitySwipe();
  api.onTouchStartCapture(event(180));
  api.onTouchMoveCapture(event(110));
  assert.match(panel.style.transform, /translate3d/);
  api.onTouchEnd({ ...event(105), touches: [] });
  assert.equal(panel.style.transform, '');
  let prevented = 0;
  const click = { ...event(105), detail: 1, preventDefault: () => prevented++ };
  api.onClickCapture(click);
  api.onClickCapture(click);
  assert.equal(prevented, 1);
  api.onPointerDown(event(60));
  api.onPointerMove(event(140));
  api.onPointerUp(event(145));
  assert.deepEqual(calls, ['left', 'right']);
});

test('Community swipe ignores vertical scrolling, nested controls, cancellation and pinch', () => {
  const { api, calls, event, panel } = mountCommunitySwipe();
  for (const mode of ['vertical', 'nested', 'cancel', 'pinch', 'short']) {
    panel.closest = () => mode === 'nested' ? { matches: () => false } : null;
    api.onTouchStartCapture(event(120));
    api.onTouchMoveCapture(event(95, mode === 'vertical' ? 80 : 0));
    if (mode === 'cancel') api.onTouchCancel();
    if (mode === 'pinch') api.onTouchStartCapture({ ...event(90), touches: [{}, {}] });
    api.onTouchEnd({ ...event(mode === 'short' ? 110 : 25), touches: [] });
    assert.equal(panel.style.transform || '', '');
    assert.deepEqual(calls, [], mode);
  }
});

test('Reduced motion keeps community navigation without translating content', () => {
  const { api, calls, event, panel } = mountCommunitySwipe(true);
  api.onTouchStartCapture(event(40));
  api.onTouchMoveCapture(event(100));
  assert.equal(panel.style.transform, undefined);
  api.onTouchEnd({ ...event(100), touches: [] });
  assert.deepEqual(calls, ['right']);
});

test('Community swipes over controls move only the body and settle only on cancellation', () => {
  const { api, calls, event, panel } = mountCommunitySwipe();
  const header = event(160).currentTarget;
  const at = (x) => ({ ...event(x), target: header });
  api.onTouchStartCapture(at(160));
  api.onTouchMoveCapture(at(110));
  assert.equal(header.style.transform, undefined);
  assert.match(panel.style.transform, /translate3d/);
  api.onTouchCancel();
  assert.match(panel.style.transition, /transform/);
  assert.deepEqual(calls, []);
  api.onTouchStartCapture(at(60));
  api.onTouchMoveCapture(at(125));
  api.onTouchEnd({ ...at(125), touches: [] });
  assert.equal(panel.style.transition, '');
  assert.deepEqual(calls, ['right']);
});

test('Community chip strips keep scrolling until a new gesture starts at an edge', () => {
  const { api, calls, event, panel } = mountCommunitySwipe();
  const strip = { matches: () => true, scrollWidth: 560, clientWidth: 300, scrollLeft: 180 };
  panel.closest = () => strip;
  const swipe = (dx) => {
    api.onTouchStartCapture(event(160));
    api.onTouchMoveCapture(event(160 + dx));
    api.onTouchEnd({ ...event(160 + dx), touches: [] });
  };
  swipe(-80);
  swipe(80);
  assert.deepEqual(calls, []);
  strip.scrollLeft = 260;
  swipe(-80);
  strip.scrollLeft = 0;
  swipe(80);
  assert.deepEqual(calls, ['left', 'right']);
});

function mountSheet(name, { reduced = false, initialState = 'default' } = {}) {
  let now = 1_000;
  let nextTimer = 0;
  let cursor = 0;
  let closeCount = 0;
  let api;
  const slots = [];
  const effects = [];
  const timers = new Map();
  const schedule = (callback, delay = 0) => {
    const id = ++nextTimer;
    timers.set(id, { callback, at: now + delay });
    return id;
  };
  const cancel = (id) => timers.delete(id);
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const effect = (callback, deps) => {
    const index = cursor++;
    const previous = slots[index];
    if (previous && sameDeps(previous.deps, deps)) return;
    effects.push(() => {
      previous?.cleanup?.();
      slots[index] = { deps, cleanup: callback() };
    });
  };
  const react = {
    useRef(value) {
      const index = cursor++;
      slots[index] ??= { current: value };
      return slots[index];
    },
    useState(value) {
      const index = cursor++;
      slots[index] ??= { value };
      return [slots[index].value, (next) => {
        slots[index].value = typeof next === 'function' ? next(slots[index].value) : next;
      }];
    },
    useCallback(callback, deps) {
      const index = cursor++;
      if (!slots[index] || !sameDeps(slots[index].deps, deps)) slots[index] = { callback, deps };
      return slots[index].callback;
    },
    useEffect: effect,
    useLayoutEffect: effect,
  };
  class Element {
    style = {};
    parentElement = null;
    scrollTop = 0;
    scrollHeight = 800;
    clientHeight = 500;
    height = 500;
    grabber = false;
    listeners = new Map();
    classList = { contains: () => false };
    hasAttribute() { return false; }
    closest(selector) { return (this.control && selector.includes(this.control)) || (this.grabber && selector === '[data-sheet-grabber]') ? this : null; }
    contains(target) { return target === this; }
    getBoundingClientRect() { return { height: this.height, left: 0 }; }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    removeEventListener(name, callback) {
      if (this.listeners.get(name) === callback) this.listeners.delete(name);
    }
    setPointerCapture() {}
    hasPointerCapture() { return true; }
    releasePointerCapture() {}
  }
  const window = {
    innerHeight: 800,
    matchMedia: () => ({ matches: reduced }),
    requestAnimationFrame: (callback) => schedule(callback, 16),
    cancelAnimationFrame: cancel,
    setTimeout: schedule,
    clearTimeout: cancel,
    getComputedStyle: () => ({ overflowY: 'visible', transform: 'none' }),
  };
  const globals = {
    window, Element, HTMLElement: Element,
    Date: { now: () => now }, performance: { now: () => now },
    setTimeout: schedule, clearTimeout: cancel,
  };
  const motion = loadModule('../motionTokens.ts', globals);
  const hooks = loadModule('../useSwipeToClose.ts', globals, {
    react, '@/lib/motionTokens': motion,
    '@/lib/swipeUtils': loadModule('../swipeUtils.ts', globals),
    '@/lib/edgeDragTouchGuard': loadModule('../edgeDragTouchGuard.ts', globals),
  });
  const sheet = new Element();
  const scroller = new Element();
  const header = new Element();
  const overlay = new Element();
  overlay.height = 800;
  const target = new Element();
  const grabber = new Element();
  grabber.grabber = true;
  function render() {
    cursor = 0;
    api = hooks[name]({ onClose: () => { closeCount += 1; }, initialState });
    if (typeof api.sheetRef === 'function') {
      api.sheetRef(sheet);
      api.scrollRef(scroller);
      api.overlayRef.current = overlay;
      api.headerDragZoneRef.current = header;
    } else {
      api.sheetRef.current = sheet;
      api.scrollRef.current = scroller;
    }
    effects.splice(0).forEach((run) => run());
    return api;
  }
  render();
  const touch = (y, count = 1) => ({
    target,
    touches: Array.from({ length: count }, () => ({ clientX: 100, clientY: y })),
    stopPropagation() {},
  });
  const pointer = (y, overrides = {}) => ({
    target: grabber, currentTarget: header,
    pointerType: 'touch', pointerId: 1, clientX: 100, clientY: y,
    stopPropagation() {},
    ...overrides,
  });
  return {
    get api() { return api; }, sheet, scroller, touch, pointer, render,
    get closeCount() { return closeCount; },
    get pendingTimers() { return timers.size; },
    advance(ms) {
      const end = now + ms;
      while (true) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at).find(([, timer]) => timer.at <= end);
        if (!next) break;
        const [id, timer] = next;
        timers.delete(id);
        now = timer.at;
        timer.callback();
      }
      now = end;
    },
    unmount() {
      if (typeof api.sheetRef === 'function') {
        api.sheetRef(null);
        api.scrollRef(null);
      } else {
        api.sheetRef.current = null;
      }
      slots.forEach((slot) => slot?.cleanup?.());
    },
  };
}

function dragBody(harness) {
  const handlers = harness.api.bodyHandlers ?? harness.api.sheetHandlers;
  handlers.onTouchStart(harness.touch(100));
  harness.advance(20);
  handlers.onTouchMove(harness.touch(130));
  harness.advance(20);
  handlers.onTouchMove(harness.touch(260));
  harness.advance(16);
  return handlers;
}

test('Sheet list buttons retain top-edge swipe while nickname and API inputs remain native', () => {
  for (const control of ['button', 'input']) {
    const h = mountSheet('useExpandableSheet');
    const event = h.touch(100);
    event.target.control = control;
    h.scroller.listeners.get('touchstart')(event);
    assert.equal(h.scroller.listeners.has('touchmove'), control === 'button');
    h.unmount();
  }
});

test('Sheet native touch listeners leave in-content and upward scrolls unblocked; only a top-edge pull cancels', () => {
  const h = mountSheet('useExpandableSheet');
  let prevented = 0;
  const fire = (name, y) => h.scroller.listeners.get(name)?.({
    ...h.touch(y), cancelable: true, preventDefault() { prevented++; },
  });
  h.scroller.scrollTop = 50;
  fire('touchstart', 100);
  assert.equal(h.scroller.listeners.has('touchmove'), false);
  h.scroller.scrollTop = 0;
  fire('touchstart', 100);
  fire('touchmove', 80);
  assert.equal(prevented, 0);
  assert.equal(h.scroller.listeners.has('touchmove'), false);
  fire('touchstart', 100);
  fire('touchmove', 180);
  assert.equal(prevented, 1);
  fire('touchcancel', 180);
  h.advance(1_000);
  assert.equal(h.closeCount, 0);
  assert.equal(h.scroller.listeners.has('touchmove'), false);
  h.unmount();
  assert.equal(h.scroller.listeners.size, 0);
});

for (const name of ['useSwipeToClose', 'useExpandableSheet']) {
  test(`${name}: OS touch cancellation restores the sheet without dismissing it`, () => {
    const h = mountSheet(name);
    dragBody(h).onTouchCancel(h.touch(260, 0));
    h.advance(1_000);
    assert.equal(h.closeCount, 0);
    assert.match(h.sheet.style.transform, /^translate3d\(0, 0(?:px)?, 0\)$/);
    assert.equal(h.sheet.style.willChange, '');
    h.unmount();
  });

  test(`${name}: adding a second finger cancels a locked drag`, () => {
    const h = mountSheet(name);
    const handlers = dragBody(h);
    handlers.onTouchMove(h.touch(280, 2));
    handlers.onTouchEnd(h.touch(280, 0));
    h.advance(1_000);
    assert.equal(h.closeCount, 0);
    assert.match(h.sheet.style.transform, /^translate3d\(0, 0(?:px)?, 0\)$/);
    h.unmount();
  });

  test(`${name}: an intentional swipe closes exactly once after the exit finishes`, () => {
    const h = mountSheet(name);
    const handlers = dragBody(h);
    handlers.onTouchEnd(h.touch(260, 0));
    handlers.onTouchEnd(h.touch(260, 0));
    h.advance(239);
    assert.equal(h.closeCount, 0);
    h.advance(1);
    assert.equal(h.closeCount, 1);
    assert.equal(h.pendingTimers, 0);
    h.unmount();
  });

  test(`${name}: unmount cancels pending frames, timers and native listeners`, () => {
    const h = mountSheet(name);
    dragBody(h).onTouchEnd(h.touch(260, 0));
    h.unmount();
    h.advance(1_000);
    assert.equal(h.closeCount, 0);
    assert.equal(h.pendingTimers, 0);
    assert.equal(h.scroller.listeners.size, 0);
  });

  test(`${name}: reduced motion dismisses without waiting for an animation`, () => {
    const h = mountSheet(name, { reduced: true });
    dragBody(h).onTouchEnd(h.touch(260, 0));
    assert.equal(h.sheet.style.transition, 'none');
    h.advance(0);
    assert.equal(h.closeCount, 1);
    h.unmount();
  });
}

test('grabber: a synthesized click after an upward drag cannot undo expansion', () => {
  const h = mountSheet('useExpandableSheet');
  h.api.headerHandlers.onPointerDown(h.pointer(200));
  h.advance(100);
  h.api.headerHandlers.onPointerMove(h.pointer(100));
  h.api.headerHandlers.onPointerUp(h.pointer(100));
  h.render();
  h.api.grabberProps.onClick();
  h.render();
  assert.equal(h.api.sheetState, 'fullscreen');
  h.advance(400);
  h.api.grabberProps.onClick();
  h.render();
  assert.equal(h.api.sheetState, 'default');
  h.unmount();
});

test('fullscreen sheet: a normal downward swipe collapses before dismissal', () => {
  const h = mountSheet('useExpandableSheet', { initialState: 'fullscreen' });
  dragBody(h).onTouchEnd(h.touch(260, 0));
  h.render();
  h.advance(1_000);
  assert.equal(h.api.sheetState, 'default');
  assert.equal(h.closeCount, 0);
  h.unmount();
});

test('fullscreen sheet: a large downward pull dismisses directly', () => {
  const h = mountSheet('useExpandableSheet', { initialState: 'fullscreen' });
  h.sheet.height = 800;
  const handlers = h.api.bodyHandlers;
  handlers.onTouchStart(h.touch(80));
  h.advance(20);
  handlers.onTouchMove(h.touch(130));
  h.advance(20);
  handlers.onTouchMove(h.touch(460));
  h.advance(16);
  handlers.onTouchEnd(h.touch(460, 0));
  h.render();
  h.advance(400);
  assert.equal(h.closeCount, 1);
  h.unmount();
});

test('header controls allow vertical sheet drag while preserving normal taps', () => {
  const h = mountSheet('useExpandableSheet');
  const buttonTarget = Object.assign(new h.sheet.constructor(), { control: 'button' });
  // Vertical drag starting on a header button expands to fullscreen and suppresses trailing click
  h.api.headerHandlers.onPointerDown(h.pointer(240, { target: buttonTarget }));
  h.advance(20);
  h.api.headerHandlers.onPointerMove(h.pointer(230, { target: buttonTarget }));
  h.advance(20);
  h.api.headerHandlers.onPointerMove(h.pointer(170, { target: buttonTarget }));
  h.api.headerHandlers.onPointerUp(h.pointer(170, { target: buttonTarget }));
  h.render();
  assert.equal(h.api.sheetState, 'fullscreen');
  let prevented = 0;
  let stopped = 0;
  h.api.headerHandlers.onClickCapture({
    preventDefault() { prevented += 1; },
    stopPropagation() { stopped += 1; },
  });
  assert.equal(prevented, 1);
  assert.equal(stopped, 1);

  // Tap without drag on a header button does not toggle state and leaves click untouched
  h.advance(100);
  h.api.headerHandlers.onPointerDown(h.pointer(200, { target: buttonTarget }));
  h.advance(20);
  h.api.headerHandlers.onPointerUp(h.pointer(201, { target: buttonTarget }));
  h.render();
  assert.equal(h.api.sheetState, 'fullscreen');
  h.api.headerHandlers.onClickCapture({
    preventDefault() { prevented += 1; },
    stopPropagation() { stopped += 1; },
  });
  assert.equal(prevented, 1);
  assert.equal(stopped, 1);
  h.unmount();
});

test('bottom sheets use expandable sheet hooks, grabber bars, and animated closes', () => {
  const readComponent = (rel) => {
    const source = fs.readFileSync(new URL(`../../components/${rel}`, import.meta.url), 'utf8');
    return rel === 'HomeBoardChapter.tsx'
      ? source + readComponent('home/HomeBoardChapterView.tsx')
      : source;
  };
  for (const rel of [
    'CourseReviewsSheet.tsx',
    'TimetableChapter.tsx',
    'HomeBoardChapter.tsx',
    'koma/CampusInstagramFeed.tsx',
    'koma/ClubDetailView.tsx',
    'koma/CampusFollowListSheet.tsx',
  ]) {
    const chapterSrc = readComponent(rel);
    const overlayMap = {
      'TimetableChapter.tsx': ['timetable/TimetableOverlays.tsx', /<TimetableOverlays\b/],
      'HomeBoardChapter.tsx': ['board/BoardOverlays.tsx', /<BoardOverlays\b/],
      'KomaTomoChapter.tsx': ['koma/KomaTomoOverlays.tsx', /<KomaTomoOverlays\b/],
      'koma/CampusInstagramFeed.tsx': ['koma/CampusInstagramFeedOverlays.tsx', /<CampusInstagramFeedOverlays\b/],
    };
    const overlay = overlayMap[rel];
    const overlayRel = overlay?.[0] ?? null;
    const stateHookSrc = rel === 'HomeBoardChapter.tsx'
      ? `\n${readComponent('home/useHomeBoardChapterOverlayState.ts')}`
      : '';
    const src = overlayRel ? `${chapterSrc}\n${readComponent(overlayRel)}${stateHookSrc}` : chapterSrc;
    if (overlay) assert.match(chapterSrc, overlay[1]);
    assert.doesNotMatch(src, /useSwipeToClose\s*\(/, `${rel} should not call legacy useSwipeToClose`);
    assert.match(src, /useExpandableSheet\s*\(/, `${rel} should use useExpandableSheet`);
    assert.match(src, /<SheetGrabberBar\b/, `${rel} should render SheetGrabberBar`);
    assert.match(src, /\.animateClose/, `${rel} should call animateClose`);
  }
  const followSheet = readComponent('koma/CampusFollowListSheet.tsx');
  assert.match(followSheet, /getExpandableSheetOverlayClass\(/);
  assert.match(followSheet, /getExpandableSheetFrameClass\(/);
  const mapModals = readComponent('map/KomaNaviSpotMapModals.tsx');
  assert.doesNotMatch(mapModals, /useExpandableSheet/);
});

function viewportHarness({ hasVisualViewport = true, previousValue = '' } = {}) {
  const properties = new Map(previousValue ? [['--kn-visual-viewport-height', previousValue]] : []);
  let writes = 0;
  const emitter = (fields = {}) => {
    const listeners = new Set();
    return {
      ...fields, listeners,
      addEventListener: (_name, callback) => listeners.add(callback),
      removeEventListener: (_name, callback) => listeners.delete(callback),
      resize: () => listeners.forEach((callback) => callback()),
    };
  };
  const viewport = emitter({ height: 720, scale: 1 });
  const window = emitter({ innerHeight: 720, visualViewport: hasVisualViewport ? viewport : undefined });
  const style = {
    getPropertyValue: (key) => properties.get(key) ?? '',
    getPropertyPriority: () => '',
    setProperty: (key, value) => { writes += 1; properties.set(key, value); },
    removeProperty: (key) => properties.delete(key),
  };
  const { subscribeVisualViewportHeight } = loadModule('../visualViewport.ts', {
    window, document: { documentElement: { style } },
  });
  return {
    viewport, window, style, subscribe: subscribeVisualViewportHeight,
    get height() { return style.getPropertyValue('--kn-visual-viewport-height'); },
    get writes() { return writes; },
  };
}

test('viewport: keyboard opening/closing updates before chat rAF and skips duplicate writes', () => {
  const h = viewportHarness();
  const cleanup = h.subscribe();
  assert.equal(h.height, '720px');
  for (const height of [610, 470, 340]) {
    h.viewport.height = height;
    h.viewport.resize();
    assert.equal(h.height, `${height}px`);
  }
  const writes = h.writes;
  h.viewport.resize();
  h.window.resize();
  assert.equal(h.writes, writes);
  h.viewport.height = 720;
  h.viewport.resize();
  assert.equal(h.height, '720px');
  cleanup();
  assert.equal(h.height, '');
  assert.equal(h.viewport.listeners.size + h.window.listeners.size, 0);
});

test('viewport: pinch zoom and invalid transient heights cannot collapse the shell', () => {
  const h = viewportHarness();
  const cleanup = h.subscribe();
  h.viewport.scale = 2;
  h.viewport.height = 360;
  h.viewport.resize();
  assert.equal(h.height, '720px');
  h.viewport.scale = 1;
  for (const height of [0, -1, NaN]) {
    h.viewport.height = height;
    h.viewport.resize();
    assert.equal(h.height, '720px');
  }
  h.viewport.height = 359.6;
  h.window.resize();
  assert.equal(h.height, '360px');
  cleanup();
});

test('viewport: missing visualViewport falls back to innerHeight and handles rotation', () => {
  const h = viewportHarness({ hasVisualViewport: false });
  const cleanup = h.subscribe();
  h.window.innerHeight = 360;
  h.window.resize();
  assert.equal(h.height, '360px');
  cleanup();
  assert.equal(h.window.listeners.size, 0);
});

test('viewport: repeated mount/cleanup restores inline styles without leaking listeners', () => {
  const h = viewportHarness({ previousValue: '75vh' });
  h.subscribe()();
  assert.equal(h.height, '75vh');
  const cleanup = h.subscribe();
  assert.equal(h.viewport.listeners.size, 1);
  assert.equal(h.window.listeners.size, 1);
  h.style.setProperty('--kn-visual-viewport-height', '640px');
  cleanup();
  assert.equal(h.height, '640px', 'cleanup must not overwrite another owner');
  assert.equal(h.viewport.listeners.size + h.window.listeners.size, 0);
});

function importSheetBodyHarness(fullscreen = false) {
  const source = fs.readFileSync(new URL('../../components/useTimetableImportSheet.ts', import.meta.url), 'utf8');
  const modalSource = fs.readFileSync(new URL('../../components/TimetableImportModal.tsx', import.meta.url), 'utf8');
  const ast = ts.createSourceFile('useTimetableImportSheet.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const modalAst = ts.createSourceFile('TimetableImportModal.tsx', modalSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const declarations = new Map();
  let cancelHandler;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      declarations.set(node.name.text, node.getText(ast));
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  function findCancelHandler(node) {
    if (ts.isJsxAttribute(node) && node.name.getText(modalAst) === 'onTouchCancel' && ts.isJsxExpression(node.initializer)) {
      cancelHandler = node.initializer.expression.getText(modalAst);
    }
    ts.forEachChild(node, findCancelHandler);
  }
  findCancelHandler(modalAst);
  // Evaluate the actual local handlers, without starting OCR, catalog loading or rendering.
  const names = [
    'SHEET_COLLAPSE_DOWN_THRESHOLD_PX', 'SHEET_CLOSE_DOWN_THRESHOLD_PX', 'SHEET_FLICK_VELOCITY_PX_MS',
    'finishBodyDrag', 'handleBodyTouchMove',
  ];
  const body = names.map((name) => {
    assert.ok(declarations.has(name), `Missing production handler: ${name}`);
    return `const ${declarations.get(name)};`;
  }).join('\n');
  assert.ok(cancelHandler);
  const script = ts.transpileModule(`${body}\n({finishBodyDrag, handleBodyTouchMove, cancel: ${cancelHandler}});`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const outcome = { closed: 0, snapped: 0, state: fullscreen ? 'fullscreen' : 'default' };
  const dragRef = { current: { active: true, source: 'body', locked: true, dy: 150, fingerDy: 150, startTime: 0 } };
  const handlers = vm.runInNewContext(script, {
    dragRef, sheetStateRef: { current: outcome.state }, performance: { now: () => 100 },
    snapBackToRest: () => { outcome.snapped += 1; },
    animateClose: () => { outcome.closed += 1; },
    transitionSheetState: (state) => { outcome.state = state; },
    moveBodyDrag: () => {},
    nativeBodyMoves: { current: new WeakSet() },
  });
  return { handlers, outcome };
}

test('import sheet: touchcancel and multitouch never discard an in-progress import', () => {
  for (const fullscreen of [false, true]) {
    for (const multiTouch of [false, true]) {
      const { handlers, outcome } = importSheetBodyHarness(fullscreen);
      if (multiTouch) handlers.handleBodyTouchMove({ touches: [{}, {}] });
      else handlers.cancel();
      handlers.finishBodyDrag();
      assert.equal(outcome.closed, 0);
      assert.equal(outcome.snapped, 1);
      assert.equal(outcome.state, fullscreen ? 'fullscreen' : 'default');
    }
  }
});

test('import sheet: an intentional release still collapses fullscreen or closes compact', () => {
  for (const fullscreen of [false, true]) {
    const { handlers, outcome } = importSheetBodyHarness(fullscreen);
    handlers.finishBodyDrag();
    assert.equal(outcome.state, 'default');
    assert.equal(outcome.closed, fullscreen ? 0 : 1);
  }
});

test('Category swipes hand off to adjacent screens only at the ends', () => {
  const { event, useCategorySwipe } = mountCommunitySwipe();
  const calls = [];
  const SwipeHarness = (value, x) => {
    const api = useCategorySwipe(['all', 'unread'], value, v => calls.push(v), {
      left: () => calls.push('map'), right: () => calls.push('timetable'),
    });
    api.onTouchStartCapture(event(150));
    api.onTouchMoveCapture(event(x));
    api.onTouchEnd({ ...event(x), touches: [], changedTouches: event(x).touches });
  };
  SwipeHarness('all', 70);
  SwipeHarness('unread', 70);
  SwipeHarness('unread', 230);
  SwipeHarness('all', 230);
  assert.deepEqual(calls, ['unread', 'map', 'all', 'timetable']);
});

test('Group schedules preserve old labels, validate dates and order recurring days', () => {
  const { groupSchedule } = loadModule('../groupSchedule.ts', {}, { './meetupDate': loadModule('../meetupDate.ts', {}) });
  const schedule = value => groupSchedule(value, '2026-12-13');
  assert.equal(schedule('昼休み').label, '昼休み');
  assert.equal(schedule('schedule|once|2026-12-17|13:00|14:30').label, '2026/12/17（木） 13:00〜14:30');
  assert.equal(schedule('schedule|weekly|木月|17:00|').label, '毎週 月・木 17:00〜');
  for (const invalid of ['once|2026-12-12||', 'once|2027-02-29||', 'weekly|||', 'weekly|日|14:00|13:00']) {
    assert.ok(schedule('schedule|' + invalid).error);
  }
});

test('Middle categories never switch chapters, including a flick with no move frame', () => {
  const { event, useCategorySwipe } = mountCommunitySwipe();
  const calls = [];
  const MountHarness = (topic, disabled = false) => useCategorySwipe(['all', 'campus', 'photos'], topic,
    item => calls.push(item), { left: () => calls.push('talk'), right: () => calls.push('groups'), disabled });
  for (const end of [40, 270]) {
    const swipe = MountHarness('campus');
    swipe.onTouchStartCapture(event(150));
    swipe.onTouchEnd({ ...event(end), touches: [], changedTouches: event(end).touches });
  }
  for (const api of [MountHarness('saved'), MountHarness('all', true)]) {
    api.onPointerDown(event(150));
    api.onPointerMove(event(35));
    api.onPointerUp(event(30));
  }
  assert.deepEqual(calls, ['photos', 'all', 'all']);
});

test('Canceled or lost-capture community swipes clear click suppression immediately', () => {
  const { api, event } = mountCommunitySwipe();
  api.onTouchStartCapture(event(180));
  api.onTouchMoveCapture(event(110));
  api.onTouchCancel();
  let prevented = 0;
  api.onClickCapture({ ...event(110), detail: 1, preventDefault: () => prevented++ });
  assert.equal(prevented, 0);

  api.onPointerDown(event(60));
  api.onPointerMove(event(140));
  api.onLostPointerCapture(event(140));
  api.onClickCapture({ ...event(140), detail: 1, preventDefault: () => prevented++ });
  assert.equal(prevented, 0);
});

test('KomaTomo chrome forwarding and touch lockup guards stay intact', () => {
  const komaTomoParent = fs.readFileSync(new URL('../../components/KomaTomoChapter.tsx', import.meta.url), 'utf8');
  assert.match(komaTomoParent, /<KomaTomoOverlays\b/);
  const komaTomo = komaTomoParent + fs.readFileSync(new URL('../../components/koma/KomaTomoCommunityView.tsx', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../../components/koma/KomaTomoOverlays.tsx', import.meta.url), 'utf8');
  assert.match(komaTomo, /renderChrome=\{\(close, part\) => renderCommunityChrome\('talk', close, part\)\}/);
  assert.match(komaTomo, /renderMyChrome=\{\(close, part\) => renderCommunityChrome\('my', close, part\)\}/);

  const chapterSwipe = fs.readFileSync(new URL('../../hooks/useChapterSwipe.ts', import.meta.url), 'utf8');
  assert.match(chapterSwipe, /onTouchCancel:\s*\(\)\s*=>\s*\{[\s\S]{0,220}st\.mode = 'idle';/);

  const swipeClose = fs.readFileSync(new URL('../useSwipeToClose.ts', import.meta.url), 'utf8');
  assert.match(swipeClose, /onLostPointerCapture:\s*\(e: React\.PointerEvent<HTMLDivElement>\)\s*=>\s*finishHeaderDrag\(e, true\)/);

  const ttImport = fs.readFileSync(new URL('../../components/TimetableImportModal.tsx', import.meta.url), 'utf8');
  assert.match(ttImport, /onLostPointerCapture=\{\(e\) => finishHeaderDrag\(e, true\)\}/);

  const homeBoard = fs.readFileSync(new URL('../../components/HomeBoardChapter.tsx', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../../components/home/HomeBoardChapterView.tsx', import.meta.url), 'utf8')
    + fs.readFileSync(new URL('../../components/home/HomeBoardChapterMainView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(homeBoard, /\btouch-pan-x\b(?!\s+touch-pan-y)/);
  assert.match(homeBoard, /<HomeBoardChapterView\b/);
  assert.match(homeBoard, /ref=\{rootRef\}/);
  assert.match(homeBoard, /ref=\{homeScrollRef\}/);
  assert.match(homeBoard, /className="!static shrink-0"/);
});
