const { splitDocumentText } = require('./extractionChunks');
const { createChunkIndex } = require('./chunkRetrieval');

function addMetrics(total, next) {
  total.model = next.model || total.model;
  for (const key of ['inputTokens', 'outputTokens', 'totalTokens', 'estimatedCostUsd']) {
    total[key] += Number(next[key] || 0);
  }
}

function evidenceFor(chunk, quote, from = 0) {
  if (typeof quote !== 'string' || !quote.trim()) throw new Error('Extracted value is missing source evidence.');
  const offset = chunk.text.indexOf(quote, from);
  if (offset < 0) throw new Error('Extracted source evidence was not found in the document chunk.');
  return { start: chunk.start + offset, end: chunk.start + offset + quote.length, quote };
}

function hasValue(value) {
  return value !== undefined && value !== null && (typeof value !== 'string' || value.trim() !== '');
}

class TableContextValidationError extends Error {
  constructor(field, chunk, reason) {
    super(`Invalid table context evidence for ${field.key} (chunk ${chunk.index + 1}): ${reason}`);
    this.reason = reason;
  }
}

function validateTableContextCandidates(field, columns, chunk, candidates, onInvalid) {
  const fail = (reason) => { throw new TableContextValidationError(field, chunk, reason); };
  if (!Array.isArray(candidates)) {
    if (!onInvalid) fail('expected a candidates array');
    onInvalid('expected a candidates array');
    return [];
  }
  const columnKeys = new Set(columns.map((column) => column.key));
  const validate = (candidate) => {
    if (!candidate || !columnKeys.has(candidate.key) || !hasValue(candidate.value) ||
      !['string', 'number', 'boolean'].includes(typeof candidate.value) ||
      (typeof candidate.value === 'number' && !Number.isFinite(candidate.value))) {
      fail('candidate has an invalid column key or value');
    }
    const quote = candidate.evidence;
    if (typeof quote !== 'string' || !quote.trim() || !chunk.text.includes(quote)) {
      fail('evidence must be an exact quote from the target chunk');
    }
    const value = String(candidate.value).trim();
    if (!quote.includes(value) || !/[\p{L}\p{N}]/u.test(quote.replace(value, ''))) {
      fail('evidence must include the exact value and its identifying label');
    }
    if (/[\r\n]/.test(quote)) fail('evidence must be contained in one line');
    const evidence = evidenceFor(chunk, quote);
    const relativeStart = evidence.start - chunk.start;
    const lineStart = chunk.text.lastIndexOf('\n', relativeStart - 1) + 1;
    const nextLine = chunk.text.indexOf('\n', relativeStart);
    const line = chunk.text.slice(lineStart, nextLine < 0 ? undefined : nextLine);
    if (line.trimStart().startsWith('|')) fail('evidence must not be a table row');
    return { key: candidate.key, value: candidate.value, evidence };
  };
  // With onInvalid, a bad candidate is skipped so one bad quote cannot fail the document.
  return candidates.flatMap((candidate) => {
    try {
      return [validate(candidate)];
    } catch (error) {
      if (!onInvalid || !(error instanceof TableContextValidationError)) throw error;
      onInvalid(error.reason);
      return [];
    }
  });
}

