const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
function load(path, imports = {}) {
  const module = { exports: {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText, { module, exports: module.exports, require: name => imports[name], Set, Map, Date, console });
  return module.exports;
}
const { navigationGraph } = load('lib/tree-navigation-graph.ts');
const branches = load('components/tree/family-branches.ts');
const { householdBetween, ambiguousMatch, ordinal } = load('components/tree/tree-navigation-utils.ts', { './family-branches': branches });
const parent = (parentId, childId) => ({ type: 'PARENT_CHILD', parentId, childId });
const spouse = (spouse1Id, spouse2Id) => ({ type: 'SPOUSE', spouse1Id, spouse2Id });
const person = (id, name = id, parents = []) => ({ id, name, firstName: name, lastName: '', parentIds: parents, isLiving: true });
test('14 children stay split 2/8/4, with a specific household breadcrumb', () => {
  const root = person('samu', 'Samu'); root.spouses = [person('wife1'), person('wife2'), person('wife3')];
  root.children = [2,8,4].flatMap((size,i) => Array.from({length:size}, (_,j) => person(i === 2 && j === 0 ? 'richard' : i + '-' + j, i + '-' + j, ['samu', 'wife' + (i+1)])));
  const index = branches.indexFamilyTree(root);
  assert.equal(branches.getFamilyBranchGroups(index, root.id, root.id).units.map(u => u.children.length).join(','), '2,8,4');
  assert.equal(householdBetween(index,'samu','richard').label,'3rd household');
  assert.equal(ordinal(11), '11th');
});
test('search review flags two indistinguishable records without deduplicating them', () => {
  const john = person('john1','John Mutseyami',['samu']);
  const john2 = person('john2','John  Mutseyami',['samu']);
  const root = person('samu'); root.children = [john,john2];
  const index = branches.indexFamilyTree(root);
  assert.equal(ambiguousMatch(john,[john,john2],index),true);
  john2.birthDate = '1970-01-01';
  assert.equal(ambiguousMatch(john,[john,john2],index),false);
});
test('scoped reads retain historically disconnected active people, never archived or unrelated records', () => {
  const graph = navigationGraph([parent('samu','richard'),spouse('richard','mercy'),parent('mercy','child'),parent('richard','deleted'),parent('deleted','preserved'),parent('unrelated','unrelatedChild')],new Set(['samu','richard','mercy','child','preserved','unrelated','unrelatedChild']));
  assert.equal([...graph.scope(['samu'])].sort().join(','),'child,mercy,preserved,richard,samu');
  assert.equal(graph.path('samu','child').join(','),'samu,richard,child');
  assert.equal(graph.path('samu','preserved'),null);
  assert.equal(graph.scope(['samu']).has('unrelated'),false);
});
test('large/deep tree graph resolves any generation without recursive stack overflow', () => {
  const count = 5000;
  const ids = Array.from({length:count},(_,i)=>String(i));
  const edges = ids.slice(1).map((id,i)=>parent(String(i),id));
  edges.push(parent('4999','0')); // erroneous cyclic relationship must terminate
  const graph = navigationGraph(edges,new Set(ids));
  assert.equal(graph.path('0','4999').length,count);
  assert.equal(graph.scope(['0']).size,count);
  assert.ok(graph.branch(['0']).size < 10,'initial branch does not include every descendant');
});

const utils = load('lib/tree-utils.ts');
const { familyConnections } = load('lib/kinship.ts', { './tree-utils': utils });
test('explicit parents distinguish full and half siblings and cousins across households', () => {
  const root = {...person('root'), gender:'MALE', spouses:[person('one'),person('two'),person('three')]};
  root.children = [2,8,4].flatMap((count,i) => Array.from({length:count}, (_,j) => {
    const id = i + '-' + j;
    return {...person(id,id,['root',root.spouses[i].id]),children:[{...person('g'+id,id,[id]),gender:'FEMALE'}]};
  }));
  const graph = familyConnections(branches.indexFamilyTree(root).people);
  assert.equal(graph.compare('0-0','0-1').label,'full sibling');
  assert.equal(graph.compare('0-0','1-0').label,'half-sibling');
  assert.equal(graph.compare('g0-0','g0-1').label,'first cousin');
  const link = graph.compare('g0-0','g1-0');
  assert.equal(link.label,'half first cousin');
  assert.equal(link.path.join(','),'g0-0,0-0,root,1-0,g1-0');
  assert.equal(link.steps.join(','),'parent,parent,child,child');
  assert.equal(graph.compare('root','g1-0').label,'grandfather');
  assert.equal(graph.compare('g1-0','root').label,'granddaughter');
  const rows = utils.flattenTree(root);
  assert.equal(rows.find(p => p.id === '0-0').siblingGroups.join(','),'1 full sibling,12 half-siblings');
  assert.equal(rows.find(p => p.id === 'g2-0').household, 'Household 3');
});
test('unknown second parents and stepchildren do not create inferred biological links', () => {
  const root = {...person('root'), spouses:[person('partner'),{...person('former'),divorceDate:'2020-01-01'}],
    children:[person('a','A',['root']),person('b','B',['root']),person('step','Step',['partner'])]};
  const graph = familyConnections(branches.indexFamilyTree(root).people);
  assert.equal(graph.compare('a','b').label,'sibling through root');
  assert.equal(graph.siblings('a')[0].kind,'shared parent');
  assert.equal(graph.compare('root','step').label,'connected by marriage');
  assert.equal(graph.compare('former','root').label,'former partner');
  assert.equal(graph.compare('root','missing'),null);
});
test('malformed cyclic parent links terminate and do not join disconnected branches', () => {
  const records = [person('a','A',['b']),person('b','B',['a']),person('alone')];
  const graph = familyConnections(new Map(records.map(p => [p.id,p])));
  assert.equal(graph.compare('a','alone'),null);
  assert.equal(graph.compare('a','a').label,'same person');
});
