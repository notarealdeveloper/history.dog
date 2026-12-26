// Run against a fresh local Wrangler database. This edits two biographies.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);
const read = async () => (await fetch(origin + '/api/wiki/ron', {redirect:'error'})).json();
const before = await read();
assert.equal(before.auth, false);
assert.equal(before.article.name, 'Unidentified Human #2', 'Use a fresh local wiki');

async function exercise(run, arg) {
  const $ = selector => document.querySelector(selector);
  const all = selector => [...document.querySelectorAll(selector)];
  const check = (ok, why) => {
    if (!ok) throw Error(location.pathname + ' at ' + innerWidth + 'px · ' + why);
  };
  const wait = async selector => {
    const start = performance.now();
    while (!$(selector)?.checkVisibility()) {
      check(performance.now() - start < 5000, 'Missing ' + selector);
      await new Promise(requestAnimationFrame);
    }
    return $(selector);
  };
  const fill = (field, value) => {
    field.value = value;
    field.dispatchEvent(new Event('input', {bubbles:true}));
  };
  const notice = expected => {
    const boxes = all('.biography-notice').filter(el => el.checkVisibility());
    check(boxes.length === (expected ? 1 : 0), 'Unexpected number of banners');
    if (expected) {
      const prefix = expected === true ? '' : expected + ' ';
      const name = $('h1').textContent;
      const invitation = 'If you know anything about ' + name + ', edit this page and add some stuff. ' +
        `If you're reading this in a physical book, and you're not sure what "edit this page" even means, then go to history.dog in a web browser and edit the page there.`;
      check(boxes[0].textContent.replace(/\s+/g, ' ').trim() === prefix + invitation, boxes[0].textContent);
    }
    check(!$('#article').innerText.includes('If anyone has any information'), 'Old request is still visible');
  };
  const fits = () => check(document.documentElement.scrollWidth <= document.documentElement.clientWidth, 'Horizontal overflow');
  check(location.origin === arg.origin, 'Expected local wiki');
  await wait('button[data-article]');
  await document.fonts.ready;
  await run({$, all, check, wait, fill, notice, fits}, arg.value);
  fits();
}

