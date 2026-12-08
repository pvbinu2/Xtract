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
const { spreadsheetAxis } = loaded.exports;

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
