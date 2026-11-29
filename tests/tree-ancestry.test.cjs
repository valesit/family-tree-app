const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the real TypeScript tree builders without a database or Next.js.
function loadModule(path) {
  const source = fs.readFileSync(path, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    require: (name) => {
      if (name === '@prisma/client' || name === '@/types') return {};
      throw new Error('Unexpected dependency: ' + name);
    },
    console,
    Date,
    Set,
    Map,
  }, { filename: path });
  return mod.exports;
}

const { buildCollaborativeFamilyTree, buildFamilyTreeWithDisconnectedBranches } = loadModule('lib/collaborative-tree.ts');
const { collectTreeNodeIds, flattenTree } = loadModule('lib/tree-utils.ts');

function person(id, firstName, lastName = 'Sithole') {
  return {
    id, firstName, lastName,
    gender: null, birthDate: null, deathDate: null, profileImage: null,
    isLiving: true, isVerified: true, occupation: null, maidenName: null,
  };
}
function parent(parentId, childId) {
  return { type: 'PARENT_CHILD', parentId, childId, spouse1Id: null, spouse2Id: null };
}
function spouse(a, b) {
  return { type: 'SPOUSE', spouse1Id: a, spouse2Id: b, parentId: null, childId: null,
    startDate: null, endDate: null, notes: null };
}

test('Richard and Mercy retain independent ancestry after adding grandparents', () => {
  const people = [
    person('richard', 'Richard'), person('mercy', 'Mercy'),
    person('grandpa', 'Grandpa'), person('greatgrandpa', 'Great Grandpa'),
    person('mercysParent', 'Mercys Parent'), person('child', 'Child'),
  ];
  const relationships = [
    spouse('richard', 'mercy'),
    parent('richard', 'child'),
    parent('mercy', 'child'),
    parent('grandpa', 'richard'),
    parent('greatgrandpa', 'grandpa'),
    parent('mercysParent', 'mercy'),
  ];
  const tree = buildCollaborativeFamilyTree('richard', people, relationships);
  assert.ok(tree);
  assert.equal(tree.children.length, 1, 'existing descendant remains');
  assert.equal(tree.children[0].id, 'child');
  assert.equal(tree.parents[0].id, 'grandpa');
  assert.equal(tree.parents[0].parents[0].id, 'greatgrandpa');
  assert.equal(tree.spouses[0].id, 'mercy');
  assert.equal(tree.spouses[0].parents[0].id, 'mercysParent');
  assert.deepEqual(
    [...collectTreeNodeIds(tree)].sort(),
    people.map((p) => p.id).sort(),
    'both ancestor branches must be included in tree member statistics'
  );
  const directory = flattenTree(tree);
  assert.equal(directory.length, people.length);
  assert.ok(directory.find((p) => p.id === 'mercy').parentNames.some((n) => n.includes('Mercys Parent')));
  assert.ok(directory.find((p) => p.id === 'richard').parentNames.some((n) => n.includes('Grandpa')));
});



test('two children of Grandpa and 1st Wife appear alongside Richard’s ancestor branch', () => {
  const people = [
    person('richard', 'Richard'), person('mercy', 'Mercy'),
    person('grandpa', 'Grandpa'), person('firstWife', '1st Wife'),
    person('childA', 'First Child'), person('childB', 'Second Child'),
    person('grandchild', 'Grandchild'), person('greatpa', 'Great Pa'),
  ];
  const relationships = [
    spouse('richard', 'mercy'),
    parent('greatpa', 'grandpa'),
    parent('grandpa', 'richard'),
    spouse('grandpa', 'firstWife'),
    parent('grandpa', 'childA'),
    parent('firstWife', 'childA'),
    parent('grandpa', 'childB'),
    parent('firstWife', 'childB'),
    parent('childA', 'grandchild'),
  ];

  const tree = buildCollaborativeFamilyTree('richard', people, relationships);
  assert.equal(tree.id, 'richard');
  assert.equal(tree.children, undefined, 'collateral children must not be rendered as Richard’s children');
  const grandpa = tree.parents[0];
  assert.equal(grandpa.id, 'grandpa');
  assert.equal(grandpa.parents[0].id, 'greatpa');
  assert.equal(grandpa.spouses[0].id, 'firstWife');
  assert.deepEqual(
    [...grandpa.collateralChildren.map(child => child.id)].sort(),
    ['childA', 'childB']
  );
  assert.equal(grandpa.collateralChildren[0].children[0].id, 'grandchild',
    'grandchildren in collateral branches remain reachable');
  assert.deepEqual([...collectTreeNodeIds(tree)].sort(), people.map(p => p.id).sort());

  const directory = flattenTree(tree);
  assert.equal(directory.length, people.length);
  assert.deepEqual(
    [...directory.find(p => p.id === 'childA').parentNames].sort(),
    ['Grandpa Sithole', '1st Wife Sithole'].sort()
  );
  assert.deepEqual([...directory.find(p => p.id === 'richard').parentNames], ['Grandpa Sithole'],
    'marriage to 1st Wife does not make her Richard’s parent');
  assert.equal(directory.find(p => p.id === 'grandpa').childCount, 3,
    'Grandpa has Richard and the two children recorded for him');
  assert.equal(directory.find(p => p.id === 'firstWife').childCount, 2,
    '1st Wife is only counted as mother of her two explicitly linked children');
  assert.equal(directory.find(p => p.id === 'childA').childCount, 1);
});

