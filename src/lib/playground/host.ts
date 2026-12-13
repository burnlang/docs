/**
 * Runs JavaScript that `burn build --target js` produced, in a browser or a Web Worker instead of Node.js.
 *
 * The generated file expects Node: `require("fs")`, `require("child_process")`, `process` and `Buffer`. This module
 * gives it small stand-ins: output goes to a callback, files live in memory for one run, programs cannot be started,
 * and `process.exit` stops the run. Both the playground's compiler (Burn's own compiler, built for JavaScript) and the
 * programs it compiles run through here.
 */

/** Thrown by `process.exit`; `run` turns it into an exit code. */
export class Exit {
  code: number;
  constructor(code: number) {
    this.code = code;
  }
}

/** Thrown when a program prints more than `maxOutput` characters. */
export class OutputLimit {}

export interface HostOptions {
  /** Receives everything the program prints; `1` is standard output, `2` standard error. */
  write(fd: 1 | 2, text: string): void;
  /** The program's arguments, what `args()` returns. */
  args?: string[];
  /** The text that `input()` and `readStdin()` read. */
  stdin?: string;
  /** Files that exist when the program starts, by absolute path or relative to `cwd`. */
  files?: Record<string, string>;
  /** The working directory; it always exists. */
  cwd?: string;
  /** How many characters the program may print before it is stopped. */
  maxOutput?: number;
  /** Answers `HTTP.request`; without it, requests fail with status 0. */
  http?: (method: string, url: string, body: string, headers: string[]) => [string, string, string];
}

/** A prepared program: call it to run `main`. */
export type Program = () => void;

interface Stat {
  isFile(): boolean;
  isDirectory(): boolean;
}

function nodeError(code: string, what: string, path: string): Error {
  const e = new Error(`${code}: ${what}, '${path}'`) as Error & { code: string };
  e.code = code;
  return e;
}

/** An in-memory file system with the synchronous functions of Node's `fs` that the runtime uses. */
class MemoryFs {
  files = new Map<string, string>();
  dirs = new Set<string>(['/']);
  cwd: string;
  host: Host;

  constructor(cwd: string, host: Host) {
    this.cwd = cwd;
    this.host = host;
    this.mkdirSync(cwd, { recursive: true });
  }

  resolve(p: string): string {
    const parts = (p.startsWith('/') ? p : `${this.cwd}/${p}`).split('/');
    const out: string[] = [];
    for (const part of parts) {
      if (part === '' || part === '.') {
        continue;
      }
      if (part === '..') {
        out.pop();
      } else {
        out.push(part);
      }
    }
    return '/' + out.join('/');
  }

  parent(p: string): string {
    const i = p.lastIndexOf('/');
    return i <= 0 ? '/' : p.slice(0, i);
  }

  writeSync(fd: number, text: string): number {
    this.host.write(fd === 2 ? 2 : 1, String(text));
    return text.length;
  }

  readFileSync(p: string | number): string {
    if (p === 0) {
      return this.host.readAll();
    }
    const at = this.resolve(String(p));
    const text = this.files.get(at);
    if (text === undefined) {
      throw this.dirs.has(at)
        ? nodeError('EISDIR', 'illegal operation on a directory, read', String(p))
        : nodeError('ENOENT', 'no such file or directory, open', String(p));
    }
    return text;
  }

  readSync(): number {
    return 0;
  }

  writeFileSync(p: string, text: string): void {
    const at = this.resolve(p);
    if (!this.dirs.has(this.parent(at))) {
      throw nodeError('ENOENT', 'no such file or directory, open', p);
    }
    if (this.dirs.has(at)) {
      throw nodeError('EISDIR', 'illegal operation on a directory, open', p);
    }
    this.files.set(at, String(text));
  }

  appendFileSync(p: string, text: string): void {
    const at = this.resolve(p);
    this.writeFileSync(p, (this.files.get(at) ?? '') + String(text));
  }

  existsSync(p: string): boolean {
    const at = this.resolve(p);
    return this.files.has(at) || this.dirs.has(at);
  }

  statSync(p: string): Stat {
    const at = this.resolve(p);
    const file = this.files.has(at);
    if (!file && !this.dirs.has(at)) {
      throw nodeError('ENOENT', 'no such file or directory, stat', p);
    }
    return { isFile: () => file, isDirectory: () => !file };
  }

  mkdirSync(p: string, opts?: { recursive?: boolean }): void {
    const at = this.resolve(p);
    if (this.files.has(at)) {
      throw nodeError('EEXIST', 'file already exists, mkdir', p);
    }
    if (!this.dirs.has(this.parent(at))) {
      if (!opts?.recursive) {
        throw nodeError('ENOENT', 'no such file or directory, mkdir', p);
      }
      this.mkdirSync(this.parent(at), opts);
    }
    this.dirs.add(at);
  }

  rmSync(p: string): void {
    const at = this.resolve(p);
    for (const f of [...this.files.keys()]) {
      if (f === at || f.startsWith(at + '/')) {
        this.files.delete(f);
      }
    }
    for (const d of [...this.dirs]) {
      if (d !== '/' && (d === at || d.startsWith(at + '/'))) {
        this.dirs.delete(d);
      }
    }
  }

  renameSync(a: string, b: string): void {
    const from = this.resolve(a);
    const text = this.files.get(from);
    if (text === undefined) {
      throw nodeError('ENOENT', 'no such file or directory, rename', a);
    }
    this.writeFileSync(b, text);
    this.files.delete(from);
  }

  copyFileSync(a: string, b: string): void {
    this.writeFileSync(b, this.readFileSync(a));
  }

