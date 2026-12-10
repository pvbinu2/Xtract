const test = require('node:test');
const assert = require('node:assert/strict');
const { extractChunkedDocument } = require('./chunkedExtraction');

const field = { key: 'invoice_number', label: 'Invoice number', type: 'string' };
const metrics = { model: 'test', inputTokens: 1, outputTokens: 1, totalTokens: 2, estimatedCostUsd: 0 };

function fakeIndex(chosen) {
  let closed = false;
  return {
    create: async (chunks) => ({
      metrics: { inputTokens: 2, outputTokens: 0, totalTokens: 2, estimatedCostUsd: 0 },
      search: async () => chosen.map((index) => chunks[index]),
      close: async () => { closed = true; },
    }),
    wasClosed: () => closed,
  };
}

test('finds a missing scalar in a non-retrieved chunk', async () => {
  const index = fakeIndex([0]);
  const text = `${'a'.repeat(8000)}Invoice number: A12`;
  const logs = [];
  const result = await extractChunkedDocument({
    text, fields: [field], createIndex: index.create,
    log: (message) => logs.push(message),
    extractChunk: async (_, chunk) => chunk.index === 2
      ? { values: [{ key: field.key, value: 'A12', evidence: 'Invoice number: A12', confidence: 0.9 }], metrics }
      : { values: [{ key: field.key, value: '', evidence: '', confidence: 0 }], metrics },
  });
  assert.equal(result.values[0].value, 'A12');
  assert.equal(result.values[0].sourceEvidence[0].start, 8000);
  assert.equal(result.metrics.inputTokens, 3);
  assert.equal(index.wasClosed(), true);
  assert.ok(logs.some((message) => message.includes('scanning remaining chunks')));
  assert.ok(logs.some((message) => message.includes('Chunk index closed')));
  assert.ok(logs.every((message) => !message.includes('Invoice')));
});

test('flags conflicting values with evidence instead of selecting one', async () => {
  const index = fakeIndex([0, 1]);
  const result = await extractChunkedDocument({
    text: `${'A1 '.repeat(1333)}A1 B2`, fields: [field], createIndex: index.create,
    extractChunk: async (_, chunk) => chunk.index === 0
      ? { values: [{ key: field.key, value: 'A1', evidence: 'A1' }], metrics }
      : { values: [{ key: field.key, value: 'B2', evidence: 'B2' }], metrics },
  });
  assert.equal(result.values[0].needsReview, true);
  assert.equal(result.values[0].value, '');
  assert.equal(result.values[0].reviewCandidates.length, 2);
});

test('processes every table chunk and retains repeated rows from different source positions', async () => {
  const index = fakeIndex([0]);
  const text = `${'row\n'.repeat(1000)}row\n`;
  const result = await extractChunkedDocument({
    text, fields: [{ key: 'items', label: 'Items', type: 'table' }], createIndex: index.create,
    extractChunk: async () => ({ value: [{ value: { description: 'row' }, evidence: 'row' }], metrics }),
  });
  assert.equal(result.values[0].value.length, 2);
  assert.notEqual(result.values[0].sourceEvidence[0].start, result.values[0].sourceEvidence[1].start);
});

test('uses table description and column names to retrieve chunks with adjacent context', async () => {
  const searchQueries = [];
  const processedChunks = [];
  const result = await extractChunkedDocument({
    text: 'a'.repeat(16000),
    fields: [{
      key: 'line_items',
      label: 'Line items',
      description: 'Purchased goods and services',
      type: 'table',
      columns: [
        { key: 'sku', label: 'Product code', description: 'Item identifier' },
        { key: 'amount', label: 'Line total', description: 'Extended price' },
      ],
    }],
    createIndex: async (chunks) => ({
      metrics: {},
      search: async (query) => {
        searchQueries.push(query);
        return [chunks[2]];
      },
      close: async () => {},
    }),
    extractChunk: async (_, chunk) => {
      processedChunks.push(chunk.index);
      return { value: [{ value: { source: chunk.index }, evidence: 'a' }], metrics };
    },
  });
  assert.equal(searchQueries.length, 1);
  for (const term of ['Purchased goods and services', 'Product code', 'sku', 'Item identifier', 'Line total', 'amount', 'Extended price']) {
    assert.ok(searchQueries[0].includes(term));
  }
  assert.deepEqual(processedChunks, [1, 2, 3]);
  assert.deepEqual(result.values[0].value.map((row) => row.source), [1, 2, 3]);
});

