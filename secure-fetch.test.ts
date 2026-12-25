import test from 'node:test';
import assert from 'node:assert/strict';
import { isPublicIp, resolvePublicUrl, safeFetch } from './secure-fetch.ts';
const signal = AbortSignal.timeout(2000);
test('rejects non-public address classes and accepts public IPv4/IPv6', () => {
  for (const ip of ['127.0.0.1','10.2.3.4','100.64.0.1','169.254.169.254','192.0.2.1','224.0.0.1','::1','::ffff:7f00:1','fc00::1','fe80::1','ff00::1','2001:db8::1']) assert.equal(isPublicIp(ip), false, ip);
  assert.equal(isPublicIp('8.8.8.8'), true);
  assert.equal(isPublicIp('2606:4700::1111'), true);
});
test('rejects URL credentials, schemes and mixed public/private answers', async () => {
  const resolve = async () => [{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}];
  for (const url of ['file:///tmp/file','https://user:pass@example.org','http://127.1','http://[::ffff:7f00:1]','https://example.org']) await assert.rejects(resolvePublicUrl(url, resolve));
});
test('validates every redirect before transport, passes pinned address', async () => {
  const seen: string[] = [];
  await assert.rejects(safeFetch('https://example.org', { signal }, async () => [{ address:'8.8.8.8',family:4}], async (target) => {
    seen.push(target.address);
    return {status:302,ok:false,headers:new Headers({location:'http://127.0.0.1/'}),body:Buffer.alloc(0),url:target.url.href};
  }), /restricted network/);
  assert.deepEqual(seen,['8.8.8.8']);
});
test('follows bounded public redirects and pins each new answer', async () => {
  const seen: string[] = [];
  const result = await safeFetch('https://example.org', { signal }, async host => [{address:host === 'example.org' ? '8.8.8.8' : '1.1.1.1',family:4}], async target => {
    seen.push(target.address);
    const first = seen.length === 1;
    return {status:first?302:200,ok:!first,headers:new Headers(first?{location:'https://example.net/data'}:{}),body:Buffer.from('dummy'),url:target.url.href};
  });
  assert.deepEqual(seen,['8.8.8.8','1.1.1.1']);
  assert.equal(result.ok,true);
});