  readdirSync(p: string): string[] {
    const at = this.resolve(p);
    if (!this.dirs.has(at)) {
      throw nodeError('ENOENT', 'no such file or directory, scandir', p);
    }
    const prefix = at === '/' ? '/' : at + '/';
    const names = new Set<string>();
    for (const x of [...this.files.keys(), ...this.dirs]) {
      if (x.startsWith(prefix) && x.length > prefix.length) {
        names.add(x.slice(prefix.length).split('/')[0]);
      }
    }
    return [...names];
  }
}

export class Host {
  printed = 0;
  stdinAt = 0;
  fs: MemoryFs;
  opts: HostOptions;

  constructor(opts: HostOptions) {
    this.opts = opts;
    this.fs = new MemoryFs(opts.cwd ?? '/playground', this);
    for (const [path, text] of Object.entries(opts.files ?? {})) {
      const at = this.fs.resolve(path);
      this.fs.mkdirSync(this.fs.parent(at), { recursive: true });
      this.fs.files.set(at, text);
    }
  }

  write(fd: 1 | 2, text: string): void {
    if (text === '') {
      return;
    }
    this.printed += text.length;
    const max = this.opts.maxOutput ?? Infinity;
    if (this.printed > max) {
      throw new OutputLimit();
    }
    this.opts.write(fd, text);
  }

  readAll(): string {
    const text = (this.opts.stdin ?? '').slice(this.stdinAt);
    this.stdinAt = (this.opts.stdin ?? '').length;
    return text;
  }

  readLine(): string {
    const text = this.opts.stdin ?? '';
    if (this.stdinAt >= text.length) {
      return '';
    }
    const end = text.indexOf('\n', this.stdinAt);
    const line = text.slice(this.stdinAt, end < 0 ? text.length : end);
    this.stdinAt = end < 0 ? text.length : end + 1;
    return line.replace(/\r+$/, '');
  }

  sleep(ms: number): void {
    const until = Date.now() + Math.max(0, ms);
    if (typeof SharedArrayBuffer !== 'undefined') {
      try {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Math.max(0, ms));
        return;
      } catch {}
    }
    while (Date.now() < until) {}
  }

  http(method: string, url: string, body: string, headers: string[]): [string, string, string] {
    if (!this.opts.http) {
      return ['0', 'HTTP requests are not available here', ''];
    }
    return this.opts.http(method, url, body, headers);
  }
}

/** Code that runs before `main`: it points the runtime's output, input, sleep and HTTP at the host. */
const PATCH = `
$write = function (s) { __host.write(1, s); };
$flush = function () {};
$readLine = function (prompt) { __host.write(1, prompt); return __host.readLine(); };
$R.Sleep = function (ms) { __host.sleep(ms); return 0; };
$R.HttpRequest = function (m, url, body, headers) { return __host.http(m, url, body, headers); };
`;

/**
 * Turns the JavaScript of a Burn program into a function that runs its `main` with the given host, without running
 * it yet. The same compiled program can be run many times; each run starts its globals again.
 */
export function prepare(js: string, opts: HostOptions): { run: Program; host: Host } {
  const code = js.replace(/^#![^\n]*\n/, '');
  const at = code.lastIndexOf('\ntry {\n');
  if (at < 0) {
    throw new Error('this does not look like JavaScript from the Burn compiler');
  }
  const host = new Host(opts);
  const process = {
    argv: ['node', 'main.js', ...(opts.args ?? [])],
    env: {} as Record<string, string>,
    platform: 'browser',
    cwd: () => host.fs.cwd,
    chdir: (p: string) => {
      const to = host.fs.resolve(p);
      if (!host.fs.dirs.has(to)) {
        throw nodeError('ENOENT', 'no such file or directory, chdir', p);
      }
      host.fs.cwd = to;
    },
    exit: (code: number) => {
      throw new Exit(code ?? 0);
    },
    hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) },
    stdout: { write: (s: string) => host.write(1, String(s)) },
    stderr: { write: (s: string) => host.write(2, String(s)) }
  };
  const childProcess = {
    execFileSync: () => {
      throw new Error('programs cannot be started here');
    },
    spawnSync: () => ({ error: new Error('programs cannot be started here') })
  };
  const require = (name: string): unknown => {
    if (name === 'fs') {
      return host.fs;
    }
    if (name === 'child_process') {
      return childProcess;
    }
    throw new Error(`cannot load the Node.js module ${name}`);
  };
  const Buffer = {
    alloc: (n: number) => new Uint8Array(n),
    from: (bytes: number[]) => ({ toString: () => new TextDecoder().decode(Uint8Array.from(bytes)) })
  };
  const body = code.slice(0, at) + PATCH + 'return function () {' + code.slice(at) + '\n};';
  const factory = new Function('require', 'process', 'Buffer', '__host', body) as (...a: unknown[]) => Program;
  return { run: factory(require, process, Buffer, host), host };
}

/** How a run ended: its exit code, or why it was stopped. */
export interface Ending {
  code: number;
  stopped?: 'output';
  error?: string;
}

/** Runs a prepared program to the end and says how it ended; output has gone to `write` on the way. */
export function finish(run: Program): Ending {
  try {
    run();
    return { code: 0 };
  } catch (e) {
    if (e instanceof Exit) {
      return { code: e.code };
    }
    if (e instanceof OutputLimit) {
      return { code: 1, stopped: 'output' };
    }
    if (e instanceof RangeError) {
      return { code: 1, error: 'runtime error: stack overflow (recursion is too deep)' };
    }
    return { code: 1, error: `internal error: ${e instanceof Error ? e.message : String(e)}` };
  }
}
