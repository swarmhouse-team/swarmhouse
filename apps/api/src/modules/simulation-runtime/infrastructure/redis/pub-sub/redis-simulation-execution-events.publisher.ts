import type {
  SimulationExecution,
  SimulationExecutionEventsPublisher,
} from '../../../application/ports';

import type { SimulationExecutionStoppedEvent } from './simulation-execution-stopped.event';

type RedisPublisherClient = {
  publish(channel: string, message: string): Promise<number>;
};

export class RedisSimulationExecutionEventsPublisher implements SimulationExecutionEventsPublisher {
  constructor(
    private readonly getClient: () => Promise<RedisPublisherClient>,
    private readonly channel: string,
  ) {}

  async publishStopped(execution: SimulationExecution): Promise<void> {
    const event: SimulationExecutionStoppedEvent = {
      type: 'SIMULATION_EXECUTION_STOPPED',
      warehouseId: execution.warehouseId,
      id: execution.id,
      executionId: execution.executionId,
      ownerInstanceId: execution.ownerInstanceId,
    };

    const client = await this.getClient();

    await client.publish(this.channel, JSON.stringify(event));
  }
}
