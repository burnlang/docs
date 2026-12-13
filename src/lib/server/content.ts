import { deflateRawSync } from 'node:zlib';
import GithubSlugger from 'github-slugger';
import { Marked, type Tokens } from 'marked';
import { createHighlighter, type LanguageRegistration } from 'shiki';
import burnGrammar from '../burn.tmLanguage.json';
import bvmGrammar from './bvm.tmLanguage.json';
import type { Heading, NavSection, Page, PageLink, SearchEntry } from '#lib/types.ts';

const REPO = 'https://github.com/burnlang/docs';
const base = process.env.BASE_PATH ?? '';

const SECTIONS: Record<string, string> = {
  '': 'Introduction',
  language: 'Language',
  stdlib: 'Standard library',
  tooling: 'Tools',
  internals: 'How Burn works',
  bvm: 'The Burn VM',
  guides: 'Guides',
  spec: 'Specification'
};

/** The sections that are areas of their own, with their own navigation: the guides and the specification. */
const GUIDES = 'guides';
const SPEC = 'spec';
/** The groups of the guides, in the order the navigation and the start page show them. */
const GUIDE_GROUPS = ['Programs', 'Writing Burn', 'Projects and tools', 'Native code'];
/** The groups of the specification, in the order its navigation shows them. */
const SPEC_GROUPS = ['Clauses', 'Annexes'];

/** The area of the site a page belongs to. */
export type Area = 'docs' | 'guides' | 'spec';

const BLURBS: Record<string, string> = {
  language: 'The language itself: variables and types, functions and closures, match, structs and enums, generics, null safety, modules, async and inline assembly.',
  stdlib: 'What ships with Burn: the built-in functions and the modules for math, strings, files, processes, JSON, HTTP and time.',
  tooling: 'Working with Burn: the command line, projects and packages, tests, the REPL, the formatter, editors and native builds.',
  internals: 'What happens in the background, from the parser and type checker to values in memory, reference counting and bvm.',
  bvm: 'The Burn Virtual Machine on its own: its assembly language, instructions, linking, archives, mixins and embedding.'
};

const sources = import.meta.glob('/content/**/*.mdx', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

const imageSources = import.meta.glob('/content/images/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

const svgByName: Record<string, string> = Object.fromEntries(
  Object.entries(imageSources).map(([path, svg]) => [path.slice(path.lastIndexOf('/') + 1), svg])
);

function inlineDiagram(name: string, alt: string): string | null {
  const svg = svgByName[name];
  if (!svg || name === 'logo.svg') {
    return null;
  }
  const prefix = `d-${name.replace(/\.svg$/, '')}-`;
  const body = svg
    .replace(/\sid="([^"]+)"/g, (_m, id) => ` id="${prefix}${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_m, id) => `url(#${prefix}${id})`)
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(alt)}</title>`)
    .replace(/\saria-label="[^"]*"/, ` aria-label="${escapeHtml(alt)}"`);
  return `<figure class="diagram">${body}</figure>`;
}

const LANGS: Record<string, string> = {
  burn: 'burn',
  bn: 'burn',
  bvm: 'bvm',
  sh: 'shellscript',
  shell: 'shellscript',
  bash: 'shellscript',
  toml: 'toml',
  json: 'json',
  yaml: 'yaml',
  lua: 'lua',
  js: 'javascript',
  javascript: 'javascript',
  rust: 'rust',
  rs: 'rust',
  c: 'c',
  h: 'c',
  python: 'python',
  py: 'python'
};

const highlighter = await createHighlighter({
  themes: ['vitesse-light', 'vitesse-dark'],
  langs: [
    { ...(burnGrammar as unknown as LanguageRegistration), name: 'burn', aliases: ['bn'] },
    { ...(bvmGrammar as unknown as LanguageRegistration), name: 'bvm' },
    'shellscript',
    'toml',
    'json',
    'yaml',
    'lua',
    'javascript',
    'rust',
    'c',
    'python'
  ]
});

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseFrontMatter(src: string): { meta: Record<string, string>; body: string } {
  const meta: Record<string, string> = {};
  if (!src.startsWith('---\n')) {
    return { meta, body: src };
  }
  const end = src.indexOf('\n---', 4);
  for (const line of src.slice(4, end).split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) {
      meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    }
  }
  return { meta, body: src.slice(src.indexOf('\n', end + 1) + 1) };
}

function routeOf(file: string): string {
  const slug = file.replace(/^\/content\//, '').replace(/\.mdx$/, '');
  return slug === 'index' ? '' : slug.replace(/\/index$/, '');
}

export function href(slug: string, hash = ''): string {
  return `${base}/${slug}${hash}`;
}

function resolveLink(target: string, file: string): string {
  if (/^\/(?!\/)/.test(target)) {
    return `${base}${target}`;
  }
  if (/^([a-z]+:|#|\/)/i.test(target)) {
    return target;
  }
  const [path, hash] = target.split('#');
  const parts = file.replace(/^\/content\//, '').split('/');
  parts.pop();
  for (const seg of path.split('/')) {
    if (seg === '..') {
      parts.pop();
    } else if (seg !== '.' && seg !== '') {
      parts.push(seg);
    }
  }
  const joined = parts.join('/');
  const anchor = hash ? `#${hash}` : '';
  if (joined.endsWith('.mdx')) {
    return href(routeOf(`/content/${joined}`), anchor);
  }
  if (joined.startsWith('images/')) {
    return `${base}/${joined}`;
  }
  return target;
}

