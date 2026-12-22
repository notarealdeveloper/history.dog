// One autocomplete for uploads, photo links and individual spots.
export const tidy = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ');
export const key = name => tidy(name).toLowerCase();

// A misspelling can still suggest a page. Never treat a near match as exact.
function closeWord(word, candidate) {
  if (word.length < 3 || Math.abs(word.length - candidate.length) > 1) return false;
  let i = 0;
  while (i < word.length && word[i] === candidate[i]) i++;
  if (word.length !== candidate.length) return word.length < candidate.length
    ? word.slice(i) === candidate.slice(i + 1)
    : word.slice(i + 1) === candidate.slice(i);
  return word.slice(i + 1) === candidate.slice(i + 1) ||
    (word[i] === candidate[i+1] && word[i+1] === candidate[i] && word.slice(i+2) === candidate.slice(i+2));
}

export const galleryPlaceholder = slug => typeof galleryOnly !== 'undefined' && galleryOnly.has(slug);

export function findPages(query, similar = false) {
  const words = query.split(' ');
  const pages = [];
  for (const [slug, article] of Object.entries(encyclopedia)) {
    if (galleryPlaceholder(slug)) continue;
    const aliases = [key(article.name)];
    if (Object.hasOwn(family, slug)) {
      aliases.push(key(family[slug].name));
      if (!family[slug].reference) aliases.push(slug);
    }
    const match = aliases.includes(query);
    if (words.every(word => aliases.some(alias => alias.includes(word)))) {
      const rank = match ? 0 : aliases.some(alias => alias.startsWith(query)) ? 1 : 2;
      pages.push({slug, name:article.name, rank});
    } else if (similar) {
      const tokens = aliases[0].split(/[\s-]+/);
      if (words.every(word => aliases[0].includes(word) || tokens.some(token => closeWord(word, token))))
        pages.push({slug, name:article.name, rank:3});
    }
  }
  pages.sort((a,b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return pages;
}

let opened, counter = 0;
function dismiss(event) { if (opened && !opened.form.contains(event.target)) opened.close(); }
document.addEventListener('click', dismiss);
document.addEventListener('focusin', dismiss);

export function nameField(parent, label, choose, linked = () => [], {spot = false} = {}) {
  const form = node('form');
  form.className = 'identify';
  form.innerHTML = `
    <div class="identified" aria-live="polite"></div>
    <input type="text" role="combobox" aria-autocomplete="list" aria-expanded="false"
      autocomplete="off" autocapitalize="words" spellcheck="false" maxlength="160">
    <div role="listbox" aria-label="Pages" hidden></div>
    <div role="status"></div>`;
  parent.append(form);
  const input = form.querySelector('input');
  const list = form.querySelector('[role=listbox]');
  const status = form.querySelector('[role=status]');
  list.id = 'pages-' + ++counter;
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-label', label);
  let active = -1, exact = false;

  function close() {
    if (opened?.form === form) opened = null;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function option(title, change) {
    const item = node('button', title);
    item.type = 'button';
    item.tabIndex = -1;
    item.id = list.id + '-' + list.childElementCount;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', 'false');
    item.onmousedown = event => event.preventDefault();
    item.onclick = () => choose(change);
    list.append(item);
  }

  function suggest() {
    close();
    list.replaceChildren();
    const name = tidy(input.value), query = key(name);
    if (!query || !wikiOnline) return;
    const pages = findPages(query, spot);
    exact = pages[0]?.rank === 0;
    const excluded = slug => slug === 'unidentified' || linked().includes(slug);
    if (exact && excluded(pages[0].slug)) {
      status.textContent = pages[0].slug === 'unidentified'
        ? (parent.matches('.upload-preview') ? 'Unidentified Animals' : 'Choose another page.')
        : 'Already linked to this photo.';
      return;
    }
    for (const {name,slug} of pages) if (!excluded(slug)) option('Link ' + name, {slug});
    if (!exact) {
      if (spot) option('Use “' + name + '” on this spot', {label:name});
      else option('Create “' + name + '”…', {name});
    }
    opened?.close();
    opened = {form, close};
    list.hidden = false;
    list.scrollTop = 0;
    input.setAttribute('aria-expanded', 'true');
  }

  function select(index) {
    const items = list.children;
    items[active]?.setAttribute('aria-selected', 'false');
    active = (index + items.length) % items.length;
    const item = items[active];
    item.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView({block:'nearest'});
  }

  input.oninput = () => {
    status.textContent = '';
    suggest();
  };
  input.onfocus = input.onclick = suggest;
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === 'Escape' || event.key === 'Tab') return close();
    if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    if (list.hidden) suggest();
    if (!list.hidden && list.childElementCount) select(event.key === 'ArrowDown' ? active + 1 : Math.max(active, 0) - 1);
  };
  form.onsubmit = event => {
    event.preventDefault();
    if (list.hidden) return suggest();
    // Pressing Enter on an ambiguous partial name should never publish a guess.
    if (active < 0 && !exact && list.childElementCount > 1) return select(0);
    list.children[Math.max(active, 0)].click();
  };
  return {form, input, status, list, close, suggest};
}

export function closeNames() { opened?.close(); }
