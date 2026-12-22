import {maxText} from './edit-request.js';
import {cancelInlineEditor, openInlineEditor, openRevisionDialog, textBox} from './wiki-edit.js';

const endpoint = '/api/wiki/papers';
const introduction = ['summary', 'date', 'place'];

// The catalog and the reader follow the manuscript's paragraph order. Keep
// the original DOM intact for Cancel, including typesetting and citations.
function editor(root, article) {
  const hero = root.classList.contains('intro');
  const passages = hero
    ? introduction.slice(0, article.length).map(id => root.querySelector('#' + id))
    : [...root.querySelectorAll('[data-passage]')];
  if (passages.length !== article.length || passages.includes(null))
    throw Error('This page has changed. Please reload it before editing.');

  const originals = new Map();
  const expanded = root.querySelectorAll('.comic-page details:not([open])');
  expanded.forEach(details => { details.open = true; });

  function field(target, label, value) {
    originals.set(target, [...target.childNodes]);
    target.replaceChildren();
    return textBox(target, 'revision', label, value, maxText);
  }

  const read = article.map(({label, text}, index) => {
    const target = passages[index];
    if (target.matches('blockquote')) {
      // The archive keeps the closing credit on the final line of the quote.
      const lines = text.split('\n');
      const by = lines.length > 1 ? lines.pop() : '';
      const words = field(target.querySelector('p'), label, lines.join('\n'));
      const credit = field(target.querySelector('cite'), 'Quote credit', by);
      credit.required = false;
      credit.placeholder = 'Credit';
      return () => [words.value, credit.value].filter(Boolean).join('\n');
    }
    const input = field(target, label, text);
    return () => input.value;
  });

  return {
    draft() {
      const values = read.map(value => value());
      const index = values.findIndex(value => !value.trim() || value.length > maxText);
      if (index >= 0) {
        passages[index].querySelector('textarea').focus();
        throw Error('Use 1 to ' + maxText + ' characters for each passage.');
      }
      return {article:values};
    },
    cleanup() {
      for (const [node, children] of originals) node.replaceChildren(...children);
      expanded.forEach(details => { details.open = false; });
    }
  };
}

function fields(article = []) {
  return new Map(article.map(({label, text}) => [label, text]));
}

document.addEventListener('click', event => {
  const trigger = event.target.closest('[data-edit], [data-paper-history]');
  if (!trigger || !document.documentElement.classList.contains('edits-open') ||
      document.querySelector('#wiki-dialog, .inline-editor')) return;
  const page = trigger.parentElement.querySelector('[data-edit]').dataset.edit;
  const hero = page.startsWith('hero/');
  const onSaved = () => {
    if (page === 'about' && location.hash !== '#about') window.history.replaceState(null, '', '#about');
  };
  const url = endpoint + '/' + page;
  if (trigger.hasAttribute('data-paper-history')) {
    const heading = document.querySelector(hero ? '#title' : '#panel-title').textContent;
    openRevisionDialog({endpoint:url, heading, showHistory:true, fields, onSaved});
    return;
  }
  const root = document.querySelector(hero ? '.intro' : '#info .sheet');
  const toolbar = root.querySelector(hero ? '.generation-heading' : '.d-top');
  if (hero) root.scrollIntoView({block:'nearest'});
  openInlineEditor({root, toolbar, endpoint:url, editor, onSaved, trigger});
});

// Both the carousel and the paper reader navigate within this document.
// Guard drafts even on browser Back, where beforeunload never fires.
function guard(event) {
  if (!document.querySelector('.inline-editor') || cancelInlineEditor()) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.type === 'hashchange') window.history.replaceState(null, '', event.oldURL);
}
window.addEventListener('hashchange', guard, true);
document.addEventListener('cancel', event => {
  if (event.target.id === 'info' && document.querySelector('.inline-editor')) {
    event.preventDefault();
    cancelInlineEditor();
  }
}, true);
document.addEventListener('click', event => {
  if (event.target.matches('#info') ||
      event.target.closest('#info .dismiss, .brand, .step, .tile, [data-panel], a[href^="#"]:not([target])'))
    guard(event);
}, true);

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
        const field = introduction[index];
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
  if (event.persisted && !document.querySelector('#wiki-dialog, .inline-editor')) location.reload();
});
