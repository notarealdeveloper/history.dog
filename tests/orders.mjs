// Exercise the public Worker and its private order queue without contacting Lulu.
import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import worker, {Suggestions} from '../worker.js';
import catalog from '../site/print/manifest.json' with {type:'json'};

const origin = 'https://history.dog';
const product = catalog.variants.all;
const address = {name:'Example Reader', street1:'10 Example Road', city:'Waxhaw', state_code:'NC',
  postcode:'28173', country_code:'US', email:'reader@example.org', phone_number:'+12025550101'};
const selection = {edition:catalog.version, variant:'all', quantity:2, shipping_option:'MAIL', shipping_address:address};
const amount = {total:'43.50', currency:'USD', edition:catalog.version};
const pricePath = '/print-job-cost-calculations/';
const jobs = '/print-jobs/';

function fixture(t) {
  t.mock.timers.enable({apis:['Date'], now:Date.parse('2026-12-21T12:00:00Z')});
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const alarms = [];
  const sql = {exec:(query, ...args) => db.prepare(query).all(...args)};
  const storage = {sql, setAlarm:async time => alarms.push(time)};
  let instance;
  const env = {
    LULU_MODE:'sandbox', LULU_CLIENT_KEY:'mock', LULU_CLIENT_SECRET:'mock-only',
    LULU_CONTACT_EMAIL:'publisher@example.org', HISTORY_DOG_ORDERS_KEY:'owner-only',
    EDIT_LIMIT:{limit:async () => ({success:true})},
    SUGGESTIONS:{getByName:name => {
      assert.equal(name, 'print-orders');
      return {fetch:(...args) => instance.fetch(new Request(...args))};
    }}
  };
  const deploy = () => { instance = new Suggestions({storage}, env); };
  deploy();

  const calls = [];
  const cost = {currency:amount.currency, total_cost_incl_tax:amount.total};
  const interior = {id:41, status:'VALIDATED', page_count:product.page_count,
                    valid_pod_package_ids:[catalog.pod_package_id]};
  const cover = {id:42, status:'NORMALIZED'};
  const lulu = {cost, interior, cover, submit:() => Response.json({id:123})};
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const {origin, pathname} = new URL(url);
    assert.equal(origin, 'https://api.sandbox.lulu.com');
    assert.equal(options.redirect, 'error');
    if (pathname === '/auth/realms/glasstree/protocol/openid-connect/token') {
      assert.equal(options.body, 'grant_type=client_credentials');
      return Response.json({access_token:'mock-token'});
    }
    assert.equal(options.headers.Authorization, 'Bearer mock-token');
    calls.push({path:pathname, method:options.method, body:options.body && JSON.parse(options.body)});
    switch (pathname) {
      case pricePath: return Response.json(cost);
      case '/validate-interior/': return Response.json({id:41, status:'PENDING'});
      case '/validate-cover/': return Response.json({id:42, status:'PENDING'});
      case '/validate-interior/41/': return Response.json(interior);
      case '/validate-cover/42/': return Response.json(cover);
      case jobs: return lulu.submit();
      default: throw Error('Unexpected Lulu route');
    }
  });
  const request = (path = '', data, headers = {}) => worker.fetch(new Request(origin + '/api/wiki/orders' + path, {
    method:data ? 'POST' : 'GET', body:data && JSON.stringify(data),
    headers:{Origin:origin, 'Content-Type':'application/json', ...headers}
  }), env);
  const admin = (action, id, fields) => request('/admin', {action, id, ...fields},
    {Authorization:'Bearer owner-only'});
  const get = async id => (await admin('get', id)).json();
  const quote = async (input = selection) => {
    const result = await request('/quote', input);
    assert.equal(result.status, 201);
    return result.json();
  };
  const ready = async () => {
    const {id} = await quote();
    assert.equal((await request('/request', {id})).status, 201);
    assert.equal((await (await admin('validate', id)).json()).status, 'validating');
    assert.equal((await (await admin('validate', id)).json()).status, 'validated');
    return id;
  };
  return {env, request, admin, quote, get, ready, lulu, calls, deploy, alarms, expire:() => instance.alarm()};
}

