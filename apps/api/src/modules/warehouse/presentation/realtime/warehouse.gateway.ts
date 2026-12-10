import { AuthService } from '../../../../auth/auth.service';
import { Inject, Injectable } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
} from '@nestjs/websockets';
import {
  API_ERROR_CODES,
  SOCKET_MAX_HTTP_BUFFER_BYTES,
  WAREHOUSE_REALTIME_EVENTS,
  WAREHOUSE_SOCKET_NAMESPACE,
  warehouseMapEditPayloadSchema,
  warehouseSubscribePayloadSchema,
  type ApiError,
  type WarehouseAck,
  type WarehouseMapEditAck,
} from '@robots/shared';
import type { Namespace, Server, Socket } from 'socket.io';
import { ZodError } from 'zod';

import type { LoggerPort } from '../../../../common/application/logger.port';
import { mapThrownError } from '../../../../common/http/map-thrown-error';
import { NestjsLogger } from '../../../../common/infrastructure/nestjs-logger';
import { EditWarehouseMap } from '../../application/commands/edit-warehouse-map/edit-warehouse-map.use-case';
import { GetWarehouse } from '../../application/queries/get-warehouse/get-warehouse.use-case';
import { normalizeId } from '../../domain/vo/id';
import { WarehouseRoomPublisher } from '../../../warehouse-realtime/warehouse-room.publisher';
import {
  warehousePayloadBytes,
  warehouseRoom,
} from '../../../warehouse-realtime/warehouse-socket.constants';
import { WarehouseSubscriptionBook } from '../../../warehouse-realtime/warehouse-subscription.book';
import { toEditWarehouseMapAckData } from './edit-warehouse-map-ack';

const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Socket.IO namespace `/warehouse`.
 * Membership is not permission to edit. Publishing stays in the use cases.
 */
@Injectable()
@WebSocketGateway({ namespace: WAREHOUSE_SOCKET_NAMESPACE })
export class WarehouseGateway implements OnGatewayInit, OnGatewayDisconnect {
  constructor(
    private readonly auth: AuthService,
    private readonly getWarehouse: GetWarehouse,
    private readonly editWarehouseMap: EditWarehouseMap,
    private readonly publisher: WarehouseRoomPublisher,
    private readonly subscriptions: WarehouseSubscriptionBook,
    @Inject(NestjsLogger) private readonly logger: LoggerPort,
  ) {}

  afterInit(server: Server | Namespace): void {
    server.use((socket, next) => {
      const token: unknown = socket.handshake.auth.token;
      if (typeof token !== 'string' || !token) return next(new Error('Unauthorized'));
      void this.auth.verifyAccessToken(token).then(
        ({ sub, exp }) => {
          socket.data.actorUserId = sub;
          socket.data.expiresAt = exp * 1000;
          next();
        },
        () => next(new Error('Unauthorized')),
      );
    });
    this.publisher.attach(server);
  }

  handleConnection(socket: Socket): void {
    const expiresAt: number = socket.data.expiresAt;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const checkExpiry = () => {
      const remaining = expiresAt - Date.now();
      if (remaining <= 0) {
        socket.disconnect(true);
        return;
      }
      timer = setTimeout(checkExpiry, Math.min(remaining, MAX_TIMEOUT_MS));
    };
    socket.once('disconnect', () => clearTimeout(timer));
    checkExpiry();
  }

  handleDisconnect(client: Socket): void {
    this.subscriptions.disconnect(client.id);
  }

  onApplicationShutdown(): void {
    this.publisher.detach();
  }

  @SubscribeMessage(WAREHOUSE_REALTIME_EVENTS.subscribe)
  subscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<WarehouseAck> {
    return this.changeSubscription(client, payload, 'subscribe');
  }

