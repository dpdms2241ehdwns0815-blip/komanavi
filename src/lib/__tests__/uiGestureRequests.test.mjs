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
  const tree = ast('../../components/MyPageOverlay.tsx');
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
      setNicknameSaveResult: (value) => states.push(['result', value]),
      setNickDraft: (value) => states.push(['draft', value]), Error,
    });
    await handler({ preventDefault() {} });
    assert.deepEqual(calls, ['新しい名前']);
    assert.deepEqual(states.at(-1), ['busy', false]);
    assert.ok(states.some(([key, value]) => key === 'result' && value === (fail ? '同期失敗' : 'ニックネームを保存しました')));
    assert.equal(states.some(([key]) => key === 'draft'), !fail);
  }
});

test('Koma mates include all genders with overlapping free periods', () => {
  const tree = ast('../../components/KomaTomoChapter.tsx');
  const people = findNode(tree, (node) => ts.isVariableDeclaration(node) && node.name.getText(tree) === 'people'
    && node.initializer?.getText(tree).startsWith('visibleProfiles.filter'));
  assert.ok(people);
  const result = evaluate(people.initializer.getText(tree), {
    visibleProfiles: [
      { id: 'a', gender: '男性', freeMatch: ['月3'] },
      { id: 'b', gender: '女性', freeMatch: ['月3'] },
      { id: 'c', gender: '非公開', freeMatch: ['月3'] },
      { id: 'd', gender: '女性', freeMatch: ['火4'] },
    ],
    props: { myFreeSlotLabels: ['月3'] },
  });
  assert.deepEqual(Array.from(result, (person) => person.id), ['a', 'b', 'c']);
});

test('Repeated community bottom-tab taps never open the menu; changing tabs still navigates', () => {
  const tree = ast('../../components/KomaTomoChapter.tsx');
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

test('Light and dark accent tokens share Toss blue', () => {
  const css = source('../../app/globals.css');
  assert.equal((css.match(/--kn-brand: #3182F6;/g) ?? []).length, 2);
  assert.equal((css.match(/--brand-primary-rgb: 49 130 246;/g) ?? []).length, 2);
});
