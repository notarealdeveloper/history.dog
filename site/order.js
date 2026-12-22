import './accessibility.js';
import {sections, printChoices, personal, money, plan, sharedURL, startingChoices} from './order-plan.js';
import {showEdition, clearEdition} from './order-proof.js';

const $ = selector=>document.querySelector(selector);
const form = $('#book-form');
const title = document.title;
const groupNav = $('#groups');
const search = $('#name-search');
const controls = form.elements;
const selected = new Set();
const groups = [];
const attempts = new Map();
const names = {paperback:'Paperback',hardcover:'Hardcover',premium:'Premium',standard:'Standard',matte:'Matte',glossy:'Glossy'};
let catalog, active, generating=false, lastEntries=[];
let timer, routeId=0;
const check = (selector,value)=>$(selector).checked=value;

async function api(path, data) {
  const options = {cache:'no-store',redirect:'error'};
  if (data !== undefined) {
    options.method='POST';
    options.headers={'Content-Type':'application/json'};
    options.body=JSON.stringify(data);
  }
  const result = await fetch('/api/order/'+path, options).catch(()=>null);
  if (!result) throw Error('The archive did not respond. Check your connection and try again.');
  const body=await result.json().catch(()=>null);
  if (!result.ok || !body) throw Error(body?.error || 'The book service is unavailable. Please try again later.');
  return body;
}

function element(tag, text, className) {
  const node=document.createElement(tag);
  if (text) node.textContent=text;
  if (className) node.className=className;
  return node;
}
function radio(name, value, title, art) {
  const label=element('label');
  const button=element('input');
  button.type='radio';
  button.name=name;
  button.value=value;
  label.append(button);
  if (art) {
    const image=element('img');
    image.src=art;
    image.alt='';
    label.append(image);
  }
  label.append(title);
  return label;
}
function populateProducts(state) {
  // Narrow the choices in binding, color, finish order so a discontinued
  // combination can never be offered just because both parts still exist.
  let matching=catalog.products;
  for(const key of printChoices){
    const options=[...new Set(matching.map(item=>item[key]))];
    const current=options.includes(state[key]) ? state[key] : options[0];
    const list=$('#'+key);
    if (list.dataset.options!==options.join()) {
      list.dataset.options=options.join();
      list.replaceChildren(...options.map(value=>radio(key,value,names[value] || value)));
    }
    check('input[name="'+key+'"][value="'+CSS.escape(current)+'"]',true);
    matching=matching.filter(item=>item[key]===current);
  }
}
function pick(ids, value) {
  for (const id of ids) {
    if(value) selected.add(id); else selected.delete(id);
  }
  refresh();
}

