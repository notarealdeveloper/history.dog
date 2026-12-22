// Run only against a disposable local wiki. This adds a JPEG and links it to Petie.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const origin = new URL('http://127.0.0.1:' + Number(process.argv[2] || 8080)).origin;
const read = async (path = '') => (await fetch(origin + '/api/wiki' + path, {redirect:'error'})).json();
assert.equal((await read('/petie')).auth, false, 'Use the anonymous local preview');
const before = await read();
const name = 'Unidentified Humans ' + Date.now();
const points = [{x:.18,y:.53,kind:'human'}, {x:.50,y:.25,kind:'dog'}, {x:.81,y:.68,kind:'animal'}];

async function exercise(action, data) {
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const all = selector => [...document.querySelectorAll(selector)].filter(el => el.checkVisibility());
  const wait = async (read, what) => {
    const start = performance.now();
    while (!read()) {
      check(performance.now() - start < 8000, 'Missing ' + what);
      await new Promise(requestAnimationFrame);
    }
    return read();
  };
  const find = selector => wait(() => all(selector)[0], selector);
  const button = async label => {
    (await wait(() => all('button:not(:disabled)').find(b => b.textContent.trim() === label), label)).click();
  };
  const output = await action({all, check, wait, find, button, ...data});
  check(document.documentElement.scrollWidth <= innerWidth, 'Page overflows viewport');
  const dialog = document.querySelector('#spot-dialog[open]');
  check(!dialog || dialog.scrollWidth <= dialog.clientWidth, 'Spots dialog overflows viewport');
  return output;
}

