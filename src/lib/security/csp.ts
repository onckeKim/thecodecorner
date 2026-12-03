/**
 * Content-Security-Policy for HTML responses.
 *
 * - Scripts: only this site's own files plus inline scripts carrying the per-request nonce
 *   (Next.js applies it to its own bootstrap scripts; the theme script reads it). 'strict-dynamic'
 *   lets those trusted scripts load the page's chunks. 'wasm-unsafe-eval' allows compiling
 *   WebAssembly (the SQL engine) without allowing JavaScript eval. No 'unsafe-inline' and no
 *   'unsafe-eval' in production.
 * - Styles: 'unsafe-inline' is kept for style attributes (React style props such as progress-bar
 *   widths); styles can't run code.
 * - Network: this site and the Supabase project only (API, Auth, Storage uploads).
 * - Frames: the two allowlisted, privacy-enhanced video players; this site can't be framed.
 */
export function buildCsp({ nonce, supabaseUrl, dev = false, https = true }: { nonce: string; supabaseUrl?: string | null; dev?: boolean; https?: boolean }): string {
  let supabaseOrigin = "";
  let supabaseWs = "";
  if (supabaseUrl) {
    try {
      const u = new URL(supabaseUrl);
      supabaseOrigin = u.origin;
      supabaseWs = `wss://${u.host}`;
    } catch {
      // Misconfigured URL: leave it out rather than widening the policy.
    }
  }
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'wasm-unsafe-eval'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", supabaseOrigin, supabaseWs, ...(dev ? ["ws:"] : [])].filter(Boolean),
    "frame-src": ["https://www.youtube-nocookie.com", "https://player.vimeo.com"],
    "worker-src": ["'self'", "blob:"],
    "media-src": ["'self'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
    "manifest-src": ["'self'"],
  };
  const policy = Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`);
  if (!dev && https) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}

export function makeNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
