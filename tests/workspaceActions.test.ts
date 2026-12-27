import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInitialWorkspaceState } from '../src/data/presets';
import { reloadAllPanes, returnAllPanesHome } from '../src/data/workspaceActions';

const sample = () => {
  const state = createInitialWorkspaceState();
  state.layout.cols = 2;
  state.layout.colWeights = [1.5,0.5];
  state.cells[0] = { ...state.cells[0], url: 'https://example.com/', title: 'Example', history: ['https://example.org/', 'https://example.com/'], historyIndex: 1, refreshKey: 3 };
  state.cells[1] = { ...state.cells[1], url: 'https://www.google.com/?igu=1', title: 'Google', history: ['https://www.google.com/?igu=1'], historyIndex: 0, locked: true };
  return state;
};

test('Reload All keeps every URL, history, bookmark and grid position', () => {
  const original = sample(), next = reloadAllPanes(original);
  assert.equal(next.layout, original.layout);
  assert.equal(next.bookmarks, original.bookmarks);
  for (const [i, cell] of next.cells.entries()) {
    assert.deepEqual({...cell, refreshKey:original.cells[i].refreshKey}, original.cells[i]);
    assert.equal(cell.refreshKey, original.cells[i].refreshKey + (cell.url ? 1 : 0));
  }
});

test('All Home preserves pane count, layout, locks, bookmarks and previous URL history', () => {
  const original = sample(), next = returnAllPanesHome(original);
  assert.equal(next.layout, original.layout);
  assert.equal(next.bookmarks, original.bookmarks);
  assert.equal(next.cells.length, original.cells.length);
  assert.ok(next.cells.every(c => c.url === ''));
  for (const index of [0,1]) {
    const cell = next.cells[index];
    assert.equal(cell.id, original.cells[index].id);
    assert.equal(cell.locked, original.cells[index].locked);
    assert.equal(cell.history.at(-2), original.cells[index].url);
    assert.equal(cell.history.at(-1), '');
    assert.equal(cell.historyIndex, cell.history.length-1);
  }
  assert.equal(next.cells[2], original.cells[2]);
  assert.equal(original.cells[0].url, 'https://example.com/');
  assert.deepEqual(returnAllPanesHome(next), next);
});

import { duplicatePane, closePane, reopenClosedPane, saveNamedWorkspace, restoreWorkspace, MAX_PANES } from '../src/data/workspaceActions';

test('duplicate cell preserves URL and independent history, unlocks only the copy', () => {
  const original = sample();
  const source = original.cells[1];
  const next = duplicatePane(original, source.id, 'duplicate-id');
  const copy = next.cells.at(-1)!;
  assert.equal(next.cells.length, original.cells.length + 1);
  assert.equal(copy.url, source.url);
  assert.deepEqual(copy.history, source.history);
  assert.notEqual(copy.history, source.history);
  assert.equal(copy.locked, false);
  assert.equal(source.locked, true);
  assert.equal(next.bookmarks, original.bookmarks);
  assert.equal(duplicatePane(next, source.id, 'duplicate-id'), next);
});

test('close and reopen recovers the same URL, zoom, history and lock', () => {
  const original = sample(), chosen = original.cells[1];
  const closed = closePane(original, chosen.id);
  assert.equal(closed.cells.length, 3);
  assert.equal(closed.recentlyClosed?.[0].id, chosen.id);
  const reopened = reopenClosedPane(closed, 'reopened-id');
  assert.equal(reopened.cells.length, 4);
  assert.deepEqual(reopened.cells.at(-1), { ...chosen, id:'reopened-id', refreshKey:0, colSpan:1, rowSpan:1 });
  assert.deepEqual(reopened.recentlyClosed, []);
  assert.equal(reopenClosedPane(reopened, 'nothing'), reopened);
});

test('duplicate and recovery respect the 16-pane maximum and cannot close last pane', () => {
  const original = sample();
  const full = { ...original, cells: Array.from({length: MAX_PANES}, (_, i) => ({...original.cells[0], id:String(i)})), recentlyClosed:[original.cells[1]] };
  assert.equal(duplicatePane(full, '0', 'new'), full);
  assert.equal(reopenClosedPane(full, 'new'), full);
  const only = {...original,cells:[original.cells[0]]};
  assert.equal(closePane(only, only.cells[0].id), only);
});

test('save named snapshots trims name, stores independent geometry and current URL only', () => {
  const original = sample();
  const saved = saveNamedWorkspace(original, '  Research  ', 'research-id');
  const snapshot = saved.savedWorkspaces![0];
  assert.equal(snapshot.name, 'Research');
  assert.deepEqual(snapshot.geometry.colWeights, original.layout.colWeights);
  assert.notEqual(snapshot.geometry.colWeights, original.layout.colWeights);
  assert.deepEqual(snapshot.cells[0].history, [original.cells[0].url]);
  assert.equal(snapshot.cells[0].historyIndex, 0);
  assert.equal(saveNamedWorkspace(saved, 'research', 'other'), saved);
  assert.equal(saveNamedWorkspace(saved, ' ', 'other'), saved);
  assert.equal(saved.cells, original.cells);
});

test('restoring saved workspace preserves bookmarks/preferences and supports undo with full history', () => {
  const original = sample();
  const saved = saveNamedWorkspace(original, 'Research', 'r');
  const changed = {...saved, layout: {...saved.layout, searchEngine:'bing' as const, cols:1, rows:1}, cells:[{...saved.cells[0], url:'https://example.net/', history:['https://example.org/','https://example.net/'],historyIndex:1}]};
  let id = 0;
  const ids = () => 'new-' + ++id;
  const restored = restoreWorkspace(changed, saved.savedWorkspaces![0], ids);
  assert.equal(restored.cells.length, 4);
  assert.equal(restored.cells[0].url, original.cells[0].url);
  assert.equal(restored.layout.cols, 2);
  assert.equal(restored.layout.searchEngine, 'bing');
  assert.equal(restored.bookmarks, changed.bookmarks);
  assert.equal(restored.savedWorkspaces, changed.savedWorkspaces);
  assert.equal(new Set(restored.cells.map(c=>c.id)).size,4);
  const undone = restoreWorkspace(restored, restored.previousWorkspace!, ids);
  assert.equal(undone.cells.length,1);
  assert.deepEqual(undone.cells[0].history, changed.cells[0].history);
  assert.equal(undone.cells[0].url,changed.cells[0].url);
  assert.equal(undone.layout.cols,1);
});

import { returnPaneHome } from '../src/data/workspaceActions';

test('number home action only clears the chosen pane, preserving history and grid', () => {
  const original = sample();
  const next = returnPaneHome(original, original.cells[0].id);
  assert.equal(next.cells[0].url, '');
  assert.equal(next.cells[0].history.at(-2), original.cells[0].url);
  assert.equal(next.cells[0].history.at(-1), '');
  assert.equal(next.layout, original.layout);
  assert.equal(next.bookmarks, original.bookmarks);
  assert.equal(next.cells[1], original.cells[1]);
  assert.equal(next.cells[2], original.cells[2]);
  assert.equal(returnPaneHome(next, next.cells[0].id), next);
  assert.equal(returnPaneHome(original, original.cells[1].id), original);
});
