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
  const found = Object.entries(encyclopedia).filter(([slug,dog]) => {
    if (galleryOnly.has(slug)) return false;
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
  groupCards(matches, text => words.every(word => text.toLowerCase().includes(word)));
  if (!matches.childElementCount) {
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
const comicSources = new Map();
for (const page of stories.comics.pages) {
  const key = 'comics/' + page.id, href = '../' + key + '.html';
  comicSources.set(key, {title:page.title, section:stories.comics.title, href});
  crossReferences.set(page.title, href);
}
const escapePattern = text => text.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
const labels = [...crossReferences.keys()].sort((a,b) => b.length - a.length).map(escapePattern);
const referencePattern = /\[\[[^\]\r\n]+\]\]/.source;
const tokens = new RegExp('(' + referencePattern +
  '|\\bJack Russells?\\b|\\bSt\\. |\\[citation needed\\]|(?<=[.!?][”’"]?) (?=[A-Z“])' +
  (labels.length ? '|\\b(?:' + labels.join('|') + ')(?!\\w)' : '') + ')');

function articleLink(key, text) {
  const link = node('a', text);
  link.href = wikiHref(key);
  return link;
}

// Resolve the reference before displaying its name. Two people can share a
// name, and changing the name never changes which page the link points to.
function namePart(slug, subject, token, lead = false) {
  const key = wikiReference(subject, token.slice(2, -2));
  const text = wikiCaption(subject, token);
  if (key && key !== slug) return articleLink(key, text);
  return lead && text === subject.name ? node('b', text) : text;
}

function appendLinks(container, parts, appendText = text => container.append(text)) {
  for (const {text, href} of parts) {
    if (!href) {
      appendText(text);
      continue;
    }
    const link = node('a', text);
    link.href = href;
    link.rel = 'nofollow ugc noreferrer';
    container.append(link);
  }
}

function renderCaption(caption, raw, appendText) {
  caption.replaceChildren();
  appendLinks(caption, captionParts(raw), appendText);
}

function renderCaptions(slug, dog) {
  const names = new Map();
  for (const [key, subject] of Object.entries(encyclopedia)) {
    names.set(subject.name.toLowerCase(), key);
    // Retain short references like Petie, but never infer a person's name
    // from the identifier used to store an unidentified photograph.
    if (Object.hasOwn(family, key) && !family[key].reference) names.set(key, key);
  }
  const pattern = [...names.keys()].sort((a,b) => b.length - a.length)
    .map(escapePattern).join('|');
  const matcher = new RegExp('(' + referencePattern +
    '|(?<![\\p{L}\\p{N}_])(?:' + pattern + ')(?![\\p{L}\\p{N}_]))', 'giu');
  for (const figure of document.querySelectorAll('figure[data-photo], #photograph')) {
    const file = figure.dataset.photo;
    let raw = dog.role;
    if (file) raw = dog.captions?.[file] ?? family[slug]?.gallery?.find(p => p.file === file)?.caption ?? dog.role;
    else if (figure.dataset.linkedPhoto && figure.dataset.linkedPhoto !== originalPhoto(dog))
      raw = sharedCaption(figure.dataset.linkedPhoto);
    const caption = figure.querySelector('figcaption');
    renderCaption(caption, raw, text => {
      for (const [i, part] of text.split(matcher).entries()) {
        if (i % 2 === 0) caption.append(part);
        else if (part.startsWith('[[')) caption.append(namePart(slug, dog, part));
        else {
          const key = names.get(part.toLowerCase());
          caption.append(key && key !== slug ? articleLink(key, part) : part);
        }
      }
    });
    describePortrait(figure, caption.textContent);
  }
}

function identifiedFigure(file, caption) {
  const figure = node('figure'), image = node('img'), link = node('a');
  link.href = image.src = photoURL(file);
  image.loading = 'lazy';
  const label = node('figcaption');
  renderCaption(label, caption);
  image.alt = label.textContent;
  link.append(image);
  figure.append(link, label);
  return figure;
}

// The printed album and the live identifications can refer to the same
// sitter. Only an association made through the picker can be unlinked.
const originalSitters = new Map();
for (const [slug, subject] of Object.entries(family)) {
  if (slug === 'unidentified') continue;
  const files = (subject.gallery || []).map(photo => photo.file);
  if (subject.portrait) files.push(subject.portrait[0] + '.webp');
  for (const file of files) {
    if (!photoIndex.has(file)) continue;
    if (!originalSitters.has(file)) originalSitters.set(file, new Set());
    originalSitters.get(file).add(slug);
  }
}

function photoSubjects(file) {
  return [...new Set([...(originalSitters.get(file) || []), ...(identifications[file] || []),
    ...(photoSpots[file]?.points || []).map(point => point.slug)])]
    .filter(key => Object.hasOwn(encyclopedia, key));
}

// A page owns its original captions and the description of its main photo.
// Other copies use the photo's shared text, with the manuscript as fallback.
function photoText(file, slug) {
  const article = encyclopedia[slug];
  if (article && slug !== 'unidentified') {
    if (originalPhoto(article) === file) return {slug, from:article.role};
    if (Object.hasOwn(article.captions || {}, file)) return {slug, from:article.captions[file]};
  }
  return {slug:'unidentified', from:photoSpots[file]?.caption || ''};
}

function sharedCaption(file) {
  return photoSpots[file]?.caption || wikiCaption(encyclopedia.unidentified, photoIndex.get(file) || '');
}

function photoEditButton(file) {
  const button = node('button', 'Edit');
  button.type = 'button';
  button.className = 'spot-open';
  button.dataset.spots = file;
  button.setAttribute('aria-haspopup', 'dialog');
  labelPhotoEdit(button);
  button.onclick = async () => {
    button.disabled = true;
    try {
      const {openSpots} = await import('./spots.js');
      openSpots(file, button.closest('figure')?.querySelector('img').alt || sharedCaption(file), button);
    } catch {
      alert('Could not open this photo. Please reload the page and try again.');
    } finally {
      button.disabled = !wikiOnline;
    }
  };
  return button;
}

function labelPhotoEdit(button) {
  const count = photoSpots[button.dataset.spots]?.points.length || 0;
  button.title = 'Edit photo, names and tags' + (count ? ' · ' + count + (count === 1 ? ' spot' : ' spots') : '');
  button.setAttribute('aria-label', button.title);
  button.disabled = !wikiOnline;
}

document.addEventListener('wiki-ready', () => document.querySelectorAll('.spot-open').forEach(labelPhotoEdit));

function editPhoto(figure, file) {
  if (figure.querySelector('.photo-names')) return;
  const actions = node('div');
  actions.className = 'photo-names';
  const full = figure.querySelector('.photo-full');
  if (full) actions.append(full);
  actions.append(photoEditButton(file));
  figure.append(actions);
}

// Keep old links and tags on retired crops without putting them back in
// the identification queue when the last article using them is removed.
const offQueue = new Set(family.unidentified.gallery.filter(photo => photo.queue === false).map(photo => photo.file));

// A saved deep link can still open one assigned photo for corrections.
function displayUploads() {
  const album = document.querySelector('article .snapshot-album');
  const selected = new URLSearchParams(location.search).get('photo');
  const single = photoIndex.has(selected) || uploads.has(selected);
  if (single) {
    const names = photoSubjects(selected).map(key => encyclopedia[key].name);
    const title = photoGroups[selected] ? groupTitle(selected) :
      (names[0] || groupNames(selected)[0] || wikiCaption(encyclopedia.unidentified, sharedCaption(selected)) || 'Photograph');
    document.querySelector('#article h1').textContent = title;
    document.title = title + ' — ' + document.querySelector('.wordmark').textContent.trim();
  }
  const members = new Set(Object.values(relatedPhotos).flat());
  if (!single) {
    document.querySelector('#article h1').textContent = 'Group photographs and unidentified subjects';
    document.title = 'Group photographs and unidentified subjects — history.dog';
  }
  const files = single ? [selected, ...(relatedPhotos[selected] || [])] : [...new Set([...uploads, ...photoIndex.keys()])].filter(file => {
    if (members.has(file)) return false;
    const group = photoGroups[file];
    if (!group) return !offQueue.has(file) && !photoSubjects(file).length;
    return !offQueue.has(file); // One gallery for all groups, including completed identifications.
  });
  // Keep a focused photo during selection, including on refresh.
  for (const figure of album.querySelectorAll('figure')) {
    if (!files.includes(figure.id) && !figure.matches(':focus-within')) figure.remove();
  }
  album.id = 'photograph';
  album.toggleAttribute('data-single', single);
  album.toggleAttribute('data-group-album', single && files.length > 1);
  const added = document.createDocumentFragment();
  for (const file of files) {
    const names = photoSubjects(file).map(key => encyclopedia[key].name);
    let figure = document.getElementById(file);
    if (!figure) {
      const original = photoIndex.has(file);
      const caption = sharedCaption(file);
      figure = identifiedFigure(file, caption);
      figure.id = file;
      if (original) figure.dataset.photo = file;
      else figure.dataset.upload = file;
      added.append(figure);
    }
    const caption = figure.querySelector('figcaption');
    const group = photoGroups[file];
    if (group) figure.dataset.groupPhoto = file;
    else delete figure.dataset.groupPhoto;
    const title = group && groupTitle(file);
    renderCaption(caption, sharedCaption(file));
    if (title && !single && title !== caption.textContent) caption.prepend(title + (caption.textContent ? ' · ' : ''));
    if (!single && relatedPhotos[file]?.length) {
      const more = node('a', 'View photographs');
      more.href = editPhotoURL(file);
      caption.append(' · ', more);
    }
    caption.hidden = !caption.textContent;
    figure.querySelector('img').alt = caption.textContent || names.join(', ') || 'Unidentified animal';
  }
  album.prepend(added);
  for (const link of document.querySelectorAll('a[href="#photograph"]')) link.hidden = !album.childElementCount;
  if (single && !window.wikiReady) requestAnimationFrame(() => {
    const figure = document.getElementById(selected);
    if (!figure) return;
    figure.scrollIntoView({block:'center'});
    if (wikiOnline && photoGroups[selected] && new URLSearchParams(location.search).get('edit') === 'group') {
      editPhoto(figure, selected);
      figure.querySelector('.spot-open').click();
    }
  });
}

// Only the live additions are disposable. The manuscript's own photographs,
// captions and section remain in place through every refresh or unlink.
function personalGallery(article, slug, dog) {
  document.querySelectorAll('[data-linked-photo], [data-linked-only]').forEach(el => el.remove());
  const original = article.querySelector('.personal-gallery');
  original?.removeAttribute('id');
  const dynamic = !Object.hasOwn(family, slug);
  const portrait = dynamic && linkedPhoto(dog);
  // A printed portrait can turn out to be a group. Keep it in its album
  // under its own caption and use a solo photo for the biography if possible.
  const album = !dynamic && article.querySelector('.snapshot-album');
  let alternate;
  if (album) {
    const file = originalPhoto(family[slug]);
    const primary = album.querySelector('figure#photograph');
    if (photoGroups[file] || album.hasAttribute('data-regrouped')) {
      if (primary) {
        primary.removeAttribute('id');
        primary.dataset.photo ||= file;
      }
      const cover = linkedPhoto(dog);
      let figure = [...album.querySelectorAll('figure')].find(item => item.dataset.photo === cover);
      if (cover && !figure) {
        alternate = cover;
        figure = identifiedFigure(cover, sharedCaption(cover));
        figure.dataset.linkedPhoto = cover;
      }
      if (figure) {
        figure.id = 'photograph';
        album.prepend(figure);
      }
      album.dataset.regrouped = '';
      for (const link of document.querySelectorAll('a[href="#photograph"]')) link.hidden = !cover;
    }
  }
  if (dynamic) {
    for (const link of document.querySelectorAll('a[href="#photograph"]')) {
      link.hidden = !portrait || !!link.closest('.contents');
      link.textContent = 'Personal Life';
    }
  }
  const photos = new Set(portrait ? [portrait] : []);
  for (const file of new Set([...(dog.identified || []), ...Object.keys(photoGroups).filter(file => photoSubjects(file).includes(slug))])) {
    if (file !== alternate && (photoIndex.has(file) || uploads.has(file)) && !originalSitters.get(file)?.has(slug)) photos.add(file);
  }
  if (!photos.size) return original;
  const gallery = original || node('div');
  if (!original) gallery.dataset.linkedOnly = '';
  gallery.className = 'personal-gallery';
  gallery.id = 'linked-photos';
  for (const file of photos) {
    const main = file === portrait;
    const text = main ? wikiCaption(dog) : sharedCaption(file);
    const figure = identifiedFigure(file, text);
    figure.dataset.linkedPhoto = file;
    if (main) figure.id = 'photograph';
    gallery.append(figure);
  }
  return gallery;
}

function captionIdentifications(slug) {
  for (const figure of document.querySelectorAll('[data-linked-photo], figure[data-photo], figure#photograph')) {
    const file = figure.dataset.linkedPhoto || figure.dataset.photo || linkedPhoto(family[slug]);
    if (!photoIndex.has(file) && !uploads.has(file)) continue;
    if (photoGroups[file]) figure.dataset.groupPhoto = file;
    else delete figure.dataset.groupPhoto;
    editPhoto(figure, file);
    const caption = figure.querySelector('figcaption');
    const mentioned = new Set([...caption.querySelectorAll('a')].map(link => link.getAttribute('href')));
    const names = photoSubjects(file).filter(key => !galleryOnly.has(key) &&
      !(key === slug && (figure.id === 'photograph' || figure.dataset.photo) && caption.textContent) &&
      !mentioned.has(wikiHref(key)));
    const labels = (photoSpots[file]?.points || []).map(point => point.label).filter(Boolean);
    if (!names.length && !labels.length) continue;
    if (caption.textContent) caption.append(' ', node('br'));
    const credits = names.map(key => key === slug ? encyclopedia[key].name : articleLink(key, encyclopedia[key].name));
    for (const [index, item] of [...credits, ...labels].entries()) {
      if (index) caption.append(', ');
      caption.append(item);
    }
    describePortrait(figure, caption.textContent);
  }
}

function finishGallery(article, gallery, slug, dog) {
  // An existing Personal Life section takes the gallery as part of that
  // section. Otherwise add a heading and a contents link only while needed.
  if (gallery && !gallery.isConnected) {
    if (gallery.id === 'linked-photos') {
      const heading = node('h2', 'Personal Life');
      heading.id = 'section-personal-life';
      const link = node('a', heading.textContent);
      link.href = '#' + heading.id;
      heading.dataset.linkedOnly = link.dataset.linkedOnly = '';
      const contents = document.querySelector('.contents');
      contents.insertBefore(link, contents.querySelector('a[href="#references"]'));
      article.append(heading);
    }
    article.append(gallery);
  }
  renderCaptions(slug, dog);
  captionIdentifications(slug);
  if (article.querySelector('.photo-names')) import('./identify.js');
}

// The book uses the local manuscript. On the website keep descriptions for
// screen readers and the original photo tags, without a caption below the image.
function hideHumanCaptions() {
  for (const caption of document.querySelectorAll('article figcaption')) caption.hidden = true;
}

// A name resolves identity. Count individual facts and written contributions
// separately, ignoring numbered labels, default species and manuscript captions.
function biographyDetails(slug, subject) {
  const original = family[slug];
  const details = Object.entries(subject.facts)
    .filter(([key, value]) => key !== 'Species' || value !== original?.facts.Species)
    .map(([,value]) => value);
  if (subject.kind !== 'human') {
    details.push(subject.summary, biographyLead(subject.lead), ...Object.values(subject.sections));
    if (subject.role !== original?.role) details.push(subject.role);
    for (const {file, caption} of original?.gallery || []) {
      if (subject.captions?.[file] !== caption) details.push(subject.captions?.[file]);
    }
  }
  const portrait = linkedPhoto(subject);
  for (const file of subject.identified || []) {
    if (file !== portrait && !originalSitters.get(file)?.has(slug))
      details.push(photoSpots[file]?.caption);
  }
  return details.filter(text => text?.trim() && text.trim() !== '[[Name]]').length;
}

function biographyNotice(slug, subject) {
  const unknown = /^(?:unidentified|unnamed|unknown)\b|^[\w -]+#\s*\d+$|^\?+$/i.test(subject.name);
  if (!unknown && biographyDetails(slug, subject) >= 3) return;
  const prose = [subject.summary || '', subject.lead, ...Object.values(subject.sections)];
  if (!unknown && prose.some(text => text.includes('physical book') && text.includes('history.dog'))) return;
  const notice = node('aside');
  notice.className = 'biography-notice';
  notice.setAttribute('role', 'note');
  const message = node('span');
  if (unknown) {
    const kind = biographyKind(subject);
    const editName = node(wikiOnline ? 'button' : 'b', 'Edit');
    if (wikiOnline) {
      editName.type = 'button';
      editName.onclick = () => editButton.click();
    }
    message.append(node('strong', 'This page is about an unknown ' + kind + '.'), ' If you know who this is, please use the ',
      editName, ' button to add their name. ');
  }
  message.append(contributionNote.replace('[[Name]]', () => subject.name));
  notice.append(message);
  document.querySelector('.byline').after(notice);
}

function biographyPanel(article, slug, subject, box) {
  if (subject.kind === 'unidentified' || /^Unidentified (Humans|Dogs|Animals)$/i.test(subject.name)) return;
  if (subject.kind === 'place' && !Object.keys(subject.facts).length) return;
  if (subject.kind !== 'place') biographyNotice(slug, subject);
  const panel = box || node('aside');
  const list = box ? box.querySelector('dl') : node('dl');
  if (!box) {
    panel.className = 'life-panel';
    panel.append(list);
    placeLifePanel(article, panel);
  }
  const title = subject.kind === 'place' ? 'Place details' : 'Personal details';
  panel.setAttribute('aria-label', title);
  const header = node('header', title);
  header.className = 'life-header';
  const edit = node('button', 'Edit');
  edit.className = 'edit-life';
  edit.type = 'button';
  edit.hidden = true;
  edit.setAttribute('aria-label', 'Edit ' + title.toLowerCase());
  header.append(edit);
  list.before(header);
  list.className = 'life-facts';
  list.replaceChildren();
  function row(label, lines) {
    const value = node('dd');
    for (const line of lines) {
      if (value.childNodes.length) value.append(node('br'));
      appendLinks(value, captionParts(line, 'fact'), text => {
        for (const part of text.split(/(\[\[[^\]\r\n]+\]\])/)) {
          value.append(part.startsWith('[[') ? namePart(slug, subject, part) : part);
        }
      });
    }
    if (!lines.length) value.append(node('i', 'Not recorded'));
    list.append(node('dt', label), value);
  }
  const facts = {...subject.facts};
  for (const {label, keys} of subject.kind === 'place' ? [] : lifeEvents) {
    const [date, time, place] = keys.map(key => facts[key]);
    // A combined Dates entry already describes the record in older articles.
    const lines = [[date, time].filter(Boolean).join(', '), place].filter(Boolean);
    if (lines.length || !facts.Dates) row(label, lines);
    for (const key of keys) delete facts[key];
  }
  for (const [key, value] of Object.entries(facts)) row(key, [value]);
}

function renderArticle(slug, dog) {
  document.querySelectorAll('.biography-notice, .life-panel, .life-header, .snapshot-facts').forEach(el => el.remove());
  document.title = dog.name + ' — ' + document.querySelector('.wordmark').textContent.trim();
  document.querySelector('#article h1').textContent = dog.name;
  document.querySelector('.wiki-summary')?.remove();
  if (dog.kind !== 'human' && dog.summary) {
    const summary = node('p', wikiCaption(dog, dog.summary));
    summary.className = 'wiki-summary';
    document.querySelector('.byline').after(summary);
  }
  const article = document.querySelector('article');
  let gallery = personalGallery(article, slug, dog);
  if (dog.kind === 'human') {
    if (isEntry) article.querySelector('p[role=status]')?.remove();
    finishGallery(article, gallery, slug, dog);
    hideHumanCaptions();
    biographyPanel(article, slug, dog);
    return;
  }
  const box = document.querySelector('.infobox');
  if (box) {
    box.setAttribute('aria-label', dog.name);
    box.querySelector('strong').textContent = dog.name;
    const caption = box.querySelector('div');
    renderCaption(caption, dog.role, text => caption.append(wikiCaption(dog, text)));
    describePortrait(box, caption.textContent);
  }
  const quotations = article.querySelectorAll('blockquote');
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
        if (part.startsWith('[[')) {
          p.append(namePart(slug, dog, part, label === 'lead'));
        } else if (links.has(part)) {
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
      const story = comicSources.get(key) || (Object.hasOwn(stories, key) && stories[key]);
      if (!story) continue;
      if (!sources.has(key)) {
        sources.set(key, sources.size + 1);
        const entry = node('li'), link = node('a',story.title);
        entry.id = 'cite-' + sources.get(key);
        link.href = story.href || '../index.html#' + (story.caption ? 'story/' : '') + key;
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
  const lead = biographyLead(dog.lead);
  if (lead) paragraphs('lead', lead);
  // A reader-created dog's biography has no static infobox. Place the main
  // portrait beside its facts and leave the other photos in Personal Life.
  const cover = isEntry && dog.kind === 'dog' && lead && gallery?.querySelector('figure#photograph');
  if (cover) {
    const frame = node('div');
    frame.className = 'lead-portrait';
    frame.dataset.linkedOnly = '';
    frame.append(cover);
    article.append(frame);
    for (const link of document.querySelectorAll('a[href="#photograph"]')) link.textContent = 'Photograph';
    if (!gallery.childElementCount) gallery = null;
  }
  for (const [label,text] of Object.entries(dog.sections)) {
    const heading = node('h2',label), link = node('a',label);
    const id = 'section-' + label.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
    heading.id = id;
    for (let i = 2; document.getElementById(heading.id); i++) heading.id = id + '-' + i;
    link.href = '#' + heading.id;
    contents.lastElementChild.before(link);
    article.append(heading);
    paragraphs(label,text);
    if (gallery && heading.id === 'section-personal-life') article.append(gallery);
  }
  if (album) article.append(album);
  article.append(...quotations);
  finishGallery(article, gallery, slug, dog);
  biographyPanel(article, slug, dog, box);
}

const editButton = document.querySelector('button[data-article]');
const isEntry = editButton?.dataset.article === 'entry';
const uploadPanel = document.getElementById('upload-photos');
if (!uploadPanel && location.protocol !== 'file:') {
  // Hide the bundled captions before waiting for the editable wiki.
  if (family[editButton?.dataset.article]?.kind === 'human') hideHumanCaptions();
  const add = node('a', 'Add photos');
  add.className = 'add-photos';
  add.href = 'unidentified.html#upload-photos';
  document.querySelector('.byline').append(' ', add);
}
readWiki(() => {
  if (uploadPanel) displayUploads();
  const slug = isEntry ? wikiPathSlug() : editButton?.dataset.article;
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
