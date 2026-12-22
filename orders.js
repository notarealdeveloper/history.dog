// Orders live in their own Durable Object. An anonymous request never creates
// a Lulu print job. The publisher approves one validated quote at a time.
import catalog from './site/print/manifest.json' with {type:'json'};

const path = '/api/wiki/orders';
const minutes = 60000;
const reply = (status, data) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});
const error = (status, message) => reply(status, {error:message});
const hosts = {sandbox:'https://api.sandbox.lulu.com', live:'https://api.lulu.com'};

function mode(env) {
  return env.LULU_CLIENT_KEY && env.LULU_CLIENT_SECRET && env.LULU_CONTACT_EMAIL &&
    env.HISTORY_DOG_ORDERS_KEY && Object.hasOwn(hosts, env.LULU_MODE) ? env.LULU_MODE : 'unavailable';
}

export async function orders(request, url, env, readInput) {
  const action = url.pathname.slice(path.length);
  if (url.origin !== 'https://history.dog' && !['127.0.0.1','localhost'].includes(url.hostname))
    return error(403, 'Open history.dog to order.');
  if (!action && request.method === 'GET') {
    const variants = Object.fromEntries(Object.entries(catalog.variants).map(([key, v]) => [key,{page_count:v.page_count}]));
    return reply(200, {mode:mode(env), edition:catalog.version, variants});
  }
  if (request.method !== 'POST' || !['/quote','/request','/admin'].includes(action))
    return error(405, 'Unknown order operation.');
  if (action === '/admin') {
    if (!env.HISTORY_DOG_ORDERS_KEY || request.headers.get('Authorization') !== 'Bearer ' + env.HISTORY_DOG_ORDERS_KEY)
      return error(403, 'Publisher key required.');
  } else {
    if (request.headers.get('Origin') !== url.origin) return error(403, 'Order from the book page.');
    const key = 'orders:' + (request.headers.get('CF-Connecting-IP') || 'local');
    if (!(await env.EDIT_LIMIT.limit({key})).success) return error(429, 'Try again in a minute.');
    if (mode(env) === 'unavailable') return error(503, 'Print ordering is not available yet.');
  }
  if (!/^application\/json(;|$)/i.test(request.headers.get('Content-Type') || ''))
    return error(415, 'Send JSON.');
  const data = await readInput(request, 4096).catch(() => null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) return error(400, 'Check your request.');
  return env.SUGGESTIONS.getByName('print-orders').fetch('https://orders' + action,
    {method:'POST', body:JSON.stringify(data)});
}

function selection(input) {
  const {edition, variant, quantity, shipping_option, shipping_address:a} = input;
  if (edition !== catalog.version || typeof variant !== 'string' || !Object.hasOwn(catalog.variants, variant)
    || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || !a
    || !['MAIL','GROUND','EXPEDITED','EXPRESS'].includes(shipping_option)) return;
  const address = {};
  for (const [key,max] of Object.entries({name:35, street1:30, street2:30, city:30, state_code:3,
      postcode:64, country_code:2, phone_number:20, email:254})) {
    const s = a[key] ?? '';
    if (typeof s !== 'string' || s.length > max || /[\x00-\x1f\x7f]/.test(s)) return;
    if (s.trim()) address[key] = s.trim();
    else if (key !== 'street2' && key !== 'state_code') return;
  }
  address.country_code = address.country_code.toUpperCase();
  if (address.state_code) address.state_code = address.state_code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(address.country_code) ||
    (['US','MX','CA','AU'].includes(address.country_code) && !address.state_code) ||
    !/^\+?[\d\s.()/-]{8,20}$/.test(address.phone_number) ||
    !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address.email)) return;
  return {edition, variant, quantity, shipping_option, shipping_address:address};
}