function subjectRow(person) {
  const row=element('div',null,'subject');
  const label=element('label');
  const box=element('input');
  box.type='checkbox';
  box.setAttribute('aria-label','Include '+person.name);
  box.addEventListener('change',()=>pick([person.id],box.checked));
  label.append(box);
  const link=element('a');
  link.href='/wiki/'+encodeURIComponent(person.id);
  link.target='_blank';
  link.rel='noopener noreferrer';
  const portrait=element('span',null,'likeness');
  portrait.setAttribute('aria-hidden','true');
  // Only the bundled portrait template, never a wiki edit or personal text.
  if (person.thumbnail?.startsWith('<span')) portrait.innerHTML=person.thumbnail;
  else {
    const image=element('img');
    image.alt='';
    image.src=person.thumbnail || '/terrier.svg';
    portrait.append(image);
  }
  link.append(portrait,person.name);
  row.append(label,link);
  return {row,box,person};
}
function category(title, people) {
  const group=element('details');
  const summary=element('summary',title);
  const tally=element('small');
  summary.append(tally);
  const buttons=element('div',null,'group-actions');
  const rows=people.map(subjectRow);
  for (const value of [true,false]) {
    const button=element('button', value?'Select All':'Select None');
    button.type='button';
    button.setAttribute('aria-label',button.textContent+' in '+title);
    button.onclick=()=>pick(rows.filter(({row})=>!row.hidden).map(({person})=>person.id),value);
    buttons.append(button);
  }
  group.open=true;
  group.append(summary,buttons,...rows.map(({row})=>row));
  groupNav.append(group);
  groups.push({group,tally,rows});
}
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
function filter() {
  const term=normalize(search.value);
  let shown=0;
  for(const record of groups) {
    const {group,rows}=record;
    for (const {row,person} of rows) {
      row.hidden=!!term && !normalize(person.name+' '+person.id).includes(term);
      if (!row.hidden) shown++;
    }
    group.hidden=rows.every(({row})=>row.hidden);
    if (term) {
      record.previous ??= group.open;
      group.open=true;
    } else if (record.previous !== undefined) {
      group.open=record.previous;
      delete record.previous;
    }
  }
  $('#matches').textContent = !term ? 'All entries' : shown ? shown+' matching '+(shown===1?'entry':'entries') : 'No matching names';
  for(const button of form.querySelectorAll('[data-subjects]')) {
    button.disabled=!shown;
    button.textContent=button.dataset.subjects==='all' ? (term?'Select Matches':'Select All') : (term?'Clear Matches':'Select None');
  }
}
function availability() {
  const offline=catalog.generating===false;
  $('#generate').hidden=offline;
  $('#press').hidden=!offline;
  $('#original').hidden=!offline;
  $('#availability').textContent=offline ?
    'Custom proofs and printing are paused. You can still choose the contents and share your selection.' :
    !catalog.ordering ? 'Free PDF proofs only. Printed orders are paused.' :
    catalog.mode==='sandbox' ? 'Test checkout only. No real books will ship.' : 'Check a free proof before you pay.';
}
async function checkPress(event) {
  const button=$('#press');
  if(button.hidden || button.disabled || $('#customize').hidden || document.hidden)return;
  button.disabled=true;
  button.textContent='Checking…';
  try {
    const next=await api('catalog');
    if(next.revision!==catalog.revision) {
      const config=current();
      catalog=next;
      groups.length=0;
      for(const el of [groupNav,$('#covers'),controls.quantity])el.replaceChildren();
      init();
      loadConfig(config);
    }else{
      catalog=next;
      availability();
    }
    if(!button.hidden && event.type==='click')$('#availability').scrollIntoView({block:'center'});
  }catch(e){
    $('#availability').textContent=e.message;
  }finally{
    button.disabled=false;
    button.textContent='Check press status';
  }
}
$('#press').onclick=checkPress;
document.addEventListener('visibilitychange',checkPress);

function init() {
  const byCategory=new Map();
  for(const person of catalog.subjects){
    if(!byCategory.has(person.category)) byCategory.set(person.category,[]);
    byCategory.get(person.category).push(person);
  }
  for(const [title,people] of byCategory) category(title,people);
  for(const {id,name,src} of catalog.covers) $('#covers').append(radio('cover',id,name,src));
  for(let i=1;i<=25;i++) controls.quantity.add(new Option(i,i));
  availability();
  if(catalog.contact && /^(mailto:|https:\/\/)/.test(catalog.contact)){
    $('#contact').href=catalog.contact;
    $('#contact').hidden=false;
    $('#contact').textContent='Site feedback';
  }
}

function loadConfig(state) {
  selected.clear();
  for(const id of state.encyclopedia) if(catalog.subjects.some(s=>s.id===id)) selected.add(id);
  for(const key of sections) controls[key].checked=state[key];
  for(const key of personal) controls[key].value=state[key] || '';
  controls.quantity.value=state.quantity;
  const cover=catalog.covers.find(c=>c.id===state.cover) || catalog.covers[0];
  check('input[name=cover][value="'+CSS.escape(cover.id)+'"]',true);
  populateProducts(state);
  search.value='';
  lastEntries=[];
  filter();
  refresh();
}

function current() {
  const state={revision:catalog.revision, quantity:Number(controls.quantity.value)};
  for(const key of sections) state[key]=controls[key].checked;
  for(const key of personal) state[key]=controls[key].value.trim();
  for(const key of ['cover',...printChoices]) state[key]=controls[key].value;
  state.encyclopedia=catalog.subjects.filter(s=>selected.has(s.id)).map(s=>s.id);
  return state;
}

