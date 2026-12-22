import {Container} from '@cloudflare/containers';
export {default} from '../worker.js';
export * from '../worker.js';

// Only the orders Worker can reach the renderer. No credentials or network
// access are needed inside it, even for newly approved encyclopedia entries.
export class BookPress extends Container {
  defaultPort = 8080;
  sleepAfter = '2m';
  enableInternet = false;

  async fetch(request) {
    // The Python renderer closes each HTTP/1.0 connection. Tell the proxy
    // before it tries to reuse the completed build's socket for the first PDF.
    const headers = new Headers(request.headers);
    headers.set('Connection', 'close');
    const response = await super.fetch(new Request(request, {headers}));
    // The SDK reports a lost connection as 500. Only retry a file read,
    // before any bytes have reached storage. Never repeat the build POST.
    if (request.method !== 'GET' || response.status !== 500) return response;
    await response.body?.cancel();
    return super.fetch(new Request(request.url, {headers}));
  }
}
