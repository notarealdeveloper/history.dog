'use strict';

// One name field per photograph or selection. A photograph can belong to several articles.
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

  const count = n => n === 1 ? '1 photo' : n + ' photos';

  function pageType(label) {
    const kind = node('select');
    kind.setAttribute('aria-label', label);
    for (const [value, label] of [['animal','New animal'],['dog','New dog'],['human','New person']])
      kind.add(new Option(label, value));
    return kind;
  }

  function photoButton(image, number) {
    const select = node('button');
    select.type = 'button';
    select.className = 'upload-select';
    select.setAttribute('aria-label', 'Select photo ' + number);
    select.setAttribute('aria-pressed', 'false');
    select.append(image);
    return select;
  }

  function selectionBar(before, className, applySelection) {
    const selected = new Set(), panel = node('div');
    panel.className = 'photo-selection ' + className;
    panel.hidden = true;
    panel.innerHTML = '<div><strong role="status"></strong><button type="button" class="upload-clear">Clear selection</button></div>';
    before.before(panel);
    const selectionCount = panel.querySelector('strong');
    const group = nameField(panel, 'Name for selected photos', applySelection);
    group.input.placeholder = 'Name for selected photos';
    const apply = node('button', 'Apply');
    apply.type = 'button';
    apply.className = 'upload-apply-selected';
    apply.disabled = true;
    group.input.after(apply);
    group.input.addEventListener('input', () => { apply.disabled = !tidy(group.input.value); });
    apply.onclick = () => applySelection(destination(group.input.value));
    panel.querySelector('.upload-clear').onclick = clearSelection;

    function clearSelection() {
      for (const item of selected) item.select.setAttribute('aria-pressed', 'false');
      selected.clear();
      group.close();
      group.input.value = group.status.textContent = '';
      apply.disabled = true;
      panel.hidden = true;
    }

    function toggleSelection(item) {
      if (!selected.delete(item)) selected.add(item);
      item.select.setAttribute('aria-pressed', String(selected.has(item)));
      if (!selected.size) return clearSelection();
      panel.hidden = false;
      selectionCount.textContent = count(selected.size) + ' selected';
    }

    return {panel, group, selected, toggleSelection, clearSelection};
  }

  function uploader(root) {
    root.innerHTML = `
      <input type="file" accept="image/*" multiple hidden>
      <button type="button" class="upload-add">Add photos</button>
      <p>Tap photos to tag them together, or tag each one separately. Untagged photos go to Unidentified Animals. Everyone can see the photos you publish.</p>
      <div class="upload-list"></div>
      <button type="button" class="upload-publish" hidden></button>
      <div class="upload-progress" role="status"></div>
      <div class="upload-results"></div>`;
    const files = root.querySelector('[type=file]'), add = root.querySelector('.upload-add');
    const publish = root.querySelector('.upload-publish'), progress = root.querySelector('.upload-progress');
    const previews = root.querySelector('.upload-list'), results = root.querySelector('.upload-results');
    const queue = new Set(), subjects = new Map();
    const {panel, group, selected, toggleSelection, clearSelection} =
      selectionBar(previews, 'upload-selection', applySelection);
    let decoding = Promise.resolve(), busy = false, number = 0;

    // Each preview owns its set of tags. Sharing the subjects means choosing
    // a page type or creating a page once works across the whole batch.
    function subject({name, slug}) {
      if (!slug && !name) return;
      const title = slug ? encyclopedia[slug].name : name;
      const id = key(title);
      if (!subjects.has(id)) subjects.set(id, {name:title, kind:'animal'});
      const tag = subjects.get(id);
      if (slug) tag.slug = slug;
      return tag;
    }

    function updateActions() {
      const items = [...queue].filter(item => !item.input.hidden);
      const totals = new Map();
      for (const item of items)
        for (const tag of item.tags) totals.set(tag, (totals.get(tag) || 0) + 1);
      for (const item of items) {
        const tags = [...item.tags];
        const typing = Boolean(tidy(item.input.value));
        const missing = tags.some(tag => totals.get(tag) < items.length);
        if (item.status.textContent.startsWith('Applied to all') &&
            (missing || item.status.textContent !== 'Applied to all ' + count(items.length) + '.'))
          item.status.textContent = '';
        item.apply.hidden = items.length < 2 || (!typing && !missing);
        item.apply.textContent = 'Apply ' + (tags.length + Number(typing) > 1 ? 'names ' : '') + 'to all ' + items.length;
      }
    }

    function sync() {
      const ready = [...queue].filter(item => item.blob);
      add.disabled = files.disabled = busy || !wikiOnline;
      publish.hidden = !ready.length;
      publish.disabled = busy || !wikiOnline || !ready.length || [...queue].some(item => item.loading);
      publish.textContent = (ready.some(item => item.retry) ? 'Retry ' : 'Publish ') + count(ready.length);
      previews.inert = busy;
      panel.inert = busy;
      if (!queue.size) subjects.clear();
      updateActions();
      if (!wikiOnline) progress.textContent = 'Reconnect to publish photos.';
      else if (progress.textContent === 'Reconnect to publish photos.') progress.textContent = '';
    }

    function showTags(item) {
      item.labels.replaceChildren();
      for (const tag of item.tags) {
        const chip = node('span'), title = node('span', tag.name), remove = node('button', '×');
        chip.className = 'upload-tag';
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remove ' + tag.name + ' from photo ' + item.number);
        remove.onclick = () => {
          item.tags.delete(tag);
          item.close();
          item.status.textContent = '';
          showTags(item);
          updateActions();
        };
        chip.append(title);
        if (!tag.slug) {
          const kind = pageType('New page type for ' + tag.name);
          kind.value = tag.kind;
          kind.onchange = () => {
            tag.kind = kind.value;
            for (const other of queue) if (other !== item && other.tags.has(tag)) showTags(other);
          };
          chip.append(kind);
        }
        chip.append(remove);
        item.labels.append(chip);
      }
      item.input.placeholder = item.tags.size ? 'Add another name' : 'Name (optional)';
    }

    function accept(item, change = destination(item.input.value)) {
      const tag = subject(change);
      item.close();
      if (tag) item.tags.add(tag);
      item.input.value = '';
      item.status.textContent = '';
      showTags(item);
    }

    function applyTags(items, tags) {
      for (const item of items) {
        // Preserve unrelated tags and anything still being typed on another photo.
        for (const tag of tags) item.tags.add(tag);
        const {name, slug} = destination(item.input.value);
        const title = slug ? encyclopedia[slug].name : name;
        if (title && tags.has(subjects.get(key(title)))) accept(item);
        else showTags(item);
      }
      updateActions();
    }

    function applyToAll(source) {
      accept(source);
      const items = [...queue].filter(item => !item.input.hidden);
      applyTags(items, source.tags);
      source.status.textContent = 'Applied to all ' + count(items.length) + '.';
    }

    function applySelection(change) {
      const tag = subject(change);
      if (!tag || !selected.size) return;
      applyTags(selected, new Set([tag]));
      clearSelection();
    }

    function preview(file) {
      const row = node('div'), image = node('img'), remove = node('button', 'Remove photo');
      row.className = 'upload-preview';
      image.alt = 'Photo ' + ++number;
      const select = photoButton(image, number);
      remove.type = 'button';
      remove.className = 'upload-remove';
      remove.setAttribute('aria-label', 'Remove photo ' + number);
      row.append(select, remove);
      previews.append(row);
      const item = {row, image, select, number, tags:new Set(), loading:true};
      select.onclick = () => toggleSelection(item);
      const {form, input, status, close} = nameField(row, 'Name for upload ' + number + ' (optional)', change => {
        accept(item, change);
        updateActions();
      }, () => [...item.tags].map(tag => tag.slug));
      const labels = form.querySelector('.identified'), apply = node('button');
      labels.className = 'upload-tags';
      apply.type = 'button';
      apply.className = 'upload-apply';
      apply.onclick = () => applyToAll(item);
      form.append(apply);
      Object.assign(item, {input, status, close, labels, apply});
      input.addEventListener('input', updateActions);
      input.placeholder = 'Name (optional)';
      status.textContent = 'Preparing…';
      queue.add(item);
      remove.onclick = () => {
        close();
        if (selected.has(item)) toggleSelection(item);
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
          select.disabled = true;
          if (selected.has(item)) toggleSelection(item);
          input.hidden = true;
          labels.replaceChildren();
          apply.hidden = true;
          status.textContent = 'Couldn’t read this photo. Try a JPEG or PNG.';
        }
        item.loading = false;
        sync();
      });
    }

    function receipt(item, data) {
      const result = node('div'), names = node('span');
      result.className = 'upload-result';
      item.image.alt = '';
      for (const {slug, name, path} of data.subjects) {
        const link = node('a', name);
        link.href = path || wikiHref(slug);
        if (names.childElementCount) names.append(', ');
        names.append(link);
      }
      if (!data.subjects.length) {
        const link = node('a', 'Unidentified Animals');
        link.href = new URLSearchParams(location.search).has('photo') ? editPhotoURL(data.file) : '#' + data.file;
        names.append(link);
      }
      result.append(item.image, names);
      results.append(result);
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
      if (selected.size && tidy(group.input.value)) applySelection(destination(group.input.value));
      const batch = [...queue].filter(item => item.blob);
      const newNames = new Set();
      for (const item of batch) {
        // A final name can still be in the box when the reader taps Publish.
        if (item.input.value) accept(item);
        for (const tag of item.tags) if (!tag.slug) newNames.add(tag.name);
      }
      updateActions();
      const pages = [...newNames].map(name => '“' + name + '”').join(', ');
      const question = 'Publish ' + count(batch.length) + ' publicly on history.dog?' +
        (pages ? '\n\nCreate ' + (newNames.size === 1 ? 'a new page' : 'new pages') + ' for ' + pages + '?' : '');
      if (!confirm(question)) return;
      clearSelection();
      opened?.close();
      busy = true;
      sync();
      let saved = 0, limited = false;
      try {
        for (const [index, item] of batch.entries()) {
          progress.textContent = 'Publishing ' + (index + 1) + ' of ' + batch.length + '…';
          const tags = [...item.tags];
          const targets = tags.map(({slug, name, kind}) => slug ? {slug} : {name, kind});
          item.retry = true;
          item.status.textContent = 'Publishing…';
          try {
            const response = await fetch('/api/wiki/photos', {
              method:'POST', redirect:'error', body:item.blob,
              headers:{'Content-Type':'image/jpeg', 'X-Photo-Target':encodeURIComponent(JSON.stringify({targets}))}
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) {
              item.status.textContent = data.error || 'Couldn’t publish this photo.';
              if (response.status === 429) { limited = true; break; }
              continue;
            }
            if (!data.file || data.subjects?.length !== tags.length) throw Error('Incomplete receipt');
            // Later photos and retries refer to the page already created.
            data.subjects.forEach(({slug}, i) => { tags[i].slug = slug; });
            queue.delete(item);
            item.row.remove();
            saved++;
            receipt(item, data);
          } catch {
            item.status.textContent = 'Lost connection. Check the gallery before retrying.';
          }
        }
        progress.textContent = 'Published ' + count(saved) + '.' +
          (limited ? ' Wait a minute, then retry the remaining photos.' :
            saved < batch.length ? ' Check the remaining photos and retry.' : '');
        await window.refreshWiki();
        for (const item of queue) if (item.blob) showTags(item);
      } finally {
        busy = false;
        sync();
      }
    };
    return sync;
  }

  // Keep the upload queue and the published album independent. In a named
  // album leave normal image links alone until the reader chooses Tag photos.
  function galleryTools(album, inbox) {
    const {panel, group, selected, toggleSelection, clearSelection} =
      selectionBar(album, 'gallery-selection', save);
    const kind = pageType('New page type');
    kind.hidden = true;
    group.list.after(kind);
    function resetKind() {
      kind.hidden = true;
      kind.value = 'animal';
    }
    panel.querySelector('.upload-clear').addEventListener('click', resetKind);
    group.input.addEventListener('input', () => {
      kind.hidden = !destination(group.input.value).name;
    });
    const receipt = node('div'), toggle = node('button', 'Tag photos');
    receipt.className = 'gallery-result';
    receipt.setAttribute('role', 'status');
    toggle.className = 'gallery-toggle';
    toggle.type = 'button';
    let active = inbox, busy = false;
    const items = new Map();
    toggle.onclick = () => {
      active = !active;
      clearSelection();
      resetKind();
      sync(album);
    };

    async function save(change) {
      if (busy || !wikiOnline || !selected.size || (!change.slug && !change.name)) return;
      const files = [...selected].map(item => item.file);
      const action = change.name ? 'Create a page for “' + change.name + '” and link it to ' :
        'Link “' + encyclopedia[change.slug].name + '” to ';
      if (!confirm(action + count(files.length) + '?')) return;
      if (change.name) change.kind = kind.value;
      group.close();
      busy = panel.inert = album.inert = toggle.disabled = true;
      group.status.textContent = 'Saving…';
      try {
        const response = await fetch('/api/wiki/identify', {
          method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
          body:JSON.stringify({files, ...change})
        });
        const data = await response.json();
        if (!response.ok) {
          group.status.textContent = data.error || 'Couldn’t save these names. Please try again.';
          if (response.status === 409) await window.refreshWiki();
          return;
        }
        clearSelection();
        resetKind();
        const link = node('a', data.name);
        link.href = data.path || wikiHref(data.slug);
        receipt.replaceChildren('Linked ' + count(files.length) + ' to ', link, '.');
        await window.refreshWiki();
        receipt.scrollIntoView({block:'nearest'});
      } catch {
        group.status.textContent = 'Couldn’t confirm the change. Reload to check the photos.';
      } finally {
        busy = panel.inert = album.inert = toggle.disabled = false;
      }
    }

    function sync(current) {
      album = current;
      const figures = album?.querySelectorAll(inbox ? 'figure' : 'figure[data-linked-photo]') || [];
      if (!inbox && figures.length) {
        album.before(toggle);
        toggle.textContent = active ? 'Done tagging' : 'Tag photos';
        toggle.disabled = busy || !wikiOnline;
      } else toggle.remove();
      if (album) album.before(receipt, panel);
      else { panel.remove(); receipt.remove(); }
      const present = new Set();
      figures.forEach((figure, i) => {
        const {upload, photo, linkedPhoto} = figure.dataset;
        const file = upload || photo || linkedPhoto;
        const image = figure.querySelector('img');
        let item = items.get(file);
        if (!item) {
          item = {file};
          items.set(file, item);
        }
        present.add(file);
        if (item.figure !== figure) {
          item.figure = figure;
          item.link = image.closest('a');
          item.select = null;
        }
        if (active && !item.select && !album.hasAttribute('data-single')) {
          const select = item.select = photoButton(image, i + 1);
          select.setAttribute('aria-pressed', String(selected.has(item)));
          select.onclick = () => {
            receipt.replaceChildren();
            if (!selected.has(item) && selected.size >= 500) {
              group.status.textContent = 'Select up to 500 photos at a time.';
              return;
            }
            group.status.textContent = '';
            toggleSelection(item);
            if (!selected.size) resetKind();
          };
          item.link.before(select);
          item.link.className = 'photo-full';
          item.link.textContent = 'Full size';
          if (!inbox) figure.querySelector('.photo-names').prepend(item.link);
        } else if (!active && item.select) {
          item.select.replaceWith(item.link);
          item.link.className = '';
          item.link.replaceChildren(image);
          item.select = null;
        }
        if (item.select) item.select.disabled = !wikiOnline;
      });
      for (const [file, item] of items) {
        if (present.has(file)) continue;
        if (selected.has(item)) toggleSelection(item);
        items.delete(file);
      }
      panel.inert = busy || !wikiOnline;
    }
    return sync;
  }

  let syncUploads, syncGallery;
  function refresh() {
    const root = document.getElementById('upload-photos');
    if (root) {
      syncUploads ??= uploader(root);
      syncUploads();
    }
    const album = document.querySelector(root ? '.snapshot-album' : '.personal-gallery');
    if (album) syncGallery ??= galleryTools(album, Boolean(root));
    syncGallery?.(album);
    if (!root || !album) return;
    const intro = album.closest('article').querySelector('p');
    if (intro && wikiOnline) intro.textContent = album.hasAttribute('data-single') ? 'Type a name to link or create a page.' :
      album.childElementCount ? 'Tap photos to tag them together, or type a name under one photo.' :
      'All photographs have been identified.';
    album.querySelectorAll('figure').forEach((figure, index) => {
      if (!controls.has(figure)) {
        const image = figure.querySelector('img');
        const rotate = node('button', 'Rotate');
        rotate.className = 'gallery-rotate';
        rotate.type = 'button';
        rotate.onclick = async () => {
          const {openPhotoEditor} = await import('./wiki-edit.js');
          openPhotoEditor(figure.id, image.alt);
        };
        const actions = node('div'), link = figure.querySelector('.photo-full');
        actions.className = 'photo-names';
        if (link) actions.append(link);
        actions.append(rotate);
        figure.append(actions);
        controls.set(figure, picker(figure, index));
      }
      figure.querySelector('.gallery-rotate').disabled = !wikiOnline;
      controls.get(figure)();
    });
  }
  if (window.wikiReady) refresh();
  document.addEventListener('wiki-ready', refresh);
})();
