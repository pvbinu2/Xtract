import { ExtractedValue } from './types';

type Locations = NonNullable<ExtractedValue['cellLocations']>;

export function removeTableCellLocation(locations: Locations, rowIndex: number, columnKey: string): Locations {
  return locations.filter((location) => location.rowIndex !== rowIndex || location.columnKey !== columnKey);
}

export function removeTableRowLocations(locations: Locations, rowIndex: number): Locations {
  return locations.filter((location) => location.rowIndex !== rowIndex)
    .map((location) => location.rowIndex > rowIndex ? { ...location, rowIndex: location.rowIndex - 1 } : location);
}
