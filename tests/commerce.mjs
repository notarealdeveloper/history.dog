// Exercise the real request serializers and signed responses with isolated
// provider fixtures. These tests use no accounts or external network.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {
  products, product, price, quote, coverDimensions, validateFiles,
  checkout, verifyWebhook, print, findJob, status, refund
} from '../orders/commerce.js';

const env = {
  ORDER_MODE:'sandbox', STRIPE_SECRET_KEY:'sk_test_fixture', STRIPE_WEBHOOK_SECRET:'whsec_fixture',
  LULU_CLIENT_KEY:'fixture', LULU_CLIENT_SECRET:'test-only', LULU_CONTACT_EMAIL:'print@example.org'
};
const sandbox = 'https://api.sandbox.lulu.com';
const id = '2257ebac-efa8-4d69-a29d-e138f913f45f';
const pages = 46;
const config = {binding:'paperback',color:'standard',finish:'matte',quantity:2};
const files = {cover:'https://history.dog/example/cover.pdf',interior:'https://history.dog/example/interior.pdf'};
const address = {
  name:'Sample Recipient', street1:'101 Independence Ave SE', city:'Washington',
  state_code:'DC', postcode:'20540', country_code:'US', phone_number:'+1 202 555 0112'
};
const email = 'reader@example.org';
const cost = {
  currency:'USD', total_cost_excl_tax:'15.00', total_cost_incl_tax:'15.90', total_tax:'0.90',
  shipping_cost:{total_cost_excl_tax:'4.25'}, fees:[{total_cost_excl_tax:'0.75'}],
  fulfillment_cost:{total_cost_excl_tax:'0.75'}
};
const selected = {id:'GROUND',name:'GROUND',...price(cost)};
const order = {id,config,pages,files,address,email,quote:selected,
  successUrl:'https://history.dog/order#success',cancelUrl:'https://history.dog/order#cancel'};

globalThis.fetch = () => {throw Error('External network is disabled in tests');};
function providers(t, route) {
  return t.mock.method(globalThis,'fetch',async (url,options) => {
    assert.equal(options.redirect,'manual');
    if (url.startsWith('https://api.stripe.com/v1/')) {
      assert.equal(options.headers.Authorization,'Bearer ' + env.STRIPE_SECRET_KEY);
      return Response.json(route(new URL(url).pathname,new URLSearchParams(options.body),options));
    }
    assert.equal(new URL(url).origin,sandbox);
    if (url.endsWith('/auth/realms/glasstree/protocol/openid-connect/token')) {
      assert.equal(options.headers.Authorization,'Basic ' + btoa('fixture:test-only'));
      assert.equal(options.body,'grant_type=client_credentials');
      return Response.json({access_token:'ephemeral'});
    }
    assert.equal(options.headers.Authorization,'Bearer ephemeral');
    const result = route(url.slice(sandbox.length),options.body && JSON.parse(options.body),options);
    return result instanceof Response ? result : Response.json(result);
  });
}

test('The catalog composes eight US Trade coated-stock SKUs with binding-specific limits', () => {
  assert.equal(new Set(products.map(p=>p.sku)).size,8);
  for (const p of products) {
    const hardcover = p.binding === 'hardcover';
    assert.equal(p.minPages,hardcover ? 24 : 32);
    assert.equal(p.maxPages,800);
    assert.equal(p.baseCents,hardcover ? 1068 : 199);
    assert.equal(p.pageCents,p.color === 'standard' ? 5.05 : 13.89);
    assert.deepEqual(p.sku.split('.'), ['0600X0900','FC',
      p.color === 'standard' ? 'STD' : 'PRE',hardcover ? 'CW' : 'PB',
      '080CW444',p.finish === 'matte' ? 'MXX' : 'GXX']);
    for (const n of [p.minPages,p.maxPages]) assert.equal(product(p,n),p);
    for (const n of [p.minPages-2,p.maxPages+2,p.minPages+1,NaN]) assert.throws(()=>product(p,n), /pages/);
  }
  assert.throws(()=>product({...config,binding:'cloth'},pages),/unavailable/);
});

