import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {Orders,orderRoute} from '../orders/worker.js';
import {configuration,mode,snapshot} from '../orders/config.js';
import {files} from '../orders/files.js';
import {Fulfillment} from '../orders/fulfill.js';

const host='https://history.dog';
const sample={ORDER_ADMIN:'editor',ORDER_BUILDER:'proof',ORDER_MODE:'sandbox'};
const sandbox={...sample,STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',
  LULU_CLIENT_KEY:'client',LULU_CLIENT_SECRET:'secret',LULU_CONTACT_EMAIL:'editor@example.com'};

function shop(env={...sample,PRESS:{}}) {
  const db=new DatabaseSync(':memory:');
  let alarm=null;
  const sql={databaseSize:0,exec: (q,...args)=>db.prepare(q).all(...args.map(x=>x instanceof ArrayBuffer?new Uint8Array(x):x))};
  const orders=new Orders({storage:{sql,getAlarm:()=>alarm,setAlarm:v=>alarm=v}},env);
  env.ORDERS={getByName:()=>orders};
  const call=(path,data,extra={})=>orderRoute(new Request(host+'/api/order/'+path,{
    headers:{Origin:host,'Content-Type':'application/json',...extra},
    method:data?'POST':'GET',body:data?JSON.stringify(data):undefined
  }),env);
  return {orders,call};
}

test('a request freezes its approved selection, has a private receipt and survives a retry',async()=>{
  const {orders,call}=shop();
  const body={humans:false,otherAnimals:false,otherDogs:false,places:false,requestId:crypto.randomUUID(),dedication:'<p>family</p>'};
  const receipt=await (await call('preview',body)).json();
  assert.deepEqual(receipt.config.encyclopedia,['petie','charles','mickey','piper','whiskers','yogi','buddy','jack','archie']);
  assert.equal(receipt.config.revision,snapshot.revision);
  assert.match(receipt.token,/^[a-f0-9]{64}$/);
  assert.equal((await (await call('preview',body)).json()).token,receipt.token);
  assert.equal((await call('preview',{...body,dedication:'changed'})).status,409);
  assert.notEqual((await (await call('preview',{...body,requestId:crypto.randomUUID()})).json()).token,receipt.token);
  assert.equal((await call('preview',{revision:'stale'})).status,409);
  for (const body of [{humans:'false'},{otherDogs:null},{otherAnimals:0},{places:0}])
    assert.equal((await call('preview',body)).status,400);
  assert.equal((await call('preview',body,{Origin:'https://example.com'})).status,403);
  assert.equal((await call(receipt.number)).status,404);
  assert.equal((await call('admin/orders')).status,403);
  assert.equal((await call('runner/sample',{})).status,403);
  assert.equal((await call(receipt.token+'/checkout',{})).status,503);
  const admin=await call('admin/orders',null,{Authorization:'Bearer editor'});
  assert.equal((await admin.text()).includes('family</p>'),false);
  assert.equal(orders.claim('wrong'),null);
  assert.equal(orders.rows().length,2);
  assert.throws(()=>configuration({quantity:26}));
  assert.equal(mode({ORDER_MODE:'live'}),'proof');
});

