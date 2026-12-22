'use strict';

// The full index is local so searches also work in an offline copy.
const form = document.querySelector('.article-search');
const field = form.querySelector('input');
const matches = form.querySelector('.matches');

function search() {
  matches.replaceChildren();
  const query = field.value.trim().toLowerCase();
  matches.hidden = !query;
  if (!query) return;
  const words = query.split(/\s+/);
  const found = Object.entries(encyclopedia).filter(([,dog]) => {
    const text = wikiText(dog).toLowerCase();
    return words.every(word => text.includes(word));
  });
  const named = dog => dog.name.toLowerCase().includes(query);
  found.sort(([,a],[,b]) => named(b) - named(a));
  for (const [slug,dog] of found) {
    const link = document.createElement('a');
    link.href = wikiHref(slug);
    link.textContent = dog.name;
    matches.append(link);
  }
  if (!found.length) {
    const label = document.createElement('span');
    label.textContent = 'No matching articles.';
    matches.append(label);
  }
}

field.addEventListener('input', search);
field.addEventListener('focus', search);
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!field.value.trim()) {
    location.href = 'index.html';
    return;
  }
  search();
  matches.querySelector('a')?.click();
});
form.addEventListener('keydown', event => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key) || matches.hidden) return;
  event.preventDefault();
  const next = event.key === 'ArrowDown'
    ? (event.target === field ? matches.firstElementChild : event.target.nextElementSibling)
    : event.target.previousElementSibling;
  if (next?.matches('a')) next.focus();
  else field.focus();
});
function dismiss(event) {
  if (!form.contains(event.target) || event.key === 'Escape') matches.hidden = true;
  for (const menu of document.querySelectorAll('.wiki-head details[open], .article-tabs details[open]')) {
    if (!menu.contains(event.target) || event.key === 'Escape') menu.open = false;
  }
}
document.addEventListener('click', dismiss);
document.addEventListener('focusin', dismiss);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') dismiss(event);
});

const media = window.matchMedia('(prefers-color-scheme: dark)');
function setAppearance(input) {
  const {name, value} = input;
  document.documentElement.dataset[name] = value === 'auto' ? (media.matches ? 'dark' : 'light') : value;
}
for (const input of document.querySelectorAll('.appearance input')) {
  const key = 'history.dog.wiki.' + input.name;
  try {
    if (localStorage.getItem(key) === input.value) input.checked = true;
  } catch { /* Keep the page usable when storage is unavailable. */ }
  if (input.checked) setAppearance(input);
  input.addEventListener('change', () => {
    setAppearance(input);
    try { localStorage.setItem(key, input.value); } catch { /* Session only. */ }
  });
}
media.addEventListener('change', () => setAppearance(document.querySelector('[name="theme"]:checked')));
document.getElementById('print').addEventListener('click', event => {
  event.target.closest('details').open = false;
  window.print();
});

function node(tag, text = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
}

// Carry the manuscript's cross-references into revised paragraphs. Only the
// generated page supplies destinations. Reader text never becomes markup.
const crossReferences = new Map(Array.from(document.querySelectorAll('article p a:not([href^="#"])'),
  link => [link.textContent, link.getAttribute('href')]));