test('Cost recovery grosses up card fees once after supplier tax and discounts', () => {
  assert.deepEqual(price(cost),{currency:'USD',luluCents:1590,processingCents:79,
    bookCents:1154,shippingCents:425,taxCents:90,totalCents:1669});
  const policy = {feeCents:0,feeBps:0};
  assert.equal(price(cost,{...policy,mode:'fixed',fixedCents:150}).totalCents,1740);
  assert.equal(price(cost,{...policy,mode:'percentage',markupBps:1000}).totalCents,1698);
  assert.equal(price(cost,{...policy,extraCents:200}).totalCents,1790);
  for (const [name,value] of [['currency','EUR'],['total_tax','unknown'],['total_cost_incl_tax','0']])
    assert.throws(()=>price({...cost,[name]:value}));
  assert.throws(()=>price(cost,{feeBps:-1}));
});

test('Lulu estimates use shipping levels, the selected quantity and supplier-calculated tax', async t => {
  providers(t,(path,body)=>{
    assert.deepEqual(body.line_items,[{pod_package_id:product(config,pages).sku,quantity:2,page_count:46}]);
    if (path === '/shipping-options/') {
      assert.equal(body.shipping_address.state,'DC');
      assert.equal(body.shipping_address.country,'US');
      assert.equal(body.shipping_address.country_code,undefined);
      return [{level:'EXPRESS'},{level:'GROUND',min_delivery_date:'2027-01-02',max_delivery_date:'2027-01-07'}];
    }
    assert.equal(path,'/print-job-cost-calculations/');
    assert.deepEqual(body.shipping_address,address);
    return body.shipping_option === 'GROUND' ? cost :
      {...cost,total_cost_incl_tax:'19.90',shipping_cost:{total_cost_excl_tax:'8.25'}};
  });
  const result = await quote(env,{...config,totalCents:1},pages,{...address,untrusted:true});
  assert.equal(result.options.length,2);
  assert.deepEqual(result.options[0],{...selected,delivery:'2027-01-02 – 2027-01-07'});
});

test('Incomplete or corrected addresses require review before checkout', async t => {
  const api = providers(t,path=>path === '/shipping-options/' ? [{level:'GROUND'}] :
    {...cost, shipping_address:{suggested_address:{postcode:'20541'}}});
  await assert.rejects(quote(env,config,pages,{...address,state_code:''}),/state/);
  await assert.rejects(quote(env,config,pages,{...address,country_code:'BR'}),/tax ID/);
  assert.equal(api.mock.callCount(),0);
  await assert.rejects(quote(env,config,pages,address),/20541/);
});

test('File validation checks asynchronous normalization, page counts and cover geometry', async t => {
  let mismatch = false;
  providers(t,(path,body)=>{
    if (body) assert.equal(body.pod_package_id,product(config,pages).sku);
    if (path === '/cover-dimensions/') {
      assert.equal(body.interior_page_count,pages);
      assert.equal(body.unit,'pt');
      return {width:'893.78',height:'666.00',unit:'pt'};
    }
    if (path === '/validate-cover/') {
      assert.equal(body.interior_page_count,pages);
      assert.equal(body.source_url,files.cover);
      return {id:2,status:'NORMALIZED'};
    }
    if (path === '/validate-interior/') {
      assert.equal(body.source_url,files.interior);
      return mismatch ? {id:1,status:'VALIDATED',page_count:52} : {id:1,status:'VALIDATING'};
    }
    assert.equal(path,'/validate-interior/1/');
    return {id:1,status:'NORMALIZED',page_count:pages};
  });
  assert.deepEqual(await coverDimensions(env,config,pages),{width:893.78,height:666.00,unit:'pt'});
  assert.deepEqual(await validateFiles(env,config,pages,files),{cover:2,interior:1});
  mismatch=true;
  await assert.rejects(validateFiles(env,config,pages,files),/different number/);
  await assert.rejects(validateFiles(env,config,pages,{...files,cover:'http://example.org'}),/secure/);
});

