import {
  pauseSimulationResponseSchema,
  startSimulationResponseSchema,
  stopSimulationResponseSchema,
  warehousePathParamsSchema,
} from '@robots/shared';
import { createZodDto } from 'nestjs-zod';

export class WarehousePathParamsDto extends createZodDto(warehousePathParamsSchema) {}

export class StartSimulationResponseDto extends createZodDto(startSimulationResponseSchema) {}

export class PauseSimulationResponseDto extends createZodDto(pauseSimulationResponseSchema) {}

export class StopSimulationResponseDto extends createZodDto(stopSimulationResponseSchema) {}
