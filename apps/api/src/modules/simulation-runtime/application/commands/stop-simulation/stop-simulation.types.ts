export type StopSimulationInput = Readonly<{
  warehouseId: string;
  actorUserId: string;
}>;

export type StopSimulationResult = Readonly<{
  warehouseId: string;
  status: 'idle';
}>;