test('Reject a PDF valid for a different product and accept both Lulu ID formats', async t => {
  let valid = ['0600X0900.BW.STD.PB.060UW444.MXX'];
  providers(t,path=>path==='/validate-cover/' ? {id:2,status:'NORMALIZED'} :
    {id:1,status:'VALIDATED',page_count:String(pages),valid_pod_package_ids:valid});
  await assert.rejects(validateFiles(env,config,pages,files),/print format/);
  valid = [product(config,pages).sku];
  assert.equal((await validateFiles(env,config,pages,files)).interior,1);
  valid = [valid[0].replaceAll('.','')];
  assert.equal((await validateFiles(env,config,pages,files)).interior,1);
});

test('Proof-only mode and mismatched provider keys fail closed before network access', async t => {
  const api = providers(t,()=>{throw Error('No external call expected');});
  await assert.rejects(quote({...env,ORDER_MODE:'proof'},config,pages,address),/paused/);
  await assert.rejects(print({...env,ORDER_MODE:'proof'},order),/paused/);
  await assert.rejects(print({...env,ORDER_MODE:'live'},order),/paused/);
  await assert.rejects(checkout({...env,ORDER_MODE:'live',LIVE_ORDERS:'approved'},order),/Stripe is unavailable/);
  await assert.rejects(checkout({...env,STRIPE_SECRET_KEY:'sk_live_example'},order),/Stripe is unavailable/);
  await assert.rejects(checkout(env,{...order,quote:{...selected,totalCents:1}}),/fresh price/);
  assert.equal(api.mock.callCount(),0);
});

test('Checkout and refunds preserve their reference and idempotency key across retries', async t => {
  const keys = [];
  providers(t,(path,fields,options)=>{
    keys.push(options.headers['Idempotency-Key']);
    assert.equal(fields.get('metadata[orderId]'),id);
    if (path === '/v1/refunds') {
      assert.equal(fields.get('payment_intent'),'pi_fixture');
      return {id:'re_fixture',payment_intent:'pi_fixture',status:'succeeded'};
    }
    assert.equal(path,'/v1/checkout/sessions');
    assert.equal(fields.get('client_reference_id'),id);
    assert.equal(fields.get('allowed_payment_method_types[0]'),'card');
    const total = [...fields].filter(([k])=>k.endsWith('[unit_amount]')).reduce((n,[,v])=>n+Number(v),0);
    assert.equal(total,selected.totalCents);
    return {id:'cs_test_example', amount_total:total, currency:'usd',livemode:false,url:'https://checkout.stripe.com/c/pay/example'};
  });
  for (let i=0;i<2;i++) {
    assert.equal((await checkout(env,order)).id,'cs_test_example');
    assert.equal((await refund(env,{id,paymentIntent:'pi_fixture'})).status,'succeeded');
  }
  assert.deepEqual(keys.slice(0,2),keys.slice(2));
  assert.notEqual(keys[0],keys[1]);
});

test('Webhook verification preserves UTF-8 bytes and rejects stale or cross-mode events', async () => {
  const event = {id:'evt_example',livemode:false,type:'checkout.session.completed',
    data:{object:{metadata:{orderId:id},customer_details:{name:'André'}}}};
  const now = Math.floor(Date.now()/1000);
  const body = JSON.stringify(event,null,2);
  function delivery(time=now, content=body) {
    const v1 = createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(time+'.'+body).digest('hex');
    return new Request('https://history.dog/api/order/stripe',{method:'POST',body:content,
      headers:{'Stripe-Signature':'t='+time+',v1='+'0'.repeat(64)+',v1='+v1}});
  }
  assert.deepEqual(await verifyWebhook(env,delivery()),event);
  await assert.rejects(verifyWebhook(env,delivery(now-600)),/Invalid Stripe/);
  await assert.rejects(verifyWebhook(env,delivery(now,JSON.stringify(event))),/Invalid Stripe/);
  await assert.rejects(verifyWebhook({...env,ORDER_MODE:'live',LIVE_ORDERS:'approved'},delivery()),/Invalid Stripe/);
});

