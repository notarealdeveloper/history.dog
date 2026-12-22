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
    // A cold instance can take longer than the SDK's default eight seconds.
    // Wait before forwarding any build data. Never resubmit an uncertain POST.
    const building = request.method === 'POST' && new URL(request.url).pathname === '/build';
    if (building && (!this.ctx.container.running || (await this.getState()).status !== 'healthy')) {
      try {
        await this.startAndWaitForPorts({
          ports: this.defaultPort,
          cancellationOptions: {abort:request.signal, instanceGetTimeoutMS:45_000,
            portReadyTimeoutMS:75_000, waitInterval:750}
        });
      } catch {
        return new Response(null, {status:503,headers:{'X-Press-Status':'not-forwarded'}});
      }
    }
    // The Python renderer closes each HTTP/1.0 connection. Tell the proxy
    // before it tries to reuse the completed build's socket for the first PDF.
    const headers = new Headers(request.headers);
    headers.set('Connection', 'close');
    const response = await super.fetch(new Request(request, {headers}));
    // The queue runs one build at a time. The renderer
    // refuses a different revision before touching the job. Retire the stale
    // process now, or each retry resets its two-minute idle timer.
    if (building && response.status === 409) {
      await response.arrayBuffer().catch(() => {});
      try { await this.destroy(); } catch { /* The process may already be gone. */ }
      return new Response(null, {status:409});
    }
    // The SDK reports a lost connection as 500. Only retry a file read,
    // before any bytes have reached storage. Never repeat the build POST.
    if (request.method !== 'GET' || response.status !== 500) return response;
    await response.body?.cancel();
    return super.fetch(new Request(request.url, {headers}));
  }
}
