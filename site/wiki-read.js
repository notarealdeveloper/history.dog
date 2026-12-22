'use strict';

// Keep the manuscript and portrait markup in family.js. Only encyclopedia
// listings, search and the article reader use the public edition.
let encyclopedia = family;

// Stable manuscript keys keep the history and print approvals together.
// Public links follow the names the family gives the sitters.
let wikiPaths = {};
let pathKeys = new Map();

function wikiPathSlug() {
  const path = location.pathname.split('/').pop().replace(/\.html$/, '');
  return pathKeys.get(path) || new URLSearchParams(location.search).get('id');
}

function wikiReference(subject, key) {
  const label = key.trim().toLowerCase();
  return Object.keys(encyclopedia).find(slug => {
    const other = encyclopedia[slug];
    if (label === 'name') return subject === other ||
      (subject.reference && subject.reference === other.reference);
    return other.reference?.toLowerCase() === label;
  });
}

function wikiCaption(subject, text = subject.role) {
  return text.replace(/\[\[([^\[\]]+)\]\]/g, (literal, key) => {
    if (key.trim().toLowerCase() === 'name' || key.trim().toLowerCase() === subject.reference?.toLowerCase())
      return subject.name;
    return encyclopedia[wikiReference(subject, key)]?.name ?? literal;
  });
}

function wikiText(subject) {
  if (subject.kind === 'human') return subject.name;
  const text = [subject.summary, subject.role, ...Object.entries(subject.facts).flat(), subject.lead,
    ...Object.entries(subject.sections).flat(), ...Object.values(subject.captions || {})].join(' ');
  return subject.name + ' ' + wikiCaption(subject, text);
}

function describePortrait(root, caption) {
  const image = root.querySelector('img');
  if (image) image.alt = caption;
  root.querySelector('.portrait-card')?.setAttribute('aria-label', caption);
}

function biographyList({kind = 'russell', facts = {}}) {
  if (kind === 'human') return document.getElementById('human-biographies');
  if (kind === 'russell' || kind === 'dog' || facts.Species === 'Dog') return document.getElementById('biographies');
  return document.getElementById('animal-biographies');
}

function wikiNames(root) {
  for (const link of root.querySelectorAll('a[href]')) {
    const match = link.getAttribute('href').match(/^(wiki\/)?([a-z0-9-]+)(\.html)?(?:\?id=([a-z-]+))?$/);
    if (!match) continue;
    const slug = link.dataset.wikiKey || link.dataset.newPage || match[4] ||
      (match[3] ? match[2] : pathKeys.get(match[2]));
    if (!slug || !Object.hasOwn(encyclopedia, slug)) continue;
    link.dataset.wikiKey = slug;
    link.href = (match[1] || '') + wikiHref(slug);
    const dog = encyclopedia[slug];
    const role = wikiCaption(dog);
    const name = link.querySelector('strong');
    if (name) {
      name.textContent = dog.name;
      // Only the homepage's original signed portraits have a printed biography.
      // Editing their photo captions must never rewrite that text.
      const bio = link.closest('.biographies') && !dog.kind ? family[slug]?.role : '';
      link.querySelector('small').textContent = dog.kind === 'human' ? '' : wikiCaption(dog, dog.summary || bio || '');
      describePortrait(link, role);
    } else {
      link.textContent = dog.name + (link.closest('.onward') ? ' →' : '');
    }
  }
}

let identifications = {};
let photoSpots = {};
let uploads = new Set();
let photoRotations = {};
let wikiOnline = false;
const photoIndex = new Map(family.unidentified ? [
  [family.unidentified.portrait[0] + '.webp', family.unidentified.role],
  ...family.unidentified.gallery.map(photo => [photo.file, photo.caption])
] : []);

// The same original can appear in several albums. Outside its home album
// use the credited names, since [[Name]] in a caption depends on the page.
for (const subject of Object.values(family)) {
  const files = (subject.gallery || []).map(photo => photo.file);
  if (['human','animal'].includes(subject.kind) && subject.portrait)
    files.push(subject.portrait[0] + '.webp');
  for (const file of files) if (!photoIndex.has(file)) photoIndex.set(file, '');
}

function wikiHref(slug) {
  if (Object.hasOwn(wikiPaths, slug) && wikiPaths[slug] !== slug) return wikiPaths[slug];
  return Object.hasOwn(family, slug) ? slug + '.html' : 'entry.html?id=' + encodeURIComponent(slug);
}

function photoURL(file, home = false, pinned) {
  const angle = pinned ?? photoRotations[file] ?? 0;
  if (angle) return '/api/wiki/photos/' + file + '?angle=' + angle;
  if (file.endsWith('.jpg')) return '/api/wiki/photos/' + file + (pinned === 0 ? '?angle=0' : '');
  return (home ? '' : '../') + 'plates/' + file;
}

