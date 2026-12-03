import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestGet } from '../functions/videos/[file].js';

const serve = (type) => ({ ASSETS: { fetch: async () => new Response('0123456789', { headers: { 'Content-Type': type } }) } });
const get = (range, type = 'video/mp4') =>
  onRequestGet({ env: serve(type), request: new Request('https://x.example/videos/a.mp4', { headers: range ? { Range: range } : {} }) });

test('returns just the part asked for', async () => {
  for (const [range, body, contentRange] of [
    ['bytes=0-1', '01', 'bytes 0-1/10'],
    ['bytes=7-', '789', 'bytes 7-9/10'],
    ['bytes=-3', '789', 'bytes 7-9/10'],
    ['bytes=8-999', '89', 'bytes 8-9/10'],
  ]) {
    const res = await get(range);
    assert.equal(res.status, 206, range);
    assert.equal(res.headers.get('Content-Range'), contentRange);
    assert.equal(await res.text(), body);
  }
});

test('returns the whole file without a usable range, and refuses one past the end', async () => {
  for (const range of [undefined, 'bytes=-', 'items=0-1']) {
    const res = await get(range);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('Accept-Ranges'), 'bytes');
    assert.equal(await res.text(), '0123456789');
  }
  assert.equal((await get('bytes=20-30')).status, 416);
});

test('leaves cover images alone', async () => {
  const res = await get('bytes=0-1', 'image/jpeg');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Accept-Ranges'), null);
});
