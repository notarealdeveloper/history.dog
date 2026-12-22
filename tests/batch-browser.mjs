// Run only against a disposable local wiki. A successful run publishes ten test images.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const origin = new URL('http://127.0.0.1:' + Number(process.argv[2] || 8080)).origin;
const read = async path => (await fetch(origin + '/api/wiki' + path, {redirect:'error'})).json();
assert.equal((await read('/bucky')).auth, false, 'Use the anonymous local preview');
const before = await read('');
const name = 'Copper ' + Date.now();
const withChristopher = [0, 3, 6, 9];
const expected = Array.from({length:10}, (_, index) => {
  const tags = ['dog'];
  if (index === 0) tags.push('bucky');
  if (withChristopher.includes(index)) tags.push('christopher');
  return tags;
});
const labels = {dog:name, bucky:before.family.bucky.name, christopher:before.family.christopher.name};

async function exercise(action, data) {
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const all = selector => [...document.querySelectorAll(selector)];
  const wait = async selector => {
    const start = performance.now();
    while (!document.querySelector(selector)?.checkVisibility()) {
      check(performance.now() - start < 10000, 'Missing ' + selector);
      await new Promise(requestAnimationFrame);
    }
    return document.querySelector(selector);
  };
  await action({check, wait, all, ...data});
  check(document.documentElement.scrollWidth <= screen.width, 'Page overflows phone');
}