  @SubscribeMessage(WAREHOUSE_REALTIME_EVENTS.unsubscribe)
  unsubscribe(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<WarehouseAck> {
    return this.changeSubscription(client, payload, 'unsubscribe');
  }

  @SubscribeMessage(WAREHOUSE_REALTIME_EVENTS.mapEdit)
  async edit(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: unknown,
  ): Promise<WarehouseMapEditAck> {
    const parsed = this.parse(payload, warehouseMapEditPayloadSchema);
    if (!parsed.ok) {
      return parsed.ack;
    }

    try {
      const mapId = normalizeId(parsed.value.mapId);
      const result = await this.editWarehouseMap.execute({
        actorUserId: client.data.actorUserId,
        mapId,
        expectedVersion: parsed.value.expectedVersion,
        operation: parsed.value.operation,
      });
      return { ok: true, data: toEditWarehouseMapAckData(result) };
    } catch (error) {
      return { ok: false, error: this.commandError(error) };
    }
  }

  private async changeSubscription(
    client: Socket,
    payload: unknown,
    action: 'subscribe' | 'unsubscribe',
  ): Promise<WarehouseAck> {
    const parsed = this.parse(payload, warehouseSubscribePayloadSchema);
    if (!parsed.ok) {
      return parsed.ack;
    }

    let warehouseId: string;
    try {
      warehouseId = normalizeId(parsed.value.warehouseId);
    } catch (error) {
      return { ok: false, error: apiErrorFrom(error) };
    }

    const room = warehouseRoom(warehouseId);
    if (action === 'unsubscribe') {
      return this.subscriptions.unsubscribe(
        client.id,
        warehouseId,
        async () => {
          await client.leave(room);
        },
        () => client.connected,
      );
    }

    return this.subscriptions.subscribe(
      client.id,
      warehouseId,
      async () => {
        try {
          await this.getWarehouse.execute({ warehouseId, actorUserId: client.data.actorUserId });
          return { ok: true };
        } catch (error) {
          const mapped = mapThrownError(error);
          if (mapped && mapped.status < 500) {
            return { ok: false, error: { code: mapped.body.code, message: mapped.body.message } };
          }
          this.logger.error('warehouse.realtime.subscribe_failed', {
            errorClass: error instanceof Error ? error.name : 'UnknownError',
            warehouseId,
          });
          return {
            ok: false,
            error: { code: API_ERROR_CODES.INTERNAL_ERROR, message: 'Internal server error' },
          };
        }
      },
      async () => {
        await client.join(room);
      },
      async () => {
        await client.leave(room);
      },
      () => client.connected,
    );
  }

  private parse<T>(
    payload: unknown,
    schema: { parse: (value: unknown) => T },
  ): { ok: true; value: T } | { ok: false; ack: { ok: false; error: ApiError } } {
    try {
      if (warehousePayloadBytes(payload) > SOCKET_MAX_HTTP_BUFFER_BYTES) {
        return {
          ok: false,
          ack: {
            ok: false,
            error: { code: API_ERROR_CODES.BAD_REQUEST, message: 'Payload is too large' },
          },
        };
      }
    } catch {
      return {
        ok: false,
        ack: {
          ok: false,
          error: { code: API_ERROR_CODES.BAD_REQUEST, message: 'Payload is too large' },
        },
      };
    }

    try {
      return { ok: true, value: schema.parse(payload) };
    } catch (error) {
      if (error instanceof ZodError) {
        return { ok: false, ack: { ok: false, error: apiErrorFrom(error) } };
      }
      return {
        ok: false,
        ack: {
          ok: false,
          error: { code: API_ERROR_CODES.BAD_REQUEST, message: 'Payload is invalid' },
        },
      };
    }
  }

  private commandError(error: unknown): ApiError {
    const apiError = apiErrorFrom(error);
    if (apiError.code === API_ERROR_CODES.INTERNAL_ERROR) {
      this.logger.error('warehouse.realtime.command_failed', {
        errorClass: error instanceof Error ? error.name : 'UnknownError',
      });
    }
    return apiError;
  }
}

function apiErrorFrom(error: unknown): ApiError {
  return (
    mapThrownError(error)?.body ?? {
      code: API_ERROR_CODES.INTERNAL_ERROR,
      message: 'Internal server error',
    }
  );
}
