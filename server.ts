import express from 'express';
import type { Request, Response } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { FIREBASE_ORIGINS } from './src/data/hosting.ts';
import { MAX_BODY_BYTES, parseExternalUrl, resolvePublicAddress, safeFetch } from './src/server/safeFetch.ts';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const proxyNonce = new AsyncLocalStorage<string>();

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function validateExternalUrl(rawUrl: string): Promise<URL> {
  const parsed = parseExternalUrl(rawUrl);
  await resolvePublicAddress(parsed);
  return parsed;
}

function safeScriptValue(value: string): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function bridgeTag(): string {
  const nonce = proxyNonce.getStore();
  if (!nonce) throw new Error('Proxy response is missing a security nonce.');
  return `<script nonce="${nonce}">`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unwrapSearchRedirect(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.hostname.includes('duckduckgo.com') && u.pathname.startsWith('/l/')) {
      const uddg = u.searchParams.get('uddg');
      if (uddg) return uddg;
    }
    if (u.hostname.includes('google.') && u.pathname === '/url') {
      const q = u.searchParams.get('q') || u.searchParams.get('url');
      if (q) return q;
    }
    if (u.hostname.includes('bing.com') && u.pathname.startsWith('/ck/')) {
      const encoded = u.searchParams.get('u');
      if (encoded && encoded.startsWith('a1')) {
        const b64 = encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = Buffer.from(b64, 'base64').toString('utf-8');
        if (decoded.startsWith('http://') || decoded.startsWith('https://')) {
          return decoded;
        }
      }
    }
  } catch {
    // ignore
  }
  return raw;
}

function buildHeadShimScript(cellId: string): string {
  const safeCellId = safeScriptValue(cellId);
  return `${bridgeTag()}
(function() {
  var CELL_ID = ${safeCellId};
  try {
    var origPush = history.pushState;
    var origReplace = history.replaceState;
    history.pushState = function(state, title, url) {
      var res;
      try { res = origPush.apply(this, arguments); } catch (e) {}
      try {
        if (url) {
          var nextUrl = new URL(String(url), location.href).href;
          window.parent.postMessage({ type: 'PANEGRID_LOADED', cellId: CELL_ID, title: document.title || nextUrl, url: nextUrl }, '*');
        }
      } catch (e) {}
      return res;
    };
    history.replaceState = function() {
      try { return origReplace.apply(this, arguments); } catch (e) {}
    };
  } catch (e) {}
  try {
    var test = window.localStorage;
    void test;
  } catch (e) {
    var mem = {};
    var fakeStore = {
      getItem: function(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function(k, v) { mem[k] = String(v); },
      removeItem: function(k) { delete mem[k]; },
      clear: function() { mem = {}; }
    };
    try { Object.defineProperty(window, 'localStorage', { value: fakeStore }); } catch (err) {}
    try { Object.defineProperty(window, 'sessionStorage', { value: fakeStore }); } catch (err) {}
  }
})();
</script>`;
}