test('editor proof only when offline, expiring links, page offsets, PDF ranges and cleanup',async()=>{
  const {orders,call}=shop({...sample});
  assert.equal((await call('preview',{})).status,503);
  const auth={Authorization:'Bearer proof'};
  const {job,token}=await (await call('runner/sample',{},auth)).json();
  const bytes=new Uint8Array(1048581).fill(17);
  bytes.set([7,8,9],1048575);
  for(const name of files) {
    const res=await orders.fetch(new Request(host+'/api/order/runner/upload/'+job.id+'/'+name,{
      method:'PUT',body:bytes,headers:{...auth,'Content-Length':String(bytes.length),'X-Build-Lease':job.lease}
    }));
    assert.equal(res.status,200);
  }
  const manifest={pages:32,printable:true,toc:[{title:'Contents',page:1}],issues:[],cover:{width:811,height:600},
    images:{cover:[1048575,3],32:[0,11]}};
  const path='runner/complete/'+job.id;
  assert.equal((await call(path,manifest,auth)).status,409);
  assert.equal((await call(path,manifest,{...auth,'X-Build-Lease':job.lease})).status,200);
  assert.equal((await call(path,manifest,{...auth,'X-Build-Lease':job.lease})).status,409);
  assert.equal((await (await call(token)).json()).status,'ready');
  const range=await call(token+'/reading.pdf',null,{Range:'bytes=1048575-1048577'});
  assert.equal(range.status,206);
  assert.deepEqual([...new Uint8Array(await range.arrayBuffer())],[7,8,9]);
  assert.equal((await call(token+'/reading.pdf',null,{Range:'bytes=2097152-'})).status,416);
  assert.deepEqual([...new Uint8Array(await (await call(token+'/page/cover')).arrayBuffer())],[7,8,9]);
  assert.equal((await call(token+'/page/33')).status,404);
  const o=orders.byId(job.id);
  o.printKey='temporary';o.printUntil=Date.now()+60000;orders.save(o);
  assert.equal((await call('print/temporary/cover.pdf')).status,200);
  assert.equal((await call('print/temporary/reading.pdf')).status,404);
  o.printUntil=Date.now()-100;orders.save(o);
  assert.equal((await call('print/temporary/cover.pdf')).status,404);
  o.expires=Date.now()-1;orders.save(o);
  await orders.alarm();
  assert.equal((await call(token)).status,404);
  assert.equal(orders.sql.exec('SELECT * FROM parts').length,0);
});

test('payment, uncertain print response, reconciliation, tracking, duplicate webhooks',async()=>{
  const {orders}=shop({...sandbox});
  await orders.create({});
  const o=orders.rows()[0];
  let sessions=0,submissions=0,amount=1234;
  Object.assign(o,{printable:true,status:'ready',pages:38,cover:{width:960,height:700}});
  orders.save(o);
  const quote={id:'MAIL',totalCents:1234,bookCents:900,taxCents:34,shippingCents:300,currency:'USD'};
  const api={
    product:()=>{},coverDimensions:async()=>o.cover,validateFiles:async()=>({ok:true}),
    quote:async()=>({options:[quote]}),
    checkout:async()=>{sessions++;return {id:'cs_test',url:'https://checkout.stripe.com/example'};},
    verifyWebhook:async()=>({type:'checkout.session.completed',data:{object:{metadata:{orderId:o.id},id:'cs_test',
      payment_status:'paid',livemode:false,amount_total:amount,currency:'usd',client_reference_id:o.id,payment_intent:'pi_fixture'}}}),
    print:async()=>{submissions++;throw Error('Printer disconnected');},
    findJob:async()=>({status:'IN_PRODUCTION',jobId:42}),
    status:async()=>({jobId:42,status:'SHIPPED',tracking:[{number:'tracking'}]})
  };
  const f=orders.fulfill=new Fulfillment(orders,api);
  await f.quote(o,{address:{name:'Customer'},email:'reader@example.com'});
  await assert.rejects(()=>f.process(o));
  await assert.rejects(()=>f.checkout(o,{option:'free'}));
  for(let i=0;i<2;i++)await f.checkout(o,{option:'MAIL',totalCents:0});
  assert.equal(sessions,1);
  amount=100;await assert.rejects(()=>f.paid());
  assert.equal(orders.byId(o.id).status,'checkout');
  amount=1234;await f.paid();await f.paid();
  assert.equal(orders.byId(o.id).status,'paid');
  await assert.rejects(()=>f.process(orders.byId(o.id)));
  await f.paid();
  await f.process(orders.byId(o.id));
  assert.equal(orders.byId(o.id).jobId,42);
  await f.process(orders.byId(o.id));
  assert.equal(submissions,1);
  assert.equal(orders.byId(o.id).status,'shipped');
  assert.equal(orders.byId(o.id).tracking[0].number,'tracking');
  assert.equal(orders.byId(o.id).address,undefined);
  const shipped=orders.byId(o.id);
  const expires=shipped.expires;
  orders.save({...shipped,pollAt:1});
  api.status=async()=>({jobId:42,status:'DELIVERED',tracking:[{id:'added-after-shipping'}]});
  await orders.alarm();
  const delivered=orders.byId(o.id);
  assert.equal(delivered.production,'DELIVERED');
  assert.equal(delivered.tracking[0].id,'added-after-shipping');
  assert.equal(delivered.expires,expires);
  await assert.rejects(()=>f.process(delivered,'refund'));
});

