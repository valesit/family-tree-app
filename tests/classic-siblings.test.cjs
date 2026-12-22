const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const { renderToStaticMarkup } = require('react-dom/server');
const runtime = require('react/jsx-runtime');

function load(file, imports = {}) {
  const module = { exports: {} };
  const { outputText } = ts.transpileModule(fs.readFileSync('components/tree/' + file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  vm.runInNewContext(outputText, { module, exports: module.exports, require: name => imports[name] });
  return module.exports;
}

const branches = load('family-branches.ts');
const person = (id, parentIds = []) => ({ id, name: id, parentIds });
const tree = {
  ...person('Root'), spouses: [person('First'), person('Second')],
  children: [
    { ...person('Selected', ['Root', 'First']), spouse: person('Partner'),
      children: [person('Child', ['Selected', 'Partner']), person('Another', ['Selected', 'Partner'])] },
    ...Array.from({ length: 6 }, (_, i) => person('Sibling' + i, ['Root', 'First'])),
    person('Separate', ['Root', 'Second']), person('Other', ['Root']),
    person('SingleA', ['First']), person('SingleB', ['First']),
  ],
};

function render(path, mobile = false) {
  const controls = new Map();
  const capture = factory => (type, props, key) => {
    if (type === 'button') controls.set(props['aria-label'] || props.children, props.onClick);
    return factory(type, props, key);
  };
  const { ClassicBranchRenderer } = load('ClassicBranchRenderer.tsx', {
    react: require('react'),
    'react/jsx-runtime': { jsx: capture(runtime.jsx), jsxs: capture(runtime.jsxs), Fragment: runtime.Fragment },
    './family-branches': branches,
    './tree-navigation-utils': load('tree-navigation-utils.ts', { './family-branches': branches }),
    './TreeViewContext': { useTreeViewOptional: () => null },
    './ancestry-visibility': { undisplayedParents: () => [] },
    './InlineTreeAncestry': { InlineTreeAncestry: () => null },
    '@/components/ui': { Avatar: () => null },
  });
  const navigation = {
    state: { path, households: {} },
    setPath(next) { this.state.path = Array.from(next); },
    setHousehold(id, household, next) { this.state.households[id] = household; this.setPath(next); },
  };
  const html = renderToStaticMarkup(runtime.jsx(ClassicBranchRenderer, {
    tree, index: branches.indexFamilyTree(tree), navigation, mobile, onProfile() {},
  }));
  return { html, controls, state: navigation.state };
}

test('Classic keeps the path and spouse, limits siblings, and replaces only the selected branch', () => {
  const { html, controls, state } = render(['Root', 'Selected', 'Child']);
  assert.match(html, /data-lineage-person="Partner"/);
  assert.match(html, /data-lineage-person="Selected"/);
  assert.match(html, /data-focused-household="Child"/);
  assert.match(html, /\+2 more/);
  assert.ok(controls.has('Sibling3'));
  assert.doesNotMatch(html, /Sibling4|Separate|SingleA|SingleB/);
  controls.get('Another')();
  assert.deepEqual(state.path, ['Root', 'Selected', 'Another']);
  controls.get('Sibling1')();
  assert.deepEqual(state.path, ['Root', 'Sibling1']);
});

test('Classic keeps spouse-only children separate and offers a mobile disclosure', () => {
  const { html, controls } = render(['Root', 'SingleA'], true);
  assert.match(html, /<details/);
  assert.ok(controls.has('SingleB'));
  assert.doesNotMatch(html, /Sibling0|Selected|Separate|data-lineage-person="Root"/);
});

test('collapsing a previous generation closes its descendants and preserves its ancestors', () => {
  const { controls, state } = render(['Root', 'Selected', 'Child']);
  controls.get('Collapse descendants of Selected')();
  assert.deepEqual(state.path, ['Root', 'Selected']);
  assert.equal(state.households.Selected, null);
});