test('groups scalar fields and extracts each table field in a separate retrieved-chunk pass', async () => {
  const fields = [
    { key: 'items_a', label: 'Items A', type: 'table' },
    { key: 'invoice_number', label: 'Invoice number', type: 'string' },
    { key: 'items_b', label: 'Items B', type: 'table' },
    { key: 'vendor', label: 'Vendor', type: 'string' },
  ];
  const calls = [];
  const text = `${'A B\n'.repeat(2500)}`;
  const result = await extractChunkedDocument({
    text, fields, createIndex: fakeIndex([0]).create,
    extractChunk: async (operation, chunk) => {
      calls.push({ type: operation.type, fieldKeys: operation.fields?.map((item) => item.key), fieldKey: operation.field?.key, chunk: chunk.index });
      if (operation.type === 'scalar') {
        return {
          values: [
            { key: 'invoice_number', value: 'A', evidence: 'A', confidence: 0.9 },
            { key: 'vendor', value: 'B', evidence: 'B', confidence: 0.8 },
          ],
          metrics,
        };
      }
      return { value: [], metrics };
    },
  });
  const scalarCalls = calls.filter((call) => call.type === 'scalar');
  const tableACalls = calls.filter((call) => call.fieldKey === 'items_a');
  const tableBCalls = calls.filter((call) => call.fieldKey === 'items_b');
  assert.ok(scalarCalls.length > 0);
  assert.ok(scalarCalls.every((call) => call.fieldKeys.join(',') === 'invoice_number,vendor'));
  assert.equal(scalarCalls.length, new Set(scalarCalls.map((call) => call.chunk)).size);
  assert.equal(tableACalls.length, 2);
  assert.equal(tableBCalls.length, 2);
  assert.deepEqual(result.values.map((value) => value.key), fields.map((item) => item.key));
  assert.equal(result.values[1].value, 'A');
  assert.equal(result.values[3].value, 'B');
});

test('marks inline scalar values with fabricated evidence for review and closes the index', async () => {
  const index = fakeIndex([0]);
  const result = await extractChunkedDocument({
    text: 'Invoice A1', fields: [field], createIndex: index.create,
    extractChunk: async () => ({ values: [{ key: field.key, value: 'B2', evidence: 'B2' }], metrics }),
  });
  assert.equal(result.values[0].value, 'B2');
  assert.equal(result.values[0].needsReview, true);
  assert.deepEqual(result.values[0].sourceEvidence, [null]);
  assert.equal(index.wasClosed(), true);
});

test('prefers an evidenced duplicate scalar and retains unevidenced conflicting candidates', async () => {
  const text = `${'x'.repeat(3996)} A1\nA1 B2`;
  const result = await extractChunkedDocument({
    text, fields: [field], createIndex: fakeIndex([0, 1]).create,
    extractChunk: async (_, chunk) => ({
      values: [{ key: field.key, value: chunk.index === 0 ? 'A1' : 'B2', evidence: chunk.index === 0 ? 'missing' : 'B2' }],
      metrics,
    }),
  });
  assert.equal(result.values[0].needsReview, true);
  assert.equal(result.values[0].reviewCandidates[0].evidence, null);
  assert.equal(result.values[0].reviewCandidates[1].evidence.quote, 'B2');

  const duplicate = await extractChunkedDocument({
    text, fields: [field], createIndex: fakeIndex([0, 1]).create,
    extractChunk: async (_, chunk) => ({
      values: [{ key: field.key, value: 'A1', evidence: chunk.index === 0 ? 'missing' : 'A1' }],
      metrics,
    }),
  });
  assert.equal(duplicate.values[0].needsReview, undefined);
  assert.equal(duplicate.values[0].sourceEvidence[0].quote, 'A1');
});

