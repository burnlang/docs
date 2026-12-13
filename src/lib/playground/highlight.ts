/**
 * Burn highlighting in the browser, with the grammar and themes of the pages, so code in the playground looks like
 * the code blocks of the documentation. Shiki and the grammar load only when the playground opens.
 */
import type { HighlighterCore } from 'shiki/core';

let highlighter: Promise<HighlighterCore> | null = null;

/** Loads the highlighter once. */
export function loadHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, grammar] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
      import('../burn.tmLanguage.json')
    ]);
    return createHighlighterCore({
      themes: [import('shiki/themes/vitesse-light.mjs'), import('shiki/themes/vitesse-dark.mjs')],
      langs: [{ ...(grammar.default as object), name: 'burn' } as never],
      engine: createJavaScriptRegexEngine()
    });
  })();
  return highlighter;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** `code` as HTML, one span per token, with the light colour inline and the dark one in `--shiki-dark`. */
export function highlightBurn(h: HighlighterCore, code: string): string {
  const { tokens } = h.codeToTokens(code, {
    lang: 'burn',
    themes: { light: 'vitesse-light', dark: 'vitesse-dark' },
    defaultColor: 'light'
  });
  return tokens
    .map((line) =>
      line
        .map((t) => {
          const style = Object.entries(t.htmlStyle ?? {})
            .map(([k, v]) => `${k}:${v}`)
            .join(';');
          return style ? `<span style="${style}">${escapeHtml(t.content)}</span>` : escapeHtml(t.content);
        })
        .join('')
    )
    .join('\n');
}
