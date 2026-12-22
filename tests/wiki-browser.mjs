// Run against a disposable local Wrangler database. Saves and restores are permanent revisions.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const port = Number(process.argv[2] || 8080);
const origin = new URL('http://127.0.0.1:' + port).origin;
const read = async () => (await fetch(origin + '/api/wiki/petie', {redirect:'error'})).json();
const {article, version, auth} = await read();
assert.equal(auth, false, 'Use the anonymous local preview');
const word = 'Monocle' + Date.now();
const name = 'Petie <em data-ink>Jr.</em>';
const caption = 'A portrait in profile';
const summary = 'Collector of ' + word + 's';
const sample = {article, version, name, caption, word, summary};

// Run interactions in the page, waiting for each response instead of assuming network timing.
async function exercise(run, data) {
  const $ = selector => document.querySelector(selector);
  const check = (ok, why) => { if (!ok) throw Error(why); };
  const wait = async selector => {
    const start = performance.now();
    while (!$(selector)?.checkVisibility()) {
      check(performance.now() - start < 5000, 'Missing ' + selector);
      await new Promise(requestAnimationFrame);
    }
    return $(selector);
  };
  const button = text => {
    const target = [...document.querySelectorAll('button')].find(b => b.checkVisibility() && b.textContent.trim() === text);
    check(target && !target.disabled, 'Cannot click ' + text);
    target.click();
  };
  const fill = (field, text) => {
    field.value = text;
    field.dispatchEvent(new Event('input', {bubbles:true}));
  };
  const editPhoto = async (figure = '#photograph') => {
    const edit = await wait(figure + ' .spot-open');
    check(edit.textContent === 'Edit' && !edit.closest('figure').querySelector('.identify, .gallery-rotate, a[href*="?photo="]'),
      'Each photo should have a single Edit action');
    edit.click();
    return wait('#spot-dialog .photo-links [role=combobox]');
  };
  const savePhoto = async () => {
    (await wait('#spot-dialog .spot-primary:enabled')).click();
    await wait('body:not(:has(#spot-dialog[open]))');
  };
  const fits = () => {
    check(document.documentElement.scrollWidth <= screen.width, 'Page overflows phone');
    const dialog = $('dialog[open]');
    check(!dialog || dialog.scrollWidth <= dialog.clientWidth, 'Dialog overflows phone');
    check(!$('[data-ink]'), 'Article text became HTML');
  };
  await run({$, check, wait, button, fill, fits, editPhoto, savePhoto, ...data});
  fits();
}