function refresh() {
  const state=current();
  const {pages,toc,product,cost}=plan(state,catalog,stories);
  controls.encyclopedia.checked=selected.size>0;
  $('#tally').textContent=selected.size+' / '+catalog.subjects.length;
  for (const {tally,rows} of groups) {
    let checked=0;
    for (const {box,person} of rows) {
      box.checked=selected.has(person.id);
      if(box.checked) checked++;
    }
    tally.textContent=checked+' / '+rows.length;
  }
  const cover=catalog.covers.find(c=>c.id===state.cover);
  if ($('#jacket').getAttribute('src')!==cover.src) $('#jacket').src=cover.src;
  $('#jacket-subtitle').textContent=state.subtitle;
  const costText=Number.isFinite(cost) ? money(cost) : '—';
  $('#price').textContent=costText;
  $('#length').textContent=pages;
  $('#count').textContent=selected.size;
  $('#format').textContent='6 × 9 in · '+names[state.binding]+' · '+names[state.color]+' color · '+names[state.finish];
  $('#price-note').textContent='For '+state.quantity+(state.quantity===1?' copy':' copies')+', before fees, shipping and tax.';
  $('#condensed').replaceChildren(element('b',pages+' pages'),costText==='—'?'':costText+' est.');
  $('#bottom-summary').textContent=pages ? 'About '+pages+' pages · '+costText+' estimated printing for '+state.quantity+(state.quantity===1?' copy':' copies')+'. Fees, tax and shipping are extra.' : '';
  $('#size-note').textContent=!pages ? 'Choose at least one section or biography.' :
    pages<product.minPages || pages>product.maxPages ?
      'A PDF is available. This binding needs '+product.minPages+'–'+product.maxPages+' pages to print.' : '';
  $('#generate').disabled=generating || !pages;
  $('#show-contents').disabled=!pages;
  $('#toc .contents').replaceChildren(...toc.map(item=>{
    const li=element('li');
    li.append(element('span',item.title),element('span',item.page));
    return li;
  }));
  $('#build-error').hidden=true;
}

function copyDialog(url,privateLink) {
  $('#share-title').textContent=privateLink?'Private link':'Share these choices';
  $('#privacy').textContent=privateLink ?
    'Anyone with this link can see your personalized book and order details. Keep it private.' :
    'The link includes your selections, cover, printing options and quantity. Your personal words and address stay private.';
  $('#link').value=url;
  $('#copied').textContent='';
  $('#share-link').showModal();
}
$('#copy').onclick=async ()=>{
  try {
    await navigator.clipboard.writeText($('#link').value);
    $('#copied').textContent='Link copied.';
  } catch {
    $('#link').select();
    $('#copied').textContent='Copy the selected link.';
  }
};
for(const button of document.querySelectorAll('[data-close]')) button.onclick=()=>button.closest('dialog').close();
$('#share').onclick=()=>copyDialog(sharedURL(current(),location.origin),false);
$('#private-link').onclick=()=>copyDialog(location.href,true);
$('#show-contents').onclick=()=>$('#toc').showModal();
$('#retry').onclick=()=>location.reload();
$('#reset').onclick=()=>{
  if(personal.some(key=>controls[key].value) && !confirm('Reset the whole book and clear your personal words?')) return;
  loadConfig(startingChoices(catalog));
  history.replaceState(null,'','/order');
};
form.querySelectorAll('[data-every]').forEach(button=>button.onclick=()=>{
  const all=button.dataset.every==='all';
  for(const key of sections)controls[key].checked=all;
  lastEntries=[];
  pick(catalog.subjects.map(s=>s.id),all);
});
form.querySelectorAll('[data-subjects]').forEach(button=>button.onclick=()=>{
  pick(groups.flatMap(g=>g.rows).filter(({row})=>!row.hidden).map(({person})=>person.id),button.dataset.subjects==='all');
});
search.oninput=filter;
form.addEventListener('keydown',event=>{
  if (event.key==='Enter' && event.target.tagName==='INPUT') event.preventDefault();
});
form.oninput=event=>{
  const key=event.target.name;
  if(!key) return;
  if(key==='encyclopedia'){
    if(!controls.encyclopedia.checked){
      lastEntries=[...selected];
      selected.clear();
    }else{
      const ids = lastEntries.length?lastEntries:catalog.subjects.map(s=>s.id);
      for (const id of ids) selected.add(id);
    }
  }
  if(printChoices.includes(key)) populateProducts(current());
  refresh();
};

