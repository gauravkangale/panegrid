import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Home,
  RefreshCw,
  ArrowLeftRight,
  Check,
  GripHorizontal,
  Move,
  PanelTop,
  Plus,
  RotateCcw,
  RotateCw,
  Settings,
} from 'lucide-react';
import {
  createCell,
  createInitialWorkspaceState,
  extractDomainLabel,
  inferBrowseMode,
  isKnownDirectEmbedUrl,
  normalizeUrlInput,
  type GridPresetItem,
} from './data/presets';
import { apiBase, isOwnedProxyFrame } from './data/hosting';
import { BrowserCell, type CellNavActions } from './components/BrowserCell';
import { DraftCursor } from './components/DraftCursor';
import { DraftConfirmation } from './components/DraftConfirmation';
import { reloadAllPanes, returnAllPanesHome, returnPaneHome, duplicatePane, closePane, reopenClosedPane, saveNamedWorkspace, restoreWorkspace } from './data/workspaceActions';
import { ControlSidebar, type SidebarSectionKey } from './components/ControlSidebar';
import type {
  BookmarkItem,
  CellItem,
  GridLayoutConfig,
  SearchEngine,
  SavedWorkspace,
  ThemePreference,
  WorkspaceState,
} from './types';

const STORAGE_STATE_KEY = 'panegrid_workspace_state_v4';
const STORAGE_THEME_KEY = 'panegrid_theme_v1';

function ensureWeights(existing: number[] | undefined, count: number): number[] {
  if (existing && existing.length === count && existing.every((n) => Number.isFinite(n) && n > 0.1)) {
    return existing;
  }
  return Array.from({ length: count }, () => 1);
}

function resizeCellPool(
  currentCells: CellItem[],
  archivedCells: CellItem[] | undefined,
  targetCount: number,
  defaultZoom: number,
): { cells: CellItem[]; archivedCells: CellItem[] } {
  const archived = [...(archivedCells || [])];
  if (targetCount < currentCells.length) {
    const kept = currentCells.slice(0, targetCount);
    const newlyArchived = currentCells.slice(targetCount);
    return {
      cells: kept,
      archivedCells: [...newlyArchived, ...archived],
    };
  }
  if (targetCount > currentCells.length) {
    const needed = targetCount - currentCells.length;
    const restored = archived.slice(0, needed);
    const remainingArchived = archived.slice(needed);
    const createdCount = needed - restored.length;
    const created = Array.from({ length: createdCount }, (_, i) =>
      createCell(
        currentCells.length + restored.length + i,
        '',
        'direct',
        undefined,
        defaultZoom,
      ),
    );
    return {
      cells: [...currentCells, ...restored, ...created],
      archivedCells: remainingArchived,
    };
  }
  return { cells: [...currentCells], archivedCells: archived };
}

function loadInitialState(): WorkspaceState {
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (parsed && Array.isArray(parsed.cells) && parsed.cells.length > 0) {
        const normalizeList = (list: CellItem[] = []) =>
          list.map((c) => {
            const clean = c.url ? normalizeUrlInput(c.url) : '';
            const inferred = clean ? inferBrowseMode(clean) : 'direct';
            return {
              ...c,
              url: clean,
              mode: inferred === 'proxy' ? 'proxy' : c.mode || inferred,
            };
          });
        return {
          ...parsed,
          cells: normalizeList(parsed.cells),
          archivedCells: normalizeList(parsed.archivedCells || []),
          bookmarks: (parsed.bookmarks || []).map((b) => {
            const clean = normalizeUrlInput(b.url);
            return {
              ...b,
              url: clean,
              preferredMode: b.preferredMode || inferBrowseMode(clean),
            };
          }),
        };
      }
    }
  } catch {
    // fallback
  }
  return createInitialWorkspaceState();
}