test('reports both extraction and index cleanup failures', async () => {
  await assert.rejects(extractChunkedDocument({
    text: 'Invoice A1',
    fields: [field],
    createIndex: async (chunks) => ({
      search: async () => chunks,
      close: async () => { throw new Error('cleanup failed'); },
    }),
    extractChunk: async () => { throw new Error('extraction failed'); },
  }), (error) => error instanceof AggregateError && error.errors.length === 2);
});

test('supplies a Markdown table header to continuation chunks', async () => {
  const index = fakeIndex([0]);
  const text = `| Description | Amount |\n| --- | --- |\n${'| item | 10 |\n'.repeat(500)}`;
  const continuations = [];
  await extractChunkedDocument({
    text, fields: [{ key: 'items', label: 'Items', type: 'table' }], createIndex: index.create,
    extractChunk: async (_, chunk) => {
      if (chunk.index > 0) continuations.push(chunk.tableHeader);
      return { value: [], metrics };
    },
  });
  assert.ok(continuations.length > 0);
  assert.ok(continuations.every((header) => header === '| Description | Amount |\n| --- | --- |'));
});

test('fills later table rows from evidenced first-chunk context and preserves row evidence', async () => {
  const firstLine = 'Client: ACME\n';
  const text = `${firstLine}${'x'.repeat(4000 - firstLine.length - 1)}\n${'y'.repeat(3999)}\nROW 1\nROW 2`;
  const field = {
    key: 'transactions', label: 'Transactions', type: 'table',
    columns: [{ key: 'client', label: 'Client' }, { key: 'transaction', label: 'Transaction' }],
  };
  const contextChunks = [];
  const result = await extractChunkedDocument({
    text, fields: [field], createIndex: fakeIndex([2]).create,
    extractChunk: async (_, chunk) => ({
      value: chunk.index === 2 ? [
        { value: { client: '', transaction: '1' }, evidence: 'ROW 1' },
        { value: { client: 'ACME', transaction: '2' }, evidence: 'ROW 2' },
      ] : [],
      metrics,
    }),
    extractTableContext: async (_, columns, chunk) => {
      contextChunks.push(chunk.index);
      assert.deepEqual(columns.map((column) => column.key), ['client']);
      return {
        candidates: chunk.index === 0 ? [{ key: 'client', value: 'ACME', evidence: 'Client: ACME' }] : [],
        metrics,
      };
    },
  });
  assert.deepEqual(contextChunks, [0, 1, 2]);
  assert.deepEqual(result.values[0].value, [
    { client: 'ACME', transaction: '1' },
    { client: 'ACME', transaction: '2' },
  ]);
  assert.deepEqual(result.values[0].sourceEvidence.map((item) => item.quote), ['ROW 1', 'ROW 2']);
  assert.deepEqual(result.values[0].contextEvidence, [{
    columnKey: 'client', value: 'ACME',
    evidence: { start: 0, end: 12, quote: 'Client: ACME' }, rowIndexes: [0],
  }]);
  assert.equal(result.metrics.inputTokens, 5);
});

test('leaves cells blank when document context or row values conflict', async () => {
  const field = { key: 'transactions', label: 'Transactions', type: 'table', columns: [{ key: 'client', label: 'Client' }] };
  for (const [contextCandidates, rowValue] of [
    [[{ key: 'client', value: 'ACME', evidence: 'Client: ACME' }, { key: 'client', value: 'OTHER', evidence: 'Client: OTHER' }], ''],
    [[{ key: 'client', value: 'ACME', evidence: 'Client: ACME' }], 'OTHER'],
    [[], ''],
  ]) {
    const result = await extractChunkedDocument({
      text: 'Client: ACME\nClient: OTHER\nROW 1\nROW 2', fields: [field], createIndex: fakeIndex([0]).create,
      extractChunk: async () => ({
        value: [{ value: { client: '' }, evidence: 'ROW 1' }, { value: { client: rowValue }, evidence: 'ROW 2' }], metrics,
      }),
      extractTableContext: async () => ({ candidates: contextCandidates, metrics }),
    });
    assert.equal(result.values[0].value[0].client, '');
    assert.equal(result.values[0].value[1].client, rowValue);
    assert.equal(result.values[0].contextEvidence, undefined);
  }
});

