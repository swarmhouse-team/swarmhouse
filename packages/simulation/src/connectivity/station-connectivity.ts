import type { Grid } from '../contracts';

export function getCommonStationComponentIds(
  grid: Grid,
  firstStationId: string,
  secondStationId: string,
): ReadonlySet<number> | undefined {
  const { stationComponents } = grid.connectivity;

  if (
    !Object.hasOwn(stationComponents, firstStationId) ||
    !Object.hasOwn(stationComponents, secondStationId)
  ) {
    return undefined;
  }

  const firstComponents = stationComponents[firstStationId];
  const secondComponents = stationComponents[secondStationId];

  if (!firstComponents || !secondComponents) {
    return undefined;
  }

  const secondComponentSet = new Set(secondComponents);
  const commonComponents = new Set<number>();

  for (const componentId of firstComponents) {
    if (secondComponentSet.has(componentId)) {
      commonComponents.add(componentId);
    }
  }

  return commonComponents;
}

export function areStationsConnected(
  grid: Grid,
  firstStationId: string,
  secondStationId: string,
): boolean | undefined {
  const commonComponents = getCommonStationComponentIds(grid, firstStationId, secondStationId);

  if (commonComponents === undefined) {
    return undefined;
  }

  return commonComponents.size > 0;
}
