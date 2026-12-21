import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import worker from '../worker.js';
import {proposal, maxText, maxNote} from '../site/edit-request.js';

globalThis.fetch = async () => { throw Error('Network disabled in tests'); };

const catalog = JSON.parse(readFileSync(new URL('../site/edit-catalog.json', import.meta.url)));
const origin = 'https://history.dog';
const edit = {page:'wiki/petie', index:0, before:catalog['wiki/petie'].fields[0].text,
  after:'Petie, in his preferred hat.', note:'See the family album.'};
const env = {
  ASSETS:{fetch:async url => url === origin + '/edit-catalog.json' ? Response.json(catalog) : new Response('Asset')},
  EDIT_LIMIT:{limit:async () => ({success:true})},
  GITHUB_ISSUES_TOKEN:'test-only'
};
function post(data, bindings = env, from = origin) {
  return worker.fetch(new Request(origin+'/api/edits', {
    method:'POST', headers:{Origin:from, 'Content-Type':'application/json'}, body:JSON.stringify(data)
  }), bindings);
}

test('Suggestions cover every family article, story and generation', () => {
  const count = prefix => Object.keys(catalog).filter(k => k.startsWith(prefix)).length;
  assert.equal(count('hero/'), 4);
  assert.equal(count('wiki/'), 9);
  assert.ok(catalog.wiki && catalog.about);
  const source = readFileSync(new URL('../site/stories.js', import.meta.url), 'utf8');
  const stories = JSON.parse(source.split('const stories = ')[1].trim().slice(0,-1));
  for (const key of Object.keys(stories)) {
    const entry = catalog['story/' + key];
    assert.ok(entry.fields.length > 0);
    assert.equal(entry.source, stories[key].source);
  }
});

test('The published record includes the correct source and unchanged reader text', () => {
  const hostile = '```\n@test <b>hello</b>\n```';
  const issue = proposal(catalog, {...edit, note:hostile});
  assert.equal(issue.body.split('```').length, 3);
  const record = JSON.parse(issue.body.split('```json\n')[1].split('\n```')[0]);
  assert.equal(record.source, 'book/family.json');
  assert.equal(record.note, hostile);
  assert.equal(record.before, edit.before);
  assert.equal(record.after, edit.after);
});

test('Public forms use a GitHub handoff until a secret and limiter are present', async () => {
  for (const bindings of [{...env, GITHUB_ISSUES_TOKEN:''}, {...env, EDIT_LIMIT:null}]) {
    const response = await worker.fetch(new Request(origin+'/api/edits'), bindings);
    assert.deepEqual(await response.json(), {direct:false});
    assert.equal((await post(edit, bindings)).status, 503);
  }
  assert.equal(await (await worker.fetch(new Request(origin+'/wiki/'), env)).text(), 'Asset');
});

test('Reject invalid, stale, unchanged, cross-origin and rate-limited submissions', async () => {
  for (const change of [{page:'unknown'}, {index:-1}, {before:'old copy'}, {after:edit.before}, {after:' '},
                        {after:'x'.repeat(maxText + 1)}, {note:'x'.repeat(maxNote + 1)}]) {
    assert.equal((await post({...edit, ...change})).status, 400);
  }
  assert.equal((await post(edit, env, 'https://example.org')).status, 403);
  assert.equal((await post(edit, {...env, EDIT_LIMIT:{limit:async () => ({success:false})}})).status, 429);
});

test('Only a confirmed creation counts as a submission', async t => {
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({number:123}, {status:201}));
  const success = await post({...edit, repo:'other', labels:['approved']});
  assert.equal(success.status, 201);
  assert.deepEqual(await success.json(), {number:123});
  const [url, options] = mock.mock.calls[0].arguments;
  assert.equal(url, 'https://api.github.com/repos/notarealdeveloper/history.dog/issues');
  assert.deepEqual(JSON.parse(options.body), proposal(catalog, edit));
  mock.mock.mockImplementation(async () => new Response('', {status:403}));
  assert.equal((await post(edit)).status, 503);
  mock.mock.mockImplementation(async () => new Response('', {status:201}));
  assert.equal((await post(edit)).status, 502);
  mock.mock.mockImplementation(async () => {throw Error('No connection');});
  assert.equal((await post(edit)).status, 502);
});
