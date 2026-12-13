/** Starts the playground's worker, sends it programs and stops runaway ones by replacing the worker. */
import type { Diagnostic, FromWorker, ToWorker } from './protocol.ts';

export interface RunHandlers {
  compiled(ok: boolean, diags: Diagnostic[], ms: number): void;
  output(chunks: { fd: 1 | 2; text: string }[]): void;
  done(code: number, ms: number, stopped?: 'output', error?: string): void;
  failed(message: string): void;
}

export class Runner {
  private worker: Worker | null = null;
  private next = 1;
  private current: { id: number; handlers: RunHandlers } | null = null;
  ready = false;
  onready: (() => void) | null = null;
  onfail: ((message: string) => void) | null = null;

  constructor(private compilerUrl: string) {}

  start() {
    this.ready = false;
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<FromWorker>) => this.receive(event.data);
    worker.onerror = (event) => {
      event.preventDefault();
      this.onfail?.(`the playground stopped working: ${event.message || 'unknown error'}`);
    };
    this.send(worker, { type: 'load', url: this.compilerUrl });
    this.worker = worker;
  }

  private send(worker: Worker, message: ToWorker) {
    worker.postMessage(message);
  }

  private receive(message: FromWorker) {
    if (message.type === 'ready') {
      this.ready = true;
      this.onready?.();
      return;
    }
    if (message.type === 'error' && message.id === -1) {
      this.onfail?.(message.message);
      return;
    }
    const run = this.current;
    if (!run || run.id !== message.id) {
      return;
    }
    switch (message.type) {
      case 'compiled':
        run.handlers.compiled(message.ok, message.diags, message.ms);
        if (!message.ok) {
          this.current = null;
        }
        break;
      case 'output':
        run.handlers.output(message.chunks);
        break;
      case 'done':
        this.current = null;
        run.handlers.done(message.code, message.ms, message.stopped, message.error);
        break;
      case 'error':
        this.current = null;
        run.handlers.failed(message.message);
        break;
    }
  }

  /** Compiles and runs `source`; the handlers hear about it until it ends or `stop` is called. */
  run(source: string, args: string[], stdin: string, handlers: RunHandlers) {
    if (!this.worker) {
      this.start();
    }
    const id = this.next++;
    this.current = { id, handlers };
    this.send(this.worker!, { type: 'run', id, source, args, stdin });
  }

  /** Stops the running program by terminating the worker, and starts a fresh one. */
  stop() {
    this.current = null;
    this.worker?.terminate();
    this.worker = null;
    this.start();
  }

  dispose() {
    this.current = null;
    this.worker?.terminate();
    this.worker = null;
  }
}