function screen(which) {
  for(const id of ['customize','edition','offline','loading']) $('#'+id).hidden=id!==which;
}
function error(error) {
  $('#problem').textContent=error.message;
  screen('offline');
}
async function attempt(config,reset=false) {
  // Only the digest and a random retry identifier are retained per tab.
  const bytes=new TextEncoder().encode(JSON.stringify(config,Object.keys(config).sort()));
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const key='edition-'+hash;
  if(reset) {
    attempts.delete(key);
    try { sessionStorage.removeItem(key); } catch {}
    return;
  }
  try {
    const previous=sessionStorage.getItem(key);
    if(previous) return previous;
  } catch {}
  const requestId=attempts.get(key) || crypto.randomUUID();
  attempts.set(key,requestId);
  try { sessionStorage.setItem(key,requestId); } catch {}
  return requestId;
}
form.onsubmit=async event=>{
  event.preventDefault();
  if(generating || catalog.generating===false || $('#generate').disabled) return;
  const config=current();
  generating=true;
  $('#generate').disabled=true;
  $('#build-error').hidden=true;
  $('#generate span').textContent='Preparing your book…';
  form.inert=true;
  try {
    const requestId=await attempt(config);
    const result=await api('preview',{...config,requestId});
    if(!result.token) throw Error('We could not start this edition. Please try again.');
    history.pushState(null,'','/order#order='+encodeURIComponent(result.token));
    await route(result);
  } catch(e) {
    $('#build-error').textContent=e.message;
    $('#build-error').hidden=false;
    $('#build-error').scrollIntoView({block:'center'});
  } finally {
    form.inert=false;
    generating=false;
    $('#generate span').textContent='Generate My Book';
    $('#generate').disabled=false;
  }
};
async function back() {
  // An explicit new book after a completed purchase may repeat the same
  // configuration. Retries and returns to a pending checkout keep its ID.
  if(active?.config && ['paid','printing','shipped','refunded'].includes(active.status))
    await attempt(active.config,true);
  history.replaceState(null,'','/order');
  route();
}
$('#change').onclick=back;
$('#refresh').onclick=()=>route();
async function route(initial) {
  const seq=++routeId;
  clearTimeout(timer);
  clearEdition();
  const token=new URLSearchParams(location.hash.slice(1)).get('order');
  if(!token){
    if(active?.config && catalog) loadConfig(active.config);
    active=null;
    document.title=title;
    screen('customize');
    $('#heading').focus({preventScroll:true});
    window.scrollTo(0,0);
    return;
  }
  if(!/^[a-zA-Z0-9_-]{16,200}$/.test(token)) return error(Error('That private order link is incomplete.'));
  screen('loading');
  async function update() {
    try {
      const info=initial || await api(token);
      initial=null;
      if(seq!==routeId) return;
      if(!active || active.token!==token || active.status!==info.status || active.message!==info.message || $('#edition').hidden) {
        active={...info,token};
        const first=$('#edition').hidden;
        screen('edition');
        showEdition(active,catalog,api);
        if(first) {
          $('#edition-title').focus({preventScroll:true});
          window.scrollTo(0,0);
        }
      }
      if(['building','queued','checkout','paid','printing'].includes(info.status))
        timer=setTimeout(update, ['queued','building'].includes(info.status)?3500:30000);
    } catch(e) {
      if(seq===routeId) error(e);
    }
  }
  await update();
}
async function start() {
  try {
    catalog=await api('catalog');
    if(!catalog.covers.length || !catalog.products.length) throw Error('The archive is preparing the next edition. Please try again later.');
    init();
    loadConfig(startingChoices(catalog,new URLSearchParams(location.search)));
    window.addEventListener('hashchange',()=>route());
    window.addEventListener('pageshow',event=>{
      if (event.persisted && location.hash.includes('order=')) route();
    });
    await route();
  } catch(e) {error(e);}
}
start();
