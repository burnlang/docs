<script lang="ts">
  import type { HighlighterCore } from 'shiki/core';
  import { onMount } from 'svelte';
  import { highlightBurn, loadHighlighter } from './highlight.ts';
  import type { Diagnostic } from './protocol.ts';

  type Mark = Pick<Diagnostic, 'severity' | 'line' | 'col' | 'endLine' | 'endCol'>;

  let {
    value = $bindable(''),
    marks = [],
    onrun
  }: { value?: string; marks?: Mark[]; onrun?: () => void } = $props();

  const INDENT = '    ';

  let area: HTMLTextAreaElement | undefined = $state();
  let highlighter: HighlighterCore | null = $state(null);
  let tabMovesFocus = $state(false);

  onMount(() => {
    loadHighlighter().then((h) => (highlighter = h));
  });

  function escapeHtml(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  let html = $derived(highlighter ? highlightBurn(highlighter, value) : escapeHtml(value));
  let lineCount = $derived(value.split('\n').length);
  let lineMarks = $derived.by(() => {
    const out = new Map<number, 'error' | 'warning'>();
    for (const m of marks) {
      if (m.line > 0 && out.get(m.line) !== 'error') {
        out.set(m.line, m.severity);
      }
    }
    return out;
  });
  let underlines = $derived(
    marks
      .filter((m) => m.line > 0)
      .map((m) => {
        const text = value.split('\n')[m.line - 1] ?? '';
        const width = m.endLine === m.line ? Math.max(1, m.endCol - m.col) : Math.max(1, text.length + 1 - m.col);
        return { ...m, width };
      })
  );

  /** Puts the cursor at a 1-based line and column and scrolls it into view. */
  export function focusAt(line: number, col: number) {
    if (!area) {
      return;
    }
    const lines = value.split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(line - 1, lines.length); i++) {
      offset += lines[i].length + 1;
    }
    offset += Math.max(0, col - 1);
    area.focus();
    area.setSelectionRange(offset, offset);
    const scroller = area.closest('.scroll');
    const lineHeight = parseFloat(getComputedStyle(area).lineHeight) || 22;
    if (scroller) {
      const top = (line - 1) * lineHeight;
      if (top < scroller.scrollTop || top > scroller.scrollTop + scroller.clientHeight - 3 * lineHeight) {
        scroller.scrollTop = Math.max(0, top - scroller.clientHeight / 3);
      }
    }
  }

  /** Replaces the text from `start` to `end` with `text` so that undo still works, then selects `from`..`to`. */
  function replace(start: number, end: number, text: string, from: number, to = from) {
    if (!area) {
      return;
    }
    area.focus();
    area.setSelectionRange(start, end);
    if (!document.execCommand('insertText', false, text)) {
      area.setRangeText(text, start, end, 'end');
      area.dispatchEvent(new Event('input', { bubbles: true }));
    }
    area.setSelectionRange(from, to);
  }

  function lineStart(text: string, at: number): number {
    return text.lastIndexOf('\n', at - 1) + 1;
  }

  function indentLines(outdent: boolean) {
    if (!area) {
      return;
    }
    const text = area.value;
    const { selectionStart: s, selectionEnd: e } = area;
    const start = lineStart(text, s);
    const endAt = e > s && text[e - 1] === '\n' ? e - 1 : e;
    let end = text.indexOf('\n', endAt);
    if (end < 0) {
      end = text.length;
    }
    const lines = text.slice(start, end).split('\n');
    let firstShift = 0;
    let total = 0;
    const changed = lines.map((l, i) => {
      let shift: number;
      let out: string;
      if (outdent) {
        const n = Math.min(INDENT.length, l.length - l.trimStart().length);
        out = l.slice(n);
        shift = -n;
      } else {
        out = INDENT + l;
        shift = INDENT.length;
      }
      if (i === 0) {
        firstShift = shift;
      }
      total += shift;
      return out;
    });
    replace(start, end, changed.join('\n'), Math.max(start, s + firstShift), e + total);
  }

  function onkeydown(event: KeyboardEvent) {
    if (!area) {
      return;
    }
    const text = area.value;
    const { selectionStart: s, selectionEnd: e } = area;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      onrun?.();
      return;
    }
    if (event.key === 'Escape') {
      tabMovesFocus = true;
      return;
    }
    if (event.key === 'Tab' && !tabMovesFocus && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (event.shiftKey || text.slice(s, e).includes('\n')) {
        indentLines(event.shiftKey);
      } else {
        replace(s, e, INDENT, s + INDENT.length);
      }
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const start = lineStart(text, s);
      const indent = /^[ \t]*/.exec(text.slice(start, s))![0];
      const before = text.slice(start, s).trimEnd();
      const opens = /[{([]$/.test(before);
      const closes = /^[ \t]*[})\]]/.test(text.slice(e, text.indexOf('\n', e) < 0 ? text.length : text.indexOf('\n', e)));
      if (opens && closes) {
        const inner = '\n' + indent + INDENT;
        replace(s, e, inner + '\n' + indent, s + inner.length);
      } else {
        const next = '\n' + indent + (opens ? INDENT : '');
        replace(s, e, next, s + next.length);
      }
      return;
    }
    if ((event.key === '}' || event.key === ')' || event.key === ']') && s === e) {
      const start = lineStart(text, s);
      const before = text.slice(start, s);
      if (before.length >= INDENT.length && before.trim() === '') {
        event.preventDefault();
        const kept = before.slice(0, before.length - INDENT.length);
        replace(start, s, kept + event.key, start + kept.length + 1);
      }
      return;
    }
    if (event.key === '/' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      const start = lineStart(text, s);
      let end = text.indexOf('\n', e > s && text[e - 1] === '\n' ? e - 1 : e);
      if (end < 0) {
        end = text.length;
      }
      const lines = text.slice(start, end).split('\n');
      const commented = lines.filter((l) => l.trim() !== '').every((l) => /^\s*\/\/ ?/.test(l));
      const changed = lines.map((l) => {
        if (l.trim() === '') {
          return l;
        }
        if (commented) {
          return l.replace(/^(\s*)\/\/ ?/, '$1');
        }
        const pad = /^\s*/.exec(l)![0];
        return pad + '// ' + l.slice(pad.length);
      });
      const out = changed.join('\n');
      replace(start, end, out, start, start + out.length);
    }
  }
