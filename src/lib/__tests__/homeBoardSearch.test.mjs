import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const React = require('react');
function load(path, imports = {}) {
  const source = fs.readFileSync(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React, esModuleInterop: true },
  });
  const loaded = { exports: {} };
  vm.runInNewContext(outputText, { module: loaded, exports: loaded.exports, require: (name) => {
    if (name in imports) return imports[name];
    throw new Error(`Unexpected dependency: ${name}`);
  } });
  return loaded.exports;
}
const search = load('../homeBoardSearch.ts');
const boards = [
  { id: 'a', name: '映画', description: '映画好き', category: '趣味', slug: 'cinema', minor: true },
  { id: 'b', name: '映画研究', minor: true },
];
const posts = Array.from({ length: 26 }, (_, i) => ({ id: String(i), title: '映画の話', body: '新作について', board: '映画', time: '今' }));

test('Search matches board names, metadata and posts; whitespace is empty and exact names suppress creation', () => {
  assert.equal(search.searchHomeContent('  映画  ', boards, posts).boards.length, 2);
  assert.equal(search.searchHomeContent('  映画  ', boards, posts).hasExactBoard, true);
  assert.equal(search.searchHomeContent('映', boards, posts).hasExactBoard, false);
  assert.equal(search.searchHomeContent('CINEMA', boards, posts).boards.length, 1);
  assert.equal(search.searchHomeContent('趣味', boards, posts).boards.length, 1);
  assert.equal(search.searchHomeContent('新作', boards, posts).posts.length, 26);
  assert.equal(search.searchHomeContent('   ', boards, posts).boards.length, 0);
  assert.equal(search.searchHomeContent('가나다', boards, posts).hasExactBoard, false);
});

test('Highlights treat regex/HTML characters as plain text and previews retain distant matches', () => {
  assert.equal(search.splitSearchHighlight('<b>.*</b> .*', '.*').filter((part) => part.match).length, 2);
  assert.equal(search.splitSearchHighlight('ABC abc', 'AbC').filter((part) => part.match).length, 2);
  assert.ok(search.searchBodyPreview('前'.repeat(200) + '検索語' + '後'.repeat(200), '検索語').includes('検索語'));
});

