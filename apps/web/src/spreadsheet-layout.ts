export function spreadsheetAxis(count: number, defaultSize: number, sizes: Record<number, number>) {
  const changes = Object.entries(sizes)
    .map(([index, size]) => ({ index: Number(index), difference: size - defaultSize }))
    .filter((change) => change.index >= 0 && change.index < count && change.difference !== 0)
    .sort((a, b) => a.index - b.index);
  const prefix = [0];
  for (const change of changes) prefix.push(prefix[prefix.length - 1] + change.difference);

  function offset(index: number) {
    let low = 0;
    let high = changes.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (changes[middle].index < index) low = middle + 1;
      else high = middle;
    }
    return index * defaultSize + prefix[low];
  }

  function indexAt(position: number) {
    let low = 0;
    let high = count;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (offset(middle + 1) <= position) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  function visible(position: number, extent: number) {
    const start = Math.max(0, indexAt(Math.max(0, position)) - 1);
    const end = Math.min(count, indexAt(Math.max(0, position + extent)) + 2);
    return Array.from({ length: Math.max(0, end - start) }, (_, index) => start + index);
  }

  return { offset, size: (index: number) => sizes[index] ?? defaultSize, visible };
}

export function spreadsheetCenteredScroll(
  start: { row: number; column: number },
  end: { row: number; column: number },
  rowCount: number,
  columnCount: number,
  rowAxis: ReturnType<typeof spreadsheetAxis>,
  columnAxis: ReturnType<typeof spreadsheetAxis>,
  viewport: { width: number; height: number },
) {
  const top = Math.min(start.row, end.row);
  const bottom = Math.max(start.row, end.row);
  const left = Math.min(start.column, end.column);
  const right = Math.max(start.column, end.column);
  if (![top, bottom, left, right].every(Number.isSafeInteger) ||
      top < 0 || left < 0 || bottom >= rowCount || right >= columnCount ||
      viewport.width <= 0 || viewport.height <= 0) return null;

  const rowHeaderWidth = 52;
  const columnHeaderHeight = 32;
  const center = (startOffset: number, endOffset: number, header: number, extent: number, total: number) =>
    Math.min(Math.max(0, header + total - extent), Math.max(0, (startOffset + endOffset) / 2 - (extent - header) / 2));
  return {
    top: center(rowAxis.offset(top), rowAxis.offset(bottom + 1), columnHeaderHeight, viewport.height, rowAxis.offset(rowCount)),
    left: center(columnAxis.offset(left), columnAxis.offset(right + 1), rowHeaderWidth, viewport.width, columnAxis.offset(columnCount)),
  };
}
