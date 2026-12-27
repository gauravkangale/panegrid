import type {
  BookmarkItem,
  BrowseMode,
  CellItem,
  GridLayoutConfig,
  SearchEngine,
  WorkspaceState,
} from '../types';

export interface GridPresetItem {
  id: string;
  label: string;
  rows: number;
  cols: number;
  cellCount: number;
  spans?: Array<{ colSpan?: number; rowSpan?: number }>;
}

export const GRID_PRESETS: GridPresetItem[] = [
  { id: '1', label: '1', rows: 1, cols: 1, cellCount: 1 },
  { id: '2', label: '2', rows: 1, cols: 2, cellCount: 2 },
  {
    id: '3',
    label: '3',
    rows: 2,
    cols: 2,
    cellCount: 3,
    spans: [{ colSpan: 1, rowSpan: 1 }, { colSpan: 1, rowSpan: 1 }, { colSpan: 2, rowSpan: 1 }],
  },
  { id: '4', label: '4', rows: 2, cols: 2, cellCount: 4 },
  {
    id: '5',
    label: '5',
    rows: 2,
    cols: 3,
    cellCount: 5,
    spans: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 2, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
    ],
  },
  { id: '6', label: '6', rows: 2, cols: 3, cellCount: 6 },
  {
    id: '7',
    label: '7',
    rows: 3,
    cols: 3,
    cellCount: 7,
    spans: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 3, rowSpan: 1 },
    ],
  },
  {
    id: '8',
    label: '8',
    rows: 3,
    cols: 3,
    cellCount: 8,
    spans: [
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 1, rowSpan: 1 },
      { colSpan: 2, rowSpan: 1 },
    ],
  },
  { id: '9', label: '9', rows: 3, cols: 3, cellCount: 9 },
];

export const ZOOM_OPTIONS = [0.65, 0.75, 0.9, 1, 1.15];

export function unwrapRedirectUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    let target: string | null = null;

    if (hostMatches(host, 'duckduckgo.com') && parsed.pathname.startsWith('/l/')) {
      target = parsed.searchParams.get('uddg');
    } else if ((host === 'google.com' || host === 'www.google.com') && parsed.pathname === '/url') {
      target = parsed.searchParams.get('q') || parsed.searchParams.get('url');
    } else if (hostMatches(host, 'bing.com') && parsed.pathname.startsWith('/ck/')) {
      const encoded = parsed.searchParams.get('u');
      if (encoded?.startsWith('a1')) {
        const base64 = encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const bytes = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
        target = new TextDecoder().decode(bytes);
      }
    }
    if (target && /^https?:\/\//i.test(target)) {
      const url = new URL(target);
      if (!url.username && !url.password) return url.href;
    }
  } catch {
    // An invalid redirect remains an ordinary URL; do not follow its payload.
  }
  return raw;
}

// Google's native iframe cannot expose cross-origin result clicks to PaneGrid.
// Use an explicit alternate provider instead of silently changing the user's choice.
export function inPaneResultsUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if ((u.hostname === 'google.com' || u.hostname === 'www.google.com') && u.pathname === '/search') {
      const query = u.searchParams.get('q');
      if (query?.trim()) return `https://www.bing.com/search?${new URLSearchParams({ q: query })}`;
    }
  } catch {
    // The alternate route is meaningful only for a valid search URL.
  }
  return '';
}