await withTab(async (tab, receive) => {
  await tab('Network.enable');
  await tab('Network.setBlockedURLs', {urls:['https://*', 'http://history.dog/*', 'http://*.history.dog/*']});
  await tab('Emulation.setDeviceMetricsOverride', {width:320, height:760, deviceScaleFactor:2, mobile:true});
  await tab('Emulation.setTouchEmulationEnabled', {enabled:true});
  const visit = path => Promise.all([receive('Page.loadEventFired'), tab('Page.navigate', {url:origin + path})]);
  const run = async (action, data = {}) => {
    const {exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + action + ',' + JSON.stringify({name, ...data}) + ')', awaitPromise:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  };
  await visit('/wiki/unidentified');
  await run(async ({check, wait, all, name, withChristopher}) => {
    await wait('.upload-add:not(:disabled)');
    const input = document.querySelector('#upload-photos input[type=file]');
    const files = new DataTransfer();
    // A different width for each picture lets us verify which one was tagged on each page.
    for (let i = 0; i < 10; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 320 + i;
      canvas.height = 240;
      const context = canvas.getContext('2d');
      context.fillStyle = 'hsl(' + i * 36 + ' 80% 50%)';
      context.fillRect(0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      files.items.add(new File([blob], i + '.png', {type:blob.type}));
    }
    input.files = files.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
    await wait('.upload-publish:not(:disabled)');
  });
  // Even a fast swipe with a single delivered move should hit every preview
  // between the endpoints. A plain tap still toggles just one.
  const centers = async () => {
    const {result} = await tab('Runtime.evaluate', {expression:`(() => {
      const buttons = [...document.querySelectorAll('.upload-preview .upload-select')];
      window.scrollBy(0, buttons[0].getBoundingClientRect().top - 140);
      return buttons.slice(0,4).map(button => {
        const {left, top, width, height} = button.getBoundingClientRect();
        return {x:left+width/2, y:top+height/2};
      });
    })()`, returnByValue:true});
    return result.value;
  };
  const touch = (type, point) => tab('Input.dispatchTouchEvent', {type, touchPoints:point ? [point] : []});
  const [first,,,fourth] = await centers();
  await touch('touchStart', first);
  await touch('touchMove', fourth);
  await touch('touchEnd');
  await run(({check,all}) => {
    check(all('.upload-preview [aria-pressed=true]').length === 4, 'Swipe skipped some upload previews');
  });
  await touch('touchStart', (await centers())[1]);
  await touch('touchEnd');
  await run(async ({check,wait,all,name,withChristopher}) => {
    check(all('.upload-preview [aria-pressed=true]').length === 3, 'Tap did not toggle one preview');
    document.querySelector('.upload-clear').click();
    const rows = all('.upload-preview');
    check(rows.length === 10, 'Expected ten previews');
    const first = rows[0], field = first.querySelector('[role=combobox]');
    const tags = row => [...row.querySelectorAll('.upload-tag')];
    const type = (text, input = field) => {
      input.value = text;
      input.dispatchEvent(new Event('input', {bubbles:true}));
    };
    const choose = (text, label, scope = first) => {
      type(text, scope.querySelector('[role=combobox]'));
      const option = [...scope.querySelectorAll('[role=option]')].find(item =>
        item.checkVisibility() && item.textContent.includes(label));
      check(option, 'Missing suggestion for ' + text);
      option.click();
    };
    choose(name, 'Create');
    const kind = first.querySelector('.upload-tag select');
    kind.value = 'dog';
    kind.dispatchEvent(new Event('change', {bubbles:true}));
    const apply = first.querySelector('.upload-apply');
    check(apply?.checkVisibility() && apply.textContent.includes('Apply to all 10'), 'Missing batch action');
    apply.click();
    for (const row of rows) {
      const [tag] = tags(row);
      check(tags(row).length === 1 && tag.textContent.includes(name) && tag.querySelector('button'),
        'Each photo needs one removable tag');
      check(tag.querySelector('select').value === 'dog', 'New page type was not shared');
    }
    choose('Horse', 'Unidentified Horse #1');
    const toggle = (index, pressed) => {
      const button = rows[index].querySelector('button.upload-select');
      check(button?.checkVisibility(), 'Missing photo selection control');
      button.click();
      check(button.getAttribute('aria-pressed') === String(pressed), 'Wrong selection on photo ' + (index + 1));
    };
    toggle(2, true);
    for (const index of withChristopher) toggle(index, true);
    toggle(2, false);
    const selection = await wait('.upload-selection input[role=combobox]');
    choose('Human #3', 'Link Unidentified Human #3', selection.closest('.upload-selection'));
    check(!selection.checkVisibility() && !all('.upload-select[aria-pressed=true]').length,
      'Applying a name should close and reset the selection');

    const bucky = () => tags(first).find(tag => tag.textContent.includes('Unidentified Horse #1'));
    check(tags(first).length === 3 && bucky(), 'Missing individual tags');
    bucky().querySelector('button').click();
    check(!bucky() && tags(first).length === 2, 'Removing a tag changed other tags');
    choose('Horse', 'Unidentified Horse #1');
    for (const duplicate of ['  UnIDentified Horse #1 ', name.toUpperCase()]) {
      type(duplicate);
      field.form.requestSubmit();
      check(tags(first).length === 3, 'Duplicate tag accepted');
    }
    type('');
  }, {withChristopher});

  const checkTags = () => run(({all, check, expected, labels}) => {
    const rows = all('.upload-preview');
    check(rows.length === expected.length, 'Lost previews');
    rows.forEach((row, index) => {
      const tags = [...row.querySelectorAll('.upload-tag')];
      check(tags.length === expected[index].length && expected[index].every(key =>
        tags.some(tag => tag.textContent.includes(labels[key]))),
        'Missing, duplicate or unexpected tags on photo ' + (index + 1));
    });
  }, {expected, labels});
  const publish = accept => Promise.all([
    receive('Page.javascriptDialogOpening').then(() => tab('Page.handleJavaScriptDialog', {accept})),
    run(async ({wait}) => (await wait('.upload-publish:not(:disabled)')).click())
  ]);
  await checkTags();
  await publish(false);
  assert.deepEqual(await read(''), before, 'Cancel must not publish a page or photo');
  await checkTags();
  await run(({check}) => {
    check(!performance.getEntriesByName(location.origin + '/api/wiki/photos').length, 'Uploaded before confirmation');
  });
  await publish(true);
  await run(async ({wait, all, check}) => {
    await wait('#upload-photos:has(.upload-result):not(:has(.upload-preview))');
    check(all('.upload-result').length === 10, 'Expected one result per photo');
  });

  const after = await read('');
  const added = Object.keys(after.family).filter(id => !Object.hasOwn(before.family, id));
  assert.deepEqual(added.map(id => after.family[id].name), [name], 'Expected one new page');
  const [slug] = added;
  assert.equal(after.family[slug].kind, 'dog');
  const files = after.uploads.filter(file => !before.uploads.includes(file));
  assert.equal(files.length, 10);
  assert.equal(new Set(files).size, 10);
  const ids = {dog:slug, bucky:'bucky', christopher:'christopher'};
  const paths = Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, '/wiki/' + after.paths[id]]));
  const subjects = Object.fromEntries(files.map(file => [file, after.identifications[file]]));
  for (const [page, id] of Object.entries(ids)) {
    const tagged = files.filter(file => subjects[file].includes(id));
    assert.equal(tagged.length, expected.filter(tags => tags.includes(page)).length);
    await visit(paths[page]);
    await run(async ({wait, check, all, tagged, subjects, expected, page, labels, ids, paths}) => {
      const selector = file => '#linked-photos img[src$="/' + file + '"]';
      const seen = new Set();
      for (const file of tagged) {
        const image = await wait(selector(file));
        check(all(selector(file)).length === 1, 'A tagged photo must appear once in Personal Life');
        image.loading = 'eager';
        await image.decode();
        const index = image.naturalWidth - 320;
        const tags = expected[index];
        check(tags?.includes(page) && !seen.has(index), 'Unexpected or repeated photo on ' + page);
        seen.add(index);
        check(subjects[file].length === tags.length && tags.every(key => subjects[file].includes(ids[key])),
          'Incorrect published tags on photo ' + (index + 1));
        const caption = image.closest('figure').querySelector('figcaption');
        check(caption.checkVisibility() === (page !== 'christopher'), 'Only the human album should hide captions');
        const links = [...caption.querySelectorAll('a')];
        const others = tags.filter(key => key !== page);
        check(links.length === others.length && others.every(key => links.some(link =>
          link.pathname === paths[key] && link.textContent === labels[key])),
          'Incorrect caption links on photo ' + (index + 1));
      }
      for (const file of Object.keys(subjects)) {
        if (!tagged.includes(file)) check(!all(selector(file)).length, 'An untagged photo appeared on ' + page);
      }
    }, {tagged, subjects, expected, page, labels, ids, paths});
  }
});
console.log('Verified ten mobile uploads, four selected photos, individual tags, cancellation and cross-links.');
