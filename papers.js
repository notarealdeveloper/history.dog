import {checkpoint, recover, selected} from './recovery.js';
import catalog from './site/edit-catalog.json' with {type:'json'};
import {authEnabled} from './encyclopedia.js';
import {maxText} from './site/edit-request.js';

const reply = (status, data) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});
const prefix = '/api/wiki/papers';
const pageSize = 20;
const json = JSON.stringify;

// Match unchanged passages before considering their position. An inserted
// paragraph must not move a correction onto the next line of a letter.
// Unmatched passages remain available in their original revisions.
function reconcile(original, publicCopy, edition, restoring) {
  const result = structuredClone(restoring ?? edition);
  const used = new Set();
  const assigned = new Set();
  function match(compare) {
    original.forEach((field, i) => {
      if (assigned.has(i)) return;
      const found = [];
      edition.forEach((candidate, j) => {
        if (!used.has(j) && compare(field, candidate, i, j)) found.push(j);
      });
      if (found.length !== 1) return;
      const j = found[0];
      assigned.add(i);
      used.add(j);
      if (restoring || field.text !== publicCopy[i].text) result[j].text = publicCopy[i].text;
    });
  }
  match((a, b) => a.text === b.text);
  match((a, b) => a.label === b.label);
  if (original.length === edition.length) match((a, b, i, j) => i === j);
  return result;
}

// A separate instance of the existing SQLite-backed binding, with its own
// table. Nothing in the private suggestion inbox is a public revision.
export class Papers {
  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.sql = ctx.storage.sql;
    this.auth = authEnabled(env);
  }

  setup() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS papers (
      page TEXT NOT NULL, version INTEGER NOT NULL, created TEXT NOT NULL,
      kind TEXT NOT NULL, restored INTEGER, article TEXT NOT NULL, seed TEXT,
      PRIMARY KEY(page,version))`);
    for (const [key, entry] of Object.entries(catalog)) this.publish(key, entry.fields);
    this.recovery = recover(this.ctx, checkpoint(this.sql), ({papers}) => {
      const rows = selected(this.sql, papers, catalog, true);
      if (!rows) return;
      for (const [key, version, article] of rows) {
        const current = this.head(key);
        if (json(current.article) !== json(article))
          this.append(key, current.version + 1, 'restore', article, version);
      }
      return [];
    });
    this.ready = true;
  }

  head(key) {
    const [row] = this.sql.exec('SELECT version,article FROM papers WHERE page=? ORDER BY version DESC LIMIT 1', key);
    return {version:row.version, article:JSON.parse(row.article)};
  }

  append(key, version, kind, article, restored = null, seed = null) {
    this.sql.exec('INSERT INTO papers(page,version,created,kind,restored,article,seed) VALUES (?,?,?,?,?,?,?)',
      key, version, new Date().toISOString(), kind, restored, json(article), seed);
  }

  publish(key, fields) {
    const [previous] = this.sql.exec('SELECT seed FROM papers WHERE page=? AND seed IS NOT NULL ORDER BY version DESC LIMIT 1', key);
    const seed = json(fields);
    if (!previous) return this.append(key, 1, 'original', fields, null, seed);
    if (previous.seed === seed) return;
    const head = this.head(key);
    const article = reconcile(JSON.parse(previous.seed), head.article, fields);
    this.append(key, head.version + 1, 'repository', article, null, seed);
  }

  // Only send changed passages to the homepage. "before" lets an older
  // cached page skip a replacement if its print edition is out of date.
  changes(includeVersions) {
    const pages = {}, versions = includeVersions ? {} : undefined;
    for (const [key, entry] of Object.entries(catalog)) {
      const {article, version} = this.head(key);
      if (versions) versions[key] = version;
      const edits = [];
      article.forEach(({text}, index) => {
        const before = entry.fields[index].text;
        if (text !== before) edits.push({index, before, text});
      });
      if (edits.length) pages[key] = edits;
    }
    return reply(200, {pages, versions, recovery:includeVersions ? this.recovery : undefined});
  }

  async fetch(request) {
    if (!this.ready) this.setup();
    const {pathname, searchParams} = new URL(request.url);
    if (pathname === prefix) return this.changes(searchParams.get('versions') === '1');
    const history = pathname.endsWith('/history');
    const key = pathname.slice(prefix.length + 1).replace(/\/history$/, '');
    if (!Object.hasOwn(catalog, key)) return reply(404, {error:'Unknown paper.'});
    // Check the head and insert synchronously, after reading the request.
    const input = request.method === 'POST' ? await request.json() : null;
    const {version, article} = this.head(key);
    const {auth} = this;
    if (history) {
      const before = Number(searchParams.get('before') ?? version + 1);
      if (!Number.isSafeInteger(before) || before < 1) return reply(400, {error:'Invalid revision number.'});
      const rows = this.sql.exec(`SELECT version,created,kind,restored,article FROM papers
        WHERE page=? AND version<? ORDER BY version DESC LIMIT ?`, key, before, pageSize + 1);
      const items = Array.from(rows, row => ({...row, article:JSON.parse(row.article)}));
      return reply(200, {auth, version, items, next:items.length > pageSize ? items.at(-1).version + 1 : null});
    }
    if (!input) return reply(200, {auth, version, article});
    if (input.version !== version)
      return reply(409, {error:'Someone saved a newer revision. Copy your changes before reloading.'});

    let updated;
    const restore = Object.hasOwn(input, 'restore');
    if (restore) {
      const [past] = Number.isSafeInteger(input.restore) ?
        this.sql.exec('SELECT article FROM papers WHERE page=? AND version=?', key, input.restore) : [];
      if (!past) return reply(404, {error:'Unknown revision.'});
      // Restore the selected text while retaining new passages and labels.
      const [then] = this.sql.exec('SELECT seed FROM papers WHERE page=? AND version<=? AND seed IS NOT NULL ORDER BY version DESC LIMIT 1',
        key, input.restore);
      updated = reconcile(JSON.parse(then.seed), JSON.parse(past.article), catalog[key].fields, article);
    } else {
      const values = input.article;
      if (!Array.isArray(values) || values.length !== article.length)
        return reply(400, {error:'Check the number of passages.'});
      if (!values.every(value => typeof value === 'string' && value.trim() && value.length <= maxText &&
          !/[\x00-\x08\x0b-\x1f\x7f]|https?:\/\/|www\./i.test(value)))
        return reply(400, {error:'Use nonempty passages without web addresses, up to ' + maxText + ' characters each.'});
      updated = article.map((field, i) => ({...field, text:values[i].trim()}));
      if (new TextEncoder().encode(json(updated)).length > 49152)
        return reply(400, {error:'Please shorten this paper to less than 48 KiB.'});
    }
    if (json(article) === json(updated)) return reply(400, {error:'There are no changes to save.'});
    this.append(key, version + 1, restore ? 'restore' : 'edit', updated, restore ? input.restore : null);
    return reply(201, {version:version + 1});
  }
}
