// https://assets.lulu.com/media/specs/lulu-print-api-spec-sheet.xlsx
// All eight combinations exist on US Trade coated white 80# stock. These catalog
// values are for previews only. Checkout uses the cost API for this exact job.
const bindings = {
  paperback: {code:'PB', baseCents:199, minPages:32},
  hardcover: {code:'CW', baseCents:1068, minPages:24}
};
const colors = {
  standard: {code:'STD', pageCents:5.05},
  premium: {code:'PRE', pageCents:13.89}
};
const finishes = {matte:'MXX', glossy:'GXX'};
export const products = [];
for (const [binding, stock] of Object.entries(bindings))
  for (const [color, ink] of Object.entries(colors))
    for (const [finish, coating] of Object.entries(finishes))
      products.push({
        binding, color, finish, minPages:stock.minPages, maxPages:800,
        baseCents:stock.baseCents, pageCents:ink.pageCents,
        sku:['0600X0900','FC',ink.code,stock.code,'080CW444',coating].join('.')
      });

function fail(status, message) {
  throw Object.assign(new Error(message), {status});
}

export function product(config, pages) {
  if (config.book) {
    // The Worker supplies both the print code and page count from a frozen edition.
    if (!config.sku || !Number.isInteger(pages) || pages%2 || pages<24 || pages>800)
      fail(400,'Invalid print edition.');
    return {sku:config.sku};
  }
  const item = products.find(p => p.binding === config.binding && p.color === config.color && p.finish === config.finish);
  if (!item) fail(400, 'This combination is unavailable from Lulu.');
  if (!Number.isSafeInteger(pages) || pages % 2 || pages < item.minPages || pages > item.maxPages)
    fail(400, 'This binding requires an even number of interior pages from ' + item.minPages + ' to ' + item.maxPages + '.');
  return item;
}

function live(env) {
  if (env.ORDER_MODE === 'sandbox') return false;
  if (env.ORDER_MODE === 'live' && env.LIVE_ORDERS === 'approved') return true;
  fail(503, 'Ordering is paused.');
}

// Do not echo provider responses. They may contain addresses, signed file
// URLs or other personal data. An indeterminate POST must be reconciled.
async function request(url, options, service) {
  // Workers accepts manual redirects. A 3xx is rejected below without
  // forwarding credentials or replaying a provider operation elsewhere.
  const response = await fetch(url, {...options, redirect:'manual', signal:AbortSignal.timeout(15000)})
    .catch(() => fail(502, service + ' did not confirm the request.'));
  if (response.status === 429) fail(503, service + ' is busy. Please wait a minute before trying again.');
  if (response.status === 400 && url.endsWith('/print-job-cost-calculations/'))
    fail(422, 'Lulu could not quote this order. Please check the shipping address and phone number.');
  if (!response.ok) {
    // Keep free-form provider messages and request data private. Enumerated
    // Stripe error codes and fields identify version or configuration errors.
    const reason=service==='Stripe' ? (await response.json().catch(()=>null))?.error : null;
    const fields=[reason?.type, reason?.code, reason?.param]
      .filter(item=>typeof item==='string' && /^[a-z_]{1,60}$/.test(item));
    const detail=fields.length?' ('+fields.join(', ')+')':'';
    fail(502,service+' returned HTTP '+response.status+detail+'.');
  }
  const value = await response.json().catch(() => null);
  if (value === null || typeof value !== 'object') fail(502, service + ' returned an incomplete response.');
  return value;
}

// Acquire once per operation. No account credentials or access tokens persist
// with the order, in route parameters or in logs.
async function lulu(env, validation=false) {
  // The preflight credentials can reach only these two validation functions.
  // All order operations still require live sales approval or a sandbox.
  const production = (validation && env.ORDER_MODE==='preflight') || live(env);
  const origin = production ? 'https://api.lulu.com' : 'https://api.sandbox.lulu.com';
  if (!env.LULU_CLIENT_KEY || !env.LULU_CLIENT_SECRET) fail(503, 'Lulu is not connected.');
  const token = await request(origin + '/auth/realms/glasstree/protocol/openid-connect/token', {
    method:'POST',
    headers:{Authorization:'Basic ' + btoa(env.LULU_CLIENT_KEY + ':' + env.LULU_CLIENT_SECRET),
      'Content-Type':'application/x-www-form-urlencoded'},
    body:'grant_type=client_credentials'
  }, 'Lulu');
  if (!token.access_token) fail(502, 'Lulu did not authorize this request.');
  return (path, body, method=body ? 'POST' : 'GET') => request(origin + path, {
    headers:{Authorization:'Bearer ' + token.access_token, 'Content-Type':'application/json'},
    method, body:JSON.stringify(body)
  }, 'Lulu');
}