test('Preview remains available without ordering credentials. Only the publisher can see requests.', async t => {
  const {env, request, calls} = fixture(t);
  const info = await (await request()).json();
  assert.equal(info.mode, 'sandbox');
  assert.equal(info.edition, catalog.version);
  assert.deepEqual(Object.keys(info.variants), Object.keys(catalog.variants));
  for (const [key, data] of Object.entries(info.variants)) assert.equal(data.page_count, catalog.variants[key].page_count);
  for (const key of ['LULU_CLIENT_KEY','LULU_CLIENT_SECRET','HISTORY_DOG_ORDERS_KEY','LULU_CONTACT_EMAIL','LULU_MODE']) {
    const value = env[key];
    delete env[key];
    assert.equal((await (await request()).json()).mode, 'unavailable');
    assert.equal((await request('/quote', selection)).status, 503);
    env[key] = value;
  }
  assert.equal((await request('/admin', {action:'list'})).status, 403);
  assert.equal((await request('/admin', {action:'get'}, {Authorization:'Bearer not-the-publisher'})).status, 403);
  assert.equal((await request('/quote', selection, {Origin:'https://example.org'})).status, 403);
  assert.equal((await request('/quote', selection, {'Content-Type':'text/plain'})).status, 415);
  for (const change of [{quantity:0}, {quantity:21}, {quantity:1.5}, {variant:'missing'}, {edition:'old'},
    {shipping_option:'other'}, {shipping_address:{...address,country_code:'MX'}}, {shipping_address:{...address, state_code:''}}, {shipping_address:{...address, email:''}}])
    assert.equal((await request('/quote', {...selection, ...change})).status, 400);
  env.EDIT_LIMIT.limit = async () => ({success:false});
  assert.equal((await request('/quote', selection)).status, 429);
  assert.equal(calls.length, 0);
});

test('Quote, request, validate both files, approve exactly once and retain the job across restarts', async t => {
  const {env, request, quote, admin, get, calls, deploy} = fixture(t);
  const result = await quote({...selection, total:'0', source_url:'untrusted'});
  const {id} = result;
  assert.equal(result.total, amount.total);
  assert.equal(result.currency, amount.currency);
  assert.equal(result.shipping_address, undefined);
  assert.deepEqual(calls[0].body, {shipping_address:address, shipping_option:'MAIL',
    line_items:[{quantity:2, page_count:product.page_count, pod_package_id:catalog.pod_package_id}]});
  assert.deepEqual((await (await admin('list')).json()).items, []);
  assert.equal((await admin('approve', id, amount)).status, 409);
  assert.equal((await request('/request', {id, quantity:1, shipping_address:{}})).status, 201);
  assert.equal((await request('/request', {id})).status, 200);
  assert.equal((await admin('approve', id, amount)).status, 409);
  const {items} = await (await admin('list')).json();
  assert.equal(items.length, 1);
  assert.equal(items[0].shipping_address, undefined);
  assert.deepEqual((await get(id)).shipping_address, address);
  assert.equal((await (await admin('validate', id)).json()).status, 'validating');
  assert.equal((await admin('approve', id, amount)).status, 409);
  deploy();
  assert.equal((await (await admin('validate', id)).json()).status, 'validated');
  assert.deepEqual(calls.map(c => c.path), [pricePath, '/validate-interior/', '/validate-cover/',
    '/validate-interior/41/', '/validate-cover/42/']);
  assert.equal(calls[1].body.source_url, origin + '/print/' + product.interior);
  assert.equal(calls[2].body.source_url, origin + '/print/' + product.cover);
  assert.equal(calls[2].body.interior_page_count, product.page_count);
  assert.equal(calls[3].method, 'GET');
  const approve = () => admin('approve', id, amount);
  const results = await Promise.all([approve(), approve()]);
  assert.deepEqual(results.map(r => r.status).sort(), [201,409]);
  const submitted = await results.find(r => r.status === 201).json();
  assert.deepEqual(submitted, {id, status:'submitted', job:123});
  deploy();
  assert.equal((await get(id)).job, 123);
  assert.equal((await approve()).status, 409);
  assert.equal((await admin('decline', id)).status, 409);
  const posted = calls.filter(c => c.path === jobs);
  assert.equal(posted.length, 1);
  const job = posted[0].body;
  assert.equal(job.contact_email, env.LULU_CONTACT_EMAIL);
  assert.equal(job.external_id, id);
  assert.deepEqual(job.shipping_address, address);
  assert.equal(job.line_items[0].quantity, 2);
  const files = job.line_items[0].printable_normalization;
  assert.equal(files.pod_package_id, catalog.pod_package_id);
  assert.equal(files.interior.source_url, calls[1].body.source_url);
  assert.equal(files.cover.source_url, calls[2].body.source_url);
});