function mount(initialQuery = '映画') {
  const states = [];
  let cursor = 0;
  const calls = [];
  const hooks = { ...React,
    useEffect: () => {}, useMemo: (fn) => fn(), useRef: () => ({ current: null }),
    useState: (initial) => {
      const index = cursor++;
      if (!(index in states)) states[index] = initial;
      return [states[index], (value) => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    },
  };
  const { HomeSearchOverlay } = load('../../components/HomeSearchOverlay.tsx', {
    react: hooks,
    '@/components/AppIcon': { AppIcon: () => null },
    '@/components/ui/AppHeader': { AppHeader: () => null },
    '@/components/ModalPortal': { ModalPortal: ({ children }) => children },
    '@/lib/noticeDate': { formatNoticeRelativeDate: () => '今' },
    '@/lib/homeBoardSearch': search,
    '@/lib/searchInput': load('../searchInput.ts'),
    '@/lib/overlayNavigation': { useOverlayLock: () => {} },
    '@/lib/systemBarTheme': { useSystemBarOverride: () => {} },
  });
  const props = {
    query: initialQuery, boards, posts, now: Date.now(),
    onQueryChange: (value) => { props.query = value; },
    onClose: () => calls.push('close'),
    onOpenBoard: (name) => calls.push(['board', name]),
    onOpenPost: (post) => calls.push(['post', post.id]),
    onCreateBoard: (name) => calls.push(['create', name]),
  };
  function render() { cursor = 0; return HomeSearchOverlay(props); }
  function walk(tree) {
    if (Array.isArray(tree)) return tree.flatMap(walk);
    if (!tree || typeof tree !== 'object') return [];
    return [tree, ...walk(tree.props?.children)];
  }
  const elements = (tree = render()) => walk(tree);
  const buttonText = (node) => typeof node === 'string' ? node : Array.isArray(node) ? node.map(buttonText).join('') : buttonText(node?.props?.children ?? '');
  return { props, calls, elements, buttonText };
}

test('Typing updates boards immediately, clearing resets search, and an unmatched name prefills the existing flow', () => {
  const app = mount(' 영화 ');
  const input = () => app.elements().find((el) => el.type === 'input');
  input().props.onChange({ target: { value: '  가나다  ' } });
  assert.equal(app.props.query, '  가나다  ');
  const create = app.elements().find((el) => el.type === 'button' && app.buttonText(el).includes('掲示板をつくる'));
  create.props.onClick();
  assert.deepEqual(app.calls, [['create', '가나다']]);
  app.elements().find((el) => el.props?.['aria-label'] === '検索をクリア').props.onClick();
  assert.equal(app.props.query, '');
  assert.equal(app.elements().some((el) => el.type === 'form'), true);
});

test('Submit reveals result tabs; posts paginate past 20 and selections use the provided navigation', () => {
  const app = mount();
  assert.equal(app.elements().some((el) => el.props?.['aria-label'] === '検索結果の種類'), false);
  app.elements().find((el) => el.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(app.elements().some((el) => el.props?.['aria-label'] === '検索結果の種類'), true);
  app.elements().find((el) => el.type === 'button' && app.buttonText(el) === '投稿').props.onClick();
  const postRows = () => app.elements().filter((el) => el.type === 'button' && el.props.className?.includes('[overflow-wrap:anywhere]') && el.props.className.includes('space-y-1'));
  assert.equal(postRows().length, 20);
  app.elements().find((el) => el.type === 'button' && app.buttonText(el) === '投稿をもっと見る →').props.onClick();
  assert.equal(postRows().length, 26);
  postRows()[0].props.onClick();
  assert.deepEqual(app.calls, [['post', '0']]);
  app.elements().find((el) => el.type === 'button' && app.buttonText(el) === '掲示板').props.onClick();
  app.elements().find((el) => el.type === 'button' && el.key === 'a').props.onClick();
  assert.deepEqual(app.calls[1], ['board', '映画']);
});

test('Unified search matches courses and professors and dispatches navigation callbacks', () => {
  const courses = [
    {
      id: 'c1',
      universityId: 'ritsumei',
      universityName: '立命館大学',
      campusName: '衣笠',
      courseCode: 'LAW1010',
      day: 0,
      period: 2,
      campus: '衣笠',
      title: '民法総則',
      room: '以学館2号',
      professor: '佐藤 健一',
      credits: 2,
      category: '専門必修',
      evalBreakdown: '試験100%',
      examInfo: '筆記試験',
      tags: ['#法律'],
      summary: { jp: '民法の基本', en: 'Civil law' },
      sampleReview: '',
      overallRating: 4.4,
      easinessRating: 3.8,
      fulfillmentRating: 4.5,
      workloadRating: 3.5,
      attendancePolicy: '出席確認なし',
      aiStudyTips: [],
      lastAiSyncedAt: '',
      copyrightSafeNotice: '',
      userReviews: [],
    },
  ];
  const res = search.searchHomeContent('佐藤', boards, posts, courses, '立命館大学');
  assert.equal(res.courses.length, 1);
  assert.equal(res.professors.length, 1);
  assert.equal(res.professors[0].professorName, '佐藤 健一');

  const app = mount('佐藤');
  app.props.uni = '立命館大学';
  app.props.courses = courses;
  app.props.onOpenCourse = (c) => app.calls.push(['course', c.courseCode]);
  app.props.onOpenProfessor = (p) => app.calls.push(['prof', p]);
  const btns = app.elements().filter((el) => el.type === 'button');
  const profBtn = btns.find((el) => el.key === '佐藤 健一');
  const courseBtn = btns.find((el) => el.key === 'LAW1010');
  assert.ok(profBtn);
  assert.ok(courseBtn);
  profBtn.props.onClick();
  courseBtn.props.onClick();
  assert.deepEqual(app.calls, [['prof', '佐藤 健一'], ['course', 'LAW1010']]);
});
