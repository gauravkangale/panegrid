export type BrowseMode = 'direct' | 'proxy';
export type SearchEngine = 'google' | 'duckduckgo' | 'bing';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface CellItem {
  id: string;
  label: string;
  url: string;
  title: string;
  history: string[];
  historyIndex: number;
  mode: BrowseMode;
  zoom: number;
  locked: boolean;
  refreshKey: number;
  colSpan?: number;
  rowSpan?: number;
}

export interface GridLayoutConfig {
  rows: number;
  cols: number;
  fitViewport: boolean;
  showCellHeaders?: boolean;
  autoHideOrbs?: boolean;
  enableDragSwap?: boolean;
  gridGapPx?: number;
  highContrastDividers?: boolean;
  reduceMotion?: boolean;
  defaultZoom?: number;
  autoReloadSeconds?: number;
  searchEngine?: SearchEngine;
  colWeights?: number[];
  rowWeights?: number[];
}

export interface BookmarkItem {
  id: string;
  title: string;
  url: string;
  preferredMode: BrowseMode;
}

export type LayoutGeometry = Pick<GridLayoutConfig, 'rows' | 'cols' | 'colWeights' | 'rowWeights' | 'fitViewport'>;

export interface SavedWorkspace {
  id: string;
  name: string;
  savedAt: number;
  geometry: LayoutGeometry;
  cells: CellItem[];
  archivedCells?: CellItem[];
}

export interface WorkspaceState {
  layout: GridLayoutConfig;
  cells: CellItem[];
  archivedCells?: CellItem[];
  bookmarks: BookmarkItem[];
  savedWorkspaces?: SavedWorkspace[];
  previousWorkspace?: SavedWorkspace;
  recentlyClosed?: CellItem[];
}