test('reconciliation uses the job the alarm submitted while the editor request was arriving',async()=>{
  const {orders}=shop({...sandbox});
  await orders.create({});
  const o=orders.rows()[0];
  Object.assign(o,{status:'paid',mode:'sandbox',paymentIntent:'pi_test',printKey:'fixture'});
  orders.save(o);
  let prints=0;
  orders.fulfill=new Fulfillment(orders,{
    print:async()=>({jobId:++prints,status:'CREATED'}),
    status:async(_,jobId)=>({jobId,status:'IN_PRODUCTION'}),
  });
  const request={method:'POST',headers:new Headers({Authorization:'Bearer editor','Content-Type':'application/json'}),
    body:(async function*(){
      await orders.alarm();
      yield new TextEncoder().encode(JSON.stringify({confirm:o.number}));
    })()};
  await orders.admin(request,['reconcile',o.id]);
  assert.equal(prints,1);
  assert.equal(orders.byId(o.id).production,'IN_PRODUCTION');
});

test('A failed switch from simulated to live pricing leaves no usable old validation or quote', async()=>{
  const {orders}=shop({...sandbox});
  await orders.create({});
  const o=orders.rows()[0];
  Object.assign(o,{printable:true,status:'ready',pages:38,cover:{width:960,height:700}});
  const quote={id:'MAIL',totalCents:1234,bookCents:900,taxCents:34,shippingCents:300,currency:'USD'};
  let checks=0;
  const f=orders.fulfill=new Fulfillment(orders,{
    product:()=>{},coverDimensions:async()=>o.cover,validateFiles:async(e)=>{
      checks++;
      if (e.ORDER_MODE==='live') throw Error('Missing live validation');
      return {interior:101,cover:102};
    },
    quote:async()=>({options:[quote]}),
    checkout:async()=>{throw Error('unexpected checkout');}
  });
  const destination={address:{name:'Customer'},email:'reader@example.com'};
  await f.quote(o,destination);
  assert.equal(orders.byId(o.id).mode,'sandbox');
  Object.assign(orders.env,{ORDER_MODE:'live',LIVE_ORDERS:'approved'});
  await assert.rejects(()=>f.quote(orders.byId(o.id),destination),/Missing live validation/);
  await assert.rejects(()=>f.quote(orders.byId(o.id),destination),/Missing live validation/);
  assert.equal(checks,3);
  await assert.rejects(()=>f.checkout(orders.byId(o.id),{option:'MAIL'}),/Request a shipping quote/);
});

test('An old account receipt retains its own status when the active account changes',async()=>{
  const {orders,call}=shop({...sandbox});
  await orders.create({});
  const o=orders.rows()[0];
  Object.assign(o,{mode:'sandbox',status:'shipped',production:'SHIPPED',paymentIntent:'pi_test',
    jobId:1,message:'On the way',pollAt:1});
  orders.save(o);
  Object.assign(orders.env,{ORDER_MODE:'live',LIVE_ORDERS:'approved'});
  await orders.alarm();
  assert.deepEqual(orders.byId(o.id),o);
  const admin=await call('admin/orders',null,{Authorization:'Bearer editor'});
  assert.equal((await admin.json()).orders[0].mode,'sandbox');
});

test('Cloud releases retain the selected mode and never fall back to sandbox provider credentials',async()=>{
  const base={...sandbox,ORDER_MODE:undefined,DEFAULT_ORDER_MODE:'sandbox',PRESS:{},BOOKS:{}};
  const live={LIVE_STRIPE_SECRET_KEY:'sk_live_fixture',LIVE_STRIPE_WEBHOOK_SECRET:'whsec_production',
    LIVE_LULU_CLIENT_KEY:'live-client',LIVE_LULU_CLIENT_SECRET:'live-secret',LIVE_LULU_CONTACT_EMAIL:'production@example.com'};
  const staged={...base,...live};
  const active={...staged,ORDER_MODE:'live',LIVE_ORDERS:'approved'};
  for(const [bindings,mode,ordering] of [[staged,'sandbox',true],
    [{...active,LIVE_ORDERS:undefined},'proof',false],
    [{...active,LIVE_STRIPE_SECRET_KEY:sandbox.STRIPE_SECRET_KEY},'live',false],
    [{...active,LIVE_LULU_CLIENT_SECRET:undefined},'live',false],
    [{...active,LIVE_STRIPE_WEBHOOK_SECRET:'invalid'},'live',false],
    [active,'live',true]]) {
    const {orders,call}=shop(bindings);
    const catalog=await (await call('catalog')).json();
    assert.deepEqual([catalog.mode,catalog.ordering,catalog.generating],[mode,ordering,true]);
    assert.equal(orders.fulfill.env.LULU_CLIENT_KEY,mode==='sandbox'?'client':'live-client');
    assert.equal(orders.fulfill.env.LIVE_STRIPE_SECRET_KEY,undefined);
    assert.equal(JSON.stringify(catalog).includes('live-client'),false);
  }
});

