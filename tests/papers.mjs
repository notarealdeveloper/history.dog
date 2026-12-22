import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import worker, {Suggestions} from '../worker.js';
import catalog from '../site/edit-catalog.json' with {type:'json'};

function fixture(t) {
  const origin = 'https://history.dog';
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {exec:(query, ...args) => db.prepare(query).all(...args)};
  let instance;
  const env = {
    WIKI_LIMIT:{limit:async () => ({success:true})},
    SUGGESTIONS:{getByName:name => {
      assert.equal(name, 'papers');
      return {fetch:(...args) => instance.fetch(new Request(...args))};
    }}
  };
  const deploy = () => { instance = new Suggestions({storage:{sql}}, env); };
  deploy();
  const request = (path = '', data, headers = {}) => worker.fetch(new Request(origin + '/api/wiki/papers' + path, {
    method:data ? 'POST' : 'GET', body:data && JSON.stringify(data),
    headers:{Origin:origin, 'Content-Type':'application/json', ...headers}
  }), env);
  const read = async path => (await request(path)).json();
  return {request, read, env, deploy, publish:(...args) => instance.papers.publish(...args)};
}

test('Each catalog entry has independent permanent history, with no manuscript changes at startup', async t => {
  t.mock.timers.enable({apis:['Date'], now:Date.parse('2027-01-12T00:00:00Z')});
  const {read, request} = fixture(t);
  assert.deepEqual(await read(), {pages:{}});
  for (const [page, {fields}] of Object.entries(catalog)) {
    const path = '/' + page;
    assert.deepEqual(await read(path), {auth:false, version:1, article:fields});
    assert.equal((await read(path + '/history')).items.length, 1);
    const article = fields.map(f => f.text);
    article[0] += ' A correction.';
    assert.equal((await request(path, {version:1, article})).status, 201);
    assert.equal((await read('?versions=1')).versions[page], 2);
    assert.deepEqual((await read()).pages[page], [{index:0, before:fields[0].text, text:article[0]}]);
  }
});

test('Multi-part edits, conflicting saves, cold start, restore and history pagination', async t => {
  const {read, request, deploy} = fixture(t);
  const page = '/story/call';
  const original = await read(page);
  const article = original.article.map(f => f.text);
  article[0] = 'The distress call.';
  article[article.length - 1] = 'A dry towel.';
  const submit = () => request(page, {version:1, article});
  const saves = await Promise.all([submit(), submit()]);
  assert.deepEqual(saves.map(r => r.status).sort(), [201,409]);
  deploy();
  assert.deepEqual((await read(page)).article.map(f => f.text), article);
  assert.equal((await request(page, {version:2, restore:1})).status, 201);
  assert.equal((await request(page, {version:2, restore:2})).status, 409);
  assert.deepEqual((await read(page)).article, original.article);
  assert.deepEqual(await read(), {pages:{}});
  const {items} = await read(page + '/history');
  assert.deepEqual(items.map(i => i.kind), ['restore', 'edit', 'original']);
  assert.equal(items[0].restored, 1);
  assert.ok(items.every(i => Date.parse(i.created)));
  for (let version = 3; version < 25; version++) {
    article[0] = 'Caption ' + version;
    assert.equal((await request(page, {version, article})).status, 201);
  }
  const first = await read(page + '/history');
  const second = await read(page + '/history?before=' + first.next);
  assert.deepEqual(first.items.at(-1), second.items[0]);
  assert.equal(second.items.at(-1).version, 1);
});

test('New editions carry reader changes across inserted paragraphs', async t => {
  const {read, request, publish} = fixture(t);
  const key = 'story/charles';
  const {version, article} = await read('/' + key);
  const values = article.map(f => f.text);
  values[3] = 'A family correction.';
  await request('/' + key, {version, article:values});
  const next = structuredClone(article);
  next[1].text = 'A new introduction.';
  next.splice(2, 0, {label:'New passage', text:'One more entry.'});
  publish(key, next);
  publish(key, next);
  const latest = await read('/' + key);
  assert.equal(latest.version, 3);
  assert.equal(latest.article[4].text, values[3]);
  assert.equal(latest.article[1].text, next[1].text);
  assert.equal(latest.article[2].text, next[2].text);
});

test('Only valid text is accepted, with the wiki sign-in switch and rate limit', async t => {
  const {read, request, env, deploy} = fixture(t);
  const path = '/hero/silent';
  const {version, article} = await read(path);
  const valid = {version, article:['A revised introduction.']};
  for (const value of [[], [' '], [null], ['a'.repeat(1201)], ['https://example.org'], [article[0].text]]) {
    assert.equal((await request(path, {version, article:value})).status, 400);
  }
  assert.equal((await request('/story/unknown')).status, 404);
  assert.equal((await request(path + '/history', valid)).status, 405);
  assert.equal((await request(path, valid, {Origin:'https://example.org'})).status, 403);
  assert.equal((await request(path, {version, restore:99})).status, 404);
  env.WIKI_AUTH_ENABLED = 'true';
  deploy();
  assert.equal((await read(path)).auth, true);
  assert.equal((await request(path, valid)).status, 401);
  env.WIKI_USERNAME = 'reader';
  env.WIKI_PASSWORD = 'local-only';
  const headers = {Authorization:'Basic ' + btoa('reader:local-only')};
  assert.equal((await request(path, valid, headers)).status, 201);
  env.WIKI_LIMIT.limit = async () => ({success:false});
  assert.equal((await request(path, {version:2, restore:1}, headers)).status, 429);
});
