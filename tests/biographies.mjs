// node tests/biographies.mjs [--live] checks the published grids without editing the wiki.
import assert from 'node:assert/strict';
import {withTab} from '../book/browser.mjs';

const live=process.argv.includes('--live');
const url=live?'https://history.dog/':new URL('../site/index.html',import.meta.url).href;
async function inspect() {
  if (location.protocol==='https:' && !window.wikiReady)
    await new Promise(done=>document.addEventListener('wiki-ready',done,{once:true}));
  await document.fonts.ready;
  const animals=document.querySelector('#encyclopedia');
  const people=animals.nextElementSibling;
  if (people.id!=='humancyclopedia' || people.nextElementSibling.id!=='comic-shelf' ||
      people.querySelector('h2').textContent!=='The Humancyclopedia (Non-dogs)')
    throw Error('Check homepage section titles and order');
  const counts=[];
  for (const section of [animals,people]) {
    const cards=Array.from(section.querySelectorAll('nav a'));
    const expected=Object.entries(encyclopedia).filter(([,s])=>(s.kind==='human')===(section===people));
    if (expected.length!==cards.length) throw Error('Missing or duplicated card');
    expected.forEach(([key,subject],i)=>{
      const card=cards[i];
      const caption=['human','animal','unidentified'].includes(subject.kind)?'':subject.role;
      if (card.getAttribute('href')!=='wiki/'+wikiHref(key) ||
          card.querySelector('strong').textContent!==subject.name ||
          card.querySelector('small').textContent!==caption ||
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
    console.log(width+'px · '+result.value[0]+' animal links · '+result.value[1]+' people');
  }
});
