import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test from 'node:test';
import {Encyclopedia} from '../encyclopedia.js';
import {Papers} from '../papers.js';
import plan from '../recovery.json' with {type:'json'};
import {jpeg} from './photo-fixture.mjs';

function database(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {databaseSize:0, exec:(query, ...args) => db.prepare(query).all(...args)};
  return {id:'local', storage:{sql, transactionSync(fn) {
    db.exec('BEGIN');
    try { const result = fn(); db.exec('COMMIT'); return result; }
    catch (err) { db.exec('ROLLBACK'); throw err; }
  }}};
}

test('Restore public snapshots in both directions, preserve originals, revisions and later edits', async t => {
  const family = database(t), papers = database(t);
  let wiki, paper;
  const restart = (snapshot={}) => {
    delete plan.id;
    Object.assign(plan, snapshot);
    wiki = new Encyclopedia(family, {});
    paper = new Papers(papers);
  };
  const request = (path, data) => (path.startsWith('/papers') ? paper : wiki).fetch(
    new Request('https://history.dog/api/wiki' + path, data && {method:'POST', body:JSON.stringify(data)}));
  const read = async path => (await request(path)).json();
  const upload = async target => (await wiki.upload(new Request('https://history.dog/api/wiki/photos',
    {method:'POST', body:jpeg, headers:{'X-Photo-Target':JSON.stringify(target)}}))).json();
  const snapshot = async id => {
    const {versions, spots, rotations, uploads} = await read('?versions=1');
    return {id, wiki:versions, spots:Object.fromEntries(Object.entries(spots).map(([f,s]) => [f,s.version])),
      uploads, rotations, papers:(await read('/papers?versions=1')).versions};
  };
  const savePaper = async text => {
    const {version, article} = await read('/papers/about');
    article[0].text = text;
    assert.equal((await request('/papers/about', {version, article:article.map(a => a.text)})).status, 201);
  };
  restart();
  const {file} = await upload({slug:'ron'});
  const first = [{x:0.2,y:0.3,slug:'ron'}];
  assert.equal((await request('/identify', {file, version:0, points:first,
    edit:{text:{slug:'unidentified',from:'',to:'Ron'}, rotation:{from:0,to:90}}})).status, 201);
  await savePaper('First');
  const old = await snapshot('old');
  const before = await read('');
  const next = await upload({name:'Another sitter'});
  assert.equal((await request('/identify', {file, version:1, points:[{x:0.2,y:0.5,slug:next.slug}],
    edit:{remove:['ron'], text:{slug:'unidentified',from:'Ron',to:'Someone else'}, rotation:{from:90,to:180}}})).status, 201);
  await savePaper('Second');
  const newer = await snapshot('newer');
  const after = await read('');
  restart(old);
  for (const path of ['?versions=1', '/papers?versions=1']) assert.equal((await read(path)).recovery, old.id);
  const back = await read('');
  assert.deepEqual(back.family, before.family);
  assert.deepEqual(back.paths, before.paths);
  assert.deepEqual(back.rotations, before.rotations);
  assert.deepEqual(back.uploads, before.uploads);
  assert.deepEqual(back.spots[file], {version:3, points:first, caption:'Ron'});
  assert.equal((await request('/' + next.slug)).status, 404);
  assert.equal((await request('/photos/' + next.file)).status, 404);
  assert.equal((await wiki.fetch(new Request('https://history.dog/resolve/' + next.path))).status, 404);
  assert.equal((await read('/papers/about')).article[0].text, 'First');
  assert.deepEqual((await read('/papers/about/history')).items.map(i => i.kind), ['restore','edit','edit','original']);
  assert.equal((await read('/ron/history')).items[0].restored, old.wiki.ron);
  const draft = await read('/ron');
  draft.article.name = 'Ron again';
  assert.equal((await request('/ron', draft)).status, 201);
  await savePaper('After restore');
  restart(old);
  assert.equal((await read('/ron')).article.name, 'Ron again');
  assert.equal((await read('/papers/about')).article[0].text, 'After restore');
  restart();
  assert.equal((await request('/photos/' + next.file)).status, 404);
  restart(newer);
  const forward = await read('');
  assert.deepEqual(forward.family, after.family);
  assert.deepEqual(forward.paths, after.paths);
  assert.deepEqual(forward.rotations, after.rotations);
  assert.deepEqual(forward.uploads, after.uploads);
  assert.deepEqual(forward.spots[file], {...after.spots[file], version:4});
  assert.deepEqual(new Uint8Array(await (await request('/photos/' + next.file)).arrayBuffer()), jpeg);
  assert.deepEqual(new Uint8Array(await (await request('/photos/' + file + '?angle=0')).arrayBuffer()), jpeg);
  assert.equal((await read('/papers/about')).article[0].text, 'Second');
  restart(old);
  assert.deepEqual(await read(''), forward);
  assert.equal((await read('/papers/about')).article[0].text, 'Second');
  restart({...old,id:'missing',uploads:[...old.uploads,'gone.jpg']});
  assert.deepEqual(await read(''), forward);
  assert.equal((await read('?versions=1')).recovery, newer.id);
});