test('accepts a labeled exact quote within a longer source line', async () => {
  const field = { key: 'transactions', label: 'Transactions', type: 'table', columns: [{ key: 'client', label: 'Client' }] };
  const text = 'Client: ACME    Date: 2026-01-01\nROW';
  const result = await extractChunkedDocument({
    text, fields: [field], createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { client: '' }, evidence: 'ROW' }], metrics }),
    extractTableContext: async () => ({ candidates: [{ key: 'client', value: 'ACME', evidence: 'Client: ACME' }], metrics }),
  });
  assert.equal(result.values[0].value[0].client, 'ACME');
  const evidence = result.values[0].contextEvidence[0].evidence;
  assert.equal(text.slice(evidence.start, evidence.end), 'Client: ACME');
});

test('drops invalid table context candidates instead of failing the document', async () => {
  const field = { key: 'transactions', label: 'Transactions', type: 'table', columns: [{ key: 'client', label: 'Client' }] };
  for (const candidate of [
    { key: 'client', value: 'ACME', evidence: 'Client: invented ACME' },
    { key: 'client', value: 'OTHER', evidence: 'Client: ACME' },
    { key: 'client', value: 'ACME', evidence: '| ACME |' },
    { key: 'client', value: 'ACME', evidence: 'ACME' },
    { key: 'client', value: 'ACME', evidence: 'Client: ACME\n| ACME |' },
    { key: 'client', value: 'ACME', evidence: 'Client:\nACME' },
    { key: 'unknown', value: 'ACME', evidence: 'Client: ACME' },
  ]) {
    const logs = [];
    const result = await extractChunkedDocument({
      text: 'Client: ACME\n| ACME |\nROW', fields: [field], createIndex: fakeIndex([0]).create,
      log: (message) => logs.push(message),
      extractChunk: async () => ({ value: [{ value: { client: '' }, evidence: 'ROW' }], metrics }),
      extractTableContext: async () => ({ candidates: [candidate], metrics }),
    });
    assert.equal(result.values[0].value[0].client, '');
    assert.ok(logs.some((message) => message.startsWith('Dropped invalid table context candidate')));
  }

  const result = await extractChunkedDocument({
    text: 'Client: ACME\nROW', fields: [field], createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { client: '' }, evidence: 'ROW' }], metrics }),
    extractTableContext: async () => ({
      candidates: [{ key: 'client', value: 'ACME', evidence: 'Client:\nACME' }, { key: 'client', value: 'ACME', evidence: 'Client: ACME' }],
      metrics,
    }),
  });
  assert.equal(result.values[0].value[0].client, 'ACME');
});

test('drops table row quotes and malformed candidate lists', async () => {
  const field = { key: 'transactions', label: 'Transactions', type: 'table', columns: [{ key: 'client', label: 'Client' }] };
  for (const [text, candidates] of [
    ['| Client: ACME | trade |\nROW', [{ key: 'client', value: 'ACME', evidence: 'Client: ACME' }]],
    ['Client: ACME\nROW', 'none'],
  ]) {
    const result = await extractChunkedDocument({
      text, fields: [field], createIndex: fakeIndex([0]).create,
      extractChunk: async () => ({ value: [{ value: { client: '' }, evidence: 'ROW' }], metrics }),
      extractTableContext: async () => ({ candidates, metrics }),
    });
    assert.equal(result.values[0].value[0].client, '');
  }
});

test('preserves non-empty false and zero cells without a context request', async () => {
  let active = 0;
  let peak = 0;
  const result = await extractChunkedDocument({
    text: `Enabled: false\nCount: 0\n${'x'.repeat(8000)}`,
    fields: [{
      key: 'items', label: 'Items', type: 'table',
      columns: [{ key: 'enabled', label: 'Enabled' }, { key: 'count', label: 'Count' }],
    }],
    batchSize: 2,
    createIndex: fakeIndex([0, 2]).create,
    extractChunk: async (_, chunk) => ({
      value: chunk.index === 0 ? [{ value: { enabled: false, count: 0 }, evidence: 'Count: 0' }] : [], metrics,
    }),
    extractTableContext: async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return { candidates: [], metrics };
    },
  });
  assert.deepEqual(result.values[0].value, [{ enabled: false, count: 0 }]);
  assert.equal(peak, 0);
});