test('a child linked to 1st Wife only remains visible without assuming Grandpa is their father', () => {
  const people = [
    person('richard', 'Richard'), person('grandpa', 'Grandpa'),
    person('firstWife', '1st Wife'), person('stepChild', 'Wifes Child'),
  ];
  const relationships = [
    parent('grandpa', 'richard'),
    spouse('grandpa', 'firstWife'),
    parent('firstWife', 'stepChild'),
  ];
  const tree = buildCollaborativeFamilyTree('richard', people, relationships);
  assert.equal(tree.parents[0].collateralChildren.length, 1);
  assert.equal(tree.parents[0].collateralChildren[0].id, 'stepChild');
  assert.deepEqual([...tree.parents[0].collateralChildren[0].parentIds], ['firstWife']);
  const directory = flattenTree(tree);
  assert.deepEqual([...directory.find(p=>p.id==='stepChild').parentNames], ['1st Wife Sithole']);
  assert.equal(directory.find(p=>p.id==='grandpa').childCount, 1);
  assert.equal(directory.find(p=>p.id==='firstWife').childCount, 1);
});

test('collateral children appear once regardless of selected root and are not disconnected', () => {
  const people = [
    person('richard','Richard'),person('grandpa','Grandpa'),
    person('wife','First Wife'),person('first','First Child'),
    person('second','Second Child'),
  ];
  const relationships = [
    parent('grandpa','richard'),spouse('grandpa','wife'),
    parent('wife','first'),parent('grandpa','first'),
    parent('wife','second'),parent('grandpa','second'),
  ];

  const richardTree = buildFamilyTreeWithDisconnectedBranches(
    'richard', people, relationships, relationships, [], 'both'
  );
  assert.equal(richardTree.disconnectedBranches,undefined);
  assert.deepEqual(
    [...richardTree.parents[0].collateralChildren.map(child => child.id)].sort(),
    ['first','second']
  );
  assert.deepEqual([...collectTreeNodeIds(richardTree)].sort(), people.map(p=>p.id).sort());

  const grandpaTree = buildCollaborativeFamilyTree('grandpa',people,relationships);
  assert.equal(grandpaTree.collateralChildren,undefined,
    'normal descendant traversal already includes the children and should not duplicate them');
  assert.deepEqual([...grandpaTree.children.map(child => child.id)].sort(),
    ['first','richard','second']);
});

