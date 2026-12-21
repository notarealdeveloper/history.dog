// Capture the public HTML with an isolated headless browser. Chrome's local
// debugging pipe needs no driver, npm packages or open network port.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {StringDecoder} from 'node:string_decoder';

const family = JSON.parse(readFileSync('book/family.json', 'utf8'));
const width = 760;
const scale = 2;
const output = 'build/wiki';
mkdirSync(output, {recursive:true});

function browser(profile) {
  const commands = process.env.CHROME ? [process.env.CHROME] : [
    'google-chrome', 'chromium', 'chromium-browser', 'google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const command of commands) {
    const chrome = spawn(command, ['--headless', '--remote-debugging-pipe',
      '--user-data-dir='+profile, '--disable-background-networking', '--no-first-run',
      '--hide-scrollbars', '--disable-gpu'], {stdio:['ignore','ignore','ignore','pipe','pipe']});
    chrome.on('error', () => {});
    if (chrome.pid) return chrome;
  }
  throw Error('Install Chrome or Chromium, or set CHROME to its executable path.');
}

// Chrome sends UTF-8 JSON messages separated by a null byte, including events.
function connection(chrome) {
  let id = 0, buffer = '';
  const decoder = new StringDecoder('utf8');
  const pending = new Map();
  chrome.stdio[4].on('data', chunk => {
    const messages = (buffer + decoder.write(chunk)).split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const reply = JSON.parse(message);
      const key = reply.id ?? reply.method;
      pending.get(key)?.(reply);
      pending.delete(key);
    }
  });
  chrome.on('exit', () => {
    for (const finish of pending.values()) finish({error:{message:'Chrome exited during capture'}});
  });
  const receive = key => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('No response from Chrome for '+key)), 20000);
    pending.set(key, reply => {
      clearTimeout(timeout);
      if (reply.error) reject(Error(reply.error.message));
      else resolve(reply.result);
    });
  });
  const send = (method, params={}, sessionId) => {
    const result = receive(++id);
    chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    return result;
  };
  return {send,receive};
}

// Run after the load event. Read the visible links, including those that
// wrap over several lines, in the same coordinates as the screenshot.
async function measure() {
  await document.fonts.ready;
  await Promise.all([...document.images].map(img => img.decode()));
  const links = [...document.links].filter(link => !link.closest('details:not([open])')).flatMap(link => [...link.getClientRects()].map(
    ({x,y,width,height}) => ({href:link.getAttribute('href'),x,y,width,height})));
  const references = [...document.querySelectorAll('.references a')].map(
    link => link.hash.replace(/^#(?:story\/)?/,''));
  return {references,title:document.querySelector('h1').textContent, text:document.body.innerText,
    width:document.documentElement.scrollWidth,height:document.documentElement.scrollHeight,links};
}

async function checkMobileNavigation() {
  await document.fonts.ready;
  const link = document.querySelector('header a[href="wiki/index.html"]');
  const {left,right,top,bottom} = link.getBoundingClientRect();
  if (link.textContent !== 'The Encyclopedia' || !link.checkVisibility() ||
      left < document.querySelector('.brand').getBoundingClientRect().right ||
      right > document.querySelector('.find').getBoundingClientRect().left ||
      top < 0 || bottom > innerHeight) throw Error('Check mobile encyclopedia link at '+innerWidth);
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
    const story = href.match(/^\.\.\/index\.html#(?:story\/)?([a-z-]+)$/)?.[1];
    const citation = href.match(/^#cite-(\d+)$/)?.[1];
    const dog = href.match(/^([a-z-]+)\.html$/)?.[1];
    let target;
    if (story && story !== 'find') target = 'paper:'+story;
    else if (citation) target = 'paper:'+page.references[Number(citation)-1];
    else if (dog === 'index') target = 'paper:encyclopedia';
    else if (dog && Object.hasOwn(family,dog)) target = 'dog:'+dog;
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

async function capture(chrome) {
  const {send,receive} = connection(chrome);
  const {targetId} = await send('Target.createTarget',{url:'about:blank'});
  const {sessionId} = await send('Target.attachToTarget',{targetId,flatten:true});
  const tab = (method,params) => send(method,params,sessionId);
  await tab('Page.enable');
  async function openPage(file) {
    const loaded = receive('Page.loadEventFired');
    await tab('Page.navigate',{url:pathToFileURL(file).href});
    await loaded;
  }
  // Lay out the comic at the original print's native pixel size.
  for (const id of JSON.parse(readFileSync('build/comic-layouts.json', 'utf8'))) {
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
  for (const [slug,dog] of Object.entries(family)) {
    await openPage('site/wiki/'+slug+'.html');
    const {result,exceptionDetails} = await tab('Runtime.evaluate',{
      expression:'('+measure.toString()+')()',awaitPromise:true,returnByValue:true});
    if (exceptionDetails) throw Error(slug+': '+exceptionDetails.exception.description);
    const page = result.value;
    if (page.title !== dog.name || page.width !== width) throw Error('Check title and width for '+slug);
    const {data} = await tab('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
      clip:{x:0,y:0,width,height:page.height,scale:1}});
    const file = join(output,slug);
    const png = Buffer.from(data,'base64');
    save(file+'.png',png);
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

const profile = mkdtempSync(join(tmpdir(),'history-dog-'));
try {
  const chrome = browser(profile);
  try { await capture(chrome); }
  finally {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const closed = once(chrome,'exit');
      chrome.kill();
      await closed;
    }
  }
} finally {
  rmSync(profile,{recursive:true,force:true,maxRetries:3});
}
