// Adds two group photos to a fresh, disposable Wrangler wiki.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';
import {jpeg} from './photo-fixture.mjs';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);
const post = async (path, body, headers) => {
  const response = await fetch(origin + '/api/wiki/' + path, {
    method:'POST', redirect:'error', headers:{Origin:origin, ...headers}, body
  });
  const result = await response.json();
  assert.ok(response.ok, result.error);
  return result;
};
const targets = [{kind:'human', name:'Dana Test'}];
const {file, subjects:[{slug, path}]} = await post('photos', jpeg, {
  'Content-Type':'image/jpeg', 'X-Photo-Target':encodeURIComponent(JSON.stringify({targets}))
});
const pin = (version, dog) => post('identify', JSON.stringify({file, version, points:[
  {x:.25,y:.4,slug}, {x:.73,y:.54,...dog}
]}), {'Content-Type':'application/json'});
const initial = await pin(0, {kind:'dog'});

async function inspect({file, slug, mode}) {
  if (!window.wikiReady) await new Promise(done => document.addEventListener('wiki-ready', done, {once:true}));
  const check = (ok, message) => { if (!ok) throw Error(mode + ' at ' + location.pathname + ' · ' + message); };
  const group = '[data-group-photo="' + file + '"]';
  if (mode === 'editor') {
    const start = performance.now();
    while (!document.querySelector('#spot-dialog[open] .spot-pin')) {
      check(performance.now() - start < 8000, 'Group card did not open the editor');
      await new Promise(requestAnimationFrame);
    }
    check(document.querySelectorAll('#spot-dialog .spot-pin').length === 2, 'Missing dots');
    return;
  }
  await window.refreshWiki();
  if (mode === 'profile' || mode === 'solo') {
    const photos = document.querySelectorAll('article figure' + group);
    check(photos.length === 1 && !photos[0].id && photos[0].querySelector('.spot-open'),
      'Expected one editable gallery photo, no group portrait');
    check(!document.querySelector('#photograph img[src$="' + file + '"]'), 'Group was promoted');
    if (mode === 'solo') {
      const portrait = document.querySelector('#photograph img');
      check(portrait && !portrait.src.endsWith(file), 'No replacement portrait');
      document.querySelector('[data-article]').click();
      const start = performance.now();
      while (!document.querySelector('.inline-editor .wiki-photo#photograph img')) {
        check(performance.now() - start < 5000, 'Missing solo portrait while editing');
        await new Promise(requestAnimationFrame);
      }
      check(document.querySelector('#photograph img').src.split('?')[0] === portrait.src &&
        document.querySelector('figure' + group + ':not(#photograph)'), 'Wrong portrait or gallery while editing');
    }
  } else if (mode === 'queue' || mode === 'labels') {
    const photo = document.querySelector('figure' + group);
    check(photo?.querySelector('.spot-open'), 'Group missing from the photo archive');
    if (mode === 'labels') check(photo.innerText.includes('Max and Spike'), 'No names on label-only photo');
  } else {
    const lists = document.querySelectorAll(':is(.directory,.biographies) a' + group);
    check(lists.length === 0, 'Group photograph cluttered the subject directory');
    const profile = document.querySelector('a[data-wiki-key="' + slug + '"] strong');
    check(profile?.textContent === 'Dana Test' && profile.checkVisibility() && profile.closest('a').querySelector('img'),
      'A named group-only profile must have its own directory card and thumbnail');
    check(profile.closest('#human-biographies'), 'Profile belongs under its own subject kind');
    const galleryLink = [...document.querySelectorAll('a')].find(link =>
      link.textContent.includes('Browse group photographs and unidentified subjects'));
    check(galleryLink, 'Missing group gallery navigation');
    if (mode === 'open') {
      const input = document.querySelector('.article-search input');
      if (input) {
        input.value = 'Dana Test';
        input.dispatchEvent(new Event('input', {bubbles:true}));
        const result = document.querySelector('.matches a' + group);
        check(result, 'Photo missing from search');
        check(!new URL(result.href).searchParams.has('edit'), 'Search result opens in edit mode');
      }
      return new URL('/wiki/' + editPhotoURL(file, true), location.origin).href;
    }
  }
}

await withTab(async (tab, receive) => {
  const visit = async (url, mode, photo = file) => {
    await Promise.all([receive('Page.loadEventFired'),tab('Page.navigate', {url})]);
    const {result, exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + inspect + ')(' + JSON.stringify({file:photo, slug, mode}) + ')',
      awaitPromise:true, returnByValue:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
    return result.value;
  };
  const wiki = origin + '/wiki/';
  for (const width of [320, 1366]) {
    await tab('Emulation.setDeviceMetricsOverride', {width,height:860,deviceScaleFactor:1,mobile:width < 640});
    const link = await visit(wiki, 'open');
    assert.equal(await visit(origin + '/', 'open'), link);
    assert.equal(new URL(link).pathname, '/wiki/unidentified.html');
    await visit(link, 'editor');
    await visit(wiki + 'unidentified', 'queue');
    await visit(wiki + path, 'profile');
  }
  await pin(initial.version, {slug:'petie'});
  await visit(wiki, 'closed');
  await visit(origin + '/', 'closed');
  await visit(wiki + path, 'profile');
  await visit(wiki + 'petie', 'profile');
  const {file:labels} = await post('photos', jpeg, {
    'Content-Type':'image/jpeg', 'X-Photo-Target':encodeURIComponent(JSON.stringify({targets:[]}))
  });
  await post('identify', JSON.stringify({file:labels, version:0, points:[
    {x:.3,y:.5,kind:'dog',label:'Max'}, {x:.7,y:.5,kind:'dog',label:'Spike'}
  ]}), {'Content-Type':'application/json'});
  await visit(wiki, 'closed', labels);
  await visit(origin + '/', 'closed', labels);
  await visit(wiki + 'unidentified', 'labels', labels);
  await visit(wiki + 'unidentified?photo=' + labels + '&edit=group', 'editor', labels);
  await post('photos', jpeg, {
    'Content-Type':'image/jpeg', 'X-Photo-Target':encodeURIComponent(JSON.stringify({targets:[{slug}]}))
  });
  await visit(wiki + path, 'solo');
});
console.log('Verified group editor links, section placement, gallery-only photos and completed group browsing.');
