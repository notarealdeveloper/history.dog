// Check the local reader's controls without changing the public wiki or a revision.
import {withTab} from '../book/browser.mjs';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);
async function inspect(enabled, change) {
  const $ = selector => document.querySelector(selector);
  const check = (ok, why) => { if (!ok) throw Error(location.pathname + location.hash + ' · ' + innerWidth + 'px · ' + why); };
  const root = document.documentElement;
  const toggle = $('header #accessibility-toggle');
  const archive = $('#edit-hero');
  if ((archive || $('.wiki-head')) && !window.wikiReady)
    await new Promise(done => document.addEventListener('wiki-ready', done, {once:true}));
  if (archive) {
    const start = performance.now();
    while (!root.classList.contains('edits-open')) {
      check(performance.now() - start < 5000, 'Archive editor unavailable');
      await new Promise(requestAnimationFrame);
    }
  }
  await document.fonts.ready;
  check(toggle?.matches('button') && toggle.querySelector('svg') && toggle.getAttribute('aria-label') &&
    toggle.offsetHeight >= 44 && toggle.offsetWidth >= 44, 'Missing accessible masthead control');
  if (change) toggle.click();
  const reader = $('#info[open]');
  check(root.hasAttribute('data-accessible') === enabled &&
    toggle.getAttribute('aria-pressed') === String(enabled), 'Wrong preference or stale switch state');
  const bounds = toggle.getBoundingClientRect();
  check(bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom < 170,
    'Switch must be visible near the top');
  if ($('.wiki-head')) check($('.article-search input').offsetWidth >= 90, 'Switch squeezed out search');
  if (change) check(localStorage.getItem('history.dog.wiki.accessible') === String(enabled), 'Preference was not persisted');
  const controls = [...document.querySelectorAll('button[data-article],.section-edit,.edit-life,.spot-open,.gallery-tag,button[data-edit]')]
    .filter(button => button.checkVisibility());
  if ($('.personal-gallery')) check(controls.includes($('.section-edit')) && controls.includes($('.spot-open')),
    'Missing section or photo edit control');
  if (archive) check(controls.includes(archive) && controls.includes($('.intro [data-edit]')), 'Archive Edit missing');
  if (location.hash === '#story/call') {
    check(reader && controls.includes($('.d-top [data-edit]')) && controls.includes($('#inside [data-edit]')),
      'Missing reader edit controls');
    check(reader.scrollWidth <= reader.clientWidth, 'Reader overflow');
  }
  const text = reader ? $('#inside .prose p') : $('#summary, #article, .lead p');
  check(text && (!enabled || parseFloat(getComputedStyle(text).fontSize) >= 19), 'Missing or small reading text');
  const settled = button => button.getAnimations().map(effect => effect.finished);
  if (change) await Promise.all(controls.flatMap(settled));
  for (const button of controls) {
    const style = getComputedStyle(button);
    check(button.tabIndex >= 0 && (button.getAttribute('aria-label') || button.textContent.trim()),
      'Edit control needs a name and keyboard access');
    if (button.matches('[data-edit]')) {
      check(button.getAttribute('aria-label')?.startsWith('Edit') && button.title.startsWith('Edit'),
        'Missing pencil name or tooltip');
      if (enabled) check(style.opacity === '1' && button.innerText.includes('Edit'), 'Missing visible Edit label');
    }
    if (enabled) {
      check(button.offsetHeight >= 48 && parseFloat(style.fontSize) >= 20 &&
        style.backgroundColor !== 'rgba(0, 0, 0, 0)', 'Small button in accessibility mode');
    } else if (button.matches('[data-edit]')) {
      const pencil = getComputedStyle(button, '::before');
      check(button.offsetWidth >= 44 && button.offsetHeight >= 44, 'Small pencil tap target');
      check(style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.fontSize === '0px' &&
        parseFloat(style.opacity) > 0 && parseFloat(style.opacity) < .5 &&
        pencil.maskImage !== 'none' && parseFloat(pencil.width) > 0 && parseFloat(pencil.width) <= 18 &&
        parseFloat(pencil.width) < toggle.querySelector('svg').getBoundingClientRect().width,
        'Expected a small faded pencil on a transparent background');
    } else {
      check(button.offsetHeight < 44 && parseFloat(style.fontSize) <= 16 &&
        style.backgroundColor === 'rgba(0, 0, 0, 0)', 'Expected a compact link');
      if (button.matches('.section-edit,.spot-open'))
        check(getComputedStyle(button, '::before').content.includes('[') &&
          getComputedStyle(button, '::after').content.includes(']'), 'Missing wiki brackets');
    }
  }
  if (!enabled && archive && !reader) {
    const pencil = $('.intro [data-edit]');
    pencil.focus({preventScroll:true});
    await Promise.all(settled(pencil));
    check(document.activeElement === pencil && getComputedStyle(pencil).outlineStyle !== 'none' &&
      parseFloat(getComputedStyle(pencil).opacity) >= .5,
      'Missing visible keyboard focus on the pencil');
    pencil.blur();
    await Promise.all(settled(pencil));
  }
  check(root.scrollWidth <= innerWidth, 'Page overflow');
  if (enabled && $('.personal-gallery')) {
    root.style.fontSize = '200%';
    for (const button of document.querySelectorAll('.personal-gallery .spot-open')) {
      const control = button.getBoundingClientRect();
      const card = button.closest('figure').getBoundingClientRect();
      check(control.left >= card.left && control.right <= card.right, 'Enlarged controls exceed card width');
    }
    check(root.scrollWidth <= innerWidth, 'Page overflow with enlarged text');
    root.style.removeProperty('font-size');
  }
}

await withTab(async (tab, receive) => {
  const visit = path => Promise.all([receive('Page.loadEventFired'), tab('Page.navigate', {url:origin + path})]);
  const run = async (enabled, change = false) => {
    const {exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + inspect + ')(' + enabled + ',' + change + ')', awaitPromise:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  };
  for (const width of [320, 390, 641, 1366]) {
    await tab('Emulation.setDeviceMetricsOverride', {width,height:800,deviceScaleFactor:1,mobile:width < 640});
    await visit('/');
    await run(false);
    await run(true, true);
    await Promise.all([receive('Page.loadEventFired'), tab('Page.reload', {ignoreCache:true})]);
    await run(true);
    await visit('/wiki/petie');
    await run(true);
    await run(false, true);
    await run(true, true);
    for (const path of ['/#story/call', '/order', '/wiki/unidentified-human-1', '/wiki/unidentified', '/wiki/']) {
      await visit(path);
      await run(true);
    }
    await run(false, true);
    for (const path of ['/wiki/petie', '/#story/call', '/order', '/']) {
      await visit(path);
      await run(false);
    }
  }
});
console.log('Verified edit controls, enlarged text and persistence across the archive, reader, order form and wiki.');