async function client(env) {
  const host = hosts[mode(env)];
  const result = await fetch(host + '/auth/realms/glasstree/protocol/openid-connect/token', {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(12000),
    headers:{'Content-Type':'application/x-www-form-urlencoded',
      Authorization:'Basic ' + btoa(env.LULU_CLIENT_KEY + ':' + env.LULU_CLIENT_SECRET)},
    body:'grant_type=client_credentials'});
  const token = result.ok && (await result.json()).access_token;
  if (!token) throw Error('Authentication failed');
  return async (endpoint, body) => {
    const r = await fetch(host + endpoint, {method:body ? 'POST' : 'GET', redirect:'error',
      signal:AbortSignal.timeout(18000), body:body && JSON.stringify(body),
      headers:{Authorization:'Bearer ' + token,'Content-Type':'application/json'}});
    if (!r.ok) throw Error('Lulu could not process this request');
    return r.json();
  };
}

async function price(api, order) {
  const {variant, quantity, shipping_address, shipping_option} = order;
  const cost = await api('/print-job-cost-calculations/', {shipping_address, shipping_option,
    line_items:[{quantity, page_count:catalog.variants[variant].page_count, pod_package_id:catalog.pod_package_id}]});
  const total = String(cost.total_cost_incl_tax);
  if (!/^[A-Z]{3}$/.test(cost.currency) || !/^\d+(\.\d{1,4})?$/.test(total) || Number(total) <= 0)
    throw Error('Missing quote');
  return {currency:cost.currency, total};
}

function files(order) {
  const product = catalog.variants[order.variant];
  const asset = key => ({source_url:'https://history.dog/print/' + product[key]});
  return {pod_package_id:catalog.pod_package_id, cover:asset('cover'), interior:asset('interior')};
}

export class Orders {
  constructor(ctx, env) {
    this.env = env;
    this.storage = ctx.storage;
    this.db = ctx.storage.sql;
    this.db.exec('CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, status TEXT, expires INTEGER, data TEXT)');
  }

  async expire() {
    this.db.exec('DELETE FROM orders WHERE expires <= ?', Date.now());
    const [row] = this.db.exec('SELECT min(expires) AS next FROM orders');
    if (row.next) await this.storage.setAlarm(row.next);
  }

  get(id) {
    const [row] = this.db.exec('SELECT data FROM orders WHERE id = ?', id);
    return row && JSON.parse(row.data);
  }

  save(order, status) {
    order.status = status;
    // Discard abandoned quotes in 30 minutes. Limit private contact data
    // to the fulfillment window and erase it immediately on decline.
    const expires = Date.now() + (status === 'quoted' ? 30 : 30 * 24 * 60) * minutes;
    this.db.exec('INSERT OR REPLACE INTO orders VALUES (?,?,?,?)', order.id, status, expires, JSON.stringify(order));
    return new Date(expires).toISOString();
  }

  async fetch(request) {
    const data = await request.json();
    const action = new URL(request.url).pathname;
    try {
      await this.expire();
      return await this.process(action, data);
    } catch {
      return error(502, 'Lulu could not complete the request. Check the address and delivery method or try again later.');
    }
  }

