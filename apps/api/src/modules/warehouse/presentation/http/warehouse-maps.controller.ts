import { ActorUserId } from '../../../../common/auth/actor-user-id.decorator';
import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiUnauthorizedResponse,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiInternalServerErrorResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import type { EditWarehouseMapResponse } from '@robots/shared';

import { EditWarehouseMap } from '../../application/commands/edit-warehouse-map/edit-warehouse-map.use-case';
import { EditWarehouseMapDto, WarehouseMapPathParamsDto } from './warehouse-http.dto';
import { toWarehouseMapBody } from './warehouse-map.body';

@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'A valid access JWT is required' })
@ApiTags('warehouse-maps')
@Controller('maps')
export class WarehouseMapsController {
  constructor(private readonly editWarehouseMap: EditWarehouseMap) {}

  @ApiForbiddenResponse({ description: 'Owner role required' })
  @Post(':mapId/operations')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Edit the map with one operation' })
  @ApiOkResponse({ description: 'The operation was applied or was a no-op' })
  @ApiBadRequestResponse({ description: 'Invalid path or body' })
  @ApiNotFoundResponse({ description: 'Warehouse map was not found' })
  @ApiConflictResponse({
    description:
      'MAP_VERSION_CONFLICT: reload the map. For STATION_IN_USE, show details[].params.count and retry removeStation with the original expectedVersion, confirm: true and details[].params.confirmationToken. Ask again if the token is stale.',
  })
  @ApiUnprocessableEntityResponse({ description: 'The operation broke a map rule' })
  @ApiInternalServerErrorResponse({ description: 'Stored map data is corrupted' })
  async edit(
    @ActorUserId() actorUserId: string,
    @Param() params: WarehouseMapPathParamsDto,
    @Body() body: EditWarehouseMapDto,
  ): Promise<EditWarehouseMapResponse> {
    const result = await this.editWarehouseMap.execute({
      actorUserId,
      mapId: params.mapId,
      expectedVersion: body.expectedVersion,
      operation: body.operation,
    });
    const map = toWarehouseMapBody(result.snapshot, result.version);

    if (result.createdId === undefined) {
      return { changed: result.changed, map };
    }

    return { changed: result.changed, createdId: result.createdId, map };
  }
}