// Second pass: ask for exact source quotes for already-extracted values, one chunk at a time.
async function attachEvidence({ scalars, tables, extractEvidence, evidenceSliceSize, batchSize, metrics, log }) {
  const tasks = new Map();
  const taskFor = (chunk) => {
    if (!tasks.has(chunk.index)) tasks.set(chunk.index, { chunk, scalars: [], rows: new Map() });
    return tasks.get(chunk.index);
  };
  for (const item of scalars) taskFor(item.candidate.chunk).scalars.push(item);
  for (const group of tables) {
    group.candidates.forEach((candidate, rowIndex) => {
      const task = taskFor(candidate.chunk);
      if (!task.rows.has(group.field.key)) task.rows.set(group.field.key, []);
      task.rows.get(group.field.key).push({ candidate, rowIndex });
    });
  }
  const list = [...tasks.values()].sort((a, b) => a.chunk.index - b.chunk.index);
  log(`Extracting evidence (chunks=${list.length}).`);
  const runTask = async (task) => {
    const { chunk } = task;
    const request = async (items) => {
      const result = await extractEvidence(chunk, items);
      addMetrics(metrics, result.metrics);
      const quotes = new Map();
      for (const entry of Array.isArray(result.evidence) ? result.evidence : []) {
        if (entry && typeof entry.id === 'string') quotes.set(entry.id, entry.quote);
      }
      return quotes;
    };
    if (task.scalars.length) {
      const quotes = await request(task.scalars.map(({ field, candidate }, i) => ({
        id: `s${i}`, type: 'scalar', key: field.key, value: candidate.value,
      })));
      task.scalars.forEach(({ candidate }, i) => { candidate.evidence = evidenceFor(chunk, quotes.get(`s${i}`)); });
    }
    for (const [key, rows] of task.rows) {
      let from = 0;
      for (let offset = 0; offset < rows.length; offset += evidenceSliceSize) {
        const slice = rows.slice(offset, offset + evidenceSliceSize);
        const quotes = await request(slice.map(({ candidate }, i) => ({
          id: `r${i}`, type: 'row', key, value: candidate.value,
        })));
        slice.forEach(({ candidate }, i) => {
          candidate.evidence = evidenceFor(chunk, quotes.get(`r${i}`), from);
          from = candidate.evidence.end - chunk.start;
        });
      }
    }
  };
  for (let offset = 0; offset < list.length; offset += batchSize) {
    const results = await Promise.allSettled(list.slice(offset, offset + batchSize).map(runTask));
    const failure = results.find((result) => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
  for (const group of tables) group.value.sourceEvidence = group.candidates.map((candidate) => candidate.evidence);
  log('Extracted evidence.');
}

async function extractChunkedDocument({ text, fields, indexOptions, extractChunk, extractTableContext, extractEvidence, evidenceSliceSize = 40, batchSize = 2, createIndex = createChunkIndex, log = () => {} }) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 16) {
    throw new RangeError('Chunk extraction batch size must be an integer between 1 and 16.');
  }
  const chunks = splitDocumentText(text);
  if (!chunks.length) throw new Error('Prepared document text is empty.');
  log(`Chunk extraction started (chunkCount=${chunks.length}, fieldCount=${fields.length}, batchSize=${batchSize}, index=${indexOptions?.index || 'custom'}).`);
  for (const chunk of chunks) {
    let before = Math.max(0, chunk.start - 200);
    let after = Math.min(text.length, chunk.end + 200);
    if (before && /[\uDC00-\uDFFF]/.test(text[before]) && /[\uD800-\uDBFF]/.test(text[before - 1])) before -= 1;
    if (after < text.length && /[\uD800-\uDBFF]/.test(text[after - 1]) && /[\uDC00-\uDFFF]/.test(text[after])) after += 1;
    chunk.contextBefore = text.slice(before, chunk.start);
    chunk.contextAfter = text.slice(chunk.end, after);
  }
  if (fields.some((field) => field.type === 'table')) {
    for (const line of text.split('\n')) {
      if (line.trimStart().startsWith('|') && line.length > 4000) {
        throw new Error('A Markdown table row exceeds the chunk size.');
      }
    }
    const headers = [...text.matchAll(/^\s*(\|[^\n]+\|)\s*\n\s*(\|[\s:|-]+\|)[ \t]*$/gm)]
      .map((match) => ({ start: match.index, text: `${match[1]}\n${match[2]}` }));
    let headerIndex = -1;
    for (const chunk of chunks) {
      while (headerIndex + 1 < headers.length && headers[headerIndex + 1].start < chunk.start) headerIndex += 1;
      if (headerIndex >= 0 && headers[headerIndex].text.length <= 1000 && chunk.text.includes('|')) {
        chunk.tableHeader = headers[headerIndex].text;
      }
    }
  }
  const metrics = { model: '', inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostUsd: 0, processedAt: new Date() };
  const index = await createIndex(chunks, indexOptions);
  log('Chunk index created.');
  let extractionError;
  try {
    const values = [];
    const scalarFields = fields.filter((field) => field.type !== 'table');
    const tableFields = fields.filter((field) => field.type === 'table');
    const scalarCandidates = new Map(scalarFields.map((field) => [field.key, []]));
    const tableCandidates = new Map(tableFields.map((field) => [field.key, []]));

    if (scalarFields.length) {
      const query = scalarFields.map((field) => [
        field.label, field.key.replace(/_/g, ' '), field.description,
      ].filter(Boolean).join(' ')).join(' ');
      const retrieved = await index.search(query, Math.min(5, chunks.length));
      const selected = [...new Set(retrieved.flatMap((chunk) => [
        chunks[chunk.index - 1], chunk, chunks[chunk.index + 1],
      ]).filter(Boolean))].sort((a, b) => a.index - b.index);
      log(`Processing scalar fields (fieldCount=${scalarFields.length}, selectedChunks=${selected.length}).`);
      const visited = new Set();
      const allScalarKeys = new Set(scalarFields.map((field) => field.key));
      const fieldsByKey = new Map(scalarFields.map((field) => [field.key, field]));
      const processResult = (chunk, result, targetKeys = allScalarKeys) => {
        addMetrics(metrics, result.metrics);
        if (!Array.isArray(result.values)) throw new Error('Invalid scalar extraction result.');
        const seen = new Set();
        for (const extracted of result.values) {
          if (!extracted || !fieldsByKey.has(extracted.key) || seen.has(extracted.key)) {
            throw new Error('Invalid scalar field in chunk extraction result.');
          }
          seen.add(extracted.key);
          if (!hasValue(extracted.value)) continue;
          if (typeof extracted.value === 'object') throw new Error(`Invalid scalar value for ${extracted.key}.`);
          if (targetKeys.has(extracted.key)) {
            scalarCandidates.get(extracted.key).push({
              value: extracted.value,
              chunk,
              evidence: extractEvidence ? undefined : evidenceFor(chunk, extracted.evidence),
              confidence: extracted.confidence,
            });
          }
        }
        if (seen.size !== scalarFields.length) throw new Error('Scalar chunk result omitted one or more requested fields.');
      };
      const processChunks = async (items, targetKeys = allScalarKeys) => {
        for (let offset = 0; offset < items.length; offset += batchSize) {
          const batch = items.slice(offset, offset + batchSize);
          const results = await Promise.allSettled(batch.map((chunk) => {
            visited.add(chunk.index);
            log(`Processing scalar fields, chunk ${chunk.index + 1}/${chunks.length}.`);
            return Promise.resolve().then(() => extractChunk({ type: 'scalar', fields: scalarFields }, chunk));
          }));
          const failure = results.find((result) => result.status === 'rejected');
          if (failure) throw failure.reason;
          results.forEach((result, index) => processResult(batch[index], result.value, targetKeys));
        }
      };
      await processChunks(selected);
      const missingKeys = new Set(scalarFields
        .filter((field) => scalarCandidates.get(field.key).length === 0)
        .map((field) => field.key));
      if (missingKeys.size) {
        log(`No candidates in selected chunks for ${missingKeys.size} scalar field(s); scanning remaining chunks.`);
        const remaining = chunks.filter((chunk) => !visited.has(chunk.index));
        await processChunks(remaining, missingKeys);
      }
      log(`Processed scalar fields (visitedChunks=${visited.size}, missingFields=${missingKeys.size}).`);
    }

    for (const [fieldIndex, field] of tableFields.entries()) {
      const base = { key: field.key, label: field.label, type: field.type };
      const query = [
        field.label,
        field.key.replace(/_/g, ' '),
        field.description,
        ...(field.columns || []).flatMap((column) => [
          column.label,
          column.key.replace(/_/g, ' '),
          column.description,
        ]),
      ].filter(Boolean).join(' ');
      const retrieved = await index.search(query, Math.min(5, chunks.length));
      const selected = [...new Set(retrieved.flatMap((chunk) => [
        chunks[chunk.index - 1], chunk, chunks[chunk.index + 1],
      ]).filter(Boolean))].sort((a, b) => a.index - b.index);
      log(`Processing table field ${fieldIndex + 1}/${tableFields.length} (selectedChunks=${selected.length}).`);
      for (let offset = 0; offset < selected.length; offset += batchSize) {
        const batch = selected.slice(offset, offset + batchSize);
        const results = await Promise.allSettled(batch.map((chunk) => {
          log(`Processing table field ${fieldIndex + 1}/${tableFields.length}, chunk ${chunk.index + 1}/${chunks.length}.`);
          return Promise.resolve().then(() => extractChunk({ type: 'table', field }, chunk));
        }));
        const failure = results.find((result) => result.status === 'rejected');
        if (failure) throw failure.reason;
        results.forEach((result, index) => {
          const { value } = result.value;
          addMetrics(metrics, result.value.metrics);
          if (!Array.isArray(value)) throw new Error(`Invalid table extraction result for ${field.key}.`);
          let nextEvidenceOffset = 0;
          for (const row of value) {
            if (!row || typeof row.value !== 'object' || Array.isArray(row.value) || row.value === null) {
              throw new Error(`Invalid table row for ${field.key}.`);
            }
            let evidence;
            if (!extractEvidence) {
              evidence = evidenceFor(batch[index], row.evidence, nextEvidenceOffset);
              nextEvidenceOffset = evidence.end - batch[index].start;
            }
            tableCandidates.get(field.key).push({ value: row.value, evidence, chunk: batch[index] });
          }
        });
      }
      const candidates = extractEvidence
        ? tableCandidates.get(field.key)
        : tableCandidates.get(field.key).sort((a, b) => a.evidence.start - b.evidence.start);
      const rows = candidates.map((candidate) => candidate.value);
      const columns = (field.columns || []).filter((column) => rows.some((row) => !hasValue(row[column.key])));
      const contextEvidence = [];
      if (extractTableContext && columns.length && rows.length) {
        const contextChunks = [...new Set([chunks[0], ...selected])].sort((a, b) => a.index - b.index);
        const contextCandidates = new Map(columns.map((column) => [column.key, []]));
        log(`Processing table context for field ${fieldIndex + 1}/${tableFields.length} (selectedChunks=${contextChunks.length}).`);
        for (let offset = 0; offset < contextChunks.length; offset += batchSize) {
          const batch = contextChunks.slice(offset, offset + batchSize);
          const results = await Promise.allSettled(batch.map((chunk) =>
            Promise.resolve().then(() => extractTableContext(field, columns, chunk))));
          const failure = results.find((result) => result.status === 'rejected');
          if (failure) throw failure.reason;
          results.forEach((result, index) => {
            addMetrics(metrics, result.value.metrics);
            for (const candidate of validateTableContextCandidates(field, columns, batch[index], result.value.candidates,
              (reason) => log(`Dropped invalid table context candidate for ${field.key}, chunk ${batch[index].index + 1}: ${reason}.`))) {
              contextCandidates.get(candidate.key).push({ value: candidate.value, evidence: candidate.evidence });
            }
          });
        }
        for (const column of columns) {
          const found = contextCandidates.get(column.key);
          const unique = new Map(found.map((candidate) => [String(candidate.value).trim(), candidate]));
          if (unique.size !== 1) continue;
          const [normalizedValue, candidate] = unique.entries().next().value;
          if (rows.some((row) => hasValue(row[column.key]) && String(row[column.key]).trim() !== normalizedValue)) continue;
          const rowIndexes = [];
          rows.forEach((row, index) => {
            if (!hasValue(row[column.key])) {
              row[column.key] = candidate.value;
              rowIndexes.push(index);
            }
          });
          if (rowIndexes.length) contextEvidence.push({ columnKey: column.key, value: candidate.value, evidence: candidate.evidence, rowIndexes });
        }
      }
      values.push({
        ...base,
        value: rows,
        ...(extractEvidence ? {} : { sourceEvidence: candidates.map((candidate) => candidate.evidence) }),
        ...(contextEvidence.length ? { contextEvidence } : {}),
      });
    }

    const scalarUnique = new Map(scalarFields.map((field) => {
      const unique = new Map();
      for (const candidate of scalarCandidates.get(field.key)) {
        const key = JSON.stringify(candidate.value);
        if (!unique.has(key)) unique.set(key, candidate);
      }
      return [field.key, unique];
    }));
    if (extractEvidence) {
      const rowGroups = tableFields.map((field, i) => ({ field, candidates: tableCandidates.get(field.key), value: values[i] }));
      await attachEvidence({
        scalars: scalarFields.flatMap((field) => [...scalarUnique.get(field.key).values()].map((candidate) => ({ field, candidate }))),
        tables: rowGroups,
        extractEvidence, evidenceSliceSize, batchSize, metrics, log,
      });
    }
    const scalarValues = scalarFields.map((field) => {
      const base = { key: field.key, label: field.label, type: field.type };
      const unique = scalarUnique.get(field.key);
      if (unique.size > 1) {
        return { ...base, value: '', confidence: 0, needsReview: true, reviewCandidates: [...unique.values()].map(({ chunk, ...rest }) => rest) };
      }
      if (unique.size === 1) {
        const candidate = unique.values().next().value;
        return { ...base, value: candidate.value, confidence: candidate.confidence, sourceEvidence: [candidate.evidence] };
      }
      return { ...base, value: '', confidence: 0 };
    });
    const valuesByKey = new Map([...scalarValues, ...values].map((value) => [value.key, value]));
    const orderedValues = fields.map((field) => valuesByKey.get(field.key));
    return { values: orderedValues, metrics, embeddingMetrics: index.metrics };
  } catch (error) {
    extractionError = error;
    throw error;
  } finally {
    try {
      await index.close();
      log('Chunk index closed.');
    } catch (cleanupError) {
      if (extractionError) {
        throw new AggregateError([extractionError, cleanupError], 'Chunk extraction and vector cleanup both failed.');
      }
      throw cleanupError;
    }
  }
}

module.exports = { extractChunkedDocument, validateTableContextCandidates, TableContextValidationError };
