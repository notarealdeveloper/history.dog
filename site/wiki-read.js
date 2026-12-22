'use strict';

// Keep the manuscript and portrait markup in family.js. Only encyclopedia
// listings, search and the article reader use the public edition.
let encyclopedia = family;

function wikiText(dog) {
  return [dog.name, dog.role, ...Object.entries(dog.facts).flat(),
    dog.lead, ...Object.entries(dog.sections).flat(), ...Object.values(dog.captions || {})].join(' ');
}

function describePortrait(root, caption) {
  const image = root.querySelector('img');
  if (image) image.alt = caption;
  root.querySelector('.portrait-card')?.setAttribute('aria-label', caption);
}

function biographyList({kind = 'russell'}) {
  if (kind === 'human') return document.getElementById('human-biographies');
  if (kind === 'russell' || kind === 'dog') return document.getElementById('biographies');
  return document.getElementById('animal-biographies');
}

function wikiNames(root) {
  for (const link of root.querySelectorAll('a[href$=".html"], a[href*="entry.html?id="]')) {
    const slug = link.dataset.newPage || new URL(link.href).searchParams.get('id') ||
      link.getAttribute('href').match(/^(?:wiki\/)?([a-z-]+)\.html$/)?.[1];
    if (!slug || !Object.hasOwn(encyclopedia, slug)) continue;
    const dog = encyclopedia[slug];
    const name = link.querySelector('strong');
    if (name) {
      name.textContent = dog.name;
      // An album's role describes the first photograph, not the subject.
      const photoCaption = link.closest('.biographies') && link.querySelector('[data-snapshot]');
      link.querySelector('small').textContent = (link.closest('#results') ? 'The Encyclopedia · ' : '') +
        (photoCaption || dog.role === dog.name ? '' : dog.role);
      describePortrait(link, dog.role);
    } else {
      link.textContent = dog.name + (link.closest('.onward') ? ' →' : '');
    }
  }
}

let identifications = {};
let wikiOnline = false;
const photoIndex = new Map(family.unidentified ? [
  [family.unidentified.portrait[0] + '.webp', family.unidentified.role],
  ...family.unidentified.gallery.map(photo => [photo.file, photo.caption])
] : []);

function wikiHref(slug) {
  return Object.hasOwn(family, slug) ? slug + '.html' : 'entry.html?id=' + encodeURIComponent(slug);
}

function linkedPhoto(article) {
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
      image.src = (home ? '' : '../') + 'plates/' + file;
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

function readWiki(render) {
  if (location.protocol === 'file:') return; // The book always photographs the manuscript.
  let revision = 0;
  async function refresh() {
    const current = ++revision;
    const response = await fetch('/api/wiki', {cache:'no-store'}).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    if (current !== revision) return;
    wikiOnline = Boolean(data?.family);
    if (wikiOnline) {
      encyclopedia = Object.fromEntries(Object.entries(family).map(([slug,dog]) => [slug,data.family[slug] ?? dog]));
      for (const [slug, article] of Object.entries(data.family)) {
        if (/^entry-[a-z-]+$/.test(slug)) encyclopedia[slug] = article;
      }
      identifications = data.identifications || {};
      listNewPages();
      document.querySelectorAll('.directory, .contents, .wiki-menu, .onward, .biographies, #inside').forEach(wikiNames);
    }
    render();
    window.wikiReady = true;
    document.dispatchEvent(new Event('wiki-ready'));
  }
  window.refreshWiki = refresh;
  refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('online', refresh);
}
