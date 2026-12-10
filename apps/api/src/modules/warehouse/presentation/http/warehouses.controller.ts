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
} from '@nestjs/swagger';
import type {
  CreateWarehouseResponse,
  GetWarehouseMapResponse,
  GetWarehouseResponse,
  ListWarehousesResponse,
  RenameWarehouseResponse,
} from '@robots/shared';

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

@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'A valid access JWT is required' })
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

  @ApiForbiddenResponse({ description: 'Owner role required' })
  @Delete(':warehouseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a warehouse' })
  @ApiNoContentResponse({ description: 'The warehouse was deleted; there is no body' })
  @ApiBadRequestResponse({ description: 'Invalid path' })
  @ApiNotFoundResponse({ description: 'Warehouse was not found' })
  async remove(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehousePathParamsDto,
  ): Promise<void> {
    await this.deleteWarehouse.execute({ actorUserId, warehouseId: params.warehouseId });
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
