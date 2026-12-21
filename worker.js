import {proposal, repository} from './site/edit-request.js';

const origin = 'https://history.dog';
const reply = (status, body) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}});

async function readInput(request) {
  const max = 16384;
  if (Number(request.headers.get('Content-Length')) > max) return null;
  const decoder = new TextDecoder();
  let size = 0, text = '';
  for await (const chunk of request.body) {
    if ((size += chunk.length) > max) return null;
    text += decoder.decode(chunk, {stream:true});
  }
  return JSON.parse(text + decoder.decode());
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/edits') return env.ASSETS.fetch(request);

    const direct = Boolean(url.origin === origin && env.GITHUB_ISSUES_TOKEN && env.EDIT_LIMIT);
    if (request.method === 'GET') return reply(200, {direct});
    if (request.method !== 'POST') return reply(405, {error:'Use POST to send a suggestion.'});
    if (url.origin !== origin || request.headers.get('Origin') !== origin)
      return reply(403, {error:'Open history.dog to send a suggestion.'});
    if (!direct) return reply(503, {error:'Please finish on GitHub.'});
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || ''))
      return reply(415, {error:'Expected JSON.'});

    // A small family archive needs very few submissions per minute. Key the
    // shared quota to the route, without collecting identifying information.
    const {success} = await env.EDIT_LIMIT.limit({key:'history.dog:edits'});
    if (!success) return reply(429, {error:'Please wait a minute before sending another suggestion.'});

    const input = await readInput(request).catch(() => null);
    if (!input) return reply(400, {error:'Check the suggestion and try again.'});
    const catalog = await env.ASSETS.fetch(origin + '/edit-catalog.json');
    if (!catalog.ok) return reply(503, {error:'The text is being updated. Please try again shortly.'});
    const pages = await catalog.json();
    let issue;
    try { issue = proposal(pages, input); }
    catch (error) { return reply(400, {error:error.message}); }

    // Only this endpoint receives the token. No repository updates or merges.
    const created = await fetch('https://api.github.com/repos/' + repository + '/issues', {
      method:'POST', redirect:'error',
      headers:{
        'Authorization':'Bearer ' + env.GITHUB_ISSUES_TOKEN,
        'Content-Type':'application/json', 'Accept':'application/vnd.github+json',
        'User-Agent':'history.dog'
      },
      body:JSON.stringify(issue)
    }).catch(() => null);
    if (created && created.status >= 400 && created.status < 500)
      return reply(503, {error:'Please finish on GitHub.'});
    const number = created?.status === 201
      ? await created.json().then(data => data.number).catch(() => null)
      : null;
    if (!Number.isSafeInteger(number) || number < 1)
      return reply(502, {error:'Delivery unconfirmed. Check the issue list before resending.'});
    return reply(201, {number});
  }
};