export function normalizeUrlInput(raw: string, searchEngine: SearchEngine = 'google'): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Navigational shortcuts avoid sending explicit YouTube intent through an
  // embedded Google result that cannot navigate to YouTube's full website.
  const youtubeIntent = /^(?:youtube|yt)(?:\s*:\s*|\s+)(.+)$/i.exec(trimmed);
  if (/^(?:youtube|youtub|yt)$/i.test(trimmed)) return 'https://www.youtube.com/';
  if (youtubeIntent?.[1]?.trim()) {
    return `https://www.youtube.com/results?${new URLSearchParams({ search_query: youtubeIntent[1].trim() })}`;
  }

  const unwrapped = unwrapRedirectUrl(trimmed);

  try {
    if (/^https?:\/\//i.test(unwrapped)) {
      const u = new URL(unwrapped);
      const host = u.hostname.toLowerCase();

      // Use the official player only for a valid public YouTube video ID.
      let videoId: string | null | undefined;
      if (host === 'youtu.be') videoId = u.pathname.split('/')[1];
      if (hostMatches(host, 'youtube.com')) {
        if (u.pathname === '/watch') videoId = u.searchParams.get('v');
        if (/^\/(shorts|live)\//.test(u.pathname)) videoId = u.pathname.split('/')[2];
      }
      if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)) {
        const player = new URL(`https://www.youtube.com/embed/${videoId}`);
        const time = u.searchParams.get('start') || u.searchParams.get('t');
        if (time && /^\d+s?$/.test(time)) player.searchParams.set('start', String(Number.parseInt(time,10)));
        else if (time && /^(?:\d+h)?(?:\d+m)?(?:\d+s)?$/.test(time)) {
          const seconds = [...time.matchAll(/(\d+)([hms])/g)].reduce((sum, match) =>
            sum + Number(match[1]) * (match[2] === 'h' ? 3600 : match[2] === 'm' ? 60 : 1), 0);
          if (Number.isSafeInteger(seconds) && seconds > 0) player.searchParams.set('start', String(seconds));
        }
        return player.href;
      }

      if ((host === 'google.com' || host === 'www.google.com') && u.pathname === '/search' && u.searchParams.has('q')) {
        u.searchParams.set('igu', '1');
        return u.href;
      }
      return unwrapped;
    }
  } catch {
    // fall through
  }

  // A bare public hostname may include a port, a query string, or a fragment.
  if (!/\s/.test(unwrapped) && !/^[a-z][a-z0-9+.-]*:\/\//i.test(unwrapped)) {
    try {
      const candidate = new URL(`https://${unwrapped}`);
      if (!candidate.username && !candidate.password &&
          /(?:\.[a-z]{2,}|\.xn--[a-z0-9-]+)$/i.test(candidate.hostname)) {
        return normalizeUrlInput(candidate.href, searchEngine);
      }
    } catch {
      // Treat anything other than a valid hostname as search text.
    }
  }

  const params = new URLSearchParams({ q: unwrapped });
  if (searchEngine === 'duckduckgo') {
    // The HTML search interface renders results without provider-side JavaScript.
    return `https://html.duckduckgo.com/html/?${params}`;
  }
  if (searchEngine === 'bing') {
    return `https://www.bing.com/search?${params}`;
  }
  params.set('igu', '1');
  return `https://www.google.com/search?${params}`;

}

const KNOWN_PROXY_HOSTS = [
  'youtube.com',
  'youtu.be',
  'github.com',
  'gist.github.com',
  'x.com',
  'twitter.com',
  'reddit.com',
  'instagram.com',
  'facebook.com',
  'linkedin.com',
  'stackoverflow.com',
  'medium.com',
  'nytimes.com',
  'twitch.tv',
  'amazon.com',
  'amazon.in',
  'discord.com',
  'notion.so',
];

const KNOWN_DIRECT_HOSTS = [
  'wikipedia.org',
  'wikimedia.org',
  'archive.org',
  'openstreetmap.org',
  'desmos.com',
  'example.com',
];

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

export function isKnownDirectEmbedUrl(url: string): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if ((host === 'www.google.com' || host === 'google.com') && u.searchParams.get('igu') === '1') {
      return true;
    }
    if (hostMatches(host, 'youtube.com') && u.pathname.startsWith('/embed/')) {
      return true;
    }
    if (hostMatches(host, 'spotify.com') && u.pathname.startsWith('/embed/')) {
      return true;
    }
    return KNOWN_DIRECT_HOSTS.some((d) => hostMatches(host, d));
  } catch {
    return false;
  }
}

export function inferBrowseMode(url: string): BrowseMode {
  if (!url) return 'direct';
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    if (isKnownDirectEmbedUrl(url)) return 'direct';
    if (hostMatches(host, 'spotify.com') && !u.pathname.startsWith('/embed/')) {
      return 'proxy';
    }
    if (KNOWN_PROXY_HOSTS.some((d) => hostMatches(host, d))) {
      return 'proxy';
    }
  } catch {
    // fallback
  }
  return 'proxy';
}

export function extractDomainLabel(url: string): string {
  if (!url) return 'Empty';
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 24);
  }
}

