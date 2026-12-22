import * as vendor from './commerce.js';
import {available,day,mode,requireThat,secret} from './config.js';

const origin='https://history.dog';
export const providerLinks = order => Object.fromEntries(['interior','cover'].map(name=>
  [name, origin+'/api/order/'+(order.editionFiles?'ld/':'')+'print/'+order.printKey+'/'+name+'.pdf']));

function updateJob(o,result) {
  delete o.providerError;
  o.jobId=result.jobId;
  o.production=result.status;
  if(result.delivery)o.delivery=result.delivery;
  if(result.tracking?.length)o.tracking=result.tracking;
  o.status=['SHIPPED','DELIVERED'].includes(result.status)?'shipped':
    ['REJECTED','CANCELED','CANCELLED','ERROR'].includes(result.status)?'problem':'printing';
  o.message=o.status==='problem'?'The printer needs attention. The editor can help with this order.':
    result.status==='UNPAID'?'Payment received. Awaiting payment to the printer by the editor.':
    'Lulu · '+result.status.toLowerCase().replaceAll('_',' ');
  o.pollAt=Date.now()+30*60000;
  if(o.status==='printing') o.printUntil=Date.now()+7*day;
  if(o.status==='shipped') {
    delete o.address;
    o.expires ??= Date.now()+60*day;
    o.pollAt=Date.now()+day/4;
  }
}

