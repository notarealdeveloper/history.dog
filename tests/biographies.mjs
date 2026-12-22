// node tests/biographies.mjs [--live] checks the published grids without editing the wiki.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const live=process.argv.includes('--live');
const url=live?'https://history.dog/':new URL('../site/index.html',import.meta.url).href;
async function inspect() {
  if (location.protocol==='https:' && !window.wikiReady)
    await new Promise(done=>document.addEventListener('wiki-ready',done,{once:true}));
  await document.fonts.ready;
  const dogs=document.querySelector('#encyclopedia');
  const people=dogs.nextElementSibling;
  const livestock=people.nextElementSibling;
  if (people.id!=='humancyclopedia' || livestock.nextElementSibling.id!=='comic-shelf' ||
      livestock.querySelector('h2').textContent!=='Live Stock Photos' ||
      people.querySelector('h2').textContent!=='The Humancyclopedia (Non-dogs)')
    throw Error('Check homepage section titles and order');
  const counts=[];
  for (const section of [dogs,people,livestock]) {
    const cards=Array.from(section.querySelectorAll('nav a'));
    const expected=Object.entries(encyclopedia).filter(([,subject])=>{
      if (subject.kind==='unidentified') return false;
      const dog=[undefined,'russell','dog'].includes(subject.kind) || subject.facts.Species==='Dog';
      if (section===dogs) return dog;
      return !dog && (subject.kind==='human')===(section===people);
    });
    if (expected.length!==cards.length) throw Error('Missing or duplicated card');
    expected.forEach(([key,subject],i)=>{
      const card=cards[i];
      const summary=section===people ? '' : subject.summary || (subject.kind?'':family[key].role);
      if (card.getAttribute('href')!=='wiki/'+wikiHref(key) ||
          card.querySelector('strong').textContent!==subject.name ||
          card.querySelector('small').textContent!==summary ||
          card.scrollWidth>card.clientWidth) throw Error('Check the link, text or width of '+key);
    });
    counts.push(cards.length);
  }
  if (document.documentElement.scrollWidth>innerWidth) throw Error('Page overflow');
  return counts;
}

await withTab(async (tab,receive)=>{
  for (const width of [1366,768,390,320]) {
    await tab('Emulation.setDeviceMetricsOverride',{width,height:900,mobile:width<680,deviceScaleFactor:1});
    await Promise.all([receive('Page.loadEventFired'),tab('Page.navigate',{url})]);
    const {result,exceptionDetails}=await tab('Runtime.evaluate',{
      expression:'('+inspect+')()',awaitPromise:true,returnByValue:true
    });
    assert.ok(!exceptionDetails,exceptionDetails?.exception?.description);
    const [dogs,people,other]=result.value;
    console.log(width+'px · '+dogs+' dogs · '+people+' people · '+other+' other animal links');
  }
});
