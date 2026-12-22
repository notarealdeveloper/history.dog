'use strict';

// One name field per photograph. A photograph can belong to several articles.
(() => {
  const controls = new WeakMap();
  const tidy = name => name.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const key = name => tidy(name).toLowerCase();

  function findPages(query) {
    const words = query.split(' ');
    const pages = [];
    for (const [slug, article] of Object.entries(encyclopedia)) {
      const aliases = [key(article.name)];
      if (Object.hasOwn(family, slug)) {
        aliases.push(key(family[slug].name));
        if (!family[slug].reference) aliases.push(slug);
      }
      const match = aliases.includes(query);
      if (words.every(word => aliases.some(alias => alias.includes(word)))) {
        const rank = match ? 0 : aliases.some(alias => alias.startsWith(query)) ? 1 : 2;
        pages.push({slug, name:article.name, rank});
      }
    }
    pages.sort((a,b) => a.rank - b.rank || a.name.localeCompare(b.name));
    return pages;
  }

  let opened, counter = 0;
  function dismiss(event) { if (opened && !opened.form.contains(event.target)) opened.close(); }
  document.addEventListener('click', dismiss);
  document.addEventListener('focusin', dismiss);

  function nameField(parent, label, choose, linked = () => []) {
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
      const pages = findPages(query);
      exact = pages[0]?.rank === 0;
      const excluded = slug => slug === 'unidentified' || linked().includes(slug);
      if (exact && excluded(pages[0].slug)) {
        status.textContent = pages[0].slug === 'unidentified'
          ? (parent.matches('.upload-preview') ? 'Unidentified Animals' : 'Choose another page.')
          : 'Already linked to this photo.';
        return;
      }
      for (const {name,slug} of pages) if (!excluded(slug)) option('Link ' + name, {slug});
      if (!exact) option('Create “' + name + '”…', {name});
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
      if (!list.hidden) select(event.key === 'ArrowDown' ? active + 1 : Math.max(active, 0) - 1);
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

  function picker(figure, index) {
    const image = figure.querySelector('img');
    const file = figure.dataset.upload || figure.dataset.photo;
    const linked = () => photoSubjects(file);
    const {form, input, status, list, close, suggest} = nameField(figure,
      'Name for photo ' + (index + 1) + ' · ' + image.alt, save, linked);
    const names = form.querySelector('.identified');

    function display() {
      names.replaceChildren();
      for (const slug of linked()) {
        if (!Object.hasOwn(encyclopedia, slug)) continue;
        const name = encyclopedia[slug].name;
        const row = node('div'), page = node('a', name);
        page.href = wikiHref(slug);
        row.append(page);
        names.append(row);
        const original = originalSitters.get(file)?.has(slug);
        if (original && !identifications[file]?.includes(slug)) {
          row.append(node('small', 'In the archive'));
          continue;
        }
        const remove = node('button', 'Unlink');
        remove.type = 'button';
        remove.disabled = !wikiOnline;
        remove.setAttribute('aria-label', 'Unlink ' + name);
        remove.onclick = () => {
          const message = original ? 'Remove the extra link to “' + name + '”? The original photograph will stay.' :
            'Remove this photo from “' + name + '”? The page will stay.';
          if (confirm(message)) save({slug, remove:true});
        };
        row.append(remove);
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

    return display;
  }

  // The browser's image decoder applies the camera orientation. Re-encoding
  // the displayed pixels keeps the original file and its location tags local.
  async function prepare(file) {
    if (file.type === 'image/svg+xml') throw Error('Unsupported format');
    const image = new Image(), canvas = node('canvas');
    const url = URL.createObjectURL(file);
    const draw = edge => {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d');
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    };
    try {
      image.src = url;
      await image.decode();
      draw(240);
      const thumbnail = canvas.toDataURL('image/jpeg', .85);
      for (const edge of [2048, 1536, 1024]) {
        draw(edge);
        for (const quality of [.89, .76, .6]) {
          const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
          if (blob?.type === 'image/jpeg' && blob.size && blob.size <= 1310720) return {thumbnail, blob};
        }
      }
      throw Error('Too large');
    } finally {
      URL.revokeObjectURL(url);
      canvas.width = canvas.height = 0;
    }
  }

  // Match exact names even if the reader types a name without choosing a suggestion.
  function destination(value) {
    const name = tidy(value);
    if (!name) return {};
    const [page] = findPages(key(name));
    if (page?.rank !== 0) return {name};
    return page.slug === 'unidentified' ? {} : {slug:page.slug};
  }

  function uploader(root) {
    root.innerHTML = `
      <input type="file" accept="image/*" multiple hidden>
      <button type="button" class="upload-add">Add photos</button>
      <p>Type a name to find or create a page. Leave it blank for Unidentified Animals. Published photos are visible to everyone.</p>
      <div class="upload-list"></div>
      <button type="button" class="upload-publish" hidden></button>
      <div class="upload-progress" role="status"></div>
      <div class="upload-results"></div>`;
    const files = root.querySelector('[type=file]'), add = root.querySelector('.upload-add');
    const publish = root.querySelector('.upload-publish'), progress = root.querySelector('.upload-progress');
    const previews = root.querySelector('.upload-list'), results = root.querySelector('.upload-results');
    const queue = new Set();
    const count = n => n === 1 ? '1 photo' : n + ' photos';
    let decoding = Promise.resolve(), busy = false, number = 0;

    function sync() {
      const ready = [...queue].filter(item => item.blob);
      add.disabled = files.disabled = busy || !wikiOnline;
      publish.hidden = !ready.length;
      publish.disabled = busy || !wikiOnline || !ready.length || [...queue].some(item => item.loading);
      publish.textContent = (ready.some(item => item.retry) ? 'Retry ' : 'Publish ') + count(ready.length);
      previews.inert = busy;
      if (!wikiOnline) progress.textContent = 'Reconnect to publish photos.';
      else if (progress.textContent === 'Reconnect to publish photos.') progress.textContent = '';
    }

    function preview(file) {
      const row = node('div'), image = node('img'), remove = node('button', 'Remove');
      row.className = 'upload-preview';
      image.alt = 'Photo ' + ++number;
      remove.type = 'button';
      remove.className = 'upload-remove';
      remove.setAttribute('aria-label', 'Remove photo ' + number);
      row.append(image, remove);
      previews.append(row);
      const {input, status, close} = nameField(row, 'Name for upload ' + number + ' (optional)', change => {
        input.value = change.name || encyclopedia[change.slug].name;
        status.textContent = change.name ? 'New page' : 'Existing page';
        close();
      });
      input.placeholder = 'Name (optional)';
      status.textContent = 'Preparing…';
      const item = {row, image, input, status, loading:true};
      queue.add(item);
      remove.onclick = () => {
        close();
        queue.delete(item);
        row.remove();
        sync();
      };
      // Decode one full-size camera original at a time on phones.
      decoding = decoding.then(async () => {
        if (!queue.has(item)) return;
        try {
          const {blob, thumbnail} = await prepare(file);
          item.blob = blob;
          image.src = thumbnail;
          if (status.textContent === 'Preparing…') status.textContent = '';
        } catch {
          image.alt = file.name;
          close();
          input.hidden = true;
          status.textContent = 'Couldn’t read this photo. Try a JPEG or PNG.';
        }
        item.loading = false;
        sync();
      });
    }

    add.onclick = () => files.click();
    files.onchange = () => {
      if (busy || !files.files.length) return;
      progress.textContent = '';
      for (const file of files.files) preview(file);
      files.value = '';
      sync();
    };
    publish.onclick = async () => {
      if (busy || publish.disabled) return;
      const batch = [...queue].filter(item => item.blob);
      const newNames = new Map();
      for (const item of batch) {
        item.target = destination(item.input.value);
        const {name} = item.target;
        if (name && !newNames.has(key(name))) newNames.set(key(name), name);
      }
      const pages = [...newNames.values()].map(name => '“' + name + '”').join(', ');
      const question = 'Publish ' + count(batch.length) + ' publicly on history.dog?' +
        (pages ? '\n\nCreate ' + (newNames.size === 1 ? 'a new page' : 'new pages') + ' for ' + pages + '?' : '');
      if (!confirm(question)) return;
      opened?.close();
      busy = true;
      sync();
      const created = new Map();
      let saved = 0, limited = false;
      try {
        for (const [index, item] of batch.entries()) {
          progress.textContent = 'Publishing ' + (index + 1) + ' of ' + batch.length + '…';
          const {name} = item.target;
          const slug = name && created.get(key(name));
          const target = slug ? {slug} : item.target;
          item.retry = true;
          item.status.textContent = 'Publishing…';
          try {
            const response = await fetch('/api/wiki/photos', {
              method:'POST', redirect:'error', body:item.blob,
              headers:{'Content-Type':'image/jpeg', 'X-Photo-Target':encodeURIComponent(JSON.stringify(target))}
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
              item.status.textContent = data.error || 'Couldn’t publish this photo.';
              if (response.status === 429) { limited = true; break; }
              continue;
            }
            if (!data.file) throw Error('Missing photo');
            if (name && data.slug) created.set(key(name), data.slug);
            queue.delete(item);
            item.row.remove();
            saved++;
            const result = node('a', data.name || 'Unidentified Animals');
            result.href = data.slug ? wikiHref(data.slug) :
              new URLSearchParams(location.search).has('photo') ? editPhotoURL(data.file) : '#' + data.file;
            result.className = 'upload-result';
            item.image.alt = '';
            result.prepend(item.image);
            results.append(result);
          } catch {
            item.status.textContent = 'Lost connection. Check the gallery before retrying.';
          }
        }
        progress.textContent = 'Published ' + count(saved) + '.' +
          (limited ? ' Wait a minute, then retry the remaining photos.' :
            saved < batch.length ? ' Check the remaining photos and retry.' : '');
        await window.refreshWiki();
      } finally {
        busy = false;
        sync();
      }
    };
    return sync;
  }

  let syncUploads;
  function refresh() {
    const root = document.getElementById('upload-photos');
    if (root) {
      syncUploads ??= uploader(root);
      syncUploads();
    }
    document.querySelectorAll('.snapshot-album figure').forEach((figure, index) => {
      if (!controls.has(figure)) controls.set(figure, picker(figure, index));
      controls.get(figure)();
    });
  }
  if (window.wikiReady) refresh();
  document.addEventListener('wiki-ready', refresh);
})();
