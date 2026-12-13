/** The example programs of the playground, from `examples/*.bn`; the first line of each names it. */

const files = import.meta.glob('./examples/*.bn', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;

export interface Example {
  id: string;
  title: string;
  code: string;
}

export const examples: Example[] = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, code]) => {
    const id = path.replace(/^.*\/\d+-/, '').replace(/\.bn$/, '');
    const first = /^\/\*\*\s*(.*?)\s*\*\//.exec(code)?.[1] ?? id;
    return { id, title: first.split(':')[0], code };
  });
