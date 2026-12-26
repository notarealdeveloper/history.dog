// Run against a fresh local Wrangler database. This creates three test profiles.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';
import {jpeg} from './photo-fixture.mjs';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);

for (const kind of ['dog', 'animal', 'human']) {
  const targets = [{kind, name:'Directory ' + kind}];
  const created = await fetch(origin + '/api/wiki/photos', {
    method:'POST', redirect:'error', body:jpeg, headers:{Origin:origin, 'Content-Type':'image/jpeg',
      'X-Photo-Target':encodeURIComponent(JSON.stringify({targets}))}
  });
  assert.equal(created.status, 201, 'Use a fresh disposable local wiki');
}

async function inspect() {
  if (!window.wikiReady) await new Promise(resolve => document.addEventListener('wiki-ready', resolve, {once:true}));
  await window.refreshWiki();
  await document.fonts.ready;
  const check = (ok, why) => { if (!ok) throw Error(innerWidth + 'px · ' + why); };
  const lists = [...document.querySelectorAll('.directory')];
  const jumps = [...document.querySelectorAll('.contents a:not([href="#top"]), .directory-jumps a')]
    .filter(link => link.checkVisibility());
  check(jumps.length === 6 && lists.length === 5, 'Expected five collections under six navigation headings');
  check(jumps[2].hash === '#supplementary-materials', 'Missing supplementary navigation');
  const names = ['The Russell Dynasty', 'Other Dogs', 'The Humancyclopedia', 'Live Stock Photos', 'Places'];
  const examples = [['buddy','petie'], ['dog-at-door','entry-directory-dog'],
    ['helen','entry-directory-human'], ['caroline','entry-directory-animal'], ['briarwood-farm']];
  for (const [index, list] of lists.entries()) {
    const heading = list.previousElementSibling;
    check(heading.textContent === names[index] && jumps[index < 2 ? index : index + 1].hash === '#' + heading.id, 'Wrong heading or jump link');
    for (const slug of examples[index]) {
      const card = list.querySelector('[data-wiki-key="' + slug + '"]');
      if (galleryOnly.has(slug)) {
        check(!card?.checkVisibility(), 'Group-only placeholder shown');
        continue;
      }
      check(card?.getAttribute('href') === wikiHref(slug), 'Missing or misplaced ' + slug);
      check(card.querySelector('strong').textContent === encyclopedia[slug].name, 'Stale name on ' + slug);
      if (slug.startsWith('entry-')) check(card.querySelector('img').src.includes('/api/wiki/photos/'), 'Broken relative thumbnail');
    }
  }
  const rider = document.querySelector('#human-biographies [data-wiki-key="wagon-rider"]');
  check(rider?.checkVisibility() && rider.querySelector('img')?.src.endsWith('/field-rope.webp'),
    'Missing solo portrait for the wagon rider');
  check(!document.querySelector('.directory [src*="field-wagon.webp"], .directory [href*="field-wagon.webp"]'),
    'Retired wide photograph still listed');
  const keys = [...document.querySelectorAll('.directory .result[data-wiki-key]:not([hidden])')].map(card => card.dataset.wikiKey);
  check(new Set(keys).size === keys.length && keys.length === Object.keys(encyclopedia).length - galleryOnly.size - 1,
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
console.log('Verified five wiki collections, jump links, reader-created profiles and refreshed cards.');