function loadInitialTheme(): ThemePreference {
  try {
    const saved = localStorage.getItem(STORAGE_THEME_KEY);
    if (saved === 'dark' || saved === 'light' || saved === 'system') return saved;
  } catch {
    // ignore
  }
  return 'light';
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(loadInitialState);
  const [themePreference, setThemePreference] = useState<ThemePreference>(loadInitialTheme);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeSection, setActiveSection] = useState<SidebarSectionKey>('appearance');
  const [expandedCellId, setExpandedCellId] = useState<string | null>(null);
  const [selectedCellId, setSelectedCellId] = useState<string>(
    () => workspace.cells[0]?.id || '',
  );
  const [justSaved, setJustSaved] = useState(false);
  const [activeResize, setActiveResize] = useState<{
    axis: 'col' | 'row' | 'both';
    colIdx?: number;
    rowIdx?: number;
  } | null>(null);
  const [bubbleMenu, setBubbleMenu] = useState<{
    key: string;
    xPct?: number;
    yPct?: number;
    fixedCorner?: boolean;
  } | null>(null);
  const [refreshActionsOpen, setRefreshActionsOpen] = useState(false);
  const [pendingHomeReset, setPendingHomeReset] = useState(false);
  const [pendingWorkspace, setPendingWorkspace] = useState<SavedWorkspace | null>(null);
  const [pendingSavedDeletion, setPendingSavedDeletion] = useState<SavedWorkspace | null>(null);
  const [storageFailed, setStorageFailed] = useState(false);
  useEffect(() => setRefreshActionsOpen(false), [bubbleMenu?.key]);
  const [pendingDeleteCellId, setPendingDeleteCellId] = useState<string | null>(null);
  const [checkingEmbedIds, setCheckingEmbedIds] = useState<Record<string, boolean>>({});
  const [arrangeMode, setArrangeMode] = useState(false);
  const [tapSwapSourceId, setTapSwapSourceId] = useState<string | null>(null);
  const [dragSwap, setDragSwap] = useState<{
    sourceId: string;
    targetId: string | null;
    x: number;
    y: number;
    index: number;
    title: string;
  } | null>(null);
  const isResizingGrid = activeResize !== null;

  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const hasMountedRef = useRef(false);
  const hoveredCellIdRef = useRef<string>('');
  const cellNavActionsRef = useRef<Record<string, CellNavActions>>({});
  const embedCacheRef = useRef<Record<string, boolean>>({});
  const holdDragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      holdDragCleanupRef.current?.();
    };
  }, []);

  const registerNavActions = useCallback((cellId: string, actions: CellNavActions | null) => {
    if (actions) {
      cellNavActionsRef.current[cellId] = actions;
    } else {
      delete cellNavActionsRef.current[cellId];
    }
  }, []);

  useEffect(() => {
    const exists = workspace.cells.some((c) => c.id === selectedCellId);
    if (!exists && workspace.cells[0]) {
      setSelectedCellId(workspace.cells[0].id);
    }
    if (expandedCellId && !workspace.cells.some((c) => c.id === expandedCellId)) {
      setExpandedCellId(null);
    }
    if (workspace.cells.length <= 1 && arrangeMode) {
      setArrangeMode(false);
      setTapSwapSourceId(null);
    }
  }, [workspace.cells, selectedCellId, expandedCellId, arrangeMode]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const isDark = themePreference === 'dark' || (themePreference === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', isDark);
    };
    applyTheme();
    try {
      localStorage.setItem(STORAGE_THEME_KEY, themePreference);
    } catch {
      // ignore
    }
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [themePreference]);

  useEffect(() => {
    document.documentElement.setAttribute(
      'data-reduce-motion',
      workspace.layout.reduceMotion ? 'true' : 'false',
    );
  }, [workspace.layout.reduceMotion]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(workspace));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }
    setJustSaved(true);
    const id = window.setTimeout(() => setJustSaved(false), 600);
    return () => window.clearTimeout(id);
  }, [workspace, themePreference]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if iframe blocks fullscreen API
    }
  };

  const resolveEmbeddability = useCallback((cellId: string, url: string) => {
    if (!url) return;
    if (inferBrowseMode(url) === 'proxy') {
      setWorkspace((prev) => ({
        ...prev,
        cells: prev.cells.map((c) =>
          c.id === cellId && c.url === url && c.mode !== 'proxy'
            ? { ...c, mode: 'proxy', refreshKey: c.refreshKey + 1 }
            : c,
        ),
      }));
      return;
    }
    if (isKnownDirectEmbedUrl(url)) return;

    let cacheKey = url;
    try {
      cacheKey = new URL(url).origin;
    } catch {
      // use full url
    }

    if (Object.prototype.hasOwnProperty.call(embedCacheRef.current, cacheKey)) {
      if (embedCacheRef.current[cacheKey] === false) {
        setWorkspace((prev) => ({
          ...prev,
          cells: prev.cells.map((c) =>
            c.id === cellId && c.url === url && c.mode === 'direct'
              ? { ...c, mode: 'proxy', refreshKey: c.refreshKey + 1 }
              : c,
          ),
        }));
      }
      return;
    }

    const base = apiBase(window.location.origin);
    // On Firebase the direct iframe is usable while the remote preview check wakes.
    if (!base) setCheckingEmbedIds((prev) => ({ ...prev, [cellId]: true }));
    fetch(`${base}/api/can-embed?url=${encodeURIComponent(url)}`, {credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(base ? 45000 : 12000)})
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { direct?: boolean } | null) => {
        const canDirect = !data || data.direct !== false;
        embedCacheRef.current[cacheKey] = canDirect;
        if (canDirect) return;
        setWorkspace((prev) => ({
          ...prev,
          cells: prev.cells.map((c) =>
            c.id === cellId && c.url === url && c.mode === 'direct'
              ? { ...c, mode: 'proxy', refreshKey: c.refreshKey + 1 }
              : c,
          ),
        }));
      })
      .catch(() => {
        // ignore network check failure and keep direct mode
      })
      .finally(() => {
        setCheckingEmbedIds((prev) => {
          if (!prev[cellId]) return prev;
          const next = { ...prev };
          delete next[cellId];
          return next;
        });
      });
  }, []);

  useEffect(() => {
    workspace.cells.forEach((cell) => {
      if (cell.url && cell.mode === 'direct' && !isKnownDirectEmbedUrl(cell.url)) {
        resolveEmbeddability(cell.id, cell.url);
      }
    });
    // Only verify restored cells once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searchEngine: SearchEngine = workspace.layout.searchEngine || 'google';
  const defaultZoom = workspace.layout.defaultZoom ?? 0.9;
  const autoReloadSeconds = workspace.layout.autoReloadSeconds ?? 0;

  useEffect(() => {
    if (!autoReloadSeconds || autoReloadSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setWorkspace((prev) => ({
        ...prev,
        cells: prev.cells.map((c) =>
          c.url && !c.locked ? { ...c, refreshKey: c.refreshKey + 1 } : c,
        ),
      }));
    }, autoReloadSeconds * 1000);
    return () => window.clearInterval(timer);
  }, [autoReloadSeconds]);

  const navigateCell = useCallback(
    (cellId: string, rawInput: string) => {
      const normalized = normalizeUrlInput(rawInput, searchEngine);
      if (!normalized) return;

      setWorkspace((prev) => ({
        ...prev,
        cells: prev.cells.map((cell) => {
          if (cell.id !== cellId || cell.locked) return cell;
          const nextHistory = cell.history.slice(0, cell.historyIndex + 1);
          if (nextHistory[nextHistory.length - 1] !== normalized) {
            nextHistory.push(normalized);
          }
          return {
            ...cell,
            url: normalized,
            title: extractDomainLabel(normalized),
            mode: inferBrowseMode(normalized),
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
            refreshKey: cell.refreshKey + 1,
          };
        }),
      }));

      resolveEmbeddability(cellId, normalized);
    },
    [resolveEmbeddability, searchEngine],
  );

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object' || typeof data.cellId !== 'string') return;
      // Only the actual sandboxed proxy frame for this pane can send navigation messages.
      // An unrelated website or sibling frame must not control another pane.
      const proxyFrame = document.querySelector<HTMLIFrameElement>(
        `section[data-cell-id="${CSS.escape(data.cellId)}"] iframe`,
      );
      if (!proxyFrame || !isOwnedProxyFrame(window.location.origin, proxyFrame.getAttribute('src') || '') || event.source !== proxyFrame.contentWindow || event.origin !== 'null') return;

      if (data.type === 'PANEGRID_NAVIGATE' && typeof data.url === 'string' &&
          data.url.length <= 8192 && /^https?:\/\//i.test(data.url)) {
        navigateCell(data.cellId, data.url);
      } else if (data.type === 'PANEGRID_LOADED' && typeof data.title === 'string') {
        setWorkspace((prev) => ({
          ...prev,
          cells: prev.cells.map((c) =>
            c.id === data.cellId ? { ...c, title: data.title || c.title } : c,
          ),
        }));
      } else if (data.type === 'PANEGRID_SWIPE_NAV') {
        const actions = cellNavActionsRef.current[data.cellId];
        if (!actions) return;
        if (data.direction === 'back') {
          actions.goBack();
        } else if (data.direction === 'forward') {
          actions.goForward();
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [navigateCell]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingWorkspace) {
          setPendingWorkspace(null);
        } else if (pendingSavedDeletion) {
          setPendingSavedDeletion(null);
        } else if (pendingHomeReset) {
          setPendingHomeReset(false);
        } else if (pendingDeleteCellId) {
          setPendingDeleteCellId(null);
        } else if (refreshActionsOpen) {
          setRefreshActionsOpen(false);
        } else if (bubbleMenu) {
          setBubbleMenu(null);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (arrangeMode) {
          setArrangeMode(false);
          setTapSwapSourceId(null);
        } else if (expandedCellId) {
          setExpandedCellId(null);
        }
        return;
      }

      if (settingsOpen || pendingDeleteCellId || pendingHomeReset || pendingWorkspace || pendingSavedDeletion) return;
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || t?.isContentEditable) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const isBackShortcut =
        (e.altKey && e.key === 'ArrowLeft') ||
        (e.metaKey && e.key === '[') ||
        (mod && !e.shiftKey && e.key.toLowerCase() === 'z');
      const isForwardShortcut =
        (e.altKey && e.key === 'ArrowRight') ||
        (e.metaKey && e.key === ']') ||
        (mod && e.shiftKey && e.key.toLowerCase() === 'z') ||
        (mod && e.key.toLowerCase() === 'y');

      if (isBackShortcut || isForwardShortcut) {
        const targetId = expandedCellId || hoveredCellIdRef.current || selectedCellId;
        const actions = targetId ? cellNavActionsRef.current[targetId] : undefined;
        if (actions) {
          e.preventDefault();
          if (isBackShortcut) actions.goBack();
          else actions.goForward();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedCellId, settingsOpen, bubbleMenu, pendingDeleteCellId, pendingHomeReset, pendingWorkspace, pendingSavedDeletion, refreshActionsOpen, selectedCellId, arrangeMode]);

  const handleSelectGridPreset = (preset: GridPresetItem) => {
    setWorkspace((prev) => {
      const { cells: resizedCells, archivedCells } = resizeCellPool(
        prev.cells,
        prev.archivedCells,
        preset.cellCount,
        defaultZoom,
      );
      const trimmed = resizedCells.map((cell, idx) => ({
        ...cell,
        colSpan: preset.spans?.[idx]?.colSpan ?? 1,
        rowSpan: preset.spans?.[idx]?.rowSpan ?? 1,
      }));
      return {
        ...prev,
        layout: {
          ...prev.layout,
          rows: preset.rows,
          cols: preset.cols,
          colWeights: Array.from({ length: preset.cols }, () => 1),
          rowWeights: Array.from({ length: preset.rows }, () => 1),
        },
        cells: trimmed,
        archivedCells,
      };
    });
    setExpandedCellId(null);
  };

  const handleSetDimensions = (rows: number, cols: number) => {
    const targetCount = rows * cols;
    setWorkspace((prev) => {
      const { cells: resizedCells, archivedCells } = resizeCellPool(
        prev.cells,
        prev.archivedCells,
        targetCount,
        defaultZoom,
      );
      const nextCells = resizedCells.map((c) => ({ ...c, colSpan: 1, rowSpan: 1 }));
      return {
        ...prev,
        layout: {
          ...prev.layout,
          rows,
          cols,
          colWeights: Array.from({ length: cols }, () => 1),
          rowWeights: Array.from({ length: rows }, () => 1),
        },
        cells: nextCells,
        archivedCells,
      };
    });
    setExpandedCellId(null);
  };

  const handleSetExactCellCount = (count: number) => {
    const clamped = Math.max(1, Math.min(16, count));
    setWorkspace((prev) => {
      const { cells: resizedCells, archivedCells } = resizeCellPool(
        prev.cells,
        prev.archivedCells,
        clamped,
        defaultZoom,
      );

      const cols = clamped === 1 ? 1 : clamped <= 4 ? 2 : clamped <= 9 ? 3 : 4;
      const rows = Math.min(4, Math.ceil(clamped / cols));
      const totalSlots = rows * cols;
      const remainderSlots = totalSlots - clamped;

      const balancedCells = resizedCells.map((cell, idx) => {
        if (idx === clamped - 1 && remainderSlots > 0) {
          return { ...cell, colSpan: Math.min(cols, 1 + remainderSlots), rowSpan: 1 };
        }
        return { ...cell, colSpan: 1, rowSpan: 1 };
      });

      return {
        ...prev,
        layout: {
          ...prev.layout,
          rows,
          cols,
          colWeights: Array.from({ length: cols }, () => 1),
          rowWeights: Array.from({ length: rows }, () => 1),
        },
        cells: balancedCells,
        archivedCells,
      };
    });
    setExpandedCellId(null);
  };

  const handleAddCell = () => {
    if (workspace.cells.length >= 16) return;
    handleSetExactCellCount(workspace.cells.length + 1);
  };

  const handleResetSizes = () => {
    setWorkspace((prev) => ({
      ...prev,
      layout: {
        ...prev.layout,
        colWeights: Array.from({ length: prev.layout.cols }, () => 1),
        rowWeights: Array.from({ length: prev.layout.rows }, () => 1),
      },
      cells: prev.cells.map((c) => ({ ...c, colSpan: 1, rowSpan: 1 })),
    }));
  };

  const handleBack = (cellId: string) => {
    const current = workspace.cells.find((c) => c.id === cellId);
    const targetUrl =
      current && !current.locked && current.historyIndex > 0
        ? current.history[current.historyIndex - 1]
        : '';

    setWorkspace((prev) => ({
      ...prev,
      cells: prev.cells.map((cell) => {
        if (cell.id !== cellId || cell.locked || cell.historyIndex <= 0) return cell;
        const nextIdx = cell.historyIndex - 1;
        const nextUrl = cell.history[nextIdx];
        return {
          ...cell,
          url: nextUrl,
          title: extractDomainLabel(nextUrl),
          mode: inferBrowseMode(nextUrl),
          historyIndex: nextIdx,
          refreshKey: cell.refreshKey + 1,
        };
      }),
    }));
    if (targetUrl) resolveEmbeddability(cellId, targetUrl);
  };

  const handleForward = (cellId: string) => {
    const current = workspace.cells.find((c) => c.id === cellId);
    const targetUrl =
      current && !current.locked && current.historyIndex < current.history.length - 1
        ? current.history[current.historyIndex + 1]
        : '';

    setWorkspace((prev) => ({
      ...prev,
      cells: prev.cells.map((cell) => {
        if (cell.id !== cellId || cell.locked || cell.historyIndex >= cell.history.length - 1) {
          return cell;
        }
        const nextIdx = cell.historyIndex + 1;
        const nextUrl = cell.history[nextIdx];
        return {
          ...cell,
          url: nextUrl,
          title: extractDomainLabel(nextUrl),
          mode: inferBrowseMode(nextUrl),
          historyIndex: nextIdx,
          refreshKey: cell.refreshKey + 1,
        };
      }),
    }));
    if (targetUrl) resolveEmbeddability(cellId, targetUrl);
  };

  const handleReload = (cellId: string) => {
    const target = workspace.cells.find((c) => c.id === cellId);
    setWorkspace((prev) => ({
      ...prev,
      cells: prev.cells.map((c) => (c.id === cellId ? { ...c, refreshKey: c.refreshKey + 1 } : c)),
    }));
    if (target?.url && target.mode === 'direct' && !isKnownDirectEmbedUrl(target.url)) {
      resolveEmbeddability(cellId, target.url);
    }
  };

  const handleReloadAll = () => setWorkspace(reloadAllPanes);
  const handleAllPanesHome = () => {
    setWorkspace(returnAllPanesHome);
    setPendingHomeReset(false);
    setBubbleMenu(null);
    setExpandedCellId(null);
    setCheckingEmbedIds({});
  };

  const handleChangeCellZoom = (cellId: string, zoom: number) => {
    setWorkspace((prev) => ({
      ...prev,
      cells: prev.cells.map((c) => (c.id === cellId ? { ...c, zoom } : c)),
    }));
  };

  const handleToggleCellLock = (cellId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      cells: prev.cells.map((c) => (c.id === cellId ? { ...c, locked: !c.locked } : c)),
    }));
  };

  const requestRemoveCell = (cellId: string) => {
    if (workspace.cells.length <= 1) return;
    setPendingDeleteCellId(cellId);
  };

  const handleConfirmRemoveCell = () => {
    if (!pendingDeleteCellId || workspace.cells.length <= 1) {
      setPendingDeleteCellId(null);
      return;
    }
    const cellId = pendingDeleteCellId;
    setPendingDeleteCellId(null);
    setBubbleMenu(null);
    setWorkspace(prev => closePane(prev, cellId));
    if (expandedCellId === cellId) setExpandedCellId(null);
  };

  const newPaneId = () => createCell(0).id;

  const handleDuplicatePane = (id: string) => {
    const newId = newPaneId();
    setWorkspace(prev => duplicatePane(prev, id, newId));
    setSelectedCellId(newId);
    setExpandedCellId(null);
  };

  const handleReopenPane = () => {
    const newId = newPaneId();
    setWorkspace(prev => reopenClosedPane(prev, newId));
    setSelectedCellId(newId);
    setExpandedCellId(null);
  };

  const handleRestoreWorkspace = () => {
    if (!pendingWorkspace) return;
    setWorkspace(prev => restoreWorkspace(prev, pendingWorkspace, newPaneId));
    setExpandedCellId(null);
    setCheckingEmbedIds({});
    setBubbleMenu(null);
    setArrangeMode(false);
    setTapSwapSourceId(null);
    setPendingWorkspace(null);
    setSettingsOpen(false);
  };

  const handleCellHome = (cellId: string) => {
    setSelectedCellId(cellId);
    setWorkspace(prev => returnPaneHome(prev, cellId));
  };

  const handleSwapCells = useCallback((sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    setWorkspace((prev) => {
      const idxA = prev.cells.findIndex((c) => c.id === sourceId);
      const idxB = prev.cells.findIndex((c) => c.id === targetId);
      if (idxA < 0 || idxB < 0 || idxA === idxB) return prev;
      const next = [...prev.cells];
      const spanA = { colSpan: next[idxA].colSpan, rowSpan: next[idxA].rowSpan };
      const spanB = { colSpan: next[idxB].colSpan, rowSpan: next[idxB].rowSpan };
      const cellA = next[idxA];
      next[idxA] = { ...next[idxB], ...spanA };
      next[idxB] = { ...cellA, ...spanB };
      return { ...prev, cells: next };
    });
    setSelectedCellId(sourceId);
  }, []);

  const handleStartArrangeDrag = useCallback(
    (cellId: string, e: React.PointerEvent) => {
      if (e.button !== 0 || !arrangeMode || workspace.cells.length <= 1) return;
      const cellIndex = workspace.cells.findIndex((c) => c.id === cellId);
      if (cellIndex < 0) return;
      const cell = workspace.cells[cellIndex];

      holdDragCleanupRef.current?.();

      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let currentTargetId: string | null = null;

      const findTargetCellId = (x: number, y: number): string | null => {
        const el = document.elementFromPoint(x, y);
        const section = el?.closest('[data-cell-id]') as HTMLElement | null;
        const found = section?.getAttribute('data-cell-id') || null;
        return found && found !== cellId ? found : null;
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        holdDragCleanupRef.current = null;
      };

      const onPointerMove = (moveEvt: PointerEvent) => {
        const latestX = moveEvt.clientX;
        const latestY = moveEvt.clientY;
        if (!dragging) {
          if (Math.hypot(latestX - startX, latestY - startY) < 6) return;
          dragging = true;
          setTapSwapSourceId(null);
        }
        currentTargetId = findTargetCellId(latestX, latestY);
        setDragSwap({
          sourceId: cellId,
          targetId: currentTargetId,
          x: latestX,
          y: latestY,
          index: cellIndex,
          title: cell.title || (cell.url ? extractDomainLabel(cell.url) : 'Empty'),
        });
      };

      const onPointerUp = () => {
        if (dragging) {
          if (currentTargetId && currentTargetId !== cellId) {
            handleSwapCells(cellId, currentTargetId);
          }
          setDragSwap(null);
        } else {
          setTapSwapSourceId((prev) => {
            if (!prev) return cellId;
            if (prev === cellId) return null;
            handleSwapCells(prev, cellId);
            return null;
          });
        }
        cleanup();
      };

      const onPointerCancel = () => {
        setDragSwap(null);
        cleanup();
      };

      holdDragCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
    },
    [arrangeMode, handleSwapCells, workspace.cells],
  );

  const handleMoveCell = (cellId: string, direction: -1 | 1) => {
    setWorkspace((prev) => {
      const idx = prev.cells.findIndex((c) => c.id === cellId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= prev.cells.length) return prev;
      const next = [...prev.cells];
      const [item] = next.splice(idx, 1);
      next.splice(targetIdx, 0, item);
      return { ...prev, cells: next };
    });
  };

  const handleToggleBookmark = (cell: CellItem) => {
    if (!cell.url) return;
    setWorkspace((prev) => {
      const exists = prev.bookmarks.some((b) => b.url === cell.url);
      if (exists) {
        return {
          ...prev,
          bookmarks: prev.bookmarks.filter((b) => b.url !== cell.url),
        };
      }
      const nextBm: BookmarkItem = {
        id: `bm-${Date.now()}`,
        title: cell.title || extractDomainLabel(cell.url),
        url: cell.url,
        preferredMode: cell.mode,
      };
      return {
        ...prev,
        bookmarks: [nextBm, ...prev.bookmarks],
      };
    });
  };

  const handleSaveCellBookmark = (cell: CellItem) => {
    if (!cell.url) return;
    setWorkspace((prev) => {
      if (prev.bookmarks.some((b) => b.url === cell.url)) return prev;
      const nextBm: BookmarkItem = {
        id: `bm-${Date.now()}`,
        title: cell.title || extractDomainLabel(cell.url),
        url: cell.url,
        preferredMode: cell.mode,
      };
      return { ...prev, bookmarks: [nextBm, ...prev.bookmarks] };
    });
  };

  const handleAddCustomBookmark = (title: string, rawUrl: string) => {
    const normalized = normalizeUrlInput(rawUrl, searchEngine);
    if (!normalized) return;
    setWorkspace((prev) => {
      if (prev.bookmarks.some((b) => b.url === normalized)) return prev;
      const nextBm: BookmarkItem = {
        id: `bm-${Date.now()}`,
        title: title || extractDomainLabel(normalized),
        url: normalized,
        preferredMode: 'direct',
      };
      return { ...prev, bookmarks: [nextBm, ...prev.bookmarks] };
    });
  };

  const handleBroadcastUrl = (rawUrl: string) => {
    const normalized = normalizeUrlInput(rawUrl, searchEngine);
    if (!normalized) return;
    const targetIds = workspace.cells.filter((c) => !c.locked).map((c) => c.id);
    setWorkspace((prev) => ({
      ...prev,
      cells: prev.cells.map((cell) => {
        if (cell.locked) return cell;
        const nextHistory = [...cell.history, normalized];
        return {
          ...cell,
          url: normalized,
          title: extractDomainLabel(normalized),
          mode: inferBrowseMode(normalized),
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          refreshKey: cell.refreshKey + 1,
        };
      }),
    }));
    targetIds.forEach((id) => resolveEmbeddability(id, normalized));
  };

  const handleResetWorkspace = () => {
    const fresh = createInitialWorkspaceState();
    setWorkspace(prev => ({ ...fresh, savedWorkspaces: prev.savedWorkspaces }));
    setSelectedCellId(fresh.cells[0]?.id || '');
    setExpandedCellId(null);
    setBubbleMenu(null);
  };

  const handleLoadBookmarkToActive = (bm: BookmarkItem) => {
    const targetId = selectedCellId || workspace.cells[0]?.id;
    if (!targetId) return;
    setWorkspace((prev) => ({
      ...prev,
      cells: prev.cells.map((cell) => {
        if (cell.id !== targetId || cell.locked) return cell;
        const nextHistory = [...cell.history, bm.url];
        return {
          ...cell,
          label: bm.title,
          url: bm.url,
          title: bm.title,
          mode: bm.preferredMode,
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          refreshKey: cell.refreshKey + 1,
        };
      }),
    }));
    resolveEmbeddability(targetId, bm.url);
  };

  const handleOpenBookmarkInNewCell = (bm: BookmarkItem) => {
    if (workspace.cells.length >= 16) return;
    const newCell = createCell(workspace.cells.length, bm.url, bm.preferredMode, bm.title, defaultZoom);
    setWorkspace((prev) => {
      const nextCells = [...prev.cells, newCell];
      const count = nextCells.length;
      const cols = count === 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4;
      const rows = Math.min(4, Math.ceil(count / cols));
      return {
        ...prev,
        layout: {
          ...prev.layout,
          rows,
          cols,
          colWeights: Array.from({ length: cols }, () => 1),
          rowWeights: Array.from({ length: rows }, () => 1),
        },
        cells: nextCells,
      };
    });
    setSelectedCellId(newCell.id);
    resolveEmbeddability(newCell.id, bm.url);
  };

  const handleRemoveBookmark = (bookmarkId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      bookmarks: prev.bookmarks.filter((b) => b.id !== bookmarkId),
    }));
  };

  const handleChangeLayout = (patch: Partial<GridLayoutConfig>) => {
    setWorkspace((prev) => ({
      ...prev,
      layout: { ...prev.layout, ...patch },
    }));
  };

  const expandedCell = expandedCellId
    ? workspace.cells.find((c) => c.id === expandedCellId) || null
    : null;

  const totalSpanCells = workspace.cells.reduce(
    (sum, c) => sum + (c.colSpan || 1) * (c.rowSpan || 1),
    0,
  );
  const actualRows = Math.max(
    workspace.layout.rows,
    Math.ceil(totalSpanCells / workspace.layout.cols),
  );

  const colWeights = ensureWeights(workspace.layout.colWeights, workspace.layout.cols);
  const rowWeights = ensureWeights(workspace.layout.rowWeights, actualRows);
  const totalColWeight = colWeights.reduce((a, b) => a + b, 0);
  const totalRowWeight = rowWeights.reduce((a, b) => a + b, 0);

  const startResize = (
    axis: 'col' | 'row',
    index: number,
    e: React.PointerEvent,
    tapAnchor?: { key: string; xPct: number; yPct: number },
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const container = gridContainerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startPos = axis === 'col' ? e.clientX : e.clientY;
    const containerSize = axis === 'col' ? rect.width : rect.height;
    const baseWeights = axis === 'col' ? [...colWeights] : [...rowWeights];
    const totalWeight = baseWeights.reduce((a, b) => a + b, 0);
    const pairSum = baseWeights[index] + baseWeights[index + 1];
    const minWeight = Math.max(0.25, totalWeight * 0.12);
    let moved = false;

    setActiveResize(axis === 'col' ? { axis: 'col', colIdx: index } : { axis: 'row', rowIdx: index });

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!moved) {
        const dist = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
        if (dist < 5) return;
        moved = true;
        setBubbleMenu(null);
      }

      const currentPos = axis === 'col' ? moveEvent.clientX : moveEvent.clientY;
      const deltaPx = currentPos - startPos;
      const deltaWeight = (deltaPx / Math.max(1, containerSize)) * totalWeight;

      let nextA = baseWeights[index] + deltaWeight;
      let nextB = pairSum - nextA;

      if (nextA < minWeight) {
        nextA = minWeight;
        nextB = pairSum - minWeight;
      } else if (nextB < minWeight) {
        nextB = minWeight;
        nextA = pairSum - minWeight;
      }

      const updated = [...baseWeights];
      updated[index] = Number(nextA.toFixed(3));
      updated[index + 1] = Number(nextB.toFixed(3));

      setWorkspace((prev) => ({
        ...prev,
        layout:
          axis === 'col'
            ? { ...prev.layout, colWeights: updated }
            : { ...prev.layout, rowWeights: updated },
      }));
    };

    const onPointerUp = () => {
      setActiveResize(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (!moved && tapAnchor) {
        setBubbleMenu((prev) => (prev?.key === tapAnchor.key ? null : tapAnchor));
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const startResize2D = (
    colIdx: number,
    rowIdx: number,
    e: React.PointerEvent,
    tapAnchor: { key: string; xPct: number; yPct: number },
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const container = gridContainerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;

    const baseColWeights = [...colWeights];
    const baseRowWeights = [...rowWeights];
    const totalCol = baseColWeights.reduce((a, b) => a + b, 0);
    const totalRow = baseRowWeights.reduce((a, b) => a + b, 0);
    const colPairSum = baseColWeights[colIdx] + baseColWeights[colIdx + 1];
    const rowPairSum = baseRowWeights[rowIdx] + baseRowWeights[rowIdx + 1];
    const minColWeight = Math.max(0.25, totalCol * 0.12);
    const minRowWeight = Math.max(0.25, totalRow * 0.12);
    let moved = false;

    setActiveResize({ axis: 'both', colIdx, rowIdx });

    const onPointerMove = (moveEvent: PointerEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const deltaY = moveEvent.clientY - startY;

      if (!moved) {
        if (Math.hypot(deltaX, deltaY) < 5) return;
        moved = true;
        setBubbleMenu(null);
      }

      const deltaColWeight = (deltaX / Math.max(1, rect.width)) * totalCol;
      let nextColA = baseColWeights[colIdx] + deltaColWeight;
      let nextColB = colPairSum - nextColA;
      if (nextColA < minColWeight) {
        nextColA = minColWeight;
        nextColB = colPairSum - minColWeight;
      } else if (nextColB < minColWeight) {
        nextColB = minColWeight;
        nextColA = colPairSum - minColWeight;
      }

      const deltaRowWeight = (deltaY / Math.max(1, rect.height)) * totalRow;
      let nextRowA = baseRowWeights[rowIdx] + deltaRowWeight;
      let nextRowB = rowPairSum - nextRowA;
      if (nextRowA < minRowWeight) {
        nextRowA = minRowWeight;
        nextRowB = rowPairSum - minRowWeight;
      } else if (nextRowB < minRowWeight) {
        nextRowB = minRowWeight;
        nextRowA = rowPairSum - minRowWeight;
      }

      const nextCols = [...baseColWeights];
      nextCols[colIdx] = Number(nextColA.toFixed(3));
      nextCols[colIdx + 1] = Number(nextColB.toFixed(3));

      const nextRows = [...baseRowWeights];
      nextRows[rowIdx] = Number(nextRowA.toFixed(3));
      nextRows[rowIdx + 1] = Number(nextRowB.toFixed(3));

      setWorkspace((prev) => ({
        ...prev,
        layout: {
          ...prev.layout,
          colWeights: nextCols,
          rowWeights: nextRows,
        },
      }));
    };

    const onPointerUp = () => {
      setActiveResize(null);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      if (!moved) {
        setBubbleMenu((prev) => (prev?.key === tapAnchor.key ? null : tapAnchor));
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const colBoundaries: number[] = [];
  let accCol = 0;
  for (let i = 0; i < colWeights.length - 1; i++) {
    accCol += (colWeights[i] / totalColWeight) * 100;
    colBoundaries.push(accCol);
  }

  const rowBoundaries: number[] = [];
  let accRow = 0;
  for (let i = 0; i < rowWeights.length - 1; i++) {
    accRow += (rowWeights[i] / totalRowWeight) * 100;
    rowBoundaries.push(accRow);
  }

  // Determine which cell sits in the top-right corner so its bar reserves space for the Settings icon
  let topRightIndex = 0;
  let runningCols = 0;
  for (let i = 0; i < workspace.cells.length; i++) {
    const span = Math.min(workspace.layout.cols, workspace.cells[i].colSpan || 1);
    runningCols += span;
    topRightIndex = i;
    if (runningCols >= workspace.layout.cols) break;
  }

  const showCellHeaders = Boolean(workspace.layout.showCellHeaders);
  const autoHideOrbs = Boolean(workspace.layout.autoHideOrbs);
  const pendingDeleteIndex = pendingDeleteCellId
    ? workspace.cells.findIndex((c) => c.id === pendingDeleteCellId)
    : -1;
  const pendingDeleteCell = pendingDeleteIndex >= 0 ? workspace.cells[pendingDeleteIndex] : null;
  const has1DOnlyColOrbs = (!workspace.layout.fitViewport || rowBoundaries.length === 0) && colBoundaries.length > 0;
  const has1DOnlyRowOrbs = workspace.layout.fitViewport && colBoundaries.length === 0 && rowBoundaries.length > 0;
  const hasNoDividers = colBoundaries.length === 0 && (!workspace.layout.fitViewport || rowBoundaries.length === 0);

  return (
    <div className="h-screen w-screen relative bg-[#AAA9A0] dark:bg-[#2D2E29] text-[#282828] dark:text-[#F3F2EB] overflow-hidden pg-drafting-workspace">
      <DraftCursor reducedMotion={workspace.layout.reduceMotion} />
      {/* Single Upper-Right Settings Button */}
      <div
        className={`fixed z-40 group transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          showCellHeaders || expandedCell ? 'top-1.5 right-1.5' : 'top-2.5 right-2.5'
        } ${
          settingsOpen
            ? 'opacity-0 scale-90 pointer-events-none'
            : 'opacity-100 scale-100'
        }`}
      >
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label="Open Settings"
          title="Open Settings"
          className={`${
            showCellHeaders || expandedCell ? 'h-6 w-6' : 'h-7 w-7'
          } inline-flex items-center justify-center rounded-none bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] hover:bg-[#373832] dark:hover:bg-[#E5E4DB] active:scale-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#282828] focus-visible:ring-offset-2 focus-visible:ring-offset-[#F7F6F0] dark:focus-visible:ring-[#F3F2EB] dark:focus-visible:ring-offset-[#1A1B17] shadow-sm transition-all duration-150 cursor-pointer`}
        >
          <Settings className="w-3.5 h-3.5 transition-transform duration-300 group-hover:rotate-45" />
        </button>
        <span
          role="tooltip"
          className="pointer-events-none absolute top-full right-0 mt-1.5 px-2 py-1 rounded-md bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-[11px] font-medium whitespace-nowrap shadow-sm opacity-0 translate-y-0.5 group-hover:opacity-100 group-hover:translate-y-0 group-focus-within:opacity-100 group-focus-within:translate-y-0 transition-all duration-150"
        >
          Open Settings
        </span>
      </div>

      {/* Full-Screen Multi-Cell Grid Viewport (always mounted to preserve live cell iframes) */}
      <main className="h-full w-full flex flex-col relative">
        <div
          ref={gridContainerRef}
          className={`relative flex-1 min-h-0 ${
            workspace.layout.fitViewport ? 'overflow-y-auto md:overflow-hidden' : 'overflow-y-auto'
          }`}
        >
          <div
            className={`grid w-full grid-cols-1 sm:[grid-template-columns:var(--pg-cols-tpl)] ${
              workspace.layout.highContrastDividers
                ? 'bg-[#282828] dark:bg-[#777870]'
                : 'bg-[#AAA9A0] dark:bg-[#2D2E29]'
            } ${
              workspace.layout.fitViewport ? 'md:h-full md:[grid-template-rows:var(--pg-rows-tpl)]' : ''
            }`}
            style={
              {
                gap: `${workspace.layout.gridGapPx ?? 1}px`,
                '--pg-cols-tpl': colWeights.map((w) => `minmax(0, ${w}fr)`).join(' '),
                '--pg-rows-tpl': rowWeights.map((w) => `minmax(0, ${w}fr)`).join(' '),
                gridAutoRows: workspace.layout.fitViewport ? undefined : 'minmax(420px, 52vh)',
              } as React.CSSProperties
            }
          >
            {workspace.cells.map((cell, idx) => {
              const cSpan = Math.min(workspace.layout.cols, cell.colSpan || 1);
              const rSpan = Math.min(actualRows, cell.rowSpan || 1);
              const isCellExpanded = expandedCell?.id === cell.id;
              return (
                <BrowserCell
                  key={cell.id}
                  cell={cell}
                  index={idx}
                  isSelected={cell.id === selectedCellId}
                  isExpanded={isCellExpanded}
                  showHeader={showCellHeaders}
                  isBookmarked={
                    Boolean(cell.url) && workspace.bookmarks.some((b) => b.url === cell.url)
                  }
                  canRemove={workspace.cells.length > 1}
                  isResizingGrid={isResizingGrid || Boolean(dragSwap) || arrangeMode}
                  isCheckingEmbed={Boolean(checkingEmbedIds[cell.id])}
                  arrangeMode={arrangeMode}
                  isTapSelected={tapSwapSourceId === cell.id}
                  isDragSource={dragSwap?.sourceId === cell.id}
                  isDropTarget={Boolean(
                    dragSwap && dragSwap.targetId === cell.id && dragSwap.sourceId !== cell.id,
                  )}
                  searchEngine={searchEngine}
                  reserveTopRightCorner={idx === topRightIndex}
                  bookmarks={workspace.bookmarks}
                  gridStyle={
                    {
                      '--pg-col-span': cSpan > 1 ? `span ${cSpan} / span ${cSpan}` : 'auto',
                      '--pg-row-span': rSpan > 1 ? `span ${rSpan} / span ${rSpan}` : 'auto',
                    } as React.CSSProperties
                  }
                  onSelect={() => setSelectedCellId(cell.id)}
                  onHover={() => {
                    hoveredCellIdRef.current = cell.id;
                  }}
                  onStartArrangeDrag={handleStartArrangeDrag}
                  onRegisterNavActions={registerNavActions}
                  onNavigate={navigateCell}
                  onHome={handleCellHome}
                  onBack={handleBack}
                  onForward={handleForward}
                  onReload={handleReload}
                  onToggleExpand={(id) =>
                    setExpandedCellId((prev) => (prev === id ? null : id))
                  }
                  onRemove={requestRemoveCell}
                  onToggleBookmark={handleToggleBookmark}
                />
              );
            })}
          </div>

            {/* Click-away layer over iframes when radial bubble menu is open */}
            {bubbleMenu && (
              <div
                className="fixed inset-0 z-[25]"
                onClick={() => setBubbleMenu(null)}
                aria-hidden="true"
              />
            )}

            {colBoundaries.map((pct, idx) => {
              const isActive =
                (activeResize?.axis === 'col' || activeResize?.axis === 'both') &&
                activeResize.colIdx === idx;
              const orbKey = `col-${idx}`;
              const orbOpen = bubbleMenu?.key === orbKey;
              return (
                <div
                  key={`col-resizer-${idx}`}
                  role="separator"
                  aria-orientation="vertical"
                  title="Drag to resize columns (double-click to reset)"
                  onPointerDown={(e) => startResize('col', idx, e)}
                  onDoubleClick={handleResetSizes}
                  style={{ left: `calc(${pct}% - 4px)` }}
                  className="hidden md:flex items-center justify-center absolute top-0 bottom-0 w-[8px] z-20 cursor-col-resize touch-none group"
                >
                  <div
                    className={`w-[2px] h-full transition-colors duration-150 ${
                      isActive
                        ? 'bg-[#282828] dark:bg-[#F3F2EB]'
                        : 'bg-transparent group-hover:bg-[#282828] dark:group-hover:bg-[#F3F2EB]'
                    }`}
                  />
                  {has1DOnlyColOrbs && (
                    <button
                      type="button"
                      aria-label="Quick cell actions or drag to resize"
                      title="Tap for quick actions · Drag to resize"
                      onPointerDown={(e) =>
                        startResize('col', idx, e, { key: orbKey, xPct: pct, yPct: 50 })
                      }
                      onDoubleClick={handleResetSizes}
                      className={`absolute top-1/2 -translate-y-1/2 w-7 h-7 rounded-full border shadow-sm inline-flex items-center justify-center cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 ${
                        autoHideOrbs && !isActive && !orbOpen
                          ? 'opacity-0 group-hover:opacity-100 hover:opacity-100'
                          : 'opacity-100'
                      } ${
                        isActive || orbOpen
                          ? 'scale-110 bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                          : 'bg-[#F7F6F0]/95 dark:bg-[#23241F]/95 border-[#BFBEB6] dark:border-[#44453D] text-[#575952] dark:text-[#C5C4BB] hover:scale-110 hover:bg-[#282828] hover:text-[#F7F6F0] hover:border-[#282828] dark:hover:bg-[#F3F2EB] dark:hover:text-[#1A1B17]'
                      }`}
                    >
                      <Move className={`w-3.5 h-3.5 transition-transform duration-200 ${orbOpen ? 'rotate-45' : ''}`} />
                    </button>
                  )}
                </div>
              );
            })}

            {workspace.layout.fitViewport && (
              <>
                {rowBoundaries.map((pct, idx) => {
                  const isActive =
                    (activeResize?.axis === 'row' || activeResize?.axis === 'both') &&
                    activeResize.rowIdx === idx;
                  const orbKey = `row-${idx}`;
                  const orbOpen = bubbleMenu?.key === orbKey;
                  return (
                    <div
                      key={`row-resizer-${idx}`}
                      role="separator"
                      aria-orientation="horizontal"
                      title="Drag to resize rows (double-click to reset)"
                      onPointerDown={(e) => startResize('row', idx, e)}
                      onDoubleClick={handleResetSizes}
                      style={{ top: `calc(${pct}% - 4px)` }}
                      className="hidden md:flex items-center justify-center absolute left-0 right-0 h-[8px] z-20 cursor-row-resize touch-none group"
                    >
                      <div
                        className={`h-[2px] w-full transition-colors duration-150 ${
                          isActive
                            ? 'bg-[#282828] dark:bg-[#F3F2EB]'
                            : 'bg-transparent group-hover:bg-[#282828] dark:group-hover:bg-[#F3F2EB]'
                        }`}
                      />
                      {has1DOnlyRowOrbs && (
                        <button
                          type="button"
                          aria-label="Quick cell actions or drag to resize"
                          title="Tap for quick actions · Drag to resize"
                          onPointerDown={(e) =>
                            startResize('row', idx, e, { key: orbKey, xPct: 50, yPct: pct })
                          }
                          onDoubleClick={handleResetSizes}
                          className={`absolute left-1/2 -translate-x-1/2 w-7 h-7 rounded-full border shadow-sm inline-flex items-center justify-center cursor-pointer transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 ${
                            autoHideOrbs && !isActive && !orbOpen
                              ? 'opacity-0 group-hover:opacity-100 hover:opacity-100'
                              : 'opacity-100'
                          } ${
                            isActive || orbOpen
                              ? 'scale-110 bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                              : 'bg-[#F7F6F0]/95 dark:bg-[#23241F]/95 border-[#BFBEB6] dark:border-[#44453D] text-[#575952] dark:text-[#C5C4BB] hover:scale-110 hover:bg-[#282828] hover:text-[#F7F6F0] hover:border-[#282828] dark:hover:bg-[#F3F2EB] dark:hover:text-[#1A1B17]'
                          }`}
                        >
                          <Move className={`w-3.5 h-3.5 transition-transform duration-200 ${orbOpen ? 'rotate-45' : ''}`} />
                        </button>
                      )}
                    </div>
                  );
                })}

                {/* Middle Intersection Handles (Tap for 4 quick bubbles · Drag to resize all meeting cells) */}
                {rowBoundaries.map((rowPct, rowIdx) =>
                  colBoundaries.map((colPct, colIdx) => {
                    const orbKey = `center-${colIdx}-${rowIdx}`;
                    const isActive =
                      activeResize?.axis === 'both' &&
                      activeResize.colIdx === colIdx &&
                      activeResize.rowIdx === rowIdx;
                    const orbOpen = bubbleMenu?.key === orbKey;
                    return (
                      <button
                        key={`center-resizer-${colIdx}-${rowIdx}`}
                        type="button"
                        aria-label="Quick actions or drag to resize adjacent cells"
                        title="Tap for quick actions · Drag to resize cells (double-click to reset)"
                        onPointerDown={(e) =>
                          startResize2D(colIdx, rowIdx, e, {
                            key: orbKey,
                            xPct: colPct,
                            yPct: rowPct,
                          })
                        }
                        onDoubleClick={handleResetSizes}
                        style={{
                          left: `calc(${colPct}% - 14px)`,
                          top: `calc(${rowPct}% - 14px)`,
                        }}
                        className={`hidden md:flex items-center justify-center absolute w-[28px] h-[28px] rounded-full z-30 border cursor-move touch-none select-none transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#282828] dark:focus-visible:ring-[#F3F2EB] ${
                          autoHideOrbs && !isActive && !orbOpen
                            ? 'opacity-20 hover:opacity-100'
                            : 'opacity-100'
                        } ${
                          isActive || orbOpen
                            ? 'scale-110 bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] shadow-md ring-4 ring-[#282828]/10 dark:ring-[#F3F2EB]/15'
                            : 'bg-[#F7F6F0]/95 dark:bg-[#23241F]/95 border-[#BFBEB6] dark:border-[#44453D] text-[#575952] dark:text-[#C5C4BB] shadow-sm hover:scale-110 hover:bg-[#282828] hover:text-[#F7F6F0] hover:border-[#282828] dark:hover:bg-[#F3F2EB] dark:hover:text-[#1A1B17] dark:hover:border-[#F3F2EB]'
                        }`}
                      >
                        <Move className={`w-3.5 h-3.5 transition-transform duration-200 ${orbOpen ? 'rotate-45' : ''}`} />
                      </button>
                    );
                  }),
                )}
              </>
            )}

            {/* Floating Quick-Actions Orb for single-cell (1x1) or mobile layouts */}
            {(hasNoDividers || workspace.cells.length >= 1) && (
              <button
                type="button"
                aria-label="Quick cell actions"
                title="Quick cell actions"
                onClick={() =>
                  setBubbleMenu((prev) =>
                    prev?.key === 'corner' ? null : { key: 'corner', fixedCorner: true },
                  )
                }
                className={`${
                  hasNoDividers ? 'flex' : 'flex md:hidden'
                } fixed bottom-3.5 right-3.5 z-30 w-8 h-8 rounded-full border items-center justify-center shadow-sm transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 cursor-pointer ${
                  bubbleMenu?.key === 'corner'
                    ? 'scale-110 bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                    : 'bg-[#F7F6F0]/95 dark:bg-[#23241F]/95 border-[#BFBEB6] dark:border-[#44453D] text-[#575952] dark:text-[#C5C4BB] hover:scale-105 hover:bg-[#282828] hover:text-[#F7F6F0]'
                }`}
              >
                <GripHorizontal className="w-4 h-4" />
              </button>
            )}

            {/* Quick-Action Bubbles beside & nearby the tapped Center/Divider Orb */}
            {bubbleMenu && (
              <div
                style={
                  bubbleMenu.fixedCorner
                    ? { right: '1.875rem', bottom: '1.875rem' }
                    : {
                        left: `clamp(65px, ${Math.min(92, Math.max(8, bubbleMenu.xPct ?? 50))}%, calc(100% - 105px))`,
                        top: `clamp(65px, ${Math.min(88, Math.max(12, bubbleMenu.yPct ?? 50))}%, calc(100% - 110px))`,
                      }
                }
                className="fixed md:absolute z-[35] w-0 h-0 pointer-events-none"
              >
                {/* Bubble 1: Toggle Cell Header Bars */}
                <button
                  type="button"
                  title={showCellHeaders ? 'Hide cell header bars' : 'Show cell header bars'}
                  aria-label={showCellHeaders ? 'Hide cell header bars' : 'Show cell header bars'}
                  onClick={() => {
                    handleChangeLayout({ showCellHeaders: !showCellHeaders });
                    setBubbleMenu(null);
                  }}
                  style={{
                    animationDelay: '0ms',
                    transform: bubbleMenu.fixedCorner
                      ? 'translate(-50%, calc(-50% - 48px))'
                      : 'translate(-50%, calc(-50% - 48px))',
                  }}
                  className={`group/b pointer-events-auto absolute w-9 h-9 rounded-full border shadow-md inline-flex items-center justify-center animate-pg-bubble transition-colors duration-150 active:scale-90 cursor-pointer ${
                    showCellHeaders
                      ? 'bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                      : 'bg-[#F7F6F0] dark:bg-[#23241F] border-[#BDBCB4] dark:border-[#44453D] text-[#282828] dark:text-[#F3F2EB] hover:bg-[#282828] hover:text-[#F7F6F0] dark:hover:bg-[#F3F2EB] dark:hover:text-[#1A1B17]'
                  }`}
                >
                  <PanelTop className="w-4 h-4" />
                  <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-[10px] font-medium whitespace-nowrap opacity-0 group-hover/b:opacity-100 transition-opacity duration-150 shadow-xs">
                    {showCellHeaders ? 'Hide Bars' : 'Show Bars'}
                  </span>
                </button>

                {/* Bubble 2: Swap / Arrange Cells (shown when > 1 cell) */}
                {workspace.cells.length > 1 && (
                  <button
                    type="button"
                    title={arrangeMode ? 'Exit swap mode' : 'Swap & arrange cells'}
                    aria-label={arrangeMode ? 'Exit swap mode' : 'Swap & arrange cells'}
                    onClick={() => {
                      setArrangeMode((v) => !v);
                      setTapSwapSourceId(null);
                      setBubbleMenu(null);
                    }}
                    style={{
                      animationDelay: '25ms',
                      transform: bubbleMenu.fixedCorner
                        ? 'translate(calc(-50% - 48px), -50%)'
                        : 'translate(calc(-50% + 46px), calc(-50% - 15px))',
                    }}
                    className={`group/b pointer-events-auto absolute w-9 h-9 rounded-full border shadow-md inline-flex items-center justify-center animate-pg-bubble transition-colors duration-150 active:scale-90 cursor-pointer ${
                      arrangeMode
                        ? 'bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                        : 'bg-[#F7F6F0] dark:bg-[#23241F] border-[#BDBCB4] dark:border-[#44453D] text-[#282828] dark:text-[#F3F2EB] hover:bg-[#282828] hover:text-[#F7F6F0] dark:hover:bg-[#F3F2EB] dark:hover:text-[#1A1B17]'
                    }`}
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-[10px] font-medium whitespace-nowrap opacity-0 group-hover/b:opacity-100 transition-opacity duration-150 shadow-xs">
                      {arrangeMode ? 'Done Swap' : 'Swap Cells'}
                    </span>
                  </button>
                )}

                {/* Bubble 3: Refresh options, with two child action circles. */}
                <button
                  type="button"
                  title="Reload / home actions"
                  aria-label="Reload and home actions"
                  aria-expanded={refreshActionsOpen}
                  onClick={() => setRefreshActionsOpen((open) => !open)}
                  style={{
                    animationDelay: '50ms',
                    transform: bubbleMenu.fixedCorner
                      ? 'translate(calc(-50% - 36px), calc(-50% - 36px))'
                      : 'translate(calc(-50% + 28px), calc(-50% + 39px))',
                  }}
                  className="pg-refresh-orb group/b pointer-events-auto absolute w-9 h-9 rounded-full border shadow-md inline-flex items-center justify-center animate-pg-bubble transition-colors duration-150 cursor-pointer"
                >
                  <RotateCw className="w-4 h-4" />
                  <span className="pg-orb-label">Reload / Home</span>
                </button>

                {refreshActionsOpen && (
                  <>
                    <button type="button" aria-label="Reload all cells" title="Reload all websites in their current panes"
                      onClick={() => { handleReloadAll(); setBubbleMenu(null); }}
                      style={{
                        transform: bubbleMenu.fixedCorner
                          ? 'translate(calc(-50% - 36px), calc(-50% - 89px))'
                          : 'translate(calc(-50% + 81px), calc(-50% + 39px))',
                      }}
                      className="pg-refresh-child group/b pointer-events-auto absolute w-9 h-9 rounded-full border inline-flex items-center justify-center animate-pg-bubble cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span className="pg-orb-label">Reload All</span>
                    </button>
                    <button type="button" aria-label="Return all cells to homepage" title="Return all cells to their PaneGrid homepage"
                      onClick={() => { setBubbleMenu(null); setPendingHomeReset(true); }}
                      style={{
                        animationDelay:'25ms',
                        transform: bubbleMenu.fixedCorner
                          ? 'translate(calc(-50% - 89px), calc(-50% - 89px))'
                          : 'translate(calc(-50% + 28px), calc(-50% + 92px))',
                      }}
                      className="pg-refresh-child group/b pointer-events-auto absolute w-9 h-9 rounded-full border inline-flex items-center justify-center animate-pg-bubble cursor-pointer"
                    >
                      <Home className="w-4 h-4" />
                      <span className="pg-orb-label">All Home</span>
                    </button>
                  </>
                )}

                {/* Bubble 4: Add Cell */}
                <button
                  type="button"
                  disabled={workspace.cells.length >= 16}
                  title="Add cell"
                  aria-label="Add cell"
                  onClick={() => {
                    handleAddCell();
                    setBubbleMenu(null);
                  }}
                  style={{
                    animationDelay: '75ms',
                    transform: bubbleMenu.fixedCorner
                      ? 'translate(calc(-50% - 84px), -50%)'
                      : workspace.cells.length > 1
                        ? 'translate(calc(-50% - 28px), calc(-50% + 39px))'
                        : 'translate(-50%, calc(-50% + 46px))',
                  }}
                  className="group/b pointer-events-auto absolute w-9 h-9 rounded-full border border-[#BDBCB4] dark:border-[#44453D] bg-[#F7F6F0] dark:bg-[#23241F] text-[#282828] dark:text-[#F3F2EB] shadow-md inline-flex items-center justify-center animate-pg-bubble hover:bg-[#282828] hover:text-[#F7F6F0] dark:hover:bg-[#F3F2EB] dark:hover:text-[#1A1B17] disabled:opacity-40 transition-colors duration-150 active:scale-90 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span className="pointer-events-none absolute -bottom-7 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-[10px] font-medium whitespace-nowrap opacity-0 group-hover/b:opacity-100 transition-opacity duration-150 shadow-xs">
                    Add Cell
                  </span>
                </button>

                {/* Bubble 5: Equalize Grid Sizes */}
                <button
                  type="button"
                  title="Equalize cell sizes"
                  aria-label="Equalize cell sizes"
                  onClick={() => {
                    handleResetSizes();
                    setBubbleMenu(null);
                  }}
                  style={{
                    animationDelay: '100ms',
                    transform: bubbleMenu.fixedCorner
                      ? 'translate(calc(-50% - 74px), calc(-50% - 36px))'
                      : workspace.cells.length > 1
                        ? 'translate(calc(-50% - 46px), calc(-50% - 15px))'
                        : 'translate(calc(-50% - 46px), -50%)',
                  }}
                  className="group/b pointer-events-auto absolute w-9 h-9 rounded-full border border-[#BDBCB4] dark:border-[#44453D] bg-[#F7F6F0] dark:bg-[#23241F] text-[#282828] dark:text-[#F3F2EB] shadow-md inline-flex items-center justify-center animate-pg-bubble hover:bg-[#282828] hover:text-[#F7F6F0] dark:hover:bg-[#F3F2EB] dark:hover:text-[#1A1B17] transition-colors duration-150 active:scale-90 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-[10px] font-medium whitespace-nowrap opacity-0 group-hover/b:opacity-100 transition-opacity duration-150 shadow-xs">
                    Equalize
                  </span>
                </button>
              </div>
            )}

            {/* Floating Done Bar while Swap / Arrange Mode is active */}
            {arrangeMode && workspace.cells.length > 1 && (
              <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[36] flex items-center gap-2.5 pl-3 pr-1.5 py-1.5 rounded-xl border-[1.5px] border-[#282828] dark:border-[#575952] bg-[#F7F6F0] dark:bg-[#1E1F1A] text-[#282828] dark:text-[#F3F2EB] shadow-xl animate-pg-panel">
                <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                <span className="text-xs font-medium whitespace-nowrap">
                  Drag or tap two cells to swap
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setArrangeMode(false);
                    setTapSwapSourceId(null);
                  }}
                  className="h-7 px-2.5 inline-flex items-center gap-1 rounded-lg bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-xs font-medium hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                >
                  <Check className="w-3 h-3 stroke-[2.5]" />
                  <span>Done</span>
                </button>
              </div>
            )}
          </div>
      </main>

      {/* Confirmation sheets use the same drafting design as Settings. */}
      {pendingDeleteCell && (
        <DraftConfirmation
          id="delete-cell"
          code={`CELL / ${String(pendingDeleteIndex + 1).padStart(2, '0')}`}
          title={`Delete Cell ${pendingDeleteIndex + 1}?`}
          description={pendingDeleteCell.url
            ? `This will remove "${pendingDeleteCell.title || extractDomainLabel(pendingDeleteCell.url)}" from your grid. Recover its URL and history in Settings → Cells.`
            : 'This will remove the cell from your grid layout. Reopen it from Settings → Cells.'}
          confirmLabel="Delete"
          onCancel={() => setPendingDeleteCellId(null)}
          onConfirm={handleConfirmRemoveCell}
        />
      )}
      {pendingHomeReset && (
        <DraftConfirmation
          id="home-all-cells"
          code="WORKSPACE / HOME"
          title="Return all cells to homepage?"
          description="Every visible pane will return to its empty homepage. Your grid layout, bookmarks and previous URLs are kept. Use Back to restore a page."
          confirmLabel="Return Home"
          icon={<Home size={21} strokeWidth={1.7} />}
          onCancel={() => setPendingHomeReset(false)}
          onConfirm={handleAllPanesHome}
        />
      )}

      {pendingWorkspace && (
        <DraftConfirmation id="restore-workspace" code="WORKSPACE / RESTORE"
          title={`Open "${pendingWorkspace.name}"?`}
          description="This replaces the visible grid with your saved pages and layout. Bookmarks and browser preferences stay unchanged. Undo the switch from Settings → Workspaces."
          confirmLabel="Open workspace" onCancel={() => setPendingWorkspace(null)}
          onConfirm={handleRestoreWorkspace} />
      )}
      {pendingSavedDeletion && (
        <DraftConfirmation id="delete-workspace" code="WORKSPACE / DELETE"
          title={`Delete "${pendingSavedDeletion.name}"?`}
          description="This removes only the saved layout. Your current grid and bookmarks stay unchanged."
          confirmLabel="Delete" onCancel={() => setPendingSavedDeletion(null)}
          onConfirm={() => {
            setWorkspace(prev => ({ ...prev, savedWorkspaces: (prev.savedWorkspaces || []).filter(item => item.id !== pendingSavedDeletion.id) }));
            setPendingSavedDeletion(null);
          }} />
      )}

      {/* Floating Drag Ghost while Swapping Cells */}
      {dragSwap && (
        <div
          style={{ left: dragSwap.x + 14, top: dragSwap.y + 14 }}
          className="fixed z-50 pointer-events-none px-2.5 py-1.5 rounded-xl border-[1.5px] border-[#282828] dark:border-[#F3F2EB] bg-[#F7F6F0] dark:bg-[#20211D] text-[#282828] dark:text-[#F3F2EB] shadow-xl flex items-center gap-2 text-xs font-medium"
        >
          <span className="w-5 h-5 inline-flex items-center justify-center rounded-md bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] font-display text-[11px] font-semibold tabular-nums">
            {dragSwap.index + 1}
          </span>
          <span className="max-w-[160px] truncate">{dragSwap.title}</span>
        </div>
      )}

      {/* Centered Editorial Settings Modal */}
      <div
        aria-hidden={!settingsOpen}
        className={`fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-6 bg-[#282828]/30 backdrop-blur-[2px] transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          settingsOpen ? 'opacity-100 pointer-events-auto visible' : 'opacity-0 pointer-events-none invisible'
        }`}
        onClick={() => setSettingsOpen(false)}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className={`transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
            settingsOpen ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-2'
          }`}
        >
          <ControlSidebar
            workspace={workspace}
            selectedCellId={selectedCellId}
            activeSection={activeSection}
            themePreference={themePreference}
            isFullscreen={isFullscreen}
            justSaved={justSaved}
            onChangeThemePreference={setThemePreference}
            onToggleFullscreen={handleToggleFullscreen}
            onClose={() => setSettingsOpen(false)}
            onSelectSection={setActiveSection}
            onSelectCell={setSelectedCellId}
            onChangeLayout={handleChangeLayout}
            onSelectGridPreset={handleSelectGridPreset}
            onSetDimensions={handleSetDimensions}
            onSetExactCellCount={handleSetExactCellCount}
            onResetSizes={handleResetSizes}
            onAddCell={handleAddCell}
            arrangeMode={arrangeMode}
            onToggleArrangeMode={() => {
              setArrangeMode((prev) => {
                const next = !prev;
                if (next) setSettingsOpen(false);
                setTapSwapSourceId(null);
                return next;
              });
            }}
            onSwapCells={handleSwapCells}
            onBroadcastUrl={handleBroadcastUrl}
            onReloadAll={handleReloadAll}
            onResetWorkspace={handleResetWorkspace}
            onNavigateCell={navigateCell}
            onChangeCellZoom={handleChangeCellZoom}
            onToggleCellLock={handleToggleCellLock}
            onToggleExpandCell={(id) => {
              setExpandedCellId((prev) => (prev === id ? null : id));
              setSettingsOpen(false);
            }}
            onReloadCell={handleReload}
            onRemoveCell={requestRemoveCell}
            onDuplicatePane={handleDuplicatePane}
            onReopenPane={handleReopenPane}
            onSaveWorkspace={(name) => {
              const id = newPaneId();
              setWorkspace(prev => saveNamedWorkspace(prev, name, id));
            }}
            onLoadWorkspace={setPendingWorkspace}
            onDeleteWorkspace={setPendingSavedDeletion}
            storageFailed={storageFailed}
            onSaveCellBookmark={handleSaveCellBookmark}
            onAddCustomBookmark={handleAddCustomBookmark}
            onLoadBookmarkToActive={handleLoadBookmarkToActive}
            onOpenBookmarkInNewCell={handleOpenBookmarkInNewCell}
            onRemoveBookmark={handleRemoveBookmark}
          />
        </div>
      </div>
    </div>
  );
}