test('limits concurrent table context requests', async () => {
  let active = 0;
  let peak = 0;
  const result = await extractChunkedDocument({
    text: 'x'.repeat(12000),
    fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'client', label: 'Client' }] }],
    batchSize: 2,
    createIndex: fakeIndex([0, 2]).create,
    extractChunk: async (_, chunk) => ({
      value: chunk.index === 0 ? [{ value: { client: '' }, evidence: 'x' }] : [], metrics,
    }),
    extractTableContext: async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return { candidates: [], metrics };
    },
  });
  assert.equal(peak, 2);
  assert.equal(result.metrics.inputTokens, 6);
});

test('fails visibly rather than splitting an oversized Markdown table row', async () => {
  await assert.rejects(extractChunkedDocument({
    text: `| ${'a'.repeat(4000)} |`, fields: [{ key: 'items', label: 'Items', type: 'table' }],
    createIndex: fakeIndex([0]).create, extractChunk: async () => ({ value: [], metrics }),
  }), /table row exceeds/);
});

test('limits concurrent chunk requests and preserves table row order despite out-of-order completion', async () => {
  const text = `${'a'.repeat(4000)}${'b'.repeat(4000)}${'c'.repeat(4000)}${'d'.repeat(4000)}`;
  let active = 0;
  let peak = 0;
  const completed = [];
  const result = await extractChunkedDocument({
    text,
    fields: [{ key: 'items', label: 'Items', type: 'table' }],
    batchSize: 2,
    createIndex: fakeIndex([0, 2]).create,
    extractChunk: async (_, chunk) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, chunk.index % 2 === 0 ? 20 : 2));
      active -= 1;
      completed.push(chunk.index);
      return { value: [{ value: { index: chunk.index }, evidence: chunk.text[0] }], metrics };
    },
  });
  assert.equal(peak, 2);
  assert.deepEqual(completed, [1, 0, 3, 2]);
  assert.deepEqual(result.values[0].value.map((row) => row.index), [0, 1, 2, 3]);
  assert.equal(result.metrics.inputTokens, 4);
});

test('waits for all in-flight requests before closing the index after a failure', async () => {
  let release;
  let closed = false;
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  const pending = new Promise((resolve) => { release = resolve; });
  const operation = extractChunkedDocument({
    text: 'a'.repeat(12000),
    fields: [{ key: 'items', label: 'Items', type: 'table' }],
    batchSize: 2,
    createIndex: async (chunks) => ({
      search: async () => [chunks[0]],
      close: async () => { closed = true; },
    }),
    extractChunk: (_, chunk) => {
      if (chunk.index === 0) throw new Error('request failed');
      started();
      return pending.then(() => ({ value: [], metrics }));
    },
  });
  await startedPromise;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(closed, false);
  release();
  await assert.rejects(operation, /request failed/);
  assert.equal(closed, true);
});

test('rejects invalid batch sizes before creating an index', async () => {
  for (const batchSize of [0, 17, 1.5]) {
    await assert.rejects(extractChunkedDocument({
      text: 'text', fields: [field], batchSize,
      createIndex: async () => { throw new Error('must not create index'); },
      extractChunk: async () => ({}),
    }), /batch size must be an integer between 1 and 16/);
  }
});

