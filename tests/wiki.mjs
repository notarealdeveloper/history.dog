import './captions.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import worker, {Encyclopedia} from '../worker.js';
import seed from '../build/wiki-seed.json' with {type:'json'};
import reviewedPublications from '../reviewed-publications.json' with {type:'json'};
import {jpeg} from './photo-fixture.mjs';

const origin = 'https://history.dog';
const exportPath = '/export.json';
const exportHeaders = {Authorization:'Bearer test-export'};

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = {databaseSize:0, exec:(query, ...args) => db.prepare(query).all(...args)};
  const storage = {sql, transactionSync(fn) {
    db.exec('BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }};
  let wiki;
  const env = {
    WIKI_EXPORT_KEY:'test-export',
    WIKI_LIMIT:{limit:async () => ({success:true})},
    WIKI:{getByName:() => ({fetch:(...args) => wiki.fetch(new Request(...args))})}
  };
  function deploy() {
    wiki = new Encyclopedia({storage}, env);
  }
  function request(path, data, headers={}) {
    return worker.fetch(new Request(origin + '/api/wiki' + path, {
      method:data ? 'POST' : 'GET', body:data && JSON.stringify(data),
      headers:{Origin:origin, 'Content-Type':'application/json', ...headers}
    }), env);
  }
  function upload(target = {}, body = jpeg, headers = {}) {
    return worker.fetch(new Request(origin + '/api/wiki/photos', {method:'POST', body,
      headers:{Origin:origin, 'Content-Type':'image/jpeg', 'X-Photo-Target':encodeURIComponent(JSON.stringify(target)), ...headers}}), env);
  }
  const read = async (path='', headers) => (await request(path, null, headers)).json();
  env.ASSETS = {fetch:async input => {
    const req = new Request(input), url = new URL(req.url);
    return new Response(null, {headers:{'X-Asset':url.pathname + url.search, 'X-Method':req.method}});
  }};
  deploy();
  const page = (path, method='GET') => worker.fetch(new Request(origin + '/wiki/' + path, {method}), env);
  return {read, request, page, env, deploy, upload, db, sql, publish:(...args) => wiki.publish(...args),
    angle:file => wiki.photoAngle(file)};
}

test('The public edition starts from all the generated articles and remains separate from suggestions', async t => {
  const {read, request} = fixture(t);
  assert.deepEqual((await read()).family, seed);
  assert.equal((await read()).versions, undefined);
  assert.deepEqual((await read('?versions=1')).versions, Object.fromEntries(Object.keys(seed).map(slug => [slug,1])));
  for (const [slug, article] of Object.entries(seed)) {
    const path = '/' + slug;
    assert.deepEqual(await read(path), {article, version:1, auth:false});
    assert.equal((await request(path, {version:1, article})).status, slug === 'unidentified' ? 405 : 400);
    assert.equal((await read(path + '/history')).items.length, 1);
  }
  assert.equal((await request('/unknown')).status, 404);
  assert.equal((await request('/petie/history', {})).status, 405);
});

const pasture = seed.unidentified.portrait[0] + '.webp';
const [foal] = Object.keys(seed.unidentified.captions);

test('JPEG URLs follow saved rotations while pinned links preserve the original and past views', async t => {
  const {request, upload, deploy, db} = fixture(t);
  const {file} = await (await upload()).json(), path = '/photos/' + file;
  const rotate = (version, angle) => request('/unidentified', {version, rotations:{[file]:angle}});
  assert.equal((await rotate(1, 90)).status, 201);
  deploy();
  const current = await request(path);
  assert.equal(current.status, 200);
  assert.equal(current.headers.get('Content-Type'), 'image/jpeg');
  assert.equal(current.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(current.headers.get('Cache-Control'), 'no-store');
  const bytes = new Uint8Array(await current.arrayBuffer());
  assert.equal(Number(current.headers.get('Content-Length')), bytes.length);
  const stored = () => db.prepare('SELECT data FROM photo_parts WHERE file=? AND part=0').get(file).data;
  assert.deepEqual(stored(), bytes);
  assert.equal(bytes[30], 6);
  assert.deepEqual(bytes.slice(38), jpeg.slice(2));
  assert.equal((await rotate(2, 270)).status, 201);
  assert.equal(new Uint8Array(await (await request(path)).arrayBuffer())[30], 8);
  const pinned = await request(path + '?angle=90');
  assert.match(pinned.headers.get('Cache-Control'), /immutable/);
  assert.deepEqual(new Uint8Array(await pinned.arrayBuffer()), bytes);
  assert.deepEqual(new Uint8Array(await (await request(path + '?angle=0')).arrayBuffer()), jpeg);
  assert.equal((await request(path + '?angle=45')).status, 400);
  assert.equal((await rotate(3, 0)).status, 201);
  assert.deepEqual(stored(), jpeg);
  assert.deepEqual(new Uint8Array(await (await request(path)).arrayBuffer()), jpeg);
});

test('A photograph from the album is served as its original WebP or a rotated SVG', async t => {
  const {env, request, read} = fixture(t);
  const file = 'petie-helen.webp', path = '/photos/' + file;
  const image = readFileSync(new URL('../site/plates/' + file, import.meta.url));
  env.ASSETS.fetch = async input => {
    const url = new URL(new Request(input).url);
    assert.equal(url.origin, origin);
    if (url.pathname === '/plates/' + file) return new Response(image, {headers:{'Content-Type':'image/webp'}});
    return new Response('Missing photograph', {headers:{'Content-Type':'text/html'}});
  };
  const draft = await read('/helen');
  draft.rotations = {[file]:180};
  assert.equal((await request('/helen', draft)).status, 201);
  const rotated = await request(path);
  assert.equal(rotated.status, 200);
  assert.equal(rotated.headers.get('Content-Type'), 'image/svg+xml');
  assert.equal(rotated.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(rotated.headers.get('Cache-Control'), 'no-store');
  assert.match(rotated.headers.get('Content-Security-Policy'), /default-src 'none'/);
  const svg = await rotated.text();
  assert.ok(svg.includes('rotate(180)'));
  assert.ok(svg.includes('data:image/webp;base64,' + image.toString('base64')));
  const original = await request(path + '?angle=0');
  assert.equal(original.headers.get('Content-Type'), 'image/webp');
  assert.deepEqual(Buffer.from(await original.arrayBuffer()), image);
  assert.equal((await request('/photos/missing.webp')).status, 404);
  assert.equal((await request(path + '?angle=invalid')).status, 400);
});

test('A caption and quarter turns save together, including the other sitter’s portrait and history', async t => {
  const {read, request, deploy, angle, publish} = fixture(t);
  const shared = 'petie-helen.webp', single = 'petie-held.webp';
  const draft = await read('/petie'), stale = await read('/helen');
  draft.article.captions[shared] = 'Petie with Helen.';
  draft.rotations = {[shared]:90, [single]:270};
  assert.equal((await request('/petie', draft)).status, 201);
  assert.equal(angle(shared), 90);
  assert.equal(angle('absent.webp'), 0);
  assert.equal((await request('/helen', {...stale, rotations:{[shared]:180}})).status, 409);
  deploy();
  const catalog = await read();
  assert.deepEqual(catalog.rotations, draft.rotations);
  assert.deepEqual(catalog.family.petie, {...draft.article, rotations:draft.rotations});
  assert.deepEqual(catalog.family.helen, {...seed.helen, rotations:{[shared]:90}});
  assert.equal((await read('/ron')).version, 1);
  for (const slug of ['petie','helen']) {
    const history = await read('/' + slug + '/history');
    assert.equal(history.items.length, 2);
    assert.deepEqual(history.items[0].article, catalog.family[slug]);
    assert.deepEqual(history.items[1].article, seed[slug]);
  }
  const next = {...seed.petie, role:'An updated caption.'};
  publish('petie', next);
  assert.deepEqual((await read('/petie')).article.rotations, draft.rotations);
  assert.equal((await request('/helen', {version:2, restore:1})).status, 201);
  assert.equal(angle(shared), 0);
  const petie = await read('/petie');
  assert.equal(petie.version, 4);
  assert.deepEqual(petie.article.rotations, {[single]:270});
  assert.equal(petie.article.captions[shared], draft.article.captions[shared]);
  assert.equal(petie.article.role, next.role);
  assert.equal((await request('/helen', {version:3, restore:2})).status, 201);
  assert.equal(angle(shared), 90);
  assert.deepEqual((await read('/petie')).article.rotations, draft.rotations);
  const history = await read('/helen/history');
  assert.equal(history.items[0].kind, 'restore');
  assert.equal(history.items[0].restored, 2);
  assert.deepEqual(history.items[1].article, seed.helen);
  assert.deepEqual(history.items[0].article, history.items[2].article);
});

test('An unassigned upload keeps its orientation through tagging, unlinking, later restores and backup', async t => {
  const {read, request, upload, deploy, angle} = fixture(t);
  const {file} = await (await upload()).json();
  const rotations = {[file]:180, [pasture]:90};
  assert.equal((await request('/unidentified', {version:1, rotations})).status, 201);
  deploy();
  assert.equal(angle(file), 180);
  assert.deepEqual((await read('/unidentified')).article, {...seed.unidentified, rotations});
  assert.deepEqual((await read('/horse-by-fence')).article.rotations, {[pasture]:90});
  assert.equal((await read('/horse-by-fence')).version, 2);
  const {slug} = await (await request('/identify', {files:[file,pasture], name:'Brandy', kind:'dog'})).json();
  const draft = await read('/' + slug);
  assert.deepEqual(draft.article.rotations, rotations);
  draft.rotations = {[file]:270};
  assert.equal((await request('/' + slug, draft)).status, 201);
  assert.equal((await request('/unidentified', {version:2, rotations})).status, 409);
  assert.equal((await request('/identify', {file, slug, remove:true})).status, 200);
  const current = await read('/' + slug);
  assert.deepEqual(current.article.rotations, {[pasture]:90});
  current.rotations = {[pasture]:0};
  assert.equal((await request('/' + slug, current)).status, 201);
  assert.equal((await read('/' + slug)).article.rotations, undefined);
  assert.equal((await request('/' + slug, {version:4, restore:1})).status, 201);
  assert.deepEqual((await read('/' + slug)).article.identified, [pasture]);
  assert.equal(angle(file), 270);
  assert.equal((await request('/identify', {file, slug:'ron'})).status, 201);
  deploy();
  const final = {[file]:270, [pasture]:90};
  assert.deepEqual((await read('/ron')).article.rotations, {[file]:270});
  assert.deepEqual((await read()).rotations, final);
  assert.deepEqual((await read(exportPath, exportHeaders)).rotations, final);
  assert.equal((await read(exportPath + '?after=1', exportHeaders)).rotations, undefined);
  assert.deepEqual((await read('/unidentified/history')).items[0].article.rotations, final);
  // A revision before the tag cannot reset the newly linked image.
  const ron = await read('/ron');
  ron.article.role = 'A different caption.';
  assert.equal((await request('/ron', ron)).status, 201);
  assert.equal((await request('/ron', {version:3, restore:1})).status, 201);
  assert.equal(angle(file), 270);
});

test('Only linked photographs and valid quarter turns are accepted, with no client-supplied snapshots', async t => {
  const {read, request, upload, deploy} = fixture(t);
  const {file} = await (await upload()).json();
  const draft = await read('/petie');
  const shared = 'petie-helen.webp';
  const before = await read(exportPath, exportHeaders);
  for (const rotations of [null, [], 90, {}, {[shared]:0}, {[file]:90}, {[pasture]:180}, {'petie.webp':270},
    {[shared]:90, 'other.webp':0}, {[shared]:'90'}, {[shared]:-90}, {[shared]:360}, {[shared]:45}])
    assert.equal((await request('/petie', {...draft, rotations})).status, 400);
  assert.equal((await request('/petie', {...draft, article:{...draft.article, rotations:{[shared]:90}}})).status, 400);
  assert.equal((await request('/petie', {version:1, restore:1, rotations:{[shared]:90}})).status, 400);
  assert.equal((await request('/unidentified', {version:1, rotations:{[shared]:90}})).status, 400);
  assert.equal((await request('/unidentified', {version:1, article:seed.unidentified, rotations:{[file]:90}})).status, 405);
  deploy();
  assert.deepEqual(await read(exportPath, exportHeaders), before);
});

test('Storage failure on another sitter rolls back angles, names, and every revision', async t => {
  const {read, request, db, deploy, angle} = fixture(t);
  const draft = await read('/ron'), before = await read(), snapshot = await read(exportPath, exportHeaders);
  const [file, other] = Object.keys(draft.article.captions);
  draft.article.name = 'Family sitter';
  draft.rotations = {[file]:90, [other]:180};
  db.exec("CREATE TRIGGER abort_save BEFORE INSERT ON revisions WHEN NEW.slug='caroline' BEGIN SELECT RAISE(ABORT,'storage unavailable'); END");
  assert.equal((await request('/ron', draft)).status, 503);
  assert.equal(angle(file), 0);
  assert.deepEqual(await read(), before);
  db.exec('DROP TRIGGER abort_save');
  deploy();
  assert.deepEqual(await read(exportPath, exportHeaders), snapshot);
  assert.equal((await request('/ron', draft)).status, 201);
  assert.equal((await read('/caroline')).version, 2);
  assert.deepEqual((await read('/caroline')).article.rotations, draft.rotations);
});

test('One identification adds a mixed selection to an existing article exactly once', async t => {
  const {request, upload, read, deploy, env} = fixture(t);
  const {file} = await (await upload({slug:'petie'})).json();
  const other = await (await upload()).json();
  const before = await read('/petie');
  let units = 0;
  env.WIKI_LIMIT.limit = async () => ({success:++units <= 2});
  const input = {files:[pasture,file,pasture,foal,other.file], slug:'petie'};
  const saved = await request('/identify', input);
  assert.equal(saved.status, 201);
  assert.equal(units, 1);
  const result = {slug:'petie', path:'petie', name:before.article.name, created:false, files:[pasture,file,foal,other.file]};
  assert.deepEqual(await saved.json(), result);
  deploy();
  const retry = await request('/identify', input);
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), result);
  assert.equal((await request('/identify', {files:[pasture,foal], slug:'bucky'})).status, 429);
  const {items, version} = await read('/petie/history');
  assert.equal(version, before.version + 1);
  assert.equal(items[0].kind, 'identify');
  assert.deepEqual(items[0].article, {...before.article, identified:[file,pasture,foal,other.file]});
  const {identifications} = await read();
  for (const id of result.files) assert.deepEqual(identifications[id], ['petie']);
});

test('A batch creates one named article with its first solo portrait, public path and complete history', async t => {
  const markedPlate = 'helen-hats.webp';
  const {request, read, upload, deploy} = fixture(t);
  for (const kind of ['human','dog','animal',undefined]) {
    const {file} = await (await upload()).json();
    const name = 'Hazel ' + (kind || 'default');
    const files = [markedPlate,file,pasture];
    const saved = await request('/identify', {files, name, kind});
    assert.equal(saved.status, 201);
    const {slug, path, ...rest} = await saved.json();
    assert.deepEqual(rest, {name, created:true, files});
    deploy();
    const {family, paths} = await read();
    assert.equal(path, paths[slug]);
    assert.equal(family[slug].kind, kind || 'animal');
    assert.deepEqual(family[slug].identified, files);
    assert.deepEqual(family[slug].portrait, [file.slice(0,-4),0,0,1]);
    assert.equal(family[slug].lead, '');
    const {items} = await read('/' + slug + '/history');
    assert.equal(items.length, 1);
    assert.deepEqual(items[0].article, family[slug]);
    assert.equal((await request('/identify', {files, name:name.toUpperCase()})).status, 409);
  }
});

test('Malformed batches and a full photograph reject the entire selection', async t => {
  const {request, upload, read, deploy} = fixture(t);
  const targets = Array.from({length:24}, (_, i) => ({name:'Sitter ' + i}));
  const {file} = await (await upload({targets})).json();
  const before = await read(), snapshot = await read(exportPath, exportHeaders);
  const files = [pasture,foal];
  for (const invalid of [null, [], 'string', [file,null], [foal,'petie.webp'], [foal,'upload-missing.jpg'],
                        Array(501).fill(foal)]) {
    assert.equal((await request('/identify', {files:invalid, name:'Tulip'})).status, 400);
  }
  for (const invalid of [{file:foal, slug:'ron'}, {name:'Tulip',slug:'ron'}, {name:'Tulip',kind:'fish'},
                        {slug:'ron',kind:'dog'}, {slug:'missing'}, {slug:'unidentified'}, {name:' '},
                        {name:'x'.repeat(161)}, {slug:'helen',remove:true}, {}])
    assert.equal((await request('/identify', {files, ...invalid})).status, 400);
  for (const target of [{name:'Tulip'}, {slug:'ron'}])
    assert.equal((await request('/identify', {files:[foal,file], ...target})).status, 409);
  deploy();
  assert.deepEqual(await read(), before);
  assert.deepEqual(await read(exportPath, exportHeaders), snapshot);
});

test('500 uploaded filenames fit a single request while the article and body limits remain enforced', async t => {
  const {request, read, upload, deploy} = fixture(t);
  const files = [];
  for (let i = 0; i < 500; i++) files.push((await (await upload()).json()).file);
  const draft = await read('/petie');
  for (const key of ['First','Second']) {
    draft.article.sections[key] = 'a'.repeat(12000);
    draft.article.references[key] = [];
  }
  assert.equal((await request('/petie', draft)).status, 201);
  const before = await read('/petie');
  assert.equal((await request('/identify', {slug:'petie', files})).status, 400);
  assert.deepEqual(await read('/petie'), before);
  assert.equal((await request('/identify', {slug:'helen', files:['x'.repeat(65536)]})).status, 400);
  const saved = await request('/identify', {slug:'helen', files});
  assert.equal(saved.status, 201);
  assert.deepEqual((await saved.json()).files, files);
  deploy();
  const {article, version} = await read('/helen');
  assert.equal(version, 2);
  assert.deepEqual(article.identified, files);
  // A derived snapshot for hundreds of rotations must not block the next
  // caption edit or unlink. The editor sends only angles that have changed.
  const rotations = Object.fromEntries(files.map(file => [file, 90]));
  assert.equal((await request('/helen', {version, article, rotations})).status, 201);
  deploy();
  const latest = await read('/helen');
  assert.deepEqual(latest.article.rotations, rotations);
  delete latest.article.rotations;
  latest.article.role = 'A group portrait.';
  assert.equal((await request('/helen', latest)).status, 201);
  assert.equal((await request('/identify', {slug:'helen', file:files[0], remove:true})).status, 200);
  assert.equal(Object.keys((await read('/helen')).article.rotations).length, 499);
  assert.deepEqual((await read()).rotations, rotations);
});

test('A photograph accepts multiple subjects. One concurrent identification wins and survives a new edition', async t => {
  const {read, request, deploy, publish} = fixture(t);
  const add = slug => request('/identify', {file:pasture, slug});
  const stale = await read('/petie');
  const results = await Promise.all([add('petie'), add('petie')]);
  assert.deepEqual(results.map(r => r.status).sort(), [201,409]);
  assert.equal((await add('helen')).status, 201);
  assert.equal((await add('bucky')).status, 201);
  deploy();
  const {family, identifications} = await read();
  assert.deepEqual(identifications[pasture].sort(), ['bucky','helen','petie']);
  assert.deepEqual(family.petie, {...seed.petie, identified:[pasture]});
  assert.equal((await request('/petie', stale)).status, 409);
  publish('helen', {...seed.helen, lead:'Updated notice.'});
  const draft = await read('/helen');
  assert.deepEqual(draft.article.identified, [pasture]);
  draft.article.identified = [foal];
  draft.article.role = 'New portrait caption.';
  assert.equal((await request('/helen', draft)).status, 201);
  assert.deepEqual((await read('/helen')).article.identified, [pasture]);
  const unlink = {file:pasture, slug:'helen', remove:true};
  assert.equal((await request('/identify', unlink)).status, 200);
  assert.equal((await request('/identify', unlink)).status, 409);
  assert.deepEqual((await read()).identifications[pasture].sort(), ['bucky','petie']);
  const {article} = await read('/helen');
  assert.equal(article.role, draft.article.role);
  assert.equal(article.lead, 'Updated notice.');
  assert.deepEqual(article.portrait, seed.helen.portrait);
});

test('New entries can be edited and restored without reviving unlinked portraits', async t => {
  const {read, request, deploy, upload} = fixture(t);
  const first = 'puppy-locket.webp';
  const {file:second} = await (await upload()).json();
  const response = await request('/identify', {file:first, name:'  Velvet  Star  '});
  assert.equal(response.status, 201);
  const {slug, name, created} = await response.json();
  assert.match(slug, /^entry-[a-z-]+$/);
  assert.equal(name, 'Velvet Star');
  assert.equal(created, true);
  const path = '/' + slug;
  const draft = await read(path);
  assert.deepEqual(draft.article, {kind:'animal', name, role:'[[Name]]', facts:{}, sections:{}, references:{lead:[]},
    portrait:['puppy-locket',0,0,1], identified:[first], lead:''});
  draft.article.lead = 'Velvet grew up on a farm.';
  assert.equal((await request(path, draft)).status, 201);
  assert.equal((await request('/identify', {file:second, slug})).status, 201);
  assert.equal((await request('/identify', {file:first, slug, remove:true})).status, 200);
  deploy();
  const live = await read(path);
  assert.deepEqual(live.article.portrait, [second.slice(0,-4),0,0,1]);
  assert.equal(live.article.lead, draft.article.lead);
  assert.equal((await request('/identify', {file:second, slug, remove:true})).status, 200);
  assert.equal((await request(path, {version:live.version + 1, restore:1})).status, 201);
  const catalog = await read();
  assert.deepEqual(catalog.identifications, {});
  assert.equal(catalog.family[slug].portrait, undefined);
  assert.equal(catalog.family[slug].identified, undefined);
  const {items} = await read(path + '/history');
  assert.deepEqual(items.map(x => x.kind), ['restore','unlink','unlink','identify','edit','identify']);
  assert.equal(items[0].article.lead, items.at(-1).article.lead);
  assert.equal((await request('/identify', {file:first, slug})).status, 201);
  assert.deepEqual((await read(path)).article.portrait, items.at(-1).article.portrait);
});

test('Print approval preserves an existing reader URL, subsequent edits and revision history', async t => {
  const {read, request, deploy} = fixture(t);
  const {slug} = await (await request('/identify', {file:foal, name:'Valley'})).json();
  const draft = await read('/'+slug);
  const approved = structuredClone(draft.article);
  delete approved.identified;
  draft.article.lead = 'A correction after approval.';
  assert.equal((await request('/'+slug, draft)).status, 201);
  seed[slug] = approved;
  try {
    deploy();
    deploy();
    const publicHead = await read('/'+slug);
    assert.equal(publicHead.version, 3);
    assert.equal(publicHead.article.lead, draft.article.lead);
    assert.deepEqual(publicHead.article.identified, [foal]);
    assert.deepEqual((await read('/'+slug+'/history')).items.map(v=>v.kind), ['repository','edit','identify']);
    const exported = await read(exportPath,exportHeaders);
    assert.equal(exported.slugs.filter(x=>x===slug).length, 1);
  } finally {
    delete seed[slug];
  }
});

test('Names resolve to existing subjects, and colliding slugs and exports remain distinct', async t => {
  const {read, request} = fixture(t);
  const create = name => request('/identify', {file:foal, name});
  const original = await read(exportPath, exportHeaders);
  for (const name of ['petie', seed.petie.name.toUpperCase()]) {
    const response = await create(name);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).slug, 'petie');
  }
  const {slug} = await (await create('Fern Two')).json();
  const duplicate = await create(' fern   TWO ');
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).slug, slug);
  const other = await (await create('Fern-Two')).json();
  assert.match(other.slug, /^entry-[a-z-]+$/);
  assert.notEqual(other.slug, slug);
  const draft = await read('/' + slug);
  draft.article.name = other.name;
  assert.equal((await request('/' + slug, draft)).status, 409);
  const pinned = await read(exportPath + '?through=' + original.through, exportHeaders);
  assert.deepEqual(pinned.slugs, original.slugs);
  const exported = await read(exportPath + '?after=' + original.through, exportHeaders);
  assert.deepEqual(exported.slugs.slice(-2), [slug, other.slug]);
  assert.deepEqual(exported.items.map(x => x.article.identified), [[foal],[foal]]);
});