test('Changed price, edition, currency and print environment all require a new approval', async t => {
  const {ready, admin, env, lulu, quote, request, calls, get} = fixture(t);
  const id = await ready();
  for (const change of [{total:'1'}, {currency:'EUR'}, {edition:'different'}])
    assert.equal((await admin('approve', id, {...amount, ...change})).status, 409);
  lulu.cost.total_cost_incl_tax = '55.10';
  assert.equal((await admin('approve', id, amount)).status, 409);
  lulu.cost.total_cost_incl_tax = amount.total;
  lulu.cost.currency = 'EUR';
  assert.equal((await admin('approve', id, amount)).status, 409);
  const pending = await quote();
  env.LULU_MODE = 'live';
  assert.equal((await request('/request', {id:pending.id})).status, 409);
  assert.equal((await admin('approve', id, amount)).status, 409);
  assert.equal((await admin('validate', id)).status, 409);
  assert.equal((await admin('decline', id)).status, 200);
  const declined = await get(id);
  assert.equal(declined.status, 'declined');
  assert.equal(declined.shipping_address, undefined);
  assert.equal(calls.some(c => c.path === jobs), false);
});

test('Rejected files and mismatched page counts cannot be approved', async t => {
  const {quote, admin, request, lulu, calls} = fixture(t);
  const {id} = await quote();
  await request('/request', {id});
  await admin('validate', id);
  lulu.interior.page_count++;
  assert.equal((await admin('validate', id)).status, 422);
  lulu.interior.page_count = product.page_count;
  lulu.cover.errors = ['Cover rejected'];
  assert.equal((await admin('validate', id)).status, 422);
  assert.equal((await admin('approve', id, amount)).status, 409);
  assert.equal(calls.some(c => c.path === jobs), false);
});

test('An ambiguous Lulu submission is held for manual review and never retried', async t => {
  const {ready, admin, get, lulu, deploy, calls} = fixture(t);
  const id = await ready();
  lulu.submit = () => { throw Error('Simulated disconnect'); };
  assert.equal((await admin('approve', id, amount)).status, 502);
  deploy();
  assert.equal((await get(id)).status, 'check-lulu');
  assert.equal((await admin('approve', id, amount)).status, 409);
  assert.equal(calls.filter(c => c.path === jobs).length, 1);
});

test('An alarm expires unclaimed quotes after 30 minutes and private requests after 30 days', async t => {
  const {quote, request, admin, alarms, expire} = fixture(t);
  const abandoned = await quote();
  const {id} = await quote();
  await request('/request', {id});
  assert.equal(Date.parse(abandoned.expires), Date.now() + 30 * 60000);
  assert.equal(alarms.at(-1), Date.parse(abandoned.expires));
  t.mock.timers.tick(30 * 60000);
  await expire();
  assert.equal((await request('/request', {id:abandoned.id})).status, 404);
  assert.equal((await admin('get', id)).status, 200);
  t.mock.timers.tick(30 * 86400000);
  await expire();
  assert.equal((await admin('get', id)).status, 404);
});

test('Lulu also finishes an interior with NORMALIZED and a compact package ID', async t => {
  const {lulu, ready, get} = fixture(t);
  lulu.interior.status = 'NORMALIZED';
  lulu.interior.valid_pod_package_ids = [catalog.pod_package_id.replaceAll('.', '')];
  assert.equal((await get(await ready())).status, 'validated');
});
