import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {withTab} from './browser.mjs';

// Capture only the reviewed print roster, in the same order as the press.
const {subjects} = JSON.parse(readFileSync('build/approved.json', 'utf8'));
const family = new Set(subjects.map(subject => subject.id));
const width = 760;
const scale = 2;
const output = 'build/wiki';
mkdirSync(output, {recursive:true});

// Run after the load event. Read the visible links, including those that
// wrap over several lines, in the same coordinates as the screenshot.
async function measure() {
  await document.fonts.ready;
  await Promise.all([...document.images].map(img => img.decode()));
  const links = [...document.links].filter(link => !link.closest('details:not([open])')).flatMap(link => [...link.getClientRects()].map(
    ({x,y,width,height}) => ({href:link.getAttribute('href'),x,y,width,height})));
  const references = [...document.querySelectorAll('.references a')].map(
    link => link.getAttribute('href'));
  // A custom edition supplies its own navigation after the approved article.
  const articleBottom = document.querySelector('.onward').getBoundingClientRect().top;
  const pastureCaption = document.querySelector('figure[data-photo="pasture-horses.webp"] figcaption')?.textContent;
  return {references,articleBottom,pastureCaption,title:document.querySelector('h1').textContent, text:document.body.innerText,
    width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,links};
}

async function checkMobileNavigation() {
  await document.fonts.ready;
  const link = document.querySelector('header a[href="wiki/index.html"]');
  const {left,right,top,bottom} = link.getBoundingClientRect();
  // The archive masthead wraps on phones. Check the actual rectangles,
  // including controls that move to the row above or below the link.
  const overlaps = [...document.querySelectorAll('header .brand, header .find')].some(button => {
    const box = button.getBoundingClientRect();
    return left < box.right && right > box.left && top < box.bottom && bottom > box.top;
  });
  if (link.textContent !== 'The Encyclopedia' || !link.checkVisibility() ||
      overlaps || left < 0 || right > innerWidth || top < 0 || bottom > innerHeight)
    throw Error('Check mobile encyclopedia link at '+innerWidth);
  if (!document.querySelector('footer [data-panel="about"]').checkVisibility())
    throw Error('Missing About in mobile footer');
}

// Exercise the same generation selector and reading links that visitors see.
async function checkGenerations() {
  const tiles = [...document.querySelectorAll('#film .tile')];
  const groups = [...document.querySelectorAll('#eras > li')];
  const papers = Object.entries(stories);
  const eras = [...new Set(papers.map(([,story]) => story.era).filter(Boolean))];
  if (groups.length !== eras.length || tiles.length !== eras.length) throw Error('Expected one thumbnail and one column per era');
  if (document.querySelector('#eras a[href="#album"]') || !document.querySelector('.album-link[href="#album"]')) throw Error('The album belongs before the eras');
  if (document.querySelector('#expand-photo') || document.querySelector('#eras a[href="#comics"]')) throw Error('Unexpected duplicate control');
  for (const [index,era] of eras.entries()) {
    const [id,story] = papers.find(([,paper]) => paper.era === era);
    const expected = story.snapshots?.map(photo=>'plates/'+photo.file) || ['plates/'+id+'.webp'];
    const tile = tiles[index], group = groups[index];
    tile.click();
    for (const frame of [tile, document.querySelector('#plate')]) {
      const photos = [...frame.querySelectorAll('img')];
      await Promise.all(photos.map(photo=>photo.decode()));
      if (photos.map(photo=>photo.getAttribute('src')).join() !== expected.join()) throw Error('Check photos for '+era);
    }
    if (group.querySelector('h3 a')?.textContent !== era || !tile.hasAttribute('aria-current')) throw Error('Check selected era '+era);
    for (const [key,paper] of papers) {
      if (paper.era !== era || key==='comics') continue;
      const hash = (paper.caption?'#story/':'#')+key;
      if (!group.querySelector('a[href="'+hash+'"]')) throw Error('Missing paper '+key+' in '+era);
    }
  }
}

