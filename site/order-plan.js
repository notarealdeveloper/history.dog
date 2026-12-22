// Instant estimates follow the same spreads as book/custom.py. Only the
// generated proof and the server's own quote can proceed to checkout.
export const sections = ['narrative','photographs','diaries','comics'];
export const printChoices = ['binding','color','finish'];
export const personal = ['recipient','dedication','inscription','subtitle'];
export const money = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export const format = c => [c.binding, c.color+' color', c.finish].join(' · ');

export function plan(config, catalog, papers) {
  const toc = [];
  let pages = 0;
  function add(title, length=1) {
    if (!length) return;
    toc.push({title, page:pages+1});
    pages += length;
  }

  const {narrative, photographs, diaries, comics, encyclopedia} = config;
  const subjects = catalog.subjects.filter(person=>encyclopedia.includes(person.id));
  const spread = Number(photographs) + Number(narrative);
  if (!spread && !diaries && !comics && !subjects.length) return {pages, toc};
  add('The Russell Dynasty');
  if (config.recipient || config.dedication || config.inscription) {
    pages++; // Archive seal facing the dedication.
    add('Dedication');
  }
  pages++; // Frontispiece or imprint.
  add('Contents');
  for(const [key,paper] of Object.entries(papers)){
    if(key==='album'){
      if(photographs) add(paper.title,2);
    }else if(paper.pages){
      if(comics){
        add(paper.title);
        for(const sheet of paper.pages) add(sheet.title);
      }
    }else if(paper.card){
      if(diaries) add(paper.title,photographs?2:1);
    }else if(paper.owner){
      if(diaries) add(paper.title,2);
    }else{
      add(paper.title,spread*(1+Object.keys(paper.continuations || {}).length));
    }
  }
  add('The Encyclopedia', Math.ceil(subjects.length/12));
  for (const person of subjects) add(person.name);
  pages += pages % 2;
  const product = catalog.products.find(p=>printChoices.every(key=>config[key]===p[key]));
  const cost = product && Math.round((product.baseCents + pages * product.pageCents) * config.quantity);
  return {pages, toc, product, cost};
}

// Share a fresh URL from an allowlist. Omit personalization, private proof
// tokens, address fields and anything later added to the form by default.
export function sharedURL(config, origin) {
  const link = new URL('/order', origin);
  link.searchParams.set('include', config.encyclopedia.join(','));
  link.searchParams.set('sections', sections.filter(key=>config[key]).join(','));
  for (const key of ['cover',...printChoices,'quantity']) link.searchParams.set(key, config[key]);
  return link.href;
}

export function startingChoices(catalog, query = new URLSearchParams()) {
  const config = {revision:catalog.revision};
  const has = (key,name) => !query.has(key) || query.get(key).split(',').includes(name);
  config.encyclopedia = catalog.subjects.map(s=>s.id).filter(id=>has('include',id));
  for (const key of sections) config[key]=has('sections',key);
  for (const key of personal) config[key]='';
  config.cover = [query.get('cover'),'original',catalog.covers[0].id].find(id=>catalog.covers.some(c=>c.id===id));
  const defaults = {binding:'hardcover', color:'premium', finish:'matte'};
  let products=catalog.products;
  for (const key of printChoices) {
    config[key]=[query.get(key),defaults[key],products[0][key]].find(v=>products.some(p=>p[key]===v));
    products=products.filter(p=>p[key]===config[key]);
  }
  const copies = Number(query.get('quantity'));
  config.quantity = Number.isSafeInteger(copies) && copies>=1 && copies<=25 ? copies : 1;
  return config;
}
