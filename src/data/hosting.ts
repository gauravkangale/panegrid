// Only the owned Firebase origins use the existing public, sandboxed Render API.
export const FIREBASE_ORIGINS = ['https://pad-67122.web.app', 'https://pad-67122.firebaseapp.com', 'https://pg.grvua.me'] as const;
export const RENDER_API = 'https://panegrid.onrender.com';
export function apiBase(origin: string): string {
  return FIREBASE_ORIGINS.some(value => origin === value) ? RENDER_API : '';
}
export function proxyFrameUrl(origin: string, url: string, id: string, refreshKey: number): string {
  return apiBase(origin) + '/api/proxy?' + new URLSearchParams({url, cellId: id, rk: String(refreshKey)});
}
export function isOwnedProxyFrame(origin: string, src: string): boolean {
  try {
    const url = new URL(src, origin);
    return url.origin === (apiBase(origin) || origin) && url.pathname === '/api/proxy';
  } catch { return false; }
}