await withTab(async (tab, receive) => {
  await tab('Network.enable');
  await tab('Network.setBlockedURLs', {urls:['https://*', 'http://history.dog/*', 'http://*.history.dog/*']});
  const visit = path => Promise.all([receive('Page.loadEventFired'), tab('Page.navigate', {url:origin + path})]);
  const run = async (action, data = {}) => {
    const {result, exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + action + ',' + JSON.stringify(data) + ')',
      awaitPromise:true, returnByValue:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
    return result.value;
  };
  const viewport = async (width, height, mobile) => {
    await tab('Emulation.setDeviceMetricsOverride', {width, height, deviceScaleFactor:mobile ? 2 : 1, mobile});
    await tab('Emulation.setTouchEmulationEnabled', {enabled:mobile});
  };
  await viewport(320, 740, true);
  await visit('/wiki/unidentified');
  // A rectangular fixture reveals errors caused by measuring an outer container or a square thumbnail.
  const {file, subjects:[{path,slug}]} = await run(async ({name, check}) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'));
    const targets = [{name,kind:'human'}];
    const response = await fetch('/api/wiki/photos', {method:'POST', body:blob, redirect:'error',
      headers:{'X-Photo-Target':encodeURIComponent(JSON.stringify({targets}))}});
    const data = await response.json();
    check(response.ok, data.error);
    return data;
  }, {name});
  await visit('/wiki/' + path);
  await run(async ({find, check, all}) => {
    await find('#photograph img');
    check(!all('article figcaption:not([hidden])').length, 'New human pages should have no visible captions');
  });
  await run(({button}) => button('Tag spots'));
  for (const [i, point] of points.entries()) {
    const tap = await run(async ({find, point}) => {
      const image = await find('#spot-dialog .spot-image');
      await image.decode();
      image.scrollIntoView({block:'center'});
      const rect = image.getBoundingClientRect();
      return {x:rect.left + rect.width * point.x, y:rect.top + rect.height * point.y};
    }, {point});
    await tab('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[tap]});
    await tab('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    await run(async ({all, wait, find, kind, count}) => {
      await wait(() => all('#spot-dialog .spot-pin').length === count, 'spot ' + count);
      const type = await find('#spot-dialog select[aria-label="Subject type"]');
      type.value = kind;
      type.dispatchEvent(new Event('change', {bubbles:true}));
    }, {kind:point.kind,count:i+1});
  }
  const save = () => run(async ({button, wait}) => {
    await button('Save spots');
    await wait(() => !document.querySelector('#spot-dialog[open]'), 'completed save');
  });
  await save();
  const saved = await read();
  assert.deepEqual(saved.identifications[file], [slug], 'Anonymous spots should keep the shared page');
  assert.equal(Object.keys(saved.family).length, Object.keys(before.family).length + 1);
  const {points:stored} = saved.spots[file];
  assert.deepEqual(stored.map(p => p.kind), points.map(p => p.kind));
  for (const [i,p] of stored.entries()) {
    assert.ok(Math.abs(p.x - points[i].x) < .01 && Math.abs(p.y - points[i].y) < .01, 'Wrong tap location');
  }

  // A fresh desktop page must put the pins on the same parts of the photo.
  await viewport(1280, 900, false);
  const reload = () => Promise.all([receive('Page.loadEventFired'), tab('Page.reload', {ignoreCache:true})]);
  await reload();
  await run(async ({button, find, all, check, stored}) => {
    await button('Who’s who (3)');
    const image = await find('#spot-dialog .spot-image');
    await image.decode();
    const rect = image.getBoundingClientRect();
    const pins = all('#spot-dialog .spot-pin');
    check(pins.length === 3, 'Missing saved spots');
    for (const [i,pin] of pins.entries()) {
      const box = pin.getBoundingClientRect();
      check(Math.abs(box.left + box.width/2 - rect.left - stored[i].x * rect.width) < 2 &&
        Math.abs(box.top + box.height/2 - rect.top - stored[i].y * rect.height) < 2,
        'Marker drifted after resize');
    }
    await button('Edit spots');
    all('#spot-dialog .spot-pin')[1].click();
    const field = await find('#spot-dialog [aria-label="Name for this spot"]');
    field.value = 'Petie Mahan Clegg';
    field.dispatchEvent(new Event('input', {bubbles:true}));
    await button('Link Petie Mahan Clegg');
  }, {stored});
  await save();
  const linked = await read();
  assert.deepEqual(linked.spots[file].points.map(p => p.slug || p.kind), ['human','petie','animal']);
  assert.deepEqual(new Set(linked.identifications[file]), new Set([slug,'petie']));
  await reload();
  const link = await run(async ({button, find, all}) => {
    await button('Who’s who (3)');
    await find('#spot-dialog .spot-pin');
    all('#spot-dialog .spot-pin')[1].click();
    return (await find('#spot-dialog a[href*="petie"]')).href;
  });
  assert.equal(new URL(link).origin, origin);
  // Rotate the shared photo after placement, then move a marker on the
  // displayed portrait. Its stored position still refers to the original.
  await run(async ({check, file}) => {
    const url = '/api/wiki/unidentified';
    const {version} = await (await fetch(url)).json();
    const saved = await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({version, rotations:{[file]:90}})});
    check(saved.ok, 'Could not turn the photo');
  }, {file});
  await reload();
  await run(async ({button, find, all, check, stored}) => {
    await button('Who’s who (3)');
    const image = await find('#spot-dialog .spot-image');
    await image.decode();
    const rect = image.getBoundingClientRect();
    check(rect.height > rect.width, 'Viewer did not show the saved rotation');
    for (const [i,pin] of all('.spot-pin').entries()) {
      const box = pin.getBoundingClientRect();
      check(Math.abs(box.left + box.width/2 - rect.left - (1 - stored[i].y) * rect.width) < 2 &&
        Math.abs(box.top + box.height/2 - rect.top - stored[i].x * rect.height) < 2,
        'Marker drifted after rotation');
    }
    await button('Edit spots');
    all('.spot-pin')[0].click();
    await button('Move');
    const bounds = image.getBoundingClientRect();
    image.dispatchEvent(new MouseEvent('click', {clientX:bounds.left + .45 * bounds.width,
      clientY:bounds.top + .35 * bounds.height, bubbles:true}));
    all('.spot-pin')[2].click();
    await button('Remove');
  }, {stored});
  await save();
  const [moved, petie] = (await read()).spots[file].points;
  assert.ok(Math.abs(moved.x - .35) < .01 && Math.abs(moved.y - .55) < .01);
  assert.deepEqual(petie, linked.spots[file].points[1]);
  assert.equal((await read()).spots[file].points.length, 2);
  await visit(new URL(link).pathname);
  await run(async ({find, all, check, file}) => {
    const photo = 'article img[src*="/' + file + '"]';
    await find(photo);
    check(all(photo).length === 1, 'Photo should appear once on the identified dog’s page');
    check(document.querySelector('h1').textContent === 'Petie Mahan Clegg', 'Wrong linked page');
  }, {file});
});
console.log('Verified touch tagging, shared anonymous spots, responsive pin positions, rotation, moving, removal and linked articles.');
