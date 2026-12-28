import { ActorUserId } from '../../../../common/auth/actor-user-id.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
  ApiConflictResponse,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';

import {
  apiErrorSchema,
  API_ERROR_CODES,
  type CreateWarehouseResponse,
  type GetWarehouseMapResponse,
  type GetWarehouseResponse,
  type ListWarehousesResponse,
  type RenameWarehouseResponse,
} from '@robots/shared';

import { createZodDto } from 'nestjs-zod';

import { CreateWarehouse } from '../../application/commands/create-warehouse/create-warehouse.use-case';
import { DeleteWarehouse } from '../../application/commands/delete-warehouse/delete-warehouse.use-case';
import { UpdateWarehouse } from '../../application/commands/update-warehouse/update-warehouse.use-case';
import { GetWarehouseMap } from '../../application/queries/get-warehouse-map/get-warehouse-map.use-case';
import { GetWarehouse } from '../../application/queries/get-warehouse/get-warehouse.use-case';
import { ListWarehouses } from '../../application/queries/list-warehouses/list-warehouses.use-case';
import {
  CreateWarehouseDto,
  RenameWarehouseDto,
  WarehousePathParamsDto,
} from './warehouse-http.dto';
import { toWarehouseMapBody } from './warehouse-map.body';

class WarehouseApiErrorDto extends createZodDto(apiErrorSchema) {}

@ApiBearerAuth()
@ApiUnauthorizedResponse({
  type: WarehouseApiErrorDto,
  description: 'A valid access JWT is required',
})
@ApiTags('warehouses')
@Controller('warehouses')
export class WarehousesController {
  constructor(
    private readonly createWarehouse: CreateWarehouse,
    private readonly updateWarehouse: UpdateWarehouse,
    private readonly deleteWarehouse: DeleteWarehouse,
    private readonly getWarehouseMap: GetWarehouseMap,
    private readonly getWarehouse: GetWarehouse,
    private readonly listWarehouses: ListWarehouses,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List warehouses' })
  @ApiOkResponse({ description: 'Warehouses with the current user’s role, without map content' })
  list(@ActorUserId() actorUserId: string): Promise<ListWarehousesResponse> {
    return this.listWarehouses.execute({ actorUserId });
  }

  @Get(':warehouseId')
  @ApiOperation({ summary: 'Read warehouse metadata' })
  @ApiOkResponse({ description: 'Warehouse metadata without the map' })
  @ApiBadRequestResponse({ description: 'Invalid path' })
  @ApiNotFoundResponse({ description: 'Warehouse was not found' })
  get(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<GetWarehouseResponse> {
    return this.getWarehouse.execute({ actorUserId, warehouseId: params.warehouseId });
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Create a warehouse' })
  @ApiCreatedResponse({ description: 'The warehouse and an empty map were created' })
  @ApiBadRequestResponse({ description: 'Invalid request body' })
  @ApiUnprocessableEntityResponse({ description: 'The name failed the domain check' })
  create(
    @ActorUserId() actorUserId: string,
    @Body() body: CreateWarehouseDto,
  ): Promise<CreateWarehouseResponse> {
    return this.createWarehouse.execute({ actorUserId, name: body.name });
  }

  @ApiForbiddenResponse({ description: 'Owner role required' })
  @Patch(':warehouseId')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rename a warehouse' })
  @ApiOkResponse({ description: 'The warehouse was renamed' })
  @ApiBadRequestResponse({ description: 'Invalid path or body' })
  @ApiNotFoundResponse({ description: 'Warehouse was not found' })
  @ApiUnprocessableEntityResponse({ description: 'The name failed the domain check' })
  rename(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
    @Body() body: RenameWarehouseDto,
  ): Promise<RenameWarehouseResponse> {
    return this.updateWarehouse.execute({
      actorUserId,
      warehouseId: params.warehouseId,
      name: body.name,
    });
  }

  @ApiForbiddenResponse({
    type: WarehouseApiErrorDto,
    description: 'Owner role required',
  })
  @Delete(':warehouseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete a warehouse',
    description: [
      'Deletes the warehouse and its map only when the simulation is idle.',
      'Deletion is forbidden when the simulation is running, paused, in error, or interrupted.',
      'Call Stop to return the simulation to idle before deleting the warehouse.',
      'Deletion is also rejected when the simulation state is corrupt or cannot be read.',
    ].join('\n'),
  })
  @ApiNoContentResponse({
    description: 'The warehouse was deleted; there is no body',
  })
  @ApiBadRequestResponse({
    type: WarehouseApiErrorDto,
    description: 'Invalid warehouse UUID',
  })
  @ApiNotFoundResponse({
    type: WarehouseApiErrorDto,
    description: 'WAREHOUSE_NOT_FOUND: Warehouse was not found',
  })
  @ApiConflictResponse({
    type: WarehouseApiErrorDto,
    description: [
      'WAREHOUSE_SIMULATION_ACTIVE: The simulation is not idle. Stop the simulation before deleting the warehouse.',
      'SIMULATION_BUSY: The warehouse lock could not be acquired within the allowed time.',
    ].join('\n\n'),
  })
  @ApiServiceUnavailableResponse({
    type: WarehouseApiErrorDto,
    description: 'SERVICE_UNAVAILABLE: Simulation state store is unavailable.',
  })
  @ApiInternalServerErrorResponse({
    type: WarehouseApiErrorDto,
    description: `${API_ERROR_CODES.INTERNAL_ERROR}: Corrupt simulation state or another internal error.`,
  })
  async remove(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<void> {
    await this.deleteWarehouse.execute({
      actorUserId,
      warehouseId: params.warehouseId,
    });
  }

  @Get(':warehouseId/map')
  @ApiOperation({ summary: 'Read the warehouse map' })
  @ApiOkResponse({ description: 'Flat map body' })
  @ApiBadRequestResponse({ description: 'Invalid path' })
  @ApiNotFoundResponse({ description: 'Warehouse map was not found' })
  @ApiInternalServerErrorResponse({ description: 'Stored map data is corrupted' })
  async getMap(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<GetWarehouseMapResponse> {
    const result = await this.getWarehouseMap.execute({
      actorUserId,
      warehouseId: params.warehouseId,
    });
    return toWarehouseMapBody(result.snapshot, result.version);
  }
}
