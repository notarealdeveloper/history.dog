import * as editions from './editions.js';
import {available, configuration, day, id, mode, orderEnvironment, publicCatalog, requireThat, secret, snapshot, today} from './config.js';
import {defaultPolicy, pricing, product, webhookStatus} from './commerce.js';
import {Files,files} from './files.js';
import {Fulfillment} from './fulfill.js';

const json=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer'}});
const privatePath='/api/order/';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const active = o=>!o.expires || o.expires>Date.now();
const minute=60000;
const checkKey=(req,key)=>requireThat(key && req.headers.get('Authorization')==='Bearer '+key,403,'Private operation.');
async function input(request) {
  requireThat(request.method==='POST' && request.headers.get('Content-Type')?.startsWith('application/json'),415,'Send JSON.');
  let data='';
  const decoder=new TextDecoder();
  for await(const chunk of request.body || []) {
    data+=decoder.decode(chunk,{stream:true});
    requireThat(data.length<100000,413,'Request too large.');
  }
  const value=JSON.parse(data+decoder.decode());
  requireThat(value && typeof value==='object' && !Array.isArray(value),400,'Expected an object.');
  return value;
}
export async function orderRoute(request,env) {
  const url=new URL(request.url);
  if(url.origin!=='https://history.dog' && !['localhost','127.0.0.1'].includes(url.hostname))
    return json({error:'Open history.dog to order.'},403);
  if(!env.ORDERS)return json({error:'Order service unavailable.'},503);
  let ld=url.pathname.startsWith(privatePath+'ld/');
  if(url.pathname===privatePath+'stripe' && request.method==='POST') {
    // This hint selects a queue only. The queue verifies Stripe's signature on
    // the untouched request before accepting any payment.
    // Bound the routing copy even when the sender streams the body.
    const copy=request.clone();
    let bytes=0,raw='';
    const decoder=new TextDecoder();
    for await(const chunk of copy.body || []) {
      if((bytes+=chunk.length)>262144)return json({},413);
      raw+=decoder.decode(chunk,{stream:true});
    }
    let event;
    try { event=JSON.parse(raw+decoder.decode()); } catch { return json({},400); }
    ld=String(event?.data?.object?.metadata?.orderId).startsWith('ld-');
  }
  if(url.pathname.startsWith(privatePath+'ld/')) {
    const action=url.pathname.slice((privatePath+'ld/').length);
    if(!/^(catalog|start|admin\/[a-z]+(?:\/[a-z0-9-]+)?|print\/[a-f0-9]{64}\/(interior|cover)\.pdf|[a-f0-9]{64}(?:\/(quote|checkout|support))?)$/.test(action))
      return json({},404);
    if(request.method==='POST' && !action.startsWith('admin/')) {
      if(!['https://ld0.org','https://thedynamiclinker.com'].includes(request.headers.get('Origin')))
        return json({error:'Open ld0.org to order.'},403);
      if(env.PROOF_LIMIT && !(await env.PROOF_LIMIT.limit({key:'ld/'+action.split('/').at(-1)+'/'+(request.headers.get('CF-Connecting-IP')||'site')})).success)
        return json({error:'Please wait a minute before trying again.'},429);
    }
  } else if(request.method==='POST' && url.pathname!==privatePath+'stripe' && !url.pathname.startsWith(privatePath+'admin/') && !url.pathname.startsWith(privatePath+'runner/')) {
    if(request.headers.get('Origin')!==url.origin)return json({error:'Open history.dog to order.'},403);
    if(url.pathname.endsWith('/preview') && env.PROOF_LIMIT &&
       !(await env.PROOF_LIMIT.limit({key:request.headers.get('CF-Connecting-IP') || 'site'})).success)
      return json({error:'Please wait a minute before making another proof.'},429);
  }
  return env.ORDERS.getByName(ld?'ld-books':'orders').fetch(request);
}

