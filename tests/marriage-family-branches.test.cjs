const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadModule(path) {
  const compiled = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(compiled, {
    module: mod, exports: mod.exports, console, Set, Map, Date,
    require: name => {
      if (name === '@prisma/client' || name === '@/types') return {};
      throw new Error('Unexpected dependency ' + name);
    },
  }, { filename: path });
  return mod.exports;
}
const { buildCollaborativeFamilyTree } = loadModule('lib/collaborative-tree.ts');
const { collectTreeNodeIds } = loadModule('lib/tree-utils.ts');
const { indexFamilyTree, getFamilyBranchGroups } =
  loadModule('components/tree/family-branches.ts');

function person(id, firstName, lastName = 'Sithole') {
  return { id, firstName, lastName, gender: null, birthDate: null, deathDate: null,
    profileImage: null, isLiving: true, isVerified: true, occupation: null, maidenName: null };
}
function parent(parentId, childId) {
  return { type: 'PARENT_CHILD', parentId, childId, spouse1Id: null, spouse2Id: null };
}
function spouse(a, b) {
  return { type: 'SPOUSE', spouse1Id: a, spouse2Id: b,
    parentId: null, childId: null, startDate: null, endDate: null, notes: null };
}

const people = [
  person('grandpa','Grandpa'),
  person('wife1','1st Wife'),
  person('wife2','2nd Wife'),
  person('wife3','3rd Wife'),
  person('richard','Richard'),
  person('mercy','Mercy'),
  person('wilson','Wilson','Mutseyami'),
  person('joyce','Joyce','Mutseyami'),
  person('stepchild','Step Child'),
  person('valentine','Valentine'),
  person('grandchild','Grandchild'),
  person('greatpa','Great Pa'),
];
const links = [
  spouse('grandpa','wife1'), spouse('grandpa','wife2'), spouse('grandpa','wife3'),
  spouse('richard','mercy'),
  parent('greatpa','grandpa'),
  parent('grandpa','wilson'), parent('wife1','wilson'),
  parent('grandpa','joyce'), parent('wife2','joyce'),
  parent('grandpa','richard'), parent('wife3','richard'),
  parent('wife1','stepchild'),
  parent('richard','valentine'), parent('mercy','valentine'),
  parent('wilson','grandchild'),
];

test('each of Grandpa’s three marriages has its own children and descendants', () => {
  const tree = buildCollaborativeFamilyTree('richard', people, links);
  const index = indexFamilyTree(tree);
  const groups = getFamilyBranchGroups(index,'grandpa','richard');
  assert.ok(groups);
  assert.equal(groups.units.length,3);
  assert.deepEqual(Array.from(groups.units.map(unit => unit.spouse.id)), ['wife1','wife2','wife3']);
  assert.deepEqual(Array.from(groups.units.map(unit => unit.children.map(child => child.id).join(','))),
    ['wilson','joyce','richard']);
  assert.deepEqual(Array.from(groups.units[0].spouseOnlyChildren.map(child => child.id)), ['stepchild']);
  assert.equal(groups.totalChildren,4);
  assert.equal(groups.selectedLineChildId,'richard');
  assert.equal(groups.units[2].children[0].name,'Richard Sithole');
  assert.equal(index.people.get('wilson').children[0].id,'grandchild');
  assert.equal(index.people.get('richard').children[0].id,'valentine');
  assert.deepEqual(Array.from(groups.otherChildren.map(child => child.id)),[]);
  assert.deepEqual([...collectTreeNodeIds(tree)].sort(),people.map(item=>item.id).sort(),
    'focused grouping cannot remove an existing family member');
});

test('Richard and Mercy’s descendants remain below their own parent pair', () => {
  const tree = buildCollaborativeFamilyTree('richard', people, links);
  const index = indexFamilyTree(tree);
  const groups = getFamilyBranchGroups(index,'richard','richard');
  assert.equal(groups.units.length,1);
  assert.equal(groups.units[0].spouse.id,'mercy');
  assert.deepEqual(Array.from(groups.units[0].children.map(child=>child.id)),['valentine']);
});

test('a wife-only child never becomes Grandpa’s child by marriage', () => {
  const tree = buildCollaborativeFamilyTree('richard',people,links);
  const index = indexFamilyTree(tree);
  const groups = getFamilyBranchGroups(index,'grandpa','richard');
  assert.deepEqual(Array.from(groups.units[0].spouseOnlyChildren.map(p=>p.id)),['stepchild']);
  assert.deepEqual(Array.from(index.people.get('stepchild').parentIds),['wife1']);
  assert.equal(groups.units[0].children.some(child=>child.id==='stepchild'),false);
});

test('Richard stays outside the wife-specific unit until both parent links are saved', () => {
  const tree = buildCollaborativeFamilyTree('richard',people,
    links.filter(link=>!(link.type==='PARENT_CHILD' && link.parentId==='wife3' && link.childId==='richard')));
  const index = indexFamilyTree(tree);
  const groups = getFamilyBranchGroups(index,'grandpa','richard');
  assert.equal(groups.units[2].children.some(child=>child.id==='richard'),false);
  assert.ok(groups.otherChildren.some(child=>child.id==='richard'));
  assert.equal(groups.selectedLineChildId,'richard');
});

test('the same family units work when Grandpa is the selected tree root', () => {
  const tree = buildCollaborativeFamilyTree('grandpa',people,links);
  const groups = getFamilyBranchGroups(indexFamilyTree(tree),'grandpa','grandpa');
  assert.deepEqual(Array.from(groups.units.map(unit => unit.children.map(p=>p.id).join(','))),
    ['wilson','joyce','richard']);
  const ids = Array.from(new Set([
    ...groups.units.flatMap(unit=>unit.children.map(child=>child.id)),
    ...groups.units.flatMap(unit=>unit.spouseOnlyChildren.map(child=>child.id)),
    ...groups.otherChildren.map(child=>child.id),
  ]));
  assert.equal(ids.length,groups.totalChildren,'no child is counted twice');
});

