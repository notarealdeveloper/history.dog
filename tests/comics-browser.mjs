// Run against a local wiki preview with node tests/comics-browser.mjs PORT.
import {withTab} from '../book/browser.mjs';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);
const citations = {
  petie:['safe-deposit', 'small-change'],
  charles:['safe-deposit'],
  mickey:['the-long-way'],
  piper:['the-long-way'],
  buddy:['fluff-dry'],
  whiskers:['fluff-dry'],
  yogi:['supper-time'],
  archie:['safe-deposit', 'small-change', 'the-long-way', 'supper-time', 'fluff-dry']
};

async function inspect(test, data) {
  const $ = selector => document.querySelector(selector);
  const check = (ok, reason) => {
    if (!ok) throw Error(location.pathname + location.hash + ' · ' + innerWidth + 'px · ' + reason);
  };
  if ($('.wiki-head') && !window.wikiReady)
    await new Promise(done => document.addEventListener('wiki-ready', done, {once:true}));
  await document.fonts.ready;
  return test({$, check, ...data});
}

function shelf({$, check}) {
  const pages = stories.comics.pages;
  const cards = [...document.querySelectorAll('.comic-grid a')];
  check(cards.length === pages.length && cards.length === 6, 'Incomplete shelf');
  check($('#comic-shelf a[href="#comics"]'), 'Missing Read all link');
  return pages.map(({id, title, alt}, i) => {
    const card = cards[i];
    check(card.getAttribute('href') === 'comics/' + id + '.html' && card.textContent.includes(title),
      'Wrong shelf link for ' + title);
    return {id, title, alt};
  });
}

async function strip({$, check, pages, i}) {
  const {id, title, alt} = pages[i];
  const path = '/comics/' + id;
  check(location.pathname.replace(/\.html$/, '') === path && $('h1')?.textContent.includes(title),
    'Expected ' + title);
  const canonical = 'https://history.dog' + path;
  check($('link[rel=canonical]')?.href === canonical, 'Wrong canonical URL');
  const image = $('main a[href="' + id + '.png"] > img');
  check(image?.src === location.origin + path + '.png' && image.alt === alt && image.naturalWidth,
    'Missing artwork, full size link or image description');
  for (const [rel, neighbor] of [['prev', pages[i-1]], ['next', pages[i+1]]]) {
    if (neighbor) check($('nav a[rel="' + rel + '"]')?.getAttribute('href') === neighbor.id + '.html',
      'Wrong ' + rel + ' strip');
  }
  check($('a[href="../index.html#comics"]'), 'Missing link to Archie Comics');
  const copy = $('#copy');
  check(copy?.checkVisibility() && copy.innerText.includes('Copy link'), 'Missing Copy link button');
  // Exercise both paths without reading or changing the system clipboard.
  let copied;
  Object.defineProperty(navigator, 'clipboard', {value:{async writeText(text) { copied = text; }}});
  copy.click();
  await Promise.resolve();
  check(copied === canonical && copy.textContent.includes('Copied'), 'Wrong copied link or missing confirmation');
  navigator.clipboard.writeText = () => { throw Error('Clipboard unavailable'); };
  copy.click();
  const field = $('input[readonly]');
  check(field?.checkVisibility() && field.value === canonical, 'Missing manual copy fallback');
  const summary = $('main details summary');
  check(summary?.innerText.includes('dialogue'), 'Missing dialogue');
  summary.click();
  const dialogue = summary.parentElement.querySelector('p');
  check(dialogue?.checkVisibility() && dialogue.innerText.trim(), 'Empty or hidden dialogue');
  check(document.documentElement.scrollWidth <= innerWidth, 'Page overflow with dialogue open');
}

function wiki({$, check, slug, pages, ids}) {
  const series = 'a[href="../index.html#comics"]';
  check($('.wiki-menu ' + series), 'Missing series in main menu');
  check(Boolean($('ol.references ' + series)) === (slug === 'archie'), 'Incorrect use of series citation');
  for (const id of ids) {
    const {title} = pages.find(page => page.id === id);
    const target = 'a[href="../comics/' + id + '.html"]';
    const reference = $('ol.references ' + target);
    check(reference?.textContent.includes(title), 'Wrong citation for ' + title);
    const anchor = reference.closest('li').id;
    check($('article sup a[href="#' + anchor + '"]'), 'Missing footnote for ' + title);
    if ($('article').textContent.includes(title))
      check($('article p ' + target)?.textContent.includes(title), 'Missing inline link for ' + title);
  }
}

await withTab(async (tab, receive) => {
  const load = action => Promise.all([receive('Page.loadEventFired'), action()]);
  const visit = path => load(() => tab('Page.navigate', {url:origin + path}));
  const run = async (test, data = {}) => {
    const {result, exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + inspect + ')(' + test + ',' + JSON.stringify(data) + ')', awaitPromise:true, returnByValue:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
    return result.value;
  };
  const click = selector => load(() => run(({$, selector}) => $(selector).click(), {selector}));
  for (const width of [320, 1366]) {
    await tab('Emulation.setDeviceMetricsOverride', {width, height:800, deviceScaleFactor:1, mobile:width < 640});
    await visit('/');
    const pages = await run(shelf);
    await click('.comic-grid a');
    for (let i = 0; i < pages.length; i++) {
      if (i) await click('nav a[rel=next]');
      await run(strip, {pages, i});
    }
    await click('a[href="../index.html#comics"]');
    await run(({$, check, pages}) => {
      check($('#info')?.open && document.querySelectorAll('#inside .comic-page').length === pages.length,
        'Read all did not open the complete series');
      for (const {id, title} of pages) {
        const heading = $('#inside .comic-page h3 a[href="comics/' + id + '.html"]');
        check(heading?.textContent.includes(title), 'Missing series heading link for ' + title);
      }
    }, {pages});
    // A bookmark changed on the open archive must navigate to the same standalone page.
    await load(() => run(() => { location.hash = '#comics/the-long-way'; }));
    await run(strip, {pages, i:pages.findIndex(page => page.id === 'the-long-way')});
    for (const [slug, ids] of Object.entries(citations)) {
      await visit('/wiki/' + slug);
      await run(wiki, {slug, ids, pages});
    }
    await click('ol.references a[href="../comics/fluff-dry.html"]');
    await run(strip, {pages, i:pages.findIndex(page => page.id === 'fluff-dry')});
    console.log(width + 'px · All six comic pages, series, legacy bookmark and eight wiki articles passed');
  }
});