function receipt(o) {
  const {token,number,config,status,message,pages,toc,printable,issues,tracking,date,expires}=o;
  const base=privatePath+token+'/';
  return {token,number,config,status,message,pages,toc,printable,issues,tracking,date,expires,mode:o.mode,
    pressFailure:o.pressFailure,
    files:pages && !o.editionFiles?Object.fromEntries(files.slice(0,3).map(k=>[k,base+k+'.pdf'])):undefined,
    totalCents:o.quote?.totalCents,delivery:o.delivery||o.quote?.delivery,production:o.production};
}

// One small family print queue serializes claims and owns the private receipts.
// The browser has no direct access to the records, renderer, or object store.
export class Orders {
  constructor(ctx,env) {
    this.ctx=ctx; this.sql=ctx.storage.sql;
    this.ld=ctx.id?.equals(env.ORDERS.idFromName('ld-books')) ?? false;
    if(this.ld)this.preflight={ORDER_MODE:'preflight',
      LULU_CLIENT_KEY:env.LIVE_LULU_CLIENT_KEY,LULU_CLIENT_SECRET:env.LIVE_LULU_CLIENT_SECRET};
    this.env=orderEnvironment(this.ld ? {...env,PRESS:undefined,
      ORDER_MODE:env.LD_ORDER_MODE ?? 'sandbox', LIVE_ORDERS:env.LD_LIVE_ORDERS} : env);
    this.sql.exec('CREATE TABLE IF NOT EXISTS orders (id TEXT PRIMARY KEY, token TEXT UNIQUE, request TEXT UNIQUE, download TEXT UNIQUE, record TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)');
    this.files=new Files(this.sql,env.BOOKS);
    this.fulfill=new Fulfillment(this);
  }
  setting(key) {return [...this.sql.exec('SELECT value FROM settings WHERE key=?',key)][0]?.value;}
  set(key,value){this.sql.exec('INSERT OR REPLACE INTO settings VALUES (?,?)',key,value);}
  settings(){return JSON.parse(this.setting('shop')||'null') || {paused:false,policy:defaultPolicy};}
  rows(where='',...args){return [...this.sql.exec('SELECT record FROM orders '+where,...args)].map(row=>JSON.parse(row.record));}
  byId(key){return typeof key==='string'?this.rows('WHERE id=?',key)[0]:null;}
  save(o) {
    this.sql.exec('INSERT INTO orders VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET download=excluded.download,record=excluded.record',
      o.id,o.token,o.request,o.printKey||null,JSON.stringify(o));
  }
  async wake(delay) {
    const current=await this.ctx.storage.getAlarm(),next=Date.now()+delay;
    if(current===null || current>next)await this.ctx.storage.setAlarm(next);
  }
  async create(body) {
    const config=configuration(body);
    const request=body.requestId ?? id();
    requireThat(typeof request==='string' && uuid.test(request),400,'Invalid request identifier.');
    const prior=this.rows('WHERE request=?', request)[0];
    if(prior && prior.status!=='failed' && active(prior)) {
      requireThat(JSON.stringify(config)===JSON.stringify(prior.config),409,'Use a fresh request for changed selections.');
      return json(receipt(prior));
    }
    if(prior)this.sql.exec('UPDATE orders SET request=NULL WHERE id=?',prior.id);
    const list=this.rows();
    requireThat(list.filter(o=>['building','queued'].includes(o.status)).length<8,429,'The press is busy. Try again in a few minutes.');
    requireThat(this.env.BOOKS || this.sql.databaseSize<720*1024*1024,503,'The preview shelf is full. Please try later.');
    const key=id();
    const o={id:key,number:'HD-'+key.slice(0,8).toUpperCase(),token:secret(),request,config,status:'queued',
      created:Date.now(),date:today(),expires:Date.now()+2*day,attempts:0,
      message:'Waiting for the archive press. Keep this private link to come back.'};
    this.save(o);
    await this.wake(this.env.PRESS?100:minute);
    return json(receipt(o),202);
  }
  claim(revision,token=null) {
    const o=this.rows().find(v=>active(v) && (!token || v.token===token) && v.config.revision===revision &&
      (v.status==='queued' || (v.status==='building' && v.started<Date.now()-10*minute)));
    if(!o)return null;
    o.lease=secret();o.status='building';o.started=Date.now();o.attempts++;
    o.sizes={};o.r2=!!this.env.BOOKS;
    o.message='Typesetting your pages and calculating the spine…';this.save(o);
    return {id:o.id,lease:o.lease,config:o.config,date:o.date};
  }
  leased(job) {
    const o=this.byId(job.id);
    requireThat(o && o.status==='building' && job.lease===o.lease,409,'This build is no longer current.');
    return o;
  }
  async put(job,name,body,length) {
    const o=this.leased(job);
    requireThat(files.includes(name) && !o.sizes[name],409,'Unexpected or duplicate file.');
    await this.files.put(o.id+'/'+o.lease+'/'+name,body,length,o.r2);
    const latest=this.leased(job);
    latest.sizes[name]=length;
    latest.message='Binding your proof and preparing the page viewer…';
    this.save(latest);
  }
  finish(job,manifest) {
    const o=this.leased(job);
    const {pages,toc,issues,images,cover,sha256}=manifest;
    requireThat(files.every(k=>o.sizes[k]>0) && Number.isInteger(pages) && pages>=1 && pages<=1000 &&
      Array.isArray(toc) && toc.every(t=>t.page>=1 && t.page<=pages && typeof t.title==='string') &&
      cover && Array.isArray(issues) && images && images.cover && images[pages] &&
      Object.values(images).every(([offset,size])=>offset>=0 && size>0 && offset+size<=o.sizes.pages),
      422,'Incomplete build manifest.');
    let printable=manifest.printable===true;
    try {product(o.config,pages);}catch{printable=false;}
    Object.assign(o,{pages,toc,issues,images,cover,sha256,printable,status:'ready',
      message:'Your proof is ready.',expires:Date.now()+2*day});
    this.save(o);
  }
  async runner(request,[action,key,name]) {
    checkKey(request,this.env.ORDER_BUILDER);
    requireThat(!this.env.PRESS,409,'Cloud rendering is active.');
    if(action==='sample') {
      const data=await input(request);
      const receipt=await (await this.create(data)).json();
      const job=this.claim(snapshot.revision,receipt.token);
      return json({job,token:receipt.token,number:receipt.number});
    }
    const job={id:key,lease:request.headers.get('X-Build-Lease')};
    if(action==='upload' && request.method==='PUT')
      await this.put(job,name,request.body,Number(request.headers.get('Content-Length')));
    else if(action==='complete')this.finish(job,await input(request));
    else if(action==='fail' && request.method==='POST')this.fail(job);
    else return json({},404);
    return json({ok:true});
  }
  fail(job,pressFailure) {
    const o=this.leased(job);
    o.pressFailure=pressFailure;
    o.status='failed';o.message='The press could not finish this book. Please check your selections and try again.';
    o.expires=Date.now()+60*minute;
    this.save(o);
  }
  async cloud(job,progress={}) {
    // Persist only named stages and numeric HTTP codes on failure. Do not
    // include request paths, provider responses, exceptions or customer text.
    const stub=this.env.PRESS.getByName('archive');
    const call=async (path,init)=>{
      const response=await stub.fetch(new Request('http://container/'+path,init));
      if(!response.ok) {
        progress.http=response.status;
        if(path==='build' && response.status===503 && response.headers.get('X-Press-Status')==='not-forwarded')
          progress.stage='starting';
        await response.body?.cancel();
        throw Error('Rendering failed');
      }
      return response;
    };
    progress.stage='build';
    const build=await call('build',{method:'POST',body:JSON.stringify(job)});
    progress.stage='manifest';
    const manifest=await build.json();
    for(const name of files){
      progress.stage='fetch-'+name;
      const response=await call('file/'+job.id+'/'+name);
      progress.stage='size-'+name;
      // A streamed response can lose Content-Length between the press and
      // this object. Older images supply the length only in the HTTP header.
      const size=manifest.sizes?.[name] ?? Number(response.headers.get('Content-Length'));
      requireThat(Number.isSafeInteger(size) && size>0,502,'Missing press file size.');
      progress.stage='store-'+name;
      await this.put(job,name,response.body,size);
    }
    progress.stage='verify';
    this.finish(job,manifest);
  }
  async admin(request,[action,key]) {
    checkKey(request,this.env.ORDER_ADMIN);
    if(action==='webhook' && request.method==='GET')return json(await webhookStatus(this.env));
    if(this.ld && action==='preflight' && request.method==='POST') {
      return json(await editions.preflight(this,key));
    }
    if(this.ld && action==='approve' && request.method==='POST') {
      return json(await editions.approve(this,key));
    }
    if(action==='orders' && request.method==='GET') {
      return json({revision:this.ld?undefined:snapshot.revision,mode:mode(this.env),ordering:this.ld?editions.catalog(this).ordering:available(this.env),...this.settings(),
        renderer:this.ld?'LD print editions':this.env.PRESS?'Cloudflare':'private proofs only',storage:this.env.BOOKS?'R2':'SQLite',
        databaseBytes:this.sql.databaseSize,
        orders:this.rows('ORDER BY rowid DESC').map(o=>({id:o.id,number:o.number,status:o.status,mode:o.mode,production:o.production,
          pressFailure:o.pressFailure,created:o.created,expires:o.expires,pages:o.pages,bytes:Object.values(o.sizes||{}).reduce((s,n)=>s+n,0),
          support:!!o.support,job:o.jobId,totalCents:o.quote?.totalCents}))});
    }
    if(action==='settings') {
      const {policy,paused}=await input(request);
      requireThat(typeof paused==='boolean',400,'Choose whether to pause checkout.');
      this.set('shop',JSON.stringify({paused,policy:pricing(policy)}));
      return json(this.settings());
    }
    // The alarm can submit the print job while the request body is arriving.
    // Read the current order immediately before taking the fulfillment lock.
    const {confirm}=action==='detail' ? {} : await input(request);
    const o=this.byId(key);requireThat(o,404,'No such order.');
    if(action==='detail') return json({...receipt(o),job:o.jobId,support:o.support,customer:o.email,refund:o.refund,sha256:o.sha256,providerError:o.providerError});
    requireThat(confirm===o.number && ['reconcile','refund','validate','canceltest'].includes(action),400,'Confirm the order number.');
    if(action==='validate') {
      requireThat(mode(this.env)==='sandbox' && o.status==='ready' && o.printable,409,'Choose a printable sandbox proof.');
      await this.fulfill.exclusive(o,()=>this.fulfill.validate(o));
      return json({number:o.number,pages:o.pages,validation:o.validation});
    }
    await this.fulfill.exclusive(o,()=>this.fulfill.process(o,action));
    return json(receipt(o));
  }
  async fetch(request) {
    try {
      const path=new URL(request.url).pathname.slice(privatePath.length);
      const [key,action,arg]=(this.ld && path.startsWith('ld/') ? path.slice(3) : path).split('/');
      const get=['GET','HEAD'].includes(request.method);
      if(key==='catalog' && get)return json(this.ld?editions.catalog(this):publicCatalog(this.env,this.settings().paused));
      if(this.ld && key==='start') {
        const body=await input(request);
        requireThat(typeof body.requestId==='string' && uuid.test(body.requestId),400,'Invalid request identifier.');
        return json(receipt(await editions.start(this,body)));
      }
      if(key==='preview') {
        requireThat(this.env.PRESS,503,'The press is offline. Save your selections and try again later.');
        return await this.create(await input(request));
      }
      if(key==='runner')return await this.runner(request,[action,arg,new URL(request.url).pathname.split('/')[6]]);
      if(key==='admin')return await this.admin(request,[action,arg]);
      if(key==='stripe' && request.method==='POST') {
        requireThat(available(this.env),503,'Checkout is unavailable.');
        await this.fulfill.paid(request);
        await this.wake(500);
        return json({received:true});
      }
      if(key==='print' && get) {
        const o=this.rows('WHERE download=?',action||'')[0];
        requireThat(o && active(o) && o.printUntil>Date.now() && ['interior.pdf','cover.pdf'].includes(arg),404,'No such file.');
        return await this.files.get(o,arg.slice(0,-4),request);
      }
      requireThat(/^[a-f0-9]{64}$/.test(key),404,'No such order.');
      const body=get?null:await input(request);
      const o=this.rows('WHERE token=?',key)[0];
      requireThat(o && active(o),404,'The private proof is unavailable or expired.');
      if(!action && get)return json(receipt(o));
      if(get && o.pages && !o.editionFiles) {
        if(action==='page' && /^(cover|[1-9]\d{0,3})$/.test(arg))
          return await this.files.get(o,'pages',request,arg);
        if(['reading.pdf','interior.pdf','cover.pdf'].includes(action))
          return await this.files.get(o,action.slice(0,-4),request);
      }
      if(!body)return json({},404);
      return await this.fulfill.exclusive(o,async()=>{
        if(action==='support') {
          requireThat(typeof body.message==='string' && body.message.trim() && body.message.length<=1500,400,'Check your message.');
          o.support=body.message.trim();this.save(o);return json({saved:true});
        }
        requireThat(available(this.env) && !this.settings().paused,503,this.ld?'Ordering is currently closed.':'Checkout is currently closed. You can still download your proof.');
        if(!this.ld && (action==='quote' || action==='checkout')) {
          // Older tabs predate the mode field and may still say "Test checkout".
          const current=mode(this.env);
          requireThat(body.mode===current || (body.mode===undefined && current==='sandbox'),
            409,'Checkout mode changed. Refresh this page and review the price before continuing.');
        }
        if(action==='quote')return json(await this.fulfill.quote(o,body));
        if(action==='checkout') {
          if(this.ld)await editions.checkFiles(this,o);
          return json(await this.fulfill.checkout(o,body));
        }
        return json({},404);
      });
    } catch(error) {
      if(error instanceof SyntaxError)return json({error:'Invalid input.'},400);
      return json({error:error.status?error.message:'The archive could not complete this request. Try again shortly.'},error.status||500);
    }
  }
  async alarm() {
    const orders=this.rows();
    if(!orders.length)return;
    // Install a watchdog before any remote call. Never repeat an uncertain POST.
    await this.wake(10*minute);
    for(const queued of orders) {
      // Re-read after the previous order’s network calls before acting on
      // payment, refund, lifetime or job status.
      const o=this.byId(queued.id);
      if(!o || this.fulfill.busy.has(o.id))continue;
      if(!active(o)) {
        await this.files.remove(o);
        this.sql.exec('DELETE FROM orders WHERE id=?',o.id);
      } else if(['queued','building'].includes(o.status) &&
        (o.config.revision!==snapshot.revision || (o.attempts>=2 && o.started<Date.now()-10*minute))) {
        o.status='failed';o.message='This snapshot is unavailable. Please generate a fresh proof.';this.save(o);
      } else if(o.paymentIntent && o.mode===mode(this.env) && (o.status==='paid' || (
        o.status==='printing' || (o.status==='shipped' && o.production!=='DELIVERED')
      ) && (!o.pollAt || o.pollAt<Date.now()))) {
        try {await this.fulfill.exclusive(o,()=>this.fulfill.process(o));}
        catch (error) {
          o.providerError=error.status ? error.message : 'Printer response unavailable.';
          o.pollAt=Date.now()+15*minute;
          o.message='Awaiting confirmation from the printer.';
          this.save(o);
        }
      }
    }
    if(this.env.PRESS) {
      const job=this.claim(snapshot.revision);
      if(job) {
        const progress={stage:'connect'};
        try {await this.cloud(job,progress);} catch {
          // During rollout the old renderer returns 409 before accepting any
          // work. A cold start can also fail before the proxy forwards a POST.
          // Keep the same receipt and revision. Never replay an ambiguous POST.
          const refused=progress.stage==='starting' || (progress.stage==='build' && progress.http===409);
          const order=this.leased(job);
          if(refused && Date.now()-order.created<10*minute) {
            order.status='queued';
            order.attempts--;
            order.message='The press is starting up. Your place in line is saved.';
            this.save(order);
            await this.wake(15_000);
            return;
          }
          this.fail(job,progress);
        }
        await this.wake(500);
      }
    }
  }
}
