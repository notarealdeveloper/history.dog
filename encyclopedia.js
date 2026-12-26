import {checkpoint, recover, selected} from './recovery.js';
import {jpegHeader, orientImage} from './orientation.js';
import {cleanJPEG} from './photos.js';
import {captionParts} from './site/caption-links.js';
import reviewed from './group-photos.json' with {type:'json'};
import groupTitles from './group-titles.json' with {type:'json'};
import reviewedPublications from './reviewed-publications.json' with {type:'json'};
import groupAlbums from './book/group-albums.json' with {type:'json'};
import family from './build/wiki-seed.json' with {type:'json'};

const json = JSON.stringify;
const same = (a, b) => json(a) === json(b);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const onlyKeys = (value, keys) => object(value) && Object.keys(value).every(key => keys.includes(key));
const pageSize = 20;
const maxEntries = 100, maxSubjects = 24;
const MiB = 1024 * 1024;
const maxPhotoBytes = 512 * MiB, maxDatabaseBytes = 720 * MiB, maxPhotos = 4096;
// Use the full snapshots and Personal Life galleries, never cropped artwork.
// Record the original sitters so placing a marker can reuse a printed link.
const photographs = new Map();
for (const [slug, article] of Object.entries(family)) {
  const files = Object.keys(article.captions || {});
  if (article.portrait && ['human','animal','place','unidentified'].includes(article.kind))
    files.push(article.portrait[0] + '.webp');
  for (const file of files) {
    if (!photographs.has(file)) photographs.set(file, new Set());
    if (slug !== 'unidentified') photographs.get(file).add(slug);
  }
}
const coordinate = n => Number.isFinite(n) && n >= 0 && n <= 1;
export const authEnabled = env => String(env.WIKI_AUTH_ENABLED) === 'true';
const reply = (status, data) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});
const photoConflict = () => reply(409, {error:'Someone changed this photo. Reload to see the latest version.'});
const legacyPrompt = 'If anyone has any information on the history or whereabouts of [[Name]], please use the Edit button to add the details to this page.';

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
  if (live.summary !== old.summary) {
    if (live.summary) article.summary = live.summary;
    else delete article.summary;
  }
  if (next.captions) article.captions = captions(next.captions, live.captions, old.captions);
  // A reader-linked photo can become the permanent portrait in a new
  // edition. Don't leave a second, removable link to the same photograph.
  if (live.identified) {
    const originals = photoFiles(next);
    linkPhotos(article, live.identified.filter(file => !originals.has(file)), false);
  }
  const human = next.kind === 'human';
  for (const key of human ? ['facts'] : ['facts', 'sections']) {
    const fields = {...next[key]};
    for (const label of new Set([...Object.keys(old[key]), ...Object.keys(live[key])])) {
      if (live[key][label] === old[key][label]) continue;
      if (!Object.hasOwn(live[key], label)) delete fields[label];
      else if (key === 'sections') fields[label] = prose(old.sections[label], live.sections[label], next.sections[label]);
      else fields[label] = live.facts[label];
    }
    article[key] = fields;
  }
  if (human) return article;
  article.lead = prose(old.lead, live.lead, next.lead);
  article.references = Object.fromEntries(['lead', ...Object.keys(article.sections)].map(label =>
    [label, next.references[label] ?? live.references[label] ?? []]));
  return article;
}

function text(value, max, single=false, linkField) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || (single && value.includes('\n')) ||
      /[\x00-\x08\x0b-\x1f\x7f]/.test(value)) throw Error('Check for empty or overlong fields.');
  const visible = linkField ? captionParts(value, linkField).map(part => part.text).join('') : value;
  if (/(?:https?:\/\/|www\.)/i.test(visible)) throw Error('Please leave web addresses out of the article.');
  return value.trim();
}

const captionText = value => text(value, 500, false, 'caption');

// Orientation snapshots are derived from the photograph index. They should
// never use up an article's text budget or prevent someone removing a tag.
const tooLarge = article => new TextEncoder().encode(json({...article, rotations:undefined})).length > 49152;

// Accept text only. Paths, portraits, source IDs and any future manuscript
// metadata come from the server, never from a visitor's JSON.
function edited(current, input) {
  function fields(values, max, linkField) {
    if (!object(values) || Object.keys(values).length > 40) throw Error('Use at most 40 facts and 40 sections.');
    return Object.fromEntries(Object.entries(values).map(([key, value]) => {
      if (text(key, 100, true) !== key || key in Object.prototype || key === 'prototype' || key === 'lead')
        throw Error('Please choose a different heading.');
      return [key, text(value, max, false, linkField)];
    }));
  }
  if (!object(input)) throw Error('Missing article.');
  const article = {...current, name:text(input.name, 160, true), role:captionText(input.role)};
  if (input.summary !== undefined) {
    if (typeof input.summary === 'string' && input.summary.length <= 500 && !input.summary.trim()) delete article.summary;
    else article.summary = text(input.summary, 500);
  }
  delete article.alt; // Older revisions stored a separate image description.
  if (current.captions && input.captions !== undefined) {
    if (!object(input.captions)) throw Error('Check the photograph captions.');
    article.captions = {...current.captions};
    for (const [file, value] of Object.entries(input.captions)) {
      if (!Object.hasOwn(current.captions, file)) throw Error('Unknown photograph.');
      article.captions[file] = captionText(value);
    }
  }
  // Older human editors could send only a name and photo descriptions.
  if (current.kind !== 'human' || input.facts !== undefined) article.facts = fields(input.facts, 1000, 'fact');
  if (current.kind !== 'human') {
    if (!object(input.references)) throw Error('Missing references.');
    // A banner is not article text. Saving a fact alone needs no introduction.
    const stub = !current.lead || current.lead === legacyPrompt;
    article.lead = stub && input.lead === '' ? '' : text(input.lead, 12000);
    article.sections = fields(input.sections, 12000);
    const sources = new Set(Object.values(current.references).flat());
    article.references = Object.fromEntries(['lead', ...Object.keys(article.sections)].map(key => {
      const refs = input.references[key];
      if (!Array.isArray(refs) || refs.length > sources.size || !refs.every(id => sources.has(id)))
        throw Error('Check the article citations.');
      return [key, refs];
    }));
  }
  if (tooLarge(article)) throw Error('Keep the article under 48 KiB.');
  return article;
}

