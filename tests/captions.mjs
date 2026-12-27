import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import test from 'node:test';

// Exercise the production caption resolver without a browser or live edits.
const family = readFileSync(new URL('../site/family.js',import.meta.url),'utf8');
const reader = readFileSync(new URL('../site/wiki-read.js',import.meta.url),'utf8');
test('One caption and edit target for every copy of a photograph', () => {
  const context = createContext({});
  const evaluate = code => runInContext(code, context);
  evaluate(family + '\n' + reader);
  evaluate(`
    encyclopedia = {...encyclopedia,ron:{...encyclopedia.ron,name:'Ron Mahan'},caroline:{...encyclopedia.caroline,name:'Caroline'}};
    photoGroups = {'ron-caroline.webp':{title:'Ron Mahan and Caroline in the armchair'}};
    identifications = {'ron-caroline.webp':['ron','caroline']};
    photoSpots = {'ron-caroline.webp':{caption:'A moment together.'}};
  `);
  const read = file => JSON.parse(evaluate('JSON.stringify(photoText(' + JSON.stringify(file) + '))'));
  assert.deepEqual(read('ron-caroline.webp'), {slug:'unidentified',from:'A moment together.',value:'A moment together.',context:'unidentified'});
  evaluate("photoSpots['ron-caroline.webp'].caption = ''");
  assert.equal(read('ron-caroline.webp').value, '', 'A cleared caption must not bring the old title back');
  evaluate("delete photoSpots['ron-caroline.webp']");
  assert.equal(read('ron-caroline.webp').slug, 'unidentified');
  assert.match(read('ron-caroline.webp').value, /Ron Mahan and Caroline in the armchair/);
  assert.equal(read('petie-standing.webp').slug, 'petie');
  assert.equal(read('petie-standing.webp').value, 'Petie. Location unknown.');
  evaluate("photoSpots['petie-standing.webp'] = {caption:'One shared view.'}");
  assert.equal(read('petie-standing.webp').value, 'One shared view.');
  assert.equal(read('petie-standing.webp').slug, 'unidentified');
});
