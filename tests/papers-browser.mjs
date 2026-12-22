// Only run against the disposable local preview. Each save appends a revision.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const port = Number(process.argv[2] || 8080);
const origin = new URL('http://127.0.0.1:' + port).origin;
const read = async () => (await fetch(origin + '/api/wiki/papers/story/call', {redirect:'error'})).json();
const original = await read();
assert.equal(original.auth, false);
const marker = 'Towel' + Date.now();
const caption = '<em data-edit-marker>' + marker + '</em>';
const ending = 'Another towel.\nOne more.';

async function exercise(fn, sample) {
  const $ = selector => document.querySelector(selector);
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const wait = async selector => {
    const start = performance.now();
    while (!$(selector)?.checkVisibility()) {
      check(performance.now() - start < 5000, 'Missing ' + selector);
      await new Promise(requestAnimationFrame);
    }
    return $(selector);
  };
  const fits = () => {
    for (const node of [document.documentElement, ...document.querySelectorAll('dialog[open], .wiki-body')])
      check(node.scrollWidth <= node.clientWidth, 'Phone overflow in ' + node.id);
    check(!$('[data-edit-marker]'), 'Passage became HTML');
  };
  await fn({$, check, wait, fits, ...sample});
  fits();
}

await withTab(async (tab, receive) => {
  await tab('Emulation.setDeviceMetricsOverride', {width:320, height:760, deviceScaleFactor:2, mobile:true});
  const load = action => Promise.all([receive('Page.loadEventFired'), action()]);
  const run = async fn => {
    const sample = {marker, caption, ending, version:original.version, first:original.article[0].text};
    const {exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + fn + ',' + JSON.stringify(sample) + ')', awaitPromise:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  };
  await load(() => tab('Page.navigate', {url:origin + '/#story/call'}));
  await load(() => run(async ({$, check, wait, fits, caption, ending, first}) => {
    (await wait('#inside [data-edit]')).click();
    const text = await wait('#inside .source [name=revision]');
    const fields = [...document.querySelectorAll('#inside [name=revision]')];
    check(!$('#wiki-dialog') && $('#info').open && !$('#inside select'), 'Edit should stay in the reader');
    check($('#inside .story-photo img') && $('#inside .prose textarea'), 'The spread should stay in place');
    const replace = (field, value) => {
      field.value = value;
      field.dispatchEvent(new Event('input', {bubbles:true}));
    };
    check(text.value === first, 'Wrong initial caption');
    replace(text, caption);
    const citation = fields.find(input => input.value.includes('By four o’clock'));
    check(citation, 'Missing Campbell’s passage');
    check(!citation.value.endsWith('1'), 'Footnote number must stay out of the editor');
    replace(citation, 'The crew shared a tin of soup.');
    replace(fields.at(-2), 'First.\n\nSecond.\nThird.');
    replace(fields.at(-1), ending);
    const confirm = window.confirm;
    window.confirm = () => false;
    try { $('#info').click(); } finally { window.confirm = confirm; }
    check($('#info').open && text.isConnected && text.value === caption, 'Lost draft on backdrop click');
    fits();
    $('.inline-actions button[type=submit]').click();
  }));
  await run(async ({$, check, wait, fits, caption, ending}) => {
    await wait('#inside [data-paper-history]');
    check($('#inside .source').textContent === caption, 'Missing caption');
    check([...document.querySelectorAll('.prose p')].at(-1).innerText === ending, 'Missing last passage');
    check($('#inside .footnote sup') && $('#inside sup.citation')?.parentElement.textContent ===
      'The crew shared a tin of soup.1', 'Edited soup passage lost its citation');
    fits();
  });
  // Compare the last and first text lines, including when the preceding passage wraps.
  for (const width of [1366, 396, 320]) {
    await tab('Emulation.setDeviceMetricsOverride', {width,height:800,deviceScaleFactor:1,mobile:width<500});
    await run(async ({check}) => {
      await document.fonts.ready;
      const passage = [...document.querySelectorAll('.prose p')].at(-2);
      const range = document.createRange();
      const top = (node, line = 0) => {
        range.selectNodeContents(node);
        return [...range.getClientRects()].at(line).top;
      };
      const first = top(passage.firstChild);
      const second = top(passage.querySelector('br + br').nextSibling);
      const third = top(passage.lastChild);
      const between = first - top(passage.previousElementSibling, -1);
      check(Math.abs(between - (second - first)) < .1, 'Paragraph gaps differ across passages');
      check(Math.abs(second - first - 2 * (third - second)) < .1, 'Single break changed');
    });
  }
  await load(() => run(async ({$, check, wait, fits, version, marker}) => {
    $('#inside [data-paper-history]').click();
    const previous = await wait('details[data-version="' + version + '"] summary');
    const current = $('#wiki-dialog details[open]');
    check(current.querySelector('del') && current.querySelector('ins').textContent.includes(marker), 'Missing diff');
    previous.click();
    fits();
    previous.parentElement.querySelector('button').click();
    $('#wiki-dialog button[type=submit]').click();
  }));
  await run(async ({$, check, wait, first}) => {
    await wait('#inside [data-edit]');
    check($('#inside .source').textContent === first, 'Restore did not update the reader');
  });

  // Exercise every editable manuscript passage at both phone and desktop
  // widths, including the footer shortcut and every Operation Retriever spread.
  for (const width of [320, 1366]) {
    await tab('Emulation.setDeviceMetricsOverride', {width,height:800,deviceScaleFactor:1,mobile:width<500});
    await run(async ({$, wait, check, fits}) => {
      const catalog = await (await fetch('/edit-catalog.json')).json();
      const reader = $('#info');
      reader.close();
      for (const [page, {fields}] of Object.entries(catalog)) {
        const [kind,id] = page.split('/');
        const hero = kind === 'hero';
        if (hero) {
          reader.close();
          select(items.findIndex(item => item.id === id), false);
        } else openPanel(kind,id);
        const root = $(hero ? '.intro' : '#info .sheet');
        const before = root.innerHTML;
        const button = page === 'hero/petie' ? $('#edit-hero') : root.querySelector('[data-edit]');
        check(button.dataset.edit === page, 'Wrong editor for ' + page);
        button.click();
        await wait('.inline-editor textarea');
        check(!$('#wiki-dialog') && reader.open !== hero, 'Unexpected dialog for ' + page);
        const inputs = [...root.querySelectorAll('textarea')];
        const values = new Map(fields.map(field => [field.label, field.text]));
        if (kind === 'about') {
          const {label,text} = fields.at(-1);
          const lines = text.split('\n');
          values.set('Quote credit', lines.pop());
          values.set(label, lines.join('\n'));
        }
        check(inputs.length === values.size, 'Wrong number of fields for ' + page);
        for (const input of inputs) {
          check(input.checkVisibility() && !input.disabled && !input.readOnly && input.getAttribute('aria-label'),
            'Hidden, disabled or unlabeled field in ' + page);
          check(input.scrollHeight <= input.clientHeight + 2, 'Passage did not fit in ' + page + ' ' + input.getAttribute('aria-label'));
          check(values.get(input.getAttribute('aria-label')) === input.value, 'Unexpected passage in ' + page);
        }
        if (hero) {
          const input = $('#summary textarea');
          input.focus();
          for (const key of ['ArrowRight','/'])
            input.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
          check(input.isConnected && !reader.open, 'Typing in the introduction activated a shortcut');
        }
        fits();
        $('.inline-actions button[type=button]').click();
        check(root.innerHTML === before, 'Cancel changed the original layout for ' + page);
      }
    });
  }
});

const restored = await read();
assert.equal(restored.version, original.version + 2);
assert.deepEqual(restored.article, original.article);
console.log('Verified desktop and mobile inline editing, every passage, history and restoration.');
