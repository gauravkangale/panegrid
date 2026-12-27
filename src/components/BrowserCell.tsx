import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bookmark,
  ExternalLink,
  Maximize2,
  Minimize2,
  RotateCw,
  Search,
  X,
} from 'lucide-react';
import type { BookmarkItem, CellItem, SearchEngine } from '../types';
import { inPaneResultsUrl } from '../data/presets';

export interface CellNavActions {
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
}

interface BrowserCellProps {
  cell: CellItem;
  index: number;
  isSelected: boolean;
  isExpanded: boolean;
  showHeader: boolean;
  isBookmarked: boolean;
  canRemove: boolean;
  isResizingGrid?: boolean;
  isCheckingEmbed?: boolean;
  arrangeMode?: boolean;
  isTapSelected?: boolean;
  isDragSource?: boolean;
  isDropTarget?: boolean;
  searchEngine?: SearchEngine;
  bookmarks: BookmarkItem[];
  gridStyle?: React.CSSProperties;
  reserveTopRightCorner?: boolean;
  onSelect: () => void;
  onHover?: () => void;
  onStartArrangeDrag?: (cellId: string, e: React.PointerEvent) => void;
  onRegisterNavActions?: (cellId: string, actions: CellNavActions | null) => void;
  onNavigate: (cellId: string, url: string) => void;
  onHome: (cellId: string) => void;
  onBack: (cellId: string) => void;
  onForward: (cellId: string) => void;
  onReload: (cellId: string) => void;
  onToggleExpand: (cellId: string) => void;
  onRemove: (cellId: string) => void;
  onToggleBookmark: (cell: CellItem) => void;
}

