// Instant estimates follow the same spreads as book/custom.py. Only the
// generated proof and the server's own quote can proceed to checkout.
export const groups = ['humans','otherAnimals','otherDogs','places'];
export const printChoices = ['binding','color','finish'];
export const personal = ['recipient','dedication','inscription','subtitle'];
export const money = cents => new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
export const format = c => [c.binding, c.color+' color', c.finish].join(' · ');

export function selectedSubjects(config, catalog) {
  return catalog.subjects.filter(({group})=>group==='core' || (groups.includes(group) && (config[group] ?? catalog.groupDefaults?.[group] ?? true)));
}

export function plan(config, catalog, papers) {
  const toc = [];
  let pages = 0;
  function add(title, length=1) {
    if (!length) return;
    toc.push({title, page:pages+1});
    pages += length;
  }

  const subjects = selectedSubjects(config,catalog);
  add('The Russell Dynasty');
  if (config.recipient || config.dedication || config.inscription) {
    pages++; // Archive seal facing the dedication.
    add('Dedication');
  }
  pages++; // Frontispiece.
  add('Contents');
  for (const paper of Object.values(papers)) {
    if (paper.pages) {
      add(paper.title);
      for (const sheet of paper.pages) add(sheet.title);
    } else {
      add(paper.title,2*(1+Object.keys(paper.continuations || {}).length));
    }
  }
  add('The Encyclopedia', Math.ceil(subjects.length/12));
  const seen = new Set();
  for (const subject of subjects) {
    const section = catalog.supplementSections?.[subject.group];
    if (section && !seen.has(section)) {
      if (!seen.size) add('Supplementary Materials');
      add(section);
      seen.add(section);
    }
    add(subject.name, subject.pages ?? 1);
  }
  pages += pages % 2;
  const product = catalog.products.find(p=>printChoices.every(key=>config[key]===p[key]));
  const cost = product && Math.round((product.baseCents + pages * product.pageCents) * config.quantity);
  return {pages, toc, product, cost};
}

// Share a fresh URL from an allowlist. Omit personalization, private proof
// tokens, address fields and anything later added to the form by default.
export function sharedURL(config, origin) {
  const link = new URL('/order', origin);
  const omit = groups.filter(key=>config[key]===false);
  link.searchParams.set('omit', omit.join(','));
  for (const key of ['cover',...printChoices,'quantity']) link.searchParams.set(key, config[key]);
  return link.href;
}

export function startingChoices(catalog, query = new URLSearchParams()) {
  const config = {revision:catalog.revision};
  const omit = (query.get('omit') || '').split(',');
  // Older all-inclusive share links have printing choices and no omit parameter.
  const shared = query.has('omit') || [...printChoices,'cover','quantity'].every(key=>query.has(key));
  for (const key of groups) config[key]=shared ? !omit.includes(key) : (catalog.groupDefaults?.[key] ?? true);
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