test('other ancestor-household children are visible on canvas and disclose actual parentage', () => {
  const source = fs.readFileSync('components/tree/TreeNode.tsx','utf8');
  assert.match(source,/Other children in this family branch/);
  assert.match(source,/collateralChildren\.map\(\(child\)/);
  assert.match(source,/child\.parentIds\?\.includes\(parent\.id\)/);
  assert.match(source,/Marriage does not automatically establish parentage/);
  assert.match(source,/Recorded parent/);
});

test('Grandpa Sithole displays a newly linked spouse without inventing a parent', () => {
  const people = [
    person('richard', 'Richard'), person('mercy', 'Mercy'),
    person('grandpa', 'Grandpa'), person('grandma', 'Grandma'),
    person('greatpa', 'Great Pa'), person('grandmasParent', 'Grandmas Parent'),
  ];
  const relationships = [
    spouse('richard', 'mercy'),
    parent('grandpa', 'richard'),
    parent('greatpa', 'grandpa'),
    spouse('grandpa', 'grandma'),
    parent('grandmasParent', 'grandma'),
  ];
  const tree = buildCollaborativeFamilyTree('richard', people, relationships);
  assert.equal(tree.parents.length, 1, 'the spouse is not inferred to be Richard\'s parent');
  const grandpa = tree.parents[0];
  assert.equal(grandpa.id, 'grandpa');
  assert.equal(grandpa.parents[0].id, 'greatpa');
  assert.equal(grandpa.spouses.length, 1, 'the ancestor card includes the linked wife');
  assert.equal(grandpa.spouse.id, 'grandma');
  assert.equal(grandpa.spouses[0].parents[0].id, 'grandmasParent',
    'the wife\'s own ancestors remain available for exploration');
  assert.deepEqual([...collectTreeNodeIds(tree)].sort(), people.map((p) => p.id).sort());

  const directory = flattenTree(tree);
  assert.equal(directory.length, people.length);
  assert.ok(directory.find((p) => p.id === 'grandpa').spouseNames.includes('Grandma Sithole'));
  assert.ok(directory.find((p) => p.id === 'grandma').spouseNames.includes('Grandpa Sithole'));
  assert.deepEqual([...directory.find((p) => p.id === 'richard').parentNames], ['Grandpa Sithole'],
    'marriage does not create a parent-child link');
  assert.deepEqual([...directory.find((p) => p.id === 'grandma').parentNames], ['Grandmas Parent Sithole']);
});

test('two explicitly recorded ancestor parents can be displayed once as a couple', () => {
  const people = [
    person('richard', 'Richard'), person('grandpa', 'Grandpa'),
    person('grandma', 'Grandma'), person('grandpasParent', 'Grandpas Parent'),
    person('grandmasParent', 'Grandmas Parent'),
  ];
  const tree = buildCollaborativeFamilyTree('richard', people, [
    parent('grandpa', 'richard'), parent('grandma', 'richard'),
    spouse('grandpa', 'grandma'),
    parent('grandpasParent', 'grandpa'), parent('grandmasParent', 'grandma'),
  ]);
  assert.equal(tree.parents.length, 2, 'both explicit parent links are preserved');
  assert.equal(tree.parents[0].spouses[0].id, 'grandma');
  assert.equal(tree.parents[0].spouses[0].parents[0].id, 'grandmasParent');
  assert.equal(tree.parents[1].parents[0].id, 'grandmasParent');
  const directory = flattenTree(tree);
  assert.deepEqual(
    [...directory.find((p) => p.id === 'richard').parentNames].sort(),
    ['Grandma Sithole', 'Grandpa Sithole'].sort()
  );
  const source = fs.readFileSync('components/tree/TreeNode.tsx', 'utf8');
  assert.match(source, /const representedAsSpouse = new Set<string>\(\)/);
  assert.match(source, /visibleParents\.map\(\(parent\)/);
  assert.match(source, /parentIds\.has\(spouse\.id\)/);
});

test('an ancestor retains multiple recorded spouse marriages', () => {
  const people = [
    person('richard', 'Richard'), person('grandpa', 'Grandpa'),
    person('spouse1', 'First Spouse'), person('spouse2', 'Second Spouse'),
  ];
  const tree = buildCollaborativeFamilyTree('richard', people, [
    parent('grandpa', 'richard'),
    spouse('grandpa', 'spouse1'),
    spouse('spouse2', 'grandpa'),
  ]);
  assert.deepEqual(
    [...tree.parents[0].spouses.map((s) => s.id)],
    ['spouse1', 'spouse2'],
    'ancestor multi-marriage ordering matches ordinary tree nodes'
  );
  assert.equal(tree.parents[0].spouses[0].marriageOrder, 1);
  assert.equal(tree.parents[0].spouses[1].marriageOrder, 2);
});


test('marrying Grandpa does not make his new spouse Richard’s parent', () => {
  const persons = [
    person('grandpa', 'Grandpa'), person('grandma', 'Grandma'),
    person('richard', 'Richard'), person('mercy', 'Mercy'),
  ];
  const onlyMarriage = [
    parent('grandpa', 'richard'),
    spouse('grandpa', 'grandma'),
    spouse('richard', 'mercy'),
  ];

  // Ancestor view: marriage stays visible, but Richard has one explicit parent.
  const ancestorTree = buildCollaborativeFamilyTree('richard', persons, onlyMarriage);
  assert.deepEqual([...ancestorTree.parentIds], ['grandpa']);
  assert.equal(ancestorTree.parents.length, 1);
  assert.equal(ancestorTree.parents[0].id, 'grandpa');
  assert.equal(ancestorTree.parents[0].spouses[0].id, 'grandma');
  assert.deepEqual([...ancestorTree.parents[0].spouses[0].parentIds], []);

  // Descendant view: placing a child under the household must not add a parent.
  const descendantTree = buildCollaborativeFamilyTree('grandpa', persons, onlyMarriage);
  assert.deepEqual([...descendantTree.children[0].parentIds], ['grandpa']);
  const before = flattenTree(descendantTree);
  assert.deepEqual([...before.find(p => p.id === 'richard').parentNames], ['Grandpa Sithole']);
  assert.equal(before.find(p => p.id === 'grandma').childCount, 0);
});

test('a contributor can explicitly link Grandpa’s spouse to Richard later', () => {
  const persons = [
    person('grandpa', 'Grandpa'), person('grandma', 'Grandma'),
    person('richard', 'Richard'),
  ];
  const relationships = [
    parent('grandpa', 'richard'),
    spouse('grandpa', 'grandma'),
    parent('grandma', 'richard'), // recorded later through Link existing person
  ];

  const ancestorTree = buildCollaborativeFamilyTree('richard', persons, relationships);
  assert.deepEqual([...ancestorTree.parentIds].sort(), ['grandma', 'grandpa'].sort());
  assert.deepEqual([...ancestorTree.parents.map(p => p.id)], ['grandpa', 'grandma']);
  assert.equal(ancestorTree.parents[0].spouses[0].id, 'grandma');

  const descendantTree = buildCollaborativeFamilyTree('grandpa', persons, relationships);
  assert.deepEqual([...descendantTree.children[0].parentIds].sort(), ['grandma', 'grandpa'].sort());
  const after = flattenTree(descendantTree);
  assert.deepEqual(
    [...after.find(p => p.id === 'richard').parentNames].sort(),
    ['Grandma Sithole', 'Grandpa Sithole'].sort()
  );
  assert.equal(after.find(p => p.id === 'grandma').childCount, 1,
    'the co-parent gets child credit only after the explicit parent link is added');
});

test('ancestor connectors follow explicit parents, and the editor supports linking existing people', () => {
  const render = fs.readFileSync('components/tree/TreeNode.tsx', 'utf8');
  const editor = fs.readFileSync('app/(main)/add-person/page.tsx', 'utf8');
  const page = fs.readFileSync('app/(main)/tree/page.tsx', 'utf8');

  assert.match(render, /function ExplicitAncestorConnector/);
  assert.match(render, /parentIds=\{visualAnchor\.parents\.map\(\(parent\) => parent\.id\)\}/);
  assert.match(render, /parentIds=\{person\.parents\.map\(\(parent\) => parent\.id\)\}/);
  assert.match(render, /label="Add or link parent"/);
  assert.match(render, /label="Add or link child"/);
  assert.match(page, /router\.push\(`\/add-person\?childId=\$\{childId\}`\)/);
  assert.match(editor, /id: 'existing', title: 'Link existing person'/);
  assert.match(editor, /type: 'PARENT_CHILD' as const, person1Id: existingPerson\.id, person2Id: selectedPersonId/);
  assert.match(editor, /Marriage does not automatically make a spouse the child/);
});

test('a newly added parent never replaces the other spouse ancestry', () => {
  const people = [person('richard','Richard'), person('mercy','Mercy'),
    person('richardParent','Richards Father'),person('mercyParent','Mercys Father')];
  const initial = [spouse('richard','mercy'),parent('mercyParent','mercy')];
  const before = buildCollaborativeFamilyTree('richard', people, initial);
  assert.equal(before.spouses[0].parents[0].id,'mercyParent');
  const after = buildCollaborativeFamilyTree('richard', people, [
    ...initial,parent('richardParent','richard')
  ]);
  assert.equal(after.parents[0].id,'richardParent');
  assert.equal(after.spouses[0].parents[0].id,'mercyParent');
});

test('a represented ancestor is not duplicated as a floating parent card', () => {
  const people = [person('founder','Founder'),person('richard','Richard'),
    person('mercy','Mercy'),person('mercyParent','Mercys Father')];
  const tree = buildCollaborativeFamilyTree('founder', people, [
    parent('founder','richard'), spouse('richard','mercy'), parent('mercyParent','mercy')
  ]);
  assert.equal(tree.children[0].id,'richard');
  assert.equal(tree.children[0].parents,undefined,
    'the already displayed founder should not be repeated');
  assert.equal(tree.children[0].spouses[0].parents[0].id,'mercyParent');
});

test('accidental parent loops cannot recurse forever', () => {
  const people = [person('richard','Richard'),person('grandpa','Grandpa')];
  const tree = buildCollaborativeFamilyTree('richard',people,[
    parent('grandpa','richard'),parent('richard','grandpa')
  ]);
  assert.ok(tree);
  assert.ok(collectTreeNodeIds(tree).size <= 2);
});

test('signed-in additions publish directly without a pending verification queue', () => {
  const source = fs.readFileSync('app/api/persons/route.ts','utf8');
  assert.match(source,/isVerified:\s*true/);
  assert.match(source,/verifiedById:\s*user\.id/);
  assert.doesNotMatch(source,/notifyVerifiedMembers\(/);
  const edit = fs.readFileSync('app/api/persons/[id]/route.ts','utf8');
  assert.match(edit,/user\.role === 'VIEWER'/);
  assert.doesNotMatch(edit,/Only the profile owner or a Family Admin can edit/);
});

test('missing ancestors are rendered as full interactive people, not bare label buttons', () => {
  const source = fs.readFileSync('components/tree/TreeNode.tsx', 'utf8');
  const ancestorSection = source.slice(
    source.indexOf('function MissingAncestors('),
    source.indexOf('export function TreeNode(')
  );
  assert.match(ancestorSection, /<TreeNode/);
  assert.match(ancestorSection, /\.\.\.nodeProps/);
  assert.doesNotMatch(ancestorSection, /<button/);
  assert.match(source, /onSetRoot: effectiveSetRoot/);
  // Expanded ancestors still use the full interactive TreeNode component.
  // The new primary-view wrapper lets users explore in-law ancestry on demand.
  assert.match(source, /<MissingAncestors person=\{person\} \{\.\.\.ancestorProps\} \/>/);
  assert.match(source, /\{ancestryFor\(visualAnchor\)\}/);
  assert.match(source, /\{ancestryFor\(person\)\}/);
});


test('archiving an intermediate ancestor preserves descendants in a separate branch without inventing parentage', () => {
  const people = [person('founder','Founder'),person('child','Child'),person('grandchild','Grandchild'),person('spouse','Spouse'),person('unrelated','Unrelated')];
  const historical = [parent('founder','archived'),parent('archived','child'),spouse('child','spouse'),parent('child','grandchild')];
  const active = historical.slice(2);
  const tree = buildFamilyTreeWithDisconnectedBranches('founder',people,active,historical);
  assert.equal(tree.children,undefined);
  assert.equal(tree.disconnectedBranches.length,1);
  assert.equal(tree.disconnectedBranches[0].id,'child');
  assert.equal(tree.disconnectedBranches[0].children[0].id,'grandchild');
  assert.deepEqual([...collectTreeNodeIds(tree)].sort(),['child','founder','grandchild','spouse']);
  assert.deepEqual([...flattenTree(tree).find(p=>p.id==='child').parentNames],[]);
  assert.equal(flattenTree(tree).length,4);
});
test('explicit family membership preserves an independently disconnected branch and excludes outsiders', () => {
  const people = [person('founder','Founder'),person('child','Child'),person('grandchild','Grandchild'),person('unrelated','Unrelated')];
  const active = [parent('child','grandchild')];
  const tree = buildFamilyTreeWithDisconnectedBranches('founder',people,active,active,['child']);
  assert.equal(tree.disconnectedBranches[0].id,'child');
  assert.deepEqual([...collectTreeNodeIds(tree)].sort(),['child','founder','grandchild']);
});
test('restoring the archived ancestor reconnects the original family without detached branches', () => {
  const people = [person('founder','Founder'),person('archived','Restored'),person('child','Child')];
  const edges = [parent('founder','archived'),parent('archived','child')];
  const tree = buildFamilyTreeWithDisconnectedBranches('founder',people,edges,edges);
  assert.equal(tree.disconnectedBranches,undefined);
  assert.equal(tree.children[0].children[0].id,'child');
});
