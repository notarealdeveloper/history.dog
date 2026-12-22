import family from './build/wiki-seed.json' with {type:'json'};

const json = JSON.stringify;
const same = (a, b) => json(a) === json(b);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const pageSize = 20;
const maxEntries = 100, maxSubjects = 24;
const photographs = new Set(Object.keys(family.unidentified?.captions ?? {}));
if (family.unidentified?.portrait) photographs.add(family.unidentified.portrait[0] + '.webp');
export const authEnabled = env => String(env.WIKI_AUTH_ENABLED) === 'true';
const reply = (status, data) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});

// Paragraphs have no stable IDs. Merge independent corrections in place
// and keep appended paragraphs. Ambiguous rewrites stay with the reader.
function prose(old, live, next) {
  if (old === live) return next;
  if (!old || !next || next === old || next === live) return live;
  const original = old.split('\n\n'), publicText = live.split('\n\n'), book = next.split('\n\n');
  if (book.length === original.length && publicText.length === original.length)
    return publicText.map((p, i) => p === original[i] ? book[i] : p).join('\n\n');
  if (next.startsWith(old + '\n\n'))
    return [...publicText, ...book.slice(original.length).filter(p => !publicText.includes(p))].join('\n\n');
  return live;
}

// The deployed photographs set the keys and their order. On restore, a
// photograph newer than the selected revision keeps its current caption.
function captions(photos, edits, original = {}) {
  const result = {...photos};
  for (const file of Object.keys(photos)) {
    if (edits?.[file] && edits[file] !== original[file]) result[file] = edits[file];
  }
  return result;
}

// Start with the new edition, including its artwork. Carry public changes
// forward by field and by label, including deliberate deletions.
function merge(old, live, next) {
  if (next.kind === 'unidentified') return next;
  const article = {...next};
  for (const key of ['name', 'role']) {
    if (live[key] !== old[key]) article[key] = live[key];
  }
  if (next.captions) article.captions = captions(next.captions, live.captions, old.captions);
  if (live.identified) article.identified = live.identified;
  if (next.kind === 'human') return article;
  article.lead = prose(old.lead, live.lead, next.lead);
  for (const key of ['facts', 'sections']) {
    const fields = {...next[key]};
    for (const label of new Set([...Object.keys(old[key]), ...Object.keys(live[key])])) {
      if (live[key][label] === old[key][label]) continue;
      if (!Object.hasOwn(live[key], label)) delete fields[label];
      else if (key === 'sections') fields[label] = prose(old.sections[label], live.sections[label], next.sections[label]);
      else fields[label] = live.facts[label];
    }
    article[key] = fields;
  }
  article.references = Object.fromEntries(['lead', ...Object.keys(article.sections)].map(label =>
    [label, next.references[label] ?? live.references[label] ?? []]));
  return article;
}

function text(value, max, single=false) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || (single && value.includes('\n')) ||
      /[\x00-\x08\x0b-\x1f\x7f]/.test(value)) throw Error('Check for empty or overlong fields.');
  if (/(?:https?:\/\/|www\.)/i.test(value)) throw Error('Please leave web addresses out of the article.');
  return value.trim();
}