test('two-pass mode extracts without evidence and then locates scalar and row evidence', async () => {
  const text = 'Invoice number: A12\n| Item | Qty |\n| --- | --- |\n| Pen | 1 |\n| Ink | 2 |\n';
  const calls = [];
  const result = await extractChunkedDocument({
    text,
    fields: [field, { key: 'items', label: 'Items', type: 'table' }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async (operation) => operation.type === 'table'
      ? { value: [{ value: { item: 'Pen' } }, { value: { item: 'Ink' } }], metrics }
      : { values: [{ key: field.key, value: 'A12', confidence: 0.9 }], metrics },
    extractEvidence: async (chunk, items) => {
      calls.push(items.map((item) => item.type));
      return {
        evidence: items.map((item) => ({
          id: item.id,
          quote: item.type === 'scalar' ? 'Invoice number: A12' : `| ${item.value.item} | ${item.value.item === 'Pen' ? 1 : 2} |`,
        })),
        metrics,
      };
    },
  });
  assert.deepEqual(calls, [['scalar'], ['row', 'row']]);
  const [scalar, table] = result.values;
  assert.equal(scalar.sourceEvidence[0].quote, 'Invoice number: A12');
  assert.deepEqual(table.sourceEvidence.map((evidence) => evidence.quote), ['| Pen | 1 |', '| Ink | 2 |']);
  assert.ok(table.sourceEvidence[0].start < table.sourceEvidence[1].start);
  assert.equal(result.metrics.totalTokens, 8);
});

test('two-pass mode retries invalid scalar evidence and accounts for both requests', async () => {
  const calls = [];
  const result = await extractChunkedDocument({
    text: 'Invoice number: A12',
    fields: [field],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ values: [{ key: field.key, value: 'A12', confidence: 0.9 }], metrics }),
    extractEvidence: async (chunk, items, correction) => {
      calls.push(correction);
      return { evidence: [{ id: items[0].id, quote: correction ? chunk.text : 'made up' }], metrics };
    },
  });
  assert.deepEqual(calls, [false, true]);
  assert.equal(result.values[0].sourceEvidence[0].quote, 'Invoice number: A12');
  assert.equal(result.values[0].needsReview, undefined);
  assert.equal(result.metrics.totalTokens, 6);
});

test('two-pass mode marks unresolved scalar evidence for review without fabricating a quote', async () => {
  const logs = [];
  let calls = 0;
  const result = await extractChunkedDocument({
    text: 'Invoice number: A12',
    fields: [field],
    createIndex: fakeIndex([0]).create,
    log: (message) => logs.push(message),
    extractChunk: async () => ({ values: [{ key: field.key, value: 'A12' }], metrics }),
    extractEvidence: async () => { calls += 1; return { evidence: [], metrics }; },
  });
  assert.equal(calls, 2);
  assert.equal(result.values[0].value, 'A12');
  assert.equal(result.values[0].needsReview, true);
  assert.deepEqual(result.values[0].sourceEvidence, [null]);
  assert.ok(logs.some((message) => message.includes('requires review')));
  assert.ok(logs.every((message) => !message.includes('A12')));
});

test('inline table evidence failures retain rows and flag unverified ordering', async () => {
  const result = await extractChunkedDocument({
    text: 'Pen\nInk',
    fields: [{ key: 'items', label: 'Items', type: 'table' }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({
      value: [{ value: { name: 'Pen' }, evidence: 'missing' }, { value: { name: 'Ink' }, evidence: 'Ink' }],
      metrics,
    }),
  });
  assert.deepEqual(result.values[0].value, [{ name: 'Pen' }, { name: 'Ink' }]);
  assert.deepEqual(result.values[0].sourceEvidence, [null, null]);
  assert.deepEqual(result.values[0].tableAudit.issues, [
    { code: 'evidence_unavailable', rowIndex: 0 },
    { code: 'evidence_unavailable', rowIndex: 1 },
    { code: 'audit_unavailable' },
  ]);
});

test('audits table rows and columns without changing extracted values', async () => {
  const text = '| Pen | 1 |\n| Ink | 2 |\n| Ink | 2 |\n';
  const table = { key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }, { key: 'qty' }] };
  const result = await extractChunkedDocument({
    text, fields: [table], createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { name: 'Pen', qty: 9 } }, { value: { name: 'Ink', qty: 2 } }], metrics }),
    extractEvidence: async () => ({ evidence: [{ id: 'r0', quote: '| Pen | 1 |' }, { id: 'r1', quote: '| Ink | 2 |' }], metrics }),
    auditTable: async () => ({
      uncertain: false,
      rows: [
        { quote: '| Pen | 1 |', cells: [{ key: 'name', quote: 'Pen', columnIndex: 0 }, { key: 'qty', quote: '1', columnIndex: 1 }] },
        { quote: '| Ink | 2 |', cells: [{ key: 'name', quote: 'Ink', columnIndex: 0 }, { key: 'qty', quote: '2', columnIndex: 1 }] },
        { quote: '| Ink | 2 |', cells: [{ key: 'name', quote: 'Ink', columnIndex: 0 }, { key: 'qty', quote: '2', columnIndex: 1 }] },
      ], metrics,
    }),
  });
  assert.deepEqual(result.values[0].value, [{ name: 'Pen', qty: 9 }, { name: 'Ink', qty: 2 }]);
  assert.deepEqual(result.values[0].tableAudit.issues, [
    { code: 'cell_mismatch', rowIndex: 0, columnKey: 'qty' },
    { code: 'possible_missing_row', chunkIndex: 0 },
  ]);
  assert.equal(result.values[0].tableAudit.scope, 'selected_chunks');
  assert.equal(result.values[0].tableAudit.identifiedRows, 3);
  assert.equal(result.values[0].tableAudit.extractedRows, 2);
  assert.equal(result.values[0].tableAudit.configuredColumns, 2);
});

