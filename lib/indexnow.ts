/** The same 128-bit site verification value lives in the publisher and on production. */
export function verification(proof: string, key: string | undefined) {
  const ok = /^[a-f0-9]{32}$/.test(proof) && key === proof;
  return new Response(ok ? proof : null, {
    status: ok ? 200 : 404,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
