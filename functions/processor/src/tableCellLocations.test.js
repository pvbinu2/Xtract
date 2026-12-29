const test = require('node:test');
const assert = require('node:assert/strict');
const { spatialCellLocations, workbookCellLocations } = require('./tableCellLocations');
const { attachBoundingBoxes } = require('./pdfBoundingBox');
const { PDFDocument } = require('pdf-lib');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const item = (text, x, y, page = 0) => ({ text, page, x, y, width: 0.05, height: 0.02 });

test('locates cells despite missing or invalid evidence without changing review metadata', () => {
  const items = [item('Apple', 0.1, 0.2), item('1', 0.4, 0.2)];
  assert.equal(spatialCellLocations({ type: 'table', value: [{ name: 'Apple' }], sourceEvidence: [null] }, items).length, 1);
  const field = {
    type: 'table', value: [{ name: 'Apple', qty: 1 }],
    sourceEvidence: [{ quote: 'Apple 1' }],
    needsReview: true,
    tableAudit: { issues: [{ code: 'cell_mismatch', rowIndex: 0, columnKey: 'qty' }] },
  };
  assert.deepEqual(spatialCellLocations(field, items).map((location) => location.columnKey), ['name', 'qty']);
  assert.equal(field.needsReview, true);
  assert.deepEqual(field.tableAudit.issues, [{ code: 'cell_mismatch', rowIndex: 0, columnKey: 'qty' }]);
});

test('prefers row anchors for repeated values and otherwise uses the first occurrence', () => {
  const field = { type: 'table', value: [{ name: 'Apple', qty: 1 }, { name: 'Pear', qty: 1 }] };
  const locations = spatialCellLocations(field, [
    item('Apple', 0.1, 0.2), item('1', 0.4, 0.2),
    item('Pear', 0.1, 0.4), item('1', 0.4, 0.4),
  ]);
  assert.equal(locations.length, 4);
  assert.equal(locations.find((value) => value.rowIndex === 1 && value.columnKey === 'qty').boundingBoxes[0].y, 0.4);
  const ambiguous = spatialCellLocations({ type: 'table', value: [{ qty: 1 }, { qty: 1 }] }, [
    item('1', 0.4, 0.2), item('1', 0.4, 0.4),
  ]);
  assert.deepEqual(ambiguous.map((location) => location.boundingBoxes[0].y), [0.2, 0.2]);
});

test('locates context values outside the row and uses complete text fragments', () => {
  const field = {
    type: 'table', value: [{ name: 'Red Apple', client: 'Acme', missing: 'Not present' }],
    sourceEvidence: [{ quote: '| Red Apple |' }],
    contextEvidence: [{ columnKey: 'client', rowIndexes: [0] }],
  };
  const locations = spatialCellLocations(field, [item('Red', 0.1, 0.2), item('Apple', 0.16, 0.2), item('Acme', 0.2, 0.1)]);
  assert.deepEqual(locations.map((location) => location.columnKey), ['name', 'client']);
  assert.ok(Math.abs(locations[0].boundingBoxes[0].width - 0.11) < 1e-8);
  assert.equal(spatialCellLocations({ type: 'table', value: [{ name: 'Apple' }] }, [item('Red Apple', 0.1, 0.2)]).length, 1);
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ name: 'Apple' }] }, [item('Pineapple', 0.1, 0.2)]), []);
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ amount: '1.00' }] }, [item('100', 0.1, 0.2)]), []);
  assert.deepEqual(spatialCellLocations({ type: 'table', value: [{ name: 'A B' }] }, [item('AB', 0.1, 0.2)]), []);
});

test('locates values in a header and a table row independently', () => {
  const field = { type: 'table', value: [{ client: 'Acme', name: 'Apple' }] };
  assert.equal(spatialCellLocations(field, [item('Acme', 0.1, 0.1), item('Apple', 0.1, 0.4)]).length, 2);
});
test('allows multiple extracted cells to share one source location', () => {
  const field = { type: 'table', value: [{ name: 'Apple', first: 1, second: 1 }] };
  const locations = spatialCellLocations(field, [item('Apple', 0.1, 0.2), item('1', 0.4, 0.2)]);
  assert.deepEqual(locations.map((location) => location.columnKey), ['name', 'first', 'second']);
  assert.deepEqual(locations[1].boundingBoxes, locations[2].boundingBoxes);
});

test('prefers exact evidence for repeated values when it identifies a source row', () => {
  const field = {
    type: 'table', value: [{ qty: 1 }],
    sourceEvidence: [{ quote: 'Pear' }],
  };
  const locations = spatialCellLocations(field, [
    item('Apple', 0.1, 0.2), item('1', 0.4, 0.2),
    item('Pear', 0.1, 0.4), item('1', 0.4, 0.4),
  ]);
  assert.equal(locations[0].boundingBoxes[0].y, 0.4);
});

test('matches equivalent currency symbols without confusing signs or other amounts', () => {
  const items = [item('10,000.00', 0.1, 0.2), item('-10,000.00', 0.1, 0.3), item('$10,000.00', 0.1, 0.4)];
  const fields = { type: 'table', value: [{ exact: '$10,000.00', negative: '-$10,000.00', absent: '$10,000.01' }] };
  const locations = spatialCellLocations(fields, items);
  assert.deepEqual(locations.map((location) => location.columnKey), ['exact', 'negative']);
  assert.equal(locations[0].boundingBoxes[0].y, 0.4);
  assert.equal(locations[1].boundingBoxes[0].y, 0.3);
});

