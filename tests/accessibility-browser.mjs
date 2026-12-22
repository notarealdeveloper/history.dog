// Check the local reader's controls without changing the public wiki or a revision.
import {withTab} from '../book/browser.mjs';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);
async function inspect(enabled, change) {
  const $ = selector => document.querySelector(selector);
  const check = (ok, why) => { if (!ok) throw Error(location.pathname + ' · ' + why); };
  const root = document.documentElement;
  const home = $('.mast');
  const toggle = $('.wiki-head #accessibility-toggle, .mast #accessibility-toggle');
  if (!window.wikiReady) await new Promise(done => document.addEventListener('wiki-ready', done, {once:true}));
  if (home) {
    // The papers use a separate request from the family index.
    const deadline = performance.now() + 5000;
    while (!root.classList.contains('edits-open') && performance.now() < deadline)
      await new Promise(requestAnimationFrame);
    check(toggle, 'Missing archive accessibility switch');
  }
  if (change) toggle.click();
  check(root.hasAttribute('data-accessible') === enabled, 'Wrong preference');
  if ($('.wiki-head') || home) {
    check(toggle?.matches('button') && toggle.querySelector('svg') && toggle.offsetHeight >= 44 &&
      toggle.getAttribute('aria-pressed') === String(enabled), 'Missing accessibility switch or stale state');
    const bounds = toggle.getBoundingClientRect();
    check(bounds.left >= 0 && bounds.right <= innerWidth && bounds.top >= 0 && bounds.bottom < 170,
      'Switch must be visible near the top');
    if (!home) check($('.article-search input').offsetWidth >= 90, 'Switch squeezed out search');
  }
  if (change) check(localStorage.getItem('history.dog.wiki.accessible') === String(enabled), 'Preference was not persisted');
  const controls = [...document.querySelectorAll('button[data-article],.section-edit,.spot-open,.gallery-tag,button[data-edit]')]
    .filter(button => button.checkVisibility());
  if ($('.personal-gallery')) check(controls.includes($('.section-edit')) && controls.includes($('.spot-open')),
    'Missing section or photo edit control');
  if (home) check(controls.includes($('.generation-heading [data-edit]')) && controls.includes($('#edit-hero')),
    'Missing introduction or footer edit control');
  if (home && change) await Promise.all(controls.flatMap(button => button.getAnimations().map(effect => effect.finished)));
  for (const button of controls) {
    const style = getComputedStyle(button);
    if (home) {
      check(button.getAttribute('aria-label')?.startsWith('Edit'), 'Missing pencil label');
      if (!enabled) {
        const icon = getComputedStyle(button, '::before');
        check(button.offsetWidth >= 36 && button.offsetHeight >= 36, 'Pencil tap target is too small');
        check(style.fontSize === '0px' && style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
          icon.maskImage !== 'none' && parseFloat(icon.width) > 0 && parseFloat(icon.width) <= 20 &&
          +style.opacity > 0 && +style.opacity < .5, 'Expected a small, faded pencil without text');
        continue;
      }
      check(style.opacity === '1' && button.innerText.includes('Edit'), 'Missing visible archive Edit label');
    }
    if (enabled) {
      check(button.offsetHeight >= 48 && parseFloat(style.fontSize) >= 20 &&
        style.backgroundColor !== 'rgba(0, 0, 0, 0)', 'Small button in accessibility mode');
    } else {
      check(button.offsetHeight < 44 && parseFloat(style.fontSize) <= 16 &&
        style.backgroundColor === 'rgba(0, 0, 0, 0)', 'Expected a compact link');
      if (button.matches('.section-edit,.spot-open'))
        check(getComputedStyle(button, '::before').content.includes('[') &&
          getComputedStyle(button, '::after').content.includes(']'), 'Missing wiki brackets');
    }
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
    await visit('/wiki/petie');
    await run(false);
    await run(true, true);
    await Promise.all([receive('Page.loadEventFired'), tab('Page.reload', {ignoreCache:true})]);
    await run(true);
    for (const path of ['/wiki/unidentified-human-1', '/wiki/unidentified', '/', '/wiki/']) {
      await visit(path);
      await run(true);
    }
    await run(false, true);
    await visit('/');
    await run(false);
    await run(true, true);
    await run(false, true);
  }
});
console.log('Verified archive pencils, compact wiki links, large edit controls and both accessibility switches.');