test('A sandbox tab cannot request live prices, start payment or reopen a live checkout',async()=>{
  const {orders,call}=shop({...sandbox,ORDER_MODE:'live',LIVE_ORDERS:'approved',
    LIVE_STRIPE_SECRET_KEY:'sk_live_fixture',LIVE_STRIPE_WEBHOOK_SECRET:'whsec_production',
    LIVE_LULU_CLIENT_KEY:'live-client',LIVE_LULU_CLIENT_SECRET:'live-secret',LIVE_LULU_CONTACT_EMAIL:'production@example.com'});
  await orders.create({});
  const proof=orders.rows()[0];
  Object.assign(proof,{status:'ready',printable:true,mode:'sandbox',validation:{interior:1,cover:2},
    pages:54,cover:{width:1008,height:774}});
  orders.save(proof);
  let validations=0,sessions=0;
  const option={id:'MAIL',totalCents:1234,bookCents:900,taxCents:34,shippingCents:300,currency:'USD'};
  orders.fulfill.api={
    product:()=>{},coverDimensions:async()=>proof.cover,validateFiles:async()=>{validations++;return {interior:3,cover:4}},
    quote:async()=>({options:[option]}),
    checkout:async()=>{sessions++;return {id:'cs_fixture',url:'https://checkout.stripe.com/fixture'};}
  };
  const post=(action,body)=>call(proof.token+'/'+action,body);
  async function stale(action,body) {
    for(const mode of [undefined,'sandbox']) {
      const response=await post(action,{...body,mode});
      assert.equal(response.status,409);
      assert.match((await response.json()).error,/refresh/i);
    }
  }
  const destination={address:{name:'Customer'},email:'reader@example.com'};
  await stale('quote',destination);
  assert.equal(validations,0);
  assert.equal(orders.byId(proof.id).mode,'sandbox');
  assert.equal((await post('quote',{...destination,mode:'live'})).status,200);
  assert.equal(validations,1);
  assert.equal(orders.byId(proof.id).mode,'live');
  await stale('checkout',{option:'MAIL'});
  assert.equal(sessions,0);
  assert.equal((await post('checkout',{option:'MAIL',mode:'live'})).status,200);
  await stale('checkout',{});
  assert.equal((await post('checkout',{mode:'live'})).status,200);
  assert.equal(sessions,1);
});

test('Cloud proof files use manifest sizes when the proxy strips Content-Length',async()=>{
  const sizes={reading:17,interior:15,cover:11,pages:41};
  for(const legacy of [false,true]){
    const press={fetch:async request=>{
      const name=new URL(request.url).pathname.split('/').pop();
      if(name==='build')return Response.json({pages:32,toc:[],issues:[],cover:{},printable:true,
        images:{1:[0,10],32:[10,12],cover:[22,19]},sizes:legacy?undefined:sizes});
      const headers=legacy?{'Content-Length':String(sizes[name])}:{};
      return new Response(new Uint8Array(sizes[name]),{headers});
    }};
    const {orders}=shop({...sample,PRESS:{getByName:()=>press}});
    const job={id:'fixture',lease:'fixture'};
    orders.save({...job,status:'building',config:configuration({}),sizes:{},r2:false,
      token:'fixture',request:'fixture'});
    await orders.cloud(job);
    assert.equal(orders.byId(job.id).status,'ready');
    assert.deepEqual(orders.byId(job.id).sizes,sizes);
  }
});

