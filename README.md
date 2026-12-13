# Burn

The homepage of the [Burn programming language](https://github.com/burnlang/burn): its documentation of the language,
the standard library, the toolchain, how Burn works in the background and the Burn Virtual Machine, the guides, the
language specification and the playground.

It is live at **https://burn.opengl.tech/**.

## Layout

```text
content/
├── index.mdx            the start page
├── getting-started.mdx
├── standards.mdx
├── migration.mdx
├── language/            the language reference
├── stdlib/              the standard library
├── tooling/             the command line, projects, editors and the other tools
├── internals/           how Burn works in the background
├── bvm/                 the Burn Virtual Machine
├── guides/              step-by-step guides, generated from guides/*.mdx.in (see below)
├── spec/                the Burn Language Specification (see below)
└── images/              diagrams (SVG)
```

Every page is Markdown with a short front matter:

```text
---
title: Enums
description: Plain enums, enums whose variants carry data, and how to take them apart.
order: 13
---
```

`order` sets the position of the page in the navigation. Links between pages are relative and point at the `.mdx`
file, like `[enums](../language/enums.mdx#variants-with-data)`, so they work on GitHub as well. A code block written
as ` ```burn play ` gets an "Open in the playground" link.

## Guides

The guides in `content/guides/` have their own area of the site (`/guides`), with a `group` in the front matter that
sorts them into sections. They are generated: each is written as `guides/<name>.mdx.in`, a page with directives such as
`@@file` and `@@run`, and `guides/build.py` runs every program and command in it and puts the real output in the page:

```sh
python3 guides/build.py              # every guide
python3 guides/build.py errors       # one guide
```

Edit the `.mdx.in` file, not the generated page. The script's comment lists the directives and the tools some guides
need.

## Specification

The Burn Language Specification in `content/spec/` is the third area of the site (`/spec`), next to the documentation
and the guides. It defines the language in numbered clauses (`group: Clauses`) and annexes (`group: Annexes`); the
`order` of a clause is its number, and annexes start at 101. Headings carry their clause numbers (`## 6.5 Smart
casts`), so links to them look like `[6.5](./expressions.mdx#65-smart-casts)`. The spec follows the compiler: when
the language changes, change the clause that defines it, and record the change in Annex G.

## Writing

- Every `burn` code block should be a complete program that runs with the current release and prints what the text
  says, unless it is clearly a fragment.
- Keep lines at most 120 characters, except in tables.
- Diagrams are hand-written SVG in `content/images/`, in the colors of the Burn logo, on a light card so they also
  read on dark backgrounds.

## The website

The site is a [SvelteKit](https://svelte.dev/docs/kit) app in `src/` that turns `content/` into static pages:

- every page is prerendered, so the result in `build/` is plain HTML that any static host serves;
- Burn code is highlighted with the TextMate grammar of the VS Code extension (`src/lib/burn.tmLanguage.json`),
  bvm assembly with a small grammar of its own;
- links between pages and to headings are checked while building: a broken link or a missing `#anchor` fails the
  build;
- search runs in the browser over `search.json`, built from the pages (press `/` or Ctrl+K);
- the playground (`/playground`, `src/routes/playground` and `src/lib/playground`) compiles and runs Burn in the
  browser, in a Web Worker, with Burn's own compiler built to JavaScript in `static/playground/burn-compiler.js`.
  `scripts/playground.sh <burn-checkout>` rebuilds it from `compiler/src/bin/playground.bn` of a Burn checkout; run
  it with the `burn` of the release the site documents, and commit both files it writes.

```sh
npm install
npm run dev        # http://localhost:5173, reloads when content/ changes
npm run check      # type-check the site
npm run build      # write the static site to build/
npm run preview    # serve build/
```

Set `BASE_PATH` when the site is served from a subpath, such as `BASE_PATH=/burn-docs npm run build`. The site at
https://burn.opengl.tech/ is built from `master` of this repository by
[S42yt/burn-docs](https://github.com/S42yt/burn-docs) when that repository changes and when its deploy workflow is run.

## License

GPL-3.0, like Burn itself.
