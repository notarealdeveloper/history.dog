import {Container} from '@cloudflare/containers';
export {default} from '../worker.js';
export * from '../worker.js';

// Only the orders Worker can reach the renderer. No credentials or network
// access are needed inside it, even for newly approved encyclopedia entries.
export class BookPress extends Container {
  defaultPort = 8080;
  sleepAfter = '2m';
  enableInternet = false;
}
