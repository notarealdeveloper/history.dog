// Run against a disposable local wiki; the test edits one new photograph.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';
import {jpeg} from './photo-fixture.mjs';
const origin = 'http://127.0.0.1:' + Number(process.argv[2] || 8080);
async function post(path, body, type, headers={}) {
  const response = await fetch(origin + '/api/wiki/' + path, {method:'POST', redirect:'error', body,
    headers:{Origin:origin, 'Content-Type':type, ...headers}});
  const result = await response.json();
  assert.ok(response.ok, result.error);
  return result;
}
const {file} = await post('photos', jpeg, 'image/jpeg', {
  'X-Photo-Target':encodeURIComponent(JSON.stringify({targets:[{slug:'buddy'},{slug:'yogi'}]}))
});
const caption = 'Yogi and Buddy rest on the sofa.';
await post('identify', JSON.stringify({file, version:0, points:[],
  edit:{text:{slug:'unidentified',from:'',to:caption}}}), 'application/json');
async function inspect({file, caption, change, group}) {
  const check = (ok, why) => { if (!ok) throw Error(location.pathname + ': ' + why); };
  const wait = async (test, message) => {
    const start = performance.now();
    while (!test()) {
      check(performance.now() - start < 10000, message);
      await new Promise(requestAnimationFrame);
    }
  };
  await wait(() => window.wikiReady, 'Wiki failed to load');
  const photo = () => document.querySelector('figure[data-group-photo="' + file + '"]');
  await wait(() => photo()?.querySelector('.spot-open'), 'Missing photo');
  const visible = () => photo().querySelector('figcaption').textContent;
  check(visible() === caption, 'Unexpected displayed caption: ' + visible());
  check(!photo().querySelector('.upload-select'), 'Opened in tagging mode');
  check(photo().querySelector('img').closest('a'), 'Photo should open full-size');
  if (group) {
    const tag = document.querySelector('.gallery-toggle');
    check(tag && tag.textContent === 'Tag', 'Missing opt-in Tag button');
    tag.click();
    check(photo().querySelector('.upload-select'), 'Tag did not enable selection');
    tag.click();
    check(!photo().querySelector('.upload-select') && photo().querySelector('img').closest('a'), 'Done failed to restore reading mode');
  }
  photo().querySelector('.spot-open').click();
  await wait(() => document.querySelector('#spot-dialog[open] .photo-caption'), 'Editor did not open');
  const field = document.querySelector('#spot-dialog .photo-caption');
  check(field.value === caption, 'Editor shows a different caption: ' + field.value);
  if (change === undefined) return;
  field.value = change;
  field.dispatchEvent(new Event('input', {bubbles:true}));
  const save = [...document.querySelectorAll('#spot-dialog button')].find(b => b.textContent === 'Save changes');
  check(!save.disabled, 'Caption could not be saved');
  save.click();
  await wait(() => !document.querySelector('#spot-dialog[open]'), 'Save did not finish');
  await wait(() => visible() === change, 'Updated caption not displayed');
}
await withTab(async (tab, receive) => {
  await tab('Network.enable');
  await tab('Network.setBlockedURLs', {urls:['https://*']});
  await tab('Emulation.setDeviceMetricsOverride', {width:390,height:840,deviceScaleFactor:1,mobile:true});
  async function visit(path, caption, change, group=false) {
    await Promise.all([receive('Page.loadEventFired'),tab('Page.navigate',{url:origin+'/wiki/'+path})]);
    const {exceptionDetails} = await tab('Runtime.evaluate',{expression:'('+inspect+')('+JSON.stringify({file,caption,change,group})+')',awaitPromise:true,returnByValue:true});
    if (exceptionDetails) throw Error(exceptionDetails.exception.description);
  }
  await visit('unidentified',caption,undefined,true);
  await visit('yogi',caption);
  await visit('buddy',caption,'The two dogs are resting.');
  await visit('unidentified','The two dogs are resting.',undefined,true);
  await visit('yogi','The two dogs are resting.', '');
  await visit('buddy','');
  await visit('unidentified','',undefined,true);
});
console.log('Verified one editable caption across group and both profiles, including clearing a caption, and opt-in tagging.');