test('A rollout or a cold start keeps one private receipt until the press accepts its edition',async()=>{
  const requests=[];
  const press={fetch:async request=>{
    if(request.method!=='POST')return new Response(new Uint8Array(4));
    requests.push(await request.json());
    if(requests.length===1)return new Response(null,{status:409});
    if(requests.length===2)return new Response(null,{status:503,headers:{'X-Press-Status':'not-forwarded'}});
    return Response.json({pages:32,toc:[],issues:[],cover:{},printable:true,
      images:{1:[0,1],32:[1,1],cover:[2,1]},sizes:{reading:4,interior:4,cover:4,pages:4}});
  }};
  const {orders,call}=shop({...sample,PRESS:{getByName:()=>press}});
  const body={requestId:crypto.randomUUID(),dedication:'For Luna'};
  const first=await (await call('preview',body)).json();
  for(const status of ['queued','queued','ready']) {
    await orders.alarm();
    const receipt=await (await call('preview',body)).json();
    assert.equal(receipt.token,first.token);
    assert.equal(receipt.status,status);
    assert.deepEqual(receipt.config,first.config);
  }
  await orders.alarm();
  assert.equal(requests.length,3);
  assert.equal(new Set(requests.map(job=>job.id)).size,1);
  assert.equal(orders.rows()[0].attempts,1);
});

test('A printer with the wrong manuscript eventually reports the mismatch',async()=>{
  const press={fetch:async()=>new Response(null,{status:409})};
  const {orders,call}=shop({...sample,PRESS:{getByName:()=>press}});
  const receipt=await (await call('preview',{})).json();
  const [entry]=orders.rows();
  orders.save({...entry,created:Date.now()-11*60_000});
  await orders.alarm();
  const ended=await (await call(receipt.token)).json();
  assert.equal(ended.status,'failed');
  assert.deepEqual(ended.pressFailure,{stage:'build',http:409});
});

test('Failed press diagnostics expose only fixed stages and HTTP status',async()=>{
  for(const [expected,fetch] of [
    [{stage:'build',http:503},()=>new Response('sensitive data',{status:503})],
    [{stage:'build'},()=>{throw Error('sensitive data');}],
    [{stage:'size-reading'},req=>req.method==='POST'?Response.json({}):new Response('data')],
    [{stage:'store-reading'},req=>req.method==='POST'?Response.json({sizes:{reading:50}}):new Response('data')]
  ]){
    const {orders,call}=shop({...sample,PRESS:{getByName:()=>({fetch})}});
    const token='f'.repeat(64);
    orders.save({id:'fixture',status:'queued',config:configuration({}),attempts:0,token,request:'fixture'});
    await orders.alarm();
    const receipt=await (await call(token)).json();
    assert.equal(receipt.status,'failed');
    assert.deepEqual(receipt.pressFailure,expected);
    assert.equal(JSON.stringify(receipt).includes('sensitive data'),false);
    const admin=await call('admin/orders',null,{Authorization:'Bearer editor'});
    assert.deepEqual((await admin.json()).orders[0].pressFailure,expected);
  }
});