function buildBridgeScript(cellId: string, finalUrl: string): string {
  const safeCellId = safeScriptValue(cellId);
  const safeFinalUrl = safeScriptValue(finalUrl);
  return `
${bridgeTag()}
(function() {
  var CELL_ID = ${safeCellId};
  var FINAL_URL = ${safeFinalUrl};
  function notify(type, payload) {
    try {
      window.parent.postMessage(Object.assign({ type: type, cellId: CELL_ID }, payload), '*');
    } catch (e) {}
  }
  function unwrapRedirect(raw) {
    try {
      var u = new URL(raw);
      if (u.hostname.indexOf('duckduckgo.com') !== -1 && u.pathname.indexOf('/l/') === 0) {
        var uddg = u.searchParams.get('uddg');
        if (uddg) return uddg;
      }
      if (u.hostname.indexOf('google.') !== -1 && u.pathname === '/url') {
        var q = u.searchParams.get('q') || u.searchParams.get('url');
        if (q) return q;
      }
    } catch (e) {}
    return raw;
  }
  function sendLoaded() {
    notify('PANEGRID_LOADED', { title: document.title || FINAL_URL, url: FINAL_URL });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', sendLoaded);
  } else {
    sendLoaded();
  }
  window.addEventListener('load', sendLoaded);

  document.addEventListener('click', function(e) {
    var el = e.target;
    while (el && el.tagName !== 'A') {
      el = el.parentElement;
    }
    if (!el || !el.getAttribute) return;
    var rawHref = el.getAttribute('href');
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:')) {
      return;
    }
    if (el.hasAttribute('download')) return;
    try {
      var targetUrl = unwrapRedirect(new URL(rawHref, FINAL_URL).href);
      if (targetUrl.startsWith('http://') || targetUrl.startsWith('https://')) {
        e.preventDefault();
        notify('PANEGRID_NAVIGATE', { url: targetUrl });
      }
    } catch (err) {}
  }, true);

  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (!form || form.tagName !== 'FORM') return;
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    e.preventDefault();
    if (method !== 'get' || form.querySelector('input[type=password],input[type=file]')) return;
    try {
      var action = form.getAttribute('action') || FINAL_URL;
      var target = new URL(action, FINAL_URL);
      var formData = new FormData(form);
      formData.forEach(function(val, key) {
        if (typeof val === 'string') {
          target.searchParams.set(key, val);
        }
      });
      e.preventDefault();
      notify('PANEGRID_NAVIGATE', { url: target.href });
    } catch (err) {}
  }, true);

  // Forward horizontal trackpad back/forward swipes and undo/redo shortcuts for this cell
  var swipeAccX = 0;
  var swipeResetTimer = null;
  var lastSwipeAt = 0;
  function canScrollHoriz(el, dx) {
    while (el && el !== document.documentElement) {
      if (el.scrollWidth > el.clientWidth + 2) {
        if (dx < 0 && el.scrollLeft > 1) return true;
        if (dx > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
      }
      el = el.parentElement;
    }
    var docEl = document.documentElement;
    if (docEl && docEl.scrollWidth > docEl.clientWidth + 2) {
      if (dx < 0 && window.scrollX > 1) return true;
      if (dx > 0 && window.scrollX + window.innerWidth < docEl.scrollWidth - 1) return true;
    }
    return false;
  }
  window.addEventListener('wheel', function(e) {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.4 || Math.abs(e.deltaX) < 8) return;
    if (canScrollHoriz(e.target, e.deltaX)) return;
    var now = Date.now();
    if (now - lastSwipeAt < 650) return;
    swipeAccX += e.deltaX;
    clearTimeout(swipeResetTimer);
    swipeResetTimer = setTimeout(function() { swipeAccX = 0; }, 180);
    if (swipeAccX <= -85) {
      swipeAccX = 0;
      lastSwipeAt = now;
      notify('PANEGRID_SWIPE_NAV', { direction: 'back' });
    } else if (swipeAccX >= 85) {
      swipeAccX = 0;
      lastSwipeAt = now;
      notify('PANEGRID_SWIPE_NAV', { direction: 'forward' });
    }
  }, { passive: true });

  window.addEventListener('mousedown', function(e) {
    if (e.button === 3) {
      e.preventDefault();
      notify('PANEGRID_SWIPE_NAV', { direction: 'back' });
    } else if (e.button === 4) {
      e.preventDefault();
      notify('PANEGRID_SWIPE_NAV', { direction: 'forward' });
    }
  });

  window.addEventListener('keydown', function(e) {
    var t = e.target;
    var tag = t && t.tagName ? t.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)) return;
    var mod = e.metaKey || e.ctrlKey;
    if ((e.altKey && e.key === 'ArrowLeft') || (e.metaKey && e.key === '[') || (mod && !e.shiftKey && e.key.toLowerCase() === 'z')) {
      e.preventDefault();
      notify('PANEGRID_SWIPE_NAV', { direction: 'back' });
    } else if ((e.altKey && e.key === 'ArrowRight') || (e.metaKey && e.key === ']') || (mod && e.shiftKey && e.key.toLowerCase() === 'z') || (mod && e.key.toLowerCase() === 'y')) {
      e.preventDefault();
      notify('PANEGRID_SWIPE_NAV', { direction: 'forward' });
    }
  });
})();
</script>`;
}

