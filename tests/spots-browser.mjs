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
  const position = point => run(async ({find, point}) => {
    const image = await find('#spot-dialog .spot-image');
    await image.decode();
    image.scrollIntoView({block:'center'});
    const rect = image.getBoundingClientRect();
    return {x:rect.left + rect.width * point.x, y:rect.top + rect.height * point.y};
  }, {point});
  const touch = (type, point) => tab('Input.dispatchTouchEvent', {type, touchPoints:point ? [point] : []});
  const mouse = (type, point) => tab('Input.dispatchMouseEvent',
    {type, button:'left', buttons:type === 'mouseReleased' ? 0 : 1, clickCount:1, ...point});
  const openTag = () => run(async ({find, check}) => {
    const tag = await find('#photograph .spot-open');
    const edit = await find('button[data-article]');
    check(tag.textContent === 'Tag' && tag.offsetWidth === edit.offsetWidth && tag.offsetHeight === edit.offsetHeight,
      'Tag ' + tag.offsetWidth + '×' + tag.offsetHeight + ' should match Edit ' + edit.offsetWidth + '×' + edit.offsetHeight);
    tag.click();
  });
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
  await openTag();
  for (const [i, point] of points.entries()) {
    const tap = await position(point);
    if (i === 0) {
      // Drag backwards around the subject. The stored spot should be the center.
      await touch('touchStart', {x:tap.x+30,y:tap.y+25});
      await touch('touchMove', {x:tap.x-30,y:tap.y-25});
      await run(async ({find, check}) => {
        const box = (await find('.spot-box')).getBoundingClientRect();
        check(Math.abs(box.width-60)<2 && Math.abs(box.height-50)<2, 'Missing selection feedback');
      });
    } else await touch('touchStart', tap);
    await touch('touchEnd');
    await run(async ({all, wait, find, kind, count, check}) => {
      await wait(() => all('#spot-dialog .spot-pin').length === count, 'spot ' + count);
      check(document.activeElement === await find('#spot-dialog [role=combobox]'), 'Name box should be ready for typing');
      const type = await find('#spot-dialog select[aria-label="Subject type"]');
      type.value = kind;
      type.dispatchEvent(new Event('change', {bubbles:true}));
    }, {kind:point.kind,count:i+1});
  }
  // A cancelled phone gesture must return the pin to its original position.
  const source = await position(points[0]);
  await touch('touchStart', source);
  await touch('touchMove', {x:source.x+30, y:source.y+25});
  await touch('touchCancel');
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
  await openTag();
  await run(async ({button, find, all, check, stored}) => {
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
  await openTag();
  const link = await run(async ({find, all}) => {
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
  await openTag();
  await run(async ({find, all, check, stored}) => {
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
  }, {stored});
  // Drag the marker itself without first selecting it or tapping Move.
  const from = await position({x:1-stored[0].y, y:stored[0].x});
  const to = await position({x:.45,y:.35});
  await mouse('mousePressed', from);
  await mouse('mouseMoved', to);
  await mouse('mouseReleased', to);
  await run(async ({all, button}) => {
    all('.spot-pin')[2].click();
    await button('Remove');
  });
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
  // Petie's narrow portrait column must still hold a full-size button as
  // each sidebar returns, including just above the phone layout.
  for (const width of [641, 1201, 1280]) {
    await viewport(width, 900, false);
    await run(async ({find, all, check}) => {
      const edit = await find('button[data-article]');
      const tags = all('.personal-gallery .spot-open');
      check(tags.length >= 5, 'Missing photo controls');
      for (const tag of tags) {
        const rect = tag.getBoundingClientRect();
        const card = tag.closest('figure').getBoundingClientRect();
        check(rect.left >= card.left && rect.right <= card.right && rect.width === edit.offsetWidth &&
          rect.height === edit.offsetHeight, 'Tag must match Edit and fit inside its photo at ' + innerWidth);
      }
    });
  }
});
console.log('Verified drag selection, touch tagging, cancellation, rotation, direct pin movement, removal and linked articles.');
