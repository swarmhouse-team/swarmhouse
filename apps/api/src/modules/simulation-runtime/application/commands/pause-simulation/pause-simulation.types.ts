export type PauseSimulationInput = Readonly<{
  warehouseId: string;
  actorUserId: string;
}>;

export type PauseSimulationResult = Readonly<{
  warehouseId: string;
  runId: string;
  status: 'paused';
}>;
