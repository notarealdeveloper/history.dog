// Capture the public HTML with an isolated headless browser. Chrome's local
// debugging pipe needs no driver, npm packages or open network port.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {StringDecoder} from 'node:string_decoder';

function browser(profile) {
  const commands = process.env.CHROME ? [process.env.CHROME] : [
    'google-chrome', 'chromium', 'chromium-browser', 'google-chrome-stable',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const command of commands) {
    const chrome = spawn(command, ['--headless', '--remote-debugging-pipe',
      '--user-data-dir='+profile, '--disable-background-networking', '--no-first-run',
      '--hide-scrollbars', '--disable-gpu'], {stdio:['ignore','ignore','ignore','pipe','pipe']});
    chrome.on('error', () => {});
    if (chrome.pid) return chrome;
  }
  throw Error('Install Chrome or Chromium, or set CHROME to its executable path.');
}

// Chrome sends UTF-8 JSON messages separated by a null byte, including events.
function connection(chrome) {
  let id = 0, buffer = '';
  const decoder = new StringDecoder('utf8');
  const pending = new Map();
  chrome.stdio[4].on('data', chunk => {
    const messages = (buffer + decoder.write(chunk)).split('\0');
    buffer = messages.pop();
    for (const message of messages) {
      const reply = JSON.parse(message);
      const key = reply.id ?? reply.method;
      pending.get(key)?.(reply);
      pending.delete(key);
    }
  });
  chrome.on('exit', () => {
    for (const finish of pending.values()) finish({error:{message:'Chrome exited during capture'}});
  });
  const receive = key => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('No response from Chrome for '+key)), 20000);
    pending.set(key, reply => {
      clearTimeout(timeout);
      if (reply.error) reject(Error(reply.error.message));
      else resolve(reply.result);
    });
  });
  const send = (method, params={}, sessionId) => {
    const result = receive(++id);
    chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0');
    return result;
  };
  return {send,receive};
}

export async function withTab(run) {
  const profile = mkdtempSync(join(tmpdir(),'history-dog-'));
  try {
    const chrome = browser(profile);
    try {
      const {send,receive} = connection(chrome);
      const {targetId} = await send('Target.createTarget',{url:'about:blank'});
      const {sessionId} = await send('Target.attachToTarget',{targetId,flatten:true});
      const tab = (method,params) => send(method,params,sessionId);
      await tab('Page.enable');
      return await run(tab,receive);
    } finally {
      if (chrome.exitCode === null && chrome.signalCode === null) {
        const closed = once(chrome,'exit');
        chrome.kill();
        await closed;
      }
    }
  } finally {
    rmSync(profile,{recursive:true,force:true,maxRetries:3});
  }
}