test('keeps table values when evidence identifiers are missing or duplicated', async () => {
  for (const evidence of [
    [{ id: 'r0', quote: 'Pen' }],
    [{ id: 'r0', quote: 'Pen' }, { id: 'r0', quote: 'Ink' }],
    [{ id: 'r0', quote: 'Pen' }, { id: 'r1', quote: 'Ink' }, { id: 'extra', quote: 'Ink' }],
  ]) {
    const result = await extractChunkedDocument({
      text: 'Pen\nInk', fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }] }],
      createIndex: fakeIndex([0]).create,
      extractChunk: async () => ({ value: [{ value: { name: 'Pen' } }, { value: { name: 'Ink' } }], metrics }),
      extractEvidence: async () => ({ evidence, metrics }),
      auditTable: async () => ({ uncertain: true, rows: [], metrics }),
    });
    assert.deepEqual(result.values[0].value, [{ name: 'Pen' }, { name: 'Ink' }]);
    assert.deepEqual(result.values[0].sourceEvidence, [null, null]);
    assert.equal(result.values[0].tableAudit.issues.filter((issue) => issue.code === 'evidence_unavailable').length, 2);
  }
});

test('accepts a verifiable blank and flags ambiguous blank cells', async () => {
  for (const [text, cells, expected] of [
    ['| Pen |  |', [{ key: 'name', quote: 'Pen', columnIndex: 0 }, { key: 'qty', quote: '', columnIndex: 1 }], []],
    ['Pen quantity', [{ key: 'name', quote: 'Pen' }, { key: 'qty', quote: '' }], [{ code: 'column_unverified', rowIndex: 0, columnKey: 'qty' }]],
  ]) {
    const result = await extractChunkedDocument({
      text, fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }, { key: 'qty' }] }],
      createIndex: fakeIndex([0]).create,
      extractChunk: async () => ({ value: [{ value: { name: 'Pen', qty: '' } }], metrics }),
      extractEvidence: async () => ({ evidence: [{ id: 'r0', quote: text }], metrics }),
      auditTable: async () => ({ uncertain: false, rows: [{ quote: text, cells }], metrics }),
    });
    assert.deepEqual(result.values[0].tableAudit.issues, expected);
  }
});

test('flags cell evidence missing from the row quote and markdown rows omitted by the audit', async () => {
  const result = await extractChunkedDocument({
    text: '| Pen | 1 |\n| Ink | 2 |',
    fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }, { key: 'qty' }] }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { name: 'Pen', qty: 1 } }], metrics }),
    extractEvidence: async () => ({ evidence: [{ id: 'r0', quote: 'Pen' }], metrics }),
    auditTable: async () => ({ uncertain: false, rows: [{
      quote: '| Pen | 1 |',
      cells: [{ key: 'name', quote: 'Pen', columnIndex: 0 }, { key: 'qty', quote: '1', columnIndex: 1 }],
    }], metrics }),
  });
  assert.deepEqual(result.values[0].tableAudit.issues, [
    { code: 'evidence_unavailable', rowIndex: 0, columnKey: 'qty' },
    { code: 'audit_indeterminate', chunkIndex: 0 },
  ]);
});

