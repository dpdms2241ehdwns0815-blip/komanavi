import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)('typescript');

function load(relativePath, imports, globals) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  });
  const loadedModule = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loadedModule, exports: loadedModule.exports,
    require: (name) => {
      assert.ok(name in imports, `Unexpected dependency: ${name}`);
      return imports[name];
    },
    ...globals,
  });
  return loadedModule.exports;
}

// Runs production handlers; browser gesture arbitration and frame timing need a real WebView.
function mountPull(initialTop = 0) {
  class Element {
    listeners = new Map();
    style = {};
    scrollTop = 0;
    scrollHeight = 500;
    clientHeight = 200;
    parentElement = null;
    closest() { return null; }
    addEventListener(name, fn, options) { this.listeners.set(name, { fn, options }); }
    removeEventListener(name, fn) {
      if (this.listeners.get(name)?.fn === fn) this.listeners.delete(name);
    }
  }
  let top = initialTop;
  let now = 0;
  let refreshed = 0;
  const phases = [];
  const cleanups = [];
  const window = {
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => ({ overflowY: 'auto' }),
    requestAnimationFrame: () => 1,
    cancelAnimationFrame() {},
    setTimeout: () => 1,
    clearTimeout() {},
  };
  const globals = { window, HTMLElement: Element, Date: { now: () => now } };
  const react = {
    useRef: (current) => ({ current }),
    useCallback: (fn) => fn,
    useState: (initial) => [initial, (value) => phases.push(value)],
    useEffect: (fn) => { cleanups.push(fn()); },
  };
  const physics = load('../gesturePhysics.ts', {}, globals);
  const { usePullToRefresh: mountPullToRefresh } = load('../usePullToRefresh.tsx', {
    react, '@/lib/gesturePhysics': physics,
  }, globals);
  const api = mountPullToRefresh({ getScrollTop: () => top, onRefresh: () => { refreshed++; } });
  const node = new Element();
  api.containerRef(node);
  function fire(name, x, y, count = 1, target = node) {
    now += 30;
    let prevented = 0;
    const point = { clientX: x, clientY: y };
    const e = {
      target, touches: Array.from({ length: count }, () => point),
      changedTouches: [point], cancelable: true, preventDefault: () => { prevented++; },
    };
    node.listeners.get(name)?.fn(e);
    const handler = { touchstart: 'onTouchStart', touchmove: 'onTouchMove', touchend: 'onTouchEnd', touchcancel: 'onTouchCancel' }[name];
    api.handlers[handler]({ ...e, nativeEvent: e });
    return prevented;
  }
  return {
    api, node, fire, phases, Element,
    setTop: (value) => { top = value; },
    refreshed: () => refreshed,
    cleanup: () => cleanups.forEach((fn) => fn?.()),
  };
}

test('A scroll starting below the top never installs a blocking move listener or turns into refresh', () => {
  const h = mountPull(200);
  assert.equal(h.node.listeners.get('touchstart').options.passive, true);
  h.fire('touchstart', 100, 100);
  assert.equal(h.node.listeners.has('touchmove'), false);
  h.setTop(0);
  assert.equal(h.fire('touchmove', 100, 300), 0);
  h.fire('touchend', 100, 320, 0);
  assert.equal(h.refreshed(), 0);
  assert.deepEqual(h.phases, []);
});

test('Positive fractional scrollTop and scrolled nested lists remain native scrolls', () => {
  for (const nested of [false, true]) {
    const h = mountPull(nested ? 0 : 0.5);
    const child = new h.Element();
    child.parentElement = h.node;
    child.scrollTop = 0.5;
    h.fire('touchstart', 100, 100, 1, nested ? child : h.node);
    assert.equal(h.node.listeners.has('touchmove'), false);
    assert.equal(h.fire('touchmove', 100, 300), 0);
    assert.deepEqual(h.phases, []);
  }
});

test('Upward and diagonal movement lock out refresh until the next touchstart', () => {
  for (const [dx, dy] of [[0, -16], [14, 14], [10, 15], [30, 2]]) {
    const h = mountPull();
    h.fire('touchstart', 100, 100);
    assert.equal(h.fire('touchmove', 100 + dx, 100 + dy), 0);
    assert.equal(h.node.listeners.has('touchmove'), false);
    assert.equal(h.fire('touchmove', 100, 320), 0);
    h.fire('touchend', 100, 320, 0);
    assert.equal(h.refreshed(), 0);
    assert.deepEqual(h.phases, []);
  }
});

