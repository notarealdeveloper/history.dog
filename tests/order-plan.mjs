// Run make archive before this file to regenerate the same snapshot as the Worker.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {configuration,publicCatalog} from '../orders/config.js';
import {personal,plan,sections,sharedURL,startingChoices} from '../site/order-plan.js';

const stories=JSON.parse(readFileSync('site/stories.js','utf8').split('const stories = ')[1].trim().slice(0,-1));
const catalog=publicCatalog({});
const defaults=startingChoices(catalog);
const origin='https://history.dog';
const estimate=overrides=>plan({...defaults,...overrides},catalog,stories);

test('web and server defaults agree, including every approved entry',()=>{
  assert.deepEqual(defaults,configuration({}));
  assert.equal(estimate().product.sku, '0600X0900.FC.PRE.CW.080CW444.MXX');
  assert.deepEqual(estimate().toc.slice(-catalog.subjects.length).map(t=>t.title),catalog.subjects.map(s=>s.name));
  const short=new URL('/order?include=petie,yogi,helen',origin);
  assert.deepEqual(startingChoices(catalog,short.searchParams).encyclopedia,['petie','yogi','helen']);
});

test('every selection, binding and finish fits its preview and shares only public choices',()=>{
  for (const p of catalog.products) {
    for (let mask=0;mask<2**sections.length;mask++){
      const flags=Object.fromEntries(sections.map((key,i)=>[key,!!(mask & 2**i)]));
      const config={...defaults,...flags,binding:p.binding,color:p.color,finish:p.finish,quantity:3,
        encyclopedia:mask%2?[]:['petie'],cover:catalog.covers.at(-1).id};
      const input={...config,token:'private',email:'private'};
      for(const k of personal)input[k]='private';
      const link=new URL(sharedURL(input,origin));
      assert.ok(!link.href.includes('private'));
      assert.deepEqual(startingChoices(catalog,link.searchParams),config);
      const {pages,toc,cost}=estimate(config);
      assert.equal(pages%2,0);
      assert.equal(cost,Math.round(config.quantity*(p.baseCents+pages*p.pageCents)));
      assert.ok(toc.every(({page},i)=>page<=pages && page>(toc[i-1]?.page || 0)));
      assert.equal(estimate(input).pages,pages+2);
      assert.equal(estimate(input).toc.find(t=>t.title==='Dedication').page,3);
      assert.equal(estimate(input).toc.find(t=>t.title==='Contents').page,5);
    }
  }
});

test('a new category, an extra index leaf and unavailable formats need no storefront changes',()=>{
  const subjects=Array.from({length:13},(_,i)=>({id:'horse-'+i,name:'Horse '+i,category:'Horses'}));
  const catalogWithHorses={...catalog,subjects,products:catalog.products.slice(-1)};
  const state=startingChoices(catalogWithHorses,new URLSearchParams('sections=&finish=invalid&quantity=999'));
  assert.equal(state.finish,catalogWithHorses.products[0].finish);
  assert.equal(state.quantity,1);
  const {pages,toc}=plan(state,catalogWithHorses,stories);
  assert.equal(toc.find(t=>t.title===subjects[0].name).page,6);
  assert.equal(pages,18);
  assert.equal(plan({...state,encyclopedia:[]},catalogWithHorses,stories).pages,0);
});
