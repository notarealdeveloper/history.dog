import {maxText} from './edit-request.js';
import {add, openRevisionDialog} from './wiki-edit.js';

const endpoint = '/api/wiki/papers';

// Draft all passages together so switching between them never loses text.
function editor(body, article) {
  add(body, 'p', 'Save publishes your changes immediately. Every revision stays public in the history.');
  const passages = add(add(body, 'label', 'Passage'), 'select');
  passages.name = 'passage';
  passages.oninput = event => event.stopPropagation(); // Selecting a passage leaves the draft unchanged.
  const revision = add(add(body, 'label', 'Text'), 'textarea');
  Object.assign(revision, {name:'revision', required:true, rows:8, maxLength:maxText});
  const draft = article.map(({label, text}, i) => {
    passages.add(new Option(label, i));
    return text;
  });
  passages.onchange = () => { revision.value = draft[passages.selectedIndex]; };
  revision.oninput = () => { draft[passages.selectedIndex] = revision.value; };
  passages.onchange();
  return () => {
    const empty = draft.findIndex(text => !text.trim());
    if (empty >= 0) {
      passages.selectedIndex = empty;
      passages.onchange();
      revision.focus();
      throw Error('Please enter text for this passage.');
    }
    return {article:draft};
  };
}

function fields(article = []) {
  return new Map(article.map(({label, text}) => [label, text]));
}

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-edit], [data-paper-history]');
  if (!trigger || !document.documentElement.classList.contains('edits-open') ||
      document.querySelector('#wiki-dialog')) return;
  const page = trigger.parentElement.querySelector('[data-edit]').dataset.edit;
  const heading = page.startsWith('hero/') ? document.querySelector('#title') : document.querySelector('#panel-title');
  openRevisionDialog({endpoint:endpoint + '/' + page, heading:heading.textContent,
    showHistory:trigger.hasAttribute('data-paper-history'), editor, fields,
    onSaved:() => {
      if (page === 'about' && location.hash !== '#about') window.history.replaceState(null, '', '#about');
    }});
});

// Readers supply only text. Preserve the edition's markup on untouched
// passages, and keep citation numbers attached to revised text.
function lines(value) {
  const node = document.createElement('span');
  node.textContent = value;
  return node.innerHTML.replaceAll('\n', '<br>');
}

function patchStory(story, edits) {
  const changes = new Map(edits.map(edit => [edit.index, edit]));
  let index = 0;
  for (const part of [story, ...Object.values(story.continuations || {})]) {
    for (const key of ['caption', 'introduction']) {
      if (!part[key]) continue;
      const change = changes.get(index++);
      if (change && part[key] === change.before) {
        part[key] = lines(change.text);
        if (key === 'introduction') document.querySelector('#comic-shelf .comic-introduction').textContent = change.text;
      }
    }
    for (const key of ['intro', 'html']) {
      if (!part[key]) continue;
      const fragment = document.createElement('template');
      fragment.innerHTML = part[key];
      let changed = false;
      for (const passage of fragment.content.querySelectorAll('p')) {
        const change = changes.get(index++);
        if (!change) continue;
        const original = passage.cloneNode(true);
        for (const mark of original.querySelectorAll('sup')) mark.remove();
        for (const br of original.querySelectorAll('br')) br.replaceWith('\n');
        if (original.textContent.trim() !== change.before) continue;
        const marks = [...passage.querySelectorAll('sup')];
        passage.innerHTML = lines(change.text);
        if (passage.classList.contains('footnote')) passage.prepend(...marks, ' ');
        else passage.append(...marks);
        changed = true;
      }
      if (changed) part[key] = fragment.innerHTML;
    }
  }
}

// The homepage and its search use the same live copy. The static snapshot
// used to typeset the book never requests edits.
function apply(pages) {
  for (const [key, edits] of Object.entries(pages)) {
    const [type, id] = key.split('/');
    if (type === 'hero') {
      const item = items.find(item => item.id === id);
      if (!item) continue;
      for (const {index, before, text} of edits) {
        const field = ['summary', 'date', 'place'][index];
        if (item[field] === before) item[field] = text;
      }
    } else if (type === 'about') {
      for (const {index, text} of edits) {
        if (index === 0) bookends.caption = text.split('\n').map(lines);
        if (index === 1) bookends.surnames = lines(text);
        if (index === 2) {
          const parts = text.split('\n');
          const credit = parts.length > 1 ? parts.pop() : '';
          bookends.quote = [lines(parts.join('\n')), lines(credit)];
        }
      }
    } else if (type === 'story' && Object.hasOwn(stories, id)) patchStory(stories[id], edits);
  }
  if (info.open && inside.dataset.page === 'find') runSearch();
  else if (info.open && inside.dataset.page === 'about') openPanel('about');
  else if (info.open) route();
  else select(current, false);
}

async function read() {
  if (location.protocol === 'file:') return;
  const response = await fetch(endpoint, {cache:'no-store'});
  if (!response.ok) return;
  const {pages} = await response.json();
  if (!pages) return;
  if (Object.keys(pages).length) apply(pages);
  document.documentElement.classList.add('edits-open');
}

document.addEventListener('DOMContentLoaded', () => read().catch(() => {}), {once:true});
window.addEventListener('pageshow', event => {
  if (event.persisted && !document.querySelector('#wiki-dialog')) location.reload();
});
