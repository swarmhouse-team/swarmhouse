export type StartSimulationInput = Readonly<{
  warehouseId: string;
  actorUserId: string;
}>;

export type StartSimulationResult = Readonly<{
  warehouseId: string;
  runId: string;
  status: 'running';
}>;
