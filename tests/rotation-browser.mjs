// Run only on a disposable local wiki. Each viewport uploads one JPEG and saves two rotations.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const origin = new URL('http://127.0.0.1:' + Number(process.argv[2] || 8080)).origin;
const read = async slug => (await fetch(origin + '/api/wiki/' + slug, {redirect:'error'})).json();
assert.equal((await read('petie')).auth, false, 'Use the anonymous local preview');

async function exercise(action, data) {
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const wait = async selector => {
    const start = performance.now();
    while (!document.querySelector(selector)?.checkVisibility()) {
      check(performance.now() - start < 10000, 'Missing ' + selector);
      await new Promise(requestAnimationFrame);
    }
    return document.querySelector(selector);
  };
  const button = (root, text) => {
    const match = [...root.querySelectorAll('button')].find(item => item.textContent.trim() === text && item.checkVisibility());
    check(match && !match.disabled, 'Cannot click ' + text);
    match.click();
  };
  const result = await action({check, wait, button, ...data});
  check(document.documentElement.scrollWidth <= innerWidth, 'Page overflows viewport');
  return result;
}

await withTab(async (tab, receive) => {
  await tab('Network.enable');
  await tab('Network.setBlockedURLs', {urls:['https://*', 'http://history.dog/*', 'http://*.history.dog/*']});
  const load = action => Promise.all([receive('Page.loadEventFired'), action()]);
  const visit = path => load(() => tab('Page.navigate', {url:origin + '/wiki/' + path}));
  const run = async (action, data = {}) => {
    const {exceptionDetails, result} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + action + ',' + JSON.stringify(data) + ')', awaitPromise:true, returnByValue:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
    return result.value;
  };

  for (const mobile of [false, true]) {
    await tab('Emulation.setDeviceMetricsOverride', mobile
      ? {width:320, height:760, deviceScaleFactor:2, mobile}
      : {width:1280, height:900, deviceScaleFactor:1, mobile});
    await visit('unidentified');
    const jpeg = await run(async ({check}) => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const context = canvas.getContext('2d');
      context.fillStyle = 'red';
      context.fillRect(0, 0, 160, 180);
      context.fillStyle = 'blue';
      context.fillRect(160, 0, 160, 180);
      const body = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'));
      const response = await fetch('/api/wiki/photos', {method:'POST', redirect:'error', body,
        headers:{'X-Photo-Target':encodeURIComponent(JSON.stringify({slug:'petie'}))}});
      check(response.status === 201, 'Could not upload test photo');
      return (await response.json()).file;
    });

    for (const file of [jpeg, mobile ? 'dog-at-door.webp' : 'puppy-locket.webp']) {
      const named = file === jpeg;
      const slug = named ? 'petie' : 'unidentified';
      const figure = named ? 'figure[data-linked-photo="' + file + '"]' : 'figure[data-photo="' + file + '"]';
      await visit(named ? slug : slug + '?photo=' + file);
      const dimensions = () => run(async ({wait, check, figure}) => {
        const photo = await wait(figure + ' img');
        photo.loading = 'eager';
        await photo.decode();
        const link = photo.closest('a') || photo.closest('figure').querySelector('a.photo-full');
        check(link && new URL(link.href).origin === location.origin, 'Missing full-size photo link');
        const full = new Image();
        full.src = link.href;
        await full.decode();
        check(full.naturalWidth === photo.naturalWidth && full.naturalHeight === photo.naturalHeight,
          'The full-size photo and gallery disagree');
        return [photo.naturalWidth, photo.naturalHeight];
      }, {figure});
      const [width, height] = await dimensions();
      assert.notEqual(width, height);
      if (named) assert.deepEqual([width, height], [320, 180]);
      const initial = (await read(slug)).article.rotations?.[file] || 0;
      const right = named !== mobile;
      const angle = (initial + (right ? 90 : 270)) % 360;
      await run(async ({button, check, wait, named, figure, file, initial, right, angle}) => {
        if (named) (await wait('button[data-article]')).click();
        else {
          // Verify inline rotation doesn't discard a pending phone upload.
          const picker = await wait('#upload-photos .upload-add');
          const field = picker.parentNode.querySelector('input[type=file]');
          const queue = new DataTransfer();
          const canvas = document.createElement('canvas');
          const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'));
          queue.items.add(new File([blob], 'pending.jpg', {type:'image/jpeg'}));
          field.files = queue.files;
          field.dispatchEvent(new Event('change'));
          await wait('.upload-publish:not(:disabled)');
          button(await wait(figure), 'Edit');
        }
        const turns = await wait(named ? '#article.inline-editor .wiki-photo[data-file="' + file + '"] .wiki-turns'
                                      : '#spot-dialog .wiki-turns');
        const output = turns.querySelector('output');
        check(output.value === initial + '°', 'Wrong starting angle');
        button(turns, right ? 'Rotate right' : 'Rotate left');
        check(output.value === angle + '°', 'Wrong preview angle');
        const dialog = turns.closest('.inline-editor,dialog');
        check(dialog.scrollWidth <= dialog.clientWidth, 'Rotation controls overflow the dialog');
      }, {named, figure, file, initial, right, angle});
      const save = () => run(async ({wait}) => (await wait('#spot-dialog .spot-primary:enabled, .inline-actions [type=submit]')).click());
      if (named) await load(save);
      else {
        await save();
        await run(async ({wait, figure, angle, check}) => {
          await wait(figure + ' img[src$="?angle=' + angle + '"]');
          check(document.querySelector('.upload-preview'), 'Saving discarded a pending photo');
        }, {figure, angle});
      }
      assert.equal((await read(slug)).article.rotations?.[file] || 0, angle);
      assert.deepEqual(await dimensions(), [height, width], 'Saved image did not turn');
      await load(() => tab('Page.reload', {ignoreCache:true}));
      assert.deepEqual(await dimensions(), [height, width], 'Rotation did not survive reload');
    }
  }
});
console.log('Verified saved JPEG and WebP rotations, full-size links and reloads on desktop and phone.');
