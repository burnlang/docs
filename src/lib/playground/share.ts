/**
 * Programs in links: `#code=` followed by the program compressed with raw DEFLATE and written in base64url, the way
 * `playgroundLink` in `src/lib/server/content.ts` writes them for the guides.
 */

function toBase64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) {
    s += String.fromCharCode(b);
  }
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    out[i] = s.charCodeAt(i);
  }
  return out;
}

/** The hash of a link that opens `code` in the playground. */
export async function encodeProgram(code: string): Promise<string> {
  const stream = new Blob([code]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return `#code=${toBase64Url(bytes)}`;
}

/** The program in a link's hash, or null when it has none or it cannot be read. */
export async function decodeProgram(hash: string): Promise<string | null> {
  const m = /(?:^#|&)code=([A-Za-z0-9_-]+)/.exec(hash);
  if (!m) {
    return null;
  }
  try {
    const stream = new Blob([fromBase64Url(m[1]) as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return await new Response(stream).text();
  } catch {
    return null;
  }
}
