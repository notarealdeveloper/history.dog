'use strict';

const byId = id => document.getElementById(id);
const choose = byId('choose'), delivery = byId('delivery'), review = byId('review');
const next = byId('continue'), submit = byId('request'), error = byId('error');
const variants = ['dynasty', 'dogs', 'animals', 'all'];
const titles = ['The dynasty', 'The dynasty and other dogs', 'The dynasty and Helen Mahan', 'All ten biographies'];
let catalog, manifest, quote, timer;

function selection() {
  return Number(byId('dogs').checked) + 2 * Number(byId('animals').checked);
}

function formatEdition() {
  const selected = selection();
  const variant = variants[selected];
  const print = !catalog || catalog.edition === manifest?.version ? manifest?.variants?.[variant] : null;
  const count = catalog?.variants?.[variant]?.page_count ?? print?.page_count;
  byId('proof').hidden = !/^[a-z]+-[a-f0-9]{12}\.pdf$/.test(print?.interior);
  if (!byId('proof').hidden) byId('proof').href = 'print/' + print.interior;
  byId('pages').textContent = Number.isInteger(count) ? count + ' pages' : '';
  byId('selection').textContent = titles[selected];
}

async function api(path = '', body) {
  let response, data;
  try {
    response = await fetch('/api/wiki/orders' + path, {
      cache:'no-store', redirect:'error', signal:AbortSignal.timeout(40000),
      ...(body ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)} : {})
    });
    data = await response.json();
  } catch {
    throw Error('The archive didn’t respond. Check your connection and try again.');
  }
  if (!response.ok || data.error) throw Error(data.error || 'Please try again.');
  return data;
}

async function load() {
  byId('retry').hidden = next.hidden = true;
  const status = byId('availability');
  status.textContent = 'Checking print availability…';
  try {
    catalog = await api();
    formatEdition();
    const sandbox = catalog.mode === 'sandbox';
    if ((!sandbox && catalog.mode !== 'live') || !catalog.edition) {
      status.textContent = 'Print requests are closed for now. You can still read the complete book using the PDF above.';
      return;
    }
    byId('sandbox').hidden = !sandbox;
    submit.textContent = sandbox ? 'Send test request' : 'Request approval';
    byId('approval').hidden = sandbox;
    next.hidden = false;
    status.textContent = sandbox ? '' : 'The archive owner approves each request. No payment is taken here.';
  } catch (e) {
    status.textContent = e.message;
    byId('retry').hidden = false;
  }
}

function show(section) {
  error.textContent = '';
  for (const panel of document.querySelectorAll('.steps section')) panel.hidden = panel !== section;
  const focus = section.querySelector('h2') || byId('dogs');
  focus.focus({preventScroll:true});
  section.scrollIntoView({block:'nearest'});
}

function changeDetails() {
  clearTimeout(timer);
  quote = null;
  show(delivery);
}

function expire() {
  if (!quote) return;
  const remaining = Date.parse(quote.expires) - Date.now();
  if (remaining > 0) {
    timer = setTimeout(expire, Math.min(remaining, 2147483647));
    return;
  }
  submit.disabled = true;
  byId('edit').textContent = 'Return to delivery';
  byId('until').textContent = 'This quote has expired. Return to delivery for a new quote.';
}

function showQuote(data, order) {
  const amount = Number(data.total);
  if (!data.id || !data.currency || data.total == null || !Number.isFinite(amount) || amount < 0 ||
      !Number.isFinite(Date.parse(data.expires))) throw Error('Please request a new quote.');
  const {quantity, shipping_address:a} = order;
  const shipping = delivery.querySelector('select').selectedOptions[0].textContent;
  byId('edition').textContent = [titles[selection()], byId('pages').textContent,
    quantity + (quantity === 1 ? ' copy' : ' copies')].filter(Boolean).join(' · ');
  byId('recipient').textContent = [shipping, a.name, a.street1, a.street2,
    [a.city, a.state_code, a.postcode, a.country_code].filter(Boolean).join(' '), a.email, a.phone_number]
    .filter(Boolean).join('\n');
  byId('price').textContent = new Intl.NumberFormat(undefined, {
    style:'currency', currency:data.currency, currencyDisplay:'code'
  }).format(amount);
  byId('until').textContent = 'Quote valid until ' + new Date(data.expires).toLocaleString() + '.';
  quote = {id:data.id, expires:data.expires};
  submit.disabled = false;
  byId('edit').textContent = 'Edit details';
  show(review);
  expire();
}

async function getQuote(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const {quantity, shipping_option, ...shipping_address} = Object.fromEntries(new FormData(form));
  for (const key of Object.keys(shipping_address)) {
    shipping_address[key] = shipping_address[key].trim();
    if (key.endsWith('_code')) shipping_address[key] = shipping_address[key].toUpperCase();
  }
  const order = {
    edition:catalog.edition, variant:variants[selection()], quantity:Number(quantity), shipping_address, shipping_option
  };
  const button = form.querySelector('[type=submit]');
  error.textContent = '';
  form.querySelector('fieldset').disabled = true;
  button.textContent = 'Getting quote…';
  try {
    const data = await api('/quote', order);
    if (form.isConnected) showQuote(data, order);
  } catch (e) {
    error.textContent = e.message;
  } finally {
    form.querySelector('fieldset').disabled = false;
    button.textContent = 'Get quote';
  }
}

function clearDetails() {
  clearTimeout(timer);
  quote = null;
  delivery.querySelector('form')?.remove();
  byId('recipient').textContent = '';
  error.textContent = '';
}

async function request() {
  if (!quote || submit.disabled) return;
  if (Date.parse(quote.expires) <= Date.now()) return expire();
  clearTimeout(timer);
  submit.disabled = byId('edit').disabled = true;
  error.textContent = '';
  const label = submit.textContent;
  submit.textContent = 'Sending…';
  try {
    const result = await api('/request', {id:quote.id});
    if (!result.id || result.status !== 'requested') throw Error('The archive couldn’t confirm the request.');
    clearDetails();
    byId('reference').textContent = result.id;
    byId('outcome').textContent = catalog.mode === 'sandbox'
      ? 'The test request is complete. No book will be printed.'
      : 'The archive owner will review your request before printing. No payment has been taken.';
    show(byId('done'));
  } catch (e) {
    error.textContent = e.message;
    submit.disabled = false;
    expire();
  } finally {
    byId('edit').disabled = false;
    submit.textContent = label;
  }
}

next.onclick = () => {
  if (next.hidden) return;
  if (!delivery.querySelector('form')) {
    delivery.append(byId('address').content.cloneNode(true));
    const form = delivery.querySelector('form');
    form.onsubmit = getQuote;
    const country = form.elements.country_code;
    const state = form.elements.state_code;
    country.oninput = () => { state.required = ['US','CA','MX','AU'].includes(country.value.toUpperCase()); };
    country.oninput();
    byId('back').onclick = () => show(choose);
  }
  show(delivery);
};
byId('dogs').onchange = byId('animals').onchange = formatEdition;
byId('edit').onclick = changeDetails;
byId('retry').onclick = load;
submit.onclick = request;
window.addEventListener('pagehide', clearDetails);
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    show(choose);
    load();
  }
});
// The reading copy remains available even if a print proof isn't ready.
fetch('print/manifest.json', {cache:'no-store'}).then(r => r.ok ? r.json() : null)
  .then(data => { manifest = data; formatEdition(); }).catch(() => {});
formatEdition();
load();
