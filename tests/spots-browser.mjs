// Run only against a disposable local wiki. This adds a JPEG and links it to Petie and Archie.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const origin = new URL('http://127.0.0.1:' + Number(process.argv[2] || 8080)).origin;
const read = async (path = '') => (await fetch(origin + '/api/wiki' + path, {redirect:'error'})).json();
assert.equal((await read('/petie')).auth, false, 'Use the anonymous local preview');
const before = await read();
const name = 'Martha Primrose';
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
  const editPhoto = () => run(async ({find, all, check, file}) => {
    const frame = 'figure[data-linked-photo="' + file + '"]';
    const edit = await find(frame + ' .spot-open');
    check(edit.textContent === 'Edit' && all(frame + ' .photo-names :is(button,a)').length === 1,
      'A single Edit action should open the photo editor');
    edit.click();
    await find('#spot-dialog .photo-caption');
    await find('#spot-dialog .photo-links [role=combobox]');
    await find('#spot-dialog .wiki-turns');
  }, {file});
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
  await editPhoto();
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
      check(document.activeElement === await find('#spot-dialog [aria-label="Name for this spot"]'), 'Spot name should be ready for typing');
      check(!!all('.spot-zoom').length === (count >= 2), 'Zoom should only appear for multiple spots');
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
    await button('Save changes');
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
  await editPhoto();
  const description = 'Photograph with <em>three subjects</em>';
  await run(async ({button, find, all, check, stored, description}) => {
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
    function fill(field, text) {
      field.value = text;
      field.dispatchEvent(new Event('input', {bubbles:true}));
    }
    fill(await find('#spot-dialog [aria-label="Name for this spot"]'), 'Petie Mahan Clegg');
    await button('Link Petie Mahan Clegg');
    fill(await find('.photo-links [role=combobox]'), 'Archie Hancock Mahan');
    await button('Link Archie Hancock Mahan');
    fill(await find('.photo-caption'), description);
    check(!performance.getEntriesByName(location.origin + '/api/wiki/identify').length,
      'Changing the draft should not publish anything');
  }, {stored, description});
  await save();
  await run(({check}) => {
    check(performance.getEntriesByName(location.origin + '/api/wiki/identify').length === 1,
      'Text, names and pins should be sent in the same save');
  });
  const linked = await read();
  assert.deepEqual(linked.spots[file].points.map(p => p.slug || p.kind), ['human','petie','animal']);
  assert.deepEqual(new Set(linked.identifications[file]), new Set([slug,'petie','archie']));
  assert.equal(linked.spots[file].caption, description);
  await reload();
  await editPhoto();
  const link = await run(async ({find, all, check, description, file}) => {
    check((await find('.photo-caption')).value === description && !all('article figcaption:not([hidden])').length,
      'A saved human description should remain editable without a visible caption');
    check(!all('#photograph img').length, 'A group should not serve as a portrait');
    check((await find('figure[data-linked-photo="' + file + '"] img')).alt.includes(description),
      'Description lost or interpreted as HTML');
    await find('.photo-links .identified a[href*="archie"]');
    await find('#spot-dialog .spot-pin');
    all('#spot-dialog .spot-pin')[1].click();
    return (await find('.spot-summary a[href*="petie"]')).href;
  }, {description, file});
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
  await editPhoto();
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
  // Fine-tune a rotated point in close-up. Only the image should scale.
  const fine = await run(async ({find, button, check}) => {
    const pin = await find('.spot-pin'), image = await find('.spot-image');
    const size = pin.getBoundingClientRect().width, width = image.getBoundingClientRect().width;
    await button('Zoom in on spot 1');
    const rect = image.getBoundingClientRect(), dot = pin.getBoundingClientRect();
    check(rect.width > width * 3 && Math.abs(dot.width - size) < 1, 'Zoom should separate the dots');
    const from = {x:dot.left + dot.width / 2, y:dot.top + dot.height / 2};
    return {from, to:{x:from.x + rect.width * .02, y:from.y + rect.height * .02}};
  });
  await mouse('mousePressed', fine.from);
  await mouse('mouseMoved', fine.to);
  await mouse('mouseReleased', fine.to);
  await run(async ({all, button}) => {
    await button('Show full photo');
    all('.spot-pin')[2].click();
    await button('Remove');
  });
  await save();
  const [moved, petie] = (await read()).spots[file].points;
  assert.ok(Math.abs(moved.x - .37) < .01 && Math.abs(moved.y - .53) < .01);
  assert.deepEqual(petie, linked.spots[file].points[1]);
  assert.equal((await read()).spots[file].points.length, 2);

  // A spot name can be kept independently of a page, then promoted later.
  const label = 'Violet Cedar';
  await viewport(320, 740, true);
  await reload();
  await editPhoto();
  await run(async ({find, all, button, check, label}) => {
    await button('Zoom in on spot 1');
    all('.spot-list button')[1].click();
    const stage = (await find('.spot-stage')).getBoundingClientRect();
    const dot = all('.spot-pin')[1].getBoundingClientRect();
    check(dot.left > stage.left && dot.right < stage.right && dot.top > stage.top && dot.bottom < stage.bottom,
      'Selecting a different spot should bring it into view');
    all('.spot-list button')[0].click();
    await button('Show full photo');
    check((await find('.spot-primary')).disabled, 'Zooming should leave no changes');
    const field = await find('#spot-dialog [aria-label="Name for this spot"]');
    const options = text => {
      field.value = text;
      field.dispatchEvent(new Event('input', {bubbles:true}));
      return all('.spot-fields [role=option]').map(item => item.textContent);
    };
    check(options('Archie Hancock Mahna')[0] === 'Link Archie Hancock Mahan',
      'A transposed name should suggest the existing page first');
    const exact = options('  ARCHIE   Hancock Mahan ');
    check(exact[0] === 'Link Archie Hancock Mahan' && exact.every(item => item.startsWith('Link ')),
      'Exact matches should only offer existing pages');
    options(label);
    await button('Use “' + label + '” on this spot');
    const choice = await find('.spot-page');
    check(choice.textContent.includes(label) && choice.scrollWidth <= choice.clientWidth,
      'Missing or overflowing page creation prompt');
    await button('Keep name only');
  }, {label});
  await save();
  const tagged = await read();
  assert.deepEqual(tagged.spots[file].points[0], {...moved, label});
  assert.deepEqual(tagged.identifications[file], linked.identifications[file]);
  assert.deepEqual(Object.keys(tagged.family), Object.keys(linked.family));
  await reload();
  await editPhoto();
  await run(async ({find, button, check, label}) => {
    check((await find('.spot-pin')).title === label, 'The saved name was lost');
    await button('Create page');
    await button('Keep name only');
    check((await find('.spot-primary')).disabled, 'Reversing creation should leave no changes');
    await button('Create page');
  }, {label});
  assert.deepEqual(await read(), tagged, 'Creating a page was published before Save changes');
  await save();
  const created = await read();
  const person = created.spots[file].points[0].slug;
  assert.equal(created.family[person].name, label);
  assert.equal(created.family[person].kind, 'human');
  assert.deepEqual(created.family[person].identified, [file]);
  assert.equal(Object.keys(created.family).length, Object.keys(linked.family).length + 1);
  await viewport(1280, 900, false);
  await visit(new URL(link).pathname);
  await run(async ({find, all, check, file}) => {
    const photo = 'article img[src*="/' + file + '"]';
    await find(photo);
    check(all(photo).length === 1, 'Photo should appear once on the identified dog’s page');
    check(document.querySelector('h1').textContent === 'Petie Mahan Clegg', 'Wrong linked page');
  }, {file});
  // Petie's narrow portrait column must still hold a full-size accessible
  // button as each sidebar returns, including just above the phone layout.
  await run(async ({find, check}) => {
    const edit = await find('.personal-gallery .spot-open');
    const before = edit.offsetWidth;
    (await find('#accessibility-toggle')).click();
    check(edit.offsetWidth > before && edit.offsetHeight >= 44, 'Accessibility should enlarge the photo Edit control');
  });
  for (const width of [641, 1201, 1280]) {
    await viewport(width, 900, false);
    await run(async ({find, all, check}) => {
      const edit = await find('button[data-article]');
      const photos = all('.personal-gallery figure');
      check(photos.length >= 5, 'Missing photos');
      for (const photo of photos) {
        const actions = photo.querySelectorAll('.photo-names :is(button,a)');
        check(actions.length === 1 && actions[0].textContent === 'Edit', 'Expected one Edit control per photo');
        const rect = actions[0].getBoundingClientRect(), card = photo.getBoundingClientRect();
        check(rect.left >= card.left && rect.right <= card.right && actions[0].offsetWidth === edit.offsetWidth &&
          actions[0].offsetHeight === edit.offsetHeight, 'Photo Edit must match article Edit and fit at ' + innerWidth);
      }
    });
  }
  // Keep the large controls usable in the editor, even on a narrow phone.
  await viewport(320, 740, true);
  const beforeCancel = await read();
  await run(async ({find, check, button}) => {
    (await find('.personal-gallery [data-photo] .spot-open')).click();
    const caption = await find('.photo-caption');
    const save = await find('.spot-primary');
    check(caption.value && save.offsetHeight >= 44 && parseFloat(getComputedStyle(save).fontSize) >= 18,
      'The editor should show the current caption and a large save button');
    for (const selector of ['.spot-body', '.photo-sheet', '.spot-tools', '.spot-bottom']) {
      const area = await find(selector);
      check(area.scrollWidth <= area.clientWidth, 'Accessible controls overflow ' + selector);
    }
    caption.value = 'Unpublished change';
    caption.dispatchEvent(new Event('input', {bubbles:true}));
    await button('Rotate right');
    const confirm = window.confirm;
    try {
      window.confirm = () => false;
      await button('Cancel');
      check(caption.checkVisibility() && caption.value === 'Unpublished change', 'Lost the unsaved caption');
      window.confirm = () => true;
      await button('Cancel');
      check(!caption.checkVisibility(), 'Discard should close the photo editor');
    } finally { window.confirm = confirm; }
  });
  assert.deepEqual(await read(), beforeCancel, 'Cancel published a caption or rotation');
});
console.log('Verified combined photo editing, touch tagging, rotation, name suggestions, name-only spots, delayed page creation and linked articles.');
