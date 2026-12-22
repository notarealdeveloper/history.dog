import snapshot from '../build/approved.json' with {type:'json'};
import {products} from './commerce.js';

export {snapshot};
export const day = 86400000;
export const today = () => new Date().toISOString().slice(0,10);
export const id = () => crypto.randomUUID();
export const secret = () => id().replaceAll('-','') + id().replaceAll('-','');
export function requireThat(ok, status, message) {
  if (!ok) throw Object.assign(new Error(message), {status});
}
export function configuration(raw) {
  requireThat(raw && typeof raw === 'object' && !Array.isArray(raw),400,'Choose a book configuration.');
  requireThat(!raw.revision || raw.revision === snapshot.revision,409,'The archive has a new edition. Please refresh the page.');
  const config = {revision:snapshot.revision};
  for (const key of ['narrative','photographs','diaries','comics']) {
    config[key] = Object.hasOwn(raw,key) ? raw[key] : true;
    requireThat(typeof config[key] === 'boolean',400,'Check your selection.');
  }
  const approved = snapshot.subjects.map(s=>s.id);
  const chosen = raw.encyclopedia === undefined ? approved : raw.encyclopedia;
  requireThat(Array.isArray(chosen) && chosen.every(s=>approved.includes(s)),400,'Choose approved articles only.');
  config.encyclopedia = approved.filter(s=>chosen.includes(s));
  requireThat(config.encyclopedia.length || Object.values(config).includes(true),400,'Choose at least one section or article.');
  for (const [name,max] of Object.entries({recipient:80,dedication:480,inscription:200,subtitle:100})) {
    const value = raw[name] ?? '';
    requireThat(typeof value === 'string' && !/[\u0000-\u0009\u000b\u000c\u000e-\u001f\u007f\p{Cs}]/u.test(value)
      && [...value].length<=max,400,'Check the '+name+' text and length.');
    config[name]=value.normalize('NFC').replace(/\r\n?/g,'\n').trim();
  }
  config.cover=raw.cover ?? 'original';
  requireThat(snapshot.covers.some(c=>c.id===config.cover),400,'Choose an available cover.');
  config.binding=raw.binding ?? 'hardcover';
  config.color=raw.color ?? 'premium';
  config.finish=raw.finish ?? 'matte';
  requireThat(products.some(p=>['binding','color','finish'].every(k=>config[k]===p[k])),400,'Unsupported printing combination.');
  config.quantity=raw.quantity ?? 1;
  requireThat(Number.isInteger(config.quantity) && config.quantity>=1 && config.quantity<=25,400,'Choose 1 to 25 copies.');
  return config;
}

export function mode(env) {
  if (env.ORDER_MODE === 'live' && env.LIVE_ORDERS === 'approved') return 'live';
  return env.ORDER_MODE === 'sandbox' ? 'sandbox' : 'proof';
}
const providers = ['STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','LULU_CLIENT_KEY',
  'LULU_CLIENT_SECRET','LULU_CONTACT_EMAIL'];

// Worker secrets survive subsequent releases. Keep the local publisher and a
// newly provisioned cloud press in sandbox until both live switches are set.
export function orderEnvironment(bindings) {
  const env = {...bindings, ORDER_MODE:bindings.ORDER_MODE ?? bindings.DEFAULT_ORDER_MODE};
  for (const name of providers) {
    if (env.ORDER_MODE==='live') env[name]=bindings['LIVE_'+name];
    delete env['LIVE_'+name];
  }
  return env;
}

export function available(env) {
  const shop=mode(env);
  if(shop==='proof' || !providers.every(name=>!!env[name])) return false;
  const prefix=shop==='live'?'live':'test';
  return new RegExp('^(sk|rk)_'+prefix+'_').test(env.STRIPE_SECRET_KEY)
    && env.STRIPE_WEBHOOK_SECRET.startsWith('whsec_');
}

export function publicCatalog(env,paused) {
  return {...snapshot, products, mode:mode(env), ordering:!paused && available(env), generating:!!env.PRESS,
    contact:env.ORDER_CONTACT || '', editionDate:today()};
}
