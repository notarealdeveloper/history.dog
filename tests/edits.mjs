import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import worker, {Suggestions} from '../worker.js';
import {DatabaseSync} from 'node:sqlite';
import {proposal, maxText, maxNote} from '../site/edit-request.js';

globalThis.fetch = async () => { throw Error('Network disabled in tests'); };

const catalog = JSON.parse(readFileSync(new URL('../site/edit-catalog.json', import.meta.url)));
const origin = 'https://history.dog';
const edit = {page:'wiki/petie', index:0, before:catalog['wiki/petie'].fields[0].text,
  after:'Petie, in his preferred hat.', note:'See the family album.'};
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

const endpoint = origin + '/api/edits';
const deadline = '2026-12-26T05:00:00Z';
const local = {country:'US', regionCode:'NC', city:'Waxhaw'};
const network = '192.0.2.101';

function fixture(t) {
  t.mock.timers.enable({apis:['Date'], now:Date.parse(deadline)-1000});
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {exec:(query, ...params) => db.prepare(query).all(...params)};
  const inbox = new Suggestions({storage:{sql}});
  const env = {
    ASSETS:{fetch:async url => url === origin + '/edit-catalog.json' ? Response.json(catalog) : new Response('Asset')},
    EDIT_LIMIT:{limit:async () => ({success:true})},
    EDIT_INBOX_KEY:'local-test', EDIT_NETWORKS:network,
    SUGGESTIONS:{getByName:() => ({fetch:(...args) => inbox.fetch(new Request(...args))})}
  };
  function send(data, {cf, ip, from=origin, query='', auth=false, headers={}}={}) {
    const request = new Request(endpoint + query, {
      method:data ? 'POST' : 'GET', body:JSON.stringify(data),
      headers:{Origin:from, 'Content-Type':'application/json',
        'User-Agent':'iPhone Version/17.2 Safari/604.1', ...(ip && {'CF-Connecting-IP':ip}),
        ...(auth && {Authorization:'Bearer local-test'}), ...headers}
    });
    Object.defineProperty(request, 'cf', {value:cf});
    return worker.fetch(request, env);
  }
  const read = async (query='?review') => (await send(undefined, {query, auth:true})).json();
  return {send, env, read};
}

test('A note alone is valid. Page, source and wording come from the published catalog', () => {
  const note = '@sample <b>hello</b>';
  const record = proposal(catalog, {...edit, after:edit.before, note, source:'other'});
  assert.equal(record.source, 'book/family.json');
  assert.equal(record.note, note);
  assert.equal(record.before, record.after);
});

test('Unrelated assets still work. An unconfigured inbox closes the form', async t => {
  const {env,send} = fixture(t);
  assert.equal(await (await worker.fetch(new Request(origin+'/wiki/'), env)).text(), 'Asset');
  delete env.EDIT_INBOX_KEY;
  assert.equal((await (await send()).json()).open, false);
  assert.equal((await send(edit)).status, 410);
  assert.equal((await send(undefined, {query:'?review'})).status, 403);
});

test('Reject invalid, stale, unchanged, cross-origin and rate-limited submissions', async t => {
  const {send,env,read} = fixture(t);
  for (const change of [{page:'unknown'}, {index:-1}, {before:'old copy'}, {after:edit.before,note:' '}, {after:' '},
                        {after:'x'.repeat(maxText + 1)}, {note:'x'.repeat(maxNote + 1)}]) {
    assert.equal((await send({...edit, ...change})).status, 400);
  }
  assert.equal((await send(edit, {from:'https://example.org'})).status, 403);
  env.EDIT_LIMIT.limit = async () => ({success:false});
  assert.equal((await send(edit)).status, 429);
  assert.deepEqual((await read()).items, []);
});

test('Public review requires both a local connection and public notice. Keep others private', async t => {
  const {send,read} = fixture(t);
  const accepted = [{cf:local}, {ip:network}, {cf:{country:'US',regionCode:'NC',postalCode:'28173'}}];
  const declined = [{}, {cf:{...local,regionCode:'SC'}}, {cf:{...local,city:'Elsewhere'}}];
  for (const connection of [...accepted, ...declined]) {
    const publicIssue = accepted.includes(connection);
    const state = await (await send(undefined, connection)).json();
    assert.deepEqual(state, {open:true, closesAt:deadline, publicIssue});
    const result = await send({...edit, publicIssue:true, device:'spoofed'}, connection);
    assert.equal(result.status, 201);
    assert.deepEqual(await result.json(), {saved:true, publicIssue});
  }
  await send({...edit, publicIssue:false}, {cf:local});
  const all = (await read()).items;
  assert.equal(all.length, 7);
  assert.equal((await read('?queue')).items.length, 3);
  for (const record of all) {
    assert.equal(record.device, record.publicIssue ? 'iPhone · Safari' : '');
    assert.ok(!JSON.stringify(record).includes(network));
  }
});

test('Only the private relay can acknowledge a pending public issue, including after close', async t => {
  const {send,read} = fixture(t);
  await send({...edit, publicIssue:true}, {cf:local});
  await send(edit);
  const [shared, privateNote] = (await read()).items;
  for (const query of ['?queue','?review']) {
    assert.equal((await send(undefined, {query})).status, 403);
    assert.equal((await send({id:shared.id, issue:42}, {query})).status, 403);
  }
  t.mock.timers.tick(1000);
  assert.equal((await (await send()).json()).open, false);
  assert.equal((await send(edit)).status, 410);
  const ack = (id, issue) => send({id, issue}, {query:'?review',auth:true});
  assert.equal((await ack(privateNote.id, 42)).status, 409);
  assert.equal((await ack(shared.id, 42)).status, 200);
  assert.equal((await ack(shared.id, 42)).status, 200);
  assert.equal((await ack(shared.id, 43)).status, 409);
  assert.deepEqual(await read('?queue'), {items:[], closed:true});
  assert.equal((await read()).items[0].issue, 42);
});
