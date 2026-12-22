// Run against a fresh local Wrangler database. This creates three test profiles.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);
const catalog = await (await fetch(origin + '/api/wiki', {redirect:'error'})).json();
const files = [catalog.family.unidentified.portrait[0] + '.webp'];
for (const kind of ['dog', 'animal', 'human']) {
  const created = await fetch(origin + '/api/wiki/identify', {
    method:'POST', redirect:'error', headers:{Origin:origin, 'Content-Type':'application/json'},
    body:JSON.stringify({kind, name:'Directory ' + kind, files})
  });
  assert.equal(created.status, 201, 'Use a fresh disposable local wiki');
}

async function inspect() {
  if (!window.wikiReady) await new Promise(resolve => document.addEventListener('wiki-ready', resolve, {once:true}));
  await window.refreshWiki();
  await document.fonts.ready;
  const check = (ok, why) => { if (!ok) throw Error(innerWidth + 'px · ' + why); };
  const lists = [...document.querySelectorAll('.directory')];
  const jumps = [...document.querySelectorAll('.contents a[href^="#section-"], .directory-jumps a')]
    .filter(link => link.checkVisibility());
  check(jumps.length === 4 && lists.length === 4, 'Expected four sections and four visible jump links');
  const names = ['The Russell Dynasty', 'Other Dogs', 'Live Stock Photos', 'Important Humans'];
  const examples = [['buddy','petie'], ['dog-at-door','entry-directory-dog'],
    ['caroline','entry-directory-animal'], ['helen','entry-directory-human']];
  for (const [index, list] of lists.entries()) {
    const heading = list.previousElementSibling;
    check(heading.textContent === names[index] && jumps[index].hash === '#' + heading.id, 'Wrong heading or jump link');
    for (const slug of examples[index]) {
      const card = list.querySelector('[data-wiki-key="' + slug + '"]');
      check(card?.getAttribute('href') === wikiHref(slug), 'Missing or misplaced ' + slug);
      check(card.querySelector('strong').textContent === encyclopedia[slug].name, 'Stale name on ' + slug);
      if (slug.startsWith('entry-')) check(card.querySelector('img').src.includes('/plates/'), 'Broken relative thumbnail');
    }
  }
  const keys = [...document.querySelectorAll('.directory .result')].map(card => card.dataset.wikiKey);
  check(new Set(keys).size === keys.length && keys.length === Object.keys(encyclopedia).length - 1,
    'Missing or duplicated cards after refresh');
  check(document.documentElement.scrollWidth <= innerWidth, 'Horizontal overflow');
}

await withTab(async (tab, receive) => {
  for (const width of [320, 768, 1366]) {
    await tab('Emulation.setDeviceMetricsOverride', {width,height:820,deviceScaleFactor:1,mobile:width < 640});
    await Promise.all([receive('Page.loadEventFired'),tab('Page.navigate',{url:origin + '/wiki/'})]);
    const {exceptionDetails} = await tab('Runtime.evaluate', {expression:'(' + inspect + ')()',awaitPromise:true});
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  }
});
console.log('Verified four wiki sections, jump links, reader-created profiles and refreshed cards.');
