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

  const canArrangeCell = Boolean(arrangeMode && !isExpanded && canRemove && onStartArrangeDrag);
  const cellNumber = index + 1;

  return (
    <section
      data-cell-id={cell.id}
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
          ? 'fixed inset-0 z-[32] flex flex-col bg-[#FAF8F5] dark:bg-[#211D1A] overflow-hidden'
          : `relative flex flex-col bg-[#FAF8F5] dark:bg-[#211D1A] overflow-hidden min-h-0 h-full sm:[grid-column:var(--pg-col-span)] sm:[grid-row:var(--pg-row-span)] transition-[opacity,transform] duration-150 ${
              isDragSource ? 'opacity-45 scale-[0.98]' : ''
            }`
      }
    >
      {/* Collapsible Minimal Cell Bar */}
      {headerVisible && (
        <div
          className={`relative h-9 shrink-0 px-2 border-b flex items-center gap-1.5 transition-colors ${
            reserveTopRightCorner || isExpanded ? 'pr-11' : ''
          } ${
            isSelected
              ? 'bg-[#EFEAE4] dark:bg-[#2B2622] border-[#DDD5CB] dark:border-[#3A332D]'
              : 'bg-[#FAF8F5] dark:bg-[#211D1A] border-[#E5DED5] dark:border-[#332D28]'
          }`}
        >
          <span
            className={`w-5 h-5 inline-flex items-center justify-center rounded-md font-display text-[11px] font-semibold tabular-nums shrink-0 ${
              isSelected
                ? 'bg-[#2A231E] text-[#FAF8F5] dark:bg-[#F4F0EB] dark:text-[#1C1917]'
                : 'bg-[#EAE3DA] text-[#5C4F44] dark:bg-[#2E2924] dark:text-[#C5BBB0]'
            }`}
          >
            {cellNumber}
          </span>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={!canGoBack || cell.locked}
              onClick={goBack}
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#2A231E] dark:text-[#F4F0EB] hover:bg-[#EAE3DA] dark:hover:bg-[#332D28] active:scale-90 disabled:opacity-25 disabled:pointer-events-none cursor-pointer transition-all duration-150"
              title="Back"
              aria-label="Back"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canGoForward || cell.locked}
              onClick={goForward}
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#2A231E] dark:text-[#F4F0EB] hover:bg-[#EAE3DA] dark:hover:bg-[#332D28] active:scale-90 disabled:opacity-25 disabled:pointer-events-none cursor-pointer transition-all duration-150"
              title="Forward"
              aria-label="Forward"
            >
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!cell.url}
              onClick={reload}
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#2A231E] dark:text-[#F4F0EB] hover:bg-[#EAE3DA] dark:hover:bg-[#332D28] active:scale-90 disabled:opacity-25 disabled:pointer-events-none cursor-pointer transition-all duration-150"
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
              className={`w-full h-6 px-2.5 text-[11px] font-mono rounded-full border transition-colors focus:outline-none ${
                cell.locked
                  ? 'bg-[#EFEAE4] dark:bg-[#191614] border-[#E2DBD1] dark:border-[#332D28] text-[#96877B] cursor-not-allowed'
                  : 'bg-[#F4F0EB] dark:bg-[#191614] border-[#DDD5CB] dark:border-[#3A332D] text-[#2A231E] dark:text-[#F4F0EB] placeholder:text-[#96877B] focus:bg-[#FAF8F5] dark:focus:bg-[#211D1A] focus:border-[#7A6C60] dark:focus:border-[#B5AAA0]'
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
                      ? 'text-[#2A231E] dark:text-[#F4F0EB] bg-[#E4DDD4] dark:bg-[#3A332D]'
                      : 'text-[#6E6054] dark:text-[#B5AAA0] hover:bg-[#EAE3DA] dark:hover:bg-[#332D28]'
                  }`}
                  title={isBookmarked ? 'Remove bookmark' : 'Bookmark'}
                >
                  <Bookmark className="w-3 h-3" fill={isBookmarked ? 'currentColor' : 'none'} />
                </button>
                <a
                  href={cell.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#6E6054] dark:text-[#B5AAA0] hover:bg-[#EAE3DA] dark:hover:bg-[#332D28] hover:text-[#2A231E] dark:hover:text-[#F4F0EB] transition-colors"
                  title="Open externally"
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
              className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#6E6054] dark:text-[#B5AAA0] hover:bg-[#EAE3DA] dark:hover:bg-[#332D28] hover:text-[#2A231E] dark:hover:text-[#F4F0EB] active:scale-90 transition-all duration-150 cursor-pointer"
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
                className="h-6 w-6 inline-flex items-center justify-center rounded-full text-[#8A7C70] hover:text-[#2A231E] dark:hover:text-[#F4F0EB] hover:bg-[#EAE3DA] dark:hover:bg-[#332D28] active:scale-90 transition-all duration-150 cursor-pointer"
                title="Delete cell"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {isLoading && (
            <div className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-[#E5DED5] dark:bg-[#332D28] overflow-hidden">
              <div className="h-full w-1/3 bg-[#7A6C60] dark:bg-[#D6CDC2] animate-pg-progress" />
            </div>
          )}
        </div>
      )}

      {/* Website Viewport */}
      <div className="relative flex-1 min-h-0 bg-[#F4F0EB] dark:bg-[#1C1917] overflow-hidden">
        {!cell.url ? (
          <div className="h-full w-full flex flex-col items-center justify-center p-5 text-center overflow-y-auto">
            <div className="max-w-xs w-full animate-pg-panel">
              <form onSubmit={handleSubmit} className="flex gap-1.5 mb-3.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#8A7C70] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    placeholder={`Search ${searchLabel} or URL...`}
                    className="w-full h-9 pl-8 pr-3 text-xs font-mono bg-[#FAF8F5] dark:bg-[#26221E] border border-[#DDD5CB] dark:border-[#3A332D] text-[#2A231E] dark:text-[#F4F0EB] placeholder:text-[#96877B] rounded-full focus:outline-none focus:border-[#7A6C60] dark:focus:border-[#B5AAA0] transition-colors"
                  />
                </div>
                <button
                  type="submit"
                  className="h-9 px-4 bg-[#2A231E] dark:bg-[#F4F0EB] text-[#FAF8F5] dark:text-[#1C1917] text-xs font-medium rounded-full hover:opacity-90 active:scale-95 whitespace-nowrap shrink-0 transition-all duration-150 cursor-pointer"
                >
                  Go
                </button>
              </form>

              {bookmarks.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5 text-left">
                  {bookmarks.slice(0, 6).map((bm) => (
                    <button
                      key={bm.id}
                      type="button"
                      onClick={() => onNavigate(cell.id, bm.url)}
                      className="px-3 py-2 bg-[#FAF8F5] dark:bg-[#26221E] border border-[#E2DBD1] dark:border-[#3A332D] hover:border-[#8C7D70] dark:hover:border-[#8C7D70] hover:-translate-y-0.5 active:scale-95 rounded-lg transition-all duration-150 text-left cursor-pointer"
                    >
                      <div className="text-xs font-medium text-[#2A231E] dark:text-[#F4F0EB] truncate">
                        {bm.title}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : isCheckingEmbed ? (
          <div className="h-full w-full flex flex-col items-center justify-center bg-[#F4F0EB] dark:bg-[#1C1917] text-[#7A6C60] dark:text-[#A89D92] gap-2">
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
                ? 'bg-[#2A231E]/18 dark:bg-[#F4F0EB]/16 ring-2 ring-inset ring-[#2A231E] dark:ring-[#F4F0EB]'
                : isTapSelected
                  ? 'bg-[#EAE3DA]/85 dark:bg-[#2B2622]/85 ring-2 ring-inset ring-[#2A231E] dark:ring-[#F4F0EB]'
                  : 'bg-[#FAF8F5]/76 dark:bg-[#1C1917]/76 hover:bg-[#EFEAE4]/86 dark:hover:bg-[#26221E]/86'
            }`}
          >
            <div className="max-w-[200px] w-full flex flex-col items-center text-center gap-2 pointer-events-none animate-pg-panel">
              <div
                className={`w-9 h-9 rounded-xl border-[1.5px] flex items-center justify-center font-display text-sm font-semibold tabular-nums shadow-xs transition-transform duration-150 ${
                  isDropTarget || isTapSelected
                    ? 'scale-105 bg-[#2A231E] dark:bg-[#F4F0EB] border-[#2A231E] dark:border-[#F4F0EB] text-[#FAF8F5] dark:text-[#1C1917]'
                    : 'bg-[#FAF8F5] dark:bg-[#26221E] border-[#2A231E]/35 dark:border-[#6E6054] text-[#2A231E] dark:text-[#F4F0EB]'
                }`}
              >
                {cellNumber}
              </div>
              <div className="text-xs font-medium text-[#2A231E] dark:text-[#F4F0EB] truncate max-w-full">
                {cell.title || 'Empty'}
              </div>
              <div
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium ${
                  isDropTarget
                    ? 'bg-[#2A231E] dark:bg-[#F4F0EB] text-[#FAF8F5] dark:text-[#1C1917]'
                    : isTapSelected
                      ? 'bg-[#2A231E] dark:bg-[#F4F0EB] text-[#FAF8F5] dark:text-[#1C1917]'
                      : 'bg-[#EFEAE4] dark:bg-[#2B2622] text-[#6E6054] dark:text-[#B5AAA0] border border-[#DDD5CB] dark:border-[#3A332D]'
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
