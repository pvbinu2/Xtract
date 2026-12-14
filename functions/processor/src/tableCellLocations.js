function normalized(value) {
  if (value === null || value === undefined || typeof value === 'object') return '';
  return String(value).normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function currencyNumber(value) {
  const match = /^([+-]?)\$?([+-]?)(\d[\d,]*(?:\.\d+)?)$/.exec(value.replace(/\s+/g, ''));
  if (!match || (match[1] && match[2])) return null;
  return `${match[1] || match[2]}${match[3]}`;
}

function matchQuality(target, text) {
  if (target === text) return 0;
  const targetNumber = currencyNumber(target);
  const textNumber = currencyNumber(text);
  if (targetNumber && textNumber && targetNumber === textNumber && (target.includes('$') || text.includes('$'))) return 1;
  if (targetNumber) {
    for (const match of text.matchAll(/[+-]?\$?[+-]?\d[\d,]*(?:\.\d+)?/g)) {
      const before = text[match.index - 1] || '';
      const after = text[match.index + match[0].length] || '';
      if (/[\p{L}\p{N}.,/%+-]/u.test(before) || /[\p{L}\p{N}.,/%]/u.test(after)) continue;
      if (target === match[0] || (targetNumber === currencyNumber(match[0]) &&
        (target.includes('$') || match[0].includes('$')))) return 2;
    }
    return -1;
  }
  let offset = text.indexOf(target);
  while (offset !== -1) {
    const before = text[offset - 1] || '';
    const after = text[offset + target.length] || '';
    if (!/[\p{L}\p{N}]/u.test(before) && !/[\p{L}\p{N}]/u.test(after)) return 2;
    offset = text.indexOf(target, offset + 1);
  }
  return -1;
}

function locateCells(field, findCandidates, sameRow) {
  if (field.type !== 'table' || !Array.isArray(field.value)) return [];
  const candidateCache = new Map();
  const candidatesFor = (text) => {
    if (!candidateCache.has(text)) candidateCache.set(text, findCandidates(text));
    return candidateCache.get(text);
  };
  const evidenceAnchor = (evidence) => {
    const text = normalized(evidence?.quote);
    if (!text) return null;
    const exact = candidatesFor(text).filter((candidate) => candidate.quality === 0);
    return exact.length === 1 ? exact[0] : null;
  };
  const rows = field.value.map((row, rowIndex) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
    return Object.entries(row).flatMap(([columnKey, value]) => {
      const text = normalized(value);
      if (!text) return [];
      return [{ rowIndex, columnKey, text, candidates: candidatesFor(text) }];
    });
  });
  const cells = rows.flat();
  const valueCounts = new Map();
  for (const cell of cells) valueCounts.set(cell.text, (valueCounts.get(cell.text) || 0) + 1);
  const located = cells.flatMap((cell) => {
    let candidates = cell.candidates;
    const context = (field.contextEvidence || []).find((entry) =>
      entry.columnKey === cell.columnKey && entry.rowIndexes.includes(cell.rowIndex));
    const invalidEvidence = (field.tableAudit?.issues || []).some((issue) =>
      issue.rowIndex === cell.rowIndex && (!issue.columnKey || issue.columnKey === cell.columnKey) &&
      ['evidence_unavailable', 'row_unverified', 'column_unverified', 'cell_mismatch'].includes(issue.code));
    const evidence = evidenceAnchor(context?.evidence) ||
      (!invalidEvidence && evidenceAnchor(field.sourceEvidence?.[cell.rowIndex]));
    const evidenced = evidence ? candidates.filter((candidate) => sameRow(candidate, evidence)) : [];
    const anchors = rows[cell.rowIndex].filter((other) =>
      other !== cell && other.candidates.length === 1 &&
      valueCounts.get(other.text) === 1);
    const anchored = candidates.filter((candidate) =>
      anchors.some((anchor) => sameRow(candidate, anchor.candidates[0])));
    if (evidenced.length) candidates = evidenced;
    else if (anchored.length) candidates = anchored;
    const best = candidates.reduce((selected, candidate) =>
      !selected || candidate.quality < selected.quality ? candidate : selected, null);
    return best
      ? [{ rowIndex: cell.rowIndex, columnKey: cell.columnKey, ...best.location }]
      : [];
  });
  return located;
}

function spatialCellLocations(field, items, fallbackItems = []) {
  const orderedItems = (sourceItems) => {
    const sorted = [...sourceItems].sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
    const lines = [];
    for (const item of sorted) {
      const line = lines.at(-1);
      if (line && sameSpatialRow(line[0], item)) line.push(item);
      else lines.push([item]);
    }
    return lines.flatMap((line) => line.sort((a, b) => a.x - b.x));
  };
  const ordered = orderedItems(items);
  const fallback = orderedItems(fallbackItems);
  const matchesIn = (target, sourceItems) => {
    const matches = [];
    const prefix = (value) => /^[+\-$\d,. ]+$/u.test(value) ? value.replace(/[$\s]/g, '') : value;
    for (let start = 0; start < sourceItems.length; start += 1) {
      let text = '';
      const parts = [];
      for (let end = start; end < Math.min(sourceItems.length, start + 30); end += 1) {
        const item = sourceItems[end];
        if (parts.length && !sameSpatialRow(parts[0], item)) break;
        text = [text, normalized(item.text)].filter(Boolean).join(' ');
        parts.push(item);
        const quality = matchQuality(target, text);
        if (quality !== -1) {
          const left = Math.min(...parts.map((part) => part.x));
          const top = Math.min(...parts.map((part) => part.y));
          const right = Math.max(...parts.map((part) => part.x + part.width));
          const bottom = Math.max(...parts.map((part) => part.y + part.height));
          const box = { page: item.page, x: left, y: top, width: right - left, height: bottom - top };
          matches.push({ ...box, quality, location: { boundingBoxes: [box] } });
          break;
        }
        if (!text || !prefix(target).startsWith(prefix(text))) break;
      }
    }
    return matches.filter((match, index) => matches.findIndex((other) =>
      other.page === match.page && Math.abs(other.x - match.x) < 0.001 &&
      Math.abs(other.y - match.y) < 0.001 && Math.abs(other.width - match.width) < 0.001 &&
      Math.abs(other.height - match.height) < 0.001) === index);
  };
  const findCandidates = (target) => {
    const matches = matchesIn(target, ordered);
    return matches.length || !fallback.length ? matches : matchesIn(target, fallback);
  };
  return locateCells(field, findCandidates, sameSpatialRow);
}

function sameSpatialRow(a, b) {
  return a.page === b.page && Math.abs((a.y + a.height / 2) - (b.y + b.height / 2)) <=
    Math.max(a.height, b.height) * 0.6;
}

function workbookCellLocations(field, workbook) {
  const cells = workbook.sheets.flatMap((sheet) => sheet.cells.map((cell) => ({
    ...cell,
    sheetIndex: sheet.index,
    location: { cellReferences: [{ sheetIndex: sheet.index, sheetName: sheet.name, startCell: cell.address, endCell: cell.address }] },
  })));
  return locateCells(field, (target) => cells.flatMap((cell) => {
    const text = normalized(cell.value);
    const quality = matchQuality(target, text);
    return quality !== -1 ? [{ ...cell, quality }] : [];
  }),
    (a, b) => a.sheetIndex === b.sheetIndex && a.row === b.row);
}

module.exports = { spatialCellLocations, workbookCellLocations };
