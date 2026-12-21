import {maxNote, maxText} from './edit-request.js';

const endpoint = '/api/edits';
const catalogURL = new URL('edit-catalog.json', import.meta.url);

// The Worker sets the closing time for every page, including stories opened later.
let closesAt = 0, publicIssue = false;
function refreshControls() {
  const remaining = closesAt - Date.now();
  document.documentElement.classList.toggle('edits-open', remaining > 0);
  if (remaining > 0) {
    setTimeout(refreshControls, Math.min(remaining, 2147483647));
    return;
  }
  const dialog = document.getElementById('edit-dialog');
  if (dialog && !dialog.querySelector('form').hidden) {
    dialog.querySelector('.edit-actions').hidden = true;
    dialog.querySelector('.edit-disclosure').hidden = true;
    dialog.querySelector('[role=status]').textContent = 'Suggestions have closed. You can still copy your draft.';
  }
}

async function checkAvailability() {
  const response = await fetch(endpoint, {cache:'no-store'});
  if (!response.ok) return;
  const data = await response.json();
  if (data.open === true) {
    closesAt = Date.parse(data.closesAt);
    publicIssue = data.publicIssue === true;
    refreshControls();
  }
}
checkAvailability().catch(() => {}); // Static copies and offline pages stay read-only.

// Only an explicit submission sends any of the visitor's writing.
document.addEventListener('click', async event => {
  const trigger = event.target.closest('[data-edit]');
  if (!trigger || document.getElementById('edit-dialog') || !(Date.now() < closesAt)) return;
  event.preventDefault();
  const page = trigger.dataset.edit;
  const dialog = document.createElement('dialog');
  dialog.id = 'edit-dialog';
  dialog.setAttribute('aria-labelledby', 'edit-title');
  dialog.innerHTML = `
    <div class="edit-head"><h2 id="edit-title">Suggest an edit</h2>
      <button type="button" aria-label="Close" autofocus>×</button></div>
    <div class="edit-status" role="status">Finding the passage…</div>
    <form hidden>
      <div class="edit-fields">
        <label>Passage<select name="passage"></select></label>
        <label>Your revision<textarea name="revision" maxlength="${maxText}" rows="5" required></textarea></label>
        <label>Comment or source <small>(optional)</small>
          <textarea name="note" maxlength="${maxNote}" rows="2"></textarea></label>
      </div>
      <div class="edit-review" hidden>
        <h3>As printed</h3><p></p>
        <h3>Proposed wording</h3><p></p>
        <h3>Comment or source</h3><p></p>
      </div>
      <p class="edit-disclosure"></p>
      <div class="edit-actions">
        <button type="button" hidden>Back</button>
        <button type="submit">Review suggestion</button>
      </div>
    </form>`;
  const find = query => dialog.querySelector(query);
  const status = find('[role=status]'), form = find('form'), fields = find('.edit-fields');
  const review = find('.edit-review');
  const {passage, revision, note} = form.elements;
  const back = find('.edit-actions button'), submit = find('[type=submit]');
  const sendLabel = publicIssue ? 'Send for public review' : 'Send for review';
  const notice = publicIssue
    ? 'Your suggestion and device type will appear in a public issue.'
    : 'Only the editor will see your suggestion.';
  find('.edit-disclosure').textContent = 'Change the wording or just leave a comment. ' + notice + ' No sign-in needed.';
  const close = find('.edit-head button');
  close.onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  const catalog = await fetch(catalogURL, {cache:'no-cache'}).then(r => r.ok && r.json()).catch(() => null);
  if (!dialog.open) return;
  if (Date.now() >= closesAt) {
    status.textContent = 'Suggestions have closed.';
    return;
  }
  if (!catalog || !Object.hasOwn(catalog, page)) {
    status.textContent = 'The text couldn’t be loaded. Please reload the page and try again.';
    return;
  }

  const entry = catalog[page], current = () => entry.fields[passage.selectedIndex];
  find('h2').textContent = 'Edit · ' + entry.heading;
  entry.fields.forEach((field, index) => passage.add(new Option(field.label, index)));
  // Keep the visitor's drafts while moving between passages.
  const drafts = new Map();
  function loadPassage() {
    const draft = drafts.get(current());
    revision.value = draft?.after ?? current().text;
    note.value = draft?.note ?? '';
    update();
  }
  function update() {
    if (Date.now() >= closesAt) return;
    status.textContent = '';
    drafts.set(current(), {after:revision.value, note:note.value});
    const after = revision.value.trim();
    submit.disabled = !after || (after === current().text.trim() && !note.value.trim());
  }
  passage.onchange = loadPassage;
  revision.oninput = note.oninput = update;
  function edit() {
    fields.hidden = false;
    review.hidden = back.hidden = true;
    submit.textContent = 'Review suggestion';
    loadPassage();
    dialog.scrollTop = 0;
  }
  back.onclick = () => { edit(); revision.focus(); };
  form.hidden = false;
  edit();

  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled || Date.now() >= closesAt) return;
    const data = {page, index:passage.selectedIndex, before:current().text,
      after:revision.value.trim(), note:note.value.trim(), publicIssue};
    if (review.hidden) {
      const lines = review.querySelectorAll('p');
      lines[0].textContent = data.before;
      lines[1].textContent = data.after;
      lines[1].hidden = lines[1].previousElementSibling.hidden = data.after === data.before.trim();
      lines[2].textContent = data.note;
      lines[2].hidden = lines[2].previousElementSibling.hidden = !data.note;
      fields.hidden = true;
      review.hidden = back.hidden = false;
      submit.textContent = sendLabel;
      back.focus({preventScroll:true});
      dialog.scrollTop = 0;
      return;
    }
    submit.disabled = back.disabled = true;
    submit.textContent = 'Sending…';
    const response = await fetch(endpoint, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(data), redirect:'error'
    }).catch(() => null);
    const result = await response?.json().catch(() => null);
    if (response?.status === 201 && result?.saved === true) {
      form.hidden = true;
      status.textContent = result.publicIssue === true
        ? 'Thank you. Your suggestion is queued for public review.'
        : 'Thank you. Your suggestion was saved for review.';
      close.focus();
    } else if (response?.status === 410 || Date.now() >= closesAt) {
      closesAt = 0;
      refreshControls();
    } else {
      submit.disabled = back.disabled = false;
      submit.textContent = sendLabel;
      status.textContent = result?.error || 'We couldn’t confirm delivery. Please try again.';
    }
    dialog.scrollTop = 0;
  };
});
