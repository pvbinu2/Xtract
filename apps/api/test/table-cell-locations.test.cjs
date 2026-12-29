const assert = require('node:assert/strict');
const test = require('node:test');
const mongoose = require('mongoose');
const { IncomingDocumentSchema } = require('../dist/schemas/incoming-document.schema');
const { DocumentsService } = require('../dist/documents/documents.service');

test('persists cell locations in the schema and structured downstream output without changing key-value output', () => {
  const Model = mongoose.model('CellLocationTest', IncomingDocumentSchema);
  const location = { rowIndex: 0, columnKey: 'amount', boundingBoxes: [{ page: 0, x: 0.1, y: 0.2, width: 0.3, height: 0.04 }] };
  const item = { key: 'items', label: 'Items', type: 'table', value: [{ amount: 10 }], cellLocations: [location] };
  const document = new Model({ fileName: 'a.pdf', originalName: 'a.pdf', filePath: '/a.pdf', extractedData: [item] });
  assert.equal(document.validateSync(), undefined);
  assert.deepEqual(document.toObject().extractedData[0].cellLocations, [location]);
  const service = Object.create(DocumentsService.prototype);
  const structured = service.buildDownstreamPayload(document, [item], false);
  assert.deepEqual(structured.extractedData[0].cellLocations, [location]);
  assert.deepEqual(service.buildDownstreamPayload(document, [item], true).extractedData, { Items: [{ amount: 10 }] });
});

test('preserves table audit and missing row evidence without blocking validation', async () => {
  const Model = mongoose.model('TableAuditTest', IncomingDocumentSchema);
  const tableAudit = {
    scope: 'selected_chunks', selectedChunks: 1, totalChunks: 2,
    auditedChunks: 1, identifiedRows: 1, extractedRows: 1, configuredColumns: 1,
    issues: [{ code: 'evidence_unavailable', rowIndex: 0 }],
  };
  const item = { key: 'items', label: 'Items', type: 'table', value: [{ name: 'Pen' }], sourceEvidence: [null], tableAudit };
  const document = new Model({ fileName: 'a.pdf', originalName: 'a.pdf', filePath: '/a.pdf', extractedData: [item] });
  assert.equal(document.validateSync(), undefined);
  assert.deepEqual(document.toObject().extractedData[0].tableAudit, tableAudit);
  assert.deepEqual(document.toObject().extractedData[0].sourceEvidence, [null]);
  const service = Object.create(DocumentsService.prototype);
  const updated = { _id: 'id', id: 'id', save: async () => {} };
  service.documentModel = { findById: async () => updated, updateOne: async () => {} };
  service.transitionStatus = () => {};
  service.encryptionSettings = async () => ({});
  service.extractedDataUpdate = () => ({});
  service.publishDocumentChanged = async () => {};
  service.configurationService = { get: async () => ({}) };
  service.getDownstreamConfig = async () => null;
  service.findById = async () => updated;
  assert.equal(await service.validate('id', [item], { id: 'u', username: 'user', role: 'reviewer' }), updated);
});