interface YouTubeVideoItem {
  id: string;
  title: string;
  channel: string;
  channelUrl?: string;
  length?: string;
  views?: string;
  published?: string;
  thumb: string;
}

function isYouTubePageUrl(parsed: URL): boolean {
  const host = parsed.hostname.toLowerCase();
  const isYt =
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'youtu.be';
  if (!isYt) return false;
  if (parsed.pathname.startsWith('/embed/')) return false;
  return true;
}

function extractYouTubeVideosFromHtml(html: string): { videos: YouTubeVideoItem[]; pageTitle: string } {
  const titleMatch = html.match(/<title>([^<]*)<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].trim() : 'YouTube';
  const match = html.match(/var ytInitialData = (\{.*?\});<\/script>/);
  if (!match) return { videos: [], pageTitle };

  let data: unknown;
  try {
    data = JSON.parse(match[1]);
  } catch {
    return { videos: [], pageTitle };
  }

  const seen = new Set<string>();
  const videos: YouTubeVideoItem[] = [];

  function pushVideo(item: YouTubeVideoItem | null) {
    if (!item || !item.id || !/^[a-zA-Z0-9_-]{11}$/.test(item.id) || seen.has(item.id)) return;
    seen.add(item.id);
    videos.push(item);
  }

  function walk(node: unknown) {
    if (!node || typeof node !== 'object' || videos.length >= 36) return;
    if (Array.isArray(node)) {
      for (const child of node) walk(child);
      return;
    }

    const obj = node as Record<string, any>;
    const vr = obj.videoRenderer || obj.gridVideoRenderer || obj.compactVideoRenderer || obj.playlistVideoRenderer;
    if (vr && typeof vr.videoId === 'string') {
      const title =
        vr.title?.runs?.map((r: any) => r.text).join('') ||
        vr.title?.simpleText ||
        vr.headline?.simpleText ||
        'Untitled video';
      const channelRun = vr.ownerText?.runs?.[0] || vr.longBylineText?.runs?.[0] || vr.shortBylineText?.runs?.[0];
      const channel = channelRun?.text || 'YouTube';
      const channelUrl = channelRun?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url;
      const thumbs = vr.thumbnail?.thumbnails;
      const thumb =
        (Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : '') ||
        `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`;

      pushVideo({
        id: vr.videoId,
        title,
        channel,
        channelUrl: typeof channelUrl === 'string' && channelUrl.startsWith('/') ? channelUrl : undefined,
        length: vr.lengthText?.simpleText || vr.lengthText?.runs?.[0]?.text,
        views: vr.shortViewCountText?.simpleText || vr.viewCountText?.simpleText,
        published: vr.publishedTimeText?.simpleText,
        thumb,
      });
      return;
    }

    const lvm = obj.lockupViewModel;
    if (lvm && typeof lvm.contentId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(lvm.contentId)) {
      const meta = lvm.metadata?.lockupMetadataViewModel;
      const title = meta?.title?.content || 'Untitled video';
      const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
      const row0 = rows[0]?.metadataParts?.[0]?.text?.content || 'YouTube';
      const row1Parts = (rows[1]?.metadataParts || []).map((p: any) => p?.text?.content).filter(Boolean);
      const sources = lvm.contentImage?.thumbnailViewModel?.image?.sources;
      const thumb =
        (Array.isArray(sources) && sources.length > 0 ? sources[sources.length - 1]?.url : '') ||
        `https://i.ytimg.com/vi/${lvm.contentId}/hqdefault.jpg`;

      pushVideo({
        id: lvm.contentId,
        title,
        channel: row0,
        views: row1Parts[0],
        published: row1Parts[1],
        thumb,
      });
      return;
    }

    for (const val of Object.values(obj)) {
      walk(val);
    }
  }

  walk(data);
  return { videos, pageTitle };
}

async function fetchYouTubeHtml(targetUrl: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const response = await safeFetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'CONSENT=YES+cb; SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg',
      },
    });
    const buf = await readResponseWithLimit(response);
    return buf.toString('utf-8');
  } finally {
    clearTimeout(timer);
  }
}

