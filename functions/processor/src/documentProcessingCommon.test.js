const test = require('node:test');
const assert = require('node:assert/strict');
const { extractedDataUpdate, readExtractedData, recordDocumentProcessingError, transitionDocumentStatus } = require('./documentProcessingCommon');
const { extractedDataUpdate, readExtractedData, recordDocumentProcessingError, transitionDocumentStatus } = require('./documentProcessingCommon');

test('guarded transition atomically updates status and unsets fields', async () => {
  const calls = [];
  const documents = { updateOne: async (filter, update) => {
    calls.push({ filter, update });
    return { matchedCount: 1 };
  } };
  const result = await transitionDocumentStatus(
    documents, 'document', 'extraction_completed', { extractedData: [{ value: '$10' }] },
    ['chunkExtractionAttemptId', 'reprocessOptions'],
    { completed: true, guard: { status: 'extraction_started', chunkExtractionAttemptId: 'attempt' } },
  );
  assert.equal(result, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].filter.chunkExtractionAttemptId, 'attempt');
  assert.deepEqual(calls[0].update[0].$set.extractedData, { $literal: [{ value: '$10' }] });
  assert.deepEqual(calls[0].update[1], { $unset: ['chunkExtractionAttemptId', 'reprocessOptions'] });
});

test('a stale guarded transition does not unset fields', async () => {
  let calls = 0;
  const documents = { updateOne: async () => { calls += 1; return { matchedCount: 0 }; } };
  const result = await transitionDocumentStatus(
    documents, 'document', 'extraction_completed', {}, ['reprocessOptions'],
    { guard: { status: 'extraction_started', chunkExtractionAttemptId: 'stale' } },
  );
  assert.equal(result, false);
  assert.equal(calls, 1);
});

test('does not apply an uncaught chunk error to a different extraction attempt', async () => {
  let updates = 0;
  const documents = {
    findOne: async () => ({
      status: 'extraction_started',
      revision: 3,
      chunkExtractionAttemptId: 'current-attempt',
    }),
    updateOne: async () => {
      updates += 1;
      return { matchedCount: 1 };
    },
  };
  const recorded = await recordDocumentProcessingError(
    documents,
    { documentId: '0123456789abcdef01234567', chunkExtractionAttemptId: 'stale-attempt' },
    'chunkExtractDocument',
    new Error('stale request failed'),
  );
  assert.equal(recorded, false);
  assert.equal(updates, 0);
});

test('preserves table context provenance in plain and encrypted extracted data', () => {
  const data = [{
    key: 'transactions', label: 'Transactions', type: 'table', value: [{ client: 'ACME' }],
    contextEvidence: [{ columnKey: 'client', value: 'ACME', evidence: { start: 0, end: 12, quote: 'Client: ACME' }, rowIndexes: [0] }],
    cellLocations: [{ rowIndex: 0, columnKey: 'client', boundingBoxes: [{ page: 0, x: 0.1, y: 0.2, width: 0.3, height: 0.1 }] }],
  }];
  const configuration = { databaseEncryptionEnabled: true, databaseDataEncryptionKey: require('crypto').randomBytes(32).toString('base64') };
  for (const enabled of [false, true]) {
    const document = { _id: 'document', encryptionPolicy: { databaseEncryptionEnabled: enabled } };
    const update = extractedDataUpdate(document, data, configuration);
    assert.deepEqual(readExtractedData({ ...document, ...update.$set }, configuration), data);
  }
});