test('Only designated photographs can be identified through the guarded write route', async t => {
  const {env, read, request, deploy} = fixture(t);
  const before = await read();
  const valid = {slug:'petie', file:pasture};
  for (const data of [{file:'petie.webp'}, {file:'../' + foal}, {slug:'missing'}, {slug:'unidentified'},
      {slug:[]}, {name:'Second subject'}, {remove:'true'}])
    assert.equal((await request('/identify', {...valid, ...data})).status, 400);
  for (const name of ['', '  ', 'x'.repeat(161), 'Two\nlines', 'https://example.com', null])
    assert.equal((await request('/identify', {file:foal, name})).status, 400);
  assert.equal((await request('/identify', null)).status, 405);
  assert.equal((await request('/identify', valid, {Origin:'https://example.com'})).status, 403);
  assert.equal((await request('/identify', valid, {'Content-Type':'text/plain'})).status, 415);
  env.WIKI_AUTH_ENABLED = 'true';
  deploy();
  assert.equal((await request('/identify', valid)).status, 401);
  env.WIKI_LIMIT.limit = async () => ({success:false});
  assert.equal((await request('/identify', valid)).status, 429);
  assert.deepEqual(await read(), before);
  assert.deepEqual(Object.keys(before.paths), Object.keys(seed));
});

