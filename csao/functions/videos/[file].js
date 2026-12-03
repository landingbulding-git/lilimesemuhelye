// Cloudflare Pages Function: /videos/*. Pages answers a Range request with the
// whole file, but iPhones only play video from servers that return the part asked for.

export async function onRequestGet({ request, env }) {
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('Range') ?? '');
  const asset = await env.ASSETS.fetch(range ? new Request(request.url) : request);
  if (asset.status !== 200 || !asset.headers.get('Content-Type')?.startsWith('video/')) return asset;

  const headers = new Headers(asset.headers);
  headers.set('Accept-Ranges', 'bytes');
  if (!range || (!range[1] && !range[2])) return new Response(asset.body, { headers });

  // The files are at most 25 MiB, so slicing in memory is fine.
  const file = await asset.arrayBuffer();
  const size = file.byteLength;
  // "bytes=-500" means the last 500 bytes.
  const start = range[1] ? Number(range[1]) : Math.max(size - Number(range[2]), 0);
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end || start >= size) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(file.slice(start, end + 1), { status: 206, headers });
}