export async function coverDimensions(env, config, pages) {
  const item = product(config, pages);
  const api = await lulu(env,true);
  const result = await api('/cover-dimensions/', {
    pod_package_id:item.sku, interior_page_count:pages, unit:'pt'
  });
  const width = Number(result.width), height = Number(result.height);
  if (result.unit !== 'pt' || !(width > 0 && width < 2000 && height > 0 && height < 2000))
    fail(502, 'Lulu did not confirm the cover size.');
  return {width, height, unit:'pt'};
}

function secureUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch { return false; }
}

function printFiles(files) {
  if (!secureUrl(files?.cover) || !secureUrl(files?.interior)) fail(500, 'Print files require secure links.');
  return {cover:{source_url:files.cover}, interior:{source_url:files.interior}};
}

export async function validateFiles(env, config, pages, files) {
  const item = product(config, pages);
  const links = printFiles(files);
  const api = await lulu(env,true);
  async function check(kind) {
    const path = '/validate-' + kind + '/';
    const body = {...links[kind], pod_package_id:item.sku};
    if (kind === 'cover') body.interior_page_count = pages;
    let report = await api(path, body);
    for (let attempt = 0; ; attempt++) {
      if (report.status === 'ERROR' || report.errors?.length) fail(422, 'Lulu rejected the ' + kind + ' PDF.');
      if (!Number.isSafeInteger(report.id) || report.id < 1) fail(502, 'Lulu returned no validation reference.');
      if (report.status === 'NORMALIZED' || (kind === 'interior' && report.status === 'VALIDATED')) {
        if (kind === 'interior' && Number(report.page_count) !== pages)
          fail(422, 'Lulu counted a different number of pages in this proof.');
        const packages = report.valid_pod_package_ids;
        if (packages?.length && !packages.some(id => id.replaceAll('.', '') === item.sku.replaceAll('.', '')))
          fail(422, 'Lulu did not approve the selected print format for this PDF.');
        return report.id;
      }
      if (attempt >= (config.book ? 12 : 8)) break;
      await new Promise(resolve => setTimeout(resolve, Math.min(2**attempt,8)*1000));
      report = await api(path + report.id + '/');
    }
    fail(503, 'Lulu needs more time to validate the ' + kind + ' PDF.');
  }
  const [interior,cover] = await Promise.all([check('interior'), check('cover')]);
  return {interior,cover};
}

const stateRequired = new Set('AE AS AU BR CA CN CO CR KY ES FM HK HN ID IN IQ IT JM JP KN KR MX MH MP NR PW PG PF RU SV SO TW UM US VE VI'.split(' '));
function shippingAddress(input) {
  const out = {};
  for (const [name,max] of Object.entries({name:35,street1:30,street2:30,city:30,state_code:3,postcode:64,country_code:2,phone_number:20})) {
    const value = input?.[name] ?? '';
    if (typeof value !== 'string' || value.trim().length > max || /[\u0000-\u001f]/.test(value))
      fail(400, 'Check the ' + name.replaceAll('_',' ') + ' field (up to ' + max + ' characters).');
    if (value.trim()) out[name] = value.trim();
  }
  out.country_code = out.country_code?.toUpperCase();
  if (!out.name || !out.street1 || !out.postcode || !out.city || !/^[A-Z]{2}$/.test(out.country_code || ''))
    fail(400, 'Enter your name, street, city, postal code and two-letter country.');
  if (['BR','CL','MX'].includes(out.country_code))
    fail(422, 'This destination requires a recipient tax ID. Please contact the publisher.');
  if (out.state_code) out.state_code = out.state_code.toUpperCase();
  if ((out.state_code || stateRequired.has(out.country_code)) && !/^[A-Z0-9]{2,3}$/.test(out.state_code || ''))
    fail(400, 'Enter a two- or three-character state or province code.');
  if (!/^\+?[\d\s./()-]{8,20}$/.test(out.phone_number || '') || out.phone_number.replace(/\D/g,'').length < 7)
    fail(400, 'Please enter a phone number the carrier can use.');
  return out;
}

function cents(value) {
  const text = String(value);
  if (!/^\d{1,6}(\.\d+)?$/.test(text)) fail(502, 'Lulu returned an invalid amount.');
  return Math.round(Number(text)*100);
}

export const defaultPolicy = {
  mode:'cost', fixedCents:0, markupBps:0, feeBps:290, feeCents:30, extraCents:0
};