const labels = [...crossReferences.keys()].sort((a,b) => b.length - a.length)
  .map(text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const tokens = new RegExp('(\\bJack Russells?\\b|\\bSt\\. |\\[citation needed\\]|(?<=[.!?][”’"]?) (?=[A-Z“])' +
  (labels.length ? '|\\b(?:' + labels.join('|') + ')\\b' : '') + ')');

// Only a published article can supply the destination of a caption link.
function renderCaptions(slug, dog) {
  const names = new Map();
  for (const [key, subject] of Object.entries(encyclopedia)) {
    if (key === slug) continue;
    names.set(subject.name.toLowerCase(), key);
    if (Object.hasOwn(family, key)) names.set(key, key);
  }
  const pattern = [...names.keys()].sort((a,b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const matcher = new RegExp('\\b(' + pattern + ')\\b', 'gi');
  for (const figure of document.querySelectorAll('figure[data-photo], #photograph')) {
    const file = figure.dataset.photo;
    const text = file ? dog.captions?.[file] ?? family[slug].gallery.find(p => p.file === file).caption : dog.role;
    const caption = figure.querySelector('figcaption');
    describePortrait(figure, text);
    caption.replaceChildren();
    for (const [i, part] of text.split(matcher).entries()) {
      if (i % 2 === 0) caption.append(part);
      else {
        const link = node('a', part);
        link.href = wikiHref(names.get(part.toLowerCase()));
        caption.append(link);
      }
    }
  }
}

function identifiedFigure(file, caption) {
  const figure = node('figure'), image = node('img'), link = node('a');
  link.href = image.src = photoURL(file);
  image.loading = 'lazy';
  image.alt = caption;
  link.append(image);
  figure.append(link, node('figcaption', caption));
  return figure;
}

function editNames(figure, file) {
  if (!uploads.has(file)) return;
  const actions = node('div'), link = node('a', 'Edit names');
  actions.className = 'photo-names';
  link.href = 'unidentified.html?photo=' + file + '#' + file;
  actions.append(link);
  figure.append(actions);
}

// Keep the current card in place while a reader adds more names. On the
// next visit only unclaimed photos and the requested card are shown.
function displayUploads() {
  const album = document.querySelector('article .snapshot-album');
  const selected = new URLSearchParams(location.search).get('photo');
  const added = document.createDocumentFragment();
  for (const file of uploads) {
    const named = identifications[file]?.length;
    let figure = document.getElementById(file);
    if (!figure) {
      if (named && file !== selected) continue;
      figure = identifiedFigure(file, 'Unidentified animal');
      figure.id = figure.dataset.upload = file;
      figure.querySelector('figcaption').remove();
      added.append(figure);
    }
    const names = (identifications[file] || []).map(key => encyclopedia[key]?.name);
    figure.querySelector('img').alt = names.join(', ') || 'Unidentified animal';
  }
  album.prepend(added);
  if (uploads.has(selected) && !window.wikiReady) {
    const target = document.getElementById(selected);
    album.prepend(target);
    requestAnimationFrame(() => target.scrollIntoView({block:'center'}));
  }
}

function showIdentifications(slug, dog) {
  document.getElementById('linked-photos')?.remove();
  const dynamic = !Object.hasOwn(family, slug);
  const portrait = dynamic && linkedPhoto(dog);
  if (dynamic) {
    const album = document.querySelector('.snapshot-album');
    album.replaceChildren();
    if (portrait) {
      const figure = identifiedFigure(portrait, dog.role);
      figure.id = 'photograph';
      editNames(figure, portrait);
      album.append(figure);
    }
    for (const link of document.querySelectorAll('a[href="#photograph"]')) link.hidden = !portrait;
  }
  const others = (dog.identified || []).filter(file => file !== portrait && (photoIndex.has(file) || uploads.has(file)));
  if (!others.length) return;
  const section = node('section'), album = node('div');
  section.id = 'linked-photos';
  album.className = 'snapshot-album';
  for (const file of others) {
    const figure = identifiedFigure(file, photoIndex.get(file) || '');
    editNames(figure, file);
    const caption = figure.querySelector('figcaption');
    const names = (identifications[file] || []).filter(key => Object.hasOwn(encyclopedia, key));
    if (names.length) {
      if (caption.textContent) caption.append(' ', node('br'));
      for (const key of names) {
        if (key !== names[0]) caption.append(', ');
        const name = node(key === slug ? 'span' : 'a', encyclopedia[key].name);
        if (key !== slug) name.href = wikiHref(key);
        caption.append(name);
      }
      describePortrait(figure, caption.textContent);
    }
    album.append(figure);
  }
  section.append(node('h2', 'Photographs'), album);
  document.querySelector('.onward').before(section);
}

function renderArticle(slug, dog) {
  document.title = dog.name + ' — ' + document.querySelector('.wordmark').textContent.trim();
  document.querySelector('#article h1').textContent = dog.name;
  document.querySelector('.wiki-summary')?.remove();
  if (dog.summary) {
    const summary = node('p', dog.summary);
    summary.className = 'wiki-summary';
    document.querySelector('.byline').after(summary);
  }
  showIdentifications(slug, dog);
  renderCaptions(slug, dog);
  if (dog.kind === 'human') return;
  const box = document.querySelector('.infobox');
  if (box) {
    box.setAttribute('aria-label', dog.name);
    box.querySelector('strong').textContent = dog.name;
    box.querySelector('div').textContent = dog.role;
    describePortrait(box, dog.role);
  }
  const facts = document.querySelector('.snapshot-facts');
  (facts || box.querySelector('dl')).replaceChildren(...Object.entries(dog.facts)
    .flatMap(([key,value]) => [node('dt',key), node('dd',value)]));

  const article = document.querySelector('article');
  const quotations = article.querySelectorAll('blockquote');
  const gallery = article.querySelector('.personal-gallery');
  const album = article.querySelector('.snapshot-album');
  const references = document.querySelector('ol.references');
  const contents = document.querySelector('.contents');
  contents.querySelectorAll('a[href^="#section-"]').forEach(link => link.remove());
  references?.replaceChildren();
  article.replaceChildren();
  const links = new Map(crossReferences), sources = new Map();
  function paragraphs(label, text) {
    for (let paragraph of text.split(/\n\s*\n/)) {
      const p = node('p');
      if (!article.firstChild && paragraph.startsWith(dog.name)) {
        p.append(node('b',dog.name));
        paragraph = paragraph.slice(dog.name.length);
      }
      for (const part of paragraph.split(tokens)) {
        if (links.has(part)) {
          const link = node('a',part);
          link.href = links.get(part);
          links.delete(part);
          p.append(link);
        } else if (part === '[citation needed]' || part === ' ') {
          const marker = node(part === ' ' ? 'span' : 'sup', part);
          marker.className = part === ' ' ? 'sentence-gap' : 'citation';
          p.append(marker);
        } else p.append(part);
      }
      article.append(p);
    }
    for (const key of dog.references[label] || []) {
      if (!Object.hasOwn(stories, key)) continue;
      const story = stories[key];
      if (!sources.has(key)) {
        sources.set(key, sources.size + 1);
        const entry = node('li'), link = node('a',story.title);
        entry.id = 'cite-' + sources.get(key);
        link.href = '../index.html#' + (story.caption ? 'story/' : '') + key;
        entry.append(link, ', ', node('i',story.section), '.');
        references.append(entry);
      }
      const number = sources.get(key);
      const sup = node('sup'), link = node('a','[' + number + ']');
      link.href = '#cite-' + number;
      link.title = story.title;
      sup.append(link);
      article.lastElementChild.append(sup);
    }
  }
  paragraphs('lead', dog.lead);
  if (facts) article.append(facts);
  for (const [label,text] of Object.entries(dog.sections)) {
    const heading = node('h2',label), link = node('a',label);
    const id = 'section-' + label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    heading.id = id;
    for (let i = 2; document.getElementById(heading.id); i++) heading.id = id + '-' + i;
    link.href = '#' + heading.id;
    contents.lastElementChild.before(link);
    article.append(heading);
    paragraphs(label,text);
    if (gallery && label === 'Personal Life') article.append(gallery);
  }
  // The photographs stay with the article even if a reader renames or removes the section.
  if (gallery && !gallery.isConnected) article.append(gallery);
  if (album) article.append(album);
  article.append(...quotations);
}

const editButton = document.querySelector('button[data-article]');
const isEntry = editButton?.dataset.article === 'entry';
const uploadPanel = document.getElementById('upload-photos');
if (!uploadPanel && location.protocol !== 'file:') {
  const add = node('a', 'Add photos');
  add.className = 'add-photos';
  add.href = 'unidentified.html#upload-photos';
  document.querySelector('.byline').append(' · ', add);
}
readWiki(() => {
  if (uploadPanel) displayUploads();
  const slug = isEntry ? new URLSearchParams(location.search).get('id') : editButton?.dataset.article;
  if (isEntry && (!/^entry-[a-z-]+$/.test(slug) || !Object.hasOwn(encyclopedia, slug))) {
    document.querySelector('article p').textContent = wikiOnline
      ? 'This page could not be found. Try the family index.' : 'Reconnect to load this article.';
    for (const link of document.querySelectorAll('a[href="#photograph"]')) link.hidden = true;
  } else if (slug && Object.hasOwn(encyclopedia, slug)) {
    editButton.dataset.article = slug;
    renderArticle(slug, encyclopedia[slug]);
  }
  if (!matches.hidden) search();
  // A linked section may only exist in the public edition.
  if (!window.wikiReady && !scrollY && location.hash.startsWith('#section-'))
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
});
