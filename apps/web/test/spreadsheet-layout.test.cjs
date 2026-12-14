const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const typescript = require('typescript');

const filename = path.join(__dirname, '../src/spreadsheet-layout.ts');
const compiled = typescript.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: typescript.ModuleKind.CommonJS },
}).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = module.paths;
loaded._compile(compiled, filename);
const { spreadsheetAxis, spreadsheetCenteredScroll } = loaded.exports;

test('resized items shift subsequent offsets and the total size', () => {
  const axis = spreadsheetAxis(5, 100, { 0: 160, 2: 50 });
  assert.deepEqual(Array.from({ length: 6 }, (_, index) => axis.offset(index)), [0, 160, 260, 310, 410, 510]);
  assert.equal(axis.size(1), 100);
  assert.equal(axis.size(2), 50);
});

test('visible items follow resized boundaries and large viewports', () => {
  const axis = spreadsheetAxis(30, 100, { 0: 200, 2: 50 });
  assert.deepEqual(axis.visible(220, 100), [0, 1, 2, 3]);
  assert.deepEqual(axis.visible(290, 200), [0, 1, 2, 3, 4, 5]);
  assert.equal(axis.visible(0, 2000).at(-1), 20);
  assert.deepEqual(spreadsheetAxis(0, 32, {}).visible(0, 500), []);
});

test('centers a distant cell using resized row and column offsets', () => {
  const rows = spreadsheetAxis(100, 32, { 0: 64, 49: 64 });
  const columns = spreadsheetAxis(50, 140, { 0: 200, 19: 200 });
  assert.deepEqual(spreadsheetCenteredScroll(
    { row: 50, column: 20 }, { row: 50, column: 20 },
    100, 50, rows, columns, { width: 652, height: 432 },
  ), { top: 1480, left: 2690 });
});

test('centers ranges, clamps at sheet edges, and rejects invalid references', () => {
  const rows = spreadsheetAxis(100, 32, {});
  const columns = spreadsheetAxis(50, 140, {});
  const viewport = { width: 652, height: 432 };
  assert.deepEqual(spreadsheetCenteredScroll(
    { row: 21, column: 11 }, { row: 20, column: 10 },
    100, 50, rows, columns, viewport,
  ), { top: 472, left: 1240 });
  assert.deepEqual(spreadsheetCenteredScroll(
    { row: 0, column: 0 }, { row: 0, column: 0 },
    100, 50, rows, columns, viewport,
  ), { top: 0, left: 0 });
  assert.deepEqual(spreadsheetCenteredScroll(
    { row: 99, column: 49 }, { row: 99, column: 49 },
    100, 50, rows, columns, viewport,
  ), { top: 2800, left: 6400 });
  assert.equal(spreadsheetCenteredScroll(
    { row: -1, column: 0 }, { row: 0, column: 0 },
    100, 50, rows, columns, viewport,
  ), null);
});
