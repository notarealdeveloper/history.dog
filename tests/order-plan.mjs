// Run make archive before this file to regenerate the same snapshot as the Worker.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {configuration,publicCatalog} from '../orders/config.js';
import {personal,plan,groups,selectedSubjects,sharedURL,startingChoices} from '../site/order-plan.js';

const stories=JSON.parse(readFileSync('site/stories.js','utf8').split('const stories = ')[1].trim().slice(0,-1));
const catalog=publicCatalog({});
const defaults=startingChoices(catalog);
const origin='https://history.dog';
const estimate=overrides=>plan({...defaults,...overrides},catalog,stories);

test('web and server defaults include the full approved roster',()=>{
  const {encyclopedia,...choices}=configuration({});
  assert.deepEqual(defaults,choices);
  const selected=catalog.subjects;
  assert.deepEqual(encyclopedia,selected.map(s=>s.id));
  assert.deepEqual(groups.map(key=>defaults[key]),[true,true,true,true]);
  for (const id of ['helen','ron','christopher','abbey','dan','wagon-rider','entry-cynthia-clegg',
                    'dog-at-door','oscar-clegg-wilkes','entry-simba-kottapalli','hanson','bucky','caroline','entry-luna-wilkes','entry-turducken','briarwood-farm'])
    assert.ok(encyclopedia.includes(id),id);
  assert.ok(!encyclopedia.includes('roxy-keller-wilkes'));
  const dogsAndHumans=configuration({otherAnimals:false}).encyclopedia;
  assert.ok(!dogsAndHumans.includes('bucky') && !dogsAndHumans.includes('caroline'));
  const simba = selected.find(s=>s.id==='entry-simba-kottapalli');
  assert.equal(simba.pages,4);
  const contents = estimate().toc;
  const position = contents.findIndex(s=>s.title===simba.name);
  assert.equal(contents[position+1].page - contents[position].page,simba.pages);
  assert.ok(catalog.subjects.every(s=>s.name && !/unidentified|unnamed|#\d/i.test(s.name)));
  assert.equal(estimate().product.sku, '0600X0900.FC.PRE.CW.080CW444.MXX');
  assert.deepEqual(estimate().toc.filter(t=>selected.some(s=>s.name===t.title)).map(t=>t.title),selected.map(s=>s.name));
  const short=new URL('/order?include=petie,yogi,helen',origin);
  assert.deepEqual(startingChoices(catalog,short.searchParams),defaults);
});

test('obsolete fields and share parameters cannot remove the manuscript or inject profiles',()=>{
  const stale={encyclopedia:['unidentified','helen','petie'],narrative:false,photographs:false,diaries:false,
    comics:false,core:false};
  assert.deepEqual(configuration(stale),configuration({}));
  assert.deepEqual(estimate(stale).toc,estimate().toc);
  const query=new URLSearchParams('omit=core,humans,otherAnimals,otherDogs,places&sections=&include=helen');
  const minimal=startingChoices(catalog,query);
  assert.deepEqual(configuration(minimal).encyclopedia,
    ['petie','charles','mickey','piper','whiskers','yogi','buddy','jack','archie']);
  const front=toc=>toc.slice(0,toc.findIndex(t=>t.title==='The Encyclopedia')+1);
  assert.deepEqual(front(estimate(minimal).toc),front(estimate().toc));
});

test('every selection, binding and finish fits its preview and shares only public choices',()=>{
  for (const p of catalog.products) {
    for (let mask=0;mask<2**groups.length;mask++){
      const flags=Object.fromEntries(groups.map((key,i)=>[key,!!(mask & 2**i)]));
      const config={...defaults,...flags,binding:p.binding,color:p.color,finish:p.finish,quantity:3,
        cover:catalog.covers.at(-1).id};
      const input={...config,token:'private',email:'private'};
      for(const k of personal)input[k]='private';
      const link=new URL(sharedURL(input,origin));
      assert.ok(!link.href.includes('private'));
      assert.deepEqual(startingChoices(catalog,link.searchParams),config);
      assert.ok(!link.searchParams.has('include') && !link.searchParams.has('sections'));
      const chosen=selectedSubjects(config,catalog);
      assert.deepEqual(configuration(config).encyclopedia,chosen.map(s=>s.id));
      assert.deepEqual(chosen,catalog.subjects.filter(s=>s.group==='core' || flags[s.group]));
      const {pages,toc,cost}=estimate(config);
      assert.deepEqual(toc.filter(t=>chosen.some(s=>s.name===t.title)).map(t=>t.title),chosen.map(s=>s.name));
      assert.equal(pages%2,0);
      assert.equal(cost,Math.round(config.quantity*(p.baseCents+pages*p.pageCents)));
      assert.ok(toc.every(({page},i)=>page<=pages && page>(toc[i-1]?.page || 0)));
      assert.equal(estimate(input).pages,pages+2);
      assert.equal(estimate(input).toc.find(t=>t.title==='Dedication').page,3);
      assert.equal(estimate(input).toc.find(t=>t.title==='Contents').page,5);
    }
  }
});

test('optional groups handle new subjects and a second index page',()=>{
  const core=catalog.subjects.filter(s=>s.group==='core');
  const subjects=[...core,...['humans','otherAnimals','otherDogs','otherDogs'].map((group,i)=>
    ({id:'new-'+i,name:'New '+i,group}))];
  const expanded={...catalog,subjects,products:catalog.products.slice(-1)};
  const state=startingChoices(expanded,new URLSearchParams('omit=&finish=invalid&quantity=999'));
  assert.equal(state.finish,expanded.products[0].finish);
  assert.equal(state.quantity,1);
  const {pages,toc}=plan(state,expanded,stories);
  const first=toc.find(t=>t.title===core[0].name);
  assert.equal(first.page,toc.find(t=>t.title==='The Encyclopedia').page+2);
  const smaller=plan({...state,otherDogs:false},expanded,stories);
  assert.ok(smaller.pages<pages);
  assert.equal(smaller.toc.find(t=>t.title===core[0].name).page,first.page-1);
  assert.deepEqual(smaller.toc.filter(t=>t.title.startsWith('New ')).map(t=>t.title),['New 0','New 1']);
});
