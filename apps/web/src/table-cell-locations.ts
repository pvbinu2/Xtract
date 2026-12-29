import { ExtractedValue } from './types';

type Locations = NonNullable<ExtractedValue['cellLocations']>;

export function isUnlocatedTableCell(value: unknown, locations: Locations | undefined, rowIndex: number, columnKey: string): boolean {
  if (value === undefined || value === null || String(value).trim() === '') return false;
  const location = locations?.find((item) => item.rowIndex === rowIndex && item.columnKey === columnKey);
  return !location?.boundingBoxes?.length && !location?.cellReferences?.length;
}

export function removeTableCellLocation(locations: Locations, rowIndex: number, columnKey: string): Locations {
  return locations.filter((location) => location.rowIndex !== rowIndex || location.columnKey !== columnKey);
}

export function removeTableRowLocations(locations: Locations, rowIndex: number): Locations {
  return locations.filter((location) => location.rowIndex !== rowIndex)
    .map((location) => location.rowIndex > rowIndex ? { ...location, rowIndex: location.rowIndex - 1 } : location);
}