export function BrowserCell({
  cell,
  index,
  isSelected,
  isExpanded,
  showHeader,
  isBookmarked,
  canRemove,
  isResizingGrid,
  isCheckingEmbed,
  arrangeMode,
  isTapSelected,
  isDragSource,
  isDropTarget,
  searchEngine = 'google',
  bookmarks,
  gridStyle,
  reserveTopRightCorner,
  onSelect,
  onHover,
  onStartArrangeDrag,
  onRegisterNavActions,
  onNavigate,
  onHome,
  onBack,
  onForward,
  onReload,
  onToggleExpand,
  onRemove,
  onToggleBookmark,
}: BrowserCellProps) {
  const searchLabel =
    searchEngine === 'duckduckgo' ? 'DuckDuckGo' : searchEngine === 'bing' ? 'Bing' : 'Google';
  const [inputValue, setInputValue] = useState(cell.url);
  const [isLoading, setIsLoading] = useState(false);
  const [internalBackDepth, setInternalBackDepth] = useState(0);
  const [internalForwardDepth, setInternalForwardDepth] = useState(0);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const awaitingInitialLoadRef = useRef(false);
  const pendingStepRef = useRef<0 | -1 | 1>(0);
  const initialLoadTimeRef = useRef(0);
  const swipeAccXRef = useRef(0);
  const swipeResetTimerRef = useRef<number | null>(null);
  const lastSwipeAtRef = useRef(0);

  useEffect(() => {
    setInputValue(cell.url);
  }, [cell.url]);

  useEffect(() => {
    awaitingInitialLoadRef.current = Boolean(cell.url);
    pendingStepRef.current = 0;
    initialLoadTimeRef.current = Date.now();
    setInternalBackDepth(0);
    setInternalForwardDepth(0);
    setIsLoading(Boolean(cell.url));

    if (!cell.url) return;
    const safetyTimer = window.setTimeout(() => setIsLoading(false), 8000);
    return () => window.clearTimeout(safetyTimer);
  }, [cell.url, cell.mode, cell.refreshKey]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cell.locked) return;
    const trimmed = inputValue.trim();
    if (!trimmed) return;
    onNavigate(cell.id, trimmed);
  };

  const canGoBack = cell.historyIndex > 0 || internalBackDepth > 0;
  const canGoForward =
    (cell.historyIndex >= 0 && cell.historyIndex < cell.history.length - 1) ||
    internalForwardDepth > 0;
  const headerVisible = showHeader || isExpanded;

  const goBack = useCallback(() => {
    if (cell.locked) return;
    if (internalBackDepth > 0) {
      pendingStepRef.current = -1;
      setInternalBackDepth((d) => Math.max(0, d - 1));
      setInternalForwardDepth((d) => d + 1);
      setIsLoading(true);
      try {
        const cw = iframeRef.current?.contentWindow;
        if (cw) {
          cw.history.back();
          return;
        }
      } catch {
        // Cross-origin iframe: step browser's joint session history back
      }
      window.history.back();
      return;
    }
    if (cell.historyIndex > 0) {
      onBack(cell.id);
    }
  }, [cell.id, cell.locked, cell.historyIndex, internalBackDepth, onBack]);

  const goForward = useCallback(() => {
    if (cell.locked) return;
    if (internalForwardDepth > 0) {
      pendingStepRef.current = 1;
      setInternalForwardDepth((d) => Math.max(0, d - 1));
      setInternalBackDepth((d) => d + 1);
      setIsLoading(true);
      try {
        const cw = iframeRef.current?.contentWindow;
        if (cw) {
          cw.history.forward();
          return;
        }
      } catch {
        // Cross-origin iframe: step browser's joint session history forward
      }
      window.history.forward();
      return;
    }
    if (cell.historyIndex >= 0 && cell.historyIndex < cell.history.length - 1) {
      onForward(cell.id);
    }
  }, [cell.id, cell.locked, cell.historyIndex, cell.history.length, internalForwardDepth, onForward]);

  const reload = useCallback(() => {
    if (!cell.url) return;
    setIsLoading(true);
    if (cell.mode === 'proxy') {
      try {
        const cw = iframeRef.current?.contentWindow;
        if (cw) {
          cw.location.reload();
          return;
        }
      } catch {
        // fall through to React reload
      }
    }
    onReload(cell.id);
  }, [cell.id, cell.url, cell.mode, onReload]);

  useEffect(() => {
    if (!onRegisterNavActions) return;
    onRegisterNavActions(cell.id, { goBack, goForward, reload });
    return () => onRegisterNavActions(cell.id, null);
  }, [cell.id, goBack, goForward, reload, onRegisterNavActions]);

  const handleIframeLoad = () => {
    setIsLoading(false);
    if (awaitingInitialLoadRef.current) {
      awaitingInitialLoadRef.current = false;
      initialLoadTimeRef.current = Date.now();
      return;
    }
    if (pendingStepRef.current !== 0) {
      pendingStepRef.current = 0;
      return;
    }
    if (Date.now() - initialLoadTimeRef.current > 400) {
      setInternalBackDepth((d) => d + 1);
      setInternalForwardDepth(0);
    }
  };

  const handleCellWheel = (e: React.WheelEvent<HTMLElement>) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.4 || Math.abs(e.deltaX) < 8) return;
    const now = Date.now();
    if (now - lastSwipeAtRef.current < 650) return;

    swipeAccXRef.current += e.deltaX;
    if (swipeResetTimerRef.current) window.clearTimeout(swipeResetTimerRef.current);
    swipeResetTimerRef.current = window.setTimeout(() => {
      swipeAccXRef.current = 0;
    }, 180);

    if (swipeAccXRef.current <= -85) {
      swipeAccXRef.current = 0;
      lastSwipeAtRef.current = now;
      goBack();
    } else if (swipeAccXRef.current >= 85) {
      swipeAccXRef.current = 0;
      lastSwipeAtRef.current = now;
      goForward();
    }
  };

  const iframeSrc =
    cell.url && cell.mode === 'proxy'
      ? `/api/proxy?url=${encodeURIComponent(cell.url)}&cellId=${encodeURIComponent(cell.id)}&rk=${cell.refreshKey}`
      : cell.url && cell.mode === 'direct'
        ? cell.url
        : '';

  // Top-level navigation uses the browser's own authenticated session.
  // Never transfer account cookies into an iframe or the proxy.
  const providerLink = (() => {
    try {
      const u = new URL(cell.url);
      const host = u.hostname.toLowerCase();
      if (host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be') {
        const match = /^\/embed\/([A-Za-z0-9_-]{11})$/.exec(u.pathname);
        if (match) {
          const watch = new URL('https://www.youtube.com/watch');
          watch.searchParams.set('v', match[1]);
          const start = u.searchParams.get('start');
          if (start) watch.searchParams.set('t', start);
          return { label: 'YOUTUBE', url: watch.href, isYouTube: true };
        }
        return { label: 'YOUTUBE', url: u.href, isYouTube: true };
      }
      if (host === 'google.com' || host === 'www.google.com') {
        u.searchParams.delete('igu');
        return { label: 'GOOGLE', url: u.href, isYouTube: false };
      }
      if (host === 'www.bing.com' && u.pathname === '/search') return { label: 'BING', url: u.href, isYouTube: false };
      if (host === 'html.duckduckgo.com' || host === 'duckduckgo.com') return { label: 'DUCKDUCKGO', url: u.href, isYouTube: false };
    } catch {
      // Not a provider page.
    }
    return null;
  })();

  const alternativeResultsUrl = inPaneResultsUrl(cell.url);

  const canArrangeCell = Boolean(arrangeMode && !isExpanded && canRemove && onStartArrangeDrag);
  const cellNumber = index + 1;

  return (
    <section
      data-cell-id={cell.id}
      data-draft-selected={isSelected ? "true" : "false"}
      onMouseDown={(e) => {
        onSelect();
        if (e.button === 3) {
          e.preventDefault();
          goBack();
        } else if (e.button === 4) {
          e.preventDefault();
          goForward();
        }
      }}
      onMouseEnter={onHover}
      onWheel={handleCellWheel}
      aria-label={cell.label}
      style={isExpanded ? undefined : gridStyle}
      className={
        isExpanded
          ? 'fixed inset-0 z-[32] flex flex-col bg-[#F7F6F0] dark:bg-[#20211D] overflow-hidden'
          : `relative flex flex-col bg-[#F7F6F0] dark:bg-[#20211D] overflow-hidden min-h-0 h-full sm:[grid-column:var(--pg-col-span)] sm:[grid-row:var(--pg-row-span)] transition-[opacity,transform] duration-150 ${
              isDragSource ? 'opacity-45 scale-[0.98]' : ''
            }`
      }
    >
      {/* Collapsible Minimal Cell Bar */}
      {headerVisible && (
        <div
          className={`pg-draft-cellbar relative h-9 shrink-0 px-2 border-b flex items-center gap-1.5 transition-colors ${
            reserveTopRightCorner || isExpanded ? 'pr-11' : ''
          } ${
            isSelected
              ? 'bg-[#EEEEE6] dark:bg-[#282922] border-[#BDBCB4] dark:border-[#35362F]'
              : 'bg-[#F7F6F0] dark:bg-[#20211D] border-[#CFCEC5] dark:border-[#2D2E29]'
          }`}
        >
          <button type="button"
            onClick={() => onHome(cell.id)}
            disabled={cell.locked}
            aria-label={`Pane ${cellNumber} homepage`}
            title={cell.locked ? 'Unlock the pane in Settings to return home' : 'Return this pane to homepage'}
            className={`w-5 h-5 inline-flex items-center justify-center rounded-none font-display text-[11px] font-semibold tabular-nums shrink-0 cursor-pointer hover:ring-1 hover:ring-[#D9461B] focus-visible:outline-2 focus-visible:outline-[#D9461B] disabled:cursor-not-allowed ${
              isSelected
                ? 'bg-[#282828] text-[#F7F6F0] dark:bg-[#F3F2EB] dark:text-[#1A1B17]'
                : 'bg-[#E6E5DD] text-[#4B4C46] dark:bg-[#2A2B25] dark:text-[#C5C4BB]'
            }`}
          >
            {cellNumber}
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={!canGoBack || cell.locked}
              onClick={goBack}
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#282828] dark:text-[#F3F2EB] hover:bg-[#E6E5DD] dark:hover:bg-[#2D2E29] active:scale-90 disabled:opacity-25 disabled:pointer-events-none cursor-pointer transition-all duration-150"
              title="Back"
              aria-label="Back"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canGoForward || cell.locked}
              onClick={goForward}
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#282828] dark:text-[#F3F2EB] hover:bg-[#E6E5DD] dark:hover:bg-[#2D2E29] active:scale-90 disabled:opacity-25 disabled:pointer-events-none cursor-pointer transition-all duration-150"
              title="Forward"
              aria-label="Forward"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!cell.url}
              onClick={reload}
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#282828] dark:text-[#F3F2EB] hover:bg-[#E6E5DD] dark:hover:bg-[#2D2E29] active:scale-90 disabled:opacity-25 disabled:pointer-events-none cursor-pointer transition-all duration-150"
              title="Reload"
              aria-label="Reload"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex-1 min-w-0">
            <input
              type="text"
              value={inputValue}
              readOnly={cell.locked}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={`Search ${searchLabel} or URL...`}
              className={`w-full h-6 px-2.5 text-[11px] font-mono rounded-none border transition-colors focus:outline-none ${
                cell.locked
                  ? 'bg-[#EEEEE6] dark:bg-[#151611] border-[#AAA9A0] dark:border-[#2D2E29] text-[#686962] cursor-not-allowed'
                  : 'bg-[#F3F2EB] dark:bg-[#151611] border-[#BDBCB4] dark:border-[#35362F] text-[#282828] dark:text-[#F3F2EB] placeholder:text-[#686962] focus:bg-[#F7F6F0] dark:focus:bg-[#20211D] focus:border-[#686962] dark:focus:border-[#A8A89F]'
              }`}
            />
          </form>

          <div className="flex items-center gap-0.5 shrink-0">
            {cell.url && (
              <>
                <button
                  type="button"
                  onClick={() => onToggleBookmark(cell)}
                  className={`h-6 w-6 inline-flex items-center justify-center rounded-full active:scale-90 transition-all duration-150 cursor-pointer ${
                    isBookmarked
                      ? 'text-[#282828] dark:text-[#F3F2EB] bg-[#E0DFD7] dark:bg-[#35362F]'
                      : 'text-[#575952] dark:text-[#A8A89F] hover:bg-[#E6E5DD] dark:hover:bg-[#2D2E29]'
                  }`}
                  title={isBookmarked ? 'Remove bookmark' : 'Bookmark'}
                >
                  <Bookmark className="w-3 h-3" fill={isBookmarked ? 'currentColor' : 'none'} />
                </button>
                <a
                  href={providerLink?.url || cell.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#575952] dark:text-[#A8A89F] hover:bg-[#E6E5DD] dark:hover:bg-[#2D2E29] hover:text-[#282828] dark:hover:text-[#F3F2EB] transition-colors"
                  title="Open in browser using your normal session"
                >
                  <ExternalLink className="w-3 h-3" />
                </a>
              </>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleExpand(cell.id);
              }}
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#575952] dark:text-[#A8A89F] hover:bg-[#E6E5DD] dark:hover:bg-[#2D2E29] hover:text-[#282828] dark:hover:text-[#F3F2EB] active:scale-90 transition-all duration-150 cursor-pointer"
              title={isExpanded ? 'Restore' : 'Expand'}
            >
              {isExpanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>

            {canRemove && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(cell.id);
                }}
                className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#62635D] hover:text-[#282828] dark:hover:text-[#F3F2EB] hover:bg-[#E6E5DD] dark:hover:bg-[#2D2E29] active:scale-90 transition-all duration-150 cursor-pointer"
                title="Delete cell"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {isLoading && (
            <div className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[#CFCEC5] dark:bg-[#2D2E29] overflow-hidden">
              <div className="h-full w-1/3 bg-[#686962] dark:bg-[#BFBEB6] animate-pg-progress" />
            </div>
          )}
        </div>
      )}

      {providerLink && (
        <div className="pg-draft-searchbar">
          <span>{providerLink.label} / {providerLink.label === 'GOOGLE' ? 'EMBEDDED' : 'VIEW'}</span>
          <div className="pg-provider-actions">
            {alternativeResultsUrl && (
              <button type="button" disabled={cell.locked} onClick={() => onNavigate(cell.id, alternativeResultsUrl)}
                title="Search the same query using Bing so result links route through PaneGrid">
                BING / IN-PANE <ArrowRight size={12} aria-hidden="true" />
              </button>
            )}
          <a href={providerLink.url} target="_blank" rel="noopener noreferrer"
             title="Open in your regular browser for sign-in or sites that block embedding">
            {providerLink.isYouTube ? 'OPEN ON YOUTUBE' : 'OPEN IN BROWSER'} <ExternalLink size={12} aria-hidden="true" />
          </a>
          </div>
        </div>
      )}

      {/* Website Viewport */}
      <div className="relative flex-1 min-h-0 bg-[#F3F2EB] dark:bg-[#1A1B17] overflow-hidden">
        {!cell.url ? (
          <div className="pg-draft-sheet">
            <div className="pg-draft-frame" aria-hidden="true">
              <i /><i /><i /><i />
            </div>
            <div className="pg-draft-meta">
              <span className="pg-draft-index">[{String(cellNumber).padStart(2, '0')}]</span>
              <span className="pg-draft-status"><i aria-hidden="true" /> {isSelected ? 'ACTIVE PANE' : 'EMPTY PANE'}</span>
            </div>
            <div className="pg-draft-content animate-pg-panel">
              <form onSubmit={handleSubmit} className="pg-draft-search">
                <Search className="pg-draft-search-icon" size={16} strokeWidth={1.6} />
                <input
                  type="text"
                  value={inputValue}
                  readOnly={cell.locked}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={`Search ${searchLabel} or enter URL`}
                  aria-label={`Search ${searchLabel} or enter URL in pane ${cellNumber}`}
                />
                <button type="submit" disabled={cell.locked || !inputValue.trim()} aria-label="Go" title="Go" className="pg-draft-go">
                  <span>GO</span><ArrowRight size={16} strokeWidth={1.7} />
                </button>
              </form>
              {bookmarks.length > 0 && (
                <div className="pg-draft-bookmarks">
                  <div className="pg-draft-bookmarklabel"><span>QUICK ACCESS</span><span>[{String(Math.min(bookmarks.length,6)).padStart(2, '0')}]</span></div>
                  <div className="pg-draft-linkgrid">
                    {bookmarks.slice(0, 6).map((bm, i) => (
                      <button key={bm.id} type="button" disabled={cell.locked} onClick={() => onNavigate(cell.id, bm.url)} className="pg-draft-link" title={bm.title}>
                        <span className="pg-draft-linkindex" aria-hidden="true">{String(i+1).padStart(2,'0')}</span><span className="pg-draft-linkarrow" aria-hidden="true">↗</span><span className="pg-draft-linkname">{bm.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="pg-draft-foot" aria-hidden="true"><span>PG / {String(cellNumber).padStart(2,'0')}</span><span>PANEGRID</span></div>
          </div>
        ) : isCheckingEmbed ? (
          <div className="h-full w-full flex flex-col items-center justify-center bg-[#F3F2EB] dark:bg-[#1A1B17] text-[#686962] dark:text-[#A1A098] gap-2">
            <RotateCw className="w-4 h-4 animate-spin" />
            <span className="text-[11px] font-mono">Connecting…</span>
          </div>
        ) : (
          <div className="w-full h-full overflow-hidden bg-white">
            <iframe
              ref={iframeRef}
              key={`${cell.id}-${cell.mode}-${cell.refreshKey}-${cell.url}`}
              title={`${cell.label} — ${cell.url}`}
              src={iframeSrc}
              sandbox={
                cell.mode === 'proxy'
                  ? 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-presentation'
                  : undefined
              }
              referrerPolicy={cell.mode === 'proxy' ? 'no-referrer' : undefined}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen; geolocation"
              onLoad={handleIframeLoad}
              style={{
                width: `${100 / cell.zoom}%`,
                height: `${100 / cell.zoom}%`,
                transform: `scale(${cell.zoom})`,
                transformOrigin: 'top left',
              }}
              className={`border-0 bg-white ${isResizingGrid || !isSelected ? 'pointer-events-none' : ''}`}
            />
          </div>
        )}
        {/* On-Demand Arrange & Swap Overlay (appears only when enabled from Center menu) */}
        {canArrangeCell && (
          <div
            role="button"
            tabIndex={0}
            aria-label={`Cell ${cellNumber} — drag or tap to swap`}
            onPointerDown={(e) => onStartArrangeDrag?.(cell.id, e)}
            className={`absolute inset-0 z-20 flex flex-col items-center justify-center p-4 select-none touch-none cursor-grab active:cursor-grabbing backdrop-blur-[2px] transition-all duration-150 ${
              isDropTarget
                ? 'bg-[#282828]/18 dark:bg-[#F3F2EB]/16 ring-2 ring-inset ring-[#282828] dark:ring-[#F3F2EB]'
                : isTapSelected
                  ? 'bg-[#E6E5DD]/85 dark:bg-[#282922]/85 ring-2 ring-inset ring-[#282828] dark:ring-[#F3F2EB]'
                  : 'bg-[#F7F6F0]/76 dark:bg-[#1A1B17]/76 hover:bg-[#EEEEE6]/86 dark:hover:bg-[#23241F]/86'
            }`}
          >
            <div className="max-w-[200px] w-full flex flex-col items-center text-center gap-2 pointer-events-none animate-pg-panel">
              <div
                className={`w-9 h-9 rounded-xl border-[1.5px] flex items-center justify-center font-display text-sm font-semibold tabular-nums shadow-xs transition-transform duration-150 ${
                  isDropTarget || isTapSelected
                    ? 'scale-105 bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                    : 'bg-[#F7F6F0] dark:bg-[#23241F] border-[#282828]/35 dark:border-[#575952] text-[#282828] dark:text-[#F3F2EB]'
                }`}
              >
                {cellNumber}
              </div>
              <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB] truncate max-w-full">
                {cell.title || 'Empty'}
              </div>
              <div
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                  isDropTarget
                    ? 'bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                    : isTapSelected
                      ? 'bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                      : 'bg-[#EEEEE6] dark:bg-[#282922] text-[#575952] dark:text-[#A8A89F] border border-[#BDBCB4] dark:border-[#35362F]'
                }`}
              >
                <ArrowLeftRight className="w-3 h-3 shrink-0" />
                <span>
                  {isDropTarget
                    ? `Swap with Cell ${cellNumber}`
                    : isTapSelected
                      ? 'Tap another cell'
                      : 'Drag or tap to swap'}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