test('LD validates each frozen edition once, protects print files and routes paid events to its own shop',async t=>{
  const {default:books}=await import('../orders/editions.json',{with:{type:'json'}});
  const {createHmac}=await import('node:crypto');
  const auth={Authorization:'Bearer editor'};
  const sizes=new Map(Object.values(books).flatMap(b=>Object.values(b.files).map(f=>['editions/'+f.sha256+'.pdf',f.size])));
  const env={...sandbox,BOOKS:{head:async k=>({size:sizes.get(k)}),get:async()=>({body:'%PDF'})}};
  const db=new DatabaseSync(':memory:');
  const sql={exec:(q,...args)=>db.prepare(q).all(...args)};
  let orders;
  env.ORDERS={idFromName:k=>k,getByName:k=>{assert.equal(k,'ld-books');return orders;}};
  orders=new Orders({id:{equals:k=>k==='ld-books'},storage:{sql,getAlarm:()=>null,setAlarm:()=>{}}},env);
  const call=async(path,body,headers={})=>orderRoute(new Request(host+'/api/order/'+(path==='stripe'?'':'ld/')+path,{
    method:body?'POST':'GET',headers:{Origin:'https://ld0.org','Content-Type':'application/json',...headers},
    body:body?JSON.stringify(body):undefined
  }),env);
  const catalog=async()=> (await call('catalog')).json();
  assert.equal((await catalog()).ordering,false);
  assert.equal((await call('preview',{})).status,404);
  assert.equal((await call('start',{},{Origin:'https://elsewhere.example'})).status,403);
  assert.equal((await call('admin/approve/genesis',{})).status,403);
  const api=orders.fulfill.api;
  let validations=0,submissions=0;
  orders.fulfill.api={...api,
    coverDimensions:async(_,config)=>{
      const {width,height}=books[config.book].cover;
      return {width:Math.round(width),height:Math.round(height)};
    },
    validateFiles:async(_,config,pages,links)=>{
      assert.equal(pages,books[config.book].pages);
      assert.match(links.cover,/^https:\/\/history\.dog\/api\/order\/ld\/print\/[0-9a-f]{64}\/cover.pdf$/);
      return {interior:++validations,cover:validations};
    },
    quote:async()=>({options:[{id:'MAIL',name:'Mail',bookCents:900,shippingCents:50,taxCents:50,totalCents:1000,currency:'USD'}]})
  };
  for(const key of Object.keys(books))assert.equal((await call('admin/approve/'+key,{},auth)).status,200);
  const menu=await catalog();
  assert.equal(menu.ordering,true);
  assert.equal(menu.mode,'sandbox');
  assert.deepEqual(menu.books.map(b=>b.id),['genesis','samuel','sudocode']);
  assert.equal(JSON.stringify(menu).includes('sha256'),false);
  for(const {id:book,revision,draft,pages} of menu.books) {
    assert.equal(draft,book!=='genesis');
    const request={book,quantity:2,requestId:crypto.randomUUID(),revision,sku:'wrong',title:'wrong',draft:false};
    for(const change of [{book:'constructor'},{quantity:26},{revision:'stale'}])
      assert.ok((await call('start',{...request,...change})).status>=400);
    const receipt=await (await call('start',request)).json();
    assert.equal((await (await call('start',request)).json()).token,receipt.token);
    assert.equal(receipt.files,undefined);
    assert.equal(receipt.mode,'sandbox');
    assert.equal(receipt.config.title,books[book].title);
    assert.equal(receipt.config.draft,draft);
    assert.equal(receipt.pages,pages);
    const token=receipt.token;
    assert.equal((await call(token+'/cover.pdf')).status,404);
    const o=orders.rows('WHERE token=?',token)[0];
    assert.equal((await call('print/'+o.printKey+'/cover.pdf')).status,404);
    const address={name:'Reader',street1:'101 Independence Ave SE',city:'Washington',country_code:'US',state_code:'DC',postcode:'20540',phone_number:'+1 202 555 0112'};
    assert.equal((await call(token+'/quote',{address,email:'test@example.org'})).status,200);
    const mock=t.mock.method(globalThis,'fetch',async(url,options)=>{
      if(url.endsWith('/checkout/sessions')){
        const fields=new URLSearchParams(options.body);
        assert.equal(fields.get('success_url'),'https://ld0.org/order#order='+token);
        const title=fields.get('line_items[0][price_data][product_data][name]');
        assert.ok(title.startsWith(books[book].title));
        assert.equal(title.includes('rough draft, still partially in progress'),draft);
        return Response.json({id:'cs_test',amount_total:1000,currency:'usd',livemode:false,url:'https://checkout.stripe.com/fixture'});
      }
      if(url.endsWith('/token'))return Response.json({access_token:'fixture'});
      assert.ok(url.endsWith('/print-jobs/'));
      const job=JSON.parse(options.body);
      assert.equal(job.line_items[0].title,books[book].title);
      assert.equal(job.line_items[0].quantity,2);
      assert.equal(job.line_items[0].printable_normalization.pod_package_id,books[book].sku);
      return Response.json({id:++submissions,status:{name:'CREATED'}});
    });
    assert.equal((await call(token+'/checkout',{option:'MAIL',totalCents:1})).status,200);
    const event={id:'evt_test',type:'checkout.session.completed',livemode:false,data:{object:{
      metadata:{orderId:o.id},client_reference_id:o.id,id:'cs_test',payment_status:'paid',
      amount_total:1000,currency:'usd',livemode:false,payment_intent:'pi_fixture'}}};
    assert.equal((await call('stripe',event)).status,400);
    assert.equal(orders.byId(o.id).status,'checkout');
    const time=Math.floor(Date.now()/1000);
    const sig=createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(time+'.'+JSON.stringify(event)).digest('hex');
    for(let n=0;n<2;n++)assert.equal((await call('stripe',event,{'Stripe-Signature':'t='+time+',v1='+sig})).status,200);
    await orders.alarm();
    assert.equal((await call('print/'+o.printKey+'/cover.pdf')).status,200);
    assert.equal(orders.byId(o.id).status,'printing');
    mock.mock.restore();
  }
  assert.equal(validations,menu.books.length);
  assert.equal(submissions,menu.books.length);
});