function renderYouTubeProxyHtml(params: {
  cellId: string;
  pageUrl: string;
  query: string;
  activeCat: string;
  heading: string;
  videos: YouTubeVideoItem[];
  directVideoId?: string;
}): string {
  const { cellId, pageUrl, query, activeCat, heading, videos, directVideoId } = params;
  const categories = [
    { id: 'trending', label: 'Explore', query: 'trending videos today' },
    { id: 'music', label: 'Music', query: 'top music official video' },
    { id: 'tech', label: 'Tech', query: 'technology review' },
    { id: 'gaming', label: 'Gaming', query: 'gaming highlights' },
    { id: 'science', label: 'Science', query: 'science documentary' },
    { id: 'news', label: 'News', query: 'world news live' },
  ];

  const cardsHtml = videos
    .map((v) => {
      const embedUrl = `https://www.youtube.com/embed/${v.id}?autoplay=1`;
      const meta = [v.views, v.published].filter(Boolean).join(' · ');
      const channelHtml = v.channelUrl
        ? `<a class="chan" href="https://www.youtube.com${escapeHtml(v.channelUrl)}">${escapeHtml(v.channel)}</a>`
        : `<span class="chan">${escapeHtml(v.channel)}</span>`;
      return `<article class="card">
        <a class="thumb-wrap" href="${escapeHtml(embedUrl)}">
          <img src="${escapeHtml(v.thumb)}" alt="" loading="lazy" />
          ${v.length ? `<span class="dur">${escapeHtml(v.length)}</span>` : ''}
        </a>
        <div class="meta">
          <a class="vtitle" href="${escapeHtml(embedUrl)}">${escapeHtml(v.title)}</a>
          <div class="sub">
            ${channelHtml}
            ${meta ? `<span class="stats">${escapeHtml(meta)}</span>` : ''}
          </div>
        </div>
      </article>`;
    })
    .join('\n');

  const directBanner = directVideoId
    ? `<div class="direct-play">
        <span>Video ready to play directly in your browser.</span>
        <a class="play-btn" href="https://www.youtube.com/embed/${escapeHtml(directVideoId)}?autoplay=1">Play Video</a>
      </div>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)} — YouTube</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #F4F0EB;
      --card: #FAF8F5;
      --border: #E2DBD1;
      --ink: #2A231E;
      --muted: #7A6C60;
      --chip: #EFEAE4;
      --accent-bg: #2A231E;
      --accent-fg: #FAF8F5;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #1C1917;
        --card: #211D1A;
        --border: #332D28;
        --ink: #F4F0EB;
        --muted: #A89D92;
        --chip: #2B2622;
        --accent-bg: #F4F0EB;
        --accent-fg: #1C1917;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--ink);
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 10;
      background: var(--card);
      border-bottom: 1px solid var(--border);
      padding: 10px 14px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 700;
      font-size: 13px;
      color: var(--ink);
      text-decoration: none;
      white-space: nowrap;
      padding-right: 4px;
    }
    .brand-dot {
      width: 18px;
      height: 13px;
      border-radius: 3px;
      background: #DC2626;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .brand-dot::after {
      content: "";
      border-style: solid;
      border-width: 3.5px 0 3.5px 6px;
      border-color: transparent transparent transparent #fff;
      margin-left: 1px;
    }
    form.search {
      flex: 1;
      display: flex;
      gap: 6px;
      min-width: 0;
    }
    form.search input {
      flex: 1;
      min-width: 0;
      height: 32px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--ink);
      font-size: 12px;
      outline: none;
    }
    form.search input:focus { border-color: var(--muted); }
    form.search button {
      height: 32px;
      padding: 0 12px;
      border-radius: 8px;
      border: 1px solid var(--accent-bg);
      background: var(--accent-bg);
      color: var(--accent-fg);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .cats {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      padding-bottom: 2px;
      scrollbar-width: none;
    }
    .cats::-webkit-scrollbar { display: none; }
    .cat {
      padding: 4px 10px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--chip);
      color: var(--ink);
      text-decoration: none;
      font-size: 11px;
      font-weight: 500;
      white-space: nowrap;
    }
    .cat.active {
      background: var(--accent-bg);
      color: var(--accent-fg);
      border-color: var(--accent-bg);
    }
    main { padding: 14px; }
    .direct-play {
      margin-bottom: 12px;
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--card);
      border: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      font-size: 12px;
    }
    .play-btn {
      padding: 6px 12px;
      border-radius: 6px;
      background: var(--accent-bg);
      color: var(--accent-fg);
      text-decoration: none;
      font-weight: 600;
      font-size: 12px;
      white-space: nowrap;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
      gap: 12px;
    }
    .card {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
      display: flex;
      flex-direction: column;
      transition: transform 0.15s ease, border-color 0.15s ease;
    }
    .card:hover { border-color: var(--muted); transform: translateY(-1px); }
    .thumb-wrap {
      position: relative;
      display: block;
      aspect-ratio: 16 / 9;
      background: #14110F;
      overflow: hidden;
    }
    .thumb-wrap img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .dur {
      position: absolute;
      right: 6px;
      bottom: 6px;
      padding: 2px 5px;
      border-radius: 4px;
      background: rgba(20, 17, 15, 0.86);
      color: #FAF8F5;
      font-size: 10px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .meta {
      padding: 9px 10px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .vtitle {
      color: var(--ink);
      text-decoration: none;
      font-size: 12px;
      font-weight: 600;
      line-height: 1.35;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .sub {
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: 11px;
      color: var(--muted);
    }
    .chan {
      color: var(--muted);
      text-decoration: none;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .chan:hover { color: var(--ink); text-decoration: underline; }
    .stats { font-size: 10.5px; }
    .empty {
      text-align: center;
      padding: 32px 16px;
      color: var(--muted);
      font-size: 12px;
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="row">
      <a class="brand" href="https://www.youtube.com/">
        <span class="brand-dot" aria-hidden="true"></span>
        <span>YouTube</span>
      </a>
      <form class="search" action="https://www.youtube.com/results" method="get">
        <input type="text" name="search_query" value="${escapeHtml(query)}" placeholder="Search YouTube..." aria-label="Search YouTube" />
        <button type="submit">Search</button>
      </form>
    </div>
    <nav class="cats" aria-label="Categories">
      ${categories
        .map((c) => {
          const href = `https://www.youtube.com/results?search_query=${encodeURIComponent(c.query)}`;
          const cls = activeCat === c.id ? 'cat active' : 'cat';
          return `<a class="${cls}" href="${escapeHtml(href)}">${escapeHtml(c.label)}</a>`;
        })
        .join('')}
    </nav>
  </header>
  <main>
    ${directBanner}
    ${
      videos.length > 0
        ? `<div class="grid">${cardsHtml}</div>`
        : `<div class="empty">No videos matched this feed. Try searching above to load YouTube videos.</div>`
    }
  </main>
  ${buildBridgeScript(cellId, pageUrl)}
