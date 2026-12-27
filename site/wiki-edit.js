import './accessibility.js';

const edit = document.querySelector('button[data-article]');
const history = document.querySelector('button.history');

function enable() {
  document.querySelector('.section-edit')?.remove();
  const life = document.querySelector('.edit-life');
  if (!wikiOnline || !Object.hasOwn(encyclopedia, edit.dataset.article)) {
    edit.hidden = history.hidden = true;
    if (life) life.hidden = true;
    return;
  }
  edit.hidden = history.hidden = false;
  edit.onclick = () => openWiki(false);
  history.onclick = () => openWiki(true);
  if (life) {
    life.hidden = false;
    life.onclick = () => openWiki(false, life);
  }
  const gallery = document.querySelector('.personal-gallery');
  if (gallery) {
    const control = button(gallery.parentNode, 'Edit', () => openWiki(false, control));
    control.className = 'section-edit';
    control.setAttribute('aria-label', 'Edit photos and Personal Life');
    const heading = document.getElementById('section-personal-life');
    if (heading) heading.after(control);
    else gallery.before(control);
  }
}
if (edit && history) {
  if (window.wikiReady) enable();
  document.addEventListener('wiki-ready', enable);
}

export function add(parent, tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

function button(parent, text, action) {
  const control = add(parent, 'button', text);
  control.type = 'button';
  control.onclick = action;
  return control;
}

function field(parent, name, label, value, maxLength, rows) {
  const control = add(add(parent, 'label', label), rows ? 'textarea' : 'input');
  Object.assign(control, {name, maxLength, value, required:true});
  if (rows) control.rows = rows;
  return control;
}

// Preview the original in a square so a quarter turn never crops a tall or wide photo.
function photoRow(body, article, file, label) {
  const row = add(body, 'figure');
  row.className = 'wiki-photo';
  row.dataset.file = file;
  const photo = add(row, 'img');
  photo.alt = label;
  photo.loading = 'lazy';
  photo.src = photoURL(file, false, 0);
  const info = add(row, 'div');
  const controls = add(row, 'div');
  controls.className = 'wiki-turns';
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', label);
  const original = article.rotations?.[file] || 0;
  let degrees = original;
  function rotate(delta) {
    degrees = (degrees + delta + 360) % 360;
    photo.classList.toggle('quarter-turn', degrees % 180 !== 0);
    photo.style.transform = 'rotate(' + degrees + 'deg)';
    angle.value = degrees + '°';
    if (degrees === original) delete row.dataset.rotation;
    else row.dataset.rotation = degrees;
  }
  button(controls, 'Rotate left', () => rotate(-90));
  button(controls, 'Rotate right', () => rotate(90));
  const angle = add(controls, 'output');
  angle.setAttribute('aria-label', 'Clockwise rotation');
  rotate(0);
  return {photo, info};
}

function rotationChanges(body) {
  return Object.fromEntries([...body.querySelectorAll('.wiki-photo[data-rotation]')]
    .map(row => [row.dataset.file, Number(row.dataset.rotation)]));
}

export function textBox(parent, name, label, value, maxLength, single = false) {
  const input = add(parent, single ? 'input' : 'textarea');
  Object.assign(input, {name, maxLength, value, required:true, className:'inline-field', placeholder:label});
  if (!single) input.rows = 1;
  input.setAttribute('aria-label', label);
  return input;
}

function editRows(parent, entries, sections, reserved) {
  const more = button(parent, sections ? 'Add section' : 'Add fact', () => row('', '').focus());
  more.className = 'edit-control';
  const rows = new Map();
  function row(key, value) {
    const pair = document.createElement('div');
    pair.className = sections ? 'wiki-section' : 'wiki-fact';
    pair.dataset.original = key;
    more.before(pair);
    const label = sections ? textBox(add(pair, 'h2'), 'heading', 'Heading', key, 100, true)
                           : textBox(pair, 'fact-label', 'Label', key, 100, true);
    const body = sections ? textBox(pair, 'body', 'Section text', value, 12000)
                          : textBox(pair, 'fact-value', 'Value', value, 1000);
    rows.set(pair, {label, body});
    const remove = button(pair, 'Remove', () => {
      rows.delete(pair);
      pair.dispatchEvent(new Event('input', {bubbles:true}));
      pair.remove();
      more.disabled = false;
      more.focus({preventScroll:true});
    });
    remove.className = 'edit-control remove-row';
    remove.setAttribute('aria-label', 'Remove ' + (key || (sections ? 'section' : 'fact')));
    more.disabled = rows.size >= 40;
    return label;
  }
  for (const [name, value] of Object.entries(entries)) row(name, value);
  return (references, originals) => {
    const values = Object.create(null);
    for (const [pair, {label, body}] of rows) {
      const key = label.value.trim();
      if (reserved?.has(key)) {
        label.focus();
        throw Error('Use the Born and Died fields above for this detail.');
      }
      if (!key || Object.hasOwn(values, key) || key === 'lead' || key in Object.prototype || key === 'prototype') {
        label.focus();
        throw Error('Please use a different ' + (sections ? 'heading.' : 'fact label.'));
      }
      values[key] = body.value.trim();
      if (references) references[key] = originals[pair.dataset.original] || [];
    }
    return values;
  };
}

// Keep the existing fact format so a date, a time or a place can stand alone.
// Text inputs also accept an approximate year or a family description.
function editFacts(panel, facts = {}) {
  panel.classList.add('life-fields');
  add(panel, 'small', 'All fields optional').className = 'life-hint';
  const inputs = new Map();
  for (const {label, id, keys} of lifeEvents) {
    const group = add(panel, 'fieldset');
    group.className = 'life-event';
    add(group, 'legend', label);
    const event = id === 'birth' ? 'Birth' : 'Death';
    for (const [index, part] of ['Date', 'Time', 'Place'].entries()) {
      const key = keys[index];
      if (key === 'Birth time') {
        // Preserve older entries without turning them into editable custom facts.
        inputs.set(key, null);
        continue;
      }
      const row = add(group, 'label');
      add(row, 'span', part);
      // A custom fact saved before these fields existed can span lines.
      const initial = facts[key]?.replace(/\n+/g, ' ') || '';
      const input = textBox(row, id + '-' + part.toLowerCase(), event + ' ' + part.toLowerCase(),
        initial, 1000, true);
      input.type = 'text';
      input.autocomplete = 'off';
      input.defaultValue = initial;
      input.required = false;
      input.placeholder = ['Year or full date', 'e.g. 3:15 PM', 'Town or region'][index];
      inputs.set(key, input);
    }
  }
  const birth = inputs.get('Birthplace'), death = inputs.get('Place of death');
  const same = button(death.closest('fieldset'), 'Same as birth place', () => {
    death.value = birth.value.trim();
    death.dispatchEvent(new Event('input', {bubbles:true}));
  });
  same.className = 'edit-control same-place';
  const update = () => { same.disabled = !birth.value.trim(); };
  birth.addEventListener('input', update);
  update();

  const custom = Object.fromEntries(Object.entries(facts).filter(([key]) => !inputs.has(key)));
  const rows = editRows(panel, custom, false, inputs);
  return () => {
    const values = rows();
    for (const [key, input] of inputs) {
      const value = !input || input.value === input.defaultValue ? facts[key] : input.value.trim();
      if (value) values[key] = value;
    }
    // Avoid a revision just for reordering previously entered facts.
    const keys = new Set([...Object.keys(facts), ...Object.keys(values)]);
    return Object.fromEntries([...keys].filter(key => Object.hasOwn(values, key)).map(key => [key, values[key]]));
  };
}

// Swap only the editable parts. Preserve the original reader nodes and their
// listeners so Cancel restores the same gallery, navigation and scroll context.
function editor(root, article, trigger) {
  const slug = edit.dataset.article;
  const subject = family[slug];
  const human = article.kind === 'human';
  const original = root.querySelector('article');
  const body = original.cloneNode(false);
  const title = document.createElement('h1');
  const name = textBox(title, 'name', 'Name', article.name, 160, true);
  name.placeholder = '';
  // Numbered references survive renames. Match only this sitter's own label.
  const label = 'Unidentified ' + article.reference;
  let keepOriginal = false;
  if (article.reference && article.name.startsWith(label)) {
    const suffix = article.name.slice(label.length);
    if (!suffix) {
      Object.assign(name, {value:'', placeholder:label, required:false});
    } else if (/^\p{L}/u.test(suffix)) {
      // An earlier editor could append a name directly to the label. Show the
      // name, but don't publish a correction when only another field changes.
      name.value = suffix;
      keepOriginal = true;
      name.oninput = () => { keepOriginal = false; };
    }
  }
  const draftName = () => keepOriginal ? article.name : name.value.trim() || name.placeholder;
  const box = root.querySelector('.infobox')?.cloneNode(true);
  const summaryRow = document.createElement('p');
  summaryRow.className = 'wiki-summary';
  const captions = new Map();
  let summary, role, lead, sections;
  if (!human) {
    summary = textBox(summaryRow, 'summary', 'Short summary for the family index (optional)', article.summary || '', 500);
    summary.required = false;
    lead = textBox(add(body, 'p'), 'lead', 'Introduction', biographyLead(article.lead), 12000);
    lead.required = Boolean(lead.value);
    if (box) {
      const byName = box.querySelector('strong');
      name.addEventListener('input', () => { byName.textContent = draftName(); });
      const caption = box.querySelector(':scope > div');
      caption.replaceChildren();
      role = textBox(caption, 'role', 'Photograph caption', article.role, 500);
    }
    sections = editRows(body, article.sections, true);
    const headings = original.querySelectorAll('h2:not([data-linked-only])');
    body.querySelectorAll('h2').forEach((heading, i) => {
      if (headings[i]?.id) heading.id = headings[i].id;
    });
  }

  const album = original.querySelector('.snapshot-album');
  const primary = (album || !subject) && linkedPhoto(article);
  const captionFile = (album || !subject) && originalPhoto(article);
  const pictures = new Map();
  if (captionFile) pictures.set(captionFile, {label:photoGroups[captionFile] ? 'Group photograph' : 'Main photograph', value:article.role});
  for (const {file, label, caption} of subject?.gallery || []) {
    pictures.set(file, {label:wikiCaption(article, label), value:article.captions?.[file] ?? caption});
  }
  for (const file of article.identified || []) {
    if (!pictures.has(file)) pictures.set(file, {label:'Linked photograph'});
  }
  if (pictures.size) {
    const personal = body.querySelector('[data-original="Personal Life"]');
    const gallery = add(body, 'div');
    gallery.className = album ? 'snapshot-album' : 'personal-gallery';
    if (personal) personal.after(gallery);
    else if (!album) {
      const heading = document.createElement('h2');
      heading.textContent = 'Personal Life';
      heading.id = 'section-personal-life';
      gallery.before(heading);
    }
    for (const [file, {label, value}] of pictures) {
      const {photo, info} = photoRow(gallery, article, file, label);
      const canonical = photoText(file);
      if (file === primary) {
        photo.parentElement.id = 'photograph';
        gallery.prepend(photo.parentElement);
      }
      if (photoGroups[file]) photo.parentElement.dataset.groupPhoto = file;
      if (canonical.slug !== slug || value === undefined) {
        photo.alt = photoDescription(file);
        if (!human && canonical.value) info.append(document.createTextNode(photo.alt));
        continue;
      }
      let input;
      if (!human) {
        input = textBox(info, file === captionFile ? 'role' : 'caption', 'Caption · ' + label, value, 500);
        if (file === captionFile) role = input;
        else captions.set(file, input);
      }
      function describe() {
        photo.alt = wikiCaption({...article, name:draftName()}, input?.value ?? value);
      }
      name.addEventListener('input', describe);
      input?.addEventListener('input', describe);
      describe();
    }
  }
  const panel = document.createElement(box ? 'div' : 'aside');
  if (box) {
    box.querySelector('.life-header')?.remove();
    box.querySelector('dl').replaceWith(panel);
  } else {
    panel.className = 'life-panel';
    placeLifePanel(body, panel);
  }
  const facts = article.kind === 'place' ? editRows(panel, article.facts, false) : editFacts(panel, article.facts);
  if (!human && !role && !pictures.size) role = textBox(body, 'role', 'Photograph caption', article.role, 500);
  for (const quote of original.querySelectorAll('blockquote')) body.append(quote.cloneNode(true));

  const replaced = new Map([[title,root.querySelector('h1')], [body,original]]);
  if (box) replaced.set(box, root.querySelector('.infobox'));
  if (summary) {
    const old = root.querySelector('.wiki-summary');
    if (old) replaced.set(summaryRow, old);
    else root.querySelector('.byline').after(summaryRow);
  }
  for (const [next, prev] of replaced) prev.replaceWith(next);
  if (trigger !== edit) {
    const target = trigger.matches('.edit-life') ? panel.querySelector('[name=birth-date]') :
      body.querySelector('[data-original="Personal Life"] textarea') || body.querySelector('.wiki-photo :is(textarea,button)');
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center'});
  } else if (name.getBoundingClientRect().bottom > 0) {
    name.focus({preventScroll:true});
  }
  return {
    cleanup() {
      for (const [next, prev] of replaced) next.replaceWith(prev);
      summaryRow.remove();
    },
    draft() {
      const draft = {...article, name:draftName(), facts:facts()};
      delete draft.rotations;
      if (!human) {
        const references = Object.create(null);
        references.lead = article.references.lead;
        Object.assign(draft, {summary:summary.value.trim(), role:role?.value.trim() ?? article.role, lead:lead.value.trim() || article.lead,
          sections:sections(references, article.references), references});
        if (captions.size) draft.captions = Object.fromEntries([...captions].map(([file, input]) => [file, input.value.trim()]));
      }
      if (new TextEncoder().encode(JSON.stringify(draft)).length > 48 * 1024)
        throw Error('Please shorten the article to less than 48 KiB.');
      const rotations = rotationChanges(body);
      return Object.keys(rotations).length ? {article:draft, rotations} : {article:draft};
    }
  };
}

function fields(article = {}, other = {}) {
  const result = new Map();
  const labels = {name:'Name', summary:'Summary', role:'Photograph caption', alt:'Image description', lead:'Introduction', portrait:'Portrait', identified:'Identified photographs'};
  for (const [key, value] of Object.entries(article)) {
    if (key === 'rotations') continue;
    if (key === 'captions') {
      for (const {file, label} of family[edit.dataset.article]?.gallery || [])
        if (Object.hasOwn(value, file)) result.set('Photo · ' + wikiCaption(article, label), value[file]);
    } else if (['facts', 'sections', 'references'].includes(key)) {
      for (const [title, text] of Object.entries(value)) {
        if (key === 'references' && !text.length) continue;
        const label = {facts:'Fact', sections:'Section', references:'Sources'}[key];
        result.set(label + ' · ' + title, Array.isArray(text) ? text.join(', ') : text);
      }
    } else result.set(labels[key] || key, Array.isArray(value) ? value.join(', ') : value);
  }
  // An omitted angle means the original orientation, including after a restore.
  const subject = family[edit.dataset.article];
  for (const file of Object.keys({...other.rotations, ...article.rotations})) {
    if (article.rotations?.[file] === other.rotations?.[file]) continue;
    const photo = subject?.gallery?.find(item => item.file === file);
    const index = article.identified?.indexOf(file) ?? -1;
    const main = file === originalPhoto(article);
    // Unlinking a photo removes it from this article without resetting its angle.
    if (!photo && !main && index < 0) continue;
    const label = photo ? wikiCaption(article, photo.label) : main ? (photoGroups[file] ? 'Group photograph' : 'Main photograph') : 'Linked photo ' + (index + 1);
    const angle = article.rotations?.[file] || 0;
    result.set('Rotation · ' + label, angle ? angle + '° clockwise' : 'Original orientation (0°)');
  }
  return result;
}

function changes(parent, before, after, fields) {
  const old = before ? fields(before, after) : new Map(), current = fields(after, before);
  for (const label of new Set([...old.keys(), ...current.keys()])) {
    if (old.get(label) === current.get(label)) continue;
    add(parent, 'h3', label);
    if (old.has(label)) add(parent, 'del', old.get(label));
    if (current.has(label)) add(parent, 'ins', current.get(label));
  }
}

async function revisionRequest(url, options) {
  const response = await fetch(url, {cache:'no-store', redirect:'error', ...options});
  const data = await response.json();
  if (!response.ok)
    throw Object.assign(Error(data.error || 'Please try again.'), {status:response.status, slug:data.slug});
  return data;
}

function credentials(body) {
  const group = add(body, 'div');
  group.className = 'wiki-signin';
  add(group, 'strong', 'Sign in to publish');
  const user = field(group, 'username', 'Username', '', 160);
  user.autocomplete = 'username';
  const password = field(group, 'password', 'Password', '', 256);
  password.type = 'password';
  password.autocomplete = 'current-password';
  return () => {
    const bytes = new TextEncoder().encode(user.value + ':' + password.value);
    return 'Basic ' + btoa(String.fromCharCode(...bytes));
  };
}

function saveRevision(endpoint, version, draft, authorization) {
  const headers = {'Content-Type':'application/json'};
  if (authorization) headers.Authorization = authorization();
  return revisionRequest(endpoint, {method:'POST', headers, body:JSON.stringify({version, ...draft()})});
}

function conflict(status) {
  add(status, 'br');
  const link = add(status, 'a', 'Open the latest version in a new tab');
  link.href = location.href;
  link.target = '_blank';
  link.rel = 'noopener';
}

let editing;
export function cancelInlineEditor() {
  return !editing || editing.cancel();
}

// The reading view owns the layout. The two editors only supply fields, a
// way to collect the current draft, and a way to put the original nodes back.
export async function openInlineEditor({root, toolbar, endpoint, editor, trigger, refresh, onSaved, onCancel}) {
  if (editing || document.getElementById('wiki-dialog')) return;
  const form = add(toolbar, 'form');
  form.className = 'inline-actions';
  form.autocomplete = 'off';
  const status = add(form, 'span', 'Loading…');
  status.setAttribute('role', 'status');
  const cancel = button(form, 'Cancel', () => cancelInlineEditor());
  const save = add(form, 'button', 'Save');
  save.disabled = true;
  save.type = 'submit';
  root.classList.add('inline-editor');
  toolbar.classList.add('inline-toolbar');
  const listeners = new AbortController();
  const {signal} = listeners;
  let dirty = false, busy = false, cleanup, authorization;
  const changed = () => dirty || root.querySelector('[data-rotation]');
  const finish = () => {
    listeners.abort();
    cleanup?.();
    form.remove();
    toolbar.classList.remove('inline-toolbar');
    root.classList.remove('inline-editor');
    editing = null;
  };
  editing = {cancel() {
    if (busy || (changed() && !confirm('Discard your unsaved changes?'))) return false;
    finish();
    onCancel?.();
    trigger?.focus({preventScroll:true});
    return true;
  }};
  window.addEventListener('beforeunload', event => {
    if (changed()) { event.preventDefault(); event.returnValue = true; }
  }, {signal});
  document.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape' || (event.key === 'Enter' && (event.metaKey || event.ctrlKey))) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === 'Escape') cancelInlineEditor();
      else if (!save.disabled) form.requestSubmit();
    }
  }, {capture:true, signal});

  try {
    const {article, version, auth} = await revisionRequest(endpoint, {signal});
    if (signal.aborted) return;
    const result = editor(root, article);
    cleanup = result.cleanup;
    const draft = result.draft || result;
    if (auth) authorization = credentials(form);
    // Older phone browsers lack field-sizing:content.
    if (!CSS.supports('field-sizing', 'content')) {
      function fit() {
        for (const field of root.querySelectorAll('textarea.inline-field')) {
          field.style.height = 'auto';
          field.style.height = field.scrollHeight + 4 + 'px';
        }
      }
      fit();
      root.addEventListener('input', fit, {signal});
      window.addEventListener('resize', fit, {signal});
    }
    root.addEventListener('input', event => {
      if (!form.contains(event.target)) dirty = true;
    }, {signal});
    status.textContent = 'Editing';
    save.title = 'Publish your changes';
    save.disabled = false;
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || save.disabled) return;
      for (const field of root.querySelectorAll('.inline-field')) {
        if (!field.reportValidity()) return;
      }
      try {
        const request = saveRevision(endpoint, version, draft, authorization);
        busy = save.disabled = cancel.disabled = true;
        root.inert = true;
        root.classList.add('inline-saving');
        status.textContent = 'Saving…';
        await request;
      } catch (error) {
        busy = save.disabled = cancel.disabled = false;
        status.textContent = error.message;
        if (error.status === 409 && !error.slug) {
          save.disabled = true;
          conflict(status);
        } else if (error.status === 401 && !authorization) authorization = credentials(form);
        return;
      } finally {
        root.inert = false;
        root.classList.remove('inline-saving');
      }
      finish();
      onSaved?.();
      if (refresh) await refresh();
      else location.reload();
    };
  } catch (error) {
    if (!signal.aborted) status.textContent = error.message;
  }
}

