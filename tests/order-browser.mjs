// make archive && node tests/order-browser.mjs
// An isolated, temporary storefront. No real preview jobs, messages or payments.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream,statSync} from 'node:fs';
import {extname,resolve,sep} from 'node:path';
import {once} from 'node:events';
import {withTab} from '../book/browser.mjs';
import {configuration,publicCatalog} from '../orders/config.js';

const site=resolve('site');
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp',
  '.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff':'font/woff'};
const token='0'.repeat(64);
const path='/api/order/'+token;
const files={reading:path+'/reading.pdf',cover:path+'/cover.pdf'};
const toc=[{title:'Title',page:1},{title:'Contents',page:5}];
const catalog=publicCatalog({});
const order={token,config:configuration({}),number:'HD-TEST',status:'ready',pages:48,files,toc,printable:true};
let posts=[];
const server=createServer(async (req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname;
  const json=(body,code=200)=>res.writeHead(code,{'content-type':'application/json'}).end(JSON.stringify(body));
  if(route==='/api/order/catalog')return json(catalog);
  if(route===path)return json(order);
  if(req.method==='POST'){
    let data='';
    for await(const chunk of req)data+=chunk;
    const input=JSON.parse(data);
    posts.push({route,input});
    if(route==='/api/order/preview'){
      order.config=configuration(input);
      return json({...order,status:'queued',files:null,message:'Your edition is in line.'},202);
    }
    if(route===path+'/support')return json({ok:true});
    if(route===path+'/quote')return json({options:['Mail','Express'].map((name,i)=>({
      id:String(i),name,bookCents:2019,shippingCents:i?900:400,taxCents:150,totalCents:i?3069:2569,delivery:'January 8'}))});
    if(route===path+'/checkout')return json({error:'Stopped before Stripe.'},409);
    return json({error:'No fixture.'},404);
  }
  const name=route==='/order'?'/order.html':route.startsWith(path+'/page/')?'/plates/petie.webp':route;
  const file=resolve(site,'.'+name);
  if(!file.startsWith(site+sep) || !statSync(file,{throwIfNoEntry:false})?.isFile())return res.writeHead(404).end();
  res.setHeader('content-type',types[extname(file)] || 'application/octet-stream');
  createReadStream(file).pipe(res);
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
const checkPage=async (run,total)=>{
  const $=sel=>document.querySelector(sel);
  const check=(ok,reason)=>{if(!ok)throw Error(reason);};
  const wait=async sel=>{
    const start=performance.now();
    while(!$(sel)?.checkVisibility()){
      check(performance.now()-start<5000,'Missing '+sel+' '+document.body.innerText.slice(0,230));
      await new Promise(requestAnimationFrame);
    }
    return $(sel);
  };
  const fill=(sel,value)=>{
    const field=$(sel);
    field.value=value;
    field.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const fits=()=>{
    check(document.documentElement.scrollWidth<=innerWidth,'Page too wide');
    for(const dialog of document.querySelectorAll('dialog[open]'))
      check(dialog.scrollWidth<=dialog.clientWidth,'Dialog too wide');
    check(!$('[data-personal]'),'Personal text became HTML');
  };
  const click=sel=>$(sel).click();
  await run({$,click,check,wait,fill,fits,total});
  fits();
};

try {
  await withTab(async (tab,receive)=>{
    const visit=async suffix=>Promise.all([receive('Page.loadEventFired'),tab('Page.navigate',{url:origin+'/order'+suffix})]);
    const run=async test=>{
      const {exceptionDetails}=await tab('Runtime.evaluate',{
        expression:'('+checkPage+')('+test+','+catalog.subjects.length+')',awaitPromise:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception.description);
    };
    for(const width of [1366,390,320]){
      posts=[];
      Object.assign(catalog,{ordering:false,mode:'proof',generating:true});
      await tab('Emulation.setDeviceMetricsOverride',{width,height:820,deviceScaleFactor:1,mobile:width<500});
      await visit('?include=petie,yogi,helen');
      await run(async ({$,click,check,wait,fill,fits,total})=>{
        await wait('#customize');
        await document.fonts.ready;
        check($('#availability').textContent.includes('paused'),'Proof-only notice missing');
        check($('#count').textContent==='3','Shared selection did not load');
        click('#reset');
        check(Number($('#count').textContent)===total,'Reset did not restore all subjects');
        const full=Number($('#length').textContent);
        check($('#generate').getBoundingClientRect().bottom<=innerHeight,'Generate button off screen');
        click('[data-every=none]');
        check($('#generate').disabled,'Cannot submit an empty edition');
        click('[data-every=all]');
        click('#groups .group-actions button:last-child');
        check(Number($('#count').textContent)<total,'Group deselection failed');
        click('#groups .group-actions button:first-child');
        check(Number($('#count').textContent)===total,'Group reselection failed');
        fill('#name-search','yógi');
        check(document.querySelectorAll('.subject:not([hidden])').length===1,'Search failed');
        const link=$('.subject:not([hidden]) a');
        check(link.target==='_blank' && link.pathname==='/wiki/yogi','Link would replace choices');
        click('[data-subjects=none]');
        check(Number($('#count').textContent)===total-1,'Search changed hidden results');
        click('[data-subjects=all]');
        fill('#name-search','');
        click('input[name=encyclopedia]');
        check(Number($('#length').textContent)<full,'Disabling encyclopedia ignored');
        click('input[name=encyclopedia]');
        click('#covers label:last-child input');
        check($('#jacket').src===$('#covers label:last-child img').src,'Cover did not update');
        const privateText='<em data-personal>For Luna</em>';
        fill('input[name=subtitle]',privateText);
        fill('[name=dedication]',privateText);
        check($('#jacket-subtitle').textContent===privateText,'Subtitle altered');
        check(Number($('#length').textContent)===full+2,'Dedication did not update estimate');
        click('#show-contents');
        check($('#toc').innerText.includes('Dedication'),'Missing dedication in preliminary contents');
        fits();
        click('#toc [data-close]');
        click('#share');
        const url=new URL($('#link').value);
        check(url.searchParams.get('include').split(',').length===total && !url.href.includes('Luna'),'Unsafe link');
        fits();
        click('#share-link [data-close]');
        click('#generate');
        click('#generate');
        await wait('#working');
        click('#refresh');
        await wait('#reader');
        check($('#shipping').hidden && $('#payment').hidden,'Checkout opened during pause');
        check($('#pdf').download && $('#pdf').href.endsWith('reading.pdf'),'PDF link missing');
        click('#next');
        check($('#page').src.endsWith('/page/2'),'Page navigation failed');
        click('#zoom');
        check($('.canvas').classList.contains('zoomed'),'Zoom failed');
        fits();
        click('#wrap');
        check($('#page').src.endsWith('/page/cover'),'No cover');
        click('#reader summary');
        click('#reader li:last-child button');
        check($('#page').src.endsWith('/page/5'),'Contents navigation failed');
        click('#specifics summary');
        check($('#configuration').textContent.includes(privateText),'Receipt lost dedication');
        click('#help summary');
        fill('[name=message]','Private question');
        click('#support button');
        const confirmation=await wait('#help-result:not(:empty)');
        check(confirmation.textContent==='Your message reached the archive.','Support message failed');
        fits();
        click('#change');
        check($('[name=dedication]').value===privateText && !location.hash,'Back lost choices');
      });
      assert.deepEqual(posts.map(p=>p.route),['/api/order/preview',path+'/support']);
      assert.match(posts[0].input.requestId,/^[a-f0-9-]{36}$/);
      Object.assign(catalog,{ordering:true,mode:'sandbox'});
      await visit('?test=checkout#order='+token);
      await run(async ({$,click,check,wait,fill,fits})=>{
        await wait('#shipping');
        check($('#shipping-note').textContent.includes('Sandbox'),'No sandbox notice');
        const address={name:'Test Reader',email:'reader@example.test',phone_number:'2025550123',
          street1:'123 Example St',city:'Waxhaw',state_code:'NC',postcode:'28173'};
        for(const [key,value] of Object.entries(address))fill('#shipping [name='+key+']',value);
        click('#shipping button');
        await wait('#payment');
        check($('#amounts').textContent.includes('$25.69'),'Quote total');
        click('#payment [type=checkbox]');
        click('#rates label:last-child input');
        check(!$('#payment [type=checkbox]').checked,'Did not require fresh approval');
        check($('#amounts').textContent.includes('$30.69'),'Updated quote total');
        fits();
        click('#payment [type=checkbox]');
        click('#payment button');
        click('#payment button');
        await wait('#payment-error');
        check($('#payment-error').textContent.includes('Stopped before Stripe.'),'Error not shown');
        fill('#shipping [name=city]','Monroe');
        check($('#payment').hidden,'Stale checkout active');
      });
      assert.deepEqual(posts.slice(-2).map(p=>p.route),[path+'/quote',path+'/checkout']);
      assert.deepEqual(posts.at(-1).input,{option:'1',mode:'sandbox'});
      assert.equal(posts.at(-2).input.mode,'sandbox');
      assert.equal(posts.at(-2).input.address.country_code,'US');
      console.log('Order configuration, proof, help and mock checkout at '+width+'px passed');
    }
    catalog.generating=false;
    await visit('?test=closed');
    await run(async ({$,check,wait,fill})=>{
      await wait('#press');
      check($('#generate').hidden,'Preview offered while the press is offline');
      fill('input[name=subtitle]','Save these choices');
    });
    catalog.generating=true;
    await run(async ({$,click,wait,check})=>{
      click('#press');
      await wait('#generate');
      check($('input[name=subtitle]').value==='Save these choices','Lost changes while the press was offline');
    });
    order.status='checkout';
    await visit('?test=resume#order='+token);
    await run(async ({click,wait})=>{
      await wait('#resume');
      click('#resume');
      await wait('#payment-error');
    });
    assert.deepEqual(posts.at(-1).input,{mode:'sandbox'});
    order.mode='sandbox';
    catalog.mode='live';
    await visit('?test=closed-checkout#order='+token);
    await run(async ({$,check,wait})=>{
      await wait('#progress');
      check($('#resume').hidden,'Old sandbox order offers live checkout');
      check($('#progress').textContent.includes('test checkout has closed'),'Missing checkout notice');
    });
    Object.assign(order,{mode:'sandbox',status:'shipped',tracking:[{id:'TEST',url:'https://example.test/track'}],
      totalCents:3069,delivery:'January 8'});
    await visit('?test=sent#order='+token);
    await run(async ({$,check,wait})=>{
      await wait('#receipt a');
      check($('#receipt').textContent.includes('$30.69') && $('#receipt').textContent.includes('January 8'),'Receipt details');
      check($('#receipt').textContent.includes('No charge or shipment'),'Missing test order notice');
      check($('#receipt a').href==='https://example.test/track','Tracking link');
      check($('#shipping').hidden && $('#resume').hidden,'Paid orders cannot check out again');
      check($('#page').src.endsWith('/page/cover'),'Cover not shown');
    });
  });
}finally{server.close();}
