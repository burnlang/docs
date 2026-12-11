import { error } from '@sveltejs/kit';
import { images } from '#lib/server/content.ts';
import type { EntryGenerator, RequestHandler } from './$types';

export const prerender = true;

export const entries: EntryGenerator = () => Object.keys(images).map((file) => ({ file }));

const STANDALONE = `<style>
svg { --ink: #1b1917; --muted: #5f5a54; --faint: #8c857d; --rule: #e3ded7; --bg: #fbfaf8; --surface: #f2efea; --accent: #d9480f;
  --d-yellow: #b8891a; --d-green: #2f8a4a; --d-red: #c62323; --d-purple: #7b4bb3; --d-blue: #2f6db5; background: #f5f2ee;
  font-family: 'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif; }
@media (prefers-color-scheme: dark) {
  svg { --ink: #ece7e1; --muted: #a8a199; --faint: #7d766f; --rule: #2d2a27; --bg: #141312; --surface: #1d1b1a; --accent: #ff7a33;
    --d-yellow: #e0b84a; --d-green: #62c483; --d-red: #ff6b6b; --d-purple: #b58cf2; --d-blue: #74a9f0; background: #1a1918; }
}
.mono { font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; }
.display { font-family: 'Bricolage Grotesque', ui-sans-serif, system-ui, sans-serif; font-weight: 700; }
.t { fill: var(--ink); } .tm { fill: var(--muted); } .f-none { fill: none; } .f-bg { fill: var(--bg); }
.f-surface { fill: var(--surface); } .f-line { fill: var(--muted); } .f-rule { fill: var(--faint); } .f-accent { fill: var(--accent); }
.f-accent-tint { fill: color-mix(in srgb, var(--accent) 16%, var(--bg)); } .f-yellow { fill: var(--d-yellow); }
.f-yellow-tint { fill: color-mix(in srgb, var(--d-yellow) 18%, var(--bg)); } .f-green { fill: var(--d-green); }
.f-green-tint { fill: color-mix(in srgb, var(--d-green) 16%, var(--bg)); } .f-purple-tint { fill: color-mix(in srgb, var(--d-purple) 16%, var(--bg)); }
.f-blue-tint { fill: color-mix(in srgb, var(--d-blue) 16%, var(--bg)); } .s-line { stroke: var(--muted); } .s-rule { stroke: var(--faint); }
.s-frame { stroke: var(--rule); } .s-accent { stroke: var(--accent); } .s-yellow { stroke: var(--d-yellow); } .s-green { stroke: var(--d-green); }
.s-red { stroke: var(--d-red); } .s-purple { stroke: var(--d-purple); } .s-blue { stroke: var(--d-blue); }
</style>`;

export const GET: RequestHandler = ({ params }) => {
  const svg = images[params.file];
  if (!svg) {
    error(404, 'No such image');
  }
  const body = params.file === 'logo.svg' ? svg : svg.replace(/(<svg[^>]*>)/, `$1${STANDALONE}`);
  return new Response(body, { headers: { 'content-type': 'image/svg+xml' } });
};
