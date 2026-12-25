import dns from 'node:dns/promises';
import net from 'node:net';
import http from 'node:http';
import https from 'node:https';

const ipv4Blocked = new net.BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) ipv4Blocked.addSubnet(address, bits, 'ipv4');

const ipv6Global = new net.BlockList();
ipv6Global.addSubnet('2000::', 3, 'ipv6');
const ipv6Blocked = new net.BlockList();
for (const [address, bits] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) ipv6Blocked.addSubnet(address, bits, 'ipv6');

export function isPublicIp(ip: string): boolean {
  const type = net.isIP(ip);
  if (type === 4) return !ipv4Blocked.check(ip, 'ipv4');
  if (type === 6) return ipv6Global.check(ip, 'ipv6') && !ipv6Blocked.check(ip, 'ipv6');
  return false;
}

type Resolve = (host: string) => Promise<{ address: string; family: number }[]>;

export async function resolvePublicUrl(raw: string, resolve: Resolve = host => dns.lookup(host, { all: true })) {
  const url = new URL(raw.trim());
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Only HTTP and HTTPS are supported.');
  if (url.username || url.password) throw new Error('URL credentials are not allowed.');
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || host === 'localhost' || /\.(?:localhost|local|internal)$/.test(host))
    throw new Error('Local and internal network addresses are blocked.');
  const family = net.isIP(host);
  const addresses = family ? [{ address: host, family }] : await resolve(host);
  if (!addresses.length || addresses.some(entry => !isPublicIp(entry.address) || net.isIP(entry.address) !== entry.family)) {
    throw new Error('Resolved address points to a restricted network.');
  }
  return { url, ...addresses[0] };
}

type PinnedTarget = Awaited<ReturnType<typeof resolvePublicUrl>>;
type FetchOptions = { method?: 'GET'|'HEAD'; signal: AbortSignal; headers?: Record<string, string> };
type RemoteResult = { status: number; ok: boolean; headers: Headers; body: Buffer; url: string };
const MAX_BODY = 5 * 1024 * 1024;

function requestPinned(target: PinnedTarget, options: FetchOptions): Promise<RemoteResult> {
  return new Promise((resolve, reject) => {
    const request = (target.url.protocol === 'https:' ? https : http).request(target.url, {
      method: options.method || 'GET', signal: options.signal, agent: false,
      headers: { ...options.headers, 'Accept-Encoding': 'identity' },
      family: target.family,
      lookup: (_host, _options, callback) => callback(null, target.address, target.family),
    }, res => {
      const headers = new Headers();
      for (const [key, value] of Object.entries(res.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      const status = res.statusCode || 502;
      const result = { status, ok: status >= 200 && status < 300, headers, url: target.url.href };
      // Redirects and HEAD responses need no body.
      if (options.method === 'HEAD' || [301,302,303,307,308].includes(status)) {
        res.destroy();
        resolve({ ...result, body: Buffer.alloc(0) });
        return;
      }
      if (Number(headers.get('content-length')) > MAX_BODY) {
        res.destroy(); reject(new Error('Response exceeded the 5MB safety limit.')); return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > MAX_BODY) {
          res.destroy(); reject(new Error('Response exceeded the 5MB safety limit.'));
        } else chunks.push(chunk);
      });
      res.on('end', () => resolve({ ...result, body: Buffer.concat(chunks) }));
      res.on('aborted', () => reject(new Error('Remote response aborted.')));
      res.on('error', reject);
    });
    request.on('error', reject);
    request.end();
  });
}

export async function safeFetch(raw: string, options: FetchOptions, resolve: Resolve = host => dns.lookup(host, { all: true }), request = requestPinned): Promise<RemoteResult> {
  let next = raw;
  for (let hops = 0; hops <= 5; hops++) {
    options.signal.throwIfAborted();
    // DNS may otherwise outlive the overall request deadline. Do not
    // initiate a connection if name resolution completed after cancellation.
    const target = await new Promise<PinnedTarget>((accept, reject) => {
      const aborted = () => reject(options.signal.reason);
      options.signal.addEventListener('abort', aborted, { once: true });
      resolvePublicUrl(next, resolve).then(accept, reject).finally(() => {
        options.signal.removeEventListener('abort', aborted);
      });
    });
    options.signal.throwIfAborted();
    const result = await request(target, options);
    if (![301,302,303,307,308].includes(result.status)) return result;
    const location = result.headers.get('location');
    if (!location) return result;
    next = new URL(location, target.url).href;
  }
  throw new Error('Too many redirects.');
}
