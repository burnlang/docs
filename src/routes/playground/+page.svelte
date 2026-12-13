<script lang="ts">
  import { asset, resolve } from '$app/paths';
  import { onMount } from 'svelte';
  import Editor from '#lib/playground/Editor.svelte';
  import { Runner } from '#lib/playground/client.ts';
  import compiler from '#lib/playground/compiler.json';
  import { examples } from '#lib/playground/examples.ts';
  import type { Diagnostic } from '#lib/playground/protocol.ts';
  import { decodeProgram, encodeProgram } from '#lib/playground/share.ts';

  const TIME_LIMIT = 10_000;
  const DRAFT = 'playground:draft';

  type Status = 'loading' | 'ready' | 'running' | 'finished' | 'failed';

  let source = $state(examples[0].code);
  let args = $state('');
  let stdin = $state('');
  let exampleId = $state(examples[0].id);
  let status = $state<Status>('loading');
  let diags = $state<Diagnostic[]>([]);
  let chunks = $state<{ fd: 1 | 2; text: string }[]>([]);
  let summary = $state('');
  let failure = $state('');
  let shareLabel = $state('Share');
  let mac = $state(false);
  let editor: Editor | undefined = $state();
  let outputBox: HTMLElement | undefined = $state();
  let runner: Runner | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let loadedFromLink = false;

  let errors = $derived(diags.filter((d) => d.severity === 'error').length);
  let runtimeAt = $derived.by(() => {
    const err = chunks
      .filter((c) => c.fd === 2)
      .map((c) => c.text)
      .join('');
    const m = /--> main\.bn:(\d+):(\d+)/.exec(err);
    return m ? { line: Number(m[1]), col: Number(m[2]) } : null;
  });

  onMount(() => {
    mac = /Mac|iPhone|iPad/.test(navigator.platform);
    runner = new Runner(`${asset('playground/burn-compiler.js')}?v=${compiler.hash}`);
    runner.onready = () => {
      if (status === 'loading') {
        status = 'ready';
      }
    };
    runner.onfail = (message) => {
      status = 'failed';
      failure = message;
    };
    runner.start();
    (async () => {
      const linked = await decodeProgram(location.hash);
      if (linked !== null) {
        source = linked;
        loadedFromLink = true;
        exampleId = examples.find((e) => e.code === linked)?.id ?? '';
        return;
      }
      try {
        const draft = localStorage.getItem(DRAFT);
        if (draft) {
          source = draft;
          exampleId = examples.find((e) => e.code === draft)?.id ?? '';
        }
      } catch {}
    })();
    return () => runner?.dispose();
  });

  let lastSaved = '';
  $effect(() => {
    const text = source;
    if (text === lastSaved) {
      return;
    }
    if (lastSaved !== '' && loadedFromLink && location.hash.includes('code=')) {
      history.replaceState(history.state, '', location.pathname + location.search);
      loadedFromLink = false;
    }
    lastSaved = text;
    try {
      localStorage.setItem(DRAFT, text);
    } catch {}
  });

  function pickExample(id: string) {
    const example = examples.find((e) => e.id === id);
    if (example) {
      source = example.code;
      diags = [];
    }
  }

  function splitArgs(text: string): string[] {
    const out: string[] = [];
    const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
    let m;
    while ((m = re.exec(text))) {
      out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : (m[2] ?? m[3]));
    }
    return out;
  }

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function scrollOutput() {
    requestAnimationFrame(() => {
      if (outputBox) {
        outputBox.scrollTop = outputBox.scrollHeight;
      }
    });
  }

  function run() {
    if (!runner || status === 'running') {
      return;
    }
    status = 'running';
    diags = [];
    chunks = [];
    summary = '';
    failure = '';
    let compileMs = 0;
    clearTimer();
    timer = setTimeout(() => {
      runner?.stop();
      status = 'finished';
      summary = `Stopped after ${TIME_LIMIT / 1000} seconds`;
    }, TIME_LIMIT);
    runner.run(source, splitArgs(args), stdin, {
      compiled(ok, found, ms) {
        diags = found;
        compileMs = ms;
        if (!ok) {
          clearTimer();
          status = 'finished';
          const n = found.filter((d) => d.severity === 'error').length;
          summary = n === 1 ? 'Did not compile: 1 error' : `Did not compile: ${n} errors`;
        }
      },
      output(more) {
        const next = chunks.slice();
        for (const c of more) {
          const last = next[next.length - 1];
          if (last && last.fd === c.fd) {
            next[next.length - 1] = { fd: c.fd, text: last.text + c.text };
          } else {
            next.push(c);
          }
        }
        chunks = next;
        scrollOutput();
      },
      done(code, ms, stopped, error) {
        clearTimer();
        status = 'finished';
        if (error) {
          chunks = [...chunks, { fd: 2, text: error + '\n' }];
        }
        const times = `compiled in ${Math.round(compileMs)} ms, ran in ${Math.round(ms)} ms`;
        summary = stopped === 'output' ? 'Stopped: the program printed more than a million characters' : `Exit code ${code} · ${times}`;
        scrollOutput();
      },
      failed(message) {
        clearTimer();
        status = 'failed';
        failure = message;
      }
    });
  }

  function stop() {
    clearTimer();
    runner?.stop();
    status = 'finished';
    summary = 'Stopped';
  }

  async function share() {
    const hash = await encodeProgram(source);
    history.replaceState(history.state, '', location.pathname + hash);
    loadedFromLink = true;
    lastSaved = source;
    try {
      await navigator.clipboard.writeText(location.href);
      shareLabel = 'Link copied';
    } catch {
      shareLabel = 'Link in the address bar';
    }
    setTimeout(() => (shareLabel = 'Share'), 2000);
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      run();
    }
  }