await withTab(async (tab, receive) => {
  await tab('Emulation.setDeviceMetricsOverride', {width:320, height:760, deviceScaleFactor:2, mobile:true});
  const load = action => Promise.all([receive('Page.loadEventFired'), action()]);
  const visit = path => load(() => tab('Page.navigate', {url:origin + path}));
  const run = async fn => {
    const {exceptionDetails} = await tab('Runtime.evaluate', {
      expression:'(' + exercise + ')(' + fn + ',' + JSON.stringify(sample) + ')', awaitPromise:true
    });
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  };
  await visit('/wiki/petie');
  await run(async ({$, check, wait, button, fits}) => {
    (await wait('.section-edit')).click();
    const personal = await wait('[data-original="Personal Life"] textarea');
    check(document.activeElement === personal, 'Edit should open Personal Life');
    check(document.querySelectorAll('.wiki-photo img').length === 5, 'Photo previews missing');
    fits();
    button('Cancel');
  });
  await load(() => run(async ({$, check, wait, button, fill, fits, article, name, caption, word, summary}) => {
    (await wait('[data-article]')).click();
    const title = await wait('#article h1 [name=name]');
    check(!$('#wiki-dialog') && $('article [name=lead]') && $('.infobox [name=role]') &&
      $('.personal-gallery [name=caption]') && $('.article-tabs [type=submit]'), 'Edit should keep fields on the article');
    check(getComputedStyle(title).fontFamily === getComputedStyle($('h1')).fontFamily, 'Lost the original heading font');
    check(title.value === article.name && $('[name=lead]').value === article.lead, 'Editor did not load the current revision');
    check(!$('[name=alt]'), 'Unexpected separate description field');
    check($('[name=summary]').value === (article.summary || ''), 'Summary defaulted to a caption');
    fill(title, name);
    fill($('[name=role]'), caption);
    fill($('[name=summary]'), summary);
    fill($('[data-original="Personal Life"] textarea'), article.sections['Personal Life'] + '\n\nA family memory.');
    fill($('[name=caption]'), 'Petie at home.');
    fill($('[name=fact-value]'), 'Autumn');
    fill($('[name=lead]'), article.lead + '\n\nA second paragraph.');
    button('Add section');
    fill([...document.querySelectorAll('[name=heading]')].at(-1), 'Notes ' + word);
    fill([...document.querySelectorAll('[name=body]')].at(-1), 'A <em data-ink>signature</em>.');
    fits();
    button('Save');
  }));
  await run(async ({$, check, wait, name, caption, word}) => {
    await wait('.history');
    check($('h1').textContent === name && $('.infobox div').textContent === caption, 'Wrong name or caption');
    check($('.infobox img').alt === caption, 'Portrait description differs from caption');
    check($('.personal-gallery img').alt === 'Petie at home.', 'Gallery description differs from caption');
    check($('.infobox dd').textContent === 'Autumn', 'Fact missing');
    check($('article p + p').textContent.includes('A second paragraph.'), 'Paragraph missing');
    check($('article').textContent.includes('A family memory.'), 'Personal Life text missing');
    check($('.personal-gallery figcaption').textContent === 'Petie at home.', 'Photo caption missing');
    check($('article a[href="unidentified-human-1"]') && document.querySelectorAll('.personal-gallery img').length === 5,
      'Missing Helen link or photographs');
    check($('article h2:last-of-type').textContent.includes(word), 'Section missing');
    check($('article a[href="archie.html"]') && $('article a[href="#cite-1"]') && $('#cite-1 a'), 'Article links lost');
  });
  for (const path of ['/wiki/', '/#find']) {
    await visit(path);
    await run(async ({$, check, wait, fill, summary, name, caption}) => {
      const home = location.hash === '#find';
      const listing = home ? '.biographies' : '.directory';
      const entry = listing + ' a[href$="petie.html"]';
      await wait(entry);
      if (!window.wikiReady) await new Promise(resolve => document.addEventListener('wiki-ready', resolve, {once:true}));
      check($(entry).textContent.includes(name) && $(entry).textContent.includes(summary), 'Listing is stale');
      check(!$(entry).textContent.includes(caption) && $(entry + ' img').alt === caption, 'Caption leaked into the summary');
      check($(listing + ' a[href$="unidentified-human-2"]').textContent.trim() === 'Unidentified Human #2', 'Unwritten human summary is not blank');
      check(!$(listing + ' a[href$="unidentified-human-1"]')?.checkVisibility(), 'Group-only placeholder in listing');
      fill($(home ? '#query' : '.article-search input'), summary);
      const result = await wait((home ? '#results' : '.matches') + ' a[href$="petie.html"]');
      check(result.textContent.includes(name) && !result.textContent.includes(caption), 'Search result is stale');
    });
  }
  await visit('/wiki/petie');
  await load(() => run(async ({$, wait, check, button, fits, version, word}) => {
    (await wait('.history')).click();
    const earlier = await wait('details[data-version="' + version + '"] summary');
    const current = $('#wiki-dialog details[open]');
    check(current.textContent.includes(word) && current.querySelector('del') && current.querySelector('ins'), 'Missing diff');
    check(current.textContent.includes('Petie at home.'), 'Caption missing from history');
    check(Number.isFinite(Date.parse(current.querySelector('time').dateTime)), 'Missing revision date');
    earlier.click();
    fits();
    button('Restore');
    button('Restore revision');
  }));
  await run(async ({$, wait, check, article}) => {
    await wait('.history');
    check($('h1').textContent === article.name, 'Restored article not visible');
    check($('.personal-gallery img').alt === $('.personal-gallery figcaption').textContent, 'Description not restored');
    check($('.personal-gallery figcaption').textContent === Object.values(article.captions)[0], 'Caption not restored');
  });
  await visit('/wiki/helen');
  await run(async ({$, wait, check, fits}) => {
    (await wait('[data-article]')).click();
    await wait('[name=name]');
    check($('#article > p:first-child').textContent.includes('allied breeds and species'), 'Missing shared notice');
    check(!$('#photograph') && document.querySelectorAll('article figure[data-group-photo]').length === 2,
      'Only group photos should be present in this album');
    check(!$('article figcaption:not([hidden])') && $('article figure[data-group-photo="petie-helen.webp"] img').alt.includes('Petie'),
      'Human photos should keep image descriptions without visible captions');
    check(!$('#article textarea') && $('.wiki-turns button') && $('.snapshot-album .wiki-photo img'),
      'Human editor should keep names and rotations without captions');
    check(!$('[name=lead]') && !$('.wiki-section'), 'Human notice should be shared');
    check(getComputedStyle($('#article > p:first-child')).fontStyle==='italic', 'Human notice should be italic');
    check(location.pathname==='/wiki/unidentified-human-1', 'Old link did not resolve to the new name');
    fits();
  });

  // Check the outgoing draft without publishing extra revisions or consuming
  // the local upload test's remaining rate limit. Navigation drops the fixture.
  for (const suffix of ['', 'A. Reader']) {
    sample.suffix = suffix;
    await visit('/wiki/unidentified-human-2');
    await run(async ({$, wait, check, fill, button, suffix}) => {
      const edit = await wait('[data-article]');
      const revision = await (await fetch('/api/wiki/' + edit.dataset.article)).json();
      const label = 'Unidentified Human #2';
      revision.article.name = label + suffix;
      revision.article.summary = 'Old photograph';
      let saved;
      window.fetch = async (_, options) => {
        if (options.method !== 'POST') return Response.json(revision);
        saved = JSON.parse(options.body).article;
        return Response.json({error:'Draft captured'}, {status:400});
      };
      edit.click();
      const input = await wait('[name=name]');
      check(input.value === suffix, 'Only a real name should appear as editable text');
      check(!$('[name=summary]') && !$('[name=role]') && !$('[name=caption]'), 'Human caption fields still present');
      button('Rotate right');
      button('Save');
      await wait('.inline-actions [type=submit]:enabled');
      check(saved.name === revision.article.name && saved.summary === revision.article.summary &&
        saved.role === revision.article.role && JSON.stringify(saved.captions) === JSON.stringify(revision.article.captions),
        'Rotating a human photograph changed the stored name or descriptions');
      if (suffix) {
        fill(input, 'Another Reader');
        button('Save');
        await wait('.inline-actions [type=submit]:enabled');
        check(saved.name === 'Another Reader', 'Could not correct a name appended to its old label');
      }
    });
  }

  // Type directly into the focused field. A rename updates this album, other captions and old links.
  await visit('/wiki/unidentified-human-2');
  await run(async ({$, wait, check}) => {
    (await wait('[data-article]')).click();
    const input = await wait('[name=name]');
    input.focus();
    check(input.matches(':placeholder-shown') && input.placeholder === 'Unidentified Human #2' && !input.required,
      'Numbered sitter should have an empty Name field with a hint');
    check(getComputedStyle(input, '::placeholder').color !== getComputedStyle(input).color, 'Name hint needs a distinct color');
    check(!$('[name=role]'), 'Human caption editor should be absent');
    check($('.wiki-photo img').alt === 'Unidentified Human #2 on the couch.', 'Missing default name in preview');
  });
  await tab('Input.insertText', {text:'A. Reader'});
  await load(() => run(async ({$, check, button}) => {
    check($('[name=name]').value === 'A. Reader' && $('.wiki-photo img').alt === 'A. Reader on the couch.',
      'Typing should replace the hint and update the preview');
    button('Save');
  }));
  await run(async ({$, check, wait}) => {
    await wait('.history');
    check(location.pathname==='/wiki/a-reader' && $('h1').textContent==='A. Reader', 'URL must follow the new name');
    check($('#photograph img').alt==='A. Reader on the couch.' && !$('article figcaption:not([hidden])'),
      'The image description should follow a rename without showing a caption');
    $('[data-article]').click();
    const input = await wait('[name=name]');
    check(input.value === 'A. Reader' && input.required && !input.placeholder, 'A real name must stay editable after rename');
  });
  await visit('/wiki/unidentified-pig-1');
  await run(async ({$, check, wait}) => {
    await wait('.history');
    check($('figcaption a[href="a-reader"]')?.textContent==='A. Reader' &&
      $('figcaption a[href="a-reader"]').checkVisibility(), 'Animal caption reference to the renamed human is missing');
    check(!$('article').innerText.includes('[['), 'Published a raw caption token');
    $('[data-article]').click();
    const input = await wait('[name=name]');
    check(input.matches(':placeholder-shown') && input.placeholder === 'Unidentified Pig #1', 'Wrong numbered animal');
  });
  await visit('/wiki/unidentified-human-2');
  await run(async ({check,wait})=>{
    await wait('.history');
    check(location.pathname==='/wiki/a-reader', 'Old human URL stopped working');
  });

  // A conflicting save must preserve the actual in-page draft for copying.
  await visit('/wiki/petie');
  await run(async ({$, wait, check, fill, button}) => {
    (await wait('[data-article]')).click();
    const text = await wait('article [name=lead]');
    const before = text.value;
    fill(text, 'My unsubmitted revision');
    await window.refreshWiki();
    check(text.isConnected && text.value === 'My unsubmitted revision', 'Refresh replaced an unsaved edit');
    window.fetch = async () => Response.json({error:'Newer revision'}, {status:409});
    button('Save');
    await wait('.inline-actions [role=status] a');
    check(text.value === 'My unsubmitted revision' && $('.inline-actions [type=submit]').disabled,
      'Conflict lost the draft or permitted a stale save');
    window.confirm = () => true;
    button('Cancel');
    check(!$('.inline-editor') && $('article').innerText.includes(before.split(' ')[0]),
      'Cancel did not restore the reader');
  });

  // Exercise both actions in the same field, including real browser confirmations.
  const confirm = (accept, action) => Promise.all([
    receive('Page.javascriptDialogOpening').then(() => tab('Page.handleJavaScriptDialog', {accept})),
    run(action)
  ]);
  const pasture = '/wiki/unidentified?photo=pasture-horses.webp';
  const catalog = async () => (await fetch(origin + '/api/wiki', {redirect:'error'})).json();
  await visit('/wiki/unidentified');
  await run(async ({$, wait, check, fill, editPhoto, savePhoto}) => {
    const field = await editPhoto('figure[data-photo="puppy-locket.webp"]');
    check($('.snapshot-album [data-group-photo="pasture-horses.webp"]'), 'Partially identified group missing from the inbox');
    fill(await wait('.photo-caption'), 'A <b data-ink>puppy</b> in a locket. [Source](https://example.org/1).');
    fill(field, 'petie');
    (await wait('.photo-links [role=option]')).click();
    await wait('.photo-links .identified a[href="petie.html"]');
    await savePhoto();
  });
  await visit('/wiki/petie');
  await run(async ({$, wait, check})=>{
    const photo = await wait('article .personal-gallery [data-linked-photo="puppy-locket.webp"]');
    check(photo.querySelector('.photo-names .spot-open') && $('#section-personal-life'), 'No way to correct the linked photo');
    check(photo.querySelector('figcaption').textContent.includes('A <b data-ink>puppy</b> in a locket.'),
      'A shared caption should appear as plain text on the linked article');
    check(photo.querySelector('figcaption a[href="https://example.org/1"]')?.textContent === 'Source',
      'The linked article lost the caption link');
    check(document.querySelectorAll('article img[src$="puppy-locket.webp"]').length===1, 'Duplicate linked photo');
  });
  await visit('/wiki/unidentified');
  await run(async ({$,wait,check})=>{
    await wait('#upload-photos .upload-add');
    check(!$('.snapshot-album figure:not([data-group-photo])'), 'Assigned solo photo still in the upload queue');
  });
  await visit(pasture);
  await run(async ({wait, check, fill, fits, editPhoto, savePhoto}) => {
    const input = await editPhoto();
    const caption = 'See [here](https://example.org/watch?v=1&t=2) and [https://example.org/2 there].';
    fill(await wait('.photo-caption'), caption);
    check([...document.querySelectorAll('.snapshot-album figure')].every(photo => photo.querySelectorAll('.spot-open').length === 1),
      'Missing or repeated photo editor');
    fill(input, '  hOrSe  ');
    const choice = await wait('.photo-links [role=option]');
    check(choice.textContent === 'Link Unidentified Horse #1', 'Expected a suggestion for an existing article');
    fits();
    choice.click();
    await wait('.photo-links .identified a[href="unidentified-horse-1"]');
    await savePhoto();
    const label = await wait('.snapshot-album figcaption');
    check(label.querySelector('a[href="https://example.org/watch?v=1&t=2"]')?.textContent === 'here' &&
      label.querySelector('a[href="https://example.org/2"]')?.textContent === 'there' &&
      label.textContent.endsWith('See here and there.') && label.closest('figure').querySelector('img').alt === label.textContent,
      'The group caption should display both link labels and keep the URLs out of the image description');
  });
  const beforeCreate = await catalog();
  await run(async ({check, fill, wait, word, editPhoto}) => {
    fill(await editPhoto(), word);
    const choice = await wait('.photo-links [role=option]');
    check(choice.textContent.includes('Create') && choice.textContent.includes(word), 'Missing new page option');
    choice.click();
    await wait('.photo-links select');
  });
  await confirm(false, ({button}) => button('Save changes'));
  assert.deepEqual(await catalog(), beforeCreate, 'Cancel created an article or changed a link');
  await confirm(true, ({savePhoto}) => savePhoto());
  await run(async ({$, check, editPhoto, word, button}) => {
    await editPhoto();
    check($('.photo-links .identified').textContent.includes(word), 'New subject missing');
    button('Cancel');
  });
  await visit('/wiki/unidentified?photo=foal.webp');
  await run(async ({check, fill, wait, word, editPhoto, button}) => {
    const input = await editPhoto();
    fill(input, word.toLowerCase());
    const choice = await wait('.photo-links [role=option]');
    check(choice.textContent === 'Link ' + word, 'New subject not suggested under another photo');
    fill(input, '');
    button('Cancel');
  });
  await visit(pasture);
  await load(() => run(async ({wait, editPhoto}) => {
    await editPhoto();
    (await wait('.photo-links .identified a[href="unidentified-horse-1"]')).click();
  }));
  await run(async ({$,wait,check}) => {
    await wait('#linked-photos img[src$="pasture-horses.webp"]');
    check($('#section-personal-life').textContent==='Personal Life','Missing Personal Life for the linked horse');
  });
  await visit(pasture);
  await confirm(true, async ({wait, editPhoto, savePhoto}) => {
    await editPhoto();
    (await wait('.photo-links [aria-label="Unlink Unidentified Horse #1"]')).click();
    await savePhoto();
  });
  await load(() => run(async ({$, check, word, editPhoto}) => {
    await editPhoto();
    check(!$('.photo-links .identified a[href="unidentified-horse-1"]'), 'Unlink failed');
    const page = [...document.querySelectorAll('.photo-links .identified a')].find(a => a.textContent === word);
    check(page, 'Unlink removed the other subject');
    page.click();
  }));
  await run(async ({$, check, wait, word}) => {
    await wait('#linked-photos [data-group-photo="pasture-horses.webp"] img');
    check(!$('#photograph'), 'New profile should have a gallery without a group portrait');
    check($('h1').textContent === word && $('article').textContent.includes(word), 'Wrong new article');
    await wait('[data-article]');
  });
  await visit('/wiki/bucky');
  await run(async ({$, check, wait}) => {
    await wait('.history');
    check(!$('#linked-photos img[src$="pasture-horses.webp"]'), 'Unlinked photo still shown');
  });

  // Select three synthetic camera-roll images. No files from the tester's phone are read.
  const before = await catalog();
  sample.newName = 'Copper ' + word;
  await visit('/wiki/unidentified');
  await run(async ({$, check, wait, fill, newName, fits}) => {
    await wait('#upload-photos .upload-add');
    const input = $('#upload-photos input[type=file]');
    check(input.multiple && input.accept.includes('image/'), 'Missing multi-photo chooser');
    const files = new DataTransfer();
    for (const [color, height] of [['gold', 1200], ['green', 1800], ['blue', 2400]]) {
      const canvas = document.createElement('canvas');
      canvas.width = 2400;
      canvas.height = height;
      const context = canvas.getContext('2d');
      context.fillStyle = color;
      context.fillRect(0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve));
      files.items.add(new File([blob], color + '.png', {type:blob.type}));
    }
    input.files = files.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
    await wait('.upload-publish:not(:disabled)');
    const [existing, create, blank] = document.querySelectorAll('.upload-preview [role=combobox]');
    check(!blank.value, 'Unidentified upload needs a blank name option');
    fill(existing, 'Horse');
    const choice = await wait('.upload-preview [role=option]');
    check(choice.textContent === 'Link Unidentified Horse #1', 'Missing existing-page suggestion on upload');
    choice.click();
    fill(create, newName);
    fits();
  });
  const publish = async ({wait}) => (await wait('.upload-publish:not(:disabled)')).click();
  await confirm(false, publish);
  assert.deepEqual((await catalog()).uploads, before.uploads, 'Cancel must leave all photos private');
  await confirm(true, publish);
  await run(async ({check, wait}) => {
    await wait('#upload-photos:has(.upload-result):not(:has(.upload-preview))');
    const results = [...document.querySelectorAll('#upload-photos .upload-result')];
    check(results.length === 3, 'Missing upload results');
    check(results.every(row => row.querySelectorAll('button').length === 1 &&
      row.querySelector('button').textContent === 'Edit'), 'Expected one Edit action per published photo');
  });
  const after = await catalog();
  const files = after.uploads.filter(file => !before.uploads.includes(file));
  assert.equal(files.length, 3);
  const slug = Object.keys(after.family).find(key => after.family[key].name === sample.newName);
  assert.ok(slug, 'New page missing');
  sample.newSlug = slug;
  const fileFor = id => files.find(file => id ? after.identifications[file]?.includes(id) : !after.identifications[file]?.length);
  for (const [id, page, selector, ratio] of [
    [null, '/wiki/unidentified', 'figure[data-upload]', 1],
    ['bucky', '/wiki/bucky', '#linked-photos', 0.5],
    [slug, '/wiki/entry.html?id=' + slug, '#photograph', 0.75]
  ]) {
    const file = fileFor(id);
    assert.ok(file, 'Incorrect destination for ' + page);
    sample.photo = selector + ' img[src$="/' + file + '"]';
    sample.ratio = ratio;
    await visit(page);
    if (id === slug) await load(() => tab('Page.reload', {ignoreCache:true}));
    await run(async ({wait, check, photo, ratio}) => {
      const image = await wait(photo);
      image.loading = 'eager';
      await image.decode();
      check(image.naturalWidth <= 2048 && image.naturalHeight === image.naturalWidth * ratio,
        'Wrong photo, aspect ratio or image size on ' + location.href);
    });
  }
  await visit('/wiki/');
  await run(async ({wait, check, newName, newSlug}) => {
    const link = await wait('.directory a[data-new-page="' + newSlug + '"]');
    check(link.textContent.trim() === newName, 'An unwritten summary must not duplicate the new page caption');
  });
});
const restored = await read();
assert.deepEqual(restored.article, {...article, identified:['puppy-locket.webp']});
assert.ok(restored.version > version);
console.log('Verified mobile editing, summaries, search, history, restoration, identification and photo uploads.');
