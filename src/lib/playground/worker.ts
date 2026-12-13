/**
 * The playground's Web Worker: it loads Burn's compiler (built for JavaScript), compiles programs with it and runs
 * them, sending their output back while they run. The page stops a program by terminating the worker.
 */
import { finish, prepare, type Host, type Program } from './host.ts';
import type { Diagnostic, FromWorker, ToWorker } from './protocol.ts';

const scope = self as unknown as {
  postMessage(message: FromWorker): void;
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null;
};

const SOURCE = '/compiler/main.bn';
const MAX_OUTPUT = 1_000_000;

let compiler: Promise<{ run: Program; host: Host; output: string[] }> | null = null;

function post(message: FromWorker): void {
  scope.postMessage(message);
}

async function load(url: string): Promise<{ run: Program; host: Host; output: string[] }> {
  const started = performance.now();
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`cannot load the compiler (${response.status})`);
  }
  const output: string[] = [];
  const { run, host } = prepare(await response.text(), {
    args: [SOURCE],
    write: (_fd, text) => output.push(text)
  });
  post({ type: 'ready', ms: performance.now() - started });
  return { run, host, output };
}

interface Compiled {
  ok: boolean;
  js: string | null;
  diags: Diagnostic[];
}

function http(method: string, url: string, body: string, headers: string[]): [string, string, string] {
  try {
    const request = new XMLHttpRequest();
    request.open(method.toUpperCase(), url, false);
    for (const header of headers) {
      const colon = header.indexOf(':');
      if (colon > 0) {
        try {
          request.setRequestHeader(header.slice(0, colon).trim(), header.slice(colon + 1).trim());
        } catch {}
      }
    }
    request.send(body.length > 0 ? body : null);
    return [String(request.status), request.responseText, request.getAllResponseHeaders().trim().replace(/\r\n/g, '\n')];
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return ['0', `the browser blocked the request (the server must allow requests from other sites): ${why}`, ''];
  }
}

async function run(message: Extract<ToWorker, { type: 'run' }>): Promise<void> {
  const { id } = message;
  if (!compiler) {
    post({ type: 'error', id, message: 'the compiler is not loaded' });
    return;
  }
  let c: Awaited<typeof compiler>;
  try {
    c = await compiler;
  } catch (e) {
    post({ type: 'error', id, message: e instanceof Error ? e.message : String(e) });
    return;
  }
  const compileStart = performance.now();
  c.host.fs.files.set(SOURCE, message.source);
  c.output.length = 0;
  const ending = finish(c.run);
  let result: Compiled;
  try {
    result = JSON.parse(c.output.join('')) as Compiled;
  } catch {
    post({ type: 'error', id, message: `the compiler stopped: ${ending.error ?? `exit code ${ending.code}`}` });
    return;
  }
  post({ type: 'compiled', id, ok: result.ok, diags: result.diags, ms: performance.now() - compileStart });
  if (!result.ok || result.js === null) {
    return;
  }

  let pending: { fd: 1 | 2; text: string }[] = [];
  let pendingSize = 0;
  let lastSent = performance.now();
  const flush = () => {
    if (pending.length > 0) {
      post({ type: 'output', id, chunks: pending });
      pending = [];
      pendingSize = 0;
    }
    lastSent = performance.now();
  };
  const runStart = performance.now();
  let ended;
  try {
    const program = prepare(result.js, {
      args: message.args,
      stdin: message.stdin,
      files: { 'main.bn': message.source },
      maxOutput: MAX_OUTPUT,
      http,
      write: (fd, text) => {
        const last = pending[pending.length - 1];
        if (last && last.fd === fd) {
          last.text += text;
        } else {
          pending.push({ fd, text });
        }
        pendingSize += text.length;
        if (pendingSize > 16384 || performance.now() - lastSent > 50) {
          flush();
        }
      }
    });
    ended = finish(program.run);
  } catch (e) {
    ended = { code: 1, error: `internal error: ${e instanceof Error ? e.message : String(e)}` };
  }
  flush();
  post({ type: 'done', id, ...ended, ms: performance.now() - runStart });
}

scope.onmessage = (event) => {
  const message = event.data;
  if (message.type === 'load') {
    compiler ??= load(message.url);
    compiler.catch((e) => post({ type: 'error', id: -1, message: e instanceof Error ? e.message : String(e) }));
  } else if (message.type === 'run') {
    void run(message);
  }
};