</script>

<div class="editor">
  <div class="scroll">
    <div class="gutter" aria-hidden="true">
      {#each { length: lineCount }, i (i)}
        <div class={lineMarks.get(i + 1) ?? ''}>{i + 1}</div>
      {/each}
    </div>
    <div class="code">
      {#each underlines as u, i (i)}
        <div
          class="underline {u.severity}"
          style="--line: {u.line}; --col: {u.col}; --width: {u.width}"
          aria-hidden="true"
        ></div>
      {/each}
      <pre class="shiki" aria-hidden="true"><code>{@html html}</code>{'\n'}</pre>
      <textarea
        bind:this={area}
        bind:value
        {onkeydown}
        onfocus={() => (tabMovesFocus = false)}
        aria-label="Burn program. Press Escape, then Tab, to leave the editor."
        spellcheck="false"
        autocapitalize="off"
        autocomplete="off"
        wrap="off"
      ></textarea>
    </div>
  </div>
</div>

<style>
  .editor {
    --lh: 1.4rem;
    --pad-y: 0.9rem;
    --pad-x: 0.9rem;
    position: relative;
    height: 100%;
    min-height: 0;
    background: var(--code-bg);
  }

  .scroll {
    display: flex;
    height: 100%;
    overflow: auto;
    scrollbar-width: thin;
  }

  .gutter {
    position: sticky;
    left: 0;
    z-index: 2;
    flex: none;
    min-width: 3.2em;
    height: max-content;
    min-height: 100%;
    padding: var(--pad-y) 0.7rem var(--pad-y) 0.6rem;
    font: 0.84rem/var(--lh) var(--mono);
    text-align: right;
    color: var(--faint);
    background: var(--code-bg);
    border-right: 1px solid var(--rule);
    user-select: none;
  }

  .gutter .error {
    color: var(--d-red);
    font-weight: 700;
  }

  .gutter .warning {
    color: var(--d-yellow);
    font-weight: 700;
  }

  .code {
    position: relative;
    display: grid;
    flex: 1 0 auto;
    min-height: 100%;
    height: max-content;
  }

  pre,
  textarea {
    grid-area: 1 / 1;
    margin: 0;
    padding: var(--pad-y) var(--pad-x) var(--pad-y) var(--pad-x);
    font: 0.84rem/var(--lh) var(--mono);
    font-variant-ligatures: none;
    letter-spacing: 0;
    white-space: pre;
    tab-size: 4;
    border: 0;
    overflow: visible;
  }

  pre {
    pointer-events: none;
    color: var(--ink);
    background: transparent !important;
  }

  pre code {
    font: inherit;
  }

  textarea {
    width: 100%;
    min-height: 100%;
    color: transparent;
    -webkit-text-fill-color: transparent;
    caret-color: var(--ink);
    background: transparent;
    resize: none;
    outline: none;
    overflow: hidden;
  }

  textarea::selection {
    background: var(--selection);
  }

  .underline {
    position: absolute;
    top: calc(var(--pad-y) + var(--line) * var(--lh) - 3px);
    left: calc(var(--pad-x) + (var(--col) - 1) * 1ch);
    width: calc(var(--width) * 1ch);
    height: 2px;
    font: 0.84rem/var(--lh) var(--mono);
    pointer-events: none;
    background: var(--d-red);
    border-radius: 1px;
  }

  .underline.warning {
    background: var(--d-yellow);
  }
</style>