test('Only a clear downward pull at the top cancels native movement and refreshes once', () => {
  const h = mountPull();
  h.fire('touchstart', 100, 100);
  assert.equal(h.fire('touchmove', 102, 108), 0);
  assert.equal(h.fire('touchmove', 104, 180), 1);
  assert.deepEqual(h.phases, ['pulling', 'armed']);
  h.api.handlers.onPointerUp({ pointerType: 'touch' });
  assert.equal(h.refreshed(), 0);
  h.fire('touchend', 104, 180, 0);
  h.fire('touchend', 104, 180, 0);
  assert.equal(h.refreshed(), 1);
  assert.equal(h.node.listeners.has('touchmove'), false);
});

test('Reattaching a consumer ref during a phase render preserves an active pull', () => {
  const h = mountPull();
  h.fire('touchstart', 100, 100);
  assert.equal(h.fire('touchmove', 100, 125), 1);
  h.api.containerRef(null);
  h.api.containerRef(h.node);
  assert.equal(h.fire('touchmove', 100, 180), 1);
  h.fire('touchend', 100, 180, 0);
  assert.equal(h.refreshed(), 1);
});

test('A first move exactly at the pull deadzone keeps the pull eligible', () => {
  const h = mountPull();
  h.fire('touchstart', 100, 100);
  assert.equal(h.fire('touchmove', 100, 112), 1);
  assert.equal(h.fire('touchmove', 100, 180), 1);
  h.fire('touchend', 100, 180, 0);
  assert.equal(h.refreshed(), 1);
});

test('Cancellation, pinch, or leaving scrollTop zero releases a pull without refreshing', () => {
  for (const mode of ['cancel', 'pinch', 'scroll']) {
    const h = mountPull();
    h.fire('touchstart', 100, 100);
    assert.equal(h.fire('touchmove', 100, 180), 1);
    if (mode === 'cancel') h.fire('touchcancel', 100, 180, 0);
    if (mode === 'pinch') assert.equal(h.fire('touchmove', 100, 200, 2), 0);
    if (mode === 'scroll') {
      h.setTop(1);
      assert.equal(h.fire('touchmove', 100, 200), 0);
    }
    h.fire('touchend', 100, 200, 0);
    assert.equal(h.refreshed(), 0);
    assert.equal(h.node.listeners.has('touchmove'), false);
    h.cleanup();
    assert.equal(h.node.listeners.size, 0);
  }
});

test('Chapter direction lock survives a vertical gesture turning horizontal, then resets on release', () => {
  const frames = [];
  const switched = [];
  const globals = {
    window: {
      requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
      cancelAnimationFrame() {}, setTimeout() {},
      matchMedia: () => ({ matches: false }),
    },
  };
  const physics = load('../gesturePhysics.ts', {}, globals);
  const { useChapterSwipe } = load('../../hooks/useChapterSwipe.ts', {
    react: {
      useRef: (current) => ({ current }), useCallback: (fn) => fn,
      useMemo: (fn) => fn(), useEffect() {},
    },
    '@/lib/gesturePhysics': physics,
    '@/lib/nativeGoogleMaps': { setNativeMapChapterSliding() {} },
    '@/lib/overlayNavigation': { isOverlaySwipeBlocked: () => false },
  }, globals);
  const api = useChapterSwipe({
    activeChapter: 1, setActiveChapter: (value) => switched.push(value),
    tutorialLiveRef: { current: false }, reloadLocalReadPreferences() {}, overlayBlocked: false,
  });
  const track = { style: {} };
  api.trackRef.current = track;
  const currentTarget = { getBoundingClientRect: () => ({ left: 0, width: 360 }) };
  const target = { closest: () => null };
  const event = (x, y) => ({
    touches: [{ clientX: x, clientY: y }], currentTarget, target,
    preventDefault() { assert.fail('Chapter touch handlers must not cancel native scrolling'); },
  });
  const handlers = api.chapterViewportProps;
  handlers.onTouchStart(event(180, 100));
  handlers.onTouchMove(event(192, 112));
  handlers.onTouchMove(event(80, 112));
  handlers.onTouchEnd();
  assert.deepEqual(switched, []);
  assert.equal(frames.length, 0);
  assert.equal(track.style.transform, undefined);
  handlers.onTouchStart(event(180, 100));
  handlers.onTouchMove(event(160, 101));
  handlers.onTouchMove(event(80, 103));
  frames.splice(0).forEach((fn) => fn());
  assert.match(track.style.transform, /translate3d/);
  handlers.onTouchEnd();
  assert.deepEqual(switched, [2]);
  let preventedClicks = 0;
  const click = { preventDefault: () => preventedClicks++, stopPropagation() {} };
  handlers.onClickCapture(click);
  assert.equal(preventedClicks, 1, 'Only the synthetic click after a swipe is suppressed');
  handlers.onTouchStart(event(180, 100));
  handlers.onTouchEnd();
  handlers.onClickCapture(click);
  assert.equal(preventedClicks, 1, 'The next intentional tap remains available');
});