test('One photo save updates names, spots, caption and rotation once per page, preserving unrelated edits', async t => {
  const {read, request, deploy} = fixture(t);
  const file = 'petie-helen.webp', caption = 'Petie and [[Human #1]].';
  const draft = await read('/petie');
  draft.article.lead = 'A more recent introduction.';
  assert.equal((await request('/petie', draft)).status, 201);
  const edit = {text:{slug:'petie',from:seed.petie.captions[file],to:caption}, rotation:{from:0,to:90},
    add:[{slug:'ron'}, {name:'Bingo',kind:'dog'}]};
  const points = [{x:.6,y:.5,slug:'helen'}, {x:.8,y:.5,slug:'ron'}, {x:.2,y:.3,kind:'animal'}];
  const save = () => request('/identify', {file, version:1, points, edit});
  assert.equal((await save()).status, 201);
  assert.equal((await save()).status, 409);
  deploy();
  const catalog = await read();
  assert.equal(catalog.family.petie.lead, draft.article.lead);
  assert.equal(catalog.family.petie.captions[file], caption);
  assert.equal(catalog.family.helen.role, seed.helen.role);
  assert.deepEqual(catalog.identifications[file], ['ron', 'entry-bingo']);
  assert.equal(catalog.family['entry-bingo'].kind, 'dog');
  assert.deepEqual(catalog.spots[file], {version:2,points});
  for (const [slug, version] of Object.entries({petie:3,helen:2,ron:2,'entry-bingo':1})) {
    assert.equal((await read('/' + slug)).version, version);
    assert.deepEqual(catalog.family[slug].rotations, {[file]:90});
  }
  const remaining = points.filter(p => p.slug !== 'ron');
  assert.equal((await request('/identify', {file,version:2,points:remaining,
    edit:{remove:['ron'],add:[{slug:'bucky'}],rotation:{from:90,to:0}}})).status, 201);
  const revised = await read();
  assert.deepEqual(revised.identifications[file], ['bucky','entry-bingo']);
  assert.deepEqual(revised.spots[file], {version:3,points:remaining});
  assert.deepEqual(revised.rotations, {});
  assert.equal(revised.family.ron.rotations, undefined);
  assert.equal((await read('/ron/history')).items[0].kind, 'unlink');
});

test('Shared captions survive older spot and unlink requests, cold starts and snapshot exports', async t => {
  const {read, request, deploy, upload, db} = fixture(t);
  const {spotsThrough} = await read(exportPath, exportHeaders);
  const {file,slug} = await (await upload({name:'Dolly'})).json();
  const points = [{slug,x:.6,y:.7}];
  // A legacy database has spots, but no caption column.
  db.exec('ALTER TABLE spot_revisions DROP COLUMN caption');
  db.prepare('INSERT INTO spot_revisions(file,version,created,points) VALUES(?,1,?,?)')
    .run(file, new Date().toISOString(), JSON.stringify(points));
  deploy();
  assert.deepEqual((await read()).spots[file], {version:1,points});
  const save = (version, text) => request('/identify', {file, version, points, edit:{text}});
  const caption = 'Behind the red barn.';
  assert.equal((await save(1, {slug:'unidentified',from:'',to:caption})).status, 201);
  assert.equal((await save(2, {slug,from:'[[Name]]',to:'Dolly on the farm.'})).status, 201);
  const moved = [{...points[0],y:.55}];
  assert.equal((await request('/identify', {file,version:3,points:moved})).status, 201);
  assert.equal((await request('/identify', {file,slug,remove:true})).status, 200);
  deploy();
  assert.equal((await read('/' + slug)).article.role, 'Dolly on the farm.');
  assert.deepEqual((await read()).spots[file], {version:5,points:[],caption});
  const {items} = await read(exportPath + '?spots=1&after=' + spotsThrough, exportHeaders);
  assert.deepEqual(items.map(row => row.caption), [null,caption,caption,caption,caption]);
  assert.equal((await request('/identify', {file,version:5,points:[],
    edit:{text:{slug:'unidentified',from:caption,to:''}}})).status, 201);
  assert.deepEqual((await read()).spots[file], {version:6,points:[],caption:''});
});

test('Photo captions store labeled web links without allowing bare URLs or changing spots', async t => {
  const {request, upload, read} = fixture(t);
  const {file} = await (await upload()).json();
  const points = [{x:.2,y:.3,kind:'human'}, {x:.7,y:.4,kind:'human'}];
  const save = (version, from, to) => request('/identify', {file, version, points,
    edit:{text:{slug:'unidentified', from, to}}});
  const caption = 'Source [here](https://example.org/watch?v=1&t=2) and [https://example.org/2 here].';
  assert.equal((await save(0, '', caption)).status, 201);
  for (const invalid of ['https://example.org', '[here](https://)', caption + ' https://example.org', caption.repeat(7)])
    assert.equal((await save(1, caption, invalid)).status, 400);
  assert.deepEqual((await read()).spots[file], {version:1, points, caption});
});

test('A stale caption, stale rotation, invalid link or database error saves no part of a photo draft', async t => {
  const {request, read, upload, db, angle} = fixture(t);
  const {file,slug} = await (await upload({name:'Rover'})).json();
  const edit = {add:[{name:'Bingo',kind:'dog'}], rotation:{from:0,to:90}, text:{slug,from:'[[Name]]',to:'Rover at home.'}};
  const save = change => request('/identify', {file, version:0, points:[{x:.4,y:.2,slug:'ron'}], edit:{...edit, ...change}});
  const before = await read();
  for (const change of [{text:{...edit.text,from:'Stale'}}, {rotation:{from:180,to:90}}, {add:[{slug}]}])
    assert.equal((await save(change)).status, 409);
  for (const change of [{text:{...edit.text,slug:'petie'}}, {text:{...edit.text,to:'www.example.org'}},
    {text:{...edit.text,to:''}}, {text:{...edit.text,to:'x'.repeat(501)}}, {rotation:{from:0,to:45}},
    {rotation:null}, {remove:[slug]}, {add:[null]}, {add:[{name:'Bingo'}]}, {add:[{slug:'ron',kind:'dog'}]},
    {add:[{name:'Bingo',kind:'plant'}]}, {remove:[slug,slug]}, {remove:'ron'}, {files:[file]}])
    assert.equal((await save(change)).status, 400, JSON.stringify(change));
  assert.equal((await request('/identify',{file:'petie-helen.webp',version:1,points:[],
    edit:{remove:['helen']}})).status, 400);
  assert.deepEqual(await read(), before);
  db.exec("CREATE TRIGGER no_spots BEFORE INSERT ON spot_revisions BEGIN SELECT RAISE(ABORT,'full'); END");
  assert.equal((await save({})).status, 503);
  assert.deepEqual(await read(), before);
  assert.equal(angle(file), 0);
  assert.deepEqual(new Uint8Array(await (await request('/photos/' + file)).arrayBuffer()), jpeg);
  db.exec('DROP TRIGGER no_spots');
  assert.equal((await save({})).status, 201);
  assert.equal((await read()).paths['entry-bingo'], 'bingo');
  assert.equal(angle(file), 90);
  assert.equal(new Uint8Array(await (await request('/photos/' + file)).arrayBuffer())[30], 6);
});

