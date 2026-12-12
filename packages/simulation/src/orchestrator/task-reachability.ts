import type { Grid, Position, Station } from '../contracts';

import { isAnyPositionReachable } from '../routing';

export function getDeliverablePickupCells(
  grid: Grid,
  pickupStation: Station,
  deliveryStation: Station,
): readonly Position[] {
  return pickupStation.serviceCells.filter((position) =>
    isAnyPositionReachable(grid, position, deliveryStation.serviceCells),
  );
}
