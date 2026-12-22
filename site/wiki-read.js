'use strict';

// Keep the manuscript and portrait markup in family.js. Only encyclopedia
// listings, search and the article reader use the public edition.
let encyclopedia = family;

function wikiText(dog) {
  return [dog.name, dog.role, ...Object.entries(dog.facts).flat(),
    dog.lead, ...Object.entries(dog.sections).flat(), ...Object.values(dog.captions || {})].join(' ');
}

function describePortrait(root, caption) {
  const image = root.querySelector('img');
  if (image) image.alt = caption;
  root.querySelector('.portrait-card')?.setAttribute('aria-label', caption);
}

function wikiNames(root) {
  for (const link of root.querySelectorAll('a[href$=".html"]')) {
    const slug = link.getAttribute('href').match(/^(?:wiki\/)?([a-z-]+)\.html$/)?.[1];
    if (!slug || !Object.hasOwn(encyclopedia, slug)) continue;
    const dog = encyclopedia[slug];
    const name = link.querySelector('strong');
    if (name) {
      name.textContent = dog.name;
      link.querySelector('small').textContent = (link.closest('#results') ? 'The Encyclopedia · ' : '') + dog.role;
      describePortrait(link, dog.role);
    } else {
      link.textContent = dog.name + (link.closest('.onward') ? ' →' : '');
    }
  }
}

function readWiki(render) {
  if (location.protocol === 'file:') return; // The book always photographs the manuscript.
  async function refresh() {
    const response = await fetch('/api/wiki', {cache:'no-store'}).catch(() => null);
    if (!response?.ok) return;
    const data = await response.json().catch(() => null);
    if (!data?.family) return;
    // Links and their order always come from this release.
    encyclopedia = Object.fromEntries(Object.entries(family).map(([slug,dog]) => [slug,data.family[slug] ?? dog]));
    document.querySelectorAll('.directory, .contents, .wiki-menu, .onward, #biographies, #inside').forEach(wikiNames);
    render();
    window.wikiReady = true;
    document.dispatchEvent(new Event('wiki-ready'));
  }
  refresh();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
}
