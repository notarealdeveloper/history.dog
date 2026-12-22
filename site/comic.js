const copy = document.getElementById('copy');
const label = copy.querySelector('span');
const url = document.querySelector('link[rel=canonical]').href;
const field = document.querySelector('input[readonly]');
let timer;
copy.hidden = false;
copy.onclick = async () => {
  try {
    await navigator.clipboard.writeText(url);
    field.hidden = true;
    label.textContent = 'Copied!';
    clearTimeout(timer);
    timer = setTimeout(() => { label.textContent = 'Copy link'; }, 2000);
  } catch {
    field.value = url;
    field.hidden = false;
    field.select();
  }
};

// The series editor numbers the introduction first, then each strip's dialogue.
// Match the printed passage before showing a revision, as in edit.js.
async function readDialogue() {
  const response = await fetch('/api/wiki/papers', {cache:'no-store'});
  if (!response.ok) return;
  const {pages} = await response.json();
  const passage = document.querySelector('details p');
  const edit = pages?.['story/comics']?.find(change => change.index === Number(passage.dataset.index));
  if (!edit) return;
  const original = passage.cloneNode(true);
  for (const br of original.querySelectorAll('br')) br.replaceWith('\n');
  if (original.textContent.trim() === edit.before) passage.textContent = edit.text;
}

if (location.protocol !== 'file:') readDialogue().catch(() => {});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