// Accept text only. Paths, portraits, source IDs and any future manuscript
// metadata come from the server, never from a visitor's JSON.
function edited(current, input) {
  function fields(values, max) {
    if (!object(values) || Object.keys(values).length > 40) throw Error('Use at most 40 facts and 40 sections.');
    return Object.fromEntries(Object.entries(values).map(([key, value]) => {
      if (text(key, 100, true) !== key || key in Object.prototype || key === 'prototype' || key === 'lead')
        throw Error('Please choose a different heading.');
      return [key, text(value, max)];
    }));
  }
  if (!object(input)) throw Error('Missing article.');
  const article = {...current, name:text(input.name, 160, true), role:text(input.role, 500)};
  delete article.alt; // Older revisions stored a separate image description.
  if (current.captions && input.captions !== undefined) {
    if (!object(input.captions)) throw Error('Check the photograph captions.');
    article.captions = {...current.captions};
    for (const [file, value] of Object.entries(input.captions)) {
      if (!Object.hasOwn(current.captions, file)) throw Error('Unknown photograph.');
      article.captions[file] = text(value, 500);
    }
  }
  if (current.kind !== 'human') {
    if (!object(input.references)) throw Error('Missing references.');
    article.facts = fields(input.facts, 1000);
    article.lead = text(input.lead, 12000);
    article.sections = fields(input.sections, 12000);
    const sources = new Set(Object.values(current.references).flat());
    article.references = Object.fromEntries(['lead', ...Object.keys(article.sections)].map(key => {
      const refs = input.references[key];
      if (!Array.isArray(refs) || refs.length > sources.size || !refs.every(id => sources.has(id)))
        throw Error('Check the article citations.');
      return [key, refs];
    }));
  }
  if (new TextEncoder().encode(json(article)).length > 49152) throw Error('Keep the article under 48 KiB.');
  return article;
}

function restored(current, past) {
  // Keep the shared notice and current portrait even for older human revisions.
  if (current.kind === 'human')
    past = {...current, name:past.name, role:past.role, captions:past.captions};
  delete past.alt;
  // Restoring a text revision cannot silently identify or unidentify a subject.
  if (current.identified) past.identified = current.identified;
  else delete past.identified;
  if (current.portrait) past.portrait = current.portrait;
  else delete past.portrait;
  if (current.captions) {
    // Older articles predate the entire Personal Life section.
    if (!past.captions && current.sections['Personal Life'] && !past.sections['Personal Life']) {
      past.sections['Personal Life'] = current.sections['Personal Life'];
      past.references['Personal Life'] = current.references['Personal Life'];
    }
    past.captions = captions(current.captions, past.captions);
  } else delete past.captions;
  return past;
}

function revision({article, ...row}) {
  return {...row, article:JSON.parse(article)};
}

const normalize = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ');

function duplicate(articles, name, except) {
  const key = normalize(name).toLowerCase();
  for (const [slug, article] of Object.entries(articles)) {
    if (slug === except) continue;
    const names = family[slug] ? [slug, family[slug].name, article.name] : [article.name];
    if (names.some(n => normalize(n).toLowerCase() === key))
      return reply(409, {error:'That article already exists.', slug, name:article.name});
  }
}

function entrySlug(articles, name) {
  const stem = name.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^a-z]+/g, '-').slice(0, 48).replace(/^-|-$/g, '') || 'subject';
  const base = 'entry-' + stem;
  let slug = base;
  // Different names can reduce to the same ASCII letters.
  for (let n = 0; Object.hasOwn(articles, slug); n++)
    slug = base + '-' + String.fromCharCode(97 + Math.floor(n / 26), 97 + n % 26);
  return slug;
}

function linkPhotos(article, files, dynamic) {
  if (files.length) article.identified = files;
  else delete article.identified;
  if (dynamic) {
    if (files.length) article.portrait = [files[0].replace(/\.webp$/, ''), 0, 0, 1];
    else delete article.portrait;
  }
}