export function pricing(policy = {}) {
  const p = {...defaultPolicy,...policy};
  if (!['cost','fixed','percentage'].includes(p.mode)) fail(400, 'Unknown pricing mode.');
  for (const [key,max] of Object.entries({fixedCents:100000, markupBps:10000, feeBps:2500, feeCents:5000, extraCents:100000}))
    if (!Number.isSafeInteger(p[key]) || p[key]<0 || p[key]>max) fail(400, 'Invalid pricing setting ' + key + '.');
  return p;
}

export function price(cost, policy) {
  const p = pricing(policy);
  if (cost.currency !== 'USD') fail(502, 'The Lulu account must quote in USD.');
  const luluCents = cents(cost.total_cost_incl_tax);
  const shippingCents = cents(cost.shipping_cost?.total_cost_excl_tax);
  const taxCents = cents(cost.total_tax);
  // The inclusive total already contains fulfillment fees, discounts and
  // supplier tax. Do not add the fee again from fulfillment_cost or fees.
  const book = luluCents - shippingCents - taxCents;
  if (book <= 0) fail(502, 'Lulu returned inconsistent prices.');
  const markup = p.mode === 'fixed' ? p.fixedCents :
    p.mode === 'percentage' ? Math.ceil(book*p.markupBps/10000) : 0;
  const proceeds = luluCents + markup + p.extraCents;
  const totalCents = Math.ceil((proceeds+p.feeCents)*10000/(10000-p.feeBps));
  if (totalCents < 50 || totalCents > 99999999) fail(422, 'This total is outside the supported payment range.');
  return {currency:'USD', luluCents, processingCents:totalCents-proceeds,
    bookCents:totalCents-shippingCents-taxCents, shippingCents, taxCents, totalCents};
}

function delivery(first,last) {
  return [...new Set([first,last].filter(value => /^\d{4}-\d{2}-\d{2}/.test(value)).map(s=>s.slice(0,10)))].join(' – ');
}

function copies(config) {
  if (!Number.isSafeInteger(config.quantity) || config.quantity < 1) fail(400, 'Choose a positive number of copies.');
  return config.quantity;
}

export async function quote(env,config,pages,address,policy) {
  const item = product(config,pages);
  const line_items = [{pod_package_id:item.sku, page_count:pages, quantity:copies(config)}];
  const destination = shippingAddress(address);
  const {country_code:country,state_code:state,...other} = destination;
  const api = await lulu(env);
  const methods = await api('/shipping-options/', {
    currency:'USD', line_items, shipping_address:{...other, country, state, is_postbox:/^P\.?\s*O\.?\s*Box\b/i.test(other.street1)}
  });
  if (!Array.isArray(methods)) fail(502, 'Lulu could not confirm delivery methods.');
  const levels = new Map(methods.filter(m => /^[A-Z_]{1,32}$/.test(m.level)).map(m => [m.level,m]));
  if (!levels.size) fail(422, 'No shipping methods were found for this address.');
  const options = await Promise.all([...levels].map(async ([id,method]) => {
    const cost = await api('/print-job-cost-calculations/', {line_items, shipping_address:destination, shipping_option:id});
    const corrections = cost.shipping_address?.suggested_address;
    if (corrections) {
      const change = ['street1','street2','city','state_code','postcode','country_code'].find(key =>
        corrections[key] != null && String(corrections[key]).trim().toUpperCase() !== (destination[key] || '').toUpperCase());
      if (change) fail(422, 'Please confirm the ' + change.replaceAll('_',' ') + ' before ordering. Lulu suggests “' + String(corrections[change]).slice(0,64) + '”.');
    }
    return {id, name:id.replaceAll('_',' '), ...price(cost,policy),
      delivery:delivery(method.min_delivery_date,method.max_delivery_date)};
  }));
  return {options:options.sort((a,b)=>a.totalCents-b.totalCents)};
}

function jobInfo(job) {
  const jobId = job.id;
  const name = job.status?.name;
  if (!Number.isSafeInteger(jobId) || jobId <= 0 || !/^[A-Z_]+$/.test(name || ''))
    fail(502, 'Lulu did not confirm the print job. Check its order reference before retrying.');
  const tracking = [];
  // Some carriers report the same parcel on both the item and its status.
  const lines = [...(job.line_items || job.items || []), ...(job.status.line_item_statuses || [])];
  for (const line of lines) {
    const data = line.status?.messages || line.messages || {};
    const id = String(data.tracking_id || line.tracking_id || '');
    const urls = data.tracking_urls || line.tracking_urls || [];
    const links = Array.isArray(urls) ? urls.filter(secureUrl) : [];
    if (id && !links.length && !tracking.some(item => item.id === id)) tracking.push({id,url:null});
    for (const url of links) {
      if (tracking.some(item => item.url === url)) continue;
      const parcel = tracking.find(item => item.id === id && !item.url);
      if (parcel) parcel.url = url;
      else tracking.push({id,url});
    }
  }
  const dates = job.estimated_shipping_dates || {};
  return {jobId,status:name,tracking,delivery:delivery(dates.arrival_min,dates.arrival_max)};
}

