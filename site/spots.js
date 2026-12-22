import {nameField, key} from './name-field.js';

const labels = {human:'Unidentified human', dog:'Unidentified dog', animal:'Unidentified animal'};
function kindOf(article) {
  if (article.kind === 'human') return 'human';
  return article.kind === 'animal' && article.facts?.Species !== 'Dog' ? 'animal' : 'dog';
}

function button(text, action) {
  const control = node('button', text);
  control.type = 'button';
  control.onclick = action;
  return control;
}

function subjectType(label, value, changed) {
  const type = node('select');
  type.setAttribute('aria-label', label);
  for (const [id, title] of [['human','Human'],['dog','Dog'],['animal','Other animal']])
    type.add(new Option(title, id));
  type.value = value;
  type.onchange = () => changed(type.value);
  return type;
}

// Positions are always saved relative to the uncropped, unrotated original.
function turn(point, angle) {
  let {x, y} = point;
  for (let n = 0; n < angle; n += 90) [x, y] = [1 - y, x];
  return {...point, x:Math.round(x * 1e6) / 1e6, y:Math.round(y * 1e6) / 1e6};
}

const subjectId = p => p.slug || (p.name && 'new:' + key(p.name));
const subjectName = p => p.slug ? encyclopedia[p.slug].name : p.name || labels[p.kind];
const subjectKind = p => p.slug ? kindOf(encyclopedia[p.slug]) : p.kind;