function printLinks(page) {
  const result = [];
  for (const {href,x,y,width,height} of page.links) {
    const citation = href.match(/^#cite-(\d+)$/)?.[1];
    // A superscript and its entry in References open the same printed page.
    const source = citation ? page.references[Number(citation)-1] : href;
    const story = source.match(/^\.\.\/index\.html#(?:story\/)?([a-z-]+)$/)?.[1];
    const comic = source.match(/^\.\.\/comics\/([a-z0-9-]+)\.html$/)?.[1];
    const dog = href.match(/^([a-z-]+)\.html$/)?.[1];
    let target;
    if (story && story !== 'find') target = 'paper:'+story;
    else if (comic) target = 'comic:'+comic;
    else if (citation) throw Error('Missing print source: '+source);
    else if (dog === 'index') target = 'paper:encyclopedia';
    else if (dog && family.has(dog)) target = 'dog:'+dog;
    else if (dog) throw Error('Missing print article: '+dog);
    if (!target || !width || !height) continue;
    const rectangle = [x/page.width,y/page.height,width/page.width,height/page.height];
    result.push('\\ArticleLink'+rectangle.map(n => '{'+n.toFixed(6)+'}').join('')+'{'+target+'}');
  }
  return result.join('\n')+'\n';
}

function save(path, data) {
  try {
    if (readFileSync(path).equals(Buffer.from(data))) return;
  } catch (e) { if (e.code !== 'ENOENT') throw e; }
  writeFileSync(path, data);
}

async function capture(tab, receive) {
  async function openPage(file) {
    const loaded = receive('Page.loadEventFired');
    await tab('Page.navigate',{url:pathToFileURL(file).href});
    await loaded;
  }
  // Lay out the comic at the original print's native pixel size.
  // The deployed press uses the exact reviewed PNG already in the snapshot.
  const layouts=process.env.ARCHIVE_COMMITTED_COMICS==='1'?[]:JSON.parse(readFileSync('build/comic-layouts.json', 'utf8'));
  for (const id of layouts) {
    await tab('Emulation.setDeviceMetricsOverride',{width:640,height:480,deviceScaleFactor:1,mobile:false});
    await openPage('build/'+id+'.html');
    const {result,exceptionDetails} = await tab('Runtime.evaluate',{
      expression:`(async () => {
        await document.fonts.ready;
        for (const font of document.fonts) {
          if (font.status === 'error') throw Error('Unable to load comic font '+font.family);
        }
        await Promise.all([...document.images].map(img => img.decode()));
        return document.body.getBoundingClientRect().toJSON();
      })()`,awaitPromise:true,returnByValue:true});
    if (exceptionDetails) throw Error(id+': '+exceptionDetails.exception.description);
    const {width,height} = result.value;
    const {data} = await tab('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
      clip:{x:0,y:0,width,height:Math.ceil(height),scale:1}});
    save('site/comics/'+id+'.png',Buffer.from(data,'base64'));
    console.log(id+' · '+width+' × '+Math.ceil(height));
  }
  await tab('Emulation.setDeviceMetricsOverride',{width,height:640,deviceScaleFactor:scale,mobile:false});
  for (const {id:slug,name,pages = 1} of subjects) {
    if (pages > 1) {
      const stem = join(output, slug + '.leaves');
      await openPage(stem + '.html');
      const {result, exceptionDetails} = await tab('Runtime.evaluate', {
        expression:`(async () => {
          await document.fonts.ready;
          await Promise.all([...document.images].map(image => image.decode()));
          return [...document.querySelectorAll('.leaf')].map(leaf =>
            leaf.lastElementChild.getBoundingClientRect().bottom <= leaf.getBoundingClientRect().bottom - 4);
        })()`, awaitPromise:true, returnByValue:true});
      if (exceptionDetails || result.value.length !== pages || !result.value.every(Boolean))
        throw Error('Check the print leaves for ' + name);
      const {data} = await tab('Page.printToPDF', {preferCSSPageSize:true, printBackground:true,
        marginTop:0, marginBottom:0, marginLeft:0, marginRight:0});
      save(stem + '.pdf', Buffer.from(data, 'base64'));
      console.log(name + ' · ' + pages + ' typeset leaves');
      continue;
    }
    await openPage(join(output,slug+'.html'));
    const {result,exceptionDetails} = await tab('Runtime.evaluate',{
      expression:'('+measure.toString()+')()',awaitPromise:true,returnByValue:true});
    if (exceptionDetails) throw Error(slug+': '+exceptionDetails.exception.description);
    const page = result.value;
    if (page.title !== name || page.width !== width) throw Error('Check title and width for '+slug);
    const pastureTitle = 'Daniel Myles and Unidentified Horses';
    const checkedText = slug === 'dan' && page.pastureCaption === pastureTitle
      ? page.text.replace(pastureTitle, '') : page.text;
    if (/\b(?:unidentified|unnamed|unknown person)\b|\b\w+ #\d+\b|\[\[/i.test(checkedText))
      throw Error('Review unidentified print reference in '+slug);
    const {data} = await tab('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
      clip:{x:0,y:0,width,height:page.height,scale:1}});
    const file = join(output,slug);
    const png = Buffer.from(data,'base64');
    save(file+'.png',png);
    save(file+'.print.json',JSON.stringify({articleBottom:page.articleBottom/page.height}));
    save(file+'.tex',printLinks(page));
    save(file+'.txt',page.text);
    console.log(slug+' · '+width+' × '+page.height+' at '+scale+'×');
  }
  await openPage('site/index.html');
  const {exceptionDetails} = await tab('Runtime.evaluate',{
    expression:'('+checkGenerations.toString()+')()',awaitPromise:true});
  if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  for (const phone of [320,390]) {
    await tab('Emulation.setDeviceMetricsOverride',{width:phone,height:800,deviceScaleFactor:1,mobile:true});
    const {exceptionDetails} = await tab('Runtime.evaluate',{
      expression:'('+checkMobileNavigation.toString()+')()',awaitPromise:true});
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  }
  await tab('Emulation.setDeviceMetricsOverride',{width,height:640,deviceScaleFactor:scale,mobile:false});

  // Capture the same globe, including its terrier, on transparent paper.
  await openPage('site/wiki/index.html');
  await tab('Emulation.setDefaultBackgroundColorOverride',{color:{r:0,g:0,b:0,a:0}});
  const logo = await tab('Runtime.evaluate',{expression:`(async () => {
    const globe = document.querySelector('.wordmark img');
    document.body.replaceChildren(globe);
    document.body.style.cssText = 'margin:0;background:transparent';
    globe.style.cssText = 'display:block;width:100vw;height:100vw';
    await globe.decode();
  })()`,awaitPromise:true});
  if (logo.exceptionDetails) throw Error(logo.exceptionDetails.exception.description);
  const globe = await tab('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
    clip:{x:0,y:0,width,height:width,scale:1}});
  save(join(output,'globe.png'),Buffer.from(globe.data,'base64'));
}

await withTab(capture);
