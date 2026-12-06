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
    if (parsed.hostname.includes('duckduckgo.com') && parsed.pathname.startsWith('/l/')) {
      const uddg = parsed.searchParams.get('uddg');
      if (uddg) return uddg;
    }
    if (parsed.hostname.includes('google.') && parsed.pathname === '/url') {
      const target = parsed.searchParams.get('q') || parsed.searchParams.get('url');
      if (target) return target;
    }
  } catch {
    // ignore
  }
  return raw;
}

export function normalizeUrlInput(raw: string, searchEngine: SearchEngine = 'google'): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  const unwrapped = unwrapRedirectUrl(trimmed);

  try {
    if (/^https?:\/\//i.test(unwrapped)) {
      const u = new URL(unwrapped);
      const host = u.hostname.toLowerCase();

      // Convert YouTube video links to direct embeddable player URLs
      if (host === 'youtu.be' && u.pathname.length > 1) {
        const videoId = u.pathname.slice(1).split('/')[0];
        if (videoId) return `https://www.youtube.com/embed/${videoId}`;
      }
      if (host.includes('youtube.com')) {
        if (u.pathname === '/watch') {
          const videoId = u.searchParams.get('v');
          if (videoId) return `https://www.youtube.com/embed/${videoId}`;
        }
        if (u.pathname.startsWith('/shorts/')) {
          const videoId = u.pathname.split('/')[2];
          if (videoId) return `https://www.youtube.com/embed/${videoId}`;
        }
      }

      return unwrapped;
    }
  } catch {
    // fall through
  }

  if (!/\s/.test(unwrapped) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(unwrapped)) {
    return normalizeUrlInput(`https://${unwrapped}`, searchEngine);
  }

  const encoded = encodeURIComponent(unwrapped);
  if (searchEngine === 'duckduckgo') {
    return `https://duckduckgo.com/?q=${encoded}`;
  }
  if (searchEngine === 'bing') {
    return `https://www.bing.com/search?q=${encoded}`;
  }
  return `https://www.google.com/search?q=${encoded}`;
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
