import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import worker, {Encyclopedia} from '../worker.js';
import seed from '../build/wiki-seed.json' with {type:'json'};

const origin = 'https://history.dog';
const exportPath = '/export.json';
const exportHeaders = {Authorization:'Bearer test-export'};

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {exec:(query, ...args) => db.prepare(query).all(...args)};
  let wiki;
  const env = {
    WIKI_EXPORT_KEY:'test-export',
    WIKI_LIMIT:{limit:async () => ({success:true})},
    WIKI:{getByName:() => ({fetch:(...args) => wiki.fetch(new Request(...args))})}
  };
  function deploy() {
    wiki = new Encyclopedia({storage:{sql}}, env);
  }
  deploy();
  function request(path, data, headers={}) {
    return worker.fetch(new Request(origin + '/api/wiki' + path, {
      method:data ? 'POST' : 'GET', body:data && JSON.stringify(data),
      headers:{Origin:origin, 'Content-Type':'application/json', ...headers}
    }), env);
  }
  const read = async (path='', headers) => (await request(path, null, headers)).json();
  return {read, request, env, deploy, publish:(...args) => wiki.publish(...args)};
}

test('The public edition starts from all the generated articles and remains separate from suggestions', async t => {
  const {read, request} = fixture(t);
  assert.deepEqual((await read()).family, seed);
  for (const [slug, article] of Object.entries(seed)) {
    const path = '/' + slug;
    assert.deepEqual(await read(path), {article, version:1, auth:false});
    assert.equal((await request(path, {version:1, article})).status, 400);
    assert.equal((await read(path + '/history')).items.length, 1);
  }
  assert.equal((await request('/unknown')).status, 404);
  assert.equal((await request('/petie/history', {})).status, 405);
});

test('Concurrent saves, cold start, per-article history, exact restore and a stale restore', async t => {
  const {read, request, deploy} = fixture(t);
  const draft = await read('/jack');
  draft.article.name = 'Jack at the bank';
  const results = await Promise.all([request('/jack', draft), request('/jack', draft)]);
  assert.deepEqual(results.map(response => response.status).sort(), [201,409]);
  deploy();
  assert.deepEqual((await read()).family.jack, draft.article);
  assert.deepEqual(seed.jack.portrait, ['album']);
  assert.equal((await read('/piper/history')).items.length, 1);
  assert.equal((await request('/jack', {version:2, restore:1})).status, 201);
  assert.equal((await request('/jack', {version:2, restore:2})).status, 409);
  const {items} = await read('/jack/history');
  assert.deepEqual(items.map(row => row.kind), ['restore','edit','original']);
  assert.equal(items[0].restored, 1);
  assert.ok(items.every(row => Date.parse(row.created)));
  assert.deepEqual(items[0].article, seed.jack);
  assert.deepEqual(items[1].article, draft.article);
});

test('A new edition carries independent edits and deletions into the new artwork and text', async t => {
  const {read, request, publish} = fixture(t);
  const draft = await read('/piper');
  draft.article.name = 'Pipes';
  draft.article.sections.Correspondence = 'An independent revision.';
  delete draft.article.facts.Surname;
  draft.article.sections.Notes = 'From the archive.';
  draft.article.references.Notes = [];
  assert.equal((await request('/piper', draft)).status, 201);
  const book = structuredClone(seed.piper);
  book.name = 'Piper (new edition)';
  book.portrait = ['piper-new',0,0,1];
  book.facts.Occupation = 'Writer';
  book.sections.Album = 'New print.';
  book.sections.Correspondence += '\n\nAnother letter.';
  book.references.Album = ['album'];
  book.lead += '\n\nNew paragraph.';
  publish('piper', book);
  publish('piper', book);
  const {article, version} = await read('/piper');
  assert.equal(version, 3);
  assert.equal(article.name, 'Pipes');
  assert.deepEqual(article.portrait, book.portrait);
  assert.equal(article.facts.Surname, undefined);
  assert.equal(article.facts.Occupation, 'Writer');
  assert.deepEqual(article.references.Album, ['album']);
  assert.equal(article.sections.Album, 'New print.');
  assert.equal(article.sections.Correspondence, 'An independent revision.\n\nAnother letter.');
  assert.equal(article.sections.Notes, 'From the archive.');
  assert.equal(article.lead, book.lead);
  assert.equal((await request('/piper', draft)).status, 409);
});

test('Personal Life and reader contributions survive an upgrade and a pre-gallery restore', async t => {
  const {read, request, publish, deploy} = fixture(t);
  const old = structuredClone(seed.petie);
  delete old.captions;
  delete old.sections['Personal Life'];
  delete old.references['Personal Life'];
  publish('petie', old);
  const earlier = await read('/petie');
  assert.deepEqual(earlier.article, old);
  earlier.article.lead += '\n\nAn early contribution.';
  assert.equal((await request('/petie', earlier)).status, 201);
  deploy();
  const draft = await read('/petie');
  assert.equal(draft.article.lead, earlier.article.lead);
  assert.deepEqual(draft.article.captions, seed.petie.captions);
  assert.deepEqual(draft.article.sections, seed.petie.sections);
  draft.article.sections['Personal Life'] += '\n\nA family memory.';
  draft.article.captions['petie-helen.webp'] = 'Petie and Helen.';
  assert.equal((await request('/petie', draft)).status, 201);
  const restore = {version:draft.version + 1, restore:earlier.version};
  assert.equal((await request('/petie', restore)).status, 201);
  const {article} = await read('/petie');
  assert.equal(article.lead, old.lead);
  assert.deepEqual(article.captions, draft.article.captions);
  assert.deepEqual(article.sections, draft.article.sections);
  assert.deepEqual(article.references, draft.article.references);
});

