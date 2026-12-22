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

// The database always refers to the original orientation. Pin the viewer
// to a particular angle so a simultaneous rotation cannot shift a draft.
function turn(point, angle) {
  let {x, y} = point;
  for (let n = 0; n < angle; n += 90) [x, y] = [1 - y, x];
  return {...point, x:Math.round(x * 1e6) / 1e6, y:Math.round(y * 1e6) / 1e6};
}

// A spot is relative to the uncropped photograph. Its number belongs to this
// photo only. Anonymous spots never create or rename encyclopedia articles.
export function openSpots(file, alt) {
  const saved = photoSpots[file] || {version:0, points:[]};
  const angle = photoRotations[file] || 0;
  const points = saved.points.map(point => turn(point, angle));
  const initial = JSON.stringify(points);
  const linked = photoSubjects(file);
  const article = document.querySelector('button[data-article]')?.dataset.article;
  const subject = linked.includes(article) ? article : linked[0];
  const defaultKind = subject ? kindOf(encyclopedia[subject]) : 'animal';
  let editing = !points.length, selected = points.length ? 0 : -1, moving = false;
  const dialog = node('dialog');
  dialog.id = 'spot-dialog';
  dialog.setAttribute('aria-labelledby', 'spot-title');
  dialog.innerHTML = `
    <div class="spot-header"><h2 id="spot-title">Who’s who</h2></div>
    <div class="spot-body">
      <div class="spot-stage">
        <div class="spot-frame"><img class="spot-image" draggable="false"><div class="spot-pins"></div></div>
      </div>
      <div class="spot-tools">
        <p id="spot-hint"></p>
        <div class="spot-summary" aria-live="polite"></div>
        <div class="spot-fields">
          <div class="spot-actions"></div>
          <div class="spot-already"></div>
        </div>
        <div class="spot-list" aria-label="Spots in this photograph"></div>
      </div>
    </div>
    <div class="spot-bottom"><div role="status"></div></div>`;
  const get = selector => dialog.querySelector(selector);
  const image = get('.spot-image'), pins = get('.spot-pins'), list = get('.spot-list');
  const fields = get('.spot-fields'), hint = get('#spot-hint'), info = get('.spot-summary');
  const bottom = get('.spot-bottom'), status = get('.spot-bottom [role=status]');
  const header = get('.spot-header'), shortcuts = get('.spot-already');
  const name = point => point.slug ? encyclopedia[point.slug].name : point.name || labels[point.kind];
  const kind = point => point.slug ? kindOf(encyclopedia[point.slug]) : point.kind;
  const current = () => points[selected];
  const dirty = () => JSON.stringify(points) !== initial;
  const used = () => points.filter(point => point !== current()).map(point => point.slug).filter(Boolean);
  image.src = photoURL(file, false, angle);
  image.alt = alt || 'Photograph';
  image.setAttribute('aria-describedby', 'spot-hint');
  const close = button('×', cancel);
  close.setAttribute('aria-label', 'Close');
  header.append(close);
  function cancel() {
    if (!dialog.inert && ((!dirty() && !picker.input.value) || confirm('Discard your changes to these spots?'))) dialog.close();
  }
  dialog.oncancel = event => { event.preventDefault(); cancel(); };
  dialog.onclose = () => { picker.close(); dialog.remove(); };

  const type = node('select');
  type.setAttribute('aria-label', 'Subject type');
  for (const [value, text] of [['human','Human'],['dog','Dog'],['animal','Other animal']])
    type.add(new Option(text, value));
  type.onchange = () => { current().kind = type.value; render(); };
  const move = button('Move', () => { moving = !moving; render(); image.focus({preventScroll:true}); });
  const remove = button('Remove', () => {
    points.splice(selected, 1);
    select(-1);
  });
  get('.spot-actions').append(type, move, remove);
  const picker = nameField(fields, 'Name for this spot', change => {
    const point = current();
    if (change.name && points.some(other => other !== point && other.name && key(other.name) === key(change.name))) {
      picker.status.textContent = 'This name already has a spot.';
      return;
    }
    points[selected] = change.slug ? {x:point.x, y:point.y, slug:change.slug} :
      {x:point.x, y:point.y, kind:kind(point), name:change.name};
    select(selected);
  }, used);
  picker.input.placeholder = 'Find or create a page (optional)';
  picker.input.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !picker.list.hidden) event.preventDefault();
  }, true);
  picker.form.after(shortcuts);
  const edit = button('Edit spots', () => { editing = true; select(selected); });
  const save = button('Save spots', publish);
  save.className = edit.className = 'spot-primary';
  const discard = button('Cancel', cancel);
  const notice = node('small', 'Saved spots are public.');
  bottom.append(notice, discard, edit, save);

  function ready() {
    if (!picker.input.value.trim()) return true;
    picker.input.focus();
    picker.suggest();
    picker.status.textContent = 'Choose a suggestion or clear this name to leave the spot unidentified.';
    return false;
  }

  function select(i) {
    selected = i;
    moving = false;
    picker.close();
    picker.input.value = picker.status.textContent = status.textContent = '';
    render();
  }

  function place(x, y) {
    if (!editing || !ready()) return;
    const fraction = n => Math.round(Math.max(0, Math.min(1, n)) * 10000) / 10000;
    const at = {x:fraction(x), y:fraction(y)};
    if (moving) {
      Object.assign(current(), at);
      select(selected);
    } else if (points.length < 24) {
      points.push({...at, kind:defaultKind});
      select(points.length - 1);
    } else status.textContent = 'This photo already has 24 spots.';
  }
  image.onclick = event => {
    const rect = image.getBoundingClientRect();
    if (rect.width && rect.height)
      place((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  };
  image.onkeydown = event => {
    if (!editing || !['Enter',' '].includes(event.key)) return;
    event.preventDefault();
    place(.5, .5);
    pins.children[selected]?.focus();
  };

  function render() {
    const point = current();
    dialog.classList.toggle('placing', editing);
    image.tabIndex = editing ? 0 : -1;
    hint.textContent = !editing ? 'Tap a number to see who’s there.' : moving ?
      'Tap the new position on the photo.' : 'Tap the photo to add a spot. Tap a number to edit it.';
    info.replaceChildren();
    if (point) {
      info.append(node('b', String(selected + 1)));
      if (point.slug && !editing) info.append(articleLink(point.slug, name(point)));
      else info.append(node('strong', name(point) + (point.name ? ' (new page)' : '')));
      if (editing && (point.slug || point.name)) info.append(button('Clear name', () => {
        points[selected] = {x:point.x, y:point.y, kind:kind(point)};
        select(selected);
      }));
    }
    fields.hidden = !editing || !point;
    if (editing && point) {
      type.hidden = Boolean(point.slug);
      type.value = kind(point);
      move.textContent = moving ? 'Cancel move' : 'Move';
      remove.title = point.slug ? 'Remove this spot and keep the photo on its page' : 'Remove this spot';
      move.setAttribute('aria-pressed', String(moving));
      shortcuts.replaceChildren();
      for (const slug of linked) if (point.slug !== slug && !used().includes(slug)) {
        shortcuts.append(button(encyclopedia[slug].name, () => {
          points[selected] = {x:point.x, y:point.y, slug};
          select(selected);
        }));
      }
      if (shortcuts.childElementCount) shortcuts.prepend(node('span', 'On this photo'));
    }
    pins.replaceChildren();
    list.replaceChildren();
    points.forEach((p, i) => {
      const choose = () => { if (ready()) select(i); };
      const pin = button(String(i + 1), choose);
      pin.className = 'spot-pin';
      pin.setAttribute('aria-label', (i + 1) + ' · ' + name(p));
      pin.title = name(p);
      pin.style.left = p.x * 100 + '%';
      pin.style.top = p.y * 100 + '%';
      pin.onkeydown = event => {
        if (!editing || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        if (!ready()) return;
        const d = event.shiftKey ? .05 : .005;
        selected = i;
        moving = true;
        place(p.x + (event.key === 'ArrowLeft' ? -d : event.key === 'ArrowRight' ? d : 0),
              p.y + (event.key === 'ArrowUp' ? -d : event.key === 'ArrowDown' ? d : 0));
        pins.children[i].focus();
      };
      const item = button('', choose);
      item.append(node('b', String(i + 1)), node('span', name(p)));
      for (const control of [pin, item]) control.setAttribute('aria-pressed', String(i === selected));
      pins.append(pin);
      list.append(item);
    });
    notice.hidden = save.hidden = discard.hidden = !editing;
    save.disabled = !dirty();
    edit.hidden = editing;
  }

  async function publish() {
    if (dialog.inert || !ready()) return;
    const create = points.filter(p => p.name).map(p => '“' + p.name + '”');
    if (create.length && !confirm('Create public pages for ' + create.join(', ') + ' with this photo?')) return;
    dialog.inert = true;
    status.textContent = 'Saving…';
    try {
      const response = await fetch('/api/wiki/identify', {
        method:'POST', redirect:'error', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({file, version:saved.version, points:points.map(p => turn(p, (360 - angle) % 360))})
      });
      const data = await response.json();
      if (!response.ok) {
        status.textContent = data.error || 'Couldn’t save these spots.';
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
  render();
  dialog.showModal();
}