</script>

<svelte:head>
  <title>Playground · Burn</title>
  <meta
    name="description"
    content="Write and run Burn in your browser: the Burn compiler and its JavaScript backend, with examples and shareable links."
  />
  <meta property="og:title" content="Burn playground" />
</svelte:head>

<svelte:window {onkeydown} />

<div class="playground">
  <div class="toolbar">
    <h1>Playground</h1>
    <label class="examples">
      <span class="visually-hidden">Example</span>
      <select bind:value={exampleId} onchange={() => pickExample(exampleId)}>
        {#if exampleId === ''}
          <option value="">Your program</option>
        {/if}
        {#each examples as e (e.id)}
          <option value={e.id}>{e.title}</option>
        {/each}
      </select>
    </label>
    <div class="actions">
      {#if status === 'running'}
        <button type="button" class="stop" onclick={stop}>Stop</button>
      {:else}
        <button type="button" class="run" onclick={run} disabled={status === 'failed'}>
          <span class="play" aria-hidden="true"></span>Run<kbd>{mac ? '⌘' : 'Ctrl'} ⏎</kbd>
        </button>
      {/if}
      <button type="button" class="share" onclick={share}>{shareLabel}</button>
    </div>
  </div>

  <div class="panes">
    <section class="pane code-pane" aria-label="Program">
      <Editor bind:this={editor} bind:value={source} marks={diags} onrun={run} />
    </section>

    <section class="pane output-pane" aria-label="Output">
      <div class="pane-head">
        <span class="pane-title">Output</span>
        <span class="status" class:bad={errors > 0 || status === 'failed'}>
          {#if status === 'loading'}
            Loading the compiler…
          {:else if status === 'running'}
            {diags.length === 0 && chunks.length === 0 ? 'Compiling…' : 'Running…'}
          {:else if status === 'failed'}
            The playground could not start
          {:else if status === 'ready' && !summary}
            Ready · Burn {compiler.version}
          {:else}
            {summary}
          {/if}
        </span>
      </div>
      <div class="output" bind:this={outputBox} role="log" aria-live="polite">
        {#if status === 'failed'}
          <p class="message bad">{failure}</p>
        {/if}
        {#each diags as d, i (i)}
          <div class="diag {d.severity}">
            {#if d.line > 0}
              <button type="button" class="where" onclick={() => editor?.focusAt(d.line, d.col)}>
                {d.severity === 'error' ? 'Error' : 'Warning'} on line {d.line}, column {d.col}
              </button>
            {/if}
            <pre>{d.text.replace(/\n+$/, '')}</pre>
          </div>
        {/each}
        {#if chunks.length > 0}
          <pre class="program">{#each chunks as c, i (i)}<span class:stderr={c.fd === 2}>{c.text}</span>{/each}</pre>
        {/if}
        {#if runtimeAt && status === 'finished'}
          <button type="button" class="where" onclick={() => editor?.focusAt(runtimeAt.line, runtimeAt.col)}>
            Show line {runtimeAt.line} in the editor
          </button>
        {/if}
        {#if status === 'ready' && chunks.length === 0 && diags.length === 0}
          <p class="message">Press Run to compile and run the program.</p>
        {:else if status === 'finished' && chunks.length === 0 && errors === 0 && summary.startsWith('Exit')}
          <p class="message">The program printed nothing.</p>
        {/if}
      </div>
      <details class="io">
        <summary>Arguments and input</summary>
        <label>
          <span>Arguments, what <code>args()</code> returns</span>
          <input type="text" bind:value={args} placeholder={'one "two words" three'} spellcheck="false" />
        </label>
        <label>
          <span>Input, what <code>input()</code> and <code>readStdin()</code> read</span>
          <textarea bind:value={stdin} rows="3" spellcheck="false"></textarea>
        </label>
      </details>
    </section>
  </div>

  <p class="note">
    The playground compiles your program with Burn's own compiler and runs it with Burn's
    <a href={resolve('/[...slug]', { slug: 'tooling/javascript' })}>JavaScript backend</a>, all in your browser;
    nothing is sent to a server. Native-only features are not available here: files on your disk (file functions see
    an empty folder in memory), starting processes, calling C with <code>@Extern</code> or <code>std/dynlib</code>,
    and inline assembly for x86-64 and arm64. <code>unsafe</code> code with <code>std/memory</code> runs on a simulated
    heap, <code>async</code> functions run one after another, <code>int</code> is exact up to 2<sup>53</sup>, and HTTP requests only reach servers that allow requests from
    other sites. Programs stop after {TIME_LIMIT / 1000} seconds. Burn {compiler.version}.
  </p>
</div>

<style>
  .playground {
    display: flex;
    flex-direction: column;
    height: calc(100dvh - var(--header-h));
    min-height: 520px;
    padding: 0.9rem 24px 0.8rem;
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
    margin-bottom: 0.8rem;
  }

  h1 {
    margin: 0 0.4rem 0 0;
    font-family: var(--display);
    font-size: 1.45rem;
    font-weight: 700;
    letter-spacing: -0.02em;
  }

  select,
  button,
  input,
  textarea {
    font: inherit;
    color: var(--ink);
  }

  select {
    max-width: 100%;
    padding: 0.32rem 0.6rem;
    font-size: 0.9rem;
    background: var(--surface);
    border: 1px solid var(--rule);
    border-radius: 6px;
    cursor: pointer;
  }

  .actions {
    display: flex;
    gap: 0.5rem;
    margin-left: auto;
  }

  .actions button {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    padding: 0.36rem 0.9rem;
    font-size: 0.9rem;
    font-weight: 500;
    border: 1px solid var(--rule);
    border-radius: 6px;
    background: var(--bg);
    cursor: pointer;
  }

  .actions button:hover {
    border-color: var(--faint);
  }

  .actions .run {
    color: #fff;
    background: var(--accent-ink);
    border-color: var(--accent-ink);
  }

  :global(:root[data-theme='dark']) .actions .run {
    color: #1b1310;
    background: var(--accent);
    border-color: var(--accent);
  }

  .actions .run:hover {
    filter: brightness(1.08);
  }

  .actions .run:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .actions .run kbd {
    color: inherit;
    border-color: currentColor;
    opacity: 0.75;
  }

  .play {
    width: 0;
    height: 0;
    border-style: solid;
    border-width: 0.32rem 0 0.32rem 0.55rem;
    border-color: transparent transparent transparent currentColor;
  }

  .actions .stop {
    color: var(--d-red);
    border-color: var(--d-red);
  }

  .panes {
    display: grid;
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
    gap: 0.9rem;
    flex: 1;
    min-height: 0;
  }

  .pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--rule);
    border-radius: 8px;
    background: var(--code-bg);
  }

  .code-pane > :global(.editor) {
    flex: 1;
  }

  .pane-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.45rem 0.9rem;
    font-size: 0.82rem;
    border-bottom: 1px solid var(--rule);
  }

  .pane-title {
    font-weight: 600;
  }

  .status {
    color: var(--faint);
    text-align: right;
  }

  .status.bad {
    color: var(--d-red);
  }

  .output {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 0.8rem 0.9rem;
    scrollbar-width: thin;
  }

  .output pre {
    margin: 0;
    font-size: 0.82rem;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .program .stderr {
    color: var(--d-red);
  }

  .diag {
    margin: 0 0 0.9rem;
    padding: 0.55rem 0.7rem 0.6rem;
    border-left: 3px solid var(--d-red);
    background: color-mix(in srgb, var(--d-red) 7%, var(--code-bg));
    border-radius: 0 6px 6px 0;
  }

  .diag.warning {
    border-left-color: var(--d-yellow);
    background: color-mix(in srgb, var(--d-yellow) 9%, var(--code-bg));
  }

  .where {
    display: inline-block;
    margin: 0 0 0.35rem;
    padding: 0;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--accent-ink);
    background: none;
    border: 0;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: var(--rule);
    text-underline-offset: 3px;
  }

  .where:hover {
    text-decoration-color: var(--accent);
  }

  .program + .where {
    margin-top: 0.6rem;
  }

  .message {
    margin: 0;
    font-size: 0.88rem;
    color: var(--faint);
  }

  .message.bad {
    color: var(--d-red);
  }

  .io {
    border-top: 1px solid var(--rule);
    font-size: 0.84rem;
  }

  .io summary {
    padding: 0.45rem 0.9rem;
    color: var(--muted);
    cursor: pointer;
  }

  .io label {
    display: block;
    padding: 0 0.9rem 0.6rem;
  }

  .io label span {
    display: block;
    margin-bottom: 0.2rem;
    color: var(--muted);
  }

  .io input,
  .io textarea {
    width: 100%;
    padding: 0.3rem 0.5rem;
    font-family: var(--mono);
    font-size: 0.82rem;
    background: var(--bg);
    border: 1px solid var(--rule);
    border-radius: 5px;
    resize: vertical;
  }

  .io code,
  .note code {
    font-size: 0.9em;
  }

  .note {
    margin: 0.7rem 0 0;
    max-width: 75rem;
    font-size: 0.8rem;
    line-height: 1.55;
    color: var(--faint);
  }

  .note a {
    color: var(--muted);
    text-decoration-color: var(--accent);
    text-underline-offset: 2px;
  }

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @media (max-width: 960px) {
    .playground {
      height: auto;
      min-height: 0;
      padding: 0.8rem 16px 1.5rem;
    }

    .panes {
      grid-template-columns: minmax(0, 1fr);
    }

    .code-pane {
      height: 58dvh;
      min-height: 320px;
    }

    .output-pane {
      min-height: 220px;
      max-height: 70dvh;
    }
  }

  @media (max-width: 520px) {
    h1 {
      font-size: 1.2rem;
    }

    .examples {
      order: 3;
      flex: 1 0 100%;
    }

    .examples select {
      width: 100%;
    }

    .actions .run kbd {
      display: none;
    }
  }
</style>
