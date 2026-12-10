function normalized(value) {
  if (value === null || value === undefined || typeof value === 'object') return '';
  return String(value).normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
}

function isContextValue(field, rowIndex, columnKey) {
  return (field.contextEvidence || []).some((entry) =>
    entry.columnKey === columnKey && entry.rowIndexes.includes(rowIndex));
}

function locateCells(field, findCandidates, sameRow) {
  if (field.type !== 'table' || !Array.isArray(field.value)) return [];
  const candidateCache = new Map();
  const rows = field.value.map((row, rowIndex) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return [];
    return Object.entries(row).flatMap(([columnKey, value]) => {
      const text = normalized(value);
      if (!text || isContextValue(field, rowIndex, columnKey)) return [];
      if ((field.tableAudit?.issues || []).some((issue) =>
        issue.rowIndex === rowIndex && (!issue.columnKey || issue.columnKey === columnKey) &&
        ['evidence_unavailable', 'row_unverified', 'column_unverified', 'cell_mismatch'].includes(issue.code))) return [];
      const evidence = field.sourceEvidence?.[rowIndex];
      if (evidence === null) return [];
      if (evidence && !normalized(evidence.quote).includes(text)) return [];
      if (!candidateCache.has(text)) candidateCache.set(text, findCandidates(text));
      return [{ rowIndex, columnKey, text, candidates: candidateCache.get(text) }];
    });
  });
  const cells = rows.flat();
  const valueCounts = new Map();
  for (const cell of cells) valueCounts.set(cell.text, (valueCounts.get(cell.text) || 0) + 1);
  const located = cells.flatMap((cell) => {
    let candidates = cell.candidates;
    const anchors = rows[cell.rowIndex].filter((other) =>
      other !== cell && other.candidates.length === 1 &&
      valueCounts.get(other.text) === 1);
    if (anchors.length) {
      candidates = candidates.filter((candidate) =>
        anchors.some((anchor) => sameRow(candidate, anchor.candidates[0])));
    } else if (candidates.length !== 1 || valueCounts.get(cell.text) !== 1) {
      return [];
    }
    return candidates.length === 1
      ? [{ rowIndex: cell.rowIndex, columnKey: cell.columnKey, ...candidates[0].location }]
      : [];
  });
  const locationKey = (entry) => JSON.stringify(entry.boundingBoxes || entry.cellReferences);
  const locationCounts = new Map();
  for (const entry of located) {
    const key = locationKey(entry);
    locationCounts.set(key, (locationCounts.get(key) || 0) + 1);
  }
  return located.filter((entry) => locationCounts.get(locationKey(entry)) === 1);
}

function spatialCellLocations(field, items) {
  const findCandidates = (target) => {
    const matches = [];
    for (let start = 0; start < items.length; start += 1) {
      let text = '';
      const parts = [];
      for (let end = start; end < Math.min(items.length, start + 30); end += 1) {
        const item = items[end];
        if (parts.length && !sameSpatialRow(parts[0], item)) break;
        text = [text, normalized(item.text)].filter(Boolean).join(' ');
        parts.push(item);
        if (text === target) {
          const left = Math.min(...parts.map((part) => part.x));
          const top = Math.min(...parts.map((part) => part.y));
          const right = Math.max(...parts.map((part) => part.x + part.width));
          const bottom = Math.max(...parts.map((part) => part.y + part.height));
          const box = { page: item.page, x: left, y: top, width: right - left, height: bottom - top };
          matches.push({ ...box, location: { boundingBoxes: [box] } });
          break;
        }
        if (!text || !target.startsWith(text)) break;
      }
    }
    return matches.filter((match, index) => matches.findIndex((other) =>
      other.page === match.page && Math.abs(other.x - match.x) < 0.001 &&
      Math.abs(other.y - match.y) < 0.001 && Math.abs(other.width - match.width) < 0.001 &&
      Math.abs(other.height - match.height) < 0.001) === index);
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
  return locateCells(field, (target) => cells.filter((cell) => normalized(cell.value) === target),
    (a, b) => a.sheetIndex === b.sheetIndex && a.row === b.row);
}

module.exports = { spatialCellLocations, workbookCellLocations };