export function createCell(
  index: number,
  url = '',
  mode?: BrowseMode,
  label?: string,
  zoom = 0.9,
  colSpan = 1,
  rowSpan = 1,
): CellItem {
  const cleanUrl = url ? normalizeUrlInput(url) : '';
  const resolvedMode = mode || 'proxy';
  return {
    id: `cell-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    label: label || `Cell ${index + 1}`,
    url: cleanUrl,
    title: cleanUrl ? extractDomainLabel(cleanUrl) : 'Empty',
    history: cleanUrl ? [cleanUrl] : [],
    historyIndex: cleanUrl ? 0 : -1,
    mode: resolvedMode,
    zoom,
    locked: false,
    refreshKey: 0,
    colSpan,
    rowSpan,
  };
}

export const DEFAULT_BOOKMARKS: BookmarkItem[] = [
  {
    id: 'bm-google',
    title: 'Google',
    url: 'https://www.google.com/?igu=1',
    preferredMode: 'direct',
  },
  {
    id: 'bm-youtube',
    title: 'YouTube',
    url: 'https://www.youtube.com/',
    preferredMode: 'proxy',
  },
  {
    id: 'bm-github',
    title: 'GitHub',
    url: 'https://github.com/',
    preferredMode: 'proxy',
  },
  {
    id: 'bm-wiki',
    title: 'Wikipedia',
    url: 'https://en.wikipedia.org/wiki/Main_Page',
    preferredMode: 'proxy',
  },
  {
    id: 'bm-reddit',
    title: 'Reddit',
    url: 'https://www.reddit.com/',
    preferredMode: 'proxy',
  },
  {
    id: 'bm-hn',
    title: 'Hacker News',
    url: 'https://news.ycombinator.com/',
    preferredMode: 'proxy',
  },
];

export const LAYOUT_PACKS: Array<{
  id: string;
  name: string;
  layout: GridLayoutConfig;
  items: Array<{ label: string; url: string; mode: BrowseMode; zoom: number; colSpan?: number; rowSpan?: number }>;
}> = [
  {
    id: 'pack-3-trio',
    name: '3 Cells (2+1)',
    layout: { rows: 2, cols: 2, fitViewport: true },
    items: [
      { label: 'Google', url: 'https://www.google.com/?igu=1', mode: 'direct', zoom: 0.9, colSpan: 1, rowSpan: 1 },
      { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Main_Page', mode: 'direct', zoom: 0.9, colSpan: 1, rowSpan: 1 },
      { label: 'Archive.org', url: 'https://archive.org/', mode: 'direct', zoom: 0.9, colSpan: 2, rowSpan: 1 },
    ],
  },
  {
    id: 'pack-research-2x2',
    name: 'Research (2×2)',
    layout: { rows: 2, cols: 2, fitViewport: true },
    items: [
      { label: 'Google', url: 'https://www.google.com/?igu=1', mode: 'direct', zoom: 0.9 },
      { label: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Main_Page', mode: 'direct', zoom: 0.9 },
      { label: 'Map', url: 'https://www.openstreetmap.org/export/embed.html?bbox=-0.15%2C51.48%2C-0.08%2C51.53&layer=mapnik', mode: 'direct', zoom: 1 },
      { label: 'Archive.org', url: 'https://archive.org/', mode: 'direct', zoom: 0.9 },
    ],
  },
];

export function createInitialWorkspaceState(): WorkspaceState {
  return {
    layout: {
      rows: 2,
      cols: 2,
      fitViewport: true,
      showCellHeaders: false,
      autoHideOrbs: false,
      enableDragSwap: true,
      gridGapPx: 1,
      highContrastDividers: false,
      reduceMotion: false,
      defaultZoom: 0.9,
      autoReloadSeconds: 0,
      searchEngine: 'google',
      colWeights: [1, 1],
      rowWeights: [1, 1],
    },
    cells: [
      createCell(0, '', 'proxy', 'Cell 1', 0.9),
      createCell(1, '', 'proxy', 'Cell 2', 0.9),
      createCell(2, '', 'proxy', 'Cell 3', 0.9),
      createCell(3, '', 'proxy', 'Cell 4', 0.9),
    ],
    bookmarks: DEFAULT_BOOKMARKS,
  };
}
