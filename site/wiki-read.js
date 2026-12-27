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

let captionParts = text => [{text}];

function wikiCaption(subject, text = subject.role) {
  if (text.includes('://')) text = captionParts(text).map(part => part.text).join('');
  return text.replace(/\[\[([^\[\]]+)\]\]/g, (literal, key) => {
    if (key.trim().toLowerCase() === 'name' || key.trim().toLowerCase() === subject.reference?.toLowerCase())
      return subject.name;
    return encyclopedia[wikiReference(subject, key)]?.name ?? literal;
  });
}

// Use the same flat keys for reading, editing and restoring earlier revisions.
const lifeEvents = [
  {label:'Born', id:'birth', keys:['Born', 'Birth time', 'Birthplace']},
  {label:'Died', id:'death', keys:['Died', 'Death time', 'Place of death']}
];

function placeLifePanel(article, panel) {
  const portrait = article.querySelector('figure#photograph');
  if (portrait) portrait.after(panel);
  else article.prepend(panel);
}

// Older photo pages may still have the original request alongside real prose.
function biographyLead(value) {
  return value.replace('If anyone has any information on the history or whereabouts of [[Name]], please use the Edit button to add the details to this page.', '').trim();
}

function wikiText(subject) {
  const facts = Object.entries(subject.facts).flat();
  if (subject.kind === 'human') return [subject.name, ...facts].join(' ');
  const text = [subject.summary, subject.role, ...facts, biographyLead(subject.lead),
    ...Object.entries(subject.sections).flat(), ...Object.values(subject.captions || {})].join(' ');
  return subject.name + ' ' + wikiCaption(subject, text);
}

function describePortrait(root, caption) {
  const image = root.querySelector('img');
  if (image) image.alt = caption;
  root.querySelector('.portrait-card')?.setAttribute('aria-label', caption);
}

function biographyKind({kind = 'russell', facts = {}}) {
  if (kind === 'human' || kind === 'place') return kind;
  return kind === 'russell' || kind === 'dog' || /^dog$/i.test(facts.Species) ? 'dog' : 'animal';
}

function biographyList(subject) {
  const kind = biographyKind(subject);
  // The original nine, including Buddy, have no kind. Keep them together.
  if (kind === 'dog' && (!subject.kind || subject.kind === 'russell' ||
      /\bjack[ -]russell\b/i.test(subject.facts?.Breed))) return document.getElementById('biographies');
  return document.getElementById(kind + '-biographies');
}

function wikiNames(root) {
  for (const link of root.querySelectorAll('a[href]')) {
    const match = link.getAttribute('href').match(/^(wiki\/)?([a-z0-9-]+)(\.html)?(?:\?id=([a-z-]+))?$/);
    if (!match) continue;
    const slug = link.dataset.wikiKey || link.dataset.newPage || match[4] ||
      (match[3] ? match[2] : pathKeys.get(match[2]));
    if (!slug || !Object.hasOwn(encyclopedia, slug)) continue;
    link.dataset.wikiKey = slug;
    // Named profiles belong in the directory even without a solo portrait.
    if (link.closest('.directory, .biographies'))
      link.hidden = galleryOnly.has(slug);
    else if (link.closest('.wiki-menu, .onward')) link.hidden = galleryOnly.has(slug);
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
      const cover = directoryPhoto(dog);
      const alt = cover ? photoDescription(cover) : role;
      describePortrait(link, alt);
    } else {
      link.textContent = dog.name + (link.closest('.onward') ? ' →' : '');
    }
  }
}

let identifications = {};
let photoSpots = {};
let photoGroups = {};
let photoSections = {};
let galleryOnly = new Set();
let relatedPhotos = {};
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
  if (['human','animal','place'].includes(subject.kind) && subject.portrait)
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

function originalPhoto(article) {
  const stem = article?.portrait?.[0];
  if (!stem) return null;
  const jpeg = stem + '.jpg';
  if (uploads.has(jpeg)) return jpeg;
  const file = stem + '.webp';
  return photoIndex.has(file) ? file : null;
}

