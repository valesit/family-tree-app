const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const source = fs.readFileSync('app/(main)/add-person/page.tsx', 'utf8');

test('link-existing form explains that the child must be selected in Step 2', () => {
  assert.match(source, /Select the existing \$\{existingPersonRole\}/);
  assert.match(source, /Select the \$\{existingPersonRole\} you want to link from the list below/);
  assert.match(source, /Link an existing \$\{existingPersonRole\}/);
  assert.match(source, /Search for an existing \{existingPersonRole\}/);
  assert.match(source, /Selected \$\{existingPersonRole\} to link/);
});

test('Save relationship is clearly visible but cannot submit without a valid selection', () => {
  assert.match(source, /const canSaveExistingRelationship = Boolean\(/);
  assert.match(source, /selectedPerson\.id !== existingPerson\.id/);
  assert.match(source, /relationshipMode === 'child_of' && secondParentId === existingPerson\.id/);
  assert.match(source, /disabled=\{isSubmitting \|\| !canSaveExistingRelationship\}/);
  assert.match(source, /Select the existing \$\{existingPersonRole\} from the list above to enable saving/);
  assert.match(source, /Saving relationship…/);
  assert.match(source, /Save relationship/);
});

test('linking an existing child preserves the selected explicit parents and creates no profile', () => {
  const linkSection = source.slice(source.indexOf('const handleLink = async () =>'), source.indexOf('const handleSubmit = async'));
  assert.match(linkSection, /createRelationship\(payload\)/);
  assert.match(linkSection, /person1Id: selectedPersonId, person2Id: existingPerson\.id/);
  assert.match(linkSection, /if \(childMode && secondParentId\)/);
  assert.match(linkSection, /type: 'PARENT_CHILD', person1Id: secondParentId, person2Id: existingPerson\.id/);
  assert.doesNotMatch(linkSection, /fetch\('\/api\/persons'/);
});

test('switching the relationship or Parent 1 clears any stale Step 2 selection', () => {
  assert.match(source, /setExistingPerson\(null\);\s*\}, \[relationshipMode, selectedPersonId\]\)/);
});
