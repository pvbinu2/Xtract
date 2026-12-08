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
