import type { CellItem, SavedWorkspace, WorkspaceState } from '../types';

/** Refresh loaded panes without modifying URLs, layout, bookmarks or history. */
export function reloadAllPanes(workspace: WorkspaceState): WorkspaceState {
  return {
    ...workspace,
    cells: workspace.cells.map((cell) =>
      cell.url ? { ...cell, refreshKey: cell.refreshKey + 1 } : cell,
    ),
  };
}

function paneHome(cell: CellItem): CellItem {
  if (!cell.url) return cell;
  const history = cell.history.slice(0, Math.max(0, cell.historyIndex + 1));
  if (history.at(-1) !== cell.url) history.push(cell.url);
  history.push('');
  return {
    ...cell, url: '', title: 'Empty', mode: 'direct', history,
    historyIndex: history.length - 1, refreshKey: cell.refreshKey + 1,
  };
}

/** Return one unlocked pane home without disturbing the rest of the workspace. */
export function returnPaneHome(workspace: WorkspaceState, cellId: string): WorkspaceState {
  const cell = workspace.cells.find(item => item.id === cellId);
  if (!cell || cell.locked || !cell.url) return workspace;
  return { ...workspace, cells: workspace.cells.map(item => item.id === cellId ? paneHome(item) : item) };
}

/** Return visible panes to PaneGrid's empty homepage; Back restores their prior URL. */
export function returnAllPanesHome(workspace: WorkspaceState): WorkspaceState {
  return { ...workspace, cells: workspace.cells.map(paneHome) };
}

export const MAX_PANES = 16;
export const MAX_SAVED_WORKSPACES = 20;
const MAX_RECENTLY_CLOSED = 10;

/** Reflow only the visible grid when a pane is added or removed. */
export function withBalancedCells(workspace: WorkspaceState, cells: CellItem[]): WorkspaceState {
  const count = cells.length;
  if (count < 1 || count > MAX_PANES) return workspace;
  const cols = count === 1 ? 1 : count <= 4 ? 2 : count <= 9 ? 3 : 4;
  const rows = Math.ceil(count / cols);
  const remaining = rows * cols - count;
  return {
    ...workspace,
    layout: { ...workspace.layout, rows, cols,
      colWeights: Array(cols).fill(1), rowWeights: Array(rows).fill(1) },
    cells: cells.map((cell, index) => ({
      ...cell, rowSpan: 1, colSpan: index === count - 1 ? 1 + remaining : 1,
    })),
  };
}

function copyCell(cell: CellItem): CellItem {
  return { ...cell, history: [...cell.history] };
}

/** Duplicate the chosen pane, with independent history and an unlocked copy. */
export function duplicatePane(workspace: WorkspaceState, sourceId: string, newId: string): WorkspaceState {
  if (workspace.cells.length >= MAX_PANES || workspace.cells.some(cell => cell.id === newId)) return workspace;
  const source = workspace.cells.find(cell => cell.id === sourceId);
  if (!source) return workspace;
  const duplicate = { ...copyCell(source), id: newId, label: `Cell ${workspace.cells.length + 1}`, locked: false, refreshKey: 0 };
  return withBalancedCells(workspace, [...workspace.cells, duplicate]);
}

/** Close a pane but retain its history for explicit recovery. */
export function closePane(workspace: WorkspaceState, id: string): WorkspaceState {
  if (workspace.cells.length <= 1) return workspace;
  const cell = workspace.cells.find(item => item.id === id);
  if (!cell) return workspace;
  return withBalancedCells({
    ...workspace,
    recentlyClosed: [copyCell(cell), ...(workspace.recentlyClosed || [])].slice(0, MAX_RECENTLY_CLOSED),
  }, workspace.cells.filter(item => item.id !== id));
}

export function reopenClosedPane(workspace: WorkspaceState, newId: string): WorkspaceState {
  const [closed, ...remaining] = workspace.recentlyClosed || [];
  if (!closed || workspace.cells.length >= MAX_PANES || workspace.cells.some(cell => cell.id === newId)) return workspace;
  return withBalancedCells({ ...workspace, recentlyClosed: remaining },
    [...workspace.cells, { ...copyCell(closed), id: newId, refreshKey: 0 }]);
}

/** Named layouts save current URLs and dimensions—not form data, cookies or prior browsing history. */
export function captureWorkspace(workspace: WorkspaceState, name: string, id: string, savedAt = Date.now(), fullHistory = false): SavedWorkspace {
  const { rows, cols, colWeights, rowWeights, fitViewport } = workspace.layout;
  return {
    id, name, savedAt,
    geometry: { rows, cols, colWeights: colWeights?.slice(), rowWeights: rowWeights?.slice(), fitViewport },
    cells: workspace.cells.map(cell => fullHistory ? copyCell(cell) : {
      ...cell, history: cell.url ? [cell.url] : [], historyIndex: cell.url ? 0 : -1, refreshKey: 0,
    }),
    ...(fullHistory ? { archivedCells: (workspace.archivedCells || []).map(copyCell) } : {}),
  };
}

export function saveNamedWorkspace(workspace: WorkspaceState, name: string, id: string): WorkspaceState {
  const clean = name.trim().slice(0, 60);
  const saved = workspace.savedWorkspaces || [];
  if (!clean || saved.length >= MAX_SAVED_WORKSPACES ||
      saved.some(item => item.name.toLowerCase() === clean.toLowerCase())) return workspace;
  return { ...workspace, savedWorkspaces: [captureWorkspace(workspace, clean, id), ...saved] };
}

/** Restore a layout while keeping global bookmarks/preferences and retaining one undo snapshot. */
export function restoreWorkspace(workspace: WorkspaceState, snapshot: SavedWorkspace, newId: () => string): WorkspaceState {
  if (snapshot.cells.length < 1 || snapshot.cells.length > MAX_PANES) return workspace;
  return {
    ...workspace,
    previousWorkspace: captureWorkspace(workspace, 'Previous workspace', 'previous', Date.now(), true),
    layout: { ...workspace.layout, ...snapshot.geometry,
      colWeights: snapshot.geometry.colWeights?.slice(), rowWeights: snapshot.geometry.rowWeights?.slice() },
    cells: snapshot.cells.map(cell => ({ ...copyCell(cell), id: newId(), refreshKey: 0 })),
    archivedCells: (snapshot.archivedCells || []).map(cell => ({ ...copyCell(cell), id: newId(), refreshKey: 0 })),
  };
}