// Close a simulated job before refunding the test charge. Check the
// external reference and state at Lulu before changing anything.
export async function cancelTest(env, order) {
  if (live(env) || order.mode !== 'sandbox' || !order.editionFiles ||
      !Number.isSafeInteger(order.jobId) || order.jobId<=0)
    fail(409, 'Choose a sandbox book with a print job.');
  const api = await lulu(env);
  const path = '/print-jobs/'+order.jobId+'/';
  const job = await api(path);
  if (job.external_id!==order.id || job.id!==order.jobId || job.status?.name!=='UNPAID')
    fail(409, 'Only an unpaid sandbox job for this order can be canceled.');
  const result = await api(path+'status/',{name:'CANCELED'},'PUT');
  if (result.name!=='CANCELED') fail(502,'Reconcile the job before refunding.');
  return {jobId:job.id,status:result.name};
}

export async function status(env, jobId) {
  if (!Number.isSafeInteger(jobId) || jobId <= 0) fail(400, 'Unknown Lulu job.');
  const api = await lulu(env);
  return jobInfo(await api('/print-jobs/' + jobId + '/'));
}

// Lulu's external_id is a reference, not an idempotency key. Only the order
// object may claim submission. A timeout requires reconciliation by reference.
export async function findJob(env, id) {
  const api = await lulu(env);
  const result = await api('/print-jobs/?search=' + encodeURIComponent(id));
  if (result.next || !Array.isArray(result.results)) fail(502, 'Review the Lulu order list manually.');
  const matches = result.results.filter(job => job.external_id === id);
  if (matches.length > 1) fail(409, 'More than one Lulu job has this reference. Review manually.');
  return matches.length ? jobInfo(matches[0]) : null;
}

function contact(email) {
  if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail(400,'Please enter a valid email address.');
  return email;
}

export async function print(env,{id,config,pages,address,email,quote,files}) {
  const item = product(config,pages);
  const body = {
    external_id:id, contact_email:contact(env.LULU_CONTACT_EMAIL), production_delay:120,
    shipping_address:{...shippingAddress(address),email:contact(email)},
    shipping_level:quote.id,
    line_items:[{
      title:config.title || 'The Russell Dynasty', quantity:copies(config), external_id:id,
      printable_normalization:{...printFiles(files),pod_package_id:item.sku}
    }]
  };
  const api = await lulu(env);
  return jobInfo(await api('/print-jobs/',body));
}

function stripeKey(env) {
  const mode = live(env) ? 'live' : 'test';
  if (!new RegExp('^(sk|rk)_' + mode + '_').test(env.STRIPE_SECRET_KEY || ''))
    fail(503, 'Stripe is unavailable for this ordering mode.');
  return env.STRIPE_SECRET_KEY;
}

const stripeVersion = '2026-12-16.endive';
export const paymentEvents = ['checkout.session.completed','checkout.session.async_payment_succeeded'];

// Check the same account used for checkout. Report only the shared endpoint,
// never other destinations or their metadata. No signing secret is returned.
export async function webhookStatus(env) {
  const destination = 'https://history.dog/api/order/stripe';
  const page = await request('https://api.stripe.com/v1/webhook_endpoints?limit=100',{
    method:'GET', headers:{Authorization:'Bearer ' + stripeKey(env),'Stripe-Version':stripeVersion}
  },'Stripe');
  if (!Array.isArray(page.data) || page.has_more)
    fail(502,'Check the full list of destinations in Stripe.');
  const matching = page.data.filter(row=>row.url===destination && row.livemode===live(env));
  const active = matching.filter(row=>row.status==='enabled' && Array.isArray(row.enabled_events));
  const subscribed = active.some(row=>paymentEvents.every(name=>
    row.enabled_events.includes('*') || row.enabled_events.includes(name)));
  return {mode:env.ORDER_MODE,destination,enabled:active.length,subscribed,events:paymentEvents};
}

function stripe(env,path,key,fields) {
  return request('https://api.stripe.com/v1/' + path,{
    method:'POST', body:new URLSearchParams(fields).toString(),
    headers:{Authorization:'Bearer ' + stripeKey(env), 'Idempotency-Key':'history.dog/' + key,
      'Stripe-Version':stripeVersion,'Content-Type':'application/x-www-form-urlencoded'}
  },'Stripe');
}