test('accepts separately evidenced document context without requiring it in the row quote', async () => {
  const text = 'Client: ACME\nTrade: BUY';
  const result = await extractChunkedDocument({
    text,
    fields: [{ key: 'trades', label: 'Trades', type: 'table', columns: [{ key: 'client' }, { key: 'trade' }] }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { client: '', trade: 'BUY' } }], metrics }),
    extractTableContext: async () => ({ candidates: [{ key: 'client', value: 'ACME', evidence: 'Client: ACME' }], metrics }),
    extractEvidence: async () => ({ evidence: [{ id: 'r0', quote: 'Trade: BUY' }], metrics }),
    auditTable: async () => ({ uncertain: false, rows: [{
      quote: 'Trade: BUY', cells: [{ key: 'trade', quote: 'BUY' }],
    }], metrics }),
  });
  assert.deepEqual(result.values[0].value, [{ client: 'ACME', trade: 'BUY' }]);
  assert.deepEqual(result.values[0].tableAudit.issues, []);
});

test('rejects fabricated source cells and tracks metered audit failures', async () => {
  const result = await extractChunkedDocument({
    text: 'Pen', fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }] }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { name: 'Pen' } }], metrics }),
    extractEvidence: async () => ({ evidence: [{ id: 'r0', quote: 'Pen' }], metrics }),
    auditTable: async () => ({ uncertain: false, rows: [{ quote: 'Pen', cells: [{ key: 'name', quote: 'Invented' }] }], metrics }),
  });
  assert.deepEqual(result.values[0].tableAudit.issues, [
    { code: 'audit_indeterminate', chunkIndex: 0, rowIndex: 0 },
    { code: 'column_unverified', rowIndex: 0, columnKey: 'name' },
  ]);
  const failure = new Error('invalid response');
  failure.processingMetrics = metrics;
  const failed = await extractChunkedDocument({
    text: 'Pen', fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }] }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { name: 'Pen' } }], metrics }),
    extractEvidence: async () => { throw failure; },
    auditTable: async () => { throw failure; },
  });
  assert.equal(failed.metrics.totalTokens, 6);
  assert.deepEqual(failed.values[0].value, [{ name: 'Pen' }]);
  assert.deepEqual(failed.values[0].tableAudit.issues.map((issue) => issue.code), ['evidence_unavailable', 'audit_unavailable']);
});

test('audits selected chunks with no extracted rows and flags failed audits', async () => {
  const text = `${'x'.repeat(3999)}\n| Pen |\n`;
  const audited = [];
  const result = await extractChunkedDocument({
    text, fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }] }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [], metrics }),
    extractEvidence: async () => { throw new Error('not called'); },
    auditTable: async (_, chunk) => {
      audited.push(chunk.index);
      if (chunk.index === 0) throw new Error('provider failed');
      return { uncertain: false, rows: [{ quote: '| Pen |', cells: [{ key: 'name', quote: 'Pen' }] }], metrics };
    },
  });
  assert.deepEqual(audited, [0, 1]);
  assert.deepEqual(result.values[0].value, []);
  assert.deepEqual(result.values[0].tableAudit.issues, [
    { code: 'audit_unavailable', chunkIndex: 0 },
    { code: 'possible_missing_row', chunkIndex: 1 },
  ]);
});

test('reports uncertainty for other Markdown tables and ambiguous OCR rather than claiming completeness', async () => {
  const text = '| Name |\n| --- |\n| Pen |\n\n| Other |\n| --- |\n| Ink |';
  const result = await extractChunkedDocument({
    text, fields: [{ key: 'items', label: 'Items', type: 'table', columns: [{ key: 'name' }] }],
    createIndex: fakeIndex([0]).create,
    extractChunk: async () => ({ value: [{ value: { name: 'Pen' } }], metrics }),
    extractEvidence: async () => ({ evidence: [{ id: 'r0', quote: '| Pen |' }], metrics }),
    auditTable: async () => ({ uncertain: true, rows: [{
      quote: '| Pen |', cells: [{ key: 'name', quote: 'Pen', columnIndex: 0 }],
    }], metrics }),
  });
  assert.ok(result.values[0].tableAudit.issues.some((issue) => issue.code === 'audit_indeterminate'));
  assert.ok(!result.values[0].tableAudit.issues.some((issue) => issue.code === 'possible_missing_row'));
});