</body>
</html>`;
}

async function handleYouTubeProxy(parsed: URL, cellId: string): Promise<string> {
  const pathLower = parsed.pathname.toLowerCase();
  let directVideoId: string | undefined;
  if (parsed.hostname.toLowerCase() === 'youtu.be' && parsed.pathname.length > 1) {
    directVideoId = parsed.pathname.slice(1).split('/')[0];
  } else if (pathLower === '/watch') {
    directVideoId = parsed.searchParams.get('v') || undefined;
  } else if (pathLower.startsWith('/shorts/') || pathLower.startsWith('/live/')) {
    directVideoId = parsed.pathname.split('/')[2] || undefined;
  }

  let query = parsed.searchParams.get('search_query') || '';
  let activeCat = '';
  let heading = 'YouTube';
  let fetchUrl = parsed.href;

  if (pathLower === '/results' && query) {
    heading = query;
    if (query === 'trending videos today') activeCat = 'trending';
    else if (query === 'top music official video') activeCat = 'music';
    else if (query === 'technology review') activeCat = 'tech';
    else if (query === 'gaming highlights') activeCat = 'gaming';
    else if (query === 'science documentary') activeCat = 'science';
    else if (query === 'world news live') activeCat = 'news';
  } else if (pathLower === '/' || pathLower.startsWith('/feed')) {
    activeCat = 'trending';
    fetchUrl = 'https://www.youtube.com/results?search_query=trending+videos+today';
  } else if (directVideoId) {
    heading = 'Watch';
    fetchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(directVideoId)}`;
  } else if (
    pathLower.startsWith('/@') ||
    pathLower.startsWith('/channel/') ||
    pathLower.startsWith('/c/') ||
    pathLower.startsWith('/user/')
  ) {
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    fetchUrl = cleanPath.endsWith('/videos')
      ? `https://www.youtube.com${cleanPath}`
      : `https://www.youtube.com${cleanPath}/videos`;
    heading = cleanPath.split('/').filter(Boolean)[0] || 'Channel';
  }

  const html = await fetchYouTubeHtml(fetchUrl);
  let { videos } = extractYouTubeVideosFromHtml(html);

  if (videos.length === 0 && fetchUrl !== 'https://www.youtube.com/results?search_query=trending+videos+today') {
    const fallbackHtml = await fetchYouTubeHtml(
      'https://www.youtube.com/results?search_query=trending+videos+today',
    );
    videos = extractYouTubeVideosFromHtml(fallbackHtml).videos;
  }

  return renderYouTubeProxyHtml({
    cellId,
    pageUrl: parsed.href,
    query,
    activeCat,
    heading,
    videos,
    directVideoId,
  });
}