test('The press waits for a cold container before sending a build exactly once',async t=>{
  const {registerHooks}=await import('node:module');
  const sdk='data:text/javascript,'+encodeURIComponent(
    'export class Container { fetch(request){return this.forward(request)} }');
  const hooks=registerHooks({resolve(name,ctx,next) {
    return name==='@cloudflare/containers'?{url:sdk,shortCircuit:true}:next(name,ctx);
  }});
  t.after(()=>hooks.deregister());
  const {BookPress}=await import('../orders/cloud-entry.js');
  const press=new BookPress();
  const build=()=>new Request('http://container/build',{method:'POST',body:'request'});
  const calls=[];
  press.ctx={container:{running:false}};
  press.getState=async()=>({status:'healthy'});
  press.startAndWaitForPorts=async options=>{calls.push(options)};
  press.forward=async request=>{calls.push(request.method);return new Response(null,{status:503})};
  const first=build();
  const forwarded=await press.fetch(first);
  assert.equal(forwarded.status,503);
  assert.equal(forwarded.headers.has('X-Press-Status'),false);
  assert.equal(calls[0].ports,8080);
  assert.equal(calls[0].cancellationOptions.abort,first.signal);
  assert.ok(calls[0].cancellationOptions.instanceGetTimeoutMS>=30_000);
  assert.ok(calls[0].cancellationOptions.portReadyTimeoutMS>=60_000);
  assert.deepEqual(calls.slice(1),['POST']);
  calls.length=0;
  press.startAndWaitForPorts=async()=>{throw Error('unavailable')};
  const refused=await press.fetch(build());
  assert.equal(refused.status,503);
  assert.equal(refused.headers.get('X-Press-Status'),'not-forwarded');
  assert.deepEqual(calls,[]);
  await press.fetch(new Request('http://container/file/test/cover'));
  press.ctx.container.running=true;
  await press.fetch(build());
  assert.deepEqual(calls,['GET','POST']);
  calls.length=0;
  press.destroy=async()=>{calls.push('retire')};
  press.forward=async request=>{calls.push(request.method);return new Response('stale',{status:409})};
  await press.fetch(new Request('http://container/file/test/cover'));
  assert.deepEqual(calls,['GET']);
  const stale=await press.fetch(build());
  assert.equal(stale.status,409);
  assert.equal(stale.body,null);
  assert.deepEqual(calls,['GET','POST','retire']);
  press.destroy=async()=>{throw Error('already stopped')};
  assert.equal((await press.fetch(build())).status,409);
  press.forward=async()=>new Response('manifest');
  assert.equal(await (await press.fetch(build())).text(),'manifest');
});

