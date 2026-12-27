// Use a disposable local wiki. This publishes five unassigned photos and creates one article.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';
import {jpeg} from './photo-fixture.mjs';

const origin = new URL('http://127.0.0.1:' + Number(process.argv[2] || 8080)).origin;
const read = async (path = '') => (await fetch(origin + '/api/wiki' + path, {redirect:'error'})).json();
assert.equal((await read('/petie')).auth, false, 'Use the anonymous local preview');

async function exercise(action, data) {
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const wait = async (ready, why) => {
    const start = performance.now();
    while (!ready()) {
      check(performance.now() - start < 10000, why);
      await new Promise(requestAnimationFrame);
    }
  };
  await wait(() => window.wikiReady, 'Wiki did not load');
  const result = await action({check, wait, ...data});
  check(document.documentElement.scrollWidth <= (navigator.maxTouchPoints ? screen.width : innerWidth),
    'Page overflows viewport');
  return result;
}

await withTab(async (tab, receive) => {
  await tab('Network.enable');
  await tab('Network.setBlockedURLs', {urls:['https://*', 'http://history.dog/*', 'http://*.history.dog/*']});
  await tab('Emulation.setDeviceMetricsOverride', {width:320, height:760, deviceScaleFactor:2, mobile:true});
  await tab('Emulation.setTouchEmulationEnabled', {enabled:true});
  const visit = path => Promise.all([receive('Page.loadEventFired'), tab('Page.navigate', {url:origin + '/wiki/' + path})]);
  const reload = () => Promise.all([receive('Page.loadEventFired'), tab('Page.reload', {ignoreCache:true})]);
  const run = async (action, data = {}) => {
    const {exceptionDetails, result} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + action + ',' + JSON.stringify(data) + ')', awaitPromise:true, returnByValue:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
    return result.value;
  };

  // Resize a local JPEG to five different widths so the gallery can be checked independently of sort order.
  await visit('unidentified');
  const files = await run(async ({check, fixture}) => {
    const source = new Image(), canvas = document.createElement('canvas');
    source.src = fixture;
    await source.decode();
    const files = [];
    for (let i = 0; i < 5; i++) {
      canvas.width = 200 + i;
      canvas.height = 150;
      canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
      const body = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'));
      const response = await fetch('/api/wiki/photos', {method:'POST', redirect:'error', body});
      check(response.status === 201, 'Failed to publish an unassigned photo');
      files.push((await response.json()).file);
    }
    return files;
  }, {fixture:'data:image/jpeg;base64,' + Buffer.from(jpeg).toString('base64')});
  assert.equal(new Set(files).size, 5);
  const petie = [files[0], files[2], files[4]], remaining = [files[1], files[3]];
  const before = await read();
  const verify = (visible, gallery = '.snapshot-album') => run(async ({check, visible, files, gallery}) => {
    for (const [index, file] of files.entries()) {
      const images = document.querySelectorAll(gallery + ' img[src$="/' + file + '"]');
      check(images.length === Number(visible.includes(file)), 'Wrong gallery placement for ' + file);
      if (!images.length) continue;
      const image = images[0];
      const actions = image.closest('figure').querySelectorAll('.photo-names :is(button,a:not(.photo-full))');
      check(actions.length === 1 && actions[0].textContent === 'Edit', 'Expected one Edit action for each photo');
      check((image.closest('a') || image.closest('figure').querySelector('.photo-full'))?.href === image.src, 'Missing full-size photo link');
      image.loading = 'eager';
      await image.decode();
      check(image.naturalWidth === 200 + index, 'Photo was replaced or reordered incorrectly');
    }
  }, {visible, files, gallery});

  const identify = async (selected, query, label, accept, named = false) => {
    const optionId = await run(async ({check, wait, selected, query, label, named}) => {
      if (named) {
        await wait(() => document.querySelector('.gallery-toggle'), 'Missing Tag photos control');
        const tag = document.querySelector('.gallery-toggle'), edit = document.querySelector('[data-article]');
        document.querySelector('#accessibility-toggle').click();
        check(tag.offsetHeight >= 44 && tag.offsetHeight === edit.offsetHeight && tag.offsetWidth === edit.offsetWidth,
          'Accessible Tag and Edit should match on mobile');
        tag.click();
      } else {
        await wait(() => document.querySelector('.gallery-toggle'), 'Missing gallery Tag control');
        const tag = document.querySelector('.gallery-toggle');
        if (tag.getAttribute('aria-pressed') !== 'true') tag.click();
      }
      const clear = document.querySelector('.gallery-selection .upload-clear');
      if (clear?.checkVisibility()) clear.click();
      for (const file of selected) {
        const key = named ? 'data-linked-photo' : 'data-upload';
        const button = document.querySelector('figure[' + key + '="' + file + '"] button.upload-select');
        check(button?.checkVisibility(), 'Missing photo selector');
        button.click();
        check(button.getAttribute('aria-pressed') === 'true', 'Photo was not selected');
      }
      const panel = document.querySelector('.gallery-selection');
      const field = panel?.querySelector('input[role=combobox]');
      check(field?.checkVisibility(), 'Missing shared name field');
      field.value = query;
      field.dispatchEvent(new Event('input', {bubbles:true}));
      const choice = [...panel.querySelectorAll('[role=option]')].find(option =>
        option.checkVisibility() && option.textContent.startsWith(label) && option.textContent.includes(query));
      check(choice, 'Missing suggestion for ' + query);
      return choice.id;
    }, {selected, query, label, named});
    await Promise.all([
      receive('Page.javascriptDialogOpening').then(() => tab('Page.handleJavaScriptDialog', {accept})),
      run(({optionId}) => document.getElementById(optionId).click(), {optionId})
    ]);
    await run(async ({check, wait, accept}) => {
      const requests = () => performance.getEntriesByName(location.origin + '/api/wiki/identify').length;
      if (accept) await wait(() => requests() > 0, 'Identification was not sent');
      check(requests() === Number(accept), 'Expected one request per confirmed selection and none on cancel');
    }, {accept});
  };

  await reload();
  await verify(files);
  await run(() => document.querySelector('.gallery-toggle').click());
  const centers = () => run(async ({check}) => {
    const buttons = [...document.querySelectorAll('figure .upload-select')].slice(0,2);
    check(buttons.length === 2, 'Expected two selectable photos');
    await Promise.all(buttons.map(button => button.querySelector('img').decode()));
    buttons[0].scrollIntoView({block:'center'});
    return buttons.map(button => {
      const {left,top,width,height} = button.getBoundingClientRect();
      const x = left + width/2, y = top + height/2;
      check(button.contains(document.elementFromPoint(x,y)), 'Photo hidden by another control');
      return {x,y};
    });
  });
  const pressed = () => run(() => [...document.querySelectorAll('.upload-select[aria-pressed=true]')].map(b => b.ariaLabel));
  const touch = (type, point) => tab('Input.dispatchTouchEvent', {type, touchPoints:point ? [point] : []});
  const [a,b] = await centers();
  await touch('touchStart',a);
  await touch('touchMove',b);
  await touch('touchMove',a);
  await touch('touchEnd');
  assert.deepEqual(await pressed(), ['Select photo 1','Select photo 2'], 'Dragging back must not toggle photos twice');
  const [c,d] = await centers();
  await touch('touchStart',c);
  await touch('touchMove',d);
  await touch('touchCancel');
  assert.equal((await pressed()).length, 2, 'Interrupted gesture changed the selection');
  await touch('touchStart',c);
  await touch('touchMove',d);
  await touch('touchEnd');
  assert.deepEqual(await pressed(), [], 'Dragging from a checked photo should clear the stroke');
  await identify(petie, 'Petie', 'Link Petie Mahan Clegg', false);
  assert.deepEqual(await read(), before, 'Cancel changed the wiki');
  await identify(petie, 'Petie', 'Link Petie Mahan Clegg', true);
  await reload();
  await verify(remaining);
  await visit('petie');
  await verify(petie, '#linked-photos');

  const name = 'Clover ' + Date.now();
  await visit('unidentified');
  await identify(remaining, name, 'Create', true);
  const after = await read();
  const added = Object.keys(after.family).filter(id => !Object.hasOwn(before.family, id));
  assert.deepEqual(added.map(id => after.family[id].name), [name]);
  const [slug] = added;
  assert.equal(after.family[slug].kind, 'animal');
  assert.deepEqual(after.uploads, before.uploads, 'Tagging must reuse the original photos');
  for (const file of files) assert.deepEqual(after.identifications[file], [petie.includes(file) ? 'petie' : slug]);
  await reload();
  await verify([]);
  await visit(after.paths[slug]);
  await verify(remaining, '#linked-photos');

  await visit('petie');
  await identify([petie[0], petie[2]], 'Human #3', 'Link Unidentified Human #3', true, true);
  await run(async ({wait}) => {
    await wait(() => document.querySelector('.gallery-result a'), 'Missing confirmation');
    document.querySelector('.gallery-toggle').click();
  });
  await verify(petie, '#linked-photos');
  const tagged = await read();
  assert.deepEqual(tagged.family.petie.identified, petie);
  assert.deepEqual(tagged.family.christopher.identified, [petie[0], petie[2]]);
  await visit('christopher');
  await verify(tagged.family.christopher.identified, '#linked-photos');

  // In an original album Tag activates selection in a single click. A drag
  // must never navigate to the full-size photograph or change the original.
  await tab('Emulation.setTouchEmulationEnabled', {enabled:false});
  await tab('Emulation.setDeviceMetricsOverride', {width:1366, height:920, deviceScaleFactor:1, mobile:false});
  await visit('ron');
  const original = await run(async ({wait,check}) => {
    await wait(() => document.querySelector('.gallery-tag'), 'Missing album Tag button');
    const edit = document.querySelector('[data-article]'), tag = document.querySelector('.gallery-tag');
    check(tag.offsetHeight >= 44 && tag.offsetHeight === edit.offsetHeight && tag.offsetWidth === edit.offsetWidth,
      'Accessible Tag and Edit should stay enlarged on a new page');
    const href = document.querySelector('#photograph a').href;
    tag.click();
    return href;
  });
  const [left,right] = await centers();
  await tab('Input.dispatchMouseEvent', {type:'mousePressed', ...left, button:'left', buttons:1, clickCount:1});
  await tab('Input.dispatchMouseEvent', {type:'mouseMoved', ...right, button:'left', buttons:1});
  await tab('Input.dispatchMouseEvent', {type:'mouseReleased', ...right, button:'left', buttons:0, clickCount:1});
  assert.equal((await pressed()).length, 2);
  await run(({check, original}) => {
    document.dispatchEvent(new Event('wiki-edit-start', {cancelable:true}));
    check(document.querySelector('#photograph a')?.href === original &&
      document.querySelector('#photograph a > .crop img') && !document.querySelector('figure .upload-select'),
      'Editing did not restore the original portrait and full-size links');
  }, {original});
});
console.log('Verified selection, cancellation, batch identification, article creation and full-size gallery links.');
