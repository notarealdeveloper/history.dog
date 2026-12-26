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
  const otherDogs=dogs.nextElementSibling;
  const supplement=otherDogs.nextElementSibling;
  if (supplement.querySelector('header h2')?.textContent!=='Supplementary Materials' ||
      supplement.querySelector('header p')?.textContent!=='Pictures without dogs')
    throw Error('Check supplementary heading and subtitle');
  const people=supplement.querySelector('#humancyclopedia');
  const livestock=people.nextElementSibling;
  const places=livestock.nextElementSibling;
  if (otherDogs.querySelector('h2').textContent!=='Dogs Outside the Russell Dynasty' ||
      people.id!=='humancyclopedia' || places.id!=='places' || supplement.nextElementSibling.id!=='comic-shelf' ||
      livestock.querySelector('h3').textContent!=='Live Stock Photos' ||
      people.querySelector('h3').textContent!=='The Humancyclopedia')
    throw Error('Check homepage section titles and order');
  const honor=dogs.querySelector('[data-wiki-key="buddy"] small + small');
  if (honor?.textContent!=='Honorary member of Russell Dynasty for valor in battle.')
    throw Error('Check Buddy’s honorary membership');
  const counts=[];
  for (const section of [dogs,otherDogs,people,livestock,places]) {
    const cards=Array.from(section.querySelectorAll('nav a:not([hidden], [data-group-photo], [data-single-photo])'));
    const expected=Object.entries(encyclopedia).filter(([key,subject])=>{
      if (subject.kind==='unidentified' || galleryOnly.has(key)) return false;
      if ((originalPhoto(subject) || !Object.hasOwn(family,key)) && !linkedPhoto(subject)) return false;
      const photoSection=photoSections[linkedPhoto(subject)];
      if (photoSection) return section===({core:dogs,otherDogs,humans:people,places,otherAnimals:livestock})[photoSection];
      if (subject.kind==='place') return section===places;
      if (subject.kind==='human') return section===people;
      if (['petie','charles','mickey','piper','whiskers','yogi','buddy','jack','archie'].includes(key) ||
          subject.kind==='russell') return section===dogs;
      if (subject.kind==='dog' || /^dog$/i.test(subject.facts.Species))
        return section===(/\bjack[ -]russell\b/i.test(subject.facts.Breed)?dogs:otherDogs);
      return section===livestock;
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
  const groups=[...document.querySelectorAll('.biographies a[data-group-photo]')];
  const expected=Object.keys(photoGroups);
  if (groups.length!==expected.length || expected.some(file=>!groups.some(link=>link.dataset.groupPhoto===file)))
    throw Error('Missing or duplicated group photo');
  for (const link of document.querySelectorAll('.biographies a[data-single-photo], .biographies a[data-group-photo]')) {
    const file=link.dataset.singlePhoto || link.dataset.groupPhoto;
    const expected=photoSections[file] || photoGroups[file]?.section;
    if (link.parentElement.id!==photoLists[expected]) throw Error('Wrong collection for '+file);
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
    const [dogs,otherDogs,people,other]=result.value;
    console.log(width+'px · '+dogs+' dynasty · '+otherDogs+' other dogs · '+people+' people · '+other+' other animal links');
  }
});
