// Run against a disposable local Wrangler database. Saves and restores are permanent revisions.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const port = Number(process.argv[2] || 8080);
const origin = new URL('http://127.0.0.1:' + port).origin;
const read = async () => (await fetch(origin + '/api/wiki/petie', {redirect:'error'})).json();
const {article, version, auth} = await read();
assert.equal(auth, false, 'Use the anonymous local preview');
const word = 'Monocle' + Date.now();
const name = 'Petie <em data-ink>Jr.</em>';
const caption = 'A portrait in profile';
const sample = {article, version, name, caption, word};

// Run interactions in the page, waiting for each response instead of assuming network timing.
async function exercise(run, data) {
  const $ = selector => document.querySelector(selector);
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const wait = async selector => {
    const start = performance.now();
    while (!$(selector)?.checkVisibility()) {
      check(performance.now() - start < 5000, 'Missing ' + selector);
      await new Promise(requestAnimationFrame);
    }
    return $(selector);
  };
  const button = text => {
    const target = [...document.querySelectorAll('button')].find(b => b.checkVisibility() && b.textContent.trim() === text);
    check(target && !target.disabled, 'Cannot click ' + text);
    target.click();
  };
  const fill = (field, text) => {
    field.value = text;
    field.dispatchEvent(new Event('input', {bubbles:true}));
  };
  const fits = () => {
    check(document.documentElement.scrollWidth <= screen.width, 'Page overflows phone');
    const dialog = $('dialog[open]');
    check(!dialog || dialog.scrollWidth <= dialog.clientWidth, 'Dialog overflows phone');
    check(!$('[data-ink]'), 'Article text became HTML');
  };
  await run({$, check, wait, button, fill, fits, ...data});
  fits();
}

await withTab(async (tab, receive) => {
  await tab('Emulation.setDeviceMetricsOverride', {width:320, height:760, deviceScaleFactor:2, mobile:true});
  const load = action => Promise.all([receive('Page.loadEventFired'), action()]);
  const visit = path => load(() => tab('Page.navigate', {url:origin + path}));
  const run = async fn => {
    const {exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + fn + ',' + JSON.stringify(sample) + ')', awaitPromise:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  };
  await visit('/wiki/petie');
  await load(() => run(async ({$, check, wait, button, fill, fits, article, name, caption, word}) => {
    (await wait('[data-article]')).click();
    const title = await wait('#wiki-dialog [name=name]');
    check(title.value === article.name && $('[name=lead]').value === article.lead, 'Editor did not load the current revision');
    fill(title, name);
    fill($('[name=role]'), caption);
    fill($('[name=fact-value]'), 'Autumn');
    fill($('[name=lead]'), article.lead + '\n\nA second paragraph.');
    button('Add section');
    fill([...document.querySelectorAll('[name=heading]')].at(-1), 'Notes ' + word);
    fill([...document.querySelectorAll('[name=body]')].at(-1), 'A <em data-ink>signature</em>.');
    fits();
    button('Save');
  }));
  await run(async ({$, check, wait, name, caption, word}) => {
    await wait('.history');
    check($('h1').textContent === name && $('.infobox div').textContent === caption, 'Wrong name or caption');
    check($('.infobox dd').textContent === 'Autumn', 'Fact missing');
    check($('article p + p').textContent.includes('A second paragraph.'), 'Paragraph missing');
    check($('article h2:last-of-type').textContent.includes(word), 'Section missing');
    check($('article a[href="archie.html"]') && $('article a[href="#cite-1"]') && $('#cite-1 a'), 'Article links lost');
  });
  for (const path of ['/wiki/', '/#find']) {
    await visit(path);
    await run(async ({$, check, wait, fill, word, name, caption}) => {
      const home = location.hash === '#find';
      const entry = (home ? '#biographies' : '.directory') + ' a[href$="petie.html"]';
      await wait(entry);
      if (!window.wikiReady) await new Promise(resolve => document.addEventListener('wiki-ready', resolve, {once:true}));
      check($(entry).textContent.includes(name) && $(entry).textContent.includes(caption), 'Listing is stale');
      fill($(home ? '#query' : '.article-search input'), word);
      const result = await wait((home ? '#results' : '.matches') + ' a[href$="petie.html"]');
      check(result.textContent.includes(name), 'Search result is stale');
    });
  }
  await visit('/wiki/petie');
  await load(() => run(async ({$, wait, check, button, fits, version, word}) => {
    (await wait('.history')).click();
    const earlier = await wait('details[data-version="' + version + '"] summary');
    const current = $('#wiki-dialog details[open]');
    check(current.textContent.includes(word) && current.querySelector('del') && current.querySelector('ins'), 'Missing diff');
    check(Number.isFinite(Date.parse(current.querySelector('time').dateTime)), 'Missing revision date');
    earlier.click();
    fits();
    button('Restore');
    button('Restore revision');
  }));
  await run(async ({$, wait, check, article}) => {
    await wait('.history');
    check($('h1').textContent === article.name, 'Restored article not visible');
  });
});
const restored = await read();
assert.deepEqual(restored.article, article);
assert.ok(restored.version > version);
console.log('Verified mobile edit, article links, listings, search, history and restoration.');
