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
    link.href = slug + '.html';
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
const crossReferences = new Map(Array.from(document.querySelectorAll('article a:not([href^="#"]):not(:has(img))'),
  link => [link.textContent, link.getAttribute('href')]));
const labels = [...crossReferences.keys()].sort((a,b) => b.length - a.length)
  .map(text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const tokens = new RegExp('(\\bJack Russells?\\b|\\bSt\\. |\\[citation needed\\]|(?<=[.!?][”’"]?) (?=[A-Z“])' +
  (labels.length ? '|\\b(?:' + labels.join('|') + ')\\b' : '') + ')');

function renderArticle(dog) {
  document.title = dog.name + ' — ' + document.querySelector('.wordmark').textContent.trim();
  document.querySelector('#article h1').textContent = dog.name;
  const photograph = document.getElementById('photograph');
  if (photograph) {
    photograph.querySelector('img').alt = dog.alt || '';
    const caption = photograph.querySelector('figcaption');
    if (caption.textContent !== dog.role) caption.textContent = dog.role;
    return;
  }
  const box = document.querySelector('.infobox');
  box.setAttribute('aria-label', dog.name);
  box.querySelector('strong').textContent = dog.name;
  box.querySelector('div').textContent = dog.role;
  const image = box.querySelector('img');
  if (image) image.alt = dog.alt || '';
  const card = box.querySelector('.portrait-card');
  if (card) {
    card.setAttribute('aria-hidden', String(!dog.alt));
    card.setAttribute('role', 'img');
    card.setAttribute('aria-label', dog.alt || '');
  }
  box.querySelector('dl').replaceChildren(...Object.entries(dog.facts)
    .flatMap(([key,value]) => [node('dt',key), node('dd',value)]));

  const article = document.querySelector('article');
  const quotations = article.querySelectorAll('blockquote');
  const gallery = article.querySelector('.personal-gallery');
  if (gallery) {
    const photos = family[document.querySelector('[data-article]').dataset.article].gallery;
    gallery.querySelectorAll('figcaption').forEach((caption, index) => {
      const photo = photos[index];
      caption.textContent = dog.captions?.[photo.file] ?? photo.caption;
    });
  }
  const references = document.querySelector('ol.references');
  const contents = document.querySelector('.contents');
  contents.querySelectorAll('a[href^="#section-"]').forEach(link => link.remove());
  references.replaceChildren();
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
  article.append(...quotations);
}

readWiki(() => {
  const slug = document.querySelector('[data-article]')?.dataset.article;
  if (slug && encyclopedia[slug]) renderArticle(encyclopedia[slug]);
  if (!matches.hidden) search();
  // A linked section may only exist in the public edition.
  if (!window.wikiReady && !scrollY && location.hash.startsWith('#section-'))
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
});
