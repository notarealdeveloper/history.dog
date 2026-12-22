'use strict';

// One name field per photograph. A photograph can belong to several articles.
(() => {
  const controls = new WeakMap();
  const tidy = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const key = name => tidy(name).toLowerCase();

  function picker(figure, index) {
    const image = figure.querySelector('img');
    const file = new URL(image.src).pathname.split('/').pop();
    const linked = () => identifications[file] || [];
    const form = node('form');
    form.className = 'identify';
    form.innerHTML = `
      <div class="identified" aria-live="polite"></div>
      <input type="text" role="combobox" aria-autocomplete="list" aria-expanded="false"
        autocomplete="off" autocapitalize="words" spellcheck="false" maxlength="160">
      <div role="listbox" aria-label="Pages" hidden></div>
      <div role="status"></div>`;
    figure.append(form);
    const names = form.querySelector('.identified');
    const input = form.querySelector('input');
    const list = form.querySelector('[role=listbox]');
    const status = form.querySelector('[role=status]');
    list.id = 'pages-' + index;
    input.setAttribute('aria-controls', list.id);
    input.setAttribute('aria-label', 'Name for photo ' + (index + 1) + ' · ' + image.alt);
    let active = -1, exact = false;

    function display() {
      names.replaceChildren();
      for (const slug of linked()) {
        if (!Object.hasOwn(encyclopedia, slug)) continue;
        const name = encyclopedia[slug].name;
        const row = node('div'), page = node('a', name), remove = node('button', 'Unlink');
        page.href = wikiHref(slug);
        remove.type = 'button';
        remove.disabled = !wikiOnline;
        remove.setAttribute('aria-label', 'Unlink ' + name);
        remove.onclick = () => {
          if (confirm('Remove this photo from “' + name + '”? The page will stay.'))
            save({slug, remove:true});
        };
        row.append(page, remove);
        names.append(row);
      }
      input.placeholder = names.childElementCount ? 'Add another name' : 'Type a name';
      if (input.disabled && wikiOnline) status.textContent = '';
      input.disabled = !wikiOnline;
      if (!wikiOnline) {
        close();
        status.textContent = 'Reload when you’re online to add names.';
      } else if (!list.hidden) suggest();
    }

    async function save(change) {
      if (form.inert || !wikiOnline) return;
      if (change.name && !confirm('Create a public page for “' + change.name + '” with this photo?')) return;
      close();
      form.inert = true;
      status.textContent = 'Saving…';
      try {
        const response = await fetch('/api/wiki/identify', {
          method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({file, ...change})
        });
        const data = await response.json();
        if (!response.ok) {
          if (response.status === 409) {
            await window.refreshWiki();
            if (data.slug && !linked().includes(data.slug)) suggest();
          }
          status.textContent = data.error || 'Couldn’t save this name. Please try again.';
          return;
        }
        if (!change.remove) input.value = '';
        status.textContent = change.remove ? 'Photo unlinked.' : '';
        await window.refreshWiki();
      } catch {
        status.textContent = 'Couldn’t confirm the change. Reload to check the photo.';
      } finally {
        form.inert = false;
      }
    }

    function close() {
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
      item.onclick = () => save(change);
      list.append(item);
    }

    function suggest() {
      close();
      list.replaceChildren();
      const name = tidy(input.value), query = key(name);
      if (!query || !wikiOnline) return;
      const words = query.split(' ');
      exact = false;
      const pages = [];
      for (const [slug, article] of Object.entries(encyclopedia)) {
        const aliases = [key(article.name)];
        if (Object.hasOwn(family, slug)) aliases.push(key(family[slug].name), slug);
        const match = aliases.includes(query);
        if (match && (slug === 'unidentified' || linked().includes(slug))) {
          status.textContent = slug === 'unidentified' ? 'Choose another page.' : 'Already linked to this photo.';
          return;
        }
        if (slug === 'unidentified' || linked().includes(slug)) continue;
        if (match) exact = true;
        if (words.every(word => aliases.some(alias => alias.includes(word)))) {
          const rank = match ? 0 : aliases.some(alias => alias.startsWith(query)) ? 1 : 2;
          pages.push({slug, name:article.name, rank});
        }
      }
      pages.sort((a,b) => a.rank - b.rank || a.name.localeCompare(b.name));
      for (const page of pages) option('Link ' + page.name, {slug:page.slug});
      if (!exact) option('Create “' + name + '”…', {name});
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
      if (!list.hidden) select(event.key === 'ArrowDown' ? active + 1 : Math.max(active, 0) - 1);
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (list.hidden) return suggest();
      // Pressing Enter on an ambiguous partial name should never publish a guess.
      if (active < 0 && !exact && list.childElementCount > 1) return select(0);
      list.children[Math.max(active, 0)].click();
    };
    const dismiss = event => { if (!form.contains(event.target)) close(); };
    document.addEventListener('click', dismiss);
    document.addEventListener('focusin', dismiss);
    return display;
  }

  function refresh() {
    document.querySelectorAll('.snapshot-album figure').forEach((figure, index) => {
      if (!controls.has(figure)) controls.set(figure, picker(figure, index));
      controls.get(figure)();
    });
  }
  if (window.wikiReady) refresh();
  document.addEventListener('wiki-ready', refresh);
})();