// Some portraits and albums start as manuscript HTML, while others are
// built from the catalog. Refresh both the thumbnail and its full-size link.
function refreshPhotographs() {
  for (const image of document.querySelectorAll('img[src*="plates/"], img[src*="/api/wiki/photos/"]')) {
    if (image.closest('dialog')) continue;
    const url = new URL(image.src), file = url.pathname.split('/').pop();
    if (!photoRotations[file] && !url.searchParams.has('angle')) continue;
    const src = photoURL(file, !location.pathname.startsWith('/wiki/'));
    const old = image.src;
    if (old === new URL(src, document.baseURI).href) continue;
    const link = image.closest('a') || image.closest('figure')?.querySelector('.photo-full');
    if (link?.href === old) link.href = src;
    image.src = src;
  }
}

function linkedPhoto(article) {
  const jpeg = article.portrait?.[0] + '.jpg';
  if (uploads.has(jpeg)) return jpeg;
  const file = article.portrait?.[0] + '.webp';
  return photoIndex.has(file) ? file : null;
}

function listNewPages() {
  document.querySelectorAll('[data-new-page]').forEach(link => link.remove());
  const directory = document.querySelector('.directory');
  const menu = document.querySelector('.wiki-menu hr');
  for (const [slug, article] of Object.entries(encyclopedia)) {
    if (Object.hasOwn(family, slug)) continue;
    const home = biographyList(article);
    const link = document.createElement('a');
    link.href = (home ? 'wiki/' : '') + wikiHref(slug);
    link.dataset.newPage = slug;
    link.textContent = article.name;
    menu?.before(link.cloneNode(true));
    if (directory) document.querySelector('.contents').append(link.cloneNode(true));
    if (!home && !directory) continue;
    link.className = home ? '' : 'result';
    link.innerHTML = '<span><strong></strong><small></small></span>';
    const file = linkedPhoto(article);
    if (file) {
      const photo = document.createElement('span');
      photo.className = 'crop';
      photo.dataset.snapshot = '';
      const image = document.createElement('img');
      image.src = photoURL(file, Boolean(home));
      image.loading = 'lazy';
      image.style.width = '100%';
      photo.append(image);
      if (home) {
        const mount = document.createElement('span');
        mount.className = 'likeness';
        mount.append(photo);
        link.prepend(mount);
      } else link.prepend(photo);
    }
    (home || directory).append(link);
  }
}

// One preference per browser for all wiki pages and the family papers.
// The control belongs to the masthead, outside the article replaced on save.
function editAppearance() {
  const key = 'history.dog.wiki.accessible';
  const root = document.documentElement;
  const header = document.querySelector('.wiki-head, .mast .utilities');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.id = 'accessibility-toggle';
  toggle.setAttribute('aria-label', 'Accessibility mode');
  toggle.innerHTML = `
    <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="10.8"/>
      <circle cx="12" cy="6" r="1.65" fill="currentColor" stroke="none"/>
      <path d="M6 9q6 1.6 12 0M12 10v3l-3 6m3-6 3 6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
    <span>Accessibility</span><span class="switch" aria-hidden="true"></span>`;
  function apply(enabled) {
    root.toggleAttribute('data-accessible', enabled);
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.title = enabled ? 'Use compact edit links' : 'Make edit buttons larger and easier to see';
  }
  function restore() {
    try { apply(localStorage.getItem(key) === 'true'); }
    catch { apply(root.hasAttribute('data-accessible')); }
  }
  toggle.onclick = () => {
    const enabled = !root.hasAttribute('data-accessible');
    apply(enabled);
    try { localStorage.setItem(key, String(enabled)); } catch { /* This page only. */ }
  };
  restore();
  header?.append(toggle);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) restore();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) restore(); });
}

function readWiki(render) {
  if (location.protocol === 'file:') return; // The book always photographs the manuscript.
  editAppearance();
  let revision = 0;
  async function refresh() {
    const current = ++revision;
    const response = await fetch('/api/wiki', {cache:'no-store'}).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    if (current !== revision || document.querySelector('#article.inline-editor')) return;
    wikiOnline = Boolean(data?.family);
    if (wikiOnline) {
      encyclopedia = Object.fromEntries(Object.entries(family).map(([slug,dog]) => [slug,data.family[slug] ?? dog]));
      for (const [slug, article] of Object.entries(data.family)) {
        if (/^entry-[a-z-]+$/.test(slug)) encyclopedia[slug] = article;
      }
      wikiPaths = data.paths || {};
      pathKeys = new Map(Object.entries(wikiPaths).map(([slug, path]) => [path, slug]));
      photoRotations = data.rotations || {};
      identifications = data.identifications || {};
      photoSpots = data.spots || {};
      uploads = new Set((data.uploads || []).filter(file => /^upload-[a-f0-9-]{36}\.jpg$/.test(file)));
      listNewPages();
      document.querySelectorAll('.directory, .contents, .wiki-menu, .onward, .biographies, #inside').forEach(wikiNames);
    }
    render();
    refreshPhotographs();
    window.wikiReady = true;
    document.dispatchEvent(new Event('wiki-ready'));
  }
  window.refreshWiki = refresh;
  refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('online', refresh);
}
