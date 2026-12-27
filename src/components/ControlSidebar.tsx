import { useState } from 'react';
import {
  Bookmark,
  Check,
  Compass,
  CopyPlus,
  FolderOpen,
  History,
  Layers,
  Save,
  ExternalLink,
  Grid2x2,
  Lock,
  Maximize,
  Maximize2,
  Minimize,
  Paintbrush,
  Plus,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  BookmarkItem,
  CellItem,
  GridLayoutConfig,
  SearchEngine,
  SavedWorkspace,
  ThemePreference,
  WorkspaceState,
} from '../types';
import type { GridPresetItem } from '../data/presets';
import { GRID_PRESETS } from '../data/presets';
import { MAX_PANES, MAX_SAVED_WORKSPACES } from '../data/workspaceActions';

export type SidebarSectionKey = 'layout' | 'cell' | 'bookmarks' | 'appearance' | 'browser' | 'workspaces';

interface ControlSidebarProps {
  workspace: WorkspaceState;
  selectedCellId: string;
  activeSection: SidebarSectionKey;
  themePreference: ThemePreference;
  isFullscreen: boolean;
  justSaved?: boolean;
  onChangeThemePreference: (pref: ThemePreference) => void;
  onToggleFullscreen: () => void;
  onClose: () => void;
  onSelectSection: (section: SidebarSectionKey) => void;
  onSelectCell: (cellId: string) => void;
  // Layout actions
  onChangeLayout: (patch: Partial<GridLayoutConfig>) => void;
  onSelectGridPreset: (preset: GridPresetItem) => void;
  onSetDimensions: (rows: number, cols: number) => void;
  onSetExactCellCount: (count: number) => void;
  onResetSizes: () => void;
  onAddCell: () => void;
  arrangeMode: boolean;
  onToggleArrangeMode: () => void;
  onSwapCells: (sourceId: string, targetId: string) => void;
  // Browser / workspace actions
  onBroadcastUrl: (url: string) => void;
  onReloadAll: () => void;
  onResetWorkspace: () => void;
  // Selected cell actions
  onNavigateCell: (cellId: string, url: string) => void;
  onChangeCellZoom: (cellId: string, zoom: number) => void;
  onToggleCellLock: (cellId: string) => void;
  onToggleExpandCell: (cellId: string) => void;
  onReloadCell: (cellId: string) => void;
  onRemoveCell: (cellId: string) => void;
  onDuplicatePane: (cellId: string) => void;
  onReopenPane: () => void;
  onSaveWorkspace: (name: string) => void;
  onLoadWorkspace: (snapshot: SavedWorkspace) => void;
  onDeleteWorkspace: (snapshot: SavedWorkspace) => void;
  storageFailed: boolean;
  // Saved Bookmarks
  onSaveCellBookmark: (cell: CellItem) => void;
  onAddCustomBookmark: (title: string, url: string) => void;
  onLoadBookmarkToActive: (bookmark: BookmarkItem) => void;
  onOpenBookmarkInNewCell: (bookmark: BookmarkItem) => void;
  onRemoveBookmark: (bookmarkId: string) => void;
}

const NAV_ITEMS: Array<{
  key: SidebarSectionKey;
  label: string;
  title: string;
  subtitle: string;
  icon: typeof Grid2x2;
}> = [
  {
    key: 'layout',
    label: 'Layout',
    title: 'LAYOUT',
    subtitle: 'Arrange cell count, grid proportions, and screen fitting.',
    icon: Grid2x2,
  },
  {
    key: 'cell',
    label: 'Cells',
    title: 'CELLS',
    subtitle: 'Navigate, zoom, lock, or remove individual cells.',
    icon: SlidersHorizontal,
  },
  {
    key: 'bookmarks',
    label: 'Saved',
    title: 'SAVED',
    subtitle: 'Organize saved bookmarks and quick-launch links.',
    icon: Bookmark,
  },
  {
    key: 'workspaces',
    label: 'Workspaces',
    title: 'WORKSPACES',
    subtitle: 'Save a grid of pages and return to it anytime.',
    icon: Layers,
  },
  {
    key: 'appearance',
    label: 'Appearance',
    title: 'APPEARANCE',
    subtitle: 'Personalize how the workspace looks on this device.',
    icon: Paintbrush,
  },
  {
    key: 'browser',
    label: 'Browser',
    title: 'BROWSER',
    subtitle: 'Configure search defaults, auto-refresh, and window mode.',
    icon: Compass,
  },
];

const CELL_ZOOM_OPTIONS = [0.75, 0.9, 1, 1.15];
const DEFAULT_ZOOM_STOPS = [0.75, 0.9, 1, 1.15];
const GAP_STOPS = [
  { value: 1, label: 'Hairline' },
  { value: 3, label: 'Cozy' },
  { value: 6, label: 'Spaced' },
];
const AUTO_RELOAD_OPTIONS = [
  { label: 'Off', seconds: 0 },
  { label: '30s', seconds: 30 },
  { label: '1m', seconds: 60 },
  { label: '5m', seconds: 300 },
];
const SEARCH_ENGINES: Array<{ key: SearchEngine; label: string }> = [
  { key: 'google', label: 'Google' },
  { key: 'duckduckgo', label: 'DuckDuckGo' },
  { key: 'bing', label: 'Bing' },
];
const THEME_OPTIONS: Array<{ key: ThemePreference; label: string }> = [
  { key: 'system', label: 'System' },
  { key: 'light', label: 'Light' },
  { key: 'dark', label: 'Dark' },
];

function EditorialSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`pg-draft-switch relative inline-flex h-6 w-11 shrink-0 items-center rounded-none border-[1.5px] border-[#282828] dark:border-[#BFBEB6] transition-colors duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-95 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#282828] dark:focus-visible:ring-[#F3F2EB] ${
        checked
          ? 'bg-[#282828] dark:bg-[#F3F2EB] pg-hatch'
          : 'bg-[#F7F6F0] dark:bg-[#23241F]'
      }`}
    >
      <span
        className={`inline-flex items-center justify-center h-4 w-4 rounded-none border-[1.5px] border-[#282828] dark:border-[#1A1B17] transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          checked
            ? 'translate-x-[22px] bg-[#F7F6F0] dark:bg-[#1A1B17] text-[#282828] dark:text-[#F3F2EB]'
            : 'translate-x-[3px] bg-[#F7F6F0] dark:bg-[#35362F] border-[#282828] dark:border-[#BFBEB6]'
        }`}
      >
        {checked && <Check className="w-2.5 h-2.5 stroke-[2.75]" />}
      </span>
    </button>
  );
}

export function ControlSidebar(props: ControlSidebarProps) {
  const { workspace, selectedCellId, activeSection, onSelectSection, onSelectCell } = props;

  const [showAddBookmark, setShowAddBookmark] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const savedWorkspaces = workspace.savedWorkspaces || [];
  const lastClosed = workspace.recentlyClosed?.[0];
  const nameExists = savedWorkspaces.some(item => item.name.toLowerCase() === workspaceName.trim().toLowerCase());
  const canSaveWorkspace = !!workspaceName.trim() && !nameExists && savedWorkspaces.length < MAX_SAVED_WORKSPACES;
  const [newBmTitle, setNewBmTitle] = useState('');
  const [newBmUrl, setNewBmUrl] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);
  const [previewDragId, setPreviewDragId] = useState<string | null>(null);
  const [previewOverId, setPreviewOverId] = useState<string | null>(null);

  const selectedCellIndex = Math.max(
    0,
    workspace.cells.findIndex((c) => c.id === selectedCellId),
  );
  const selectedCell: CellItem | undefined = workspace.cells[selectedCellIndex] || workspace.cells[0];

  const [cellUrlDraft, setCellUrlDraft] = useState('');
  const [cellDraftId, setCellDraftId] = useState('');
  if (selectedCell && selectedCell.id !== cellDraftId) {
    setCellDraftId(selectedCell.id);
    setCellUrlDraft(selectedCell.url);
  }

  const activeNav = NAV_ITEMS.find((n) => n.key === activeSection) || NAV_ITEMS[0];
  const isSelectedBookmarked = Boolean(
    selectedCell?.url && workspace.bookmarks.some((b) => b.url === selectedCell.url),
  );

  const currentSearchEngine: SearchEngine = workspace.layout.searchEngine || 'google';
  const currentDefaultZoom = workspace.layout.defaultZoom ?? 0.9;
  const currentAutoReload = workspace.layout.autoReloadSeconds ?? 0;
  const currentGapPx = workspace.layout.gridGapPx ?? 1;
  const currentGapIndex = Math.max(
    0,
    GAP_STOPS.findIndex((g) => g.value === currentGapPx),
  );
  const currentDefaultZoomIndex = Math.max(
    0,
    DEFAULT_ZOOM_STOPS.findIndex((z) => Math.abs(z - currentDefaultZoom) < 0.01),
  );

  const handleSaveNewBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBmUrl.trim()) return;
    props.onAddCustomBookmark(newBmTitle.trim(), newBmUrl.trim());
    setNewBmTitle('');
    setNewBmUrl('');
    setShowAddBookmark(false);
  };

  const colWeights =
    workspace.layout.colWeights?.length === workspace.layout.cols
      ? workspace.layout.colWeights
      : Array.from({ length: workspace.layout.cols }, () => 1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="pg-draft-settings w-[780px] max-w-[95vw] h-[min(568px,88vh)] rounded-none border-[1.5px] border-[#282828] dark:border-[#575952] bg-[#F7F6F0] dark:bg-[#1E1F1A] text-[#282828] dark:text-[#F3F2EB] shadow-2xl flex flex-col sm:flex-row overflow-hidden"
    >
      {/* Left Navigation Sidebar */}
      <nav
        aria-label="Settings sections"
        className="w-full sm:w-[196px] shrink-0 border-b-[1.5px] sm:border-b-0 sm:border-r-[1.5px] border-[#282828]/80 dark:border-[#3C3D35] bg-[#F3F2EB] dark:bg-[#171814] flex flex-col"
      >
        <div className="px-4 pt-4 pb-2 sm:pt-5 sm:pb-3 flex items-center justify-between">
          <span className="font-display text-base font-semibold tracking-wider text-[#282828] dark:text-[#F3F2EB]">
            SETTINGS
          </span>
          <button
            type="button"
            onClick={props.onClose}
            className="sm:hidden h-7 w-7 inline-flex items-center justify-center rounded-none border border-[#282828]/30 dark:border-[#44453D] text-[#282828] dark:text-[#F3F2EB] hover:bg-[#E6E5DD] dark:hover:bg-[#282922] cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="pg-draft-settings-nav px-2.5 pb-3 sm:pb-4 flex sm:flex-col gap-0 overflow-x-auto sm:overflow-x-visible">
          {NAV_ITEMS.map((item, index) => {
            const Icon = item.icon;
            const active = activeSection === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onSelectSection(item.key)}
                aria-pressed={active}
                className={`relative h-9 px-3 rounded-none inline-flex items-center gap-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-all duration-150 active:scale-[0.98] cursor-pointer ${
                  active
                    ? 'bg-[#F7F6F0] dark:bg-[#23241F] text-[#282828] dark:text-[#F3F2EB] border-[1.5px] border-[#282828] dark:border-[#BFBEB6] shadow-2xs'
                    : 'border-[1.5px] border-transparent text-[#575952] dark:text-[#A8A89F] hover:text-[#282828] dark:hover:text-[#F3F2EB] hover:bg-[#E6E5DD]/60 dark:hover:bg-[#24251F]'
                }`}
              >
                <span className="pg-settings-nav-index" aria-hidden="true">{String(index+1).padStart(2,'0')}</span>
                <Icon className="w-4 h-4 shrink-0 stroke-[1.75]" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Right Main Area */}
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {/* Section Title Header */}
        <header className="shrink-0 px-5 sm:px-6 pt-4 pb-3 border-b border-[#CFCEC5] dark:border-[#2D2E29] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-lg font-semibold tracking-wide text-[#282828] dark:text-[#F3F2EB]">
              {activeNav.title}
            </h2>
            <p className="text-xs text-[#686962] dark:text-[#A1A098] mt-0.5 truncate">
              {activeNav.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            className="hidden sm:inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-none border border-[#BFBEB6] dark:border-[#3C3D35] text-[#4B4C46] dark:text-[#C5C4BB] hover:border-[#282828] hover:text-[#282828] dark:hover:border-[#F3F2EB] dark:hover:text-[#F3F2EB] active:scale-95 transition-all duration-150 cursor-pointer"
            title="Close settings"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Split Controls + Live Mini Workspace Preview */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Left Controls Column */}
          <div className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-6 py-4">
            {/* 1. LAYOUT */}
            {activeSection === 'layout' && (
              <div key="sec-layout" className="space-y-5 animate-pg-panel">
                <div>
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-2">
                    Grid Presets
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {GRID_PRESETS.map((preset) => {
                      const active =
                        workspace.layout.rows === preset.rows &&
                        workspace.layout.cols === preset.cols &&
                        workspace.cells.length === preset.cellCount;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => props.onSelectGridPreset(preset)}
                          className={`h-9 text-xs font-mono font-medium rounded-none border-[1.5px] transition-all duration-150 active:scale-95 cursor-pointer ${
                            active
                              ? 'bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                              : 'bg-[#F3F2EB] dark:bg-[#23241F] border-[#BDBCB4] dark:border-[#35362F] text-[#41423D] dark:text-[#CFCEC5] hover:border-[#282828]/60 dark:hover:border-[#777870]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-4 border-t border-[#CFCEC5] dark:border-[#2D2E29] space-y-2.5">
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB]">
                    Custom Dimensions
                  </div>
                  {[
                    {
                      label: 'Cells',
                      value: workspace.cells.length,
                      min: 1,
                      max: 16,
                      onDec: () => props.onSetExactCellCount(Math.max(1, workspace.cells.length - 1)),
                      onInc: () => props.onSetExactCellCount(Math.min(16, workspace.cells.length + 1)),
                    },
                    {
                      label: 'Rows',
                      value: workspace.layout.rows,
                      min: 1,
                      max: 4,
                      onDec: () =>
                        props.onSetDimensions(Math.max(1, workspace.layout.rows - 1), workspace.layout.cols),
                      onInc: () =>
                        props.onSetDimensions(Math.min(4, workspace.layout.rows + 1), workspace.layout.cols),
                    },
                    {
                      label: 'Columns',
                      value: workspace.layout.cols,
                      min: 1,
                      max: 4,
                      onDec: () =>
                        props.onSetDimensions(workspace.layout.rows, Math.max(1, workspace.layout.cols - 1)),
                      onInc: () =>
                        props.onSetDimensions(workspace.layout.rows, Math.min(4, workspace.layout.cols + 1)),
                    },
                  ].map((row) => (
                    <div key={row.label} className="flex items-center justify-between py-0.5">
                      <span className="text-xs text-[#41423D] dark:text-[#BFBEB6]">{row.label}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={row.value <= row.min}
                          onClick={row.onDec}
                          className="w-7 h-7 rounded-none border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] text-xs hover:border-[#282828] active:scale-90 disabled:opacity-35 transition-all cursor-pointer"
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-mono text-xs font-semibold tabular-nums">
                          {row.value}
                        </span>
                        <button
                          type="button"
                          disabled={row.value >= row.max}
                          onClick={row.onInc}
                          className="w-7 h-7 rounded-none border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] text-xs hover:border-[#282828] active:scale-90 disabled:opacity-35 transition-all cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="pt-4 border-t border-[#CFCEC5] dark:border-[#2D2E29] divide-y divide-[#CFCEC5] dark:divide-[#2D2E29]">
                  <div className="pb-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB]">
                        Fit grid to screen
                      </div>
                      <div className="text-[11px] text-[#686962] dark:text-[#A1A098]">
                        Keep all rows fitted inside the viewport height.
                      </div>
                    </div>
                    <EditorialSwitch
                      checked={workspace.layout.fitViewport}
                      onChange={() =>
                        props.onChangeLayout({ fitViewport: !workspace.layout.fitViewport })
                      }
                      label="Fit grid to screen"
                    />
                  </div>

                  <div className="pt-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB]">
                        Swap &amp; arrange cells
                      </div>
                      <div className="text-[11px] text-[#686962] dark:text-[#A1A098]">
                        Show swap overlay on cells to drag or tap-swap positions.
                      </div>
                    </div>
                    <EditorialSwitch
                      checked={props.arrangeMode}
                      onChange={props.onToggleArrangeMode}
                      label="Swap and arrange cells"
                    />
                  </div>
                </div>

                <div className="pt-4 border-t border-[#CFCEC5] dark:border-[#2D2E29] grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={props.onResetSizes}
                    className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-none border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] text-xs font-medium hover:border-[#282828] active:scale-95 transition-all cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Equalize</span>
                  </button>
                  <button
                    type="button"
                    disabled={workspace.cells.length >= 16}
                    onClick={props.onAddCell}
                    className="h-9 px-3 inline-flex items-center justify-center gap-1.5 rounded-none border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] text-xs font-medium hover:border-[#282828] active:scale-95 disabled:opacity-35 transition-all cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Cell</span>
                  </button>
                </div>
              </div>
            )}

            {/* 2. CELLS */}
            {activeSection === 'cell' && selectedCell && (
              <div key="sec-cell" className="space-y-4 animate-pg-panel">
                <div>
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-2">
                    Select Cell
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {workspace.cells.map((c, idx) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onSelectCell(c.id)}
                        className={`h-8 min-w-[32px] px-2.5 inline-flex items-center justify-center gap-1 text-xs font-display font-semibold tabular-nums rounded-none border-[1.5px] transition-all duration-150 active:scale-95 cursor-pointer ${
                          c.id === selectedCell.id
                            ? 'bg-[#282828] dark:bg-[#F3F2EB] border-[#282828] dark:border-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17]'
                            : 'bg-[#F3F2EB] dark:bg-[#23241F] border-[#BDBCB4] dark:border-[#35362F] text-[#575952] dark:text-[#A8A89F] hover:border-[#282828]/60'
                        }`}
                      >
                        <span>{idx + 1}</span>
                        {c.locked && <Lock className="w-2.5 h-2.5 opacity-75" />}
                      </button>
                    ))}
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!selectedCell.locked && cellUrlDraft.trim()) {
                      props.onNavigateCell(selectedCell.id, cellUrlDraft.trim());
                    }
                  }}
                  className="space-y-2"
                >
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={cellUrlDraft}
                      readOnly={selectedCell.locked}
                      onChange={(e) => setCellUrlDraft(e.target.value)}
                      placeholder="Enter website URL or search..."
                      className="flex-1 min-w-0 h-9 px-3 text-xs font-mono bg-[#F3F2EB] dark:bg-[#23241F] border border-[#282828]/35 dark:border-[#44453D] text-[#282828] dark:text-[#F3F2EB] placeholder:text-[#686962] rounded-none focus:outline-none focus:border-[#282828] dark:focus:border-[#BFBEB6]"
                    />
                    <button
                      type="submit"
                      disabled={selectedCell.locked}
                      className="h-9 px-4 bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-xs font-medium rounded-none hover:opacity-90 active:scale-95 disabled:opacity-35 transition-all cursor-pointer"
                    >
                      Go
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={!cellUrlDraft.trim()}
                    onClick={() => cellUrlDraft.trim() && props.onBroadcastUrl(cellUrlDraft.trim())}
                    className="w-full h-8 text-xs font-medium text-[#41423D] dark:text-[#BFBEB6] border border-[#BDBCB4] dark:border-[#35362F] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none hover:border-[#282828]/60 active:scale-[0.99] disabled:opacity-35 transition-all cursor-pointer"
                  >
                    Open URL in All Unlocked Cells
                  </button>
                </form>

                <div className="pt-3 border-t border-[#CFCEC5] dark:border-[#2D2E29]">
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-2">
                    Cell Zoom
                  </div>
                  <div className="inline-flex w-full p-1 rounded-none border border-[#282828]/60 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F]">
                    {CELL_ZOOM_OPTIONS.map((z) => {
                      const active = Math.abs(selectedCell.zoom - z) < 0.01;
                      return (
                        <button
                          key={z}
                          type="button"
                          onClick={() => props.onChangeCellZoom(selectedCell.id, z)}
                          className={`flex-1 h-7 inline-flex items-center justify-center gap-1 text-xs font-mono tabular-nums rounded-none transition-all duration-150 cursor-pointer ${
                            active
                              ? 'bg-[#F7F6F0] dark:bg-[#1E1F1A] text-[#282828] dark:text-[#F3F2EB] border-[1.5px] border-[#282828] dark:border-[#F3F2EB] font-semibold'
                              : 'text-[#575952] dark:text-[#A8A89F] hover:text-[#282828] dark:hover:text-[#F3F2EB]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3" />}
                          <span>{Math.round(z * 100)}%</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#CFCEC5] dark:border-[#2D2E29] grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => props.onReloadCell(selectedCell.id)}
                    disabled={!selectedCell.url}
                    className="h-9 px-2 inline-flex items-center justify-center gap-1.5 border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none text-xs font-medium hover:border-[#282828] active:scale-95 disabled:opacity-35 transition-all cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Reload</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onToggleExpandCell(selectedCell.id)}
                    className="h-9 px-2 inline-flex items-center justify-center gap-1.5 border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none text-xs font-medium hover:border-[#282828] active:scale-95 transition-all cursor-pointer"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Expand</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => props.onToggleCellLock(selectedCell.id)}
                    className={`h-9 px-2 inline-flex items-center justify-center gap-1.5 border rounded-none text-xs font-medium active:scale-95 transition-all cursor-pointer ${
                      selectedCell.locked
                        ? 'bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] border-[#282828] dark:border-[#F3F2EB]'
                        : 'bg-[#F3F2EB] dark:bg-[#23241F] border-[#282828]/35 dark:border-[#44453D] hover:border-[#282828]'
                    }`}
                  >
                    {selectedCell.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                    <span>{selectedCell.locked ? 'Locked' : 'Lock'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#CFCEC5] dark:border-[#2D2E29]">
                  <button type="button" onClick={() => props.onDuplicatePane(selectedCell.id)}
                    disabled={workspace.cells.length >= MAX_PANES} className="pg-workspace-button">
                    <CopyPlus size={14} />Duplicate cell
                  </button>
                  <button type="button" onClick={props.onReopenPane}
                    disabled={!lastClosed || workspace.cells.length >= MAX_PANES} className="pg-workspace-button"
                    title={lastClosed ? `Reopen ${lastClosed.title || lastClosed.label}` : 'No recently closed cells'}>
                    <History size={14} />Reopen closed
                  </button>
                </div>
                {lastClosed && <p className="text-[11px] text-[#686962] dark:text-[#A1A098] truncate">Last closed: {lastClosed.title || lastClosed.label} · {workspace.recentlyClosed?.length} recoverable</p>}

                {workspace.cells.length > 1 && (
                  <button
                    type="button"
                    onClick={() => props.onRemoveCell(selectedCell.id)}
                    className="w-full h-9 text-xs font-medium text-[#41423D] dark:text-[#CFCEC5] border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none hover:border-[#282828] active:scale-[0.99] transition-all cursor-pointer"
                  >
                    Remove Cell {selectedCellIndex + 1}
                  </button>
                )}
              </div>
            )}

            {/* 3. SAVED BOOKMARKS */}
            {activeSection === 'bookmarks' && (
              <div key="sec-bookmarks" className="space-y-3 animate-pg-panel">
                <div className="flex items-center gap-2">
                  {selectedCell?.url && !isSelectedBookmarked && (
                    <button
                      type="button"
                      onClick={() => props.onSaveCellBookmark(selectedCell)}
                      className="flex-1 h-9 px-3 inline-flex items-center justify-center gap-1.5 bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-xs font-medium rounded-none hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Save Cell {selectedCellIndex + 1}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAddBookmark((v) => !v)}
                    className={`h-9 px-3 inline-flex items-center justify-center gap-1.5 border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] text-xs font-medium rounded-none hover:border-[#282828] active:scale-95 transition-all cursor-pointer ${
                      selectedCell?.url && !isSelectedBookmarked ? '' : 'w-full'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showAddBookmark ? 'Cancel' : 'Add Link'}</span>
                  </button>
                </div>

                {showAddBookmark && (
                  <form
                    onSubmit={handleSaveNewBookmark}
                    className="p-3 space-y-2 rounded-none border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] animate-pg-panel"
                  >
                    <input
                      type="text"
                      value={newBmTitle}
                      onChange={(e) => setNewBmTitle(e.target.value)}
                      placeholder="Label (optional)"
                      className="w-full h-8 px-2.5 text-xs bg-[#F7F6F0] dark:bg-[#1E1F1A] border border-[#BDBCB4] dark:border-[#35362F] rounded-none focus:outline-none focus:border-[#282828]"
                    />
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newBmUrl}
                        onChange={(e) => setNewBmUrl(e.target.value)}
                        placeholder="https://example.com"
                        className="flex-1 min-w-0 h-8 px-2.5 text-xs font-mono bg-[#F7F6F0] dark:bg-[#1E1F1A] border border-[#BDBCB4] dark:border-[#35362F] rounded-none focus:outline-none focus:border-[#282828]"
                      />
                      <button
                        type="submit"
                        className="h-8 px-3 bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] text-xs font-medium rounded-none hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-1.5">
                  {workspace.bookmarks.map((bm) => (
                    <div
                      key={bm.id}
                      className="flex items-center justify-between gap-1.5 px-3 py-2 rounded-none border border-[#CFCEC5] dark:border-[#35362F] bg-[#F3F2EB] dark:bg-[#23241F] hover:border-[#282828]/60 transition-all duration-150"
                    >
                      <button
                        type="button"
                        onClick={() => props.onLoadBookmarkToActive(bm)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                        title={bm.url}
                      >
                        <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB] truncate">
                          {bm.title}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onOpenBookmarkInNewCell(bm)}
                        className="p-1.5 text-[#686962] hover:text-[#282828] dark:hover:text-[#F3F2EB] rounded-none hover:bg-[#E0DFD7] dark:hover:bg-[#2D2E29] active:scale-90 transition-all cursor-pointer"
                        title="Open in new cell"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onRemoveBookmark(bm.id)}
                        className="p-1.5 text-[#62635D] hover:text-[#282828] dark:hover:text-[#F3F2EB] rounded-none hover:bg-[#E0DFD7] dark:hover:bg-[#2D2E29] active:scale-90 transition-all cursor-pointer"
                        title="Remove bookmark"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeSection === 'workspaces' && (
              <div key="sec-workspaces" className="space-y-4 animate-pg-panel">
                <section>
                  <div className="pg-workspace-heading"><span>01 / SAVE CURRENT GRID</span><span>[{String(workspace.cells.length).padStart(2, '0')}]</span></div>
                  <p className="text-[11px] leading-relaxed text-[#686962] dark:text-[#A1A098] mb-2">Save current URLs, pane sizes, zoom and locks on this device. Cookies, login sessions and page contents are not saved.</p>
                  <form className="flex gap-1.5" onSubmit={e => {
                    e.preventDefault();
                    if (!canSaveWorkspace) return;
                    props.onSaveWorkspace(workspaceName);
                    setWorkspaceName('');
                  }}>
                    <input aria-label="Workspace name" value={workspaceName} onChange={e => setWorkspaceName(e.target.value)}
                      maxLength={60} placeholder="e.g. Research, Development" className="pg-workspace-input" />
                    <button type="submit" disabled={!canSaveWorkspace} className="pg-workspace-button pg-workspace-primary"><Save size={14}/> Save</button>
                  </form>
                  {nameExists && <p role="status" className="text-[11px] mt-1 text-[#B33933]">A workspace with that name already exists.</p>}
                  {savedWorkspaces.length >= MAX_SAVED_WORKSPACES && <p className="text-[11px] mt-1">20 saved workspaces maximum. Delete one to save another.</p>}
                  {props.storageFailed && <p role="alert" className="text-[11px] mt-1 text-[#B33933]">Local storage is full or unavailable; changes may not survive reload.</p>}
                </section>
                {workspace.previousWorkspace && (
                  <button type="button" onClick={() => props.onLoadWorkspace(workspace.previousWorkspace!)}
                    className="pg-workspace-button w-full"><History size={14}/> Undo last workspace switch</button>
                )}
                <section>
                  <div className="pg-workspace-heading"><span>02 / SAVED WORKSPACES</span><span>[{String(savedWorkspaces.length).padStart(2, '0')}]</span></div>
                  {!savedWorkspaces.length && <div className="pg-workspace-empty">No saved workspaces yet.</div>}
                  <div className="space-y-2">
                    {savedWorkspaces.map(item => (
                      <div className="pg-workspace-row" key={item.id}>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold truncate" title={item.name}>{item.name}</div>
                          <div className="text-[10px] font-mono text-[#686962] dark:text-[#A1A098]">[{item.geometry.rows} × {item.geometry.cols}] · {item.cells.length} PANE{item.cells.length !== 1 ? 'S' : ''}</div>
                        </div>
                        <button type="button" className="pg-workspace-button" onClick={() => props.onLoadWorkspace(item)}
                          aria-label={`Open workspace ${item.name}`}><FolderOpen size={14}/> Open</button>
                        <button type="button" className="pg-workspace-button" onClick={() => props.onDeleteWorkspace(item)}
                          aria-label={`Delete workspace ${item.name}`}><Trash2 size={14}/></button>
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            )}

            {/* 4. APPEARANCE */}
            {activeSection === 'appearance' && (
              <div key="sec-appearance" className="space-y-5 animate-pg-panel">
                {/* Theme Segmented Pill */}
                <div>
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-2">
                    Theme
                  </div>
                  <div className="inline-flex p-1 rounded-none border-[1.5px] border-[#282828]/75 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F]">
                    {THEME_OPTIONS.map((opt) => {
                      const active = props.themePreference === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => props.onChangeThemePreference(opt.key)}
                          className={`h-7 px-3.5 inline-flex items-center gap-1.5 text-xs rounded-none transition-all duration-150 cursor-pointer ${
                            active
                              ? 'bg-[#F7F6F0] dark:bg-[#1E1F1A] text-[#282828] dark:text-[#F3F2EB] border-[1.5px] border-[#282828] dark:border-[#F3F2EB] font-semibold shadow-2xs'
                              : 'border-[1.5px] border-transparent text-[#575952] dark:text-[#A8A89F] hover:text-[#282828] dark:hover:text-[#F3F2EB]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3 stroke-[2.5]" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Grid Density / Gap Slider */}
                <div>
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-2">
                    Grid Spacing
                  </div>
                  <div className="px-1">
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={1}
                      aria-label="Grid Spacing"
                      value={currentGapIndex}
                      onChange={(e) => {
                        const stop = GAP_STOPS[Number(e.target.value)] || GAP_STOPS[0];
                        props.onChangeLayout({ gridGapPx: stop.value });
                      }}
                      className="w-full accent-[#282828] dark:accent-[#F3F2EB] cursor-pointer"
                    />
                    <div className="flex items-center justify-between mt-1 text-[11px] font-medium">
                      {GAP_STOPS.map((stop, idx) => (
                        <button
                          key={stop.value}
                          type="button"
                          onClick={() => props.onChangeLayout({ gridGapPx: stop.value })}
                          className={`cursor-pointer transition-colors ${
                            idx === currentGapIndex
                              ? 'text-[#282828] dark:text-[#F3F2EB] font-semibold'
                              : 'text-[#686962] dark:text-[#A1A098]'
                          }`}
                        >
                          {stop.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Editorial Switches */}
                <div className="pt-3 border-t border-[#CFCEC5] dark:border-[#2D2E29] divide-y divide-[#CFCEC5] dark:divide-[#2D2E29]">
                  <div className="py-2.5 first:pt-0 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB]">
                        Reduce motion
                      </div>
                      <div className="text-[11px] text-[#686962] dark:text-[#A1A098]">
                        Simpler animations for better performance.
                      </div>
                    </div>
                    <EditorialSwitch
                      checked={Boolean(workspace.layout.reduceMotion)}
                      onChange={() =>
                        props.onChangeLayout({ reduceMotion: !workspace.layout.reduceMotion })
                      }
                      label="Reduce motion"
                    />
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB]">
                        High contrast dividers
                      </div>
                      <div className="text-[11px] text-[#686962] dark:text-[#A1A098]">
                        Makes cell borders and edges more distinct.
                      </div>
                    </div>
                    <EditorialSwitch
                      checked={Boolean(workspace.layout.highContrastDividers)}
                      onChange={() =>
                        props.onChangeLayout({
                          highContrastDividers: !workspace.layout.highContrastDividers,
                        })
                      }
                      label="High contrast dividers"
                    />
                  </div>

                  <div className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB]">
                        Show cell header bars
                      </div>
                      <div className="text-[11px] text-[#686962] dark:text-[#A1A098]">
                        Display address bar and controls inside each cell.
                      </div>
                    </div>
                    <EditorialSwitch
                      checked={Boolean(workspace.layout.showCellHeaders)}
                      onChange={() =>
                        props.onChangeLayout({ showCellHeaders: !workspace.layout.showCellHeaders })
                      }
                      label="Show cell header bars"
                    />
                  </div>

                  <div className="py-2.5 last:pb-0 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-medium text-[#282828] dark:text-[#F3F2EB]">
                        Auto-hide resize orbs
                      </div>
                      <div className="text-[11px] text-[#686962] dark:text-[#A1A098]">
                        Reveal center and divider handles only on hover.
                      </div>
                    </div>
                    <EditorialSwitch
                      checked={Boolean(workspace.layout.autoHideOrbs)}
                      onChange={() =>
                        props.onChangeLayout({ autoHideOrbs: !workspace.layout.autoHideOrbs })
                      }
                      label="Auto-hide resize orbs"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* 5. BROWSER */}
            {activeSection === 'browser' && (
              <div key="sec-browser" className="space-y-5 animate-pg-panel">
                <div>
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-2">
                    Default Search Engine
                  </div>
                  <div className="inline-flex w-full p-1 rounded-none border-[1.5px] border-[#282828]/75 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F]">
                    {SEARCH_ENGINES.map((engine) => {
                      const active = currentSearchEngine === engine.key;
                      return (
                        <button
                          key={engine.key}
                          type="button"
                          onClick={() => props.onChangeLayout({ searchEngine: engine.key })}
                          className={`flex-1 h-7 inline-flex items-center justify-center gap-1 text-xs rounded-none transition-all duration-150 cursor-pointer ${
                            active
                              ? 'bg-[#F7F6F0] dark:bg-[#1E1F1A] text-[#282828] dark:text-[#F3F2EB] border-[1.5px] border-[#282828] dark:border-[#F3F2EB] font-semibold'
                              : 'border-[1.5px] border-transparent text-[#575952] dark:text-[#A8A89F] hover:text-[#282828] dark:hover:text-[#F3F2EB]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3 stroke-[2.5]" />}
                          <span>{engine.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-2">
                    Default New Cell Zoom
                  </div>
                  <div className="px-1">
                    <input
                      type="range"
                      min={0}
                      max={DEFAULT_ZOOM_STOPS.length - 1}
                      step={1}
                      aria-label="Default New Cell Zoom"
                      value={currentDefaultZoomIndex}
                      onChange={(e) => {
                        const val = DEFAULT_ZOOM_STOPS[Number(e.target.value)] ?? 0.9;
                        props.onChangeLayout({ defaultZoom: val });
                      }}
                      className="w-full accent-[#282828] dark:accent-[#F3F2EB] cursor-pointer"
                    />
                    <div className="flex items-center justify-between mt-1 text-[11px] font-mono tabular-nums">
                      {DEFAULT_ZOOM_STOPS.map((z, idx) => (
                        <button
                          key={z}
                          type="button"
                          onClick={() => props.onChangeLayout({ defaultZoom: z })}
                          className={`cursor-pointer transition-colors ${
                            idx === currentDefaultZoomIndex
                              ? 'text-[#282828] dark:text-[#F3F2EB] font-semibold'
                              : 'text-[#686962] dark:text-[#A1A098]'
                          }`}
                        >
                          {Math.round(z * 100)}%
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#282828] dark:text-[#F3F2EB] mb-1">
                    Auto-Refresh Cells
                  </div>
                  <div className="text-[11px] text-[#686962] dark:text-[#A1A098] mb-2">
                    Periodically reload unlocked cells in the background.
                  </div>
                  <div className="inline-flex w-full p-1 rounded-none border-[1.5px] border-[#282828]/75 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F]">
                    {AUTO_RELOAD_OPTIONS.map((opt) => {
                      const active = currentAutoReload === opt.seconds;
                      return (
                        <button
                          key={opt.seconds}
                          type="button"
                          onClick={() => props.onChangeLayout({ autoReloadSeconds: opt.seconds })}
                          className={`flex-1 h-7 inline-flex items-center justify-center gap-1 text-xs font-mono tabular-nums rounded-none transition-all duration-150 cursor-pointer ${
                            active
                              ? 'bg-[#F7F6F0] dark:bg-[#1E1F1A] text-[#282828] dark:text-[#F3F2EB] border-[1.5px] border-[#282828] dark:border-[#F3F2EB] font-semibold'
                              : 'border-[1.5px] border-transparent text-[#575952] dark:text-[#A8A89F] hover:text-[#282828] dark:hover:text-[#F3F2EB]'
                          }`}
                        >
                          {active && <Check className="w-3 h-3 stroke-[2.5]" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#CFCEC5] dark:border-[#2D2E29] grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={props.onToggleFullscreen}
                    className="h-9 px-3 inline-flex items-center justify-center gap-1.5 border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none text-xs font-medium hover:border-[#282828] active:scale-95 transition-all cursor-pointer"
                  >
                    {props.isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                    <span>{props.isFullscreen ? 'Exit Full' : 'Full Screen'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={props.onReloadAll}
                    className="h-9 px-3 inline-flex items-center justify-center gap-1.5 border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none text-xs font-medium hover:border-[#282828] active:scale-95 transition-all cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Reload All</span>
                  </button>
                </div>

                <div className="pt-2">
                  {!confirmReset ? (
                    <button
                      type="button"
                      onClick={() => setConfirmReset(true)}
                      className="w-full h-9 text-xs font-medium text-[#4B4C46] dark:text-[#BFBEB6] border border-[#282828]/35 dark:border-[#44453D] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none hover:border-[#282828] active:scale-[0.99] transition-all cursor-pointer"
                    >
                      Reset Default Workspace
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 animate-pg-panel">
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="flex-1 h-9 text-xs font-medium border border-[#BDBCB4] dark:border-[#35362F] bg-[#F3F2EB] dark:bg-[#23241F] rounded-none active:scale-95 transition-all cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          props.onResetWorkspace();
                          setConfirmReset(false);
                        }}
                        className="flex-1 h-9 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[#282828] dark:bg-[#F3F2EB] text-[#F7F6F0] dark:text-[#1A1B17] rounded-none hover:opacity-90 active:scale-95 transition-all cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Confirm Reset</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Live Interactive Workspace Preview */}
          <div className="hidden md:flex w-[240px] shrink-0 border-l border-[#CFCEC5] dark:border-[#2D2E29] bg-[#F3F2EB]/65 dark:bg-[#151611] p-4 flex-col justify-between gap-3">
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="text-[11px] font-medium text-[#686962] dark:text-[#A1A098] mb-2">
                Live Grid Preview
              </div>

              <div className="flex-1 min-h-[210px] rounded-none border-[1.5px] border-[#282828]/80 dark:border-[#44453D] bg-[#F7F6F0] dark:bg-[#20211D] p-2 flex flex-col">
                <div
                  className="flex-1 min-h-0 grid rounded-none overflow-hidden"
                  style={{
                    gap: `${currentGapPx}px`,
                    backgroundColor: workspace.layout.highContrastDividers ? '#282828' : '#BDBCB4',
                    gridTemplateColumns: colWeights.map((w) => `minmax(0, ${w}fr)`).join(' '),
                    gridAutoRows: 'minmax(0, 1fr)',
                  }}
                >
                  {workspace.cells.map((c, idx) => {
                    const active = c.id === selectedCell?.id;
                    const cSpan = Math.min(workspace.layout.cols, c.colSpan || 1);
                    const canPreviewDrag = workspace.cells.length > 1;
                    const isOver = previewOverId === c.id && previewDragId !== c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        draggable={canPreviewDrag}
                        onDragStart={() => setPreviewDragId(c.id)}
                        onDragOver={(e) => {
                          if (!canPreviewDrag || !previewDragId || previewDragId === c.id) return;
                          e.preventDefault();
                          setPreviewOverId(c.id);
                        }}
                        onDragLeave={() => {
                          if (previewOverId === c.id) setPreviewOverId(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (previewDragId && previewDragId !== c.id) {
                            props.onSwapCells(previewDragId, c.id);
                          }
                          setPreviewDragId(null);
                          setPreviewOverId(null);
                        }}
                        onDragEnd={() => {
                          setPreviewDragId(null);
                          setPreviewOverId(null);
                        }}
                        onClick={() => {
                          onSelectCell(c.id);
                          if (activeSection !== 'cell') onSelectSection('cell');
                        }}
                        style={{
                          gridColumn: cSpan > 1 ? `span ${cSpan} / span ${cSpan}` : 'auto',
                        }}
                        title={`Cell ${idx + 1} · ${c.title || 'Empty'}${canPreviewDrag ? ' (drag to swap)' : ''}`}
                        className={`relative flex flex-col text-left p-1.5 transition-all duration-150 cursor-pointer overflow-hidden ${
                          isOver
                            ? 'bg-[#E0DFD7] dark:bg-[#35362F] ring-2 ring-inset ring-[#282828] dark:ring-[#F3F2EB]'
                            : active
                              ? 'bg-[#EEEEE6] dark:bg-[#2A2B25] ring-1 ring-inset ring-[#282828] dark:ring-[#F3F2EB]'
                              : 'bg-[#F7F6F0] dark:bg-[#20211D] hover:bg-[#F3F2EB] dark:hover:bg-[#292A23]'
                        } ${previewDragId === c.id ? 'opacity-50' : ''}`}
                      >
                        {workspace.layout.showCellHeaders && (
                          <div className="h-1.5 w-full rounded-none bg-[#BDBCB4] dark:bg-[#35362F] mb-1 shrink-0" />
                        )}
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-display text-[10px] font-semibold tabular-nums text-[#282828] dark:text-[#F3F2EB]">
                            {idx + 1}
                          </span>
                          {c.locked && <Lock className="w-2.5 h-2.5 text-[#686962]" />}
                        </div>
                        <span className="mt-auto text-[9px] text-[#686962] dark:text-[#A1A098] truncate w-full">
                          {c.title || 'Empty'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-none border-[1.5px] border-[#282828]/75 dark:border-[#575952] bg-[#F7F6F0] dark:bg-[#23241F] text-[11px] font-medium text-[#282828] dark:text-[#F3F2EB] transition-transform duration-200 ${
                  props.justSaved ? 'scale-[1.03]' : 'scale-100'
                }`}
              >
                <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.25]" />
                <span>Saved to this device</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
