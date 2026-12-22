// Run only against a disposable local wiki. A successful run publishes ten test images.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const origin = new URL('http://127.0.0.1:' + Number(process.argv[2] || 8080)).origin;
const read = async path => (await fetch(origin + '/api/wiki' + path, {redirect:'error'})).json();
assert.equal((await read('/bucky')).auth, false, 'Use the anonymous local preview');
const before = await read('');
const name = 'Copper ' + Date.now();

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
  const visit = path => Promise.all([receive('Page.loadEventFired'), tab('Page.navigate', {url:origin + path})]);
  const run = async (action, data = {}) => {
    const {exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + action + ',' + JSON.stringify({name, ...data}) + ')', awaitPromise:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  };
  await visit('/wiki/unidentified');
  await run(async ({check, wait, all, name}) => {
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
    const rows = all('.upload-preview');
    check(rows.length === 10, 'Expected ten previews');
    const first = rows[0], field = first.querySelector('[role=combobox]');
    const tags = row => [...row.querySelectorAll('.upload-tag')];
    const type = text => {
      field.value = text;
      field.dispatchEvent(new Event('input', {bubbles:true}));
    };
    const choose = (text, label) => {
      type(text);
      const option = [...first.querySelectorAll('[role=option]')].find(item =>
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
    choose('Human #1', 'Unidentified Human #1');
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
    check(rows.slice(1).every(row => tags(row).length === 1), 'Individual tags spread to other photos');
  });

  const publish = accept => Promise.all([
    receive('Page.javascriptDialogOpening').then(() => tab('Page.handleJavaScriptDialog', {accept})),
    run(async ({wait}) => (await wait('.upload-publish:not(:disabled)')).click())
  ]);
  await publish(false);
  assert.deepEqual(await read(''), before, 'Cancel must not publish a page or photo');
  await run(({all, check}) => {
    check(all('.upload-preview').length === 10 && all('.upload-tag').length === 12, 'Cancel lost previews or tags');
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
  const shared = files.find(file => after.identifications[file]?.includes('bucky'));
  assert.ok(shared, 'Missing photo shared with Bucky');
  for (const file of files) {
    const subjects = file === shared ? [slug, 'bucky', 'helen'] : [slug];
    assert.deepEqual(after.identifications[file].toSorted(), subjects.sort());
  }
  for (const id of [slug, 'bucky', 'helen']) {
    await visit('/wiki/' + after.paths[id]);
    await run(async ({wait, check, files, shared, all}) => {
      const widths = [];
      for (const file of files) {
        const selector = '#linked-photos img[src$="/' + file + '"]';
        const image = await wait(selector);
        check(all(selector).length === 1, 'A tagged photo must appear once in Personal Life');
        image.loading = 'eager';
        await image.decode();
        widths.push(image.naturalWidth);
        if (file === shared) {
          check(image.naturalWidth === 320, 'Wrong photo on shared pages');
          check(image.closest('figure').querySelectorAll('figcaption a').length === 2, 'Missing links to other subjects');
        }
      }
      check(new Set(widths).size === files.length, 'The page repeated an image');
    }, {files:id === slug ? files : [shared], shared});
  }
});
console.log('Verified ten mobile uploads, shared and individual tags, cancellation and all three pages.');