function renderProxyFallbackHtml(title: string, message: string, targetUrl: string, cellId: string): string {
  const safeTitle = escapeHtml(title);
  const safeMsg = escapeHtml(message);
  const safeUrl = /^https?:\/\//i.test(targetUrl) ? escapeHtml(targetUrl) : '';
  const searchUrl = targetUrl
    ? `https://www.google.com/search?q=${encodeURIComponent(targetUrl.replace(/^https?:\/\//, '').split('/')[0])}`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
  <style>
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: #F4F0EB;
      color: #2A231E;
      padding: 20px;
      box-sizing: border-box;
    }
    .box {
      max-width: 420px;
      width: 100%;
      background: #FAF8F5;
      border: 1px solid #E2DBD1;
      border-radius: 10px;
      padding: 20px;
    }
    h1 { font-size: 15px; margin: 0 0 6px 0; font-weight: 600; color: #2A231E; }
    p { font-size: 13px; line-height: 1.5; color: #7A6C60; margin: 0 0 14px 0; word-break: break-word; }
    .url { font-family: monospace; font-size: 11px; color: #5C4F44; background: #EFEAE4; padding: 8px 10px; border-radius: 6px; margin-bottom: 14px; word-break: break-all; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    a.btn, button.btn {
      font-size: 12px;
      font-weight: 500;
      padding: 7px 12px;
      border-radius: 6px;
      text-decoration: none;
      border: 1px solid #DDD5CB;
      background: #FAF8F5;
      color: #2A231E;
      cursor: pointer;
    }
    a.primary {
      border-color: #2A231E;
      background: #2A231E;
      color: #FAF8F5;
    }
  </style>
</head>
<body>
  <div class="box">
    <h1>${safeTitle}</h1>
    <p>${safeMsg}</p>
    ${safeUrl ? `<div class="url">${safeUrl}</div>` : ''}
    <div class="actions">
      ${safeUrl ? `<a class="btn primary" href="${safeUrl}" target="_blank" rel="noopener noreferrer">Open in New Tab</a>` : ''}
      ${searchUrl ? `<a class="btn" href="${escapeHtml(searchUrl)}">Search Site</a>` : ''}
    </div>
  </div>
  ${buildBridgeScript(cellId, targetUrl)}
</body>
</html>`;
}

async function fetchRemoteResource(rawUrl: string): Promise<{ response: globalThis.Response; finalUrl: string }> {
  const validated = await validateExternalUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await safeFetch(validated.href, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });

    const finalUrl = response.url || validated.href;
    await validateExternalUrl(finalUrl);
    return { response, finalUrl };
  } finally {
    clearTimeout(timer);
  }
}

async function readResponseWithLimit(response: globalThis.Response): Promise<Buffer> {
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    throw new Error('Response exceeded the 5MB safety limit.');
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const arr = await response.arrayBuffer();
    return Buffer.from(arr);
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error('Response exceeded the 5MB safety limit.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks);
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  // Public service: bounded concurrency/rate and no executable third-party HTML.
  let activeRequests = 0;
  let requestCount = 0;
  let windowStarted = Date.now();
  app.use(['/api/can-embed', '/api/proxy'], (req, res, next) => {
    // Only our hosted frontend may read the non-authenticated embeddability check.
    const caller = req.headers.origin;
    if (req.originalUrl.startsWith('/api/can-embed')) {
      res.vary('Origin');
      if (caller && FIREBASE_ORIGINS.some(origin => origin === caller)) res.setHeader('Access-Control-Allow-Origin', caller);
    }
    if (Date.now() - windowStarted >= 60_000) { windowStarted = Date.now(); requestCount = 0; }
    if (activeRequests >= 12 || requestCount >= 180) {
      res.setHeader('Retry-After', '10');
      res.status(429).send('PaneGrid is busy. Try again shortly.');
      return;
    }
    activeRequests++; requestCount++;
    let released = false;
    const release = () => { if (!released) { released = true; activeRequests--; } };
    res.on('close', release); res.on('finish', release);
    const nonce = randomBytes(18).toString('base64');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), clipboard-read=(), clipboard-write=()');
    if (req.originalUrl.startsWith('/api/proxy')) {
      res.setHeader('Content-Security-Policy', [
        'sandbox allow-scripts allow-forms allow-popups',
        "default-src 'none'", `script-src 'nonce-${nonce}'`, "script-src-attr 'none'",
        "style-src 'unsafe-inline' https: http:", 'img-src https: http: data:',
        'font-src https: http: data:', "connect-src 'none'", "object-src 'none'",
        "frame-src 'none'", `frame-ancestors 'self' ${FIREBASE_ORIGINS.join(' ')}`, "form-action 'none'", 'base-uri https: http:',
      ].join('; '));
    }
    proxyNonce.run(nonce, next);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.get('/api/can-embed', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl) {
      res.json({ direct: true });
      return;
    }
    try {
      const cleanRaw = unwrapSearchRedirect(rawUrl);
      const parsed = await validateExternalUrl(cleanRaw);
      const host = parsed.hostname.toLowerCase();

      if (
        ((host === 'www.google.com' || host === 'google.com') && parsed.searchParams.get('igu') === '1') ||
        ((host === 'youtube.com' || host.endsWith('.youtube.com')) && parsed.pathname.startsWith('/embed/')) ||
        ((host === 'openstreetmap.org' || host.endsWith('.openstreetmap.org')) && parsed.pathname.includes('/export/embed.html'))
      ) {
        res.json({ direct: true });
        return;
      }

      if (isYouTubePageUrl(parsed)) {
        res.json({ direct: false });
        return;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        let response = await safeFetch(parsed.href, {
          method: 'HEAD',
          redirect: 'follow',
          signal: controller.signal,
          headers: { 'User-Agent': BROWSER_UA },
        });
        if (
          response.status === 400 ||
          response.status === 403 ||
          response.status === 405 ||
          response.status === 429 ||
          response.status === 501
        ) {
          response = await safeFetch(parsed.href, {
            method: 'GET',
            redirect: 'follow',
            signal: controller.signal,
            headers: { 'User-Agent': BROWSER_UA },
          });
        }

        const xfo = (response.headers.get('x-frame-options') || '').toLowerCase();
        const csp = (response.headers.get('content-security-policy') || '').toLowerCase();
        const blockedByXfo = xfo.includes('deny') || xfo.includes('sameorigin');

        let blockedByCsp = false;
        const faMatches = csp.matchAll(/frame-ancestors\s+([^;,]+)/gi);
        for (const faMatch of faMatches) {
          const tokens = faMatch[1].trim().split(/\s+/).filter(Boolean);
          const allowsAny = tokens.some((t) => t === '*' || t === 'https:' || t === 'http:');
          if (tokens.length > 0 && !allowsAny) {
            blockedByCsp = true;
            break;
          }
        }

        res.json({ direct: !(blockedByXfo || blockedByCsp) });
      } finally {
        clearTimeout(timer);
      }
    } catch {
      res.json({ direct: true });
    }
  });

  app.get('/api/proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const cellId = typeof req.query.cellId === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(req.query.cellId) ? req.query.cellId : 'cell-1';

    if (!rawUrl) {
      res.status(400).type('text/html').send(
        renderProxyFallbackHtml('No URL Provided', 'Enter a web address in the cell address bar.', '', cellId),
      );
      return;
    }

    try {
      const cleanRaw = unwrapSearchRedirect(rawUrl);
      const parsed = await validateExternalUrl(cleanRaw);

      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cache-Control', 'no-store');

      if (isYouTubePageUrl(parsed)) {
        const ytHtml = await handleYouTubeProxy(parsed, cellId);
        res.status(200).type('text/html; charset=utf-8').send(ytHtml);
        return;
      }

      const { response, finalUrl } = await fetchRemoteResource(parsed.href);
      const contentType = (response.headers.get('content-type') || 'text/html').toLowerCase();
      const buf = await readResponseWithLimit(response);

      if (!response.ok) {
        res.status(200).type('text/html; charset=utf-8').send(
          renderProxyFallbackHtml(
            `Site Restricted (${response.status})`,
            `This website blocked embedded access (HTTP ${response.status}). You can open it in a new browser tab.`,
            finalUrl,
            cellId,
          ),
        );
        return;
      }

      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        let html = buf.toString('utf-8');

        // Detect Cloudflare / bot challenge pages that spin forever inside iframes
        if (
          /Just a moment\.\.\./i.test(html) &&
          /(cf-browser-verification|challenge-platform|_cf_chl_opt)/i.test(html)
        ) {
          res.status(200).type('text/html; charset=utf-8').send(
            renderProxyFallbackHtml(
              'Bot Protection Detected',
              'This website requires a direct browser verification check that cannot run inside a split cell.',
              finalUrl,
              cellId,
            ),
          );
          return;
        }

        html = html
          .replace(/<meta[^>]+http-equiv=["']?(Content-Security-Policy|X-Frame-Options|Refresh)["']?[^>]*>/gi, '')
          .replace(/<base[^>]*>/gi, '');

        const headInject = `<base href="${escapeHtml(finalUrl)}" target="_self">\n${buildHeadShimScript(cellId)}`;
        const bridge = buildBridgeScript(cellId, finalUrl);

        if (/<head[^>]*>/i.test(html)) {
          html = html.replace(/<head[^>]*>/i, (match) => `${match}\n${headInject}`);
        } else if (/<html[^>]*>/i.test(html)) {
          html = html.replace(/<html[^>]*>/i, (match) => `${match}\n<head>${headInject}</head>`);
        } else {
          html = `<head>${headInject}</head>\n${html}`;
        }

        if (/<\/body>/i.test(html)) {
          html = html.replace(/<\/body>/i, `${bridge}\n</body>`);
        } else {
          html = `${html}\n${bridge}`;
        }

        res.status(200).type('text/html; charset=utf-8').send(html);
        return;
      }

      if (contentType.includes('application/json') || contentType.includes('text/plain')) {
        let text = buf.toString('utf-8');
        if (contentType.includes('application/json')) {
          try {
            text = JSON.stringify(JSON.parse(text), null, 2);
          } catch {
            // keep raw
          }
        }
        const preHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(finalUrl)}</title>
          <style>body{margin:0;padding:16px;font-family:monospace;font-size:12px;line-height:1.55;background:#fafafa;color:#171717;white-space:pre-wrap;word-break:break-word;}</style>
          </head><body>${escapeHtml(text)}${buildBridgeScript(cellId, finalUrl)}</body></html>`;
        res.status(200).type('text/html; charset=utf-8').send(preHtml);
        return;
      }

      if (contentType.startsWith('image/')) {
        res.status(200).type(contentType).send(buf);
        return;
      }

      res.status(200).type('text/html; charset=utf-8').send(
        renderProxyFallbackHtml(
          'Preview Unavailable',
          `This link points to "${contentType}". Open it in a new tab to view or download.`,
          finalUrl,
          cellId,
        ),
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load the requested page.';
      res.status(200).type('text/html; charset=utf-8').send(
        renderProxyFallbackHtml('Could Not Load Page', msg, rawUrl, cellId),
      );
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const host = process.env.HOST || '0.0.0.0';
  app.listen(PORT, host, () => {
    console.log(`PaneGrid server running on http://${host}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
