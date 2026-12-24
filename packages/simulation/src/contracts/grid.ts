import type { Position } from './position';

export type Station = {
  id: string;
  serviceCells: readonly Position[];
};

export type Grid = {
  width: number;
  height: number;
  obstacles: readonly Position[];
  stations: readonly Station[];
};

export type ConnectivityIndex = {
  readonly componentIds: readonly number[];
  readonly componentCount: number;
  readonly stationComponents: Readonly<Record<string, readonly number[]>>;
};

export type SimulationGrid = Grid & {
  readonly connectivity: ConnectivityIndex;
};