test('Swiping left past the last campus notice card transitions from Home to Timetable chapter', () => {
  const frames = [];
  const switched = [];
  const globals = {
    window: {
      requestAnimationFrame: (fn) => { frames.push(fn); return frames.length; },
      cancelAnimationFrame() {}, setTimeout() {},
      matchMedia: () => ({ matches: false }),
    },
  };
  const physics = load('../gesturePhysics.ts', {}, globals);
  const { useChapterSwipe } = load('../../hooks/useChapterSwipe.ts', {
    react: {
      useRef: (current) => ({ current }), useCallback: (fn) => fn,
      useMemo: (fn) => fn(), useEffect() {},
    },
    '@/lib/gesturePhysics': physics,
    '@/lib/nativeGoogleMaps': { setNativeMapChapterSliding() {} },
    '@/lib/overlayNavigation': { isOverlaySwipeBlocked: () => false },
  }, globals);

  const api = useChapterSwipe({
    activeChapter: 0,
    setActiveChapter: (value) => switched.push(value),
    tutorialLiveRef: { current: false },
    reloadLocalReadPreferences() {},
    overlayBlocked: false,
  });
  const track = { style: {} };
  api.trackRef.current = track;
  const currentTarget = { getBoundingClientRect: () => ({ left: 0, width: 360 }) };
  const noticeScroller = { scrollLeft: 0, clientWidth: 360, scrollWidth: 900 };
  const target = {
    closest: (selector) => {
      if (selector.includes('data-no-chapter-swipe="strict"')) return null;
      if (selector.includes('[data-no-chapter-swipe]')) return noticeScroller;
      return null;
    },
  };
  const touchEvent = (x, y) => ({
    touches: [{ clientX: x, clientY: y }],
    currentTarget,
    target,
    preventDefault() { assert.fail('Chapter touch handlers must not cancel native scrolling'); },
  });
  const handlers = api.chapterViewportProps;

  // 1. Mid-carousel swipe left yields to notice cards and does NOT switch chapter
  noticeScroller.scrollLeft = 0;
  handlers.onTouchStart(touchEvent(260, 180));
  handlers.onTouchMove(touchEvent(140, 182));
  handlers.onTouchEnd();
  assert.deepEqual(switched, []);

  // 2. Gesture starting 16px before the end still yields even if scrollLeft hits end mid-gesture
  noticeScroller.scrollLeft = 524;
  handlers.onTouchStart(touchEvent(260, 180));
  noticeScroller.scrollLeft = 540;
  handlers.onTouchMove(touchEvent(140, 181));
  handlers.onTouchEnd();
  assert.deepEqual(switched, []);

  // 3. At the last notice card (within subpixel tolerance), swiping RIGHT still scrolls back to previous notices
  noticeScroller.scrollLeft = 538;
  handlers.onTouchStart(touchEvent(120, 180));
  assert.equal(noticeScroller.scrollLeft, 540, 'Snaps near-end subpixel gap to exact maxScroll on touchstart');
  handlers.onTouchMove(touchEvent(240, 181));
  handlers.onTouchEnd();
  assert.deepEqual(switched, []);

  // 4. At the last notice card, swiping LEFT transitions cleanly to Timetable chapter (1)
  noticeScroller.scrollLeft = 538;
  handlers.onTouchStart(touchEvent(260, 180));
  handlers.onTouchMove(touchEvent(240, 181));
  handlers.onTouchMove(touchEvent(140, 182));
  frames.splice(0).forEach((fn) => fn());
  assert.match(track.style.transform, /translate3d/);
  handlers.onTouchEnd();
  assert.deepEqual(switched, [1]);

  // Verify the extracted campus notice strip uses edge passthrough instead of strict lock
  const homeBoardSrc = fs.readFileSync(
    new URL('../../components/home/HomeNoticeStrip.tsx', import.meta.url),
    'utf8'
  );
  const noticeStripIdx = homeBoardSrc.indexOf('ref={noticeScrollRef}');
  assert.ok(noticeStripIdx > 0);
  const noticeStripHead = homeBoardSrc.slice(noticeStripIdx, noticeStripIdx + 700);
  assert.ok(noticeStripHead.includes('data-no-chapter-swipe="edge"'));
  assert.ok(!noticeStripHead.includes('data-no-chapter-swipe="strict"'));
  assert.ok(!noticeStripHead.includes('overscroll-x-contain'));
});