// Every copy of a photograph uses the same caption and the same edit target.
// Keep legacy original captions and histories intact; the shared photo
// caption, when present, takes precedence everywhere. Group titles alone
// are a fallback, never a second caption appended to an existing one.
function photoText(file) {
  const stored = photoSpots[file]?.caption;
  const shared = value => ({slug:'unidentified', from:stored ?? '', value, context:'unidentified'});
  if (stored !== undefined) return shared(stored);
  const owners = Object.entries(encyclopedia).filter(([slug]) => slug !== 'unidentified');
  const original = owners.flatMap(([slug, article]) => {
    const value = originalPhoto(article) === file ? article.role :
      (article.captions?.[file] ?? family[slug]?.gallery?.find(photo => photo.file === file)?.caption);
    return typeof value === 'string' ? [{slug, from:value, value, context:slug}] : [];
  });
  if (photoGroups[file]) {
    const title = groupTitle(file);
    // Preserve a fuller original description if it already begins with the
    // reviewed group title (for example, Daniel riding Bucky bareback).
    const descriptions = original.map(({value, context}) => value.replace(/\[\[[^\[\]]+\]\]/g,
      token => wikiCaption(encyclopedia[context], token)));
    const fuller = descriptions.find(value => value.startsWith(title) && value.length > title.length);
    const names = groupNames(file).filter(name => !/^(?:unknown|unidentified|unnamed)\b/i.test(name));
    const credited = names.length > 1 && descriptions.find(value => names.every(name => value.includes(name)));
    const fallback = photoGroups[file].title ? (fuller || credited) : descriptions.find(value => value.trim());
    return shared(fallback || (title.length <= 500 ? title : 'Group photograph'));
  }
  if (original.length) return original[0];
  return shared(photoIndex.get(file) ?? '');
}

function photoDescription(file) {
  const {value, context} = photoText(file);
  return wikiCaption(encyclopedia[context], value);
}

// An album's original caption still belongs to its original file. Never
// promote a group picture to a portrait, even for a one-photo biography.
function linkedPhoto(article) {
  const file = originalPhoto(article);
  if (!file || !photoGroups[file]) return file;
  return [...Object.keys(article.captions || {}), ...(article.identified || [])]
    .find(file => !photoGroups[file] && (photoIndex.has(file) || uploads.has(file)));
}

// A group thumbnail is a directory illustration, not a solo portrait.
function directoryPhoto(article) {
  return linkedPhoto(article) || [originalPhoto(article), ...Object.keys(article.captions || {}),
    ...(article.identified || [])].find(file => photoIndex.has(file) || uploads.has(file));
}

function thumbnail(link, file, home) {
  const photo = document.createElement('span');
  photo.className = 'crop';
  photo.dataset.snapshot = '';
  const image = document.createElement('img');
  image.src = photoURL(file, home);
  image.loading = 'lazy';
  image.style.width = '100%';
  image.alt = '';
  photo.append(image);
  if (home) {
    const mount = document.createElement('span');
    mount.className = 'likeness';
    mount.append(photo);
    link.prepend(mount);
  } else link.prepend(photo);
}

function editPhotoURL(file, open = false) {
  const key = encodeURIComponent(file);
  return 'unidentified.html?photo=' + key + (open ? '&edit=group' : '') + '#' + key;
}

function groupNames(file) {
  const points = photoSpots[file]?.points || [];
  const names = points.map(point => point.label || (!galleryOnly.has(point.slug) && encyclopedia[point.slug]?.name));
  for (const slug of identifications[file] || []) {
    if (!galleryOnly.has(slug)) names.push(encyclopedia[slug]?.name);
  }
  return [...new Set(names.filter(Boolean))];
}