// The links on the page, newly chosen names and the numbered pins form one
// draft. A pin can use a name that's already here without creating a page.
export function openSpots(file, alt, trigger) {
  const saved = photoSpots[file] || {version:0, points:[]};
  const originalAngle = photoRotations[file] || 0;
  let angle = originalAngle;
  const points = saved.points.map(point => turn(point, angle));
  const initial = JSON.stringify(points);
  const original = new Set(photoSubjects(file));
  const links = new Map([...original].map(slug => [slug, {slug}]));
  const article = document.querySelector('button[data-article]')?.dataset.article;
  const subject = original.has(article) ? article : [...original][0];
  const defaultKind = subject ? kindOf(encyclopedia[subject]) : 'animal';
  const text = photoText(file, article);
  const shared = text.slug === 'unidentified';
  const human = encyclopedia[article]?.kind === 'human';
  const originalText = shared ? sharedCaption(file) : text.from;
  let selected = points.length ? 0 : -1, moving = false;
  const dialog = node('dialog');
  dialog.id = 'spot-dialog';
  dialog.setAttribute('aria-labelledby', 'spot-title');
  dialog.innerHTML = `
    <div class="spot-header"><h2 id="spot-title">Edit photo</h2></div>
    <div class="spot-body">
      <div class="photo-sheet">
        <div class="spot-stage">
          <div class="spot-frame">
            <img class="spot-image" draggable="false" tabindex="0" role="button" autofocus>
            <div class="spot-pins"></div><div class="spot-box" hidden></div>
          </div>
        </div>
        <div class="wiki-turns" role="group" aria-label="Rotate photo"></div>
        <label class="photo-text"><span></span><textarea class="photo-caption" rows="2" maxlength="500"></textarea></label>
      </div>
      <div class="spot-tools">
        <h3>Who’s who</h3>
        <p id="spot-hint"></p>
        <div class="spot-summary" aria-live="polite"></div>
        <div class="spot-fields">
          <div class="spot-actions"></div>
          <div class="spot-already"></div>
        </div>
        <div class="spot-list" aria-label="Spots in this photograph"></div>
        <section class="photo-links"><h3>Names on this photo</h3></section>
      </div>
    </div>
    <div class="spot-bottom"><div role="status"></div></div>`;
  const get = selector => dialog.querySelector(selector);
  const image = get('.spot-image'), pins = get('.spot-pins'), list = get('.spot-list');
  const fields = get('.spot-fields'), hint = get('#spot-hint'), info = get('.spot-summary');
  const bottom = get('.spot-bottom'), status = get('.spot-bottom [role=status]');
  const header = get('.spot-header'), shortcuts = get('.spot-already');
  const caption = get('.photo-caption');
  get('.photo-text span').textContent = human ? 'Image description' : shared ? 'Shared caption' : 'Caption';
  caption.value = originalText;
  caption.placeholder = human ? 'Describe this photo' : 'Write a caption for this photo';
  caption.required = !shared;
  caption.oninput = () => { status.textContent = ''; updateSave(); };
  const current = () => points[selected];
  const used = () => points.filter(p => p !== current()).map(p => p.slug).filter(Boolean);
  const dirty = () => angle !== originalAngle || caption.value !== originalText ||
    JSON.stringify(points) !== initial || links.size !== original.size || [...original].some(id => !links.has(id));
  image.alt = alt || 'Photograph';
  image.setAttribute('aria-describedby', 'spot-hint');
  const degrees = node('output');
  degrees.setAttribute('aria-label','Clockwise rotation');
  const rotate = delta => {
    angle = (angle + delta) % 360;
    for (const point of points) Object.assign(point, turn(point, delta));
    degrees.value = angle + '°';
    image.src = photoURL(file, false, angle);
    render();
  };
  get('.wiki-turns').append(button('Rotate left', () => rotate(270)), button('Rotate right', () => rotate(90)), degrees);
  image.onerror = () => { status.textContent = 'The photo could not be loaded. Try reopening it.'; };
  const close = button('×', cancel);
  close.setAttribute('aria-label', 'Close');
  header.append(close);
  function unsaved() { return dirty() || picker.input.value.trim() || pages.input.value.trim(); }
  function cancel() {
    if (!dialog.inert && (!unsaved() || confirm('Discard your changes to this photo?'))) dialog.close();
  }
  function leaving(event) {
    if (unsaved()) { event.preventDefault(); event.returnValue = true; }
  }
  dialog.oncancel = event => { event.preventDefault(); cancel(); };
  dialog.onclose = () => {
    window.removeEventListener('beforeunload', leaving);
    picker.close();
    pages.close();
    dialog.remove();
    // Refresh may have replaced the entire gallery since the editor opened.
    const back = trigger.isConnected ? trigger :
      [...document.querySelectorAll('.spot-open')].find(button => button.dataset.spots === file);
    (back || document.querySelector('.upload-add, button[data-article]'))?.focus({preventScroll:true});
  };

  const type = subjectType('Subject type', defaultKind, kind => {
    const point = current();
    point.kind = kind;
    const page = links.get(subjectId(point));
    if (page) page.kind = kind;
    render();
  });
  const move = button('Move', () => { moving = !moving; render(); image.focus(); });
  const remove = button('Remove', () => {
    points.splice(selected, 1);
    select(-1);
  });
  get('.spot-actions').append(type, move, remove);
  function assign(change) {
    const point = current();
    const id = subjectId(change);
    if (points.some(other => other !== point && subjectId(other) === id)) {
      picker.status.textContent = 'This name already has a spot.';
      return;
    }
    const page = links.get(id) || change;
    points[selected] = page.slug ? {x:point.x, y:point.y, slug:page.slug} :
      {x:point.x, y:point.y, kind:page.kind || subjectKind(point), name:page.name};
    select(selected);
  }
  const picker = nameField(fields, 'Name for this spot', assign, used);
  picker.input.placeholder = 'Name this spot (optional)';
  picker.form.after(shortcuts);

  function named() {
    const result = new Map(links);
    for (const p of points) if (subjectId(p)) result.set(subjectId(p), p);
    return result;
  }
  const pages = nameField(get('.photo-links'), 'Add a name to this photo', change => {
    const id = subjectId(change);
    if (named().has(id)) {
      pages.status.textContent = 'Already linked to this photo.';
      return;
    }
    links.set(id, change.slug ? change : {...change, kind:defaultKind});
    pages.input.value = pages.status.textContent = '';
    pages.close();
    render();
  }, () => [...named().keys()]);
  pages.input.placeholder = 'Add a name without a spot';
  for (const field of [picker,pages]) {
    field.input.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !field.list.hidden) event.preventDefault();
    }, true);
  }

  const save = button('Save changes', publish);
  save.className = 'spot-primary';
  const discard = button('Cancel', cancel);
  const notice = node('small', 'Changes are public.');
  bottom.append(notice, discard, save);
  function updateSave() { save.disabled = !dirty(); }

  function drawLinks() {
    const names = pages.form.querySelector('.identified');
    names.replaceChildren();
    for (const [id, page] of named()) {
      const row = node('div'), name = subjectName(page);
      row.append(page.slug ? articleLink(page.slug, name) : node('strong', name + ' (new page)'));
      if (page.name && !points.includes(page)) {
        row.append(subjectType('New page type for ' + name, page.kind, kind => { page.kind = kind; }));
      }
      if (originalSitters.get(file)?.has(id)) row.append(node('small', 'In the archive'));
      else {
        const unlink = button(original.has(id) ? 'Unlink' : 'Remove', () => {
          links.delete(id);
          // Preserve the location when removing a name from the photograph.
          const i = points.findIndex(p => subjectId(p) === id);
          if (i >= 0) {
            const {x, y} = points[i];
            points[i] = {x, y, kind:subjectKind(page)};
          }
          render();
        });
        unlink.setAttribute('aria-label', unlink.textContent + ' ' + name);
        row.append(unlink);
      }
      names.append(row);
    }
  }
  function ready(field = picker) {
    if (!field.input.value.trim()) return true;
    field.input.focus();
    field.suggest();
    field.status.textContent = 'Choose a suggestion or clear the name.';
    return false;
  }

  function select(i) {
    selected = i;
    moving = false;
    picker.close();
    picker.input.value = picker.status.textContent = status.textContent = '';
    render();
  }

  function place(x, y, index = moving ? selected : -1) {
    if (!ready()) return;
    const fraction = n => Math.round(Math.max(0, Math.min(1, n)) * 10000) / 10000;
    const at = {x:fraction(x), y:fraction(y)};
    if (index >= 0) {
      Object.assign(points[index], at);
      select(index);
    } else if (points.length < 24) {
      points.push({...at, kind:defaultKind});
      select(points.length - 1);
      picker.input.focus();
    } else status.textContent = 'This photo already has 24 spots.';
  }
  image.onkeydown = event => {
    if (!['Enter',' '].includes(event.key)) return;
    event.preventDefault();
    place(.5, .5);
    pins.children[selected]?.focus();
  };
  // Assistive technology can activate the image without a pointer.
  image.onclick = event => {
    if (event.detail === 0) place(.5, .5);
  };

  // A drag around a subject places one pin at the selection's center. Drag
  // an existing pin directly to its new position. Commit only on release.
  const frame = get('.spot-frame'), box = get('.spot-box');
  let gesture;
  function position(event) {
    const {left, top, width, height} = image.getBoundingClientRect();
    const clamp = value => Math.max(0, Math.min(1, value));
    return {x:clamp((event.clientX - left) / width), y:clamp((event.clientY - top) / height)};
  }
  frame.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || gesture || !image.naturalWidth || !ready()) return;
    const pin = event.target.closest('.spot-pin');
    if (!pin && event.target !== image) return;
    // Suppress the compatibility mousedown that would blur the name field
    // immediately after a tap has selected its spot.
    event.preventDefault();
    frame.setPointerCapture(event.pointerId);
    gesture = {id:event.pointerId, pin, index:[...pins.children].indexOf(pin),
      start:position(event), x:event.clientX, y:event.clientY};
  };
  const dragged = event => Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) >= 5;
  frame.onpointermove = event => {
    if (gesture?.id !== event.pointerId) return;
    const {pin, start} = gesture;
    if (!gesture.dragging && !dragged(event)) return;
    gesture.dragging = true;
    const end = position(event);
    if (pin) {
      pin.style.left = end.x * 100 + '%';
      pin.style.top = end.y * 100 + '%';
    } else {
      box.hidden = false;
      box.style.left = Math.min(start.x, end.x) * 100 + '%';
      box.style.top = Math.min(start.y, end.y) * 100 + '%';
      box.style.width = Math.abs(start.x - end.x) * 100 + '%';
      box.style.height = Math.abs(start.y - end.y) * 100 + '%';
    }
  };
  frame.onpointerup = event => {
    if (gesture?.id !== event.pointerId) return;
    const {pin, start, index} = gesture;
    const dragging = gesture.dragging || dragged(event);
    const end = position(event);
    box.hidden = true;
    gesture = null;
    if (pin && !dragging) select(index);
    else if (pin) place(end.x, end.y, index);
    else if (dragging) place((start.x + end.x) / 2, (start.y + end.y) / 2);
    else place(start.x, start.y);
  };
  frame.onlostpointercapture = frame.onpointercancel = event => {
    if (gesture?.id !== event.pointerId) return;
    box.hidden = true;
    gesture = null;
    render();
  };

  function render() {
    const point = current();
    hint.textContent = moving ? 'Tap the new position on the photo.' :
      'Tap or drag around someone to tag them. Drag a number to move it.';
    info.replaceChildren();
    if (point) {
      info.append(node('b', String(selected + 1)));
      if (point.slug) info.append(articleLink(point.slug, subjectName(point)));
      else info.append(node('strong', subjectName(point) + (point.name ? ' (new page)' : '')));
      if (point.slug || point.name) info.append(button('Clear name', () => {
        points[selected] = {x:point.x, y:point.y, kind:subjectKind(point)};
        select(selected);
      }));
    }
    fields.hidden = !point;
    if (point) {
      type.hidden = Boolean(point.slug);
      type.value = subjectKind(point);
      move.textContent = moving ? 'Cancel move' : 'Move';
      remove.title = point.slug ? 'Remove this spot and keep the photo on its page' : 'Remove this spot';
      move.setAttribute('aria-pressed', String(moving));
      shortcuts.replaceChildren();
      for (const [id, page] of links) if (!points.some(p => subjectId(p) === id)) {
        shortcuts.append(button(subjectName(page), () => assign(page)));
      }
      if (shortcuts.childElementCount) shortcuts.prepend(node('span', 'On this photo'));
    }
    pins.replaceChildren();
    list.replaceChildren();
    points.forEach((p, i) => {
      const choose = () => { if (ready()) select(i); };
      const pin = button(String(i + 1), choose);
      pin.className = 'spot-pin';
      pin.setAttribute('aria-label', (i + 1) + ' · ' + subjectName(p));
      pin.title = subjectName(p);
      pin.style.left = p.x * 100 + '%';
      pin.style.top = p.y * 100 + '%';
      pin.onkeydown = event => {
        if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        if (!ready()) return;
        const d = event.shiftKey ? .05 : .005;
        place(p.x + (event.key === 'ArrowLeft' ? -d : event.key === 'ArrowRight' ? d : 0),
              p.y + (event.key === 'ArrowUp' ? -d : event.key === 'ArrowDown' ? d : 0), i);
        pins.children[i].focus();
      };
      const item = button('', choose);
      item.append(node('b', String(i + 1)), node('span', subjectName(p)));
      for (const control of [pin, item]) control.setAttribute('aria-pressed', String(i === selected));
      pins.append(pin);
      list.append(item);
    });
    drawLinks();
    updateSave();
  }

  async function publish() {
    if (dialog.inert || !ready() || !ready(pages)) return;
    const edit = {};
    const to = caption.value.trim();
    const subjects = named();
    if (to !== originalText) {
      if (!shared && !to) {
        status.textContent = 'Please enter a description.';
        caption.focus();
        return;
      }
      if (!shared && !subjects.has(text.slug)) {
        status.textContent = 'Keep this page linked to edit its photo description.';
        return;
      }
      edit.text = {...text, to};
    }
    if (angle !== originalAngle) edit.rotation = {from:originalAngle, to:angle};
    const add = [...links].filter(([id]) => !original.has(id) && !points.some(p => subjectId(p) === id));
    const removed = [...original].filter(id => !subjects.has(id));
    if (add.length) edit.add = add.map(([, page]) => page);
    if (removed.length) edit.remove = removed;
    const create = [...subjects.values()].filter(p => p.name).map(p => '“' + p.name + '”');
    const confirmEdits = [];
    if (create.length) confirmEdits.push('Create public pages for ' + create.join(', ') + ' with this photo?');
    if (removed.length) confirmEdits.push('Unlink the photo from ' +
      removed.map(id => '“' + encyclopedia[id].name + '”').join(', ') + '? The pages will stay.');
    if (confirmEdits.length && !confirm(confirmEdits.join('\n'))) return;
    dialog.inert = true;
    status.textContent = 'Saving…';
    try {
      const response = await fetch('/api/wiki/identify', {
        method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({file, version:saved.version, edit, points:points.map(p => turn(p, (360 - angle) % 360))})
      });
      const data = await response.json();
      if (!response.ok) {
        status.textContent = data.error || 'Couldn’t save this photo.';
        return;
      }
      await window.refreshWiki();
      dialog.close();
    } catch {
      status.textContent = 'Couldn’t confirm the save. Reload to check this photo.';
    } finally {
      dialog.inert = false;
    }
  }
  document.body.append(dialog);
  rotate(0);
  dialog.showModal();
  window.addEventListener('beforeunload', leaving);
}
