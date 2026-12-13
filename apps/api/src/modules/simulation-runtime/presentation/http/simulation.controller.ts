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
import type {
  StartSimulationResponse,
  PauseSimulationResponse,
  StopSimulationResponse,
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

@ApiBearerAuth()
@ApiTags('simulation')
@ApiUnauthorizedResponse({
  description: 'A valid access JWT is required',
})
@ApiForbiddenResponse({
  description: 'Owner role required',
})
@ApiBadRequestResponse({
  description: 'Invalid path',
})
@ApiConflictResponse({
  description: 'Simulation is busy, transition is invalid, or state update conflict',
})
@ApiInternalServerErrorResponse({
  description: 'Internal simulation error',
})
@ApiServiceUnavailableResponse({
  description: 'Simulation state store is unavailable',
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
    description:
      'Creates a new simulation from idle, resumes a paused simulation, or returns the existing running simulation.',
  })
  @ApiOkResponse({
    description: 'Simulation is running',
    type: StartSimulationResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Warehouse or warehouse map was not found',
  })
  @ApiUnprocessableEntityResponse({
    description: 'Simulation initialization failed',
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
    description:
      'Pauses a running simulation while preserving its state. An already paused simulation is unchanged.',
  })
  @ApiOkResponse({
    description: 'Simulation is paused',
    type: PauseSimulationResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Warehouse was not found',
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
    description: 'Stops the simulation and removes its state. An idle simulation is unchanged.',
  })
  @ApiOkResponse({
    description: 'Simulation is idle',
    type: StopSimulationResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Warehouse was not found',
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
