import dns from 'node:dns/promises';
import { isIP } from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

export const MAX_BODY_BYTES = 5 * 1024 * 1024;

export function isPublicAddress(address: string): boolean {
  // Intentionally use only public IPv4 for outbound proxy requests. IPv6-only
  // sites can still be opened in the user's normal browser.
  if (isIP(address) !== 4) return false;
  const [a, b, c] = address.split('.').map(Number);
  return !(
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  );
}

export function parseExternalUrl(raw: string): URL {
  if (raw.length > 8192) throw new Error('URL is too long.');
  const url = new URL(raw.trim());
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.port || !host.includes('.') || /\.(localhost|local|internal|lan|home|test|invalid)$/.test(host) ||
      host === 'localhost' || host.includes(':') || (isIP(host) && !isPublicAddress(host))) {
    throw new Error('Only public HTTP(S) websites on standard ports are supported.');
  }
  return url;
}

export async function resolvePublicAddress(url: URL): Promise<string> {
  const host = url.hostname;
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw new Error('Restricted network address.');
    return host;
  }
  // Resolve once, reject private/mixed results, and pin the actual request to
  // this address. There is no second unvalidated lookup or automatic redirect.
  const records = await dns.lookup(host, { all: true, family: 4 });
  if (!records.length || records.some(record => !isPublicAddress(record.address))) {
    throw new Error('Hostname resolved to an unsupported or restricted network.');
  }
  return records[0].address;
}

interface SafeOptions { method?: 'GET' | 'HEAD'; headers?: Record<string,string>; signal?: AbortSignal; redirect?: 'follow'; }

async function requestPinned(url: URL, address: string, options: SafeOptions) {
  const protocol = url.protocol === 'https:' ? https : http;
  return new Promise<{ status: number; headers: Headers; body: Buffer }>((resolve, reject) => {
    const req = protocol.request(url, {
      method: options.method || 'GET',
      headers: { ...options.headers, 'Accept-Encoding': 'identity' },
      agent: false,
      family: 4,
      lookup: (_hostname, _options, callback) => callback(null, address, 4),
      signal: options.signal,
    }, response => {
      const status = response.statusCode || 502;
      const headers = new Headers();
      for (const [key, value] of Object.entries(response.headers)) {
        if (Array.isArray(value)) value.forEach(item => headers.append(key, item));
        else if (typeof value === 'string') headers.set(key, value);
      }
      if ([301,302,303,307,308].includes(status) || options.method === 'HEAD') {
        response.destroy();
        resolve({ status, headers, body: Buffer.alloc(0) });
        return;
      }
      const declared = Number(headers.get('content-length') || 0);
      if (declared > MAX_BODY_BYTES) {
        response.destroy();
        reject(new Error('Response exceeded the 5MB safety limit.'));
        return;
      }
      const chunks: Buffer[] = [];
      let size = 0;
      response.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) {
          response.destroy();
          reject(new Error('Response exceeded the 5MB safety limit.'));
        } else chunks.push(chunk);
      });
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('Remote response interrupted.')));
      response.on('end', () => {
        try {
          let body = Buffer.concat(chunks);
          const enc = (headers.get('content-encoding') || 'identity').toLowerCase();
          const limit = { maxOutputLength: MAX_BODY_BYTES };
          if (enc === 'gzip') body = gunzipSync(body, limit);
          else if (enc === 'br') body = brotliDecompressSync(body, limit);
          else if (enc === 'deflate') body = inflateSync(body, limit);
          else if (enc !== 'identity') throw new Error('Unsupported response encoding.');
          headers.delete('content-encoding'); headers.delete('content-length');
          resolve({ status, headers, body });
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject);
    req.end();
  });
}

/** Bounded, DNS-pinned, redirect-validated fetch for public website previews. */
export async function safeFetch(raw: string, options: SafeOptions = {}): Promise<Response> {
  let url = parseExternalUrl(raw);
  const signal = options.signal ?? AbortSignal.timeout(12000);
  for (let hop = 0; hop <= 5; hop++) {
    signal.throwIfAborted();
    const address = await resolvePublicAddress(url);
    signal.throwIfAborted();
    const headers = { ...options.headers };
    // Never forward a site's consent cookie to a redirected host.
    if (url.hostname !== 'www.youtube.com') delete headers.Cookie;
    const result = await requestPinned(url, address, { ...options, headers, signal });
    if ([301,302,303,307,308].includes(result.status)) {
      const location = result.headers.get('location');
      if (!location || hop === 5) throw new Error('Redirect limit exceeded.');
      url = parseExternalUrl(new URL(location, url).href);
      continue;
    }
    const noBody = options.method === 'HEAD' || [204,205,304].includes(result.status);
    const response = new Response(noBody ? null : new Uint8Array(result.body), {status: result.status, headers: result.headers});
    Object.defineProperty(response, 'url', {value: url.href});
    return response;
  }
  throw new Error('Redirect limit exceeded.');
}