test('Multiple unknown sitters share one photo without new pages. Locations persist per file and reject stale edits', async t => {
  const {read, request, upload, deploy} = fixture(t);
  assert.equal((await upload({targets:[{name:'Unidentified Humans',kind:'human'}]})).status, 400);
  const {file, subjects:[album]} = await (await upload({targets:[{name:'Alice Gray',kind:'human'}]})).json();
  const {file:other} = await (await upload({slug:album.slug})).json();
  const save = (version, points) => request('/identify', {file, version, points});
  const before = await read();
  assert.deepEqual(before.family[album.slug].portrait, [file.slice(0,-4),0,0,1]);
  const points = [{kind:'human',x:0,y:0}, {kind:'human',x:.47,y:.24}, {kind:'human',x:1,y:1},
    {kind:'dog',x:.34,y:.54}, {kind:'animal',x:.21,y:.91}];
  const results = await Promise.all([save(0, points), save(0, points)]);
  assert.deepEqual(results.map(r => r.status).sort(), [201,409]);
  assert.deepEqual(await results.find(r => r.ok).json(), {file,version:1,points});
  deploy();
  const after = await read();
  const fallback = {...before.family[album.slug], portrait:[other.slice(0,-4),0,0,1]};
  assert.deepEqual(after, {...before, family:{...before.family, [album.slug]:fallback},
    groups:{...before.groups, [file]:{section:'otherDogs', complete:false}},
    photoSections:{...before.photoSections, [file]:'otherDogs'},
    spots:{...before.spots, [file]:{version:1,points}}});
  assert.equal((await save(1, points)).status, 200);
  assert.equal((await save(1, [])).status, 201);
  assert.equal((await save(0, points)).status, 409);
  assert.equal((await save(1, points)).status, 409);
  assert.deepEqual(await read(), {...before, spots:{...before.spots, [file]:{version:2,points:[]}}});
  assert.equal((await request('/identify', {file:other, version:0, points:[points[0]]})).status, 201);
  assert.deepEqual((await read()).family, before.family);
});

test('Named spots share article links, follow renames, preserve unmarked links and disappear on explicit unlink', async t => {
  const {read, request, upload, deploy} = fixture(t);
  const {file} = await (await upload({targets:[{slug:'petie'},{slug:'yogi'}]})).json();
  const save = (version, points) => request('/identify', {file, version, points});
  const dog = {x:.22,y:.6,slug:'petie'}, human = {x:.7,y:.2,slug:'helen'};
  const unknown = {x:.3,y:.5,kind:'animal'};
  const result = await save(0, [dog, human, {...unknown,name:'Velvet'}, {x:.2,y:.25,kind:'human',name:'Martha'}]);
  assert.equal(result.status, 201);
  const {points} = await result.json();
  const [,,velvet,martha] = points;
  assert.deepEqual(points, [dog, human, {x:.3,y:.5,slug:velvet.slug}, {x:.2,y:.25,slug:martha.slug}]);
  const catalog = await read();
  assert.deepEqual(catalog.identifications[file].sort(), ['petie','helen','yogi',velvet.slug,martha.slug].sort());
  assert.equal(catalog.family[velvet.slug].kind, 'animal');
  assert.equal(catalog.family[martha.slug].kind, 'human');
  assert.equal((await read('/petie')).version, 2);
  assert.equal((await read('/helen')).version, 2);
  const draft = await read('/helen');
  draft.article.name = 'Margaret';
  assert.ok((await request('/helen', draft)).ok);
  deploy();
  assert.deepEqual((await read()).spots[file], {version:1,points});
  const moved = {...human,x:.74};
  assert.ok((await save(1, [moved, unknown])).ok);
  assert.deepEqual((await read()).identifications[file].sort(), catalog.identifications[file]);
  assert.equal((await request('/identify', {file, slug:'helen',remove:true})).status, 200);
  assert.deepEqual((await read()).spots[file], {version:3,points:[unknown]});
  assert.equal((await save(2, [human])).status, 409);
  assert.ok((await request('/identify', {file, slug:'helen'})).ok);
  assert.deepEqual((await read()).spots[file], {version:3,points:[unknown]});
  assert.ok((await request('/identify', {file, slug:'yogi',remove:true})).ok);
  assert.equal((await save(3, [{x:.2,y:.4,slug:'yogi'}])).status, 409);
  assert.ok(!(await read()).identifications[file].includes('yogi'));
});

test('A bulk tag keeps individual spot coordinates through rotations and removes only the unlinked marker', async t => {
  const markedPlate = 'helen-hats.webp';
  const {read, request, upload, deploy} = fixture(t);
  const files = [(await (await upload()).json()).file, markedPlate];
  const [file] = files;
  const {spotsThrough} = await read(exportPath, exportHeaders);
  const {slug} = await (await request('/identify', {files, name:'Unidentified Dog #2', kind:'dog'})).json();
  const dog = {x:.27,y:.54,slug}, human = {x:.63,y:.83,kind:'human'};
  for (const [id, version] of [[file,0], [markedPlate,1]])
    assert.equal((await request('/identify', {file:id,version,points:[dog,human]})).status, 201);
  const before = await read();
  const draft = await read('/' + slug);
  assert.equal(draft.version, 1);
  assert.equal(draft.article.portrait, undefined);
  draft.rotations = {[file]:90, [markedPlate]:270};
  assert.equal((await request('/' + slug, draft)).status, 201);
  deploy();
  const after = await read();
  assert.deepEqual(after.spots, before.spots);
  assert.deepEqual(after.rotations, draft.rotations);
  const snapshot = await read(exportPath, exportHeaders);
  assert.deepEqual(snapshot.rotations, draft.rotations);
  assert.equal(snapshot.spotsThrough, spotsThrough + 2);
  assert.equal((await request('/identify', {files,slug})).status, 200);
  assert.equal((await request('/identify', {file,slug,remove:true})).status, 200);
  const unlinked = await read();
  assert.deepEqual(unlinked.rotations, draft.rotations);
  assert.deepEqual(unlinked.spots[file], {version:2,points:[human]});
  assert.deepEqual(unlinked.spots[markedPlate], before.spots[markedPlate]);
  assert.deepEqual(unlinked.family[slug].identified, [markedPlate]);
});

test('Original snapshot and Personal Life sitters are not linked twice when marked', async t => {
  const {read, request} = fixture(t);
  const file = 'petie-helen.webp';
  const points = [{slug:'petie',x:.22,y:.7},{slug:'helen',x:.54,y:.3},{slug:'yogi',x:.7,y:.7}];
  assert.equal((await request('/identify', {file,version:1,points})).status, 201);
  const catalog = await read();
  assert.deepEqual(catalog.spots[file], {version:2,points});
  assert.deepEqual(catalog.identifications, {[file]:['yogi']});
  assert.deepEqual(catalog.family.yogi.identified, [file]);
  assert.equal((await read('/petie')).version, 1);
  assert.equal((await read('/helen')).version, 1);
});

test('Invalid or overly numerous spots, name collisions and failed storage roll back every link and page', async t => {
  const {read, request, db, upload} = fixture(t);
  const {file} = await (await upload()).json();
  const save = (points, extra={}, headers) => request('/identify', {file, version:0, points, ...extra}, headers);
  const before = await read();
  const dog = {x:.5,y:.7,name:'Acorn',kind:'dog'}, named = {x:.1,y:.3,slug:'petie'};
  for (const bad of [null, [], {}, {x:.2,y:.5}, {...dog,x:'0'}, {...dog,y:-1}, {...dog,x:1.01},
    {...named,slug:'unidentified'}, {...named,slug:'bogus'}, {...named,kind:'human'},
    {...dog,name:' '}, {...dog,kind:'other'}, {...dog,slug:'helen'}, {...named,remove:true}, named]) {
    assert.equal((await save([dog,named,bad])).status, 400);
  }
  for (const extra of [{file:'../'+file},{version:-1},{version:null},{version:'0'},{slug:'helen'},{points:null}])
    assert.equal((await save([dog],extra)).status, 400);
  assert.equal((await save(Array(25).fill(dog))).status, 400);
  assert.equal((await save([named, dog, dog])).status, 409);
  assert.equal((await save([dog],{}, {Origin:'https://example.com'})).status, 403);
  db.exec("CREATE TRIGGER no_spots BEFORE INSERT ON spot_revisions BEGIN SELECT RAISE(ABORT,'storage unavailable'); END");
  assert.equal((await save([dog,named])).status, 503);
  assert.deepEqual(await read(), before);
  db.exec('DROP TRIGGER no_spots');
  const {points} = await (await save([dog,named])).json();
  assert.equal(points[0].slug, 'entry-acorn');
  assert.equal((await read()).paths['entry-acorn'], 'acorn');
});

test('The subject cap counts existing links, and a full batch of Unicode spot names fits in one request', async t => {
  const {read, request, upload} = fixture(t);
  const {file} = await (await upload()).json();
  const points = Array.from({length:24}, (_, i) => ({x:i/24, y:.5, kind:'human',
    name:'馬'.repeat(159) + String.fromCharCode(0x4e01 + i)}));
  const save = (version, points) => request('/identify', {file, version, points});
  assert.equal((await save(0, points)).status, 201);
  const remove = (await read()).spots[file].points.at(-1).slug;
  assert.ok((await request('/identify', {file,slug:remove,remove:true})).ok);
  const before = await read();
  const last = {x:.7,y:.8,slug:remove};
  assert.equal((await save(2, [last,{x:.8,y:.7,slug:'petie'}])).status, 409);
  assert.deepEqual(await read(), before);
  assert.equal((await save(2, [...before.spots[file].points,last])).status, 201);
  assert.equal((await read()).identifications[file].length, 24);
});