test('LD checks staged production Lulu files privately without Stripe or approving sales',async t=>{
  const {default:books}=await import('../orders/editions.json',{with:{type:'json'}});
  const sizes=new Map(Object.values(books).flatMap(b=>Object.values(b.files).map(f=>['editions/'+f.sha256+'.pdf',f.size])));
  const env={...sample,LD_ORDER_MODE:'sandbox',LIVE_LULU_CLIENT_KEY:'production',LIVE_LULU_CLIENT_SECRET:'fixture',
    BOOKS:{head:async k=>({size:sizes.get(k)}),get:async()=>({body:'%PDF'})}};
  const db=new DatabaseSync(':memory:');
  const sql={exec:(q,...args)=>db.prepare(q).all(...args)};
  env.ORDERS={idFromName:k=>k,getByName:()=>orders};
  const orders=new Orders({id:{equals:k=>k==='ld-books'},storage:{sql,getAlarm:()=>null,setAlarm:()=>{}}},env);
  const check=(book,authorized=true)=>orderRoute(new Request(host+'/api/order/ld/admin/preflight/'+book,{
    method:'POST',headers:authorized?{Authorization:'Bearer editor'}:{}
  }),env);
  let current,link,reject=false;
  const vendor=t.mock.method(globalThis,'fetch',async(url,init)=>{
    const {origin,pathname}=new URL(url);
    assert.equal(origin,'https://api.lulu.com');
    if(pathname.endsWith('/token')) {
      assert.equal(init.headers.Authorization,'Basic '+btoa('production:fixture'));
      return Response.json({access_token:'temporary'});
    }
    if(pathname==='/cover-dimensions/')return Response.json({...current.cover,unit:'pt'});
    assert.ok(['/validate-cover/','/validate-interior/'].includes(pathname));
    link=JSON.parse(init.body).source_url;
    assert.equal((await orderRoute(new Request(link),env)).status,200);
    return Response.json({id:1,status:reject?'ERROR':'NORMALIZED',page_count:current.pages});
  });
  assert.equal((await check('genesis',false)).status,403);
  assert.equal((await check('other')).status,400);
  assert.equal(vendor.mock.callCount(),0);
  for(const [name,book] of Object.entries(books)){
    current=book;
    const result=await (await check(name)).json();
    assert.deepEqual(result,{book:name,pages:book.pages,printer:'production',validation:{cover:1,interior:1}});
    assert.equal((await orderRoute(new Request(link),env)).status,404);
    assert.equal(orders.rows().length,0);
    assert.equal(orders.setting('approved/live/'+book.revision),undefined);
    assert.equal(orders.setting('approved/sandbox/'+book.revision),undefined);
    assert.equal(mode(orders.env),'sandbox');
  }
  reject=true;
  assert.equal((await check('genesis')).status,422);
  assert.equal(orders.rows().length,0);
  await assert.rejects(orders.fulfill.api.coverDimensions({...orders.preflight,LULU_CLIENT_SECRET:''},
    {book:'genesis',sku:books.genesis.sku},books.genesis.pages),/not connected/);
  await assert.rejects(orders.fulfill.api.status(orders.preflight,123),/paused/);
});

test('only the editor can check Stripe subscriptions on the account selected for LD',async t=>{
  const env={...sandbox,LD_ORDER_MODE:'live',LD_LIVE_ORDERS:'approved',LIVE_STRIPE_SECRET_KEY:'rk_live_fixture'};
  const db=new DatabaseSync(':memory:');
  const sql={exec:(q,...args)=>db.prepare(q).all(...args)};
  env.ORDERS={idFromName:k=>k,getByName:()=>orders};
  const orders=new Orders({id:{equals:k=>k==='ld-books'},storage:{sql}},env);
  const inspect=(headers={Authorization:'Bearer editor'})=>orderRoute(
    new Request(host+'/api/order/ld/admin/webhook',{headers}),env);
  const destination=host+'/api/order/stripe';
  const events=['checkout.session.completed','checkout.session.async_payment_succeeded'];
  const row={url:destination,livemode:true,status:'enabled',enabled_events:events,description:'private'};
  let page={data:[{...row,url:host+'/other'},{...row,livemode:false},{...row,status:'disabled'}],has_more:false};
  const api=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.stripe.com/v1/webhook_endpoints?limit=100');
    assert.equal(options.method,'GET');
    assert.equal(options.headers.Authorization,'Bearer rk_live_fixture');
    return Response.json(page);
  });
  assert.equal((await inspect({})).status,403);
  assert.equal(api.mock.callCount(),0);
  const expected={mode:'live',destination,enabled:0,subscribed:false,events};
  assert.deepEqual(await (await inspect()).json(),expected);
  for (const enabled_events of [[events[0]],[events[1]],events,['*']]) {
    page.data=[{...row,enabled_events}];
    assert.deepEqual(await (await inspect()).json(),{...expected,enabled:1,
      subscribed:enabled_events===events || enabled_events.includes('*')});
  }
  page.has_more=true;
  assert.equal((await inspect()).status,502);
  assert.equal(orders.rows().length,0);
});
