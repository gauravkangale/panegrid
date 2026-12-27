import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPublicAddress, parseExternalUrl } from '../src/server/safeFetch';

test('public proxy rejects internal, loopback, reserved, disguised and IPv6 addresses', () => {
  for (const address of ['127.0.0.1','10.1.2.3','172.16.1.1','192.168.0.1','169.254.169.254','100.100.1.1','0.0.0.0','192.0.2.1','224.0.0.1','198.18.0.1','203.0.113.1','::ffff:127.0.0.1','::1']) assert.equal(isPublicAddress(address), false, address);
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('1.1.1.1'), true);
  for (const url of ['http://localhost/','http://127.0.0.1/','http://2130706433/','http://0x7f000001/','http://[::1]/','https://example.com:8080/','https://user:pass@example.com/','file:///etc/passwd','http://host.internal/']) assert.throws(()=> parseExternalUrl(url), url);
  assert.equal(parseExternalUrl('https://example.com/path').href,'https://example.com/path');
});

test('redirect destinations must pass the same parser as initial URLs', () => {
  const base = parseExternalUrl('https://example.com/a');
  assert.throws(() => parseExternalUrl(new URL('http://169.254.169.254/',base).href));
  assert.equal(parseExternalUrl(new URL('/b',base).href).href,'https://example.com/b');
});
