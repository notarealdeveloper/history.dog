import {uploadPhoto} from './photos.js';
import {orderRoute} from './orders/worker.js';
export {Orders} from './orders/worker.js';
import {authEnabled, Encyclopedia} from './encyclopedia.js';
export {Encyclopedia};
import {Papers} from './papers.js';
import groupAlbums from './book/group-albums.json' with {type:'json'};
import {proposal} from './site/edit-request.js';

const origin = 'https://history.dog';
// Midnight after Christmas Day in Waxhaw, NC. Only the suggestion form has a deadline.
const closesAt = '2026-12-26T05:00:00Z';
const reply = (status, body) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}});

// Use the connection information supplied by Cloudflare. Never save an address,
// coordinates or the original user agent with a suggestion.
function localReader(request, env) {
  const ip = request.headers.get('CF-Connecting-IP');
  const {country, regionCode, city, postalCode} = request.cf || {};
  return Boolean(ip && env.EDIT_NETWORKS?.split(',').includes(ip)) ||
    (country === 'US' && regionCode === 'NC' &&
      (city?.toLowerCase() === 'waxhaw' || postalCode === '28173'));
}

function device(request) {
  const ua = request.headers.get('User-Agent') || '';
  const type = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' :
    /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' :
    /Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  const browser = /Edg[AiOS]*\//.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' :
    /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  return [type, browser].filter(Boolean).join(' · ') || 'Unknown device';
}

async function readInput(request, limit=16384) {
  if (!request.body || Number(request.headers.get('Content-Length')) > limit) return null;
  const decoder = new TextDecoder();
  let size = 0, text = '';
  for await (const chunk of request.body) {
    if ((size += chunk.length) > limit) return null;
    text += decoder.decode(chunk, {stream:true});
  }
  return JSON.parse(text + decoder.decode());
}

// A public name is an address for the existing article, never its database ID.
// Fetch extensionless asset paths so Cloudflare serves HTML without redirecting
// back to the old name. Browsers must recheck redirects after every rename.
async function wikiPage(request, url, env) {
  const match = url.pathname.match(/^\/wiki\/([a-z0-9-]+)(?:\.html|\/)?$/i);
  if (!match || !env.WIKI) return env.ASSETS.fetch(request);
  let segment = match[1].toLowerCase();
  if (Object.hasOwn(groupAlbums, segment)) {
    const file = groupAlbums[segment].groupPhoto;
    url.pathname = '/wiki/unidentified';
    url.searchParams.set('photo', file);
    url.hash = file;
    return Response.redirect(url.href, 302);
  }
  if (segment === 'unidentified' && ['pasture-horses.webp', 'foal.webp'].includes(url.searchParams.get('photo')))
    return new Response('This photograph has been removed.', {status:410});
  if (segment === 'entry') {
    const id = url.searchParams.get('id');
    if (!/^entry-[a-z-]+$/.test(id)) return env.ASSETS.fetch(request);
    segment = id;
    url.searchParams.delete('id');
  }
  const result = await env.WIKI.getByName('family').fetch(url.origin + '/resolve/' + segment);
  if (!result.ok) return env.ASSETS.fetch(request);
  const {path, asset, file} = await result.json();
  if (url.pathname !== '/wiki/' + path) {
    url.pathname = '/wiki/' + path;
    if (file) {
      url.searchParams.set('photo', file);
      url.hash = file;
    }
    return new Response(null, {status:302, headers:{Location:url.href, 'Cache-Control':'no-store'}});
  }
  url.pathname = '/wiki/' + asset;
  return env.ASSETS.fetch(new Request(url, request));
}

async function wiki(request, url, env) {
  const {pathname, origin:site} = url;
  if (site !== origin && !['127.0.0.1', 'localhost'].includes(url.hostname)) return reply(403, {});
  const authorization = request.headers.get('Authorization');
  const papers = pathname === '/api/wiki/papers' || pathname.startsWith('/api/wiki/papers/');
  const book = papers ? env.SUGGESTIONS.getByName('papers') : env.WIKI.getByName('family');
  if (request.method === 'GET') {
    if (pathname === '/api/wiki/export.json' &&
        (!env.WIKI_EXPORT_KEY || authorization !== 'Bearer ' + env.WIKI_EXPORT_KEY))
      return reply(403, {error:'Export key required.'});
    return book.fetch(url.href);
  }
  const editable = papers ? /^\/api\/wiki\/papers\/(?:about|(?:story|hero)\/[a-z-]+)$/ : /^\/api\/wiki\/[a-z0-9-]+$/;
  if (request.method !== 'POST' || !editable.test(pathname)) return reply(405, {});
  if (request.headers.get('Origin') !== site) return reply(403, {error:'Save from the page you are editing.'});
  const photo = pathname === '/api/wiki/photos';
  const mediaType = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  if (mediaType !== (photo ? 'image/jpeg' : 'application/json'))
    return reply(415, {error:photo ? 'Choose a JPEG photograph.' : 'Send JSON.'});
  const {success} = await env.WIKI_LIMIT.limit({key:request.headers.get('CF-Connecting-IP') || 'local'});
  if (!success) return reply(429, {error:'Please wait a minute before saving again.'});
  if (authEnabled(env) &&
      (!env.WIKI_USERNAME || !env.WIKI_PASSWORD ||
       authorization !== 'Basic ' + btoa(env.WIKI_USERNAME + ':' + env.WIKI_PASSWORD)))
    return reply(401, {error:'Check the editing username and password.'});
  if (photo) return uploadPhoto(request, book);
  const input = await readInput(request, 65536).catch(() => null);
  if (!input || typeof input !== 'object') return reply(400, {error:'Check the length and format of the revision.'});
  return book.fetch(url.href, {method:'POST', body:JSON.stringify(input)});
}

