import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const ts = createRequire(import.meta.url)('typescript');
function source(file) { return fs.readFileSync(new URL(file, import.meta.url), 'utf8'); }
function ast(file) { return ts.createSourceFile(file, source(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); }
function evaluate(expression, globals) {
  const code = ts.transpileModule(`(${expression});`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  return vm.runInNewContext(code, globals);
}
function findNode(tree, predicate) {
  if (predicate(tree)) return tree;
  return ts.forEachChild(tree, (node) => findNode(node, predicate));
}

test('Nickname form trims and saves on submit, reports failures and releases its busy state', async () => {
  const tree = ast('../../components/MyPageProfileEditForm.tsx');
  const submit = findNode(tree, (node) => ts.isJsxAttribute(node) && node.name.getText(tree) === 'onSubmit'
    && node.getText(tree).includes('props.onSaveNickname'));
  assert.ok(submit);
  for (const fail of [false, true]) {
    const calls = [];
    const states = [];
    const handler = evaluate(submit.initializer.expression.getText(tree), {
      nickDraft: '  新しい名前  ', nicknameSaving: false,
      props: { onSaveNickname: async (name) => { calls.push(name); if (fail) throw new Error('同期失敗'); } },
      setNicknameSaving: (value) => states.push(['busy', value]),
      showAppToast: (value, tone) => states.push(['result', value, tone]),
      setNickDraft: (value) => states.push(['draft', value]), Error,
    });
    await handler({ preventDefault() {} });
    assert.deepEqual(calls, ['新しい名前']);
    assert.deepEqual(states.at(-1), ['busy', false]);
    assert.deepEqual(states.find(([key]) => key === 'result'),
      ['result', fail ? '同期失敗' : 'ニックネームを保存しました', fail ? 'error' : undefined]);
    assert.equal(states.some(([key]) => key === 'draft'), !fail);
  }
});

test('Koma discovery filters expose same course, same faculty, and same free slot without gender filtering', () => {
  const src = fs.readFileSync(new URL('../../components/KomaTomoChapter.tsx', import.meta.url), 'utf8');
  assert.match(src, /id: 'all', label: 'すべて'/);
  assert.match(src, /id: 'same_course', label: '同じ授業'/);
  assert.match(src, /id: 'same_faculty', label: '同じ学部'/);
  assert.match(src, /id: 'same_free', label: '同じ空きコマ'/);
  assert.doesNotMatch(src, /p\.gender\s*!==|!p\.showGender|draftGender/);
});

test('Repeated community bottom-tab taps never open the menu; changing tabs still navigates', () => {
  const tree = ast('../../components/koma/useKomaTomoCommunityNavigation.tsx');
  const tabProps = findNode(tree, (node) => ts.isVariableDeclaration(node) && node.name.getText(tree) === 'tabProps');
  const click = findNode(tabProps, (node) => ts.isPropertyAssignment(node) && node.name.getText(tree) === 'onClick');
  assert.ok(click);
  const selected = [];
  const build = (id) => evaluate(click.initializer.getText(tree), {
    tab: 'feed', id, close() {}, selectCommunityTab: (next) => selected.push(next),
    openMenu: () => assert.fail('The hamburger is the only menu trigger'),
  });
  build('feed')(); build('feed')();
  assert.deepEqual(selected, []);
  build('talk')();
  assert.deepEqual(selected, ['talk']);
});

test('Light accent tokens use Toss blue', () => {
  const css = source('../../app/globals.css');
  assert.equal((css.match(/--kn-brand: #2563EB;/g) ?? []).length, 1);
  assert.equal((css.match(/--brand-primary-rgb: 49 130 246;/g) ?? []).length, 1);
  assert.match(css, /\.kn-koma-theme\s*\{[\s\S]*--kn-brand:\s*#3182F6;/);
  const komaSrc = source('../../components/KomaTomoChapter.tsx');
  const portalSrc = source('../../components/ModalPortal.tsx');
  assert.match(komaSrc, /ModalPortalThemeProvider themeClassName="kn-koma-theme"/);
  assert.match(portalSrc, /ModalPortalThemeContext/);
});

test('Received requests open by tab, swipe and direct navigation even with outbound requests off', () => {
  const flags = { enableKomaPersonalRequests: false };
  const inbox = ast('../../components/koma/KomaInboxModal.tsx');
  const chapter = ast('../../components/koma/useKomaTomoCommunityNavigation.tsx');
  function binding(tree, name, globals) {
    const variable = findNode(tree, node => ts.isVariableDeclaration(node) && node.name.getText(tree) === name);
    return evaluate(variable.initializer.getText(tree), { FIRST_RELEASE_FEATURE_FLAGS: flags, ...globals });
  }
  const events = [];
  const switchInboxTab = binding(inbox, 'switchInboxTab', {
    activeTab: 'threads', setTabAnimClass() {}, setActiveTab: v => events.push(v),
    onTabChange: v => events.push(v),
  });
  switchInboxTab('requests');
  binding(inbox, 'swipeToRequests', { activeTab: 'threads', hapticLight() {}, switchInboxTab })();
  const props = { isGuest: false, onRequireAuthGate: () => events.push('auth') };
  const open = binding(chapter, 'selectCommunityTab', {
    props, clearOverlayReturnActions() {}, dispatchKomaCloseOverlay() {}, setMyProfileOpen() {}, setSearchTab() {}, setActiveKthId() {}, setSheetProfileId() {}, setInboxTab: v => events.push(v), setInboxOpen: v => events.push(v),
  });
  open('talk', 'requests');
  props.isGuest = true;
  open('talk', 'requests');
  assert.deepEqual(events, ['requests', 'requests', 'requests', 'requests', 'requests', true, 'auth']);
});

test('Unread filter and dots agree on visible unmuted conversations, including photo-only messages', () => {
  const tree = ast('../../components/MessagesChapter.tsx');
  const selected = (name, globals) => evaluate(findNode(tree, node =>
    ts.isVariableDeclaration(node) && node.name.getText(tree) === name).initializer.getText(tree), globals);
  const React = { useMemo: (fn) => fn() };
  const threadPrefs = { muted: ['muted'] };
  const props = { activeThreadId: 'active' };
  const hasReadableUnread = selected('hasReadableUnread', { threadPrefs, props });
  const allThreads = ['photo', 'muted', 'active', 'read'].map(id =>
    ({ id, unread: id !== 'read', messages: [{ mediaType: 'image', text: '' }] }));
  const unreadThreads = selected('unreadThreads', { React, allThreads, hasReadableUnread, threadPrefs, props });
  const filter = threadFilter => {
    const scopedThreads = selected('scopedThreads', { threadFilter, unreadThreads, allThreads });
    return selected('filtered', { React, scopedThreads, normalizedInboxSearch: '', props });
  };
  assert.deepEqual(filter('unread').map(t => t.id), ['photo']);
  assert.equal(filter('all'), allThreads);
});

test('Accepting a request preserves the sender and does not echo the text to the network', async () => {
  const pageTree = ast('../../components/home/HomePageContent.tsx');
  const pageAttr = findNode(pageTree, node => ts.isPropertyAssignment(node) && node.name.getText(pageTree) === 'onStartChat'
    && node.initializer.getText(pageTree) === 'handleStartKomaChat');
  assert.ok(pageAttr, 'page.tsx must wire onStartChat to handleStartKomaChat');

  const hookTree = ast('../../hooks/useKomaTomoActions.ts');
  const decl = findNode(hookTree, node => ts.isVariableDeclaration(node) && node.name.getText(hookTree) === 'handleStartKomaChat');
  const cbCall = decl && ts.isCallExpression(decl.initializer) ? decl.initializer : null;
  assert.ok(cbCall && cbCall.arguments.length >= 1, 'Expected useCallback initializer for handleStartKomaChat');

  const state = {
    komaThreads: [], komaProfiles: [], uni: 'test', sessionUserId: 'self',
    allowQaLocalDemo: false, isGuest: false,
    tutorialLiveRef: { current: false },
    komaTempIdMapRef: { current: new Map() }, pendingKomaCreationRef: { current: new Map() },
    setKomaThreads: update => { state.komaThreads = update(state.komaThreads); },
  };
  const start = evaluate(cbCall.arguments[0].getText(hookTree), {
    latestRef: { current: state },
    getUniversityId: () => 'uni',
    UUID_RE: { test: () => true },
    createOrGetLiveKomaThread: async () => 'remote',
    sendLiveKomaMessageRemote: () => assert.fail('Unexpected outgoing message'),
    shouldPreserveQaDemoData: () => false,
    generateQaKomaReply: () => '',
    scheduleQaTypingFlow: () => {},
  });
  const received = { receivedRequest: 'こんにちは' };
  const id = start('sender', received);
  await state.pendingKomaCreationRef.current.get(id);
  assert.equal(state.komaThreads[0].messages[0].from, 'them');
  assert.equal(state.komaThreads[0].messages[0].text, received.receivedRequest);
  assert.equal(start('sender', received), 'remote');
  assert.equal(state.komaThreads[0].messages.length, 1);
});

test('Reply swipes ignore vertical scrolling, small movements and the drawer edge', () => {
  const tree = ast('../../components/chat/MessageActions.tsx');
  const hook = findNode(tree, node => ts.isFunctionDeclaration(node) && node.name?.text === 'useReplySwipe');
  const bind = evaluate(hook.getText(tree).replace('export ', ''), {
    useRef: current => ({ current }), window: { innerWidth: 390 },
  })();
  const bubble = { style: {}, toggleAttribute() {}, removeAttribute() {}, closest() { return null; } };
  let replies = 0;
  const events = bind(() => ++replies, () => {});
  function swipe(x, dx, dy) {
    const event = (clientX, clientY) => {
      const touches = [{ clientX, clientY }];
      return { touches, changedTouches: touches, target: bubble, currentTarget: bubble, stopPropagation() {} };
    };
    events.onTouchStart(event(x, 0));
    events.onTouchMove(event(x + dx, dy));
    events.onTouchEnd(event(x + dx, dy));
  }
  swipe(370, -90, 0);
  swipe(230, -75, 80);
  swipe(230, -15, 2);
  swipe(230, 80, 0);
  assert.equal(replies, 0);
  swipe(230, -80, 10);
  assert.equal(replies, 1);
  assert.equal(bubble.style.translate, '');
});