await withTab(async (tab, receive) => {
  const size = width => tab('Emulation.setDeviceMetricsOverride', {width,height:850,deviceScaleFactor:1,mobile:width < 640});
  const load = action => Promise.all([receive('Page.loadEventFired'), action()]);
  const visit = slug => load(() => tab('Page.navigate', {url:origin + '/wiki/' + slug}));
  const run = async (fn, value) => {
    const {exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + fn + ',' + JSON.stringify({origin,value}) + ')', awaitPromise:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  };
  await size(320);
  for (const [slug, type] of [['petie',null], ['caroline','animal'], ['dog-at-door',null], ['ron','human']]) {
    await visit(slug);
    await run(({notice}, type) => {
      notice(type && 'This page is about an unknown ' + type + '. If you know who this is, please use the Edit button to add their name.');
    }, type);
  }
  await load(() => run(async ({$, wait, check, fill, fits}) => {
    $('button[data-article]').click();
    const field = await wait('h1 [name=name]');
    check(!field.value && field.placeholder === 'Unidentified Human #2', 'Placeholder leaked into name');
    fill(field, 'Ron Test');
    fits();
    $('.inline-actions [type=submit]').click();
  }));
  await load(() => run(async ({$, all, wait, check, fill, notice, fits}) => {
    check($('h1').textContent === 'Ron Test', 'Name missing');
    notice(true);
    (await wait('.edit-life')).click();
    const date = await wait('[name=birth-date]');
    check(!$('[name=birth-time]'), 'Unexpected birth time field');
    for (const key of ['birth-date','birth-place','death-date','death-time','death-place']) {
      const field = $('[name=' + key + ']');
      check(field?.checkVisibility() && !field.required && !field.value, 'Expected optional ' + key);
    }
    check(!$('[name=caption], [name=role]'), 'Human caption field appeared in the editor');
    check($('.same-place').disabled, 'Cannot copy an empty birthplace');
    fill(date, 'April 1912');
    fill($('[name=birth-place]'), 'Worthing, Sussex');
    const copy = $('.same-place');
    check(copy?.checkVisibility() && !copy.disabled, 'Cannot copy the birthplace');
    copy.click();
    const death = $('[name=death-place]');
    check(!death.disabled && !death.readOnly && death.value === 'Worthing, Sussex', 'Death place should be an editable copy');
    fill(death, 'Worthing, England');
    check($('[name=birth-place]').value === 'Worthing, Sussex', 'Editing the copy changed the birthplace');
    all('button').find(button => button.textContent === 'Add fact').click();
    fill($('[name=fact-label]'), 'Publications');
    fill($('[name=fact-value]'), '[Study](https://example.org/issue(1)) with [[Human #1]].');
    fits();
    $('.inline-actions [type=submit]').click();
  }));

  const {version,article} = await read();
  assert.equal(version, before.version + 2);
  assert.deepEqual(article.facts, {Born:'April 1912',Birthplace:'Worthing, Sussex','Place of death':'Worthing, England',
    Publications:'[Study](https://example.org/issue(1)) with [[Human #1]].'});
  assert.equal(article.role, before.article.role);
  assert.deepEqual(article.captions, before.article.captions);
  for (const width of [320,390,1366]) {
    await size(width);
    await visit('ron');
    await run(async ({$, all, check, notice}, width) => {
      await window.refreshWiki();
      notice(null);
      const panel = $('.life-panel');
      const [paper, author] = panel.querySelectorAll('dd a');
      check(paper.textContent === 'Study' && paper.href === 'https://example.org/issue(1)', 'Publication link missing');
      check(author.href !== paper.href && author.textContent === 'Unidentified Human #1', 'Family reference missing');
      for (const word of ['Born','April 1912','Worthing, Sussex','Died','Worthing, England'])
        check(panel.innerText.includes(word), 'Missing ' + word);
      const photos = all('article img').filter(img => img.src.includes('/plates/'));
      check(photos.length === 4 && new Set(photos.map(img => img.src)).size === 4, 'Lost or duplicated a photograph');
      check(!all('article figcaption').some(el => el.checkVisibility()), 'Human captions must remain hidden');
      check(all('figure[data-group-photo]').length === 3 && !$('#photograph[data-group-photo]'), 'Expected all three group photos in the gallery');
      const portrait = $('#photograph img');
      await portrait.decode();
      check(portrait.alt.includes('Ron Test'), 'Portrait lost its description');
      const image = portrait.getBoundingClientRect(), facts = panel.getBoundingClientRect();
      check(width < 640 ? facts.top >= image.bottom - 1 : facts.left >= image.right - 1,
        'Expected facts below the portrait on phones and alongside it on desktop');
    }, width);
  }

  // The numbered horse starts with a species and a manuscript caption.
  // Neither should count toward the three contributions.
  await size(390);
  await visit('horse-by-fence');
  await load(() => run(async ({$, wait, fill, check, notice}) => {
    (await wait('.biography-notice button')).click();
    const name = await wait('h1 [name=name]');
    check(name === document.activeElement, 'Banner should focus the name');
    check(!$('[name=lead]').value && !$('[name=lead]').required, 'Stub introduction should be optional');
    notice(null);
    fill(name, 'Bramble');
    check(!$('[name=birth-time]'), 'Unexpected birth time field');
    fill($('[name=birth-date]'), '1995');
    fill($('[name=death-time]'), 'Noon');
    $('.inline-actions [type=submit]').click();
  }));
  await load(() => run(async ({$, wait, check, fill, notice}) => {
    notice(true);
    check($('.life-facts').innerText.includes('1995') && $('.life-facts').innerText.includes('Noon'), 'Birth date or death time missing');
    $('.edit-life').click();
    await wait('[name=birth-place]');
    check(document.activeElement === $('[name=birth-date]'), 'Details edit should focus Born');
    fill(await wait('[name=role]'), '[[Name]] at the old farmhouse.');
    $('.inline-actions [type=submit]').click();
  }));
  await run(({notice, $, check}) => {
    notice(null);
    check($('figcaption').innerText.includes('Bramble at the old farmhouse.'), 'Caption was lost');
  });
});
console.log('Verified identification banners, name and fact edits, birthplace copying and responsive fact panels.');
