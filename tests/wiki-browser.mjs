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
  await run(async ({$, check, wait, button, fits}) => {
    (await wait('.section-edit')).click();
    const personal = await wait('[data-original="Personal Life"] textarea');
    check(document.activeElement === personal, 'Edit should open Personal Life');
    check(document.querySelectorAll('.wiki-photo img').length === 5, 'Photo previews missing');
    fits();
    button('Cancel');
  });
  await load(() => run(async ({$, check, wait, button, fill, fits, article, name, caption, word}) => {
    (await wait('[data-article]')).click();
    const title = await wait('#wiki-dialog [name=name]');
    check(title.value === article.name && $('[name=lead]').value === article.lead, 'Editor did not load the current revision');
    check(!$('[name=alt]'), 'Unexpected separate description field');
    fill(title, name);
    fill($('[name=role]'), caption);
    fill($('[data-original="Personal Life"] textarea'), article.sections['Personal Life'] + '\n\nA family memory.');
    fill($('[name=caption]'), 'Petie at home.');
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
    check($('.infobox img').alt === caption, 'Portrait description differs from caption');
    check($('.personal-gallery img').alt === 'Petie at home.', 'Gallery description differs from caption');
    check($('.infobox dd').textContent === 'Autumn', 'Fact missing');
    check($('article p + p').textContent.includes('A second paragraph.'), 'Paragraph missing');
    check($('article').textContent.includes('A family memory.'), 'Personal Life text missing');
    check($('.personal-gallery figcaption').textContent === 'Petie at home.', 'Photo caption missing');
    check($('article a[href="helen.html"]') && document.querySelectorAll('.personal-gallery img').length === 5,
      'Missing Helen link or photographs');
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
    check(current.textContent.includes('Petie at home.'), 'Caption missing from history');
    check(Number.isFinite(Date.parse(current.querySelector('time').dateTime)), 'Missing revision date');
    earlier.click();
    fits();
    button('Restore');
    button('Restore revision');
  }));
  await run(async ({$, wait, check, article}) => {
    await wait('.history');
    check($('h1').textContent === article.name, 'Restored article not visible');
    check($('.personal-gallery img').alt === $('.personal-gallery figcaption').textContent, 'Description not restored');
    check($('.personal-gallery figcaption').textContent === Object.values(article.captions)[0], 'Caption not restored');
  });
  await visit('/wiki/helen');
  await run(async ({$, wait, check, fits}) => {
    (await wait('[data-article]')).click();
    await wait('[name=role]');
    check($('#photograph a[href="petie.html"]') && $('#article > p:first-child').textContent.includes('allied breeds and species'),
      'Missing Helen photograph caption or shared notice');
    check(!$('#wiki-dialog [name=alt]') && $('#photograph img').alt === $('#photograph figcaption').textContent, 'Check human caption');
    check(!$('[name=lead]') && !$('.wiki-section'), 'Human notice should be shared');
    fits();
  });

  // Exercise both actions in the same field, including real browser confirmations.
  const confirm = (accept, action) => Promise.all([
    receive('Page.javascriptDialogOpening').then(() => tab('Page.handleJavaScriptDialog', {accept})),
    run(action)
  ]);
  await visit('/wiki/unidentified');
  await run(async ({$, wait, check, fill, fits}) => {
    const input = await wait('#photograph [role=combobox]');
    check(document.querySelectorAll('.identify input').length === 7, 'Missing photograph pickers');
    fill(input, '  bUcK  ');
    const choice = await wait('#photograph [role=option]');
    check(choice.textContent === 'Link Bucky', 'Expected a suggestion for an existing article');
    fits();
    choice.click();
    await wait('#photograph .identified a[href="bucky.html"]');
  });
  const create = async ({$, check, fill, wait, word}) => {
    fill($('#photograph input'), word);
    const choice = await wait('#photograph [role=option]');
    check(choice.textContent.includes('Create') && choice.textContent.includes(word), 'Missing new page option');
    choice.click();
    await wait('#photograph .identify:not([inert])');
  };
  await confirm(false, create);
  await run(({check, word}) => {
    check(![...document.querySelectorAll('.identified a')].some(a => a.textContent === word), 'Cancel created a link');
  });
  await confirm(true, create);
  await run(async ({$, check, fill, wait, word}) => {
    check($('#photograph .identified').textContent.includes(word), 'New subject missing');
    fill($('figure[data-photo] input'), word.toLowerCase());
    const choice = await wait('figure[data-photo] [role=option]');
    check(choice.textContent === 'Link ' + word, 'New subject not suggested under another photo');
  });
  await load(() => run(({$}) => $('#photograph .identified a[href="bucky.html"]').click()));
  await run(async ({wait}) => { await wait('#linked-photos img[src$="pasture-horses.webp"]'); });
  await visit('/wiki/unidentified');
  await confirm(true, async ({wait}) => {
    (await wait('#photograph [aria-label="Unlink Bucky"]')).click();
    await wait('#photograph .identify:not([inert])');
  });
  await load(() => run(({$, check, word}) => {
    check(!$('#photograph .identified a[href="bucky.html"]'), 'Unlink failed');
    const page = [...document.querySelectorAll('#photograph .identified a')].find(a => a.textContent === word);
    check(page, 'Unlink removed the other subject');
    page.click();
  }));
  await run(async ({$, check, wait, word}) => {
    await wait('#photograph img[src$="pasture-horses.webp"]');
    check($('h1').textContent === word && $('article').textContent.includes(word), 'Wrong new article');
    await wait('[data-article]');
  });
  await visit('/wiki/bucky');
  await run(async ({$, check, wait}) => {
    await wait('.history');
    check(!$('#linked-photos img[src$="pasture-horses.webp"]'), 'Unlinked photo still shown');
  });
});
const restored = await read();
assert.deepEqual(restored.article, article);
assert.ok(restored.version > version);
console.log('Verified mobile edit, article links, listings, search, history, restoration and photo identification.');
