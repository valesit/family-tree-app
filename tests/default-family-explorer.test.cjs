const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadModule(file) {
  const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(compiled, {
    module, exports: module.exports, console, Set, Map, Date,
    require: name => {
      if (name === '@prisma/client' || name === '@/types') return {};
      throw new Error('Unexpected module ' + name);
    },
  }, { filename: file });
  return module.exports;
}

const { buildCollaborativeFamilyTree } = loadModule('lib/collaborative-tree.ts');
const { indexFamilyTree, getFamilyBranchGroups, findFamilyLinePath } =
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
const persons = [
  person('grandpa', 'Grandpa'), person('wife1', 'First Wife'), person('wife2', 'Second Wife'),
  person('wife3', 'Third Wife'), person('richard', 'Richard'), person('mercy', 'Mercy'),
  person('valentine', 'Valentine'), person('wilson', 'Wilson', 'Mutseyami'),
  person('wilsonsChild', 'Wilson Child', 'Mutseyami'),
  person('unknownChild', 'Wife-Only Child'),
];
const links = [
  spouse('grandpa', 'wife1'), spouse('grandpa', 'wife2'), spouse('grandpa', 'wife3'),
  spouse('richard', 'mercy'),
  parent('grandpa', 'wilson'), parent('wife1', 'wilson'),
  parent('wilson', 'wilsonsChild'),
  parent('grandpa', 'richard'), parent('wife3', 'richard'),
  parent('richard', 'valentine'), parent('mercy', 'valentine'),
  parent('wife2', 'unknownChild'),
];

test('the root opens separate marriage branches without assigning children to every spouse', () => {
  const tree = buildCollaborativeFamilyTree('grandpa', persons, links);
  const index = indexFamilyTree(tree);
  const family = getFamilyBranchGroups(index, 'grandpa', 'grandpa');
  assert.deepEqual(Array.from(family.units.map(unit => unit.children.map(child => child.id).join(','))),
    ['wilson', '', 'richard']);
  assert.deepEqual(Array.from(family.units[1].spouseOnlyChildren.map(child => child.id)), ['unknownChild']);
});

test('search can reconstruct a focused path across successive generations', () => {
  const index = indexFamilyTree(buildCollaborativeFamilyTree('grandpa', persons, links));
  assert.deepEqual(Array.from(findFamilyLinePath(index, 'grandpa', 'wilson')), ['grandpa', 'wilson']);
  assert.deepEqual(Array.from(findFamilyLinePath(index, 'grandpa', 'wilsonsChild')),
    ['grandpa', 'wilson', 'wilsonsChild']);
  assert.deepEqual(Array.from(findFamilyLinePath(index, 'grandpa', 'valentine')),
    ['grandpa', 'richard', 'valentine']);
  assert.deepEqual(Array.from(findFamilyLinePath(index, 'grandpa', 'unknownChild')),
    ['grandpa', 'unknownChild'], 'children linked to a spouse only remain discoverable');
  assert.deepEqual(Array.from(findFamilyLinePath(index, 'grandpa', 'grandpa')), ['grandpa']);
  assert.equal(findFamilyLinePath(index, 'grandpa', 'absent'), null);
});

test('the approved family-branches layout is the default, and Classic Tree is optional', () => {
  const page = fs.readFileSync('app/(main)/tree/page.tsx', 'utf8');
  assert.match(page, /treeDisplayMode, setTreeDisplayMode/);
  assert.match(page, /useState<'explorer' \| 'classic'>\('explorer'\)/);
  assert.match(page, /<FamilyExplorer/);
  assert.match(page, /treeDisplayMode === 'explorer' \? \(/);
  assert.match(page, /Classic Tree/);
  assert.match(page, /<FamilyTree/);
  assert.match(page, /activeView === 'tree' && treeDisplayMode === 'explorer'/);
  assert.match(page, /<PeopleListView/);
  assert.match(page, /<PeopleDirectoryView/);
});

test('person name opens profile while the arrow explores descendants', () => {
  const explorer = fs.readFileSync('components/tree/FamilyExplorer.tsx', 'utf8');
  assert.match(explorer, /onClick=\{\(\) => onPersonClick\(person\.id\)\}/);
  assert.match(explorer, /onClick=\{\(\) => onExplore\(person\.id\)\}/);
  assert.match(explorer, /aria-label=\{'Explore descendants of ' \+ person\.name\}/);
  assert.match(explorer, /Previous generation/);
  assert.match(explorer, /Back to Family Root/);
  assert.match(fs.readFileSync('components/tree/TreeBreadcrumb.tsx', 'utf8'), /Current family lineage/);
  assert.match(explorer, /findFamilyLinePath\(index, path\[0\] \?\? rootId, personId\)/);
  assert.match(explorer, /if \(trail\) setPath\(trail\)/);
  assert.match(explorer, /navigation.enterPerspective\(\[personId\]\)/);
  assert.match(explorer, /FamilyChildren/);
  assert.match(explorer, /Children linked to \{unit\.spouse\.firstName\} only/);
});

test('search supports hidden branches and returns focus without mutating relationships', () => {
  const explorer = fs.readFileSync('components/tree/FamilyExplorer.tsx', 'utf8');
  assert.match(explorer, /Search family members/);
  assert.match(explorer, /searchIndex\.people\.values\(\)/);
  assert.match(explorer, /aria-label="Matching family members"/);
  assert.match(explorer, /focusSearchResult\(person\.id\)/);
  assert.match(explorer, /onPersonClick\(person\.id\)/);
  assert.match(explorer, /if \(!family\)/);
  assert.match(explorer, /discovery.load\(currentId\)/);
  assert.match(explorer, /onAddChild\(anchor\.id, unit\.spouse\.id\)/);
  assert.doesNotMatch(explorer, /fetch\(['"]\/api\/relationships/);
});


test('homepage uses the explorer and shows profiles on desktop and mobile', () => {
  const home = fs.readFileSync('app/page.tsx', 'utf8');
  assert.match(home, /import \{ FamilyExplorer \}/);
  assert.match(home, /treeDisplayMode, setTreeDisplayMode/);
  assert.match(home, /useState<'explorer' \| 'classic'>\('explorer'\)/);
  assert.match(home, /<FamilyExplorer/);
  assert.match(home, /<FamilyTree/);
  assert.ok(home.includes("!(activeView === 'tree' && treeDisplayMode === 'explorer') && 'xl:hidden'"),
    'profile details must still open on desktops without the old side panel');
  assert.match(home, /handleExplorerAddChild/);
  assert.match(home, /<FamilyGallerySection/,
    'homepage gallery is untouched');
});

test('family-specific tree route uses the same default without removing Classic Tree', () => {
  const familyPage = fs.readFileSync('app/(main)/tree/[familyId]/page.tsx', 'utf8');
  assert.match(familyPage, /useState<'explorer' \| 'classic'>\('explorer'\)/);
  assert.match(familyPage, /const viewToggle =/);
  assert.match(familyPage, /<FamilyExplorer/);
  assert.match(familyPage, /<FamilyTree/);
  assert.match(familyPage, /onPersonClick=\{\(id\) => \{ void openPersonDetails\(id\); \}\}/);
  assert.match(familyPage, /handleExplorerAddChild/);
  assert.match(familyPage, /<TreeArchiveRestore/);
});

