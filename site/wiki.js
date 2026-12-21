'use strict';

// The full index is local so searches also work in an offline copy.
const form = document.querySelector('.article-search');
const field = form.querySelector('input');
const matches = form.querySelector('.matches');
const articles = Object.entries(family).map(([slug, dog]) => ({
  slug,
  name: dog.name,
  text: [dog.name, dog.role, ...Object.values(dog.facts), dog.lead, ...Object.keys(dog.sections),
         ...Object.values(dog.sections)].join(' ').toLowerCase()
}));

function search() {
  matches.replaceChildren();
  const query = field.value.trim().toLowerCase();
  matches.hidden = !query;
  if (!query) return;
  const words = query.split(/\s+/);
  const found = articles.filter(article => words.every(word => article.text.includes(word)));
  const named = article => article.name.toLowerCase().includes(query);
  found.sort((a,b) => named(b) - named(a));
  for (const article of found) {
    const link = document.createElement('a');
    link.href = article.slug + '.html';
    link.textContent = article.name;
    matches.append(link);
  }
  if (!found.length) {
    const label = document.createElement('span');
    label.textContent = 'No matching articles.';
    matches.append(label);
  }
}

field.addEventListener('input', search);
field.addEventListener('focus', search);
form.addEventListener('submit', event => {
  event.preventDefault();
  if (!field.value.trim()) {
    location.href = 'index.html';
    return;
  }
  search();
  matches.querySelector('a')?.click();
});
form.addEventListener('keydown', event => {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key) || matches.hidden) return;
  event.preventDefault();
  const next = event.key === 'ArrowDown'
    ? (event.target === field ? matches.firstElementChild : event.target.nextElementSibling)
    : event.target.previousElementSibling;
  if (next?.matches('a')) next.focus();
  else field.focus();
});
function dismiss(event) {
  if (!form.contains(event.target) || event.key === 'Escape') matches.hidden = true;
  for (const menu of document.querySelectorAll('details[open]')) {
    if (!menu.contains(event.target) || event.key === 'Escape') menu.open = false;
  }
}
document.addEventListener('click', dismiss);
document.addEventListener('focusin', dismiss);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') dismiss(event);
});

const media = window.matchMedia('(prefers-color-scheme: dark)');
function setAppearance(input) {
  const {name, value} = input;
  document.documentElement.dataset[name] = value === 'auto' ? (media.matches ? 'dark' : 'light') : value;
}
for (const input of document.querySelectorAll('.appearance input')) {
  const key = 'history.dog.wiki.' + input.name;
  try {
    if (localStorage.getItem(key) === input.value) input.checked = true;
  } catch { /* Keep the page usable when storage is unavailable. */ }
  if (input.checked) setAppearance(input);
  input.addEventListener('change', () => {
    setAppearance(input);
    try { localStorage.setItem(key, input.value); } catch { /* Session only. */ }
  });
}
media.addEventListener('change', () => setAppearance(document.querySelector('[name="theme"]:checked')));
document.getElementById('print').addEventListener('click', event => {
  event.target.closest('details').open = false;
  window.print();
});