test('Readers edit caption text only. Revised captions follow the same files across editions', async t => {
  const {read, request, publish} = fixture(t);
  const {version, article} = await read('/petie');
  assert.deepEqual(Object.values(article.captions), Array(5).fill('Petie. Location unknown.'));
  const [first, second, third] = Object.keys(article.captions);
  const save = captions => request('/petie', {version, article:{...article, captions}});
  for (const invalid of [null, [], {'extra.webp':'New'}, {[first]:''}, {[first]:'x'.repeat(501)}])
    assert.equal((await save(invalid)).status, 400);
  assert.equal((await save({[first]:'In the kitchen.'})).status, 201);
  assert.deepEqual((await read('/petie')).article.captions, {...article.captions, [first]:'In the kitchen.'});
  const next = {...article, captions:{[second]:'New description.', 'another.webp':'Added.', [first]:'Original.'}};
  publish('petie', next);
  const latest = await read('/petie');
  assert.deepEqual(latest.article.captions, {...next.captions, [first]:'In the kitchen.'});
  assert.equal((await request('/petie', {version:latest.version, restore:version})).status, 201);
  const restored = (await read('/petie')).article.captions;
  assert.equal(restored[first], article.captions[first]);
  assert.equal(restored[third], undefined);
  assert.equal(restored['another.webp'], 'Added.');
});

test('Human articles retain the shared notice through edits, publication and restoration', async t => {
  const {read, request, publish} = fixture(t);
  const {article, version} = await read('/helen');
  assert.equal(article.kind, 'human');
  assert.deepEqual(article.sections, {});
  assert.deepEqual(article.facts, {});
  const changes = {name:'Helen', role:'Helen asleep beside Petie.', alt:'Helen and Petie.'};
  const draft = {...article, ...changes, lead:'Replacement', kind:'dog', facts:{Name:'Helen'},
    sections:{Birth:'Unknown'}, references:{lead:['album']}, portrait:['album']};
  assert.equal((await request('/helen', {version, article:draft})).status, 201);
  assert.deepEqual((await read('/helen')).article, {...article, ...changes});
  const next = {...article, lead:'New notice.'};
  publish('helen', next);
  const latest = await read('/helen');
  assert.deepEqual(latest.article, {...next, ...changes});
  assert.equal((await request('/helen', {version:latest.version, restore:version})).status, 201);
  assert.deepEqual((await read('/helen')).article, next);
});

test('Only saves and restorations require optional credentials. Missing secrets fail closed', async t => {
  const {env, read, request, deploy} = fixture(t);
  const draft = await read('/petie');
  draft.article.role = 'A revised photograph caption.';
  env.WIKI_AUTH_ENABLED = 'true';
  deploy();
  assert.equal((await read('/petie')).auth, true);
  assert.deepEqual((await read()).family, seed);
  assert.equal((await request('/petie', draft)).status, 401);
  env.WIKI_USERNAME = 'reader';
  env.WIKI_PASSWORD = 'local-only';
  const headers = {Authorization:'Basic ' + btoa('reader:local-only')};
  assert.equal((await request('/petie', draft, exportHeaders)).status, 401);
  assert.equal((await request('/petie', draft, headers)).status, 201);
  assert.equal((await read('/petie/history')).items.length, 2);
  const restore = {version:2, restore:1};
  assert.equal((await request('/petie', restore)).status, 401);
  assert.equal((await request('/petie', restore, headers)).status, 201);
  assert.equal((await request(exportPath, null, headers)).status, 403);
});

test('Check origin, rate, body, labels, citations and immutable image metadata', async t => {
  const {env, read, request} = fixture(t);
  const draft = await read('/yogi');
  draft.article.role = 'A portrait.';
  const post = (data, headers) => request('/yogi', data, headers);
  assert.equal((await post(draft, {Origin:'https://example.com'})).status, 403);
  assert.equal((await post(draft, {'Content-Type':'text/plain'})).status, 415);
  for (const change of [{lead:' '}, {role:'x'.repeat(66000)}, {lead:'https://example.com/'},
                        {sections:[]}, {facts:{constructor:'x'}}, {name:'two\nlines'},
                        {references:{lead:['bogus']}}, {facts:{Name:42}}]) {
    assert.equal((await post({...draft, article:{...draft.article, ...change}})).status, 400);
  }
  draft.article.thumbnail = 'untrusted';
  draft.article.portrait = ['unknown'];
  assert.equal((await post(draft)).status, 201);
  const {article} = await read('/yogi');
  assert.deepEqual(article.portrait, seed.yogi.portrait);
  assert.equal(article.thumbnail, undefined);
  env.WIKI_LIMIT.limit = async () => ({success:false});
  assert.equal((await post(draft)).status, 429);
});

test('History pages overlap for diffs. Authenticated exports hold a consistent snapshot', async t => {
  const {read, request} = fixture(t);
  assert.equal((await request(exportPath)).status, 403);
  const edit = version => request('/petie', {version, article:{...seed.petie, role:'Caption ' + version}});
  for (let i = 1; i <= 25; i++) assert.equal((await edit(i)).status, 201);
  const first = await read('/petie/history');
  const second = await read('/petie/history?before=' + first.next);
  assert.deepEqual(first.items.at(-1), second.items[0]);
  assert.equal(second.items.at(-1).version, 1);
  const {items, through} = await read(exportPath, exportHeaders);
  await edit(26);
  const page = await read(exportPath + '?through=' + through + '&after=' + items.at(-1).id, exportHeaders);
  assert.equal(items.length + page.items.length, Object.keys(seed).length + 25);
  assert.equal(page.items.at(-1).article.role, 'Caption 25');
});
