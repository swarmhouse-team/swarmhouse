import { ActorUserId } from '../../../../common/auth/actor-user-id.decorator';

import { Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';

import {
  ApiBearerAuth,
  ApiUnauthorizedResponse,
  ApiForbiddenResponse,
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiInternalServerErrorResponse,
  ApiServiceUnavailableResponse,
  ApiUnprocessableEntityResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { createZodDto } from 'nestjs-zod';

import {
  apiErrorSchema,
  API_ERROR_CODES,
  type StartSimulationResponse,
  type PauseSimulationResponse,
  type StopSimulationResponse,
} from '@robots/shared';

import { StartSimulation } from '../../application/commands/start-simulation/start-simulation.use-case';
import { PauseSimulation } from '../../application/commands/pause-simulation/pause-simulation.use-case';
import { StopSimulation } from '../../application/commands/stop-simulation/stop-simulation.use-case';

import {
  WarehousePathParamsDto,
  StartSimulationResponseDto,
  PauseSimulationResponseDto,
  StopSimulationResponseDto,
} from './simulation-http.dto';

class SimulationApiErrorDto extends createZodDto(apiErrorSchema) {}

@ApiBearerAuth()
@ApiTags('simulation')
@ApiUnauthorizedResponse({
  type: SimulationApiErrorDto,
  description: 'A valid access JWT is required',
})
@ApiForbiddenResponse({
  type: SimulationApiErrorDto,
  description: 'Owner role required',
})
@ApiBadRequestResponse({
  type: SimulationApiErrorDto,
  description: 'Invalid warehouse UUID',
})
@ApiInternalServerErrorResponse({
  type: SimulationApiErrorDto,
  description: `${API_ERROR_CODES.INTERNAL_ERROR}: Internal simulation error. Internal error details are not exposed.`,
})
@ApiServiceUnavailableResponse({
  type: SimulationApiErrorDto,
  description:
    'SERVICE_UNAVAILABLE: Simulation state store is unavailable or the result of a store operation could not be confirmed.',
})
@Controller('warehouses/:warehouseId/simulation')
export class SimulationController {
  constructor(
    private readonly startSimulation: StartSimulation,
    private readonly pauseSimulation: PauseSimulation,
    private readonly stopSimulation: StopSimulation,
  ) {}

  @Post('start')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Start or resume the simulation',
    description: [
      'Allowed transitions:',
      '- idle → running: creates a new simulation using the current warehouse map.',
      '- paused → running: resumes the existing simulation, preserving its run ID and state.',
      '- running → running: returns the existing running simulation when its execution has an active heartbeat.',
      '',
      'Forbidden transitions:',
      '- error → running',
      '- interrupted → running',
      '',
      'To start from error or interrupted, first call Stop to return to idle, then call Start.',
      'A running execution without a matching active heartbeat is marked as interrupted when detected and cannot be resumed.',
      'Start does not reset corrupt simulation state. Use Stop to reset it.',
    ].join('\n'),
  })
  @ApiOkResponse({
    description: 'Simulation is running',
    type: StartSimulationResponseDto,
  })
  @ApiNotFoundResponse({
    type: SimulationApiErrorDto,
    description: 'WAREHOUSE_NOT_FOUND or MAP_NOT_FOUND',
  })
  @ApiConflictResponse({
    type: SimulationApiErrorDto,
    description: [
      'SIMULATION_BUSY: The warehouse lock could not be acquired within the allowed time.',
      'SIMULATION_INVALID_TRANSITION: Start is not allowed from error or interrupted.',
      'SIMULATION_STATE_CONFLICT: The simulation state changed, the lock was lost, or execution ownership could no longer be confirmed.',
    ].join('\n\n'),
  })
  @ApiUnprocessableEntityResponse({
    type: SimulationApiErrorDto,
    description:
      'SIMULATION_INITIALIZATION_FAILED: A new simulation could not be initialized from the warehouse map.',
  })
  start(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<StartSimulationResponse> {
    return this.startSimulation.execute({
      actorUserId,
      warehouseId: params.warehouseId,
    });
  }

  @Post('pause')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Pause the simulation',
    description: [
      'Allowed transitions:',
      '- running → paused: stops the current execution while preserving the simulation state.',
      '- paused → paused: idempotent operation; the existing state is unchanged.',
      '',
      'Forbidden transitions:',
      '- idle → paused',
      '- error → paused',
      '- interrupted → paused',
      '',
      'A running execution without a matching active heartbeat is marked as interrupted when detected instead of being paused.',
      'To recover from error or interrupted, call Stop, then Start.',
      'Pause does not reset corrupt simulation state.',
    ].join('\n'),
  })
  @ApiOkResponse({
    description: 'Simulation is paused',
    type: PauseSimulationResponseDto,
  })
  @ApiNotFoundResponse({
    type: SimulationApiErrorDto,
    description: 'WAREHOUSE_NOT_FOUND: Warehouse was not found',
  })
  @ApiConflictResponse({
    type: SimulationApiErrorDto,
    description: [
      'SIMULATION_BUSY: The warehouse lock could not be acquired within the allowed time.',
      'SIMULATION_INVALID_TRANSITION: Pause is not allowed from idle, error, or interrupted.',
      'SIMULATION_STATE_CONFLICT: The simulation state changed, the lock was lost, or execution ownership could no longer be confirmed.',
    ].join('\n\n'),
  })
  pause(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<PauseSimulationResponse> {
    return this.pauseSimulation.execute({
      actorUserId,
      warehouseId: params.warehouseId,
    });
  }

  @Post('stop')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Stop the simulation',
    description: [
      'Allowed transitions:',
      '- running → idle',
      '- paused → idle',
      '- error → idle',
      '- interrupted → idle',
      '- idle → idle: idempotent operation.',
      '',
      'Stop removes the persisted simulation state and heartbeat. A subsequent Start creates a new simulation.',
      'Stop also safely resets confirmed corrupt simulation state under the warehouse lock.',
      'Temporary store unavailability is not treated as state corruption.',
      'There are no forbidden lifecycle transitions for Stop.',
    ].join('\n'),
  })
  @ApiOkResponse({
    description: 'Simulation is idle',
    type: StopSimulationResponseDto,
  })
  @ApiNotFoundResponse({
    type: SimulationApiErrorDto,
    description: 'WAREHOUSE_NOT_FOUND: Warehouse was not found',
  })
  @ApiConflictResponse({
    type: SimulationApiErrorDto,
    description: [
      'SIMULATION_BUSY: The warehouse lock could not be acquired within the allowed time.',
      'SIMULATION_STATE_CONFLICT: The simulation state changed or the lock was lost before the state could be removed.',
    ].join('\n\n'),
  })
  stop(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<StopSimulationResponse> {
    return this.stopSimulation.execute({
      actorUserId,
      warehouseId: params.warehouseId,
    });
  }
}