test('locates complete numeric values within text fragments without matching partial numbers', () => {
  const items = [item('Amount: 10,000.00', 0.1, 0.2), item('Rate: 10.00%', 0.1, 0.3)];
  const field = { type: 'table', value: [{ amount: '$10,000.00', partial: '10.00', wrong: '$-10,000.00' }] };
  assert.deepEqual(spatialCellLocations(field, items).map((location) => location.columnKey), ['amount']);
  const split = [item('$', 0.1, 0.4), item('10,000.00', 0.16, 0.4)];
  assert.equal(spatialCellLocations({ type: 'table', value: [{ amount: '$10,000.00' }] }, split).length, 1);
});

test('does not join text across page or line boundaries', () => {
  const field = { type: 'table', value: [{ name: 'Red Apple' }] };
  assert.deepEqual(spatialCellLocations(field, [item('Red', 0.1, 0.2), item('Apple', 0.1, 0.3)]), []);
  assert.deepEqual(spatialCellLocations(field, [item('Red', 0.1, 0.2), item('Apple', 0.1, 0.2, 1)]), []);
});
test('locates workbook cells by row or falls back to the first occurrence', () => {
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
  assert.deepEqual(workbookCellLocations({ type: 'table', value: [{ qty: 1 }] }, workbook)[0].cellReferences,
    [{ sheetIndex: 0, sheetName: 'Data', startCell: 'B2', endCell: 'B2' }]);
});

test('locates shared context and equivalent currency in spreadsheets', () => {
  const workbook = { sheets: [{ index: 0, name: 'Data', cells: [
    { address: 'A1', row: 0, value: 'Client: Acme' }, { address: 'B2', row: 1, value: '10,000.00' },
  ] }] };
  const field = {
    type: 'table', value: [{ client: 'Acme', amount: '$10,000.00', duplicate: '$10,000.00' }],
    sourceEvidence: [null], tableAudit: { issues: [{ code: 'evidence_unavailable', rowIndex: 0 }] },
    contextEvidence: [{ columnKey: 'client', rowIndexes: [0] }],
  };
  const locations = workbookCellLocations(field, workbook);
  assert.deepEqual(locations.map((location) => location.columnKey), ['client', 'amount', 'duplicate']);
  assert.equal(locations[0].cellReferences[0].startCell, 'A1');
  assert.deepEqual(locations[1].cellReferences, locations[2].cellReferences);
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

test('falls back to embedded PDF text per cell when OCR misses a value', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'xtract-cell-fallback-test-'));
  const file = path.join(dir, 'table.pdf');
  try {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([600, 800]);
    page.drawText('Apple', { x: 60, y: 600, size: 12 });
    page.drawText('42', { x: 300, y: 600, size: 12 });
    await fs.writeFile(file, await pdf.save());
    const field = {
      type: 'table', value: [{ name: 'Apple', qty: 42 }],
      sourceEvidence: [null], tableAudit: { issues: [{ code: 'evidence_unavailable', rowIndex: 0 }] },
    };
    const [result] = await attachBoundingBoxes(file, [field], [item('Apple', 0.1, 0.235)]);
    assert.equal(result.cellLocations.length, 2);
    assert.ok(Math.abs(result.cellLocations[0].boundingBoxes[0].width - 0.05) < 1e-8);
    assert.ok(Math.abs(result.cellLocations[1].boundingBoxes[0].x - 0.5) < 0.001);
    assert.deepEqual(result.sourceEvidence, [null]);
    assert.deepEqual(result.tableAudit, field.tableAudit);
  } finally {
    await fs.unlink(file).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    await fs.rmdir(dir);
  }
});

test('uses source evidence for scalar boxes and falls back to the extracted value', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'xtract-evidence-box-test-'));
  const file = path.join(dir, 'evidence.pdf');
  try {
    const pdf = await PDFDocument.create();
    const evidencePage = pdf.addPage([600, 800]);
    evidencePage.drawText('Invoice: INV-42', { x: 60, y: 600, size: 12 });
    const fallbackPage = pdf.addPage([600, 800]);
    fallbackPage.drawText('FALLBACK-7', { x: 60, y: 600, size: 12 });
    await fs.writeFile(file, await pdf.save());

    const fields = await attachBoundingBoxes(file, [
      { type: 'text', value: 'INV-42', sourceEvidence: [{ quote: 'Invoice: INV-42' }] },
      { type: 'text', value: 'FALLBACK-7', sourceEvidence: [{ quote: 'Missing label: FALLBACK-7' }] },
    ]);

    assert.equal(fields[0].boundingBoxes[0].page, 0);
    assert.ok(fields[0].boundingBoxes[0].width > fields[1].boundingBoxes[0].width);
    assert.equal(fields[1].boundingBoxes[0].page, 1);
  } finally {
    await fs.unlink(file).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    await fs.rmdir(dir);
  }
});