/** A link that opens `code` in the playground, with the program compressed into the hash like `share.ts` reads it. */
export function playgroundLink(code: string): string {
  return href('playground', `#code=${deflateRawSync(Buffer.from(code, 'utf8')).toString('base64url')}`);
}

function highlight(code: string, lang: string, play = false): string {
  const name = LANGS[lang];
  const label = lang || 'text';
  const actions = play
    ? `<div class="code-actions"><a class="open-play" href="${playgroundLink(code)}">Open in the playground</a></div>`
    : '';
  const body = name
    ? highlighter.codeToHtml(code, {
        lang: name,
        themes: { light: 'vitesse-light', dark: 'vitesse-dark' },
        defaultColor: 'light'
      })
    : `<pre class="shiki plain"><code>${escapeHtml(code)}</code></pre>`;
  return `<div class="code-block" data-lang="${escapeHtml(label)}"><button type="button" class="copy" aria-label="Copy code">Copy</button>${body}${actions}</div>`;
}

function render(file: string, body: string): { html: string; headings: Heading[] } {
  const slugger = new GithubSlugger();
  const headings: Heading[] = [];
  const marked = new Marked({ gfm: true });
  marked.use({
    renderer: {
      heading(this: { parser: { parseInline(t: Tokens.Generic[]): string } }, token: Tokens.Heading) {
        const inner = this.parser.parseInline(token.tokens);
        const text = stripTags(inner);
        const id = slugger.slug(text);
        if (token.depth >= 2 && token.depth <= 3) {
          headings.push({ depth: token.depth, text, id });
        }
        return `<h${token.depth} id="${id}"><a class="anchor" href="#${id}" aria-hidden="true" tabindex="-1">#</a>${inner}</h${token.depth}>\n`;
      },
      code(token: Tokens.Code) {
        const info = (token.lang ?? '').trim().split(/\s+/);
        return highlight(token.text, info[0], LANGS[info[0]] === 'burn' && info.includes('play'));
      },
      image(token: Tokens.Image) {
        const m = /\/images\/([^/?#]+\.svg)$/.exec(token.href);
        const inline = m ? inlineDiagram(m[1], token.text) : null;
        return inline ?? false;
      }
    },
    walkTokens(token) {
      if (token.type === 'link' || token.type === 'image') {
        token.href = resolveLink(token.href, file);
      }
    }
  });
  let html = marked.parse(body, { async: false }) as string;
  html = html
    .replace(/<table>/g, '<div class="table-wrap"><table>')
    .replace(/<\/table>/g, '</table></div>')
    .replace(/src="((?:\.\.?\/)+)?images\//g, `src="${base}/images/`)
    .replace(/<img (?![^>]*loading=)/g, '<img loading="lazy" ');
  return { html, headings };
}

function build(): Page[] {
  const pages: Page[] = [];
  for (const [file, src] of Object.entries(sources)) {
    const { meta, body } = parseFrontMatter(src);
    const slug = routeOf(file);
    const rel = file.replace(/^\/content\//, '');
    const section = rel.includes('/') ? rel.slice(0, rel.indexOf('/')) : '';
    const { html, headings } = render(file, body);
    pages.push({
      slug,
      file: file.replace(/^\/content\//, ''),
      section,
      title: meta.title ?? slug,
      description: meta.description ?? '',
      order: Number(meta.order ?? 999),
      group: meta.group ?? '',
      html,
      headings,
      text: stripTags(
        html
          .replace(/<a class="anchor"[^>]*>#<\/a>/g, '')
          .replace(/<button type="button" class="copy"[^>]*>Copy<\/button>/g, ' ')
      )
        .replace(/\s+/g, ' ')
        .trim(),
      editUrl: `${REPO}/edit/master/${file.replace(/^\//, '')}`
    });
  }
  pages.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
  return pages;
}

export const pages = build();

export function sectionTitle(section: string): string {
  return SECTIONS[section] ?? section;
}

/** The navigation of the documentation, by section; the guides and the specification have their own. */
export function navigation(): NavSection[] {
  const sections: NavSection[] = [];
  for (const p of pages) {
    if (p.section === GUIDES || p.section === SPEC) {
      continue;
    }
    let s = sections.find((x) => x.id === p.section);
    if (!s) {
      s = { id: p.section, title: sectionTitle(p.section), pages: [] };
      sections.push(s);
    }
    s.pages.push({ slug: p.slug, title: p.title, href: href(p.slug) });
  }
  return sections;
}

/** The navigation of an area with its own start page: the start page, then the pages by their `group`. */
function groupedNavigation(section: string, title: string, startTitle: string, groups: string[]): NavSection[] {
  const sections: NavSection[] = [];
  for (const p of pages) {
    if (p.section !== section) {
      continue;
    }
    const id = p.slug === section ? '' : p.group;
    let s = sections.find((x) => x.id === id);
    if (!s) {
      s = { id, title: id === '' ? title : id, pages: [] };
      sections.push(s);
    }
    s.pages.push({ slug: p.slug, title: p.slug === section ? startTitle : p.title, href: href(p.slug) });
  }
  const rank = (id: string) => (id === '' ? -1 : groups.indexOf(id) < 0 ? groups.length : groups.indexOf(id));
  return sections.sort((a, b) => rank(a.id) - rank(b.id));
}

/** The navigation of the guides: the start page, then the guides by their `group`. */
export function guidesNavigation(): NavSection[] {
  return groupedNavigation(GUIDES, 'Guides', 'All guides', GUIDE_GROUPS);
}

/** The navigation of the specification: the foreword and contents, then the clauses and the annexes. */
export function specNavigation(): NavSection[] {
  return groupedNavigation(SPEC, 'Specification', 'Foreword and contents', SPEC_GROUPS);
}

/** The area a page belongs to: the documentation, the guides or the specification. */
export function areaOf(p: Page): Area {
  return p.section === GUIDES ? 'guides' : p.section === SPEC ? 'spec' : 'docs';
}

/** The pages of the guides, with their descriptions, by group, for the start page of the guides. */
export function guideGroups(): { title: string; guides: { title: string; description: string; href: string }[] }[] {
  return guidesNavigation()
    .filter((s) => s.id !== '')
    .map((s) => ({
      title: s.title,
      guides: s.pages.map((l) => {
        const p = pageBySlug(l.slug)!;
        return { title: p.title, description: p.description, href: l.href };
      })
    }));
}

/** The pages in reading order, within the documentation, the guides or the specification. */
export function ordered(area: Area = 'docs'): PageLink[] {
  const nav = area === 'guides' ? guidesNavigation() : area === 'spec' ? specNavigation() : navigation();
  return nav.flatMap((s) => s.pages);
}

export function pageBySlug(slug: string): Page | undefined {
  return pages.find((p) => p.slug === slug);
}

export function searchIndex(): SearchEntry[] {
  return pages.map((p) => ({
    title: p.title,
    section: sectionTitle(p.section),
    href: href(p.slug),
    description: p.description,
    headings: p.headings.map((h) => ({ text: h.text, href: href(p.slug, `#${h.id}`) })),
    text: p.text
  }));
}

export const images: Record<string, string> = svgByName;

export function sectionSummaries(): { id: string; title: string; blurb: string; href: string; pages: PageLink[] }[] {
  return navigation()
    .filter((s) => s.id !== '')
    .map((s) => ({ id: s.id, title: s.title, blurb: BLURBS[s.id] ?? '', href: s.pages[0].href, pages: s.pages.slice(0, 6) }));
}

export function installCommand(): string {
  const src = sources['/content/tooling/installation.mdx'] ?? '';
  const block = src.match(/```sh\n([^\n]*)/);
  return block ? block[1] : '';
}