test('Public spot history pages cover only current plates and visible uploads', async t => {
  const groupPlate = 'helen-hats.webp';
  const {read, request, upload, db, deploy} = fixture(t);
  assert.equal((await read()).spotHistory, undefined);
  assert.equal((await read('?versions=1')).spotHistory, true);
  const {file} = await (await upload()).json();
  const path = '/photos/' + file + '/history';
  assert.deepEqual(await read(path), {version:0,items:[],next:null});
  const points = [{kind:'human',x:.2,y:.3}];
  assert.equal((await request('/identify', {file,version:0,points,
    edit:{text:{slug:'unidentified',from:'',to:'Family picnic.'}}})).status, 201);
  assert.equal((await request('/identify', {file,version:1,points:[],
    edit:{text:{slug:'unidentified',from:'Family picnic.',to:''}}})).status, 201);
  const {items} = await read(path);
  assert.deepEqual(items.map(({created,...entry}) => entry), [
    {version:2,points:[],caption:''}, {version:1,points,caption:'Family picnic.'}
  ]);
  assert.ok(items.every(row => Number.isFinite(Date.parse(row.created))));
  assert.equal((await request(path, {})).status, 405);
  assert.equal((await request(path + '?before=0')).status, 400);
  assert.equal((await request(path + '?before=abc')).status, 400);
  const plate = '/photos/' + groupPlate + '/history';
  for (let version=1; version<=21; version++)
    assert.equal((await request('/identify', {file:groupPlate,version,points:[{x:version/100,y:.5,kind:'dog'}]})).status, 201);
  const first = await read(plate), last = await read(plate + '?before=' + first.next);
  assert.equal(first.items.length, 20);
  assert.deepEqual([...first.items,...last.items].map(i => i.version), Array.from({length:22}, (_,i) => 22-i));
  assert.equal(last.next, null);

  // The database keeps the originals after a recovery or a plate's retirement.
  db.exec('CREATE TABLE recoveries (id TEXT PRIMARY KEY, hidden TEXT NOT NULL)');
  db.prepare('INSERT INTO recoveries VALUES (?,?)').run('prior', JSON.stringify([file]));
  db.prepare('INSERT INTO spot_revisions(file,version,created,points,caption) VALUES(?,1,?,?,?)')
    .run('retired.webp', new Date().toISOString(), '[]', 'Former plate');
  deploy();
  assert.equal((await request(path)).status, 404);
  assert.equal((await request('/photos/retired.webp/history')).status, 404);
  const index = await read('?versions=1');
  assert.equal(index.spots[file], undefined);
  assert.equal(index.spots['retired.webp'], undefined);
  assert.equal(index.spots[groupPlate].version, 22);
});

test('The private export pins the spot log at the same instant as the articles and photos', async t => {
  const groupPlate = 'helen-hats.webp';
  const {read, request} = fixture(t);
  const {spotsThrough:baseline} = await read(exportPath, exportHeaders);
  const save = version => request('/identify', {file:groupPlate,version,points:[{x:version/100,y:.5,kind:'dog'}]});
  for (let i=1; i<=21; i++) assert.equal((await save(i)).status, 201);
  const {spotsThrough} = await read(exportPath, exportHeaders);
  assert.equal(spotsThrough, baseline + 21);
  assert.equal((await save(22)).status, 201);
  const path = exportPath + '?spots=1&through=' + spotsThrough;
  assert.equal((await request(path)).status, 403);
  const {items} = await read(path + '&after=' + baseline, exportHeaders);
  assert.equal(items.length, 20);
  const last = await read(path + '&after=' + items.at(-1).id, exportHeaders);
  assert.equal(last.items.length, 1);
  assert.equal(last.items[0].file, groupPlate);
  assert.equal(last.items[0].version, 22);
  assert.deepEqual(last.items[0].points, [{x:.21,y:.5,kind:'dog'}]);
});

test('Upload a photograph anonymously, link a second one, and create a new article with a third', async t => {
  const {read, request, upload, deploy} = fixture(t);
  const withMetadata = Uint8Array.of(255, 216, 255, 225, 0, 6, 1, 2, 3, 4, 255, 254, 0, 4, 5, 6, ...jpeg.slice(2));
  const first = await upload({}, withMetadata);
  assert.equal(first.status, 201);
  const blank = await first.json();
  assert.deepEqual(blank, {file:blank.file, slug:null, name:null, created:false});
  const second = await upload({slug:'helen'});
  assert.equal(second.status, 201);
  const linked = await second.json();
  assert.deepEqual(linked, {file:linked.file, slug:'helen', path:'unidentified-human-1', name:seed.helen.name, created:false});
  const third = await upload({name:'Chloë'});
  assert.equal(third.status, 201);
  const added = await third.json();
  assert.equal(added.created, true);
  assert.equal(added.name, 'Chloë');
  assert.equal(added.path, 'chloe');
  assert.match(added.slug, /^entry-[a-z-]+$/);
  deploy();
  const {family, identifications, uploads} = await read();
  assert.deepEqual(uploads, [added.file, linked.file, blank.file]);
  assert.deepEqual(identifications, {[linked.file]:['helen'], [added.file]:[added.slug]});
  assert.deepEqual(family[added.slug].portrait, [added.file.slice(0, -4),0,0,1]);
  assert.deepEqual(family.helen, {...seed.helen, identified:[linked.file]});
  for (const file of uploads) {
    assert.match(file, /^upload-[a-f0-9-]{36}\.jpg$/);
    const response = await request('/photos/' + file);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Content-Type'), 'image/jpeg');
    assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()), jpeg);
  }
  const snapshot = await read(exportPath, exportHeaders);
  assert.deepEqual(snapshot.uploads, uploads);
  assert.ok(snapshot.slugs.includes(added.slug));
  assert.equal((await request('/identify', {file:blank.file, slug:added.slug})).status, 201);
  assert.equal((await request('/identify', {file:added.file, slug:added.slug, remove:true})).status, 200);
  assert.equal((await read('/' + added.slug)).article.portrait[0], blank.file.slice(0, -4));
  assert.equal((await read()).identifications[added.file], undefined);
  assert.equal((await request('/photos/' + added.file)).status, 200);
});

test('Group uploads save one photograph and an ordered mix of existing and new subjects at one rate unit', async t => {
  const {upload, read, request, deploy, db, env} = fixture(t);
  let units = 0;
  env.WIKI_LIMIT.limit = async () => ({success:++units === 1});
  const targets = [{slug:'helen'}, {name:'Little Bay'}, {slug:'bucky'}, {name:'Aunt Bea',kind:'human'},
    {name:'Little-Bay',kind:'dog'}, {name:'Pinto',kind:'animal'}];
  const response = await upload({targets});
  assert.equal(response.status, 201);
  assert.equal(units, 1);
  const {file, subjects} = await response.json();
  assert.deepEqual(subjects.map(item => item.name), targets.map(item => item.name ?? seed[item.slug].name));
  assert.deepEqual(subjects.map(item => item.created), [false,true,false,true,true,true]);
  const slugs = subjects.map(item => item.slug);
  assert.equal(slugs[0], 'helen');
  assert.equal(slugs[2], 'bucky');
  assert.equal(new Set(slugs).size, targets.length);
  assert.equal((await upload({targets:[{slug:'petie'},{name:'Mabel'}]})).status, 429);
  assert.equal(units, 2);
  deploy();
  const {family, identifications, uploads, groups} = await read();
  assert.deepEqual(uploads, [file]);
  assert.deepEqual(identifications[file].sort(), [...slugs].sort());
  assert.deepEqual(groups[file], {section:'otherDogs', complete:false});
  const {paths} = await read();
  assert.deepEqual(subjects.map(item => item.path), slugs.map(slug => paths[slug]));
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM photo_parts').get().count, 1);
  assert.deepEqual(new Uint8Array(await (await request('/photos/' + file)).arrayBuffer()), jpeg);
  for (const [i, slug] of slugs.entries()) {
    const {items} = await read('/' + slug + '/history');
    assert.equal(items.length, subjects[i].created ? 1 : 2);
    assert.equal(items[0].kind, 'identify');
    assert.deepEqual(items[0].article, family[slug]);
    if (!subjects[i].created) {
      assert.deepEqual(family[slug], {...seed[slug], identified:[file]});
      continue;
    }
    assert.equal(family[slug].kind, targets[i].kind ?? 'animal');
    assert.deepEqual(family[slug].identified, [file]);
    assert.equal(family[slug].portrait, undefined);
    assert.equal(family[slug].lead, '');
  }
});

test('Tags survive a rename even when another subject could claim the same URL', async t => {
  const {read, request, upload, deploy, page} = fixture(t);
  const targets = [{name:'Entry Birch', kind:'human'}, {name:'Birch', kind:'dog'}];
  const {file, subjects:[person, dog]} = await (await upload({targets})).json();
  assert.notEqual(person.path, dog.slug);
  const draft = await read('/' + person.slug);
  draft.article.name = 'June Birch';
  assert.equal((await request('/' + person.slug, draft)).status, 201);
  deploy();
  const {family, paths, identifications} = await read();
  assert.equal(paths[person.slug], 'june-birch');
  await redirected(page, person.path, 'june-birch');
  assert.equal(paths[dog.slug], dog.path);
  assert.deepEqual(identifications[file], [person.slug, dog.slug]);
  for (const {slug} of [person, dog]) {
    assert.deepEqual(family[slug].identified, [file]);
    assert.equal(family[slug].summary, undefined);
  }
});

test('An empty group leaves the upload unidentified. All 24 full-length names fit in one header', async t => {
  const {upload, request, read, deploy} = fixture(t);
  const blank = await (await upload({targets:[]})).json();
  assert.deepEqual(blank, {file:blank.file, subjects:[]});
  const targets = Array.from({length:24}, (_, i) => ({name:'馬'.repeat(159) + String.fromCharCode(0x4e01 + i), kind:'animal'}));
  const response = await upload({targets});
  assert.equal(response.status, 201);
  const {subjects, file} = await response.json();
  assert.deepEqual(subjects.map(item => item.name), targets.map(item => item.name));
  assert.equal(new Set(subjects.map(item => item.slug)).size, 24);
  assert.equal((await request('/identify', {file, slug:'petie'})).status, 409);
  deploy();
  const catalog = await read();
  assert.deepEqual(catalog.uploads, [file, blank.file]);
  assert.equal(catalog.identifications[blank.file], undefined);
  assert.equal(catalog.identifications[file].length, 24);
});

test('One invalid or repeated target rejects the whole upload before any history is written', async t => {
  const {upload, db, deploy, read} = fixture(t);
  const before = await read(), snapshot = await read(exportPath, exportHeaders);
  const prefix = [{name:'Flower'}, {slug:'helen'}];
  for (const invalid of [null, [], {}, {slug:'missing'}, {slug:'unidentified'}, {name:'Pip',slug:'ron'},
                        {slug:'ron',kind:'dog'}, {name:'Sam',kind:'alien'}, {kind:'human'},
                        {name:'x'.repeat(161)}, {slug:'petie', remove:true}])
    assert.equal((await upload({targets:[...prefix, invalid]})).status, 400);
  for (const duplicate of [{name:'  FlOwEr '}, {slug:'helen'}, {name:seed.helen.name}])
    assert.equal((await upload({targets:[...prefix, duplicate]})).status, 409);
  for (const invalid of [{targets:null}, {targets:{}}, {targets:prefix, name:'Pip'},
                        {name:'Pip', kind:'dog'}, {targets:Array(25).fill({slug:'ron'})}])
    assert.equal((await upload(invalid)).status, 400);
  assert.equal((await upload({}, jpeg, {'X-Photo-Target':'x'.repeat(40961)})).status, 400);
  deploy();
  assert.deepEqual(await read(), before);
  assert.deepEqual(await read(exportPath, exportHeaders), snapshot);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM photo_parts').get().count, 0);
});