// Persist transitions before contacting Stripe or Lulu. The alarm reconciles
// an uncertain Lulu outcome by external_id, never by resubmitting a print.
export class Fulfillment {
  constructor(store, api=vendor) {
    this.store=store;
    this.env=store.env;
    this.api=api;
    this.busy=new Set();
  }
  async exclusive(o,fn) {
    requireThat(!this.busy.has(o.id),409,'This order is being updated. Please wait.');
    this.busy.add(o.id);
    try { return await fn(); } finally { this.busy.delete(o.id); }
  }
  async quote(o,{address,email}) {
    requireThat(o.status==='ready' && o.printable && !o.attempt,409,'Start with a printable proof.');
    requireThat(typeof email==='string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length<=254,400,'Check the email address.');
    await this.validate(o);
    const {config,pages}=o;
    const result=await this.api.quote(this.env,config,pages,address,this.store.settings().policy);
    o.address=Object.fromEntries(['name','street1','street2','city','state_code','postcode','country_code','phone_number']
      .filter(k=>typeof address[k]==='string').map(k=>[k,address[k].trim()]));
    o.email=email.trim();
    o.options=result.options;
    o.quotedAt=Date.now();
    this.store.save(o);
    return result;
  }
  async validate(o,printer=this.env) {
    if(o.editionFiles && o.validation) {
      requireThat(o.mode===mode(printer),409,'Please start a new order.');
      return;
    }
    const api=this.api;
    const {config,pages}=o;
    api.product(config,pages);
    const dims=await api.coverDimensions(printer,config,pages);
    // Lulu reports whole points for some wraps. A half-point rounds up.
    requireThat(['width','height'].every(axis=>Math.abs(dims[axis]-o.cover[axis])<0.5 ||
      (o.editionFiles && dims[axis]===Math.round(o.cover[axis]))),422,
      o.editionFiles ? 'Lulu needs a '+dims.width+' × '+dims.height+' pt wrap.' :
        'The printer requires a different cover size. Please regenerate the proof.');
    if(!o.validation || o.mode!==mode(printer)) {
      // Lulu must be able to fetch these files before validation completes.
      // Persist no stale approval or price when changing provider accounts.
      for(const key of ['validation','options','quotedAt','quote','email','address']) delete o[key];
      o.mode=mode(printer);
      o.printKey=secret(); o.printUntil=Date.now()+7*day;
      this.store.save(o);
      o.validation=await api.validateFiles(printer,config,pages,providerLinks(o));
    }
    this.store.save(o);
  }
  async checkout(o,{option}) {
    requireThat(o.mode===mode(this.env) && o.validation,409,'Request a shipping quote.');
    if(o.checkout && o.status==='checkout') return {url:o.checkout.url};
    requireThat(o.status==='ready',409,'This order has already begun.');
    if(!o.attempt) {
      requireThat(o.quotedAt>Date.now()-15*60000,409,'Please refresh shipping prices.');
      const chosen=o.options.find(x=>x.id===option);
      requireThat(chosen,400,'Choose a shipping method.');
      // Re-price at the printer, using only data stored with the proof.
      const fresh=await this.api.quote(this.env,o.config,o.pages,o.address,this.store.settings().policy);
      o.quote=fresh.options.find(x=>x.id===option);
      requireThat(o.quote && ['bookCents','shippingCents','taxCents','totalCents','currency'].every(k=>o.quote[k]===chosen[k]),
        409,'The price changed. Review the new shipping quote.');
      requireThat(!this.store.settings().paused,503,'New orders are paused.');
      o.attempt=Date.now();
      o.expires=Date.now()+3*day;
      this.store.save(o);
    }
    requireThat(o.attempt>Date.now()-23*3600000 && option===o.quote.id,409,'Check this checkout with the editor.');
    const url=(o.editionFiles?'https://ld0.org':origin)+'/order#order='+o.token;
    o.checkout=await this.api.checkout(this.env,{...o,successUrl:url,cancelUrl:url});
    o.status='checkout';o.message='Awaiting Stripe payment.';
    this.store.save(o);
    return {url:o.checkout.url};
  }
  async paid(request) {
    const event=await this.api.verifyWebhook(this.env,request);
    if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))return;
    const s=event.data.object;
    if(s.payment_status!=='paid')return;
    const o=this.store.byId(s.metadata?.orderId);
    requireThat(o && o.mode===mode(this.env) && s.livemode===(o.mode==='live') &&
      s.id===o.checkout?.id && s.client_reference_id===o.id && s.currency==='usd' &&
      s.amount_total===o.quote?.totalCents && typeof s.payment_intent==='string' &&
      s.payment_intent.startsWith('pi_'),409,'Unmatched checkout session.');
    if(o.paymentIntent)return;
    requireThat(!this.busy.has(o.id),409,'Retry payment confirmation.');
    requireThat(o.status==='checkout',409,'Checkout is not open.');
    o.paymentIntent=s.payment_intent; o.paid=Date.now(); o.status='paid';
    o.expires=null; o.message='Payment received. Preparing the print job.';
    this.store.save(o);
  }
  async process(o,action='poll') {
    requireThat(o.paymentIntent && o.mode===mode(this.env) && available(this.env),409,'Payment or provider settings unavailable.');
    if(action==='canceltest') {
      updateJob(o,await this.api.cancelTest(this.env,o));
    } else if(action==='refund') {
      requireThat(!o.jobId || ['REJECTED','CANCELED','CANCELLED','ERROR'].includes(o.production),409,'Cancel printing at Lulu before refunding.');
      if(o.submitted && !o.jobId) requireThat(!await this.api.findJob(this.env,o.id),409,'Reconcile this print job first.');
      if(o.refund?.status==='succeeded')return;
      o.refunding=true; this.store.save(o);
      o.refund=await this.api.refund(this.env,{id:o.id,paymentIntent:o.paymentIntent});
      o.status=o.refund.status==='succeeded'?'refunded':'problem';
      o.message='Refund · '+o.refund.status;
      if(o.status==='refunded'){o.expires=Date.now()+30*day;delete o.address;}
    } else if(!o.refunding) {
      if(o.jobId) updateJob(o,await this.api.status(this.env,o.jobId));
      else if(o.submitted) {
        const existing=await this.api.findJob(this.env,o.id);
        if(existing)updateJob(o,existing);
        else {o.status='problem';o.message='Print outcome unconfirmed. Please contact the editor.';}
      } else if(o.status==='paid') {
        o.submitted=Date.now(); o.printUntil=Date.now()+7*day;
        o.status='printing';o.message='Sending the approved files to Lulu.';
        this.store.save(o);
        updateJob(o,await this.api.print(this.env,{...o,files:providerLinks(o)}));
      }
    }
    this.store.save(o);
  }
}
