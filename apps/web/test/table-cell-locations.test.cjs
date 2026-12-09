const assert = require('node:assert/strict');
const fs = require('node:fs');
const Module = require('node:module');
const path = require('node:path');
const test = require('node:test');
const typescript = require('typescript');

const filename = path.join(__dirname, '../src/table-cell-locations.ts');
const compiled = typescript.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: typescript.ModuleKind.CommonJS },
}).outputText;
const loaded = new Module(filename, module);
loaded.filename = filename;
loaded.paths = module.paths;
loaded._compile(compiled, filename);
const { removeTableCellLocation, removeTableRowLocations } = loaded.exports;

test('invalidates edited cells and shifts later locations when a row is deleted', () => {
  const locations = [
    { rowIndex: 0, columnKey: 'name', boundingBoxes: [{ page: 0 }] },
    { rowIndex: 1, columnKey: 'name', cellReferences: [{ startCell: 'A2' }] },
    { rowIndex: 2, columnKey: 'name', cellReferences: [{ startCell: 'A3' }] },
    { rowIndex: 2, columnKey: 'qty', cellReferences: [{ startCell: 'B3' }] },
  ];
  assert.deepEqual(removeTableCellLocation(locations, 2, 'qty'), locations.slice(0, 3));
  assert.deepEqual(removeTableRowLocations(locations, 1), [
    locations[0],
    { ...locations[2], rowIndex: 1 },
    { ...locations[3], rowIndex: 1 },
  ]);
  assert.equal(locations[2].rowIndex, 2);
});
