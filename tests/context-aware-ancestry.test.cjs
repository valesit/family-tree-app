const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('components/tree/ancestry-visibility.ts','utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const moduleRef = {exports:{}};
vm.runInNewContext(compiled,{module:moduleRef,exports:moduleRef.exports,Map,Set});
const {undisplayedParents} = moduleRef.exports;
const father = {id:'samu',name:'Samu'};
const mother = {id:'wife3',name:'Mother'};
const spouseFather = {id:'spouseFather',name:'Father'};
const richard = {id:'richard',parentIds:['samu','wife3']};
const spouse = {id:'spouse',parentIds:['spouseFather']};
const index = {people:new Map([father,mother,spouseFather,richard,spouse].map(p=>[p.id,p]))};
test('Richard has no redundant ancestry control when both recorded parent relationships are represented',()=>{
  assert.equal(undisplayedParents(index,richard,['samu','wife3']).length,0);
});
test('a spouse with an undisplayed recorded parent can expand independently',()=>{
  assert.deepEqual(Array.from(undisplayedParents(index,spouse,[]),p=>p.id),['spouseFather']);
});
test('a missing second parent is accessible without duplicating the represented one',()=>{
  assert.deepEqual(Array.from(undisplayedParents(index,richard,['samu']),p=>p.id),['wife3']);
});
test('unknown parents and cycles do not generate invented cards',()=>{
  assert.equal(undisplayedParents(index,{id:'unknown',parentIds:['missing']},[]).length,0);
  assert.equal(undisplayedParents(index,spouse,[],['spouseFather']).length,0);
});