test('Lulu order, exact recovery and tracking use the same print reference', async t => {
  const job = {id:101, external_id:id,status:{name:'UNPAID'},line_items:[]};
  providers(t,(path,body)=>{
    if (path === '/print-jobs/') {
      assert.equal(body.external_id,id);
      assert.equal(body.shipping_address.email,email);
      assert.equal(body.contact_email,env.LULU_CONTACT_EMAIL);
      assert.equal(body.shipping_level,'GROUND');
      assert.equal(body.line_items.length,1);
      assert.deepEqual(body.line_items[0].printable_normalization,{
        cover:{source_url:files.cover},interior:{source_url:files.interior},pod_package_id:product(config,pages).sku});
      return job;
    }
    if (path.endsWith('?search='+id)) return {results:[{...job,external_id:'other'},job]};
    assert.equal(path,'/print-jobs/101/');
    return {...job,status:{name:'SHIPPED'},estimated_shipping_dates:{arrival_max:'2027-01-07'},
      line_items:[{status:{messages:{tracking_id:'track',tracking_urls:['https://example.org/shipment','javascript:void(0)']}}}]};
  });
  const result = await print(env,order);
  assert.equal(result.status,'UNPAID');
  assert.deepEqual(await findJob(env,id),result);
  const shipped = await status(env,result.jobId);
  assert.deepEqual(shipped.tracking,[{id:'track',url:'https://example.org/shipment'}]);
  assert.equal(shipped.delivery,'2027-01-07');
});

test('Carrier delivery updates may include links only inside the job status', async t => {
  const parcel = {tracking_id:'123',tracking_urls:['https://example.org/123']};
  providers(t,()=>({
    id:101, line_items:[{tracking_id:'123'}],
    status:{name:'DELIVERED',line_item_statuses:[{messages:parcel},{messages:parcel}]}
  }));
  const delivered = await status(env,101);
  assert.equal(delivered.status,'DELIVERED');
  assert.deepEqual(delivered.tracking,[{id:'123',url:'https://example.org/123'}]);
});

test('Indeterminate print response is never automatically retried or disclosed', async t => {
  const calls = providers(t,()=>new Response('sensitive upstream error',{status:500}));
  await assert.rejects(print(env,order),{message:'Lulu returned HTTP 500.'});
  assert.equal(calls.mock.callCount(),2); // token, then exactly one submission
});

test('LD cleanup only cancels the verified, unpaid sandbox print job',async t=>{
  const {cancelTest}=await import('../orders/commerce.js');
  let state='UNPAID';
  const fake=providers(t,(path,body,options)=>{
    if(path==='/print-jobs/11/')return {id:11,external_id:id,status:{name:state}};
    assert.equal(path,'/print-jobs/11/status/');
    assert.equal(options.method,'PUT');
    assert.deepEqual(body,{name:'CANCELED'});
    return body;
  });
  const simulated={id,mode:'sandbox',editionFiles:{},jobId:11};
  await assert.rejects(cancelTest({...env,ORDER_MODE:'live',LIVE_ORDERS:'approved'},simulated));
  await assert.rejects(cancelTest(env,{...simulated,mode:'live'}));
  await assert.rejects(cancelTest(env,{...simulated,editionFiles:undefined}));
  assert.equal(fake.mock.callCount(),0);
  await assert.rejects(cancelTest(env,{...simulated,id:'different'}));
  state='IN_PRODUCTION';
  await assert.rejects(cancelTest(env,simulated));
  state='UNPAID';
  assert.deepEqual(await cancelTest(env,simulated),{jobId:11,status:'CANCELED'});
});