test('Group uploads roll back every revision if a later subject or the picture cannot be stored', async t => {
  const {upload, db, deploy, read} = fixture(t);
  const before = await read(), snapshot = await read(exportPath, exportHeaders);
  const targets = [{slug:'helen'}, {name:'Flower'}, {slug:'ron'}];
  for (const condition of ["revisions WHEN NEW.slug='ron'", 'photo_parts']) {
    db.exec("CREATE TRIGGER abort_upload BEFORE INSERT ON " + condition + " BEGIN SELECT RAISE(ABORT,'storage unavailable'); END");
    assert.equal((await upload({targets})).status, 503);
    db.exec('DROP TRIGGER abort_upload');
    deploy();
    assert.deepEqual(await read(), before);
    assert.deepEqual(await read(exportPath, exportHeaders), snapshot);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM photo_parts').get().count, 0);
  }
  assert.equal((await upload({targets})).status, 201);
});

test('Large images reassemble in order after a restart', async t => {
  const {upload, request, db, deploy} = fixture(t);
  // Repeat the same JPEG quantization table before the frame. This gives
  // us two SQLite chunks without checking in a megabyte of test data.
  const table = jpeg.slice(2, 71);
  const size = Math.ceil(1024 * 1024 / table.length) * table.length;
  const large = new Uint8Array(size + jpeg.length);
  large.set(jpeg.slice(0, 2));
  for (let i = 0; i < size; i += table.length) large.set(table, i + 2);
  large.set(jpeg.slice(2), size + 2);
  const response = await upload({}, large);
  assert.equal(response.status, 201);
  assert.equal(db.prepare('SELECT COUNT(*) AS total FROM photo_parts').get().total, 2);
  deploy();
  const {file} = await response.json();
  assert.deepEqual(new Uint8Array(await (await request('/photos/' + file)).arrayBuffer()), large);
});

test('Invalid uploads and conflicting names leave no new photographs, links or pages', async t => {
  const {upload, request, read, deploy, env} = fixture(t);
  const previous = await read();
  assert.equal((await upload({}, jpeg, {Origin:'https://example.com'})).status, 403);
  assert.equal((await upload({}, jpeg, {'Content-Type':'image/png'})).status, 415);
  assert.equal((await upload({}, new Uint8Array([1,2,3]))).status, 400);
  const tooWide = jpeg.slice();
  const frame = tooWide.findIndex((pixel, i) => pixel === 255 && tooWide[i+1] === 192);
  tooWide.set([8,1], frame + 7); // Width 2,049.
  assert.equal((await upload({}, tooWide)).status, 400);
  assert.equal((await upload({}, new Uint8Array(1310721))).status, 413);
  assert.equal((await upload({}, jpeg, {'X-Photo-Target':'%ZZ'})).status, 400);
  for (const target of [[], {slug:'unknown'}, {slug:'unidentified'}, {name:''},
    {name:'Sparky',slug:'petie'}, {file:pasture}, {remove:true}])
    assert.equal((await upload(target)).status, 400);
  assert.equal((await upload({name:seed.petie.name})).status, 409);
  assert.equal((await request('/photos/upload-00000000-0000-4000-8000-000000000000.jpg')).status, 404);
  env.WIKI_LIMIT.limit = async () => ({success:false});
  assert.equal((await upload()).status, 429);
  deploy();
  assert.deepEqual(await read(), previous);
});

test('Storage failures roll back the photograph and subject. Full photo storage leaves edits open', async t => {
  const {read, request, upload, db, sql, deploy} = fixture(t);
  const previous = await read();
  db.exec("CREATE TRIGGER no_parts BEFORE INSERT ON photo_parts BEGIN SELECT RAISE(ABORT,'storage unavailable'); END");
  assert.equal((await upload({name:'Cricket'})).status, 503);
  assert.equal((await upload({slug:'helen'})).status, 503);
  db.exec('DROP TRIGGER no_parts');
  deploy();
  assert.deepEqual(await read(), previous);
  sql.databaseSize = 720 * 1024 * 1024;
  assert.equal((await upload()).status, 507);
  assert.deepEqual(await read(), previous);
  const draft = await read('/helen');
  draft.article.role = 'Helen with Petie.';
  assert.equal((await request('/helen', draft)).status, 201);
});

