import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sheetGrid, sheetWidthFor, leaf, split, leaves, splitLeaf, removeLeaf, layoutTree, minWidth,
  neighbor, stageLayout, foldTabs, mostUrgent, setRatioAt, BAR, INSET, GAP, STAGE_EDGE,
} from '../js/layout.js';

const cell = { w: 8, h: 22 };

test('a sheet keeps 80 columns down to its narrowest width, and padding gives way first', () => {
  const w = sheetWidthFor(80, cell);
  assert.equal(sheetGrid(w, 600, cell).cols, 80);
  assert.equal(sheetGrid(w, 600, cell).padX, 12);
  assert.equal(sheetGrid(w - 1, 600, cell).cols, 79);
  assert.equal(sheetGrid(1000, 600, cell).padX, 24);
});

test('rows are whole and 20 points stay free below them', () => {
  const g = sheetGrid(800, 500, cell);
  assert.equal(g.rows, Math.floor((500 - 40) / 22));
  assert.equal(g.padTop + g.rows * 22 + g.padBottom, 500);
});

test('split, remove and list sessions in the tree', () => {
  let t = leaf(1);
  t = splitLeaf(t, 1, 2, 'row');
  t = splitLeaf(t, 2, 3, 'col');
  assert.deepEqual(leaves(t), [1, 2, 3]);
  t = removeLeaf(t, 2);
  assert.deepEqual(leaves(t), [1, 3]);
  assert.equal(removeLeaf(leaf(1), 1), null);
});

test('sheets fill the area with one gap between them', () => {
  const r = { x: 0, y: 0, w: 1000, h: 600 };
  const { sheets, dividers } = layoutTree(split('row', leaf(1), leaf(2)), r);
  assert.equal(sheets[0].w + GAP + sheets[1].w, 1000);
  assert.equal(sheets[1].x, sheets[0].w + GAP);
  assert.equal(dividers.length, 1);
});

test('a divider ratio is kept between 10 and 90 percent', () => {
  const t = setRatioAt(split('row', leaf(1), leaf(2)), [], 2);
  assert.equal(t.ratio, 0.9);
});

test('side-by-side sheets each need their own width; stacked ones share it', () => {
  assert.equal(minWidth(split('row', leaf(1), leaf(2)), 100), 200 + GAP);
  assert.equal(minWidth(split('col', leaf(1), leaf(2)), 100), 100);
});

test('moving focus finds the sheet in that direction', () => {
  const { sheets } = layoutTree(split('row', leaf(1), split('col', leaf(2), leaf(3))), { x: 0, y: 0, w: 1000, h: 600 });
  assert.equal(neighbor(sheets, 1, 'right') !== null, true);
  assert.equal(neighbor(sheets, 2, 'down'), 3);
  assert.equal(neighbor(sheets, 3, 'up'), 2);
  assert.equal(neighbor(sheets, 1, 'left'), null);
});

test('the Stage docks beside one sheet and leaves it 80 columns', () => {
  const L = stageLayout({ W: 1440, H: 900, width: 560, tree: leaf(1), cell });
  assert.equal(L.docked, true);
  assert.equal(L.sheets.x, INSET);
  assert.equal(L.sheets.y, BAR);
  assert.ok(sheetGrid(L.sheets.w, L.sheets.h, cell).cols >= 80);
});

test('the Stage floats when docking would leave a sheet under 80 columns', () => {
  const L = stageLayout({ W: 1440, H: 900, width: 560, tree: split('row', leaf(1), leaf(2)), cell });
  assert.equal(L.docked, false);
});

test('the column rule can be turned off', () => {
  const L = stageLayout({ W: 1440, H: 900, width: 560, minCols: 0, tree: split('row', leaf(1), leaf(2)), cell });
  assert.equal(L.docked, true);
});

test('the Stage docks on the left when asked', () => {
  const L = stageLayout({ W: 1440, H: 900, width: 560, side: 'left', tree: leaf(1), cell });
  assert.equal(L.column.x, STAGE_EDGE);
  assert.ok(L.sheets.x > L.column.x + L.width);
});

test('tabs fold from the right and never fold a kept tab', () => {
  const widths = [100, 100, 100, 100, 100];
  assert.deepEqual(foldTabs(widths, 1000, new Set()), []);
  const folded = foldTabs(widths, 400, new Set([4]));
  assert.ok(!folded.includes(4));
  assert.ok(folded.length > 0);
});

test('the most urgent folded state wins', () => {
  assert.equal(mostUrgent(['idle', 'working', 'needs']), 'needs');
  assert.equal(mostUrgent(['idle', 'done', 'working']), 'done');
  assert.equal(mostUrgent([]), 'idle');
});
