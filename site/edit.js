import {issues, maxNote, maxText, proposal} from './edit-request.js';

const endpoint = '/api/edits';
const catalogURL = new URL('edit-catalog.json', import.meta.url);

// Only an explicit submission sends any of the visitor's writing.
document.addEventListener('click', async event => {
  const trigger = event.target.closest('[data-edit]');
  if (!trigger || document.getElementById('edit-dialog')) return;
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
        <label>Source or note <small>(optional)</small>
          <textarea name="note" maxlength="${maxNote}" rows="2"></textarea></label>
      </div>
      <div class="edit-review" hidden>
        <h3>As printed</h3><p></p>
        <h3>Proposed wording</h3><p></p>
        <h3>Source or note</h3><p></p>
      </div>
      <p class="edit-disclosure"></p>
      <div class="edit-actions">
        <button type="button" hidden>Back</button>
        <button type="submit">Review edit</button>
        <a href="" target="_blank" rel="noreferrer" hidden>Continue on GitHub ↗</a>
      </div>
    </form>`;
  const find = query => dialog.querySelector(query);
  const status = find('[role=status]'), form = find('form'), fields = find('.edit-fields');
  const review = find('.edit-review'), message = find('.edit-disclosure');
  const {passage, revision, note} = form.elements;
  const back = find('.edit-actions button'), submit = find('[type=submit]'), github = find('a');
  const close = find('.edit-head button');
  close.onclick = () => dialog.close();
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();

  const [catalog, direct] = await Promise.all([
    fetch(catalogURL, {cache:'no-cache'}).then(r => r.json()).catch(() => null),
    fetch(endpoint, {cache:'no-store'}).then(r => r.ok && r.json()).then(data => data.direct === true).catch(() => false)
  ]);
  if (!dialog.open) return;
  if (!catalog || !Object.hasOwn(catalog, page)) {
    status.textContent = 'The text couldn’t be loaded. ';
    github.textContent = 'Suggest an edit on GitHub ↗';
    github.href = issues + '/new';
    github.hidden = false;
    status.append(github);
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
    status.textContent = '';
    drafts.set(current(), {after:revision.value, note:note.value});
    submit.disabled = !revision.value.trim() || revision.value.trim() === current().text.trim();
  }
  passage.onchange = loadPassage;
  revision.oninput = note.oninput = update;
  function edit() {
    fields.hidden = submit.hidden = false;
    review.hidden = back.hidden = github.hidden = true;
    submit.textContent = 'Review edit';
    message.textContent = direct
      ? 'The editors review suggestions in public GitHub issues.'
      : 'You’ll need a GitHub account to send your suggestion for review. It will be public.';
    loadPassage();
    dialog.scrollTop = 0;
  }
  back.onclick = () => { edit(); revision.focus(); };
  form.hidden = false;
  edit();

  function handoff(issue) {
    const url = issues + '/new?' + new URLSearchParams(issue);
    github.href = url;
    github.hidden = false;
    submit.hidden = true;
    message.textContent = 'Sign in on GitHub and submit the prefilled issue to send your edit. The issue will be public.';
    if (url.length > 7500) {
      github.href = issues + '/new?' + new URLSearchParams({title:issue.title});
      message.textContent = 'Copy the text below into the issue on GitHub, then submit it publicly.';
      const copy = document.createElement('textarea');
      copy.readOnly = true;
      copy.setAttribute('aria-label', 'Issue text to copy');
      copy.value = issue.body;
      copy.onfocus = () => copy.select();
      message.append(copy);
    }
  }

  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled || submit.hidden) return;
    const data = {page, index:passage.selectedIndex, before:current().text,
      after:revision.value.trim(), note:note.value.trim()};
    if (review.hidden) {
      const lines = review.querySelectorAll('p');
      lines[0].textContent = data.before;
      lines[1].textContent = data.after;
      lines[2].textContent = data.note;
      lines[2].hidden = lines[2].previousElementSibling.hidden = !data.note;
      fields.hidden = true;
      review.hidden = back.hidden = false;
      submit.textContent = 'Send for review';
      if (!direct) handoff(proposal(catalog, data));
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
    if (response?.status === 201 && Number.isSafeInteger(result?.number) && result.number > 0) {
      form.hidden = true;
      status.textContent = 'Thank you. Your edit is ready for review. ';
      github.href = issues + '/' + result.number;
      github.textContent = 'See issue #' + result.number + ' ↗';
      github.hidden = false;
      status.append(github);
      close.focus();
    } else {
      submit.disabled = back.disabled = false;
      submit.textContent = 'Send for review';
      if (response?.status === 503) handoff(proposal(catalog, data));
      status.textContent = result?.error || 'Delivery unconfirmed. Check the issue list before resending.';
      if (!response || response.status === 502 || !result) {
        const list = github.cloneNode();
        list.hidden = false;
        list.href = issues;
        list.textContent = ' View issues ↗';
        status.append(list);
      }
    }
    dialog.scrollTop = 0;
  };
});