function openWiki(showHistory, trigger = edit) {
  const endpoint = '/api/wiki/' + edit.dataset.article;
  if (showHistory) return openRevisionDialog({endpoint, heading:document.querySelector('h1').textContent, showHistory, fields});
  if (!document.dispatchEvent(new Event('wiki-edit-start', {cancelable:true}))) return;
  return openInlineEditor({root:document.getElementById('article'), toolbar:edit.closest('.article-tabs'),
    trigger, endpoint, editor:(root, article) => editor(root, article, trigger)});
}

// Both public editors use the same version checks, sign-in, history and restore controls.
export async function openRevisionDialog({endpoint, heading, showHistory, editor, fields, onSaved, refresh}) {
  const dialog = add(document.body, 'dialog');
  dialog.id = 'wiki-dialog';
  dialog.setAttribute('aria-labelledby', 'wiki-title');
  dialog.innerHTML = `
    <form method="dialog" autocomplete="off">
      <header><h2 id="wiki-title"></h2><button type="button" aria-label="Close" autofocus>×</button></header>
      <div class="wiki-body"></div>
      <div class="wiki-actions">
        <p role="status">Loading…</p>
        <button type="button">Cancel</button>
        <button type="submit" hidden>Save</button>
      </div>
    </form>`;
  const find = selector => dialog.querySelector(selector);
  const form = find('form'), body = find('.wiki-body'), status = find('[role=status]');
  const title = find('h2'), save = find('[type=submit]'), cancel = find('.wiki-actions [type=button]');
  title.textContent = (showHistory ? 'Revision history' : 'Edit') + ' · ' + heading;
  let dirty = false;
  form.oninput = event => { if (!showHistory && !['username','password'].includes(event.target.name)) dirty = true; };
  const canClose = () => !body.inert && ((!dirty && !find('.wiki-photo[data-rotation]')) ||
    confirm('Discard your unsaved changes?'));
  dialog.oncancel = event => { if (!canClose()) event.preventDefault(); };
  dialog.onclose = () => dialog.remove();
  find('header button').onclick = cancel.onclick = () => { if (canClose()) dialog.close(); };
  dialog.showModal();

  function publish({version, auth}, draft) {
    const authorization = auth && credentials(body);
    save.hidden = false;
    form.onsubmit = async event => {
      event.preventDefault();
      if (save.hidden || save.disabled) return;
      save.disabled = true;
      status.textContent = 'Saving…';
      try {
        const request = saveRevision(endpoint, version, draft, authorization);
        body.inert = true;
        await request;
        dirty = false;
        onSaved?.();
        if (refresh) {
          dialog.close();
          await refresh();
        } else location.reload();
      } catch (error) {
        body.inert = save.disabled = false;
        status.textContent = error.message;
        if (error.status === 409) {
          save.hidden = true;
          conflict(status);
        } else if (error.status === 401 && !auth) {
          publish({version, auth:true}, draft);
        }
      }
    };
  }

  async function revisions(before, head) {
    const page = await revisionRequest(endpoint + '/history' + (before ? '?before=' + before : ''));
    if (!save.hidden) return; // A restore has already been selected.
    head ??= page.version;
    const {items, next} = page;
    // The overlapping last item supplies the previous text for the last diff.
    items.slice(0, next == null ? items.length : -1).forEach((item, index) => {
      const details = add(body, 'details');
      details.dataset.version = item.version;
      const summary = add(details, 'summary');
      const kind = item.kind === 'restore' ? 'restored #' + item.restored : item.kind;
      add(summary, 'strong', '#' + item.version + ' · ' + kind + (item.version === head ? ' (current)' : ''));
      add(summary, 'time', new Date(item.created).toLocaleString()).dateTime = item.created;
      if (item.version !== head) button(details, 'Restore', () => {
        body.replaceChildren();
        add(body, 'p', 'Restore revision #' + item.version + ' as a new public revision? All later revisions will remain in the history.');
        save.textContent = 'Restore revision';
        publish({auth:page.auth, version:head}, () => ({restore:item.version}));
        changes(body, undefined, item.article, fields);
        body.scrollTop = 0;
        cancel.focus();
      });
      changes(details, items[index + 1]?.article, item.article, fields);
      details.open = item.version === head;
    });
    if (next != null) {
      const more = button(body, 'Older revisions', async () => {
        more.disabled = true;
        try { await revisions(next, head); more.remove(); }
        catch (error) { status.textContent = error.message; more.disabled = false; }
      });
    }
    status.textContent = '';
  }

  try {
    if (showHistory) await revisions();
    else {
      const data = await revisionRequest(endpoint);
      publish(data, editor(body, data.article));
      status.textContent = '';
    }
  } catch (error) { status.textContent = error.message; }
}
