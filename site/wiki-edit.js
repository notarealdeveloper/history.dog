const edit = document.querySelector('button[data-article]');
const history = document.querySelector('button.history');

function enable() {
  document.querySelector('.section-edit')?.remove();
  if (!wikiOnline || !Object.hasOwn(encyclopedia, edit.dataset.article)) {
    edit.hidden = history.hidden = true;
    return;
  }
  edit.hidden = history.hidden = false;
  edit.onclick = () => openWiki(false);
  history.onclick = () => openWiki(true);
  const gallery = document.querySelector('.personal-gallery');
  if (gallery) {
    const control = button(gallery.parentNode, 'Edit photos', () => openWiki(false, true));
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
  const row = add(body, 'div');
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

export function openPhotoEditor(file, label) {
  // Keep any unsubmitted photo previews, tags and selections on this page.
  return openRevisionDialog({endpoint:'/api/wiki/unidentified', heading:'Photograph', refresh:window.refreshWiki,
    editor(body, article) {
      body.classList.add('wiki-single');
      const {info} = photoRow(body, article, file, label || 'Unidentified animal');
      info.remove();
      return () => {
        const rotations = rotationChanges(body);
        if (!Object.hasOwn(rotations, file)) throw Error('Rotate the photograph before saving.');
        return {rotations};
      };
    }
  });
}

function editor(body, article) {
  const album = document.querySelector('article .snapshot-album');
  const subject = family[edit.dataset.article];
  const human = article.kind === 'human';
  add(body, 'p', 'Save publishes your changes immediately. To rename this article, edit the Name field.' +
    (human ? '' : ' Leave [[Name]] in the text so it follows the new name.'));
  const name = field(body, 'name', 'Name', article.name, 160);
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
  let summary;
  if (!human) {
    summary = preview(field(body, 'summary', 'Summary (optional)', article.summary || '', 500, 2));
    summary.required = false;
    summary.placeholder = 'Shown in the family index and search results';
    add(body, 'p', 'In captions, type a full name to link to another article. A reference such as [[Human #1]] ' +
      'keeps the link and updates the name when that article is renamed.' +
      (album ? '' : ' Leave a blank line between paragraphs.'));
  }

  // The input keeps the editable template, including when only Name changes.
  // Preview and alt text follow the proposed name without changing the draft.
  function preview(input, photo) {
    const line = add(input.parentElement.parentElement, 'small');
    function update() {
      const draft = {...subject, ...article, name:draftName() || article.name};
      const text = wikiCaption(draft, input.value);
      line.hidden = text === input.value;
      line.textContent = line.hidden ? '' : text;
      if (photo) photo.alt = text;
    }
    input.oninput = update;
    name.addEventListener('input', update);
    update();
    return input;
  }

  const shown = new Set();
  function photoField(file, key, label, value) {
    shown.add(file);
    const {photo, info} = photoRow(body, article, file, label);
    if (human) {
      const describe = () => { photo.alt = wikiCaption({...article, name:draftName()}, value); };
      describe();
      name.addEventListener('input', describe);
      return;
    }
    return preview(field(info, key, label, value, 500, 2), photo);
  }
  // A signed infobox portrait is a crop from the manuscript, not an album photo.
  const file = subject ? album && subject.portrait && subject.portrait[0] + '.webp'
                       : linkedPhoto(article) || article.identified?.[0];
  const role = file ? photoField(file, 'role', 'Main photograph', article.role)
                    : !human && preview(field(body, 'role', 'Photograph caption', article.role, 500, 2));

  function rows(title, entries, section) {
    add(body, 'h3', title);
    const list = add(body, 'div');
    const more = button(body, section ? 'Add section' : 'Add fact', () => row('', '').focus());
    function row(key, text) {
      const pair = add(list, 'div');
      pair.className = section ? 'wiki-section' : 'wiki-fact';
      const label = section ? field(pair, 'heading', 'Heading', key, 100)
                            : field(pair, 'fact-label', 'Label', key, 100);
      pair.dataset.original = key;
      if (section) preview(field(pair, 'body', 'Text', text, 12000, 6));
      else field(pair, 'fact-value', 'Value', text, 1000, 1);
      button(pair, 'Remove', () => {
        pair.dispatchEvent(new Event('input', {bubbles:true}));
        pair.remove();
        more.disabled = false;
        more.focus();
      }).setAttribute('aria-label', 'Remove ' + (key || (section ? 'section' : 'fact')));
      more.disabled = list.childElementCount >= 40;
      return label;
    }
    for (const [key, text] of Object.entries(entries)) row(key, text);
    return references => {
      const result = Object.create(null);
      for (const pair of list.children) {
        const [label, text] = pair.querySelectorAll('input, textarea');
        const key = label.value.trim();
        if (Object.hasOwn(result, key) || key === 'lead' || !key) {
          label.focus();
          throw Error('Please use a different ' + (section ? 'heading.' : 'fact label.'));
        }
        result[key] = text.value.trim();
        // Citations follow their section when the heading changes.
        if (section) references[key] = article.references[pair.dataset.original] || [];
      }
      return result;
    };
  }

  const facts = human ? null : rows('Facts', article.facts, false);
  const lead = human ? null : preview(field(body, 'lead', 'Introduction', article.lead, 12000, 5));
  const sections = human ? null : rows('Sections', article.sections, true);
  const photos = subject?.gallery || [];
  const captions = new Map();
  if (!album && (photos.length || article.identified?.length)) add(body, 'h3', 'Photographs');
  photos.forEach(({file, label, caption}, index) => {
    if (shown.has(file)) return;
    const title = (album ? '' : 'Photo ' + (index + 1) + ' · ') + wikiCaption(article, label);
    captions.set(file, photoField(file, 'caption', title, article.captions?.[file] ?? caption));
  });
  (article.identified || []).forEach((file, index) => {
    if (shown.has(file)) return;
    shown.add(file);
    const label = 'Linked photo ' + (index + 1);
    const {info} = photoRow(body, article, file, label);
    add(info, 'strong', label);
  });
  return () => {
    // A human rename or rotation must preserve the stored photo descriptions.
    const draft = {...article, name:draftName()};
    delete draft.rotations;
    if (!human) {
      draft.summary = summary.value.trim();
      draft.role = role.value.trim();
      const references = Object.create(null);
      references.lead = article.references.lead;
      Object.assign(draft, {lead:lead.value.trim(), facts:facts(), sections:sections(references), references});
      if (captions.size) draft.captions = Object.fromEntries([...captions].map(([file, input]) => [file, input.value.trim()]));
    }
    if (new TextEncoder().encode(JSON.stringify(draft)).length > 48 * 1024)
      throw Error('Please shorten the article to less than 48 KiB.');
    const rotations = rotationChanges(body);
    return Object.keys(rotations).length ? {article:draft, rotations} : {article:draft};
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
    const main = subject ? file === subject.portrait?.[0] + '.webp' : index === 0;
    // Unlinking a photo removes it from this article without resetting its angle.
    if (!photo && !main && index < 0) continue;
    const label = photo ? wikiCaption(article, photo.label) : main ? 'Main photograph' : 'Linked photo ' + (index + 1);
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

function openWiki(showHistory, personalLife = false) {
  return openRevisionDialog({endpoint:'/api/wiki/' + edit.dataset.article,
    heading:document.querySelector('h1').textContent, showHistory, editor, fields, personalLife});
}

// Both public editors use the same version checks, sign-in, history and restore controls.
export async function openRevisionDialog({endpoint, heading, showHistory, editor, fields, personalLife = false, onSaved, refresh}) {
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

  async function request(path, options) {
    const response = await fetch(endpoint + path, {cache:'no-store', redirect:'error', ...options});
    const data = await response.json();
    if (!response.ok)
      throw Object.assign(Error(data.error || 'Please try again.'), {status:response.status});
    return data;
  }

  function publish({version, auth}, draft) {
    let user, password;
    if (auth) {
      add(body, 'h3', 'Sign in to publish');
      user = field(body, 'username', 'Username', '', 160);
      user.autocomplete = 'username';
      password = field(body, 'password', 'Password', '', 256);
      password.type = 'password';
      password.autocomplete = 'current-password';
    }
    save.hidden = false;
    form.onsubmit = async event => {
      event.preventDefault();
      if (save.hidden || save.disabled) return;
      save.disabled = true;
      status.textContent = 'Saving…';
      try {
        const headers = {'Content-Type':'application/json'};
        if (auth) {
          const bytes = new TextEncoder().encode(user.value + ':' + password.value);
          headers.Authorization = 'Basic ' + btoa(String.fromCharCode(...bytes));
        }
        const data = JSON.stringify({version, ...draft()});
        body.inert = true;
        await request('', {method:'POST', headers, body:data});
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
          add(status, 'br');
          const link = add(status, 'a', 'Open the latest version in a new tab');
          link.href = location.href;
          link.target = '_blank';
          link.rel = 'noopener';
        } else if (error.status === 401 && !auth) {
          publish({version, auth:true}, draft);
        }
      }
    };
  }

  async function revisions(before, head) {
    const page = await request('/history' + (before ? '?before=' + before : ''));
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
      const data = await request('');
      publish(data, editor(body, data.article));
      if (personalLife) {
        const first = document.querySelector('.personal-gallery figure')?.dataset;
        const file = first?.linkedPhoto || first?.photo;
        const control = find('[data-original="Personal Life"] textarea') ||
          (file && find('.wiki-photo[data-file="' + CSS.escape(file) + '"] :is(textarea, button)')) ||
          find('[name=caption]') || find('.wiki-turns button');
        control?.focus();
        control?.scrollIntoView({block:'center'});
      }
      status.textContent = '';
    }
  } catch (error) { status.textContent = error.message; }
}
