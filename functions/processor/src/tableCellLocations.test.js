const test = require('node:test');
const assert = require('node:assert/strict');
const { spatialCellLocations, workbookCellLocations } = require('./tableCellLocations');
const { attachBoundingBoxes } = require('./pdfBoundingBox');
const { PDFDocument } = require('pdf-lib');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const item = (text, x, y, page = 0) => ({ text, page, x, y, width: 0.05, height: 0.02 });

test('does not locate a row or cell with missing or unsupported evidence', () => {
  const items = [item('Apple', 0.1, 0.2), item('1', 0.4, 0.2)];
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ name: 'Apple' }], sourceEvidence: [null] }, items), []);
  const field = {
    type: 'table', value: [{ name: 'Apple', qty: 1 }],
    sourceEvidence: [{ quote: 'Apple 1' }],
    tableAudit: { issues: [{ code: 'cell_mismatch', rowIndex: 0, columnKey: 'qty' }] },
  };
  assert.deepEqual(spatialCellLocations(field, items).map((location) => location.columnKey), ['name']);
});

test('locates repeated values only with an unambiguous row anchor', () => {
  const field = { type: 'table', value: [{ name: 'Apple', qty: 1 }, { name: 'Pear', qty: 1 }] };
  const locations = spatialCellLocations(field, [
    item('Apple', 0.1, 0.2), item('1', 0.4, 0.2),
    item('Pear', 0.1, 0.4), item('1', 0.4, 0.4),
  ]);
  assert.equal(locations.length, 4);
  assert.equal(locations.find((value) => value.rowIndex === 1 && value.columnKey === 'qty').boundingBoxes[0].y, 0.4);
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ qty: 1 }, { qty: 1 }] }, [
    item('1', 0.4, 0.2), item('1', 0.4, 0.4),
  ]), []);
});

test('uses complete text fragments and omits unsupported and context-filled values', () => {
  const field = {
    type: 'table', value: [{ name: 'Red Apple', client: 'Acme', missing: 'Not present' }],
    sourceEvidence: [{ quote: '| Red Apple |' }],
    contextEvidence: [{ columnKey: 'client', rowIndexes: [0] }],
  };
  const locations = spatialCellLocations(field, [item('Red', 0.1, 0.2), item('Apple', 0.16, 0.2), item('Acme', 0.2, 0.1)]);
  assert.equal(locations.length, 1);
  assert.equal(locations[0].columnKey, 'name');
  assert.ok(Math.abs(locations[0].boundingBoxes[0].width - 0.11) < 1e-8);
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ name: 'Apple' }] }, [item('Red Apple', 0.1, 0.2)]), []);
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ amount: '1.00' }] }, [item('100', 0.1, 0.2)]), []);
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ name: 'A B' }] }, [item('AB', 0.1, 0.2)]), []);
});

test('does not associate a unique header value with a different table row', () => {
  const field = { type: 'table', value: [{ client: 'Acme', name: 'Apple' }] };
  assert.deepEqual(spatialCellLocations(field, [item('Acme', 0.1, 0.1), item('Apple', 0.1, 0.4)]), []);
});
test('does not assign a single source location to multiple extracted cells', () => {
  const field = { type: 'table', value: [{ name: 'Apple', first: 1, second: 1 }] };
  const locations = spatialCellLocations(field, [item('Apple', 0.1, 0.2), item('1', 0.4, 0.2)]);
  assert.deepEqual(locations.map((location) => location.columnKey), ['name']);
});

test('does not join text across page or line boundaries', () => {
  const field = { type: 'table', value: [{ name: 'Red Apple' }] };
  assert.deepEqual(spatialCellLocations(field, [item('Red', 0.1, 0.2), item('Apple', 0.1, 0.3)]), []);
  assert.deepEqual(spatialCellLocations(field, [item('Red', 0.1, 0.2), item('Apple', 0.1, 0.2, 1)]), []);
});
test('locates workbook cells by sheet and row and omits ambiguous rows', () => {
  const workbook = { sheets: [
    { index: 0, name: 'Data', cells: [
      { address: 'A2', row: 1, value: 'Apple' }, { address: 'B2', row: 1, value: '1' },
      { address: 'A3', row: 2, value: 'Pear' }, { address: 'B3', row: 2, value: '1' },
    ] },
  ] };
  const locations = workbookCellLocations({ type: 'table', value: [{ name: 'Apple', qty: 1 }, { name: 'Pear', qty: 1 }] }, workbook);
  assert.equal(locations.length, 4);
  assert.deepEqual(locations.find((entry) => entry.rowIndex === 1 && entry.columnKey === 'qty').cellReferences,
    [{ sheetIndex: 0, sheetName: 'Data', startCell: 'B3', endCell: 'B3' }]);
  assert.deepEqual(workbookCellLocations({ type: 'table', value: [{ qty: 1 }] }, workbook), []);
});

test('attaches normalized cell boxes to an extracted PDF table', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'xtract-cell-test-'));
  const file = path.join(dir, 'table.pdf');
  try {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 800]);
    page.drawText('Apple', { x: 60, y: 600, size: 12 });
    page.drawText('42', { x: 300, y: 600, size: 12 });
    await fs.writeFile(file, await pdf.save());
    const [field] = await attachBoundingBoxes(file, [{ type: 'table', value: [{ name: 'Apple', qty: 42 }] }]);
    assert.equal(field.cellLocations.length, 2);
    const box = field.cellLocations.find((entry) => entry.columnKey === 'name').boundingBoxes[0];
    assert.equal(box.page, 0);
    assert.ok(Math.abs(box.x - 0.1) < 0.001);
    assert.ok(box.y > 0 && box.y < 1 && box.width > 0 && box.height > 0);
    assert.deepEqual(field.value, [{ name: 'Apple', qty: 42 }]);
  } finally {
    await fs.unlink(file).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    await fs.rmdir(dir);
  }
});