test('Optional summaries survive old clients and new editions independently of portrait captions', async t => {
  const {request, read, publish} = fixture(t);
  for (const slug of ['helen','petie','caroline']) {
    const path = '/' + slug;
    const draft = await read(path);
    for (const summary of [false, 'x'.repeat(501)])
      assert.equal((await request(path, {...draft, article:{...draft.article, summary}})).status, 400);
    draft.article.summary = '  A reader’s account.  ';
    assert.equal((await request(path, draft)).status, 201);
    const original = await read(path);
    assert.equal(original.article.summary, 'A reader’s account.');
    assert.equal(original.article.role, draft.article.role);
    const edition = {...seed[slug], role:'New caption.', summary:'A different account.'};
    publish(slug, edition);
    const legacy = await read(path);
    assert.equal(legacy.article.summary, original.article.summary);
    assert.equal(legacy.article.role, edition.role);
    delete legacy.article.summary;
    legacy.article.role = 'Corrected caption.';
    assert.equal((await request(path, legacy)).status, 201);
    const clear = await read(path);
    assert.equal(clear.article.summary, original.article.summary);
    clear.article.summary = ' ';
    assert.equal((await request(path, clear)).status, 201);
    publish(slug, {...edition, summary:'Another printing.'});
    const empty = await read(path);
    assert.equal(empty.article.summary, undefined);
    assert.equal(empty.article.role, legacy.article.role);
    assert.equal((await request(path, {version:empty.version, restore:original.version})).status, 201);
    assert.equal((await read(path)).article.summary, original.article.summary);
  }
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

test('Retiring a portrait duplicate and the old introduction keeps names and facts across upgrades and restores', async t => {
  const {read, request, deploy, publish} = fixture(t);
  const path = '/abbey';
  assert.equal(seed.abbey.lead, '');
  assert.deepEqual(seed.abbey.portrait, ['abbey-portrait',0,0,1]);
  assert.deepEqual(Object.keys(seed.abbey.captions), ['abbey-overalls.webp', 'christopher-abbey.webp']);
  const previous = {...seed.abbey, lead:'Old introduction.',
    captions:{'abbey-print.webp':'Old print.', ...seed.abbey.captions}};
  publish('abbey', previous);
  const edit = await read(path);
  edit.article.name = 'Abbey Myles';
  edit.article.facts = {Occupation:'Writer'};
  assert.equal((await request(path, edit)).status, 201);
  deploy();
  const upgraded = await read(path);
  const expected = {...seed.abbey, name:edit.article.name, facts:edit.article.facts};
  assert.deepEqual(upgraded.article, expected);
  const change = structuredClone(upgraded);
  change.article.facts = {};
  assert.equal((await request(path, change)).status, 201);
  assert.equal((await request(path, {version:upgraded.version + 1, restore:edit.version + 1})).status, 201);
  assert.deepEqual((await read(path)).article, expected);
});

test('Helen and Ron can have their captions corrected without an introduction', async t => {
  const {read, request, publish} = fixture(t);
  for (const slug of ['helen', 'ron']) {
    const path = '/' + slug;
    const {article, version} = await read(path);
    assert.equal(article.kind, 'human');
    assert.equal(article.lead, '');
    assert.deepEqual(article.sections, {});
    assert.deepEqual(article.facts, {});
    const [file] = Object.keys(article.captions);
    assert.ok(file);
    const save = captions => request(path, {version, article:{...article, captions}});
    for (const invalid of [{'unknown.webp':'New'}, {[file]:''}, {[file]:'x'.repeat(501)}])
      assert.equal((await save(invalid)).status, 400);
    const changes = {name:'Revised ' + article.name, role:'A family portrait.',
      captions:{...article.captions, [file]:'In the garden.'}};
    const draft = {...article, ...changes, alt:'Ignored', lead:'Replacement', kind:'dog',
      sections:{Birth:'Unknown'}, references:{lead:['album']}, portrait:['album']};
    assert.equal((await request(path, {version, article:draft})).status, 201);
    assert.deepEqual((await read(path)).article, {...article, ...changes});
    const next = {...article, captions:{...article.captions, [file]:'New edition.'}};
    publish(slug, next);
    const latest = await read(path);
    assert.deepEqual(latest.article, {...next, ...changes});
    assert.equal((await request(path, {version:latest.version, restore:version})).status, 201);
    assert.deepEqual((await read(path)).article, article);
  }
});

test('Reviewed bibliography adds missing sources once and respects later edits', async t => {
  const {read, request, sql, deploy} = fixture(t);
  for (const [slug, {photo, links}] of Object.entries(reviewedPublications)) {
    const chicken = slug === 'entry-unidentified-chicken';
    const original = {kind:chicken ? 'animal' : 'human', name:chicken ? 'Unidentified Chicken' : 'James Clegg',
      role:'Original caption', identified:[photo], facts:{Occupation:'Original occupation'}, sections:{}, references:{lead:[]}, lead:''};
    if (!chicken) original.facts['Earlier source'] = '[A reader’s link](' + links.Biography[1] + ')';
    sql.exec('INSERT INTO photos(file,size) VALUES(?,42)', photo);
    sql.exec("INSERT INTO revisions(slug,version,created,kind,article) VALUES(?,1,'2026-01-01','identify',?)", slug, JSON.stringify(original));
    deploy();
    const {article, version} = await read('/' + slug);
    assert.equal(version, 2);
    assert.equal(article.role, original.role);
    assert.deepEqual(article.identified, [photo]);
    assert.equal(article.facts.Occupation, original.facts.Occupation);
    if (!chicken) assert.equal(article.facts.Biography, undefined);
    for (const [title, href] of Object.values(links))
      assert.equal(Object.values(article.facts).filter(value => value.includes(href)).length, 1, title);
    const edited = {...article, facts:{Occupation:'Revised occupation'}};
    assert.equal((await request('/' + slug, {version, article:edited})).status, 201);
    deploy();
    const latest = await read('/' + slug);
    assert.equal(latest.version, 3);
    assert.deepEqual(latest.article.facts, edited.facts);
  }
});

test('Human facts survive a new edition and restore without an introduction', async t => {
  const {read, request, publish} = fixture(t);
  const initial = await read('/helen');
  const save = (version, facts) => request('/helen', {version, article:{...initial.article, facts}});
  for (const invalid of [{Born:''}, {Born:'https://example.com'}, {Source:'[Study](http://example.com)'},
                         {Source:'[Study](https://)'}, {'[Study](https://example.com)':'1900'}, {constructor:'x'}, {Born:1900}])
    assert.equal((await save(1, invalid)).status, 400);
  const birth = {Born:'circa 1900', 'Birth time':'4 pm', Birthplace:'Waxhaw, NC'};
  assert.equal((await save(1, birth)).status, 201);
  const facts = {...birth, Died:'1980', 'Death time':'10 am', 'Place of death':birth.Birthplace, Occupation:'Writer',
    Publications:'[Study](https://example.com/issue(1)) with [[Human #2]].'};
  assert.equal((await save(2, facts)).status, 201);
  publish('helen', {...initial.article, facts:{Born:'1901', Residence:'London'}});
  const latest = await read('/helen');
  assert.deepEqual(latest.article.facts, {...facts, Residence:'London'});
  assert.equal((await request('/helen', {version:latest.version, restore:2})).status, 201);
  const restored = await read('/helen');
  assert.deepEqual(restored.article.facts, birth);
  assert.equal(restored.article.lead, '');
  assert.equal((await save(restored.version, {})).status, 201);
  assert.deepEqual((await read('/helen')).article.facts, {});
});

test('New photo pages and earlier requests for information can save facts without an introduction', async t => {
  const {read, request, deploy, publish} = fixture(t);
  assert.equal(seed.caroline.lead, '');
  const oldPrompt = 'If anyone has any information on the history or whereabouts of [[Name]], please use the Edit button to add the details to this page.';
  publish('caroline', {...seed.caroline, lead:oldPrompt});
  const {slug} = await (await request('/identify', {files:[foal], name:'Buddy Junior', kind:'dog'})).json();
  for (const path of ['/' + slug, '/caroline']) {
    const draft = await read(path);
    draft.article.lead = '';
    draft.article.facts.Birthplace = 'Waxhaw, NC';
    assert.equal((await request(path, draft)).status, 201);
    deploy();
    const next = await read(path);
    assert.deepEqual(next.article, draft.article);
    next.article.lead = 'Raised on a farm.';
    assert.equal((await request(path, next)).status, 201);
    const clear = await read(path);
    clear.article.lead = '';
    assert.equal((await request(path, clear)).status, 400);
  }
});

test('Restoring Helen’s earlier portrait caption keeps the newer photographs and their corrections', async t => {
  const {read, request, publish, deploy} = fixture(t);
  const old = {...seed.helen, role:'An earlier caption.', lead:'Earlier notice.', alt:'Earlier description.'};
  delete old.captions;
  publish('helen', old);
  const prior = await read('/helen');
  prior.article.role = 'A correction from a reader.';
  assert.equal((await request('/helen', prior)).status, 201);
  deploy();
  const draft = await read('/helen');
  assert.deepEqual(draft.article, {...seed.helen, role:prior.article.role});
  const [file] = Object.keys(draft.article.captions);
  draft.article.captions[file] = 'On the porch.';
  assert.equal((await request('/helen', draft)).status, 201);
  const restore = {version:draft.version + 1, restore:prior.version};
  assert.equal((await request('/helen', restore)).status, 201);
  assert.deepEqual((await read('/helen')).article, {...draft.article, role:old.role});
});

test('Caroline accepts new history and a photograph caption in a single revision', async t => {
  const {read, request, deploy} = fixture(t);
  const draft = await read('/caroline');
  assert.equal(draft.article.kind, 'animal');
  const [file] = Object.keys(draft.article.captions);
  assert.ok(file);
  draft.article.captions[file] = 'Caroline at the farm.';
  draft.article.sections.Recollections = 'A family memory.';
  draft.article.references.Recollections = [];
  assert.equal((await request('/caroline', draft)).status, 201);
  deploy();
  assert.deepEqual((await read('/caroline')).article, draft.article);
  assert.deepEqual((await read('/helen')).article, seed.helen);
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
  while (items.at(-1).id < through) {
    const page = await read(exportPath + '?through=' + through + '&after=' + items.at(-1).id, exportHeaders);
    assert.ok(page.items.length);
    assert.equal(page.through, through);
    items.push(...page.items);
  }
  assert.equal(items.length, Object.keys(seed).length + 25);
  assert.equal(items.at(-1).article.role, 'Caption 25');
});

async function redirected(page, from, to) {
  const response = await page(from);
  assert.equal(response.status, 302, from);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('Location'), origin + '/wiki/' + to);
}

test('Retiring the duplicate wagon entry preserves the rider, numbering and old bookmarks', async t => {
  const {read, request, page, publish, deploy} = fixture(t);
  const slug = 'wagon-rider';
  assert.equal(seed[slug].reference, 'Human #8');
  assert.equal(seed[slug].portrait[0], 'field-rope');
  // Simulate the previous edition and a reader's identification before the update.
  publish('rope-holder', {...seed[slug], name:'Unidentified Human #7', reference:'Human #7'});
  publish(slug, {...seed[slug], portrait:['field-wagon',0,0,1], role:'[[Name]] across from [[Human #7]].'});
  const draft = await read('/' + slug);
  draft.article.name = 'Jason Wilkes';
  assert.equal((await request('/' + slug, draft)).status, 201);
  assert.equal((await request('/identify', {files:['field-rope.webp'], slug})).status, 201);
  deploy();
  const {family, paths, spots, groups, identifications} = await read();
  assert.equal(identifications['field-rope.webp'], undefined);
  assert.equal(spots['field-wagon.webp'], undefined);
  assert.equal(groups['field-wagon.webp'], undefined);
  assert.equal((await request('/identify', {files:['field-wagon.webp'], slug})).status, 400);
  assert.ok(!Object.hasOwn(family, 'rope-holder'));
  assert.equal((await request('/rope-holder')).status, 404);
  assert.deepEqual(family[slug], {...seed[slug], name:'Jason Wilkes'});
  assert.equal(family[slug].role, '[[Name]] in the wagon.');
  assert.equal(paths[slug], 'jason-wilkes');
  for (const old of ['rope-holder.html', 'unidentified-human-7', 'unidentified-human-8'])
    await redirected(page, old, 'jason-wilkes');
});

test('Retire only the empty Helen duplicate, keeping both original photographs and every old URL', async t => {
  const {read, request, page, publish, deploy, db} = fixture(t);
  // The original name is a reserved alias even after the numbered edition.
  publish('helen', {...seed.helen, name:'Helen Mahan'});
  publish('helen', seed.helen);
  const original = await read('/helen');
  original.article.role = 'A reader’s photo description.';
  original.article.facts.Birthplace = 'North Carolina';
  assert.equal((await request('/helen', original)).status, 201);
  const added = await request('/identify', {file:foal, name:'Unidentified horse and humans and dogs'});
  const {slug, path} = await added.json();
  assert.equal(slug, 'entry-unidentified-horse-and-humans-and-dogs');
  const draft = await read('/' + slug);
  draft.article.name = 'Helen Mahan';
  assert.equal((await (await request('/' + slug, draft)).json()).path, 'helen-mahan-2');
  deploy();
  assert.deepEqual((await read()).family[slug].identified, [foal], 'Never retire an attached photo');
  assert.equal((await request('/identify', {file:foal, slug, remove:true})).status, 200);
  const before = await read(exportPath, exportHeaders);
  const tags = (await read()).spots;
  deploy();
  const current = await read();
  assert.deepEqual(current.family.helen, {...original.article, name:'Helen Mahan'});
  assert.equal(current.paths.helen, 'helen-mahan');
  assert.equal(current.family[slug], undefined);
  assert.equal(current.paths[slug], undefined);
  assert.equal((await request('/' + slug)).status, 404);
  assert.equal((await request('/' + slug, draft)).status, 404);
  assert.equal((await request('/identify', {file:foal, slug})).status, 400);
  assert.deepEqual(current.spots, tags);
  assert.deepEqual((await read(exportPath + '?through=' + before.through, exportHeaders)), before);
  assert.ok(!(await read(exportPath, exportHeaders)).slugs.includes(slug));
  assert.equal(db.prepare('SELECT count(*) AS n FROM revisions WHERE slug=?').get(slug).n, 4);
  const saved = await read('/helen');
  deploy();
  assert.deepEqual(await read('/helen'), saved);
  for (const link of [slug, 'entry.html?id=' + slug, path, 'helen-mahan-2', 'unidentified-human-1'])
    await redirected(page, link, 'helen-mahan');
  saved.article.name = 'Helen M.';
  assert.equal((await request('/helen', saved)).status, 201);
  deploy();
  await redirected(page, 'helen-mahan-2', 'helen-m');
});

test('A caption reference survives a rename, a new edition and restoration of an older article', async t => {
  const {read, request, page, publish, deploy} = fixture(t);
  const {paths} = await read();
  assert.equal(paths.petie, 'petie');
  assert.equal(paths.unidentified, 'unidentified');
  assert.equal(paths.helen, 'unidentified-human-1');
  assert.equal(paths.caroline, 'unidentified-pig-1');
  await redirected(page, 'helen.html?edit=1', paths.helen + '?edit=1');
  await redirected(page, 'helen', paths.helen);
  const result = await page(paths.helen + '?edit=1', 'HEAD');
  assert.equal(result.headers.get('X-Asset'), '/wiki/helen?edit=1');
  assert.equal(result.headers.get('X-Method'), 'HEAD');
  const draft = await read('/helen');
  draft.article.name = 'Margaret Jane 2';
  draft.article.reference = 'Horse #8';
  draft.article.role = '[[Name]] with [[Pig #1]].';
  const save = await request('/helen', draft);
  assert.equal(save.status, 201);
  assert.equal((await save.json()).path, 'margaret-jane-2');
  assert.equal((await read('/helen')).article.reference, 'Human #1');
  await redirected(page, paths.helen, 'margaret-jane-2');
  assert.equal((await page('margaret-jane-2')).headers.get('X-Asset'), '/wiki/helen');
  assert.equal((await request('/margaret-jane-2')).status, 404);
  publish('helen', {...seed.helen, role:'New caption.'});
  const updated = await read('/helen');
  assert.equal(updated.article.name, draft.article.name);
  assert.equal(updated.article.role, draft.article.role);
  assert.equal(updated.article.reference, 'Human #1');
  assert.equal((await request('/helen', {version:updated.version, restore:1})).status, 201);
  deploy();
  await redirected(page, 'margaret-jane-2', paths.helen);
  assert.equal((await read()).paths.helen, paths.helen);
  const old = {...seed.caroline, name:'An earlier pig'};
  delete old.reference;
  publish('caroline', old);
  const {version} = await read('/caroline');
  publish('caroline', seed.caroline);
  const current = await read('/caroline');
  assert.equal((await request('/caroline', {version:current.version, restore:version})).status, 201);
  assert.equal((await read('/caroline')).article.reference, 'Pig #1');
  await redirected(page, 'unidentified-pig-1', 'an-earlier-pig');
});

test('Reader names retain aliases and collision ownership across cold starts', async t => {
  const {read, request, page, deploy} = fixture(t);
  const create = async name => {
    const response = await request('/identify', {file:foal, name});
    assert.equal(response.status, 201);
    return response.json();
  };
  const first = await create('Férn #12');
  assert.equal(first.path, 'fern-12');
  const second = await create('Fern-12');
  assert.equal(second.path, 'fern-12-2');
  assert.notEqual(first.slug, second.slug);
  const draft = await read('/'+first.slug);
  draft.article.name = 'Letters and Numbers 42';
  assert.equal((await request('/'+first.slug, draft)).status, 201);
  deploy();
  const {paths, family} = await read();
  assert.equal(paths[first.slug], 'letters-and-numbers-42');
  assert.equal(paths[second.slug], 'fern-12-2');
  assert.equal(family[first.slug].role, '[[Name]]');
  assert.equal((await page(paths[first.slug])).headers.get('X-Asset'), '/wiki/entry');
  for (const alias of [first.path, first.slug, 'entry.html?id='+first.slug, 'entry?id='+first.slug])
    await redirected(page, alias, paths[first.slug]);
  assert.equal((await request('/'+first.slug, {version:2, restore:1})).status, 201);
  deploy();
  await redirected(page, 'letters-and-numbers-42', first.path);
  assert.equal((await read()).paths[second.slug], second.path);
  assert.equal((await read('/'+first.slug+'/history')).items.length, 3);
});

test('The two retired pasture photographs no longer have photo pages or gallery entries', async t => {
  const {read, request, page} = fixture(t);
  const catalog = await read();
  for (const file of ['pasture-horses.webp', 'foal.webp']) {
    assert.equal((await page('unidentified.html?photo=' + file)).status, 410);
    assert.equal((await request('/photos/' + file + '/history')).status, 404);
    assert.equal(catalog.groups[file], undefined);
    assert.equal(catalog.spots[file], undefined);
    assert.ok(!JSON.stringify(catalog.family).includes(file));
  }
  assert.equal(catalog.family['horse-by-fence'].reference, 'Horse #4');
});

test('Special pages, unrelated assets and non-GET requests keep their original routing', async t => {
  const {request, read, page} = fixture(t);
  for (const reserved of ['entry','index','brother']) {
    const created = await (await request('/identify', {file:foal, name:reserved})).json();
    assert.equal(created.path, reserved+'-2');
  }
  for (const original of ['', 'entry', 'index', 'index.html', 'brother', 'unidentified', 'petie', 'file.css', 'mystery'])
    assert.equal((await page(original)).headers.get('X-Asset'), '/wiki/'+original);
  const path = (await read()).paths.helen;
  const post = await page(path,'POST');
  assert.equal(post.headers.get('X-Method'), 'POST');
  assert.equal(post.headers.get('X-Asset'), '/wiki/'+path);
});

test('Dogs in the photograph determine its section, while names can wait for their own pages', async t => {
  const {request, read, upload, deploy} = fixture(t);
  const {file} = await (await upload()).json();
  const save = (version, points) => request('/identify', {file, version, points});
  const dog = {slug:'petie', x:.2, y:.5};
  const mark = {x:.8, y:.45};
  for (const [version, [point, section, complete]] of [
    [{slug:'archie'}, 'core', true],
    [{kind:'dog'}, 'core', false],
    [{kind:'animal'}, 'core', false],
    [{kind:'human'}, 'core', false],
    [{kind:'human',label:'  Jean  May '}, 'core', true],
  ].entries()) {
    assert.equal((await save(version, [dog, {...mark, ...point}])).status, 201);
    assert.deepEqual((await read()).groups[file], {section, complete});
  }
  deploy();
  const named = await read();
  assert.deepEqual(named.spots[file].points[1], {...mark,kind:'human',label:'Jean May'});
  assert.deepEqual(Object.keys(named.family), Object.keys(seed));
  assert.ok(named.family.petie.identified.includes(file));
  assert.ok(named.family.archie.identified.includes(file));
  assert.equal((await save(4, [])).status, 409);
  for (const label of ['', '\n', '...', 'x'.repeat(161), 'Unidentified group']) {
    assert.equal((await save(5, [dog,{...mark, kind:'human', label}])).status, 400);
  }
  const typed = {...mark, kind:'human', label:'Jean May'};
  assert.equal((await save(5, [typed, {...typed, label:'JEAN MAY'}])).status, 400);
  assert.equal((await save(5, [typed, {...typed, name:'Jean'}])).status, 400);
  assert.equal((await save(5, [dog, {...typed,label:'Michael “Micky” Clegg Wilkes'}])).status, 409);
  assert.deepEqual(await read(), named);
  const create = {kind:'human', name:'Jean May', ...mark};
  const result = await save(5, [dog, create]);
  assert.equal(result.status, 201);
  const {points:[,{slug}]} = await result.json();
  assert.equal(slug, 'entry-jean-may');
  const created = await read();
  assert.equal(created.groups[file].complete, true);
  assert.deepEqual(created.family[slug].identified, [file]);
  assert.equal(created.family[slug].portrait, undefined);
  assert.equal((await save(6, [dog, create])).status, 409);
  const {file:solo} = await (await upload({slug})).json();
  deploy();
  assert.equal((await read('/' + slug)).article.portrait[0], solo.slice(0,-4));
  assert.equal((await save(6, [dog, {...mark,kind:'human'}])).status, 201);
  assert.equal((await read()).groups[file].complete, false);
});

test('Reviewed group dots survive edits and removals across deployments without reviving group articles', async t => {
  const groupPlate = 'helen-hats.webp';
  const {read, request, deploy, db, page} = fixture(t);
  const before = await read();
  assert.equal(Object.keys(before.groups).length, 7);
  assert.equal(Object.values(before.spots).flatMap(s => s.points).length, 14);
  assert.equal(before.family.chestnut, undefined);
  assert.ok(!before.galleryOnly.includes('bucky'));
  for (const [file, group] of Object.entries(before.groups)) {
    assert.equal(group.section, file === 'petie-helen.webp' ? 'core' : 'humans');
    const {points, version} = before.spots[file];
    assert.equal(version, 1);
    for (const {slug,x,y} of points) {
      assert.ok(x>0 && x<1 && y>0 && y<1);
      if (slug) {
        const profile = before.family[slug];
        assert.ok(!before.galleryOnly.includes(slug));
        assert.ok(profile.portrait?.[0]+'.webp' === file || Object.hasOwn(profile.captions || {}, file));
      }
    }
  }
  assert.equal((await request('/identify', {file:groupPlate,version:1,points:[]})).status, 201);
  const wagon = 'upload-d435b9b9-9ee6-47e4-8422-f8deecb4f3cb.jpg';
  const group = 'upload-bcd00afd-7dbe-4215-87b5-295c34aca78f.jpg';
  const woods = 'upload-fdb4a141-ec5c-4a50-b06a-d19994d6e268.jpg';
  const stills = ['upload-dc50543f-264f-4e97-8a6e-68446d59d86e.jpg',
    'upload-5c847836-ea3d-4b57-89ca-1ebdf0f0ba50.jpg'];
  const now = new Date().toISOString();
  for (const file of [wagon, group, woods, ...stills])
    db.prepare('INSERT INTO photos(file,size) VALUES(?,?)').run(file, 1234);
  const dots = [{kind:'human', x:.2,y:.51},{kind:'human',x:.38,y:.36},{kind:'human',x:.63,y:.53}];
  const insert = db.prepare('INSERT INTO spot_revisions(file,version,created,points,caption) VALUES(?,1,?,?,?)');
  insert.run(group, now, JSON.stringify(dots), 'Family snapshot');
  insert.run(wagon, now, '[]', 'On the wagon');
  insert.run(woods, now, JSON.stringify([{kind:'dog',x:.45,y:.48},{kind:'dog',x:.0571,y:.9655}]), null);
  db.prepare("INSERT INTO revisions(slug,version,created,kind,article) VALUES('entry-unidentified-humans',1,?,'identify',?)")
    .run(now, JSON.stringify({kind:'human',name:'Unidentified Humans',identified:[group]}));
  deploy();
  const current = await read();
  assert.deepEqual(current.spots[groupPlate], {points:[],version:2});
  assert.equal(current.groups[groupPlate].complete, false);
  assert.equal(current.groups[woods], undefined);
  assert.deepEqual(current.spots[group], {version:1,points:dots,caption:'Family snapshot'});
  assert.equal(current.family['entry-unidentified-humans'], undefined);
  assert.deepEqual(current.groups[group], {section:'humans',complete:false,title:'A famous sibling trio'});
  assert.deepEqual(current.relatedPhotos[group], stills);
  assert.equal((await page('hanson')).headers.get('Location'), origin+'/wiki/unidentified?photo='+group+'#'+group);
  assert.equal(current.spots[wagon].version, 2);
  assert.equal(current.spots[wagon].caption, 'On the wagon');
  assert.equal(current.spots[wagon].points.length, 8);
  assert.deepEqual(current.identifications[wagon], ['helen']);
  assert.equal(current.groups[wagon].section, 'otherDogs');
  deploy();
  assert.deepEqual(await read(), current);
  const redirect = await page('unidentified-humans');
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('Location'), origin+'/wiki/unidentified?photo='+group+'#'+group);
  assert.equal((await request('/identify', {files:[group],name:'Unidentified group',kind:'human'})).status, 400);
  const original = 'Zac Hanson. The band continued after leaving major labels.';
  const revise = (version, from, to) => request('/identify', {file:group, version, points:dots,
    edit:{text:{slug:'unidentified',from,to}}});
  assert.equal((await revise(1, 'Family snapshot', 'Hanson')).status, 201);
  assert.equal((await revise(2, 'Hanson', original)).status, 201);
  deploy();
  deploy();
  const linked = original + ' A collection of evidence for this identification is available [here](https://youtu.be/NHozn0YXAeE?is=dpNnOmvri67jgJEx).';
  assert.deepEqual((await read()).spots[group], {version:4,points:dots,caption:linked});
  assert.equal((await revise(4, linked, original)).status, 201);
  deploy();
  assert.deepEqual((await read()).spots[group], {version:5,points:dots,caption:original});
  const points = current.spots[woods].points;
  points[1].x = .7;
  assert.equal((await request('/identify', {file:woods,version:1,points})).status, 201);
  assert.deepEqual((await read()).groups[woods], {section:'otherDogs',complete:false});
});
