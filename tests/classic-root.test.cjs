const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const moduleObject = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync('components/tree/classic-root.ts','utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText, { module: moduleObject, exports: moduleObject.exports, Map, Set });
const { groupClassicChildren, classicExpansionPath } = moduleObject.exports;
const person = (id, parentIds = [], children = []) => ({ id, name: id, parentIds, children });
test('all spouses have equal groups and children follow recorded parent IDs only', () => {
  const root = { ...person('grandpa'), spouses: [person('wife1'), person('wife2'), person('wife3')] };
  const groups = groupClassicChildren(root, [person('Richard',['grandpa','wife3']), person('A',['grandpa','wife1']), person('B',['wife2']), person('C',['grandpa'])]);
  const group = id => groups.find(g => g.id === id);
  assert.equal(group('grandpa:wife1').children[0].id, 'A');
  assert.equal(group('grandpa:wife2').children.length, 0);
  assert.equal(group('grandpa:wife3').children[0].id, 'Richard');
  assert.equal(group('wife2').children[0].id, 'B');
  assert.equal(group('wife2').label, 'Recorded parent: wife2');
  assert.equal(group('grandpa').children[0].id, 'C');
});
test('opening a grandchild expands only the path from the selected root', () => {
  const root = person('root', [], [person('first',[],[person('grandchild')]),person('second',[],[person('other')])]);
  assert.deepEqual(Array.from(classicExpansionPath(root,'grandchild')), ['root','first','grandchild']);
  assert.deepEqual(Array.from(classicExpansionPath(root,'second')), ['root','second']);
});
test('view root is separate from saved family membership and Classic has no Primary Family switch', () => {
  const page = fs.readFileSync('app/(main)/tree/page.tsx','utf8');
  const api = fs.readFileSync('app/api/tree/route.ts','utf8');
  assert.doesNotMatch(page, /Primary Family|backToPrimaryTree/);
  assert.match(page, /rootCentric/);
  assert.match(api, /collectTreeNodeIds\(tree\)\.has\(viewRootId\)/);
  assert.match(api, /buildFamilyTreeWithDisconnectedBranches\(\s*viewRootId/);
});