function restored(current, past) {
  // Older human revisions may include a retired introduction or photograph.
  if (current.kind === 'human')
    past = {...current, name:past.name, role:past.role, summary:past.summary, captions:past.captions,
      facts:past.facts ?? {}};
  delete past.alt;
  if (current.reference) past.reference = current.reference;
  else delete past.reference;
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

function entrySlug(aliases, articles, name) {
  const stem = name.normalize('NFD').toLowerCase().replace(/\p{M}/gu, '')
    .replace(/[^a-z]+/g, '-').slice(0, 48).replace(/^-|-$/g, '') || 'subject';
  const base = 'entry-' + stem;
  let slug = base;
  // Different names can reduce to the same ASCII letters.
  for (let n = 0; aliases.has(slug) || Object.hasOwn(articles, slug); n++)
    slug = base + '-' + String.fromCharCode(97 + Math.floor(n / 26), 97 + n % 26);
  return slug;
}

const helenWagon = 'upload-d435b9b9-9ee6-47e4-8422-f8deecb4f3cb.jpg';
const groupUpload = 'upload-bcd00afd-7dbe-4215-87b5-295c34aca78f.jpg';
const unknown = name => !name || /^(?:unidentified|unknown|unnamed)\b|^[\w -]+#\s*\d+$|^\?+$/i.test(name);
const groupName = name => /^(?:unidentified|unknown|unnamed) (?:group|humans|people|animals|dogs)(?: #?\d+)?$/i.test(normalize(name));
const groupError = () => reply(400, {error:'Use Edit on the photo to put a spot on each person or animal in the group.'});

function sectionRank({kind, facts} = {}) {
  if (kind === 'place') return 4;
  if (kind === 'human') return 2;
  if (!kind || kind === 'russell') return 0;
  if (kind === 'dog' || /^dog$/i.test(facts?.Species)) return /\bjack[ -]russell\b/i.test(facts?.Breed) ? 0 : 1;
  return 3;
}

// Current pins describe the photograph. Album ownership supplies the subjects
// for older photos. A dog stays in the dog collection even with other sitters.
function classifyPhotos({family:articles, spots}) {
  const subjects = new Map([...photographs].map(([file, owners]) => [file, new Set(owners)]));
  for (const [slug, article] of Object.entries(articles)) {
    for (const file of article.identified || []) {
      if (!subjects.has(file)) subjects.set(file, new Set());
      subjects.get(file).add(slug);
    }
  }
  const groups = {}, galleryOnly = [], photoSections = {};
  for (const file of new Set([...subjects.keys(), ...Object.keys(spots)])) {
    const points = spots[file]?.points || [], owners = [...(subjects.get(file) || [])];
    const sitters = points.length ? points.map(point => articles[point.slug] || point) : owners.map(slug => articles[slug]);
    if (sitters.length) {
      const rank = Math.min(...sitters.map(sectionRank));
      photoSections[file] = ['core','otherDogs','humans','otherAnimals','places'][rank];
    }
    const reviewedGroup = Object.hasOwn(reviewed, file) || file === groupUpload;
    if (!reviewedGroup && owners.length < 2) {
      if (points.length < 2) continue;
      // Oscar alone in the woods. Keep the reader's unlabelled dot on the
      // ground, but don't count it as another subject unless moved or named.
      if (file === 'upload-fdb4a141-ec5c-4a50-b06a-d19994d6e268.jpg' && points.length === 2 &&
          points.some(p => p.kind === 'dog' && !p.label && Math.round(p.x*10000) === 571 && Math.round(p.y*10000) === 9655))
        continue;
    }
    const complete = points.length ? points.length >= 2 &&
      points.every(point => !unknown(articles[point.slug]?.name || point.label)) :
      !reviewedGroup && owners.every(slug => !unknown(articles[slug].name));
    groups[file] = {section:photoSections[file] || 'otherAnimals', complete};
    if (Object.hasOwn(groupTitles, file)) groups[file].title = groupTitles[file];
  }
  for (const [slug, article] of Object.entries(articles)) {
    if (slug === 'unidentified') continue;
    const files = [...photoFiles(article)];
    if (files.length && unknown(article.name) && files.every(file => groups[file])) galleryOnly.push(slug);
    // Printed portraits carry source captions. The reader moves those into
    // galleries, while new profiles can simply use their first solo photo.
    if (!Object.hasOwn(family, slug)) linkPhotos(article, article.identified || [], true, groups);
  }
  return {groups, galleryOnly, photoSections};
}

function linkPhotos(article, files, dynamic, groups = {}) {
  if (files.length) article.identified = files;
  else delete article.identified;
  if (dynamic) {
    const solo = files.find(file => !groups[file]);
    if (solo) article.portrait = [solo.replace(/\.(webp|jpg)$/, ''), 0, 0, 1];
    else delete article.portrait;
  }
}

// Signed prints and crops of the group portraits are fixed artwork. A
// reader-created page's main photograph is already in its identified list.
function photoFiles(article) {
  const files = new Set([...Object.keys(article.captions ?? {}), ...(article.identified ?? [])]);
  const [stem, x, y, scale] = article.portrait ?? [];
  if (['human','animal','dog','place','unidentified'].includes(article.kind) &&
      x === 0 && y === 0 && scale === 1 && !stem.startsWith('upload-')) files.add(stem + '.webp');
  return files;
}

// Compare just the field the reader saw. Preserve concurrent changes to
// other parts of the article, including an updated name or unrelated tags.
// Shared text belongs to the photo. An album's own captions remain part of
// its article, so an editor can compare and restore them in History.
function prepareCaption(articles, file, caption, change) {
  if (!onlyKeys(change, ['slug','from','to']) || typeof change.slug !== 'string' ||
      typeof change.from !== 'string' || !Object.hasOwn(articles, change.slug))
    return reply(400, {error:'Choose a photograph caption on this page.'});
  const {slug, from, to} = change;
  try {
    if (slug === 'unidentified') {
      if (from !== (caption || '')) return photoConflict();
      return {caption:to === '' ? undefined : captionText(to)};
    }
    const article = articles[slug];
    const primary = article.portrait?.[0] === file.replace(/\.(webp|jpg)$/, '') && photoFiles(article).has(file);
    if (!primary && !Object.hasOwn(article.captions || {}, file))
      return reply(400, {error:'Choose a photograph caption on this page.'});
    const target = primary ? article : article.captions, key = primary ? 'role' : file;
    if (from !== target[key]) return photoConflict();
    target[key] = captionText(to);
    if (tooLarge(article)) return reply(400, {error:'Keep the article under 48 KiB.'});
    return target[key] === from ? {caption} : {caption, slug};
  } catch (error) { return reply(400, {error:error.message}); }
}

// One SQLite database for the whole encyclopedia. Revisions are append-only,
// including on restore. The last row for each slug is its current article.
export class Encyclopedia {
  constructor(ctx, env) {
    this.assets = env.ASSETS;
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.auth = authEnabled(env);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS revisions (
      id INTEGER PRIMARY KEY, slug TEXT NOT NULL, version INTEGER NOT NULL,
      created TEXT NOT NULL, kind TEXT NOT NULL, restored INTEGER,
      article TEXT NOT NULL, seed TEXT, UNIQUE(slug, version))`);
    this.sql.exec('CREATE INDEX IF NOT EXISTS editions ON revisions(slug, version) WHERE seed IS NOT NULL');
    this.sql.exec('CREATE INDEX IF NOT EXISTS entries ON revisions(id) WHERE version=1 AND seed IS NULL');
    this.sql.exec('CREATE TABLE IF NOT EXISTS photos (id INTEGER PRIMARY KEY, file TEXT UNIQUE NOT NULL, size INTEGER NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS photo_parts (file TEXT, part INTEGER, data BLOB NOT NULL, PRIMARY KEY(file, part))');
    this.sql.exec(`CREATE TABLE IF NOT EXISTS spot_revisions (
      id INTEGER PRIMARY KEY, file TEXT NOT NULL, version INTEGER NOT NULL,
      created TEXT NOT NULL, points TEXT NOT NULL, caption TEXT, UNIQUE(file, version))`);
    // Existing spot revisions predate captions on uploads and linked photos.
    if (![...this.sql.exec('PRAGMA table_info(spot_revisions)')].some(row => row.name === 'caption'))
      this.sql.exec('ALTER TABLE spot_revisions ADD COLUMN caption TEXT');
    this.sql.exec('CREATE TABLE IF NOT EXISTS photo_rotations (file TEXT PRIMARY KEY, angle INTEGER NOT NULL CHECK(angle IN (90,180,270)))');
    // Cache only the bounded index, never the image data. Linked photos
    // can then be resolved in memory during an encyclopedia search.
    const previous = checkpoint(this.sql);
    this.hidden = new Set(previous ? JSON.parse(previous.hidden) : []);
    this.uploads = new Map();
    this.photoCount = 0;
    this.photoBytes = 0;
    for (const {file, size} of this.sql.exec('SELECT file, size FROM photos ORDER BY id')) {
      if (!this.hidden.has(file)) this.uploads.set(file, size);
      this.photoCount++;
      this.photoBytes += size;
    }
    // One sparse entry per known photograph, independent of its current tags.
    this.angles = new Map(Array.from(this.sql.exec('SELECT file, angle FROM photo_rotations'), row => [row.file, row.angle]));
    this.loadNames();
    for (const [slug, article] of Object.entries(family)) this.publish(slug, article);
    this.retireDuplicateHelen();
    this.reviewGroups();
    this.publishBibliographies();
    this.recovery = recover(ctx, previous, plan => this.recover(plan));
  }

  publishBibliographies() {
    for (const [slug, {photo, links}] of Object.entries(reviewedPublications)) {
      const head = this.latest(slug);
      if (!head || this.hidden.has(slug) || this.retired.has(slug)) continue;
      // Preserve every later edit and restore, including removal of all sources.
      const [published] = this.sql.exec("SELECT 1 FROM revisions WHERE slug=? AND kind='bibliography' LIMIT 1", slug);
      if (published) continue;
      const article = JSON.parse(head.article);
      if (!article.identified?.includes(photo)) continue;
      const facts = article.facts;
      const cited = new Set(Object.values(facts).flatMap(value => captionParts(value, 'fact').map(part => part.href)));
      for (const [label, [title, href]] of Object.entries(links)) {
        if (!Object.hasOwn(facts, label) && !cited.has(href)) facts[label] = `[${title}](${href})`;
      }
      this.append(slug, head.version + 1, 'bibliography', article);
    }
  }

  recover({wiki, uploads, rotations, spots}) {
    const rows = selected(this.sql, wiki, family);
    const all = new Map(Array.from(this.sql.exec('SELECT file, size FROM photos ORDER BY id'), row => [row.file, row.size]));
    if (!rows || uploads.some(file => !all.has(file)) || rows.some(([slug]) => this.retired.has(slug))) return;
    const tags = new Map();
    for (const [file, version] of Object.entries(spots)) {
      const [row] = this.sql.exec('SELECT points, caption FROM spot_revisions WHERE file=? AND version=?', file, version);
      if (!row) return;
      tags.set(file, {points:JSON.parse(row.points), caption:row.caption || undefined});
    }

    // Keep every original, including hidden photos. Rotate their stored
    // headers before switching the visible index. Quotas count all bytes.
    this.uploads = all;
    const changes = new Map();
    for (const file of new Set([...this.angles.keys(), ...Object.keys(rotations)])) {
      const angle = rotations[file] ?? 0;
      if (this.photoAngle(file) !== angle) changes.set(file, angle);
    }
    this.angles = this.rotate(changes);
    const visible = new Set(uploads);
    this.hidden = new Set(this.slugs(undefined, true).filter(slug => !Object.hasOwn(wiki, slug)));
    for (const file of all.keys()) if (!visible.has(file)) {
      this.hidden.add(file);
      this.uploads.delete(file);
    }
    for (const [file, current] of Object.entries(this.spots())) {
      const {points, caption} = tags.get(file) ?? {points:[]};
      if (!same(current.points, points) || current.caption !== caption)
        this.appendSpots(file, current.version + 1, points, caption);
    }
    for (const [slug, version, article] of rows) {
      const current = this.latest(slug);
      if (current.article !== json(this.oriented(article, this.angles)))
        this.append(slug, current.version + 1, 'restore', article, version);
    }
    this.loadNames();
    return [...this.hidden];
  }

  reviewGroups() {
    // Append the source to the reviewed revision only. Later edits, including
    // removal of the link, must survive every subsequent deployment.
    const group = this.latestSpots(groupUpload);
    if (group.version === 3 && group.caption?.includes('Zac Hanson.') &&
        group.caption.endsWith('after leaving major labels.')) {
      this.appendSpots(groupUpload, group.version + 1, group.points, group.caption +
        ' A collection of evidence for this identification is available [here](https://youtu.be/NHozn0YXAeE?is=dpNnOmvri67jgJEx).');
    }

    // An early upload used one article for three humans. Preserve the
    // original dots, the file and all revisions. Old links open the photo.
    const slug = 'entry-unidentified-humans';
    if (this.paths[slug] === 'unidentified-humans') {
      const {article, version} = this.read(slug);
      const {points} = this.latestSpots(groupUpload);
      if (article.name === 'Unidentified Humans' && same(article.identified, [groupUpload]) &&
          points.length > 1 && points.every(point => point.slug !== slug)) {
        this.append(slug, version + 1, 'retire', {name:article.name, redirect:'unidentified', file:groupUpload});
        this.loadNames();
      }
    }
    // Seed only untouched files. A caption-only edit or Helen's earlier
    // unlink may already have written an empty photo revision. Never undo
    // a reader's placement, move or intentional removal on redeploy.
    const pending = Object.keys(reviewed).filter(file =>
      (photographs.has(file) || this.uploads.has(file)) &&
      ![...this.sql.exec('SELECT 1 FROM spot_revisions WHERE file=? AND json_array_length(points)>0 LIMIT 1', file)].length);
    if (!pending.length) return;
    const {family:articles, galleryOnly} = this.catalog();
    this.storage.transactionSync(() => {
      for (const file of pending) {
        const current = this.latestSpots(file);
        const points = reviewed[file].map(point => galleryOnly.includes(point.slug)
          ? {x:point.x, y:point.y, kind:articles[point.slug].kind} : point);
        this.appendSpots(file, current.version + 1, points, current.caption);
        // The family identified Helen in this photo, without specifying
        // which rider is Helen. Link the album without guessing a dot.
        if (file === helenWagon && !articles.helen.identified?.includes(file)) {
          const {article, version} = this.read('helen');
          linkPhotos(article, [...(article.identified || []), file], false);
          this.append('helen', version + 1, 'identify', article);
        }
      }
    });
  }

  // An upload was renamed after Helen's original article had been numbered.
  // Its one photograph was already unlinked. Only retire that empty revision,
  // never another sitter who happens to have the same name or a similar URL.
  retireDuplicateHelen() {
    const slug = 'entry-unidentified-horse-and-humans-and-dogs';
    if (this.paths[slug] !== 'helen-mahan-2' || this.aliases.get('helen-mahan') !== 'helen') return;
    const duplicate = this.read(slug);
    const {article, version} = this.read('helen');
    if (duplicate.version !== 3 || duplicate.article.name !== 'Helen Mahan' ||
        duplicate.article.identified?.length || duplicate.article.portrait ||
        article.name !== 'Unidentified Human #1') return;
    this.storage.transactionSync(() => {
      this.append(slug, duplicate.version + 1, 'retire', {name:duplicate.article.name, redirect:'helen'});
      this.append('helen', version + 1, 'edit', {...article, name:'Helen Mahan'});
    });
    this.loadNames();
  }

  loadNames() {
    // Revision order decides who first used a spelling. Replaying the names
    // keeps every old link working after a cold start, an export or a restore.
    // Reserve the original static and reader IDs before allocating public URLs.
    this.retired = new Map();
    this.photoRedirects = new Map();
    this.aliases = new Map(this.slugs(undefined, true).map(slug => [slug, slug]));
    // Both bookmarks for the retired wagon entry follow the surviving
    // article's current name. Its old revisions stay in the archive.
    this.aliases.set('rope-holder', 'wagon-rider');
    this.aliases.set('unidentified-human-7', 'wagon-rider');
    this.paths = Object.create(null);
    const names = this.sql.exec(`SELECT id, slug, json_extract(article,'$.name') AS name,
      CASE WHEN kind='retire' THEN json_extract(article,'$.redirect') END AS redirect,
      json_extract(article,'$.file') AS file, json_extract(seed,'$.name') AS published FROM revisions ORDER BY id`);
    for (const {id, slug, name, published, redirect, file} of names) {
      if (redirect) {
        // Replay earlier claims first so later names keep their original URLs.
        this.retired.set(slug, id);
        for (const [path, owner] of this.aliases)
          if (owner === slug) {
            this.aliases.set(path, redirect);
            if (file) this.photoRedirects.set(path, file);
          }
        delete this.paths[slug];
      } else if (this.aliases.get(slug) === slug) this.recordName(slug, name, published);
    }
    // Reserve hidden names so a later upload cannot reuse their history.
    for (const slug of this.hidden) if (!Object.hasOwn(family, slug)) delete this.paths[slug];
  }

  recordName(slug, name, published) {
    this.aliases.set(slug, slug);
    if (Object.hasOwn(family, slug) && !['human','animal'].includes(family[slug].kind)) {
      this.paths[slug] = slug;
      return;
    }
    const claim = label => {
      const base = label.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || slug;
      let path = base;
      for (let suffix = 2; ['entry','index','brother'].includes(path) ||
        (this.aliases.has(path) && this.aliases.get(path) !== slug); suffix++)
        path = base + '-' + suffix;
      this.aliases.set(path, slug);
      return path;
    };
    if (published && published !== name) claim(published);
    this.paths[slug] = claim(name);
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
    if (article.reference) updated.reference = article.reference;
    this.append(slug, head.version + 1, 'repository', updated, null, seed);
  }

  photoAngle(file) {
    return this.angles.get(file) ?? 0;
  }

  files(article) {
    const files = photoFiles(article);
    if (article.kind === 'unidentified') for (const file of this.uploads.keys()) files.add(file);
    return files;
  }

  // Freeze the angles visible on this page into each revision. Adding a tag
  // or publishing a new edition inherits the photograph's current angle.
  oriented(article, angles) {
    if (!angles.size && !article.rotations) return article;
    const copy = {...article};
    delete copy.rotations;
    for (const file of this.files(article))
      if (angles.has(file)) (copy.rotations ??= {})[file] = angles.get(file);
    return copy;
  }

  append(slug, version, kind, article, restored=null, seed=null, angles=this.angles) {
    this.sql.exec('INSERT INTO revisions(slug,version,created,kind,restored,article,seed) VALUES(?,?,?,?,?,?,?)',
      slug, version, new Date().toISOString(), kind, restored, json(this.oriented(article, angles)), seed);
    this.recordName(slug, article.name, seed && JSON.parse(seed).name);
  }

  // The caller commits the JPEG headers, the index and the page revisions
  // together. Publish the in-memory angle map only after that commit succeeds.
  rotate(changes) {
    const angles = new Map(this.angles);
    for (const [file, angle] of changes) {
      // Write the edited JPEG in the same transaction as its revision.
      // Only the header changes. The size quota counts original bytes and
      // the camera metadata stripped at upload can never be recovered.
      if (this.uploads.has(file)) {
        const from = 1 + jpegHeader(this.photoAngle(file)).length; // SQLite is one-based.
        const updated = this.sql.exec(`UPDATE photo_parts SET data=CAST(? || substr(data, ?) AS BLOB)
          WHERE file=? AND part=0 RETURNING file`, jpegHeader(angle).buffer, from, file);
        if (![...updated].length) throw Error('Missing photograph header.');
      }
      if (angle) {
        this.sql.exec('INSERT OR REPLACE INTO photo_rotations(file, angle) VALUES (?, ?)', file, angle);
        angles.set(file, angle);
      } else {
        this.sql.exec('DELETE FROM photo_rotations WHERE file=?', file);
        angles.delete(file);
      }
    }
    return angles;
  }

  save(slug, version, article, restore, changes) {
    const kind = restore ? 'restore' : 'edit';
    if (!changes.size) return this.append(slug, version + 1, kind, article, restore);

    // The index, the edited page and every other page displaying one of
    // these photographs must advance together. A stale editor on any of
    // them then sees the same version conflict as for a text correction.
    let angles;
    this.storage.transactionSync(() => {
      angles = this.rotate(changes);
      this.append(slug, version + 1, kind, article, restore, null, angles);
      for (const other of this.slugs()) {
        if (other === slug) continue;
        const head = this.readHead(other);
        for (const file of this.files(head.article)) {
          if (!changes.has(file)) continue;
          this.append(other, head.version + 1, 'edit', head.article, null, null, angles);
          break;
        }
      }
    });
    this.angles = angles;
  }

  // Reader-created entries start without a manuscript seed. Their first
  // revision establishes both the permanent API ID and the creation order.
  slugs(through = Number.MAX_SAFE_INTEGER, includeHidden = false) {
    const entries = this.sql.exec('SELECT slug FROM revisions WHERE version=1 AND seed IS NULL AND id<=? ORDER BY id', through);
    const active = Array.from(entries, row => row.slug).filter(slug =>
      (includeHidden || !this.hidden.has(slug)) && (!this.retired.has(slug) || this.retired.get(slug) > through));
    return [...new Set([...Object.keys(family), ...active])];
  }

  read(slug) {
    // Another sitter may have been added through a different article.
    if (!Object.hasOwn(family, slug)) {
      const versions = new Map();
      const {family:articles} = this.catalog(versions);
      return {article:articles[slug], version:versions.get(slug)};
    }
    return this.readHead(slug);
  }

  readHead(slug) {
    const row = this.latest(slug);
    const article = JSON.parse(row.article);
    // A new edition can retire a photo without rewriting the public history.
    if (article.identified) {
      const files = article.identified.filter(file => photographs.has(file) || this.uploads.has(file));
      if (files.length !== article.identified.length) {
        linkPhotos(article, files, !Object.hasOwn(family, slug));
        return {version:row.version, article:this.oriented(article, this.angles)};
      }
    }
    return {version:row.version, article};
  }

  catalog(versions) {
    const articles = {}, identifications = {};
    for (const slug of this.slugs()) {
      const {article, version} = this.readHead(slug);
      versions?.set(slug, version);
      articles[slug] = article;
      for (const file of article.identified || []) (identifications[file] ??= []).push(slug);
    }
    const spots = this.spots();
    const relatedPhotos = {};
    for (const album of Object.values(groupAlbums)) {
      if (this.uploads.has(album.groupPhoto)) relatedPhotos[album.groupPhoto] =
        album.gallery.map(photo => photo.upload).filter(file => this.uploads.has(file));
    }
    return {family:articles, identifications, spots, relatedPhotos, ...classifyPhotos({family:articles, spots}),
      paths:this.paths, uploads:[...this.uploads.keys()].reverse(),
      rotations:Object.fromEntries(this.angles)};
  }

  // Resolve each subject against a request-local catalog. A later target
  // sees earlier names and links before any revisions are written.
  prepareSubject({family:articles, identifications}, selection, input, remove = false, kind = 'animal') {
    const created = Object.hasOwn(input, 'name');
    if (created === Object.hasOwn(input, 'slug') || typeof remove !== 'boolean' || (created && remove))
      return reply(400, {error:'Choose a single article or enter a new name.'});
    let slug = input.slug, article;
    if (created) {
      let name;
      try { name = text(normalize(text(input.name, 160, true)), 160, true); }
      catch (error) { return reply(400, {error:error.message}); }
      if (!/[\p{L}\p{N}]/u.test(name)) return reply(400, {error:'Enter a name.'});
      if (groupName(name)) return groupError();
      const conflict = duplicate(articles, name);
      if (conflict) return conflict;
      if (Object.keys(articles).length - Object.keys(family).length >= maxEntries)
        return reply(409, {error:'The limit for new articles has been reached.'});
      slug = entrySlug(this.aliases, articles, name);
      article = {kind, name, role:'[[Name]]', facts:{}, sections:{}, references:{lead:[]}, lead:''};
    } else {
      if (typeof slug !== 'string' || !Object.hasOwn(articles, slug) || slug === 'unidentified')
        return reply(400, {error:'Select an article from the encyclopedia.'});
      article = articles[slug];
    }
    const files = article.identified || [], linked = new Set(files);
    const batch = Array.isArray(selection);
    if (!batch && linked.has(selection) !== remove)
      return reply(409, {slug, name:article.name, error:remove ? 'Already removed.' : 'Already identified.'});
    const additions = batch ? selection.filter(file => !linked.has(file)) : [selection];
    if (!remove && additions.some(file => identifications[file]?.length >= maxSubjects))
      return reply(409, {error:'This photograph already has the maximum number of subjects.'});
    linkPhotos(article, remove ? files.filter(item => item !== selection) : [...files, ...additions], !Object.hasOwn(family, slug));
    if (tooLarge(article))
      return reply(400, {error:'Keep the article under 48 KiB.'});
    articles[slug] = article;
    return {slug, name:article.name, created};
  }

  // Coordinates are fractions of the unrotated photo, measured from its top
  // left. A revision belongs to the file, independent of its owners' articles.
  spots() {
    const rows = this.sql.exec(`SELECT file, version, points, caption FROM spot_revisions
      WHERE id IN (SELECT max(id) FROM spot_revisions GROUP BY file)`);
    const result = {};
    for (const {file, version, points, caption} of rows) {
      if (photographs.has(file) || this.uploads.has(file))
        result[file] = {version, points:JSON.parse(points), caption:caption || undefined};
    }
    return result;
  }

  latestSpots(file) {
    const [row] = this.sql.exec('SELECT version, points, caption FROM spot_revisions WHERE file=? ORDER BY version DESC LIMIT 1', file);
    return row ? {version:row.version, points:JSON.parse(row.points), caption:row.caption || undefined} : {version:0, points:[]};
  }

  // Only current public photographs have a history route. The private export
  // also contains retired plates, hidden uploads and internal row IDs.
  spotHistory(file, params) {
    if (!photographs.has(file) && !this.uploads.has(file))
      return reply(404, {error:'Unknown photograph.'});
    const {version} = this.latestSpots(file);
    const before = Number(params.get('before') ?? (version + 1));
    if (!Number.isSafeInteger(before) || before < 1) return reply(400, {error:'Invalid history range.'});
    const rows = this.sql.exec(`SELECT version, created, points, caption FROM spot_revisions
      WHERE file=? AND version<? ORDER BY version DESC LIMIT ?`, file, before, pageSize + 1);
    const items = Array.from(rows, ({version, created, points, caption}) =>
      ({version, created, points:JSON.parse(points), caption}));
    const next = items.length > pageSize ? items.pop().version + 1 : null;
    return reply(200, {version, items, next});
  }

  appendSpots(file, version, points, caption) {
    this.sql.exec('INSERT INTO spot_revisions(file,version,created,points,caption) VALUES(?,?,?,?,?)',
      file, version, new Date().toISOString(), json(points), caption || null);
  }

  appendSubjects(subjects, versions, catalog, angles=this.angles) {
    if (subjects.length) classifyPhotos(catalog);
    // Reserve every new ID before claiming public paths, just as loadNames does.
    for (const {slug, created} of subjects) if (created) this.aliases.set(slug, slug);
    for (const {slug, action='identify'} of subjects)
      this.append(slug, (versions.get(slug) ?? 0) + 1, action, catalog.family[slug], null, null, angles);
  }

  savePhoto(input) {
    const {file, version, edit={}} = input;
    if (!Number.isSafeInteger(version) || version < 0 || !Array.isArray(input.points) ||
        input.points.length > maxSubjects || !onlyKeys(input, ['file','version','points','edit']))
      return reply(400, {error:'Send a photo version and up to ' + maxSubjects + ' spots.'});
    if (!onlyKeys(edit, ['add','remove','rotation','text']))
      return reply(400, {error:'Check the photograph edits.'});
    const {add=[], remove=[], rotation, text:change} = edit;
    if (![add, remove].every(items => Array.isArray(items) && items.length <= maxSubjects) ||
        !remove.every(slug => typeof slug === 'string') || new Set(remove).size !== remove.length)
      return reply(400, {error:'Check the photograph links.'});

    const current = this.latestSpots(file);
    if (version !== current.version) return photoConflict();
    const points = [], revisions = new Map(), versions = new Map();
    const catalog = this.catalog(versions);
    const linked = catalog.identifications[file] ??= [];
    const originals = photographs.get(file);
    let caption = current.caption, turn = false;
    if (rotation !== undefined) {
      if (!onlyKeys(rotation, ['from','to']) || ![rotation.from, rotation.to].every(a => [0,90,180,270].includes(a)))
        return reply(400, {error:'Rotate the photograph in quarter turns.'});
      if (rotation.from !== this.photoAngle(file)) return photoConflict();
      turn = rotation.to !== rotation.from;
    }

    if (change !== undefined) {
      if (remove.includes(change?.slug)) return reply(400, {error:'Keep the photo on this page to edit its caption.'});
      const result = prepareCaption(catalog.family, file, caption, change);
      if (result instanceof Response) return result;
      caption = result.caption;
      if (result.slug) revisions.set(result.slug, {slug:result.slug, action:'edit'});
    }

    // Release links before adding replacements so a full photo can swap a
    // subject. A printed association is never removed through this editor.
    for (const slug of remove) {
      if (originals?.has(slug)) return reply(400, {error:'Keep the original photograph on its archive page.'});
      const result = this.prepareSubject(catalog, file, {slug}, true);
      if (result instanceof Response) return result;
      linked.splice(linked.indexOf(slug), 1);
      revisions.set(slug, {slug, action:'unlink'});
    }
    const attach = item => {
      if (remove.includes(item.slug) || originals?.has(item.slug))
        return reply(400, {error:'Check the photograph links.'});
      const subject = this.prepareSubject(catalog, file, item, false, item.kind);
      if (subject instanceof Response) return subject;
      revisions.set(subject.slug, subject);
      linked.push(subject.slug);
      return subject.slug;
    };
    for (const item of add) {
      if (!onlyKeys(item, ['slug','name','kind']) || (Object.hasOwn(item, 'slug')
          ? Object.hasOwn(item, 'kind') : !['animal','dog','human'].includes(item.kind)))
        return reply(400, {error:'Choose an existing article or provide a new name and type.'});
      const result = attach(item);
      if (result instanceof Response) return result;
    }
    for (const point of input.points) {
      if (!onlyKeys(point, ['x','y','slug','name','label','kind']) || !coordinate(point.x) || !coordinate(point.y))
        return reply(400, {error:'Choose a spot inside the photo.'});
      const {x, y, kind} = point;
      const existing = Object.hasOwn(point, 'slug');
      if (Object.hasOwn(point, 'label')) {
        if (existing || Object.hasOwn(point, 'name') || !['animal','dog','human'].includes(kind))
          return reply(400, {error:'Use one name and type per spot.'});
        let label;
        try { label = text(normalize(text(point.label, 160, true)), 160, true); }
        catch (error) { return reply(400, {error:error.message}); }
        if (!/[\p{L}\p{N}]/u.test(label) || groupName(label))
          return reply(400, {error:'Enter an individual name.'});
        if (points.some(p => p.label?.toLowerCase() === label.toLowerCase()))
          return reply(400, {error:'Use one spot per name.'});
        points.push({x, y, kind, label});
        continue;
      }
      if (existing && (typeof point.slug !== 'string' || Object.hasOwn(point,'kind') || Object.hasOwn(point,'name')))
        return reply(400, {error:'Choose one article for this spot.'});
      if (!existing && !['animal','dog','human'].includes(kind))
        return reply(400, {error:'Choose an article, a person, a dog or another animal.'});
      if (!existing && !Object.hasOwn(point, 'name')) {
        points.push({x,y,kind});
        continue;
      }
      let slug = point.slug;
      if (!linked.includes(slug) && !originals?.has(slug)) {
        slug = attach(point);
        if (slug instanceof Response) return slug;
      }
      if (points.some(p => p.slug === slug))
        return reply(400, {error:'Place each named subject only once per photo.'});
      points.push({x,y,slug});
    }
    for (const {label} of points) if (label) {
      if (points.some(p => p.slug && normalize(catalog.family[p.slug].name).toLowerCase() === label.toLowerCase()))
        return reply(400, {error:'Use one spot per name.'});
      // An unrelated edit must still work if someone has since made a page
      // for a saved label. The picker offers to link it when revisited.
      if (!current.points.some(p => p.label === label)) {
        const conflict = duplicate(catalog.family, label);
        if (conflict) return conflict;
      }
    }
    catalog.spots[file] = {points};
    if (!turn && !revisions.size && caption === current.caption && same(current.points, points))
      return reply(200, {file, ...current});

    // Record one revision per affected page even when its caption, links
    // and orientation all change in this edit.
    if (turn) for (const [slug, article] of Object.entries(catalog.family)) {
      if (!revisions.has(slug) && this.files(article).has(file))
        revisions.set(slug, {slug, action:'edit'});
    }
    let angles = this.angles;
    this.storage.transactionSync(() => {
      if (turn) angles = this.rotate([[file, rotation.to]]);
      this.appendSubjects([...revisions.values()], versions, catalog, angles);
      this.appendSpots(file, version + 1, points, caption);
    });
    this.angles = angles;
    return reply(201, {file, version:version + 1, points, caption});
  }

  identify(input) {
    if (!object(input)) return reply(400, {error:'Choose a photograph.'});
    const batch = Object.hasOwn(input, 'files');
    if (batch && (!Array.isArray(input.files) || !input.files.length || input.files.length > 500 ||
        Object.keys(input).some(key => !['files','slug','name','kind'].includes(key)) ||
        (Object.hasOwn(input, 'kind') && (!Object.hasOwn(input, 'name') || !['animal','dog','human'].includes(input.kind)))))
      return reply(400, {error:'Choose 1 to 500 photographs and one existing article or new name.'});
    const files = batch ? [...new Set(input.files)] : [input.file];
    if (files.some(file => !photographs.has(file) && !this.uploads.has(file)))
      return reply(400, {error:'Choose an unidentified photograph.'});
    if (Object.hasOwn(input, 'points') || Object.hasOwn(input, 'edit')) return this.savePhoto(input);
    const {file, remove = false} = input;
    const versions = new Map(), catalog = this.catalog(versions);
    const subject = this.prepareSubject(catalog, batch ? files : file, input, remove, batch ? input.kind : 'animal');
    if (subject instanceof Response) return subject;
    const {slug} = subject;
    // Validate the entire selection before one append. Retrying a completed
    // batch leaves both the original file order and revision count intact.
    const unchanged = batch && files.every(item => catalog.identifications[item]?.includes(slug));
    if (!unchanged) this.storage.transactionSync(() => {
      if (remove) {
        const {version, points, caption} = this.latestSpots(file);
        // Even a first-time placement in an open editor must not silently
        // restore a link that someone else has just removed.
        const remaining = points.filter(point => point.slug !== slug);
        this.appendSpots(file, version + 1, remaining, caption);
        catalog.spots[file] = {points:remaining};
      }
      classifyPhotos(catalog);
      this.append(slug, (versions.get(slug) ?? 0) + 1, remove ? 'unlink' : 'identify', catalog.family[slug]);
    });
    if (batch) return reply(unchanged ? 200 : 201, {...subject, path:this.paths[slug], files});
    return reply(remove ? 200 : 201, {...subject, path:this.paths[slug], file, removed:remove});
  }

  async upload(request) {
    let target;
    try { target = JSON.parse(decodeURIComponent(request.headers.get('X-Photo-Target'))); }
    catch { return reply(400, {error:'Invalid photograph target.'}); }
    if (!object(target) || Object.keys(target).length > 1)
      return reply(400, {error:'Invalid photograph target.'});
    const multiple = Object.hasOwn(target, 'targets');
    const targets = multiple ? target.targets : Object.keys(target).length ? [target] : [];
    if (!Array.isArray(targets) || targets.length > maxSubjects)
      return reply(400, {error:'Choose up to ' + maxSubjects + ' subjects for one photograph.'});
    for (const item of targets) {
      if (!object(item) || Object.keys(item).some(key => !['name','slug','kind'].includes(key)) ||
          (Object.hasOwn(item, 'kind') && (!multiple || !Object.hasOwn(item, 'name') ||
            !['animal','dog','human'].includes(item.kind))))
        return reply(400, {error:'Choose an existing article or provide a new name and type.'});
    }
    // The Worker checks dimensions and strips metadata before forwarding
    // the image. Read the whole body before checking quotas and writing.
    const data = await request.arrayBuffer();
    const image = new Uint8Array(data), size = data.byteLength;
    if (size > 1310720) return reply(413, {error:'The photograph is too large.'});
    if (size < 4 || image[0] !== 255 || image[1] !== 216 || image.at(-2) !== 255 || image.at(-1) !== 217)
      return reply(400, {error:'Choose a JPEG photograph.'});
    if (this.photoCount >= maxPhotos || this.photoBytes + size > maxPhotoBytes ||
        this.sql.databaseSize + size > maxDatabaseBytes)
      return reply(507, {error:'The photograph collection is full.'});

    const file = 'upload-' + crypto.randomUUID() + '.jpg';
    const subjects = [], versions = new Map();
    const catalog = targets.length ? this.catalog(versions) : null;
    for (const item of targets) {
      const subject = this.prepareSubject(catalog, file, item, false, item.kind);
      if (subject instanceof Response) return subject;
      subjects.push(subject);
    }
    // No awaits after reading the catalog. Any storage failure rolls back
    // every article revision along with the photograph and all its chunks.
    this.storage.transactionSync(() => {
      this.appendSubjects(subjects, versions, catalog);
      this.sql.exec('INSERT INTO photos(file, size) VALUES (?, ?)', file, size);
      for (let offset = 0; offset < size; offset += MiB)
        this.sql.exec('INSERT INTO photo_parts(file, part, data) VALUES (?, ?, ?)', file, offset / MiB,
          data.slice(offset, offset + MiB));
    });
    this.uploads.set(file, size);
    this.photoCount++;
    this.photoBytes += size;
    for (const subject of subjects) subject.path = this.paths[subject.slug];
    if (multiple) return reply(201, {file, subjects});
    return reply(201, {file, ...(subjects[0] ?? {slug:null, name:null, created:false})});
  }

  // Unversioned links follow the current wiki edit. A pinned angle lets the
  // editor and backups read the original even during concurrent revisions.
  async photo(file, pinned) {
    if (pinned != null && !['0','90','180','270'].includes(pinned))
      return reply(400, {error:'Choose a quarter turn.'});
    const angle = pinned == null ? this.photoAngle(file) : Number(pinned);
    const headers = {'X-Content-Type-Options':'nosniff', 'Cache-Control':'no-store'};
    if (/^[a-z0-9-]+\.webp$/.test(file) && this.assets) {
      const source = await this.assets.fetch('https://history.dog/plates/' + file);
      if (!source.ok || source.headers.get('Content-Type') !== 'image/webp')
        return reply(404, {error:'Unknown photograph.'});
      const bytes = orientImage(new Uint8Array(await source.arrayBuffer()), angle);
      headers['Content-Type'] = angle ? 'image/svg+xml' : 'image/webp';
      if (angle) headers['Content-Security-Policy'] = "default-src 'none'; img-src data:; frame-ancestors 'none'";
      return new Response(bytes, {headers});
    }
    if (!this.uploads.has(file)) return reply(404, {error:'Unknown photograph.'});
    const stored = this.photoAngle(file);
    const size = this.uploads.get(file) + jpegHeader(stored).length - 2;
    const image = new Uint8Array(size);
    let offset = 0;
    for (const {data} of this.sql.exec('SELECT data FROM photo_parts WHERE file=? ORDER BY part', file)) {
      image.set(new Uint8Array(data), offset);
      offset += data.byteLength;
    }
    if (offset !== size) return reply(503, {error:'Photograph unavailable.'});
    const bytes = angle === stored ? image : orientImage(cleanJPEG(image), angle);
    headers['Content-Type'] = 'image/jpeg';
    headers['Content-Length'] = String(bytes.length);
    if (pinned != null) headers['Cache-Control'] = 'public, max-age=86400, immutable';
    return new Response(bytes, {headers});
  }

  // Pin a high-water mark so a busy wiki can be exported in bounded pages.
  export(params) {
    const after = Number(params.get('after'));
    const [{spotsThrough, articlesThrough}] = this.sql.exec(`SELECT
      (SELECT coalesce(max(id),0) FROM spot_revisions) AS spotsThrough,
      (SELECT max(id) FROM revisions) AS articlesThrough`);
    const last = params.has('spots') ? spotsThrough : articlesThrough;
    const through = Number(params.get('through') ?? last);
    if (![after, through].every(Number.isSafeInteger) || after < 0 || through > last || after > through)
      return reply(400, {error:'Invalid export range.'});
    if (params.has('spots')) {
      const rows = this.sql.exec('SELECT * FROM spot_revisions WHERE id>? AND id<=? ORDER BY id LIMIT ?', after, through, pageSize);
      return reply(200, {through, items:Array.from(rows, row => ({...row, points:JSON.parse(row.points)}))});
    }
    const rows = this.sql.exec('SELECT * FROM revisions WHERE id>? AND id<=? ORDER BY id LIMIT ?', after, through, pageSize);
    const items = Array.from(rows, ({seed, ...row}) => ({...revision(row), seed:JSON.parse(seed)}));
    const snapshot = {slugs:this.slugs(through), through, items};
    if (after === 0) {
      snapshot.uploads = [...this.uploads.keys()].reverse();
      snapshot.spotsThrough = spotsThrough;
      snapshot.rotations = Object.fromEntries(this.angles);
    }
    return reply(200, snapshot);
  }

  async fetch(request) {
    const {pathname, searchParams} = new URL(request.url);
    // Internal Worker lookup. Public article APIs continue to use stable IDs.
    if (pathname.startsWith('/resolve/')) {
      const path = pathname.slice('/resolve/'.length), slug = this.aliases.get(path);
      if (!slug || !this.paths[slug]) return reply(404, {});
      return reply(200, {path:this.paths[slug], file:this.photoRedirects.get(path), asset:Object.hasOwn(family, slug) ? slug : 'entry'});
    }
    if (pathname === '/api/wiki/export.json') return this.export(searchParams);
    if (pathname === '/api/wiki') {
      const versions = searchParams.get('versions') === '1' ? new Map() : null;
      const catalog = this.catalog(versions);
      if (versions) {
        catalog.versions = Object.fromEntries(versions);
        catalog.spotHistory = true; // Per-file versions already live in catalog.spots.
        catalog.recovery = this.recovery;
      }
      return reply(200, catalog);
    }
    if (pathname === '/api/wiki/photos') {
      if (request.method !== 'POST') return reply(405, {error:'Use POST to add a photograph.'});
      return this.upload(request).catch(() => {
        // A failed photo chunk rolls back its new article too.
        this.loadNames();
        return reply(503, {error:'The photograph could not be saved. Please try again.'});
      });
    }
    if (pathname.startsWith('/api/wiki/photos/')) {
      if (request.method !== 'GET') return reply(405, {});
      const file = pathname.slice('/api/wiki/photos/'.length);
      if (file.endsWith('/history')) return this.spotHistory(file.slice(0, -'/history'.length), searchParams);
      return this.photo(file, searchParams.get('angle'));
    }
    if (pathname === '/api/wiki/identify') {
      if (request.method !== 'POST') return reply(405, {error:'Use POST to identify a photograph.'});
      const input = await request.json();
      try { return this.identify(input); }
      catch {
        // Rebuild in-memory aliases if a write rolled back after creating a page.
        this.loadNames();
        return reply(503, {error:'The photo tags could not be saved. Please try again.'});
      }
    }
    const [, slug, history] = pathname.match(/^\/api\/wiki\/([a-z0-9-]+)(\/history)?$/) || [];
    if (!this.slugs().includes(slug)) return reply(404, {error:'Unknown article.'});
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
    if (slug === 'unidentified' && (!Object.hasOwn(input, 'rotations') ||
        Object.keys(input).some(key => !['version','rotations'].includes(key))))
      return reply(405, {error:'Use Identify beside a photograph.'});
    if (input.version !== version)
      return reply(409, {error:'Someone saved a newer revision. Copy your changes before reloading.'});
    const changes = new Map();
    let article;
    if (Object.hasOwn(input, 'restore')) {
      if (Object.hasOwn(input, 'rotations')) return reply(400, {error:'Restore or edit one revision at a time.'});
      const [past] = Number.isSafeInteger(input.restore) ?
        this.sql.exec('SELECT article FROM revisions WHERE slug=? AND version=?', slug, input.restore) : [];
      if (!past) return reply(404, {error:'Unknown revision.'});
      const previous = JSON.parse(past.article), earlier = photoFiles(previous);
      // Do not touch photographs added or unlinked since this revision.
      for (const file of this.files(current)) {
        const angle = previous.rotations?.[file] ?? 0;
        if (earlier.has(file) && angle !== this.photoAngle(file)) changes.set(file, angle);
      }
      article = this.oriented(restored(current, previous), this.angles);
    } else {
      if (Object.hasOwn(input, 'rotations')) {
        if (!object(input.rotations)) return reply(400, {error:'Check the photograph rotations.'});
        const files = this.files(current);
        for (const [file, angle] of Object.entries(input.rotations)) {
          if (!files.has(file) || ![0,90,180,270].includes(angle))
            return reply(400, {error:'Choose a photograph on this page and rotate it in quarter turns.'});
          if (angle !== this.photoAngle(file)) changes.set(file, angle);
        }
      }
      try { article = slug === 'unidentified' ? current : edited(current, input.article); }
      catch (error) { return reply(400, {error:error.message}); }
    }
    if (!changes.size && same(current, article)) return reply(400, {error:'There are no changes to save.'});
    if (article.name !== current.name) {
      if (groupName(article.name)) return groupError();
      const conflict = duplicate(this.catalog().family, article.name, slug);
      if (conflict) return conflict;
    }
    try { this.save(slug, version, article, input.restore, changes); }
    catch {
      this.loadNames();
      return reply(503, {error:'The revision could not be saved. Please try again.'});
    }
    return reply(201, {version:version + 1, path:this.paths[slug]});
  }
}