function groupTitle(file) {
  if (photoGroups[file]?.title) return photoGroups[file].title;
  const names = groupNames(file).filter(name => !/^(?:unknown|unidentified|unnamed)\b/i.test(name));
  if (names.length === 1) return names[0] + ' and company';
  return names.length ? new Intl.ListFormat('en').format(names) : 'Group photograph';
}

const photoLists = {core:'biographies', otherDogs:'dog-biographies', humans:'human-biographies',
  otherAnimals:'animal-biographies', places:'place-biographies'};

// Photo search results open in reading mode. Completed photos remain in their collection.
function groupCards(target, matches, home = false) {
  for (const [file, group] of Object.entries(photoGroups)) {
    const list = document.getElementById(photoLists[group.section]);
    if (!matches && !list) continue;
    const names = groupNames(file);
    const title = groupTitle(file);
    if (matches && !matches([title, photoSpots[file]?.caption, ...names].join(' '))) continue;
    const homepage = !target && list.classList.contains('biographies');
    const link = document.createElement('a');
    link.dataset.groupPhoto = file;
    const hasAlbum = Boolean(relatedPhotos[file]?.length);
    link.href = (home || homepage ? 'wiki/' : '') + editPhotoURL(file);
    if (!homepage) link.className = 'result';
    link.innerHTML = '<span><strong></strong><small></small></span>';
    link.querySelector('strong').textContent = title;
    const details = names.filter(name => !title.includes(name));
    if (hasAlbum) details.push('View photographs');
    else if (!group.complete && !group.title) details.push('Edit names');
    link.querySelector('small').textContent = details.join(' · ');
    thumbnail(link, file, home || homepage);
    (target || list).append(link);
  }
}

function listNewPages() {
  document.querySelectorAll('[data-new-page], a[data-group-photo], a[data-single-photo]').forEach(link => link.remove());
  // A reader may have identified a dog since the bundled portrait was printed.
  for (const link of document.querySelectorAll(':is(.biographies, .directory) a[data-wiki-key]')) {
    const slug = link.dataset.wikiKey, article = encyclopedia[slug];
    const list = biographyList(article);
    if (list && list !== link.parentElement) list.append(link);
    // Bundled thumbnails can also become group photos after tagging.
    if (photoGroups[originalPhoto(family[slug])] || link.hasAttribute('data-replaced-cover')) {
      link.querySelector('.likeness, .crop')?.remove();
      const cover = directoryPhoto(article);
      if (cover) thumbnail(link, cover, list.classList.contains('biographies'));
      link.toggleAttribute('data-replaced-cover', cover !== originalPhoto(family[slug]));
    }
  }
  const menu = document.querySelector('.wiki-menu hr');
  for (const [slug, article] of Object.entries(encyclopedia)) {
    if (Object.hasOwn(family, slug) || galleryOnly.has(slug)) continue;
    const list = biographyList(article);
    const home = list?.classList.contains('biographies');
    const link = document.createElement('a');
    link.href = (home ? 'wiki/' : '') + wikiHref(slug);
    link.dataset.newPage = slug;
    link.textContent = article.name;
    menu?.before(link.cloneNode(true));
    if (!list) continue;
    link.className = home ? '' : 'result';
    link.innerHTML = '<span><strong></strong><small></small></span>';
    const file = directoryPhoto(article);
    if (file) thumbnail(link, file, home);
    list.append(link);
  }
}

function readWiki(render) {
  if (location.protocol === 'file:') return; // The book always photographs the manuscript.
  const links = import('./caption-links.js').then(module => { captionParts = module.captionParts; })
    .catch(() => {}); // Keep plain captions readable if the module cannot load.
  let revision = 0;
  async function refresh() {
    const current = ++revision;
    const response = await fetch('/api/wiki?versions=1', {cache:'no-store'}).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    await links;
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
      photoGroups = data.groups || {};
      relatedPhotos = data.relatedPhotos || {};
      photoSections = data.photoSections || {};
      galleryOnly = new Set(data.galleryOnly || []);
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