// One SQLite database for the whole encyclopedia. Only inserts, including
// on restore. The last row for each slug is also its current article.
export class Encyclopedia {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql;
    this.auth = authEnabled(env);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS revisions (
      id INTEGER PRIMARY KEY, slug TEXT NOT NULL, version INTEGER NOT NULL,
      created TEXT NOT NULL, kind TEXT NOT NULL, restored INTEGER,
      article TEXT NOT NULL, seed TEXT, UNIQUE(slug, version))`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS editions ON revisions(slug, version) WHERE seed IS NOT NULL');
    this.sql.exec('CREATE INDEX IF NOT EXISTS entries ON revisions(id) WHERE version=1 AND seed IS NULL');
    for (const [slug, article] of Object.entries(family)) this.publish(slug, article);
  }

  latest(slug) {
    return [...this.sql.exec('SELECT version, article FROM revisions WHERE slug=? ORDER BY version DESC LIMIT 1', slug)][0];
  }

  publish(slug, article) {
    const [last] = this.sql.exec('SELECT seed FROM revisions WHERE slug=? AND seed IS NOT NULL ORDER BY version DESC LIMIT 1', slug);
    const seed = json(article);
    if (last?.seed === seed) return;
    const head = this.latest(slug);
    if (!head) return this.append(slug, 1, 'original', article, null, seed);
    // A first print approval can follow many reader edits. Keep the public
    // head and its version chain, including edits since the approved snapshot.
    const live = JSON.parse(head.article);
    const updated = last ? merge(JSON.parse(last.seed), live, article) : live;
    this.append(slug, head.version + 1, 'repository', updated, null, seed);
  }

  append(slug, version, kind, article, restored=null, seed=null) {
    this.sql.exec('INSERT INTO revisions(slug,version,created,kind,restored,article,seed) VALUES(?,?,?,?,?,?,?)',
      slug, version, new Date().toISOString(), kind, restored, json(article), seed);
  }

  // Reader-created entries start without a manuscript seed. Their first
  // revision establishes both the permanent URL and the creation order.
  slugs(through = Number.MAX_SAFE_INTEGER) {
    const entries = this.sql.exec('SELECT slug FROM revisions WHERE version=1 AND seed IS NULL AND id<=? ORDER BY id', through);
    return [...new Set([...Object.keys(family), ...Array.from(entries, row => row.slug)])];
  }

  read(slug) {
    const row = this.latest(slug);
    const article = JSON.parse(row.article);
    // A new edition can retire a photo without rewriting the public history.
    if (article.identified)
      linkPhotos(article, article.identified.filter(file => photographs.has(file)), !Object.hasOwn(family, slug));
    return {version:row.version, article};
  }

  catalog() {
    const articles = {}, identifications = {};
    for (const slug of this.slugs()) {
      const {article} = this.read(slug);
      articles[slug] = article;
      for (const file of article.identified || []) (identifications[file] ??= []).push(slug);
    }
    return {family:articles, identifications};
  }

  // One append saves both sides of the association, including the first
  // revision of a new subject. The ordinary history export backs it up.
  identify(input) {
    if (!object(input) || !photographs.has(input.file)) return reply(400, {error:'Choose an unidentified photograph.'});
    const {file, remove = false} = input;
    const created = Object.hasOwn(input, 'name');
    if (created === Object.hasOwn(input, 'slug') || typeof remove !== 'boolean' || (created && remove))
      return reply(400, {error:'Choose a single article or enter a new name.'});
    const {family:articles, identifications} = this.catalog();
    let slug = input.slug, version = 0, article;
    if (created) {
      let name;
      try { name = text(normalize(text(input.name, 160, true)), 160, true); }
      catch (error) { return reply(400, {error:error.message}); }
      if (!/[\p{L}\p{N}]/u.test(name)) return reply(400, {error:'Enter a name.'});
      const conflict = duplicate(articles, name);
      if (conflict) return conflict;
      if (Object.keys(articles).length - Object.keys(family).length >= maxEntries)
        return reply(409, {error:'The limit for new articles has been reached.'});
      slug = entrySlug(articles, name);
      article = {kind:'animal', name, role:name, facts:{}, sections:{}, references:{lead:[]},
        lead:'If anyone has any information on the history or whereabouts of ' + name +
          ', please use the Edit button to add the details to this page.'};
    } else {
      if (typeof slug !== 'string' || !Object.hasOwn(articles, slug) || slug === 'unidentified')
        return reply(400, {error:'Select an article from the encyclopedia.'});
      article = articles[slug];
      version = this.latest(slug).version;
    }
    const files = article.identified || [];
    if (files.includes(file) !== remove)
      return reply(409, {slug, name:article.name, error:remove ? 'Already removed.' : 'Already identified.'});
    if (!remove && identifications[file]?.length >= maxSubjects)
      return reply(409, {error:'This photograph already has the maximum number of subjects.'});
    linkPhotos(article, remove ? files.filter(item => item !== file) : [...files, file], !Object.hasOwn(family, slug));
    if (new TextEncoder().encode(json(article)).length > 49152)
      return reply(400, {error:'Keep the article under 48 KiB.'});
    this.append(slug, version + 1, remove ? 'unlink' : 'identify', article);
    return reply(remove ? 200 : 201, {slug, name:article.name, file, created, removed:remove});
  }

  // Pin a high-water mark so a busy wiki can be exported in bounded pages.
  export(params) {
    const after = Number(params.get('after'));
    const [{last}] = this.sql.exec('SELECT max(id) AS last FROM revisions');
    const through = Number(params.get('through') ?? last);
    if (![after, through].every(Number.isSafeInteger) || after < 0 || through > last || after > through)
      return reply(400, {error:'Invalid export range.'});
    const rows = this.sql.exec('SELECT * FROM revisions WHERE id>? AND id<=? ORDER BY id LIMIT ?', after, through, pageSize);
    const items = Array.from(rows, ({seed, ...row}) => ({...revision(row), seed:JSON.parse(seed)}));
    return reply(200, {slugs:this.slugs(through), through, items});
  }

  async fetch(request) {
    const {pathname, searchParams} = new URL(request.url);
    if (pathname === '/api/wiki/export.json') return this.export(searchParams);
    if (pathname === '/api/wiki') return reply(200, this.catalog());
    if (pathname === '/api/wiki/identify')
      return request.method === 'POST' ? this.identify(await request.json()) : reply(405, {error:'Use POST to identify a photograph.'});
    const [, slug, history] = pathname.match(/^\/api\/wiki\/([a-z-]+)(\/history)?$/) || [];
    if (!this.slugs().includes(slug)) return reply(404, {error:'Unknown article.'});
    if (slug === 'unidentified' && request.method === 'POST')
      return reply(405, {error:'Use Identify beside a photograph.'});

    // Finish all awaits before reading the head. The comparison and insert
    // then run in one synchronous turn of this Durable Object.
    const input = request.method === 'POST' ? await request.json() : null;
    const {version, article:current} = this.read(slug), auth = this.auth;
    if (history) {
      const before = Number(searchParams.get('before') ?? (version + 1));
      if (!Number.isSafeInteger(before)) return reply(400, {error:'Invalid history range.'});
      const rows = this.sql.exec(`SELECT version,created,kind,restored,article FROM revisions
        WHERE slug=? AND version<? ORDER BY version DESC LIMIT ?`, slug, before, pageSize + 1);
      const items = Array.from(rows, revision);
      const next = items.length > pageSize ? items.at(-1).version + 1 : null;
      return reply(200, {auth, version, items, next});
    }
    if (!input) return reply(200, {auth, version, article:current});
    if (input.version !== version)
      return reply(409, {error:'Someone saved a newer revision. Copy your changes before reloading.'});
    let article;
    if (Object.hasOwn(input, 'restore')) {
      const [past] = Number.isSafeInteger(input.restore) ?
        this.sql.exec('SELECT article FROM revisions WHERE slug=? AND version=?', slug, input.restore) : [];
      if (!past) return reply(404, {error:'Unknown revision.'});
      article = restored(current, JSON.parse(past.article));
    } else {
      try { article = edited(current, input.article); }
      catch (error) { return reply(400, {error:error.message}); }
    }
    if (same(current, article)) return reply(400, {error:'There are no changes to save.'});
    if (article.name !== current.name) {
      const conflict = duplicate(this.catalog().family, article.name, slug);
      if (conflict) return conflict;
    }
    this.append(slug, version + 1, input.restore ? 'restore' : 'edit', article, input.restore);
    return reply(201, {version:version + 1});
  }
}