// Use separate Durable Object instances for private suggestions and public papers.
// The named inbox and its existing records remain available to the relay.
export class Suggestions {
  constructor(ctx, env) {
    this.papers = new Papers(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS edits (id TEXT PRIMARY KEY, record TEXT, public INTEGER, issue INTEGER)');
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === '/api/wiki/papers' || path.startsWith('/api/wiki/papers/')) return this.papers.fetch(request);
    if (path === '/save') {
      const record = await request.json();
      this.sql.exec('INSERT INTO edits(id,record,public) VALUES (?,?,?)',
        record.id, JSON.stringify(record), Number(record.publicIssue));
      return reply(201, {saved:true, publicIssue:record.publicIssue});
    }
    if (request.method === 'POST') {
      const {id, issue} = await request.json();
      if (typeof id !== 'string' || !Number.isSafeInteger(issue) || issue < 1) return reply(400, {});
      const rows = this.sql.exec('UPDATE edits SET issue = ? WHERE id = ? AND public = 1 AND (issue IS NULL OR issue = ?) RETURNING id', issue, id, issue);
      return reply([...rows].length ? 200 : 409, {});
    }
    const filter = path === '/queue' ? 'WHERE public = 1 AND issue IS NULL ORDER BY rowid LIMIT 4' : 'ORDER BY rowid';
    const rows = this.sql.exec('SELECT record,issue FROM edits ' + filter);
    return reply(200, {closed:Date.now() >= Date.parse(closesAt), items:Array.from(rows, row => ({...JSON.parse(row.record), issue:row.issue}))});
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if ((url.pathname === '/tetris' || url.pathname === '/tetris/') && ['GET','HEAD'].includes(request.method))
      return Response.redirect('https://thedynamiclinker.com/yhwh/ios/touchris-2/', 302);
    if ((url.pathname === '/loom' || url.pathname === '/loom/') && ['GET','HEAD'].includes(request.method))
      return Response.redirect('https://thedynamiclinker.com/yhwh/ios/dos/runtime/?launch=loom', 302);
    if ((url.pathname === '/roxy' || url.pathname === '/roxy/') && ['GET','HEAD'].includes(request.method)) {
      url.pathname = '/wiki/roxy-keller-wilkes';
      return Response.redirect(url.href, 302);
    }
    if (url.pathname.startsWith('/wiki/') && ['GET','HEAD'].includes(request.method))
      return wikiPage(request, url, env);
    if (url.pathname.startsWith('/api/order/')) return orderRoute(request,env);
    if (url.pathname === '/api/wiki' || url.pathname.startsWith('/api/wiki/')) return wiki(request, url, env);
    if (url.pathname !== '/api/edits') return env.ASSETS.fetch(request);
    if (url.origin !== origin) return reply(403, {error:'Open history.dog to send a suggestion.'});
    const inbox = env.SUGGESTIONS?.getByName('archive');
    if (url.search === '?queue' || url.search === '?review') {
      if (!env.EDIT_INBOX_KEY || request.headers.get('Authorization') !== 'Bearer ' + env.EDIT_INBOX_KEY)
        return reply(403, {});
      if (!inbox) return reply(503, {});
      if (request.method === 'GET') return inbox.fetch('https://inbox/' + url.search.slice(1));
      if (request.method !== 'POST' || url.search !== '?review') return reply(405, {});
      const ack = await readInput(request).catch(() => null);
      if (!ack) return reply(400, {});
      return inbox.fetch('https://inbox/review', {method:'POST', body:JSON.stringify(ack)});
    }

    const open = Date.now() < Date.parse(closesAt) && Boolean(inbox && env.EDIT_LIMIT && env.EDIT_INBOX_KEY);
    const publicIssue = open && localReader(request, env);
    if (request.method === 'GET') return reply(200, {open, closesAt, publicIssue});
    if (request.method !== 'POST') return reply(405, {error:'Use POST to send a suggestion.'});
    if (!open) return reply(410, {error:'Suggestions have closed.'});
    if (request.headers.get('Origin') !== origin) return reply(403, {error:'Open history.dog to send a suggestion.'});
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || ''))
      return reply(415, {error:'Send JSON.'});
    const {success} = await env.EDIT_LIMIT.limit({key:'history.dog:edits'});
    if (!success) return reply(429, {error:'Please wait a minute before sending another suggestion.'});
    const input = await readInput(request).catch(() => null);
    if (!input) return reply(400, {error:'Check the length and format of your suggestion.'});
    const catalog = await env.ASSETS.fetch(origin + '/edit-catalog.json');
    if (!catalog.ok) return reply(503, {error:'The text is being updated. Please try again shortly.'});
    let record;
    try { record = proposal(await catalog.json(), input); }
    catch (error) { return reply(400, {error:error.message}); }
    // A connection change after a private preview must never turn it into a public post.
    record.publicIssue = publicIssue && input.publicIssue === true;
    record.device = record.publicIssue ? device(request) : '';
    record.id = crypto.randomUUID();
    record.created = new Date().toISOString();
    return inbox.fetch('https://inbox/save', {method:'POST', body:JSON.stringify(record)})
      .catch(() => reply(503, {error:'Unable to save your suggestion. Please try again.'}));
  }
};