export async function checkout(env,{id,config,quote,email,successUrl,cancelUrl}) {
  const {currency,bookCents,shippingCents,taxCents,totalCents} = quote;
  if (currency !== 'USD' || ![bookCents,shippingCents,taxCents,totalCents].every(v => Number.isSafeInteger(v) && v>=0)
    || bookCents + shippingCents + taxCents !== totalCents || totalCents < 50)
    fail(409,'Get a fresh price before checking out.');
  const quantity = copies(config);
  const fields = {
    mode:'payment', customer_email:contact(email), client_reference_id:id,
    'metadata[orderId]':id, 'payment_intent_data[metadata][orderId]':id,
    'adaptive_pricing[enabled]':'false', 'allowed_payment_method_types[0]':'card',
    success_url:successUrl, cancel_url:cancelUrl
  };
  // The quote covers the whole run, including volume discounts and flat fees.
  const title = config.title || 'The Russell Dynasty';
  const label = config.draft ? title + ' (rough draft, still partially in progress)' : title;
  const run = label + ' · ' + quantity + (quantity === 1 ? ' copy' : ' copies');
  const lines = [[run,bookCents],['Shipping · ' + quote.name,shippingCents],['Lulu tax',taxCents]];
  lines.filter(([,amount]) => amount > 0).forEach(([name,amount],index) => {
    const line = 'line_items[' + index + ']';
    fields[line+'[quantity]'] = '1';
    fields[line+'[price_data][currency]'] = 'usd';
    fields[line+'[price_data][unit_amount]'] = String(amount);
    fields[line+'[price_data][product_data][name]'] = name;
  });
  const session = await stripe(env,'checkout/sessions','checkout/'+id,fields);
  if (!session.id || session.amount_total !== totalCents || session.currency !== 'usd' ||
      session.livemode !== live(env) || !secureUrl(session.url) || new URL(session.url).hostname !== 'checkout.stripe.com')
    fail(502,'Stripe could not confirm this total. Check the order before retrying.');
  return {id:session.id,url:session.url};
}

// Stripe signs the original bytes. Ignore all signature schemes except v1
// and accept overlapping signatures while the endpoint secret rotates.
export async function verifyWebhook(env,request) {
  const isLive = live(env);
  if (!env.STRIPE_WEBHOOK_SECRET) fail(503,'Payment confirmation is unavailable.');
  const invalid = () => fail(400,'Invalid Stripe delivery.');
  const parts = (request.headers.get('Stripe-Signature') || '').split(',').map(s => s.trim().split('='));
  const timestamps = parts.filter(([key])=>key==='t');
  const timestamp = timestamps[0]?.[1];
  const signatures = parts.filter(([key,value])=>key==='v1' && /^[0-9a-f]{64}$/i.test(value));
  if (timestamps.length!==1 || !/^\d+$/.test(timestamp) || Math.abs(Date.now()/1000-Number(timestamp))>300 ||
      !signatures.length || signatures.length>10) invalid();
  const body = new Uint8Array(await request.arrayBuffer());
  const encoder = new TextEncoder();
  const prefix = encoder.encode(timestamp+'.');
  const signed = new Uint8Array(prefix.length + body.length);
  signed.set(prefix);
  signed.set(body,prefix.length);
  const key = await crypto.subtle.importKey('raw',encoder.encode(env.STRIPE_WEBHOOK_SECRET),
    {name:'HMAC',hash:'SHA-256'},false,['verify']);
  const matches = await Promise.all(signatures.map(([,hex]) => crypto.subtle.verify(
    'HMAC', key, Uint8Array.from(hex.match(/../g), byte=>parseInt(byte,16)), signed)));
  if (!matches.some(Boolean)) invalid();
  let event;
  try { event = JSON.parse(new TextDecoder().decode(body)); }
  catch { invalid(); }
  if (event?.livemode !== isLive || !event.id || !event.type || !event.data?.object) invalid();
  return event;
}

export async function refund(env,{id,paymentIntent}) {
  if (!/^pi_[a-zA-Z0-9]+$/.test(paymentIntent || '')) fail(400,'A verified payment is required.');
  const response = await stripe(env,'refunds','refund/'+id,{
    payment_intent:paymentIntent, 'metadata[orderId]':id
  });
  if (!response.id || !response.status || response.payment_intent !== paymentIntent)
    fail(502,'Check the refund status in Stripe before retrying.');
  return {id:response.id,status:response.status};
}