test('family branches interface retains an explicit back route and safe add-child suggestions', () => {
  const page = fs.readFileSync('app/(main)/tree/page.tsx','utf8');
  const node = fs.readFileSync('components/tree/TreeNode.tsx','utf8');
  const explorer = fs.readFileSync('components/tree/FamilyBranchesView.tsx','utf8');
  const add = fs.readFileSync('app/(main)/add-person/page.tsx','utf8');
  assert.match(explorer,/Back to Primary Tree/);
  assert.match(explorer,/Show descendants/);
  assert.match(explorer,/recorded parent-child links/);
  assert.match(node,/Explore family branches/);
  assert.match(node,/compactMarriageView/);
  assert.match(page,/onExploreFamilyBranches=\{openFamilyBranches\}/);
  assert.match(page,/onBack=\{backToPrimaryTree\}/);
  assert.match(page,/suggestedSecondParentId/);
  assert.match(add,/No second parent is added automatically/);
  assert.match(add,/setSecondParentId\(''\)/);
});


test('compact primary marriage groups both recorded parents and keeps controls off lineage', () => {
  const source = fs.readFileSync('components/tree/TreeNode.tsx', 'utf8');
  const groupStart = source.indexOf('data-primary-couple="true"');
  const standardStart = source.indexOf(') : (', groupStart);
  assert.ok(groupStart > 0 && standardStart > groupStart,
    'grouped couple is a dedicated primary-view presentation only');

  const compactSection = source.slice(groupStart, standardStart);
  assert.match(compactSection, /role="group"/);
  assert.match(compactSection, /rounded-2xl border/);
  assert.match(compactSection, /Explore all \{allSpouses\.length\} family branches/);
  assert.match(compactSection, /absolute -top-11 right-0/);
  assert.match(compactSection, /marriage/);
  assert.match(compactSection, /<PersonCard person=\{visualAnchor\}/);
  assert.match(compactSection, /<PersonCard\s+person=\{person\}/);
  assert.doesNotMatch(source, /recorded parents here:/,
    'a redundant label cannot overlap the incoming lineage connector');

  // The connector may use a shared base only if TWO explicitly recorded
  // parent IDs resolve inside the same outlined couple.
  assert.match(source, /recordedParentsInCouple\.length >= 2/);
  assert.match(source, /const source = useCoupleConnector \? couple! : parent/);
  assert.match(source, /drawnCouples\.has\(couple\)/);
  assert.match(source, /data-primary-couple/);
});

test('other connection and export modes retain independent spouse cards and normal connectors', () => {
  const source = fs.readFileSync('components/tree/TreeNode.tsx', 'utf8');
  assert.match(source, /!exportMode && ancestryMode === 'primary'/);
  assert.match(source, /\) : compactMarriageView \? \(/);
  assert.match(source, /<span className="text-\[11px\] font-semibold">Spouses<\/span>/);
  assert.match(source, /<ExplicitAncestorConnector/);
  assert.match(source, /<MissingAncestors person=\{person\}/);
});


test('main Primary Family tree groups Grandpa descendants by recorded marriage, not one sibling row', () => {
  const treeNode = fs.readFileSync('components/tree/TreeNode.tsx', 'utf8');
  const familyTree = fs.readFileSync('components/tree/FamilyTree.tsx', 'utf8');

  assert.match(treeNode, /const groupedDescendantsView = !exportMode && ancestryMode === 'primary'/);
  assert.match(treeNode, /getFamilyBranchGroups\(indexFamilyTree\(node\), node\.id/);
  assert.match(treeNode, /\{groupedDescendantsView \? \(/);
  assert.match(treeNode, /familyGroups\.units\.map\(\(unit, index\) =>/);
  assert.match(treeNode, /unit\.children\.length > 0/);
  assert.match(treeNode, /renderMarriageChildren\(visibleJointChildren\)/);
  assert.match(treeNode, /Children linked to \{unit\.spouse\.firstName\} only/);
  assert.match(treeNode, /familyGroups\.otherChildren\.length > 0/);
  assert.match(treeNode, /Other recorded children of \{node\.firstName\}/);
  assert.match(treeNode, /onExploreFamilyBranches\?\.\(node\.id\)/);
  assert.match(treeNode, /: isExpanded && \(\s*<div className="flex items-start">/,
    'All Connections and single-spouse view retain the established renderer');

  assert.match(familyTree, /groupedRoot = ancestryMode === 'primary'/);
  assert.match(familyTree, /if \(!\(groupedRoot && n\.id === initialRootId\)\)/);
});

test('individual marriage groups can collapse independently and limit visible children', () => {
  const source = fs.readFileSync('components/tree/TreeNode.tsx', 'utf8');
  assert.match(source, /collapsedMarriageIds, setCollapsedMarriageIds/);
  assert.match(source, /showAllMarriageChildrenIds, setShowAllMarriageChildrenIds/);
  assert.match(source, /toggleMarriageGroup\(unit\.id\)/);
  assert.match(source, /toggleMarriageChildren\(unit\.id\)/);
  assert.match(source, /unit\.children\.slice\(0, 2\)/);
  assert.match(source, /showAll\s*\?\s*unit\.spouseOnlyChildren/);
  assert.match(source, /aria-expanded=\{!collapsed\}/);
  assert.match(source, /aria-label=\{\`\$\{node\.firstName\} and \$\{unit\.spouse\.name\}/);
});