  async process(action, input) {
    const current = mode(this.env);
    if (action === '/quote') {
      const order = selection(input);
      if (!order) return error(400, 'Check the edition, quantity and shipping details.');
      if (['BR', 'CL', 'MX'].includes(order.shipping_address.country_code))
        return error(400, 'Lulu requires a recipient tax ID for this destination. The archive cannot accept tax IDs.');
      const costs = await price(await client(this.env), order);
      const id = crypto.randomUUID();
      const expires = this.save({...order, ...costs, id, mode:current, created:new Date().toISOString()}, 'quoted');
      await this.expire();
      return reply(201, {id, ...costs, expires});
    }
    if (action === '/admin' && input.action === 'list') {
      const rows = this.db.exec("SELECT data FROM orders WHERE status != 'quoted' ORDER BY rowid DESC");
      return reply(200, {items:Array.from(rows, row => {
        const {shipping_address, checks, validatedFiles, ...info} = JSON.parse(row.data);
        return info;
      })});
    }
    const {id} = input;
    const order = typeof id === 'string' && this.get(id);
    if (!order) return error(404, 'Request not found or expired. Get a new quote.');
    if (action === '/request') {
      if (order.status === 'requested') return reply(200, {id, status:'requested'});
      if (order.status !== 'quoted' || order.edition !== catalog.version || order.mode !== current)
        return error(409, 'Get a new quote for this edition.');
      this.save(order, 'requested');
      return reply(201, {id, status:'requested'});
    }
    if (action !== '/admin') return error(404, 'Unknown operation.');
    if (input.action === 'get') return reply(200, order);
    if (!['requested','validating','validated'].includes(order.status)) return error(409, 'Review the current order status.');
    if (input.action === 'decline') {
      delete order.shipping_address;
      this.save(order, 'declined');
      return reply(200, {id, status:'declined'});
    }
    if (order.edition !== catalog.version || current === 'unavailable' || order.mode !== current)
      return error(409, 'Edition or print environment changed. Request a new quote.');
    if (input.action === 'validate') return this.validate(order);
    if (input.action !== 'approve' || order.status !== 'validated' || input.edition !== order.edition ||
        input.total !== order.total || input.currency !== order.currency) return error(409, 'Check the validated edition and amount.');

    if (order.validatedFiles !== JSON.stringify(files(order)))
      return error(409, 'Print files changed. Request a new quote.');
    const api = await client(this.env);
    const now = await price(api, order);
    if (now.total !== order.total || now.currency !== order.currency) return error(409, 'The cost changed. Request a new quote.');
    // Do not issue the same job twice, even if the first call times out.
    if (this.get(id)?.status !== 'validated') return error(409, 'Review the current order status.');
    this.save(order, 'submitting');
    try {
      const job = await api('/print-jobs/', {contact_email:this.env.LULU_CONTACT_EMAIL,
        external_id:id, production_delay:120, shipping_address:order.shipping_address,
        shipping_level:order.shipping_option, line_items:[{external_id:id, quantity:order.quantity,
          title:'The Russell Dynasty', printable_normalization:files(order)}]});
      if (!job.id) throw Error('No job identifier');
      order.job = job.id;
      this.save(order, 'submitted');
      return reply(201, {id, status:order.status, job:order.job});
    } catch {
      this.save(order, 'check-lulu');
      return error(502, 'Check the Lulu portal for this external ID before taking further action.');
    }
  }

  async validate(order) {
    if (order.status === 'validated') return reply(200, {id:order.id, status:'validated'});
    const api = await client(this.env);
    const {pod_package_id, interior, cover} = files(order);
    const interior_page_count = catalog.variants[order.variant].page_count;
    const result = {};
    let done = true;
    for (const [kind, file] of [['interior',interior], ['cover',cover]]) {
      const url = '/validate-' + kind + '/';
      const id = order.checks?.[kind];
      const v = id ? await api(url + id + '/') : await api(url, {...file, pod_package_id,
        ...(kind === 'cover' ? {interior_page_count} : {})});
      if (!v.id || v.errors?.length || v.status === 'ERROR') return error(422, 'Lulu rejected the ' + kind + ' file.');
      result[kind] = v.id;
      if (v.status !== 'NORMALIZED' && !(kind === 'interior' && v.status === 'VALIDATED')) done = false;
      else if (kind === 'interior' && (Number(v.page_count) !== interior_page_count ||
        (v.valid_pod_package_ids?.length && !v.valid_pod_package_ids.some(
          code => code.replaceAll('.', '') === pod_package_id.replaceAll('.', '')))))
        return error(422, 'Lulu reported a different page count or print format.');
    }
    if (this.get(order.id)?.status !== order.status) return error(409, 'Request changed during validation.');
    order.checks = result;
    if (done) order.validatedFiles = JSON.stringify(files(order));
    this.save(order, done ? 'validated' : 'validating');
    return reply(200, {id:order.id, status:order.status});
  }
}
