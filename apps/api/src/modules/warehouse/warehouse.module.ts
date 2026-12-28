import { StationReferences } from './application/station-references';
import {
  GetStationsForTaskHandler,
  STATION_MAP_READER,
} from './application/queries/get-stations-for-task.handler';
import { AuthModule } from '../../auth/auth.module';
import { PrismaWarehouseInvitationRepository } from './infrastructure/prisma/repositories/prisma-warehouse-invitation.repository';
import { PrismaWarehouseMemberRepository } from './infrastructure/prisma/repositories/prisma-warehouse-member.repository';
import { PrismaWarehouseUserRepository } from './infrastructure/prisma/repositories/prisma-warehouse-user.repository';
import { WarehouseAccess } from './application/warehouse-access';
import { Module } from '@nestjs/common';

import { CacheModule } from '../../cache/cache.module';
import { CachePort } from '../../cache/application/ports/cache.port';
import { NestjsLogger, provideLogger } from '../../common/infrastructure/nestjs-logger';
import { SystemClock } from '../../common/infrastructure/system-clock';
import { UuidV7IdGenerator } from '../../common/infrastructure/uuid-v7-id-generator';
import { TransactionModule } from '../../common/transaction.module';
import { Transaction } from '../../common/application/transaction';
import { PrismaTransaction } from '../../common/infrastructure/prisma-transaction';
import { CreateWarehouse } from './application/commands/create-warehouse/create-warehouse.use-case';
import { ChangeWarehouseMemberRole } from './application/commands/change-warehouse-member-role/change-warehouse-member-role.use-case';
import { DeleteWarehouse } from './application/commands/delete-warehouse/delete-warehouse.use-case';
import { InviteWarehouseMember } from './application/commands/invite-warehouse-member/invite-warehouse-member.use-case';
import { RemoveWarehouseMember } from './application/commands/remove-warehouse-member/remove-warehouse-member.use-case';
import { RevokeWarehouseInvitation } from './application/commands/revoke-warehouse-invitation/revoke-warehouse-invitation.use-case';
import { ListWarehouseMembers } from './application/queries/list-warehouse-members/list-warehouse-members.use-case';
import { EditWarehouseMap } from './application/commands/edit-warehouse-map/edit-warehouse-map.use-case';
import { UpdateWarehouse } from './application/commands/update-warehouse/update-warehouse.use-case';
import { GetWarehouseMap } from './application/queries/get-warehouse-map/get-warehouse-map.use-case';
import { GetWarehouse } from './application/queries/get-warehouse/get-warehouse.use-case';
import { ListWarehouses } from './application/queries/list-warehouses/list-warehouses.use-case';
import { PrismaWarehouseMapRepository } from './infrastructure/prisma/repositories/prisma-warehouse-map.repository';
import { PrismaWarehouseRepository } from './infrastructure/prisma/repositories/prisma-warehouse.repository';
import { SocketIoWarehouseNotifier } from './infrastructure/realtime/socket-io-warehouse-notifier';
import { WarehouseRealtimeModule } from '../warehouse-realtime/warehouse-realtime.module';
import { WarehouseMapsController } from './presentation/http/warehouse-maps.controller';
import { WarehouseMembersController } from './presentation/http/warehouse-members.controller';
import { WarehousesController } from './presentation/http/warehouses.controller';
import { WarehouseGateway } from './presentation/realtime/warehouse.gateway';
import { WarehouseLifecycleLock } from './application/ports/system/warehouse-lifecycle-lock';
import { PrismaWarehouseLifecycleLock } from './infrastructure/prisma/prisma-warehouse-lifecycle-lock';
import { SimulationStateModule } from '../simulation-runtime/simulation-state.module';
import { SimulationStateStore } from '../simulation-runtime/application/ports';
import { SimulationLockService } from '../simulation-runtime/application/services';

/** Warehouse HTTP, the `/warehouse` socket, and the use cases behind them. */
@Module({
  imports: [
    AuthModule,
    TransactionModule,
    CacheModule,
    WarehouseRealtimeModule,
    SimulationStateModule,
  ],
  controllers: [WarehousesController, WarehouseMapsController, WarehouseMembersController],
  exports: [WarehouseAccess, GetWarehouseMap, WarehouseLifecycleLock],
  providers: [
    StationReferences,
    GetStationsForTaskHandler,
    { provide: STATION_MAP_READER, useExisting: PrismaWarehouseMapRepository },
    {
      provide: PrismaWarehouseMemberRepository,
      inject: [PrismaTransaction],
      useFactory: (tx: PrismaTransaction) => new PrismaWarehouseMemberRepository(tx),
    },
    {
      provide: PrismaWarehouseInvitationRepository,
      inject: [PrismaTransaction],
      useFactory: (tx: PrismaTransaction) => new PrismaWarehouseInvitationRepository(tx),
    },
    {
      provide: WarehouseAccess,
      inject: [PrismaWarehouseMemberRepository],
      useFactory: (members: PrismaWarehouseMemberRepository) => new WarehouseAccess(members),
    },
    {
      provide: UuidV7IdGenerator,
      inject: [],
      useFactory: () => new UuidV7IdGenerator(),
    },
    provideLogger('WarehouseApplication'),
    {
      provide: SystemClock,
      inject: [],
      useFactory: () => new SystemClock(),
    },
    {
      provide: PrismaWarehouseRepository,
      inject: [PrismaTransaction],
      useFactory: (transaction: PrismaTransaction) => new PrismaWarehouseRepository(transaction),
    },
    {
      provide: WarehouseLifecycleLock,
      inject: [PrismaTransaction],
      useFactory: (transaction: PrismaTransaction): WarehouseLifecycleLock =>
        new PrismaWarehouseLifecycleLock(transaction),
    },
    {
      provide: PrismaWarehouseMapRepository,
      inject: [PrismaTransaction],
      useFactory: (transaction: PrismaTransaction) => new PrismaWarehouseMapRepository(transaction),
    },
    {
      provide: CreateWarehouse,
      inject: [
        PrismaWarehouseMemberRepository,
        Transaction,
        PrismaWarehouseRepository,
        PrismaWarehouseMapRepository,
        UuidV7IdGenerator,
        SystemClock,
        NestjsLogger,
      ],
      useFactory: (
        members: PrismaWarehouseMemberRepository,
        transaction: Transaction,
        warehouses: PrismaWarehouseRepository,
        maps: PrismaWarehouseMapRepository,
        ids: UuidV7IdGenerator,
        clock: SystemClock,
        logger: NestjsLogger,
      ) => new CreateWarehouse(members, transaction, warehouses, maps, ids, clock, logger),
    },
    {
      provide: GetWarehouse,
      inject: [WarehouseAccess, Transaction, PrismaWarehouseRepository, CachePort],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        warehouses: PrismaWarehouseRepository,
        cache: CachePort,
      ) => new GetWarehouse(access, transaction, warehouses, cache),
    },
    {
      provide: ListWarehouses,
      inject: [PrismaWarehouseRepository],
      useFactory: (warehouses: PrismaWarehouseRepository) => new ListWarehouses(warehouses),
    },
    {
      provide: GetWarehouseMap,
      inject: [WarehouseAccess, PrismaWarehouseMapRepository],
      useFactory: (access: WarehouseAccess, maps: PrismaWarehouseMapRepository) =>
        new GetWarehouseMap(access, maps),
    },
    {
      provide: EditWarehouseMap,
      inject: [
        WarehouseAccess,
        Transaction,
        PrismaWarehouseMapRepository,
        UuidV7IdGenerator,
        NestjsLogger,
        SocketIoWarehouseNotifier,
        StationReferences,
      ],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        maps: PrismaWarehouseMapRepository,
        ids: UuidV7IdGenerator,
        logger: NestjsLogger,
        notifier: SocketIoWarehouseNotifier,
        references: StationReferences,
      ) => new EditWarehouseMap(access, transaction, maps, ids, logger, notifier, references),
    },
    {
      provide: UpdateWarehouse,
      inject: [
        WarehouseAccess,
        Transaction,
        PrismaWarehouseRepository,
        SystemClock,
        CachePort,
        NestjsLogger,
        SocketIoWarehouseNotifier,
      ],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        warehouses: PrismaWarehouseRepository,
        clock: SystemClock,
        cache: CachePort,
        logger: NestjsLogger,
        notifier: SocketIoWarehouseNotifier,
      ) => new UpdateWarehouse(access, transaction, warehouses, clock, cache, logger, notifier),
    },
    {
      provide: DeleteWarehouse,
      inject: [
        WarehouseAccess,
        Transaction,
        PrismaWarehouseRepository,
        PrismaWarehouseMapRepository,
        CachePort,
        NestjsLogger,
        SocketIoWarehouseNotifier,
        SimulationLockService,
        WarehouseLifecycleLock,
        SimulationStateStore,
      ],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        warehouses: PrismaWarehouseRepository,
        maps: PrismaWarehouseMapRepository,
        cache: CachePort,
        logger: NestjsLogger,
        notifier: SocketIoWarehouseNotifier,
        simulationLock: SimulationLockService,
        warehouseLock: WarehouseLifecycleLock,
        simulationStore: SimulationStateStore,
      ): DeleteWarehouse =>
        new DeleteWarehouse(
          access,
          transaction,
          warehouses,
          maps,
          cache,
          logger,
          notifier,
          simulationLock,
          warehouseLock,
          simulationStore,
        ),
    },
    {
      provide: ListWarehouseMembers,
      inject: [
        WarehouseAccess,
        PrismaWarehouseMemberRepository,
        PrismaWarehouseInvitationRepository,
      ],
      useFactory: (
        access: WarehouseAccess,
        members: PrismaWarehouseMemberRepository,
        invitations: PrismaWarehouseInvitationRepository,
      ) => new ListWarehouseMembers(access, members, invitations),
    },
    {
      provide: PrismaWarehouseUserRepository,
      inject: [PrismaTransaction],
      useFactory: (tx: PrismaTransaction) => new PrismaWarehouseUserRepository(tx),
    },
    {
      provide: InviteWarehouseMember,
      inject: [
        WarehouseAccess,
        Transaction,
        PrismaWarehouseMemberRepository,
        PrismaWarehouseInvitationRepository,
        PrismaWarehouseUserRepository,
        UuidV7IdGenerator,
        SystemClock,
      ],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        members: PrismaWarehouseMemberRepository,
        invitations: PrismaWarehouseInvitationRepository,
        users: PrismaWarehouseUserRepository,
        ids: UuidV7IdGenerator,
        clock: SystemClock,
      ) => new InviteWarehouseMember(access, transaction, members, invitations, users, ids, clock),
    },
    {
      provide: RevokeWarehouseInvitation,
      inject: [WarehouseAccess, Transaction, PrismaWarehouseInvitationRepository],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        invitations: PrismaWarehouseInvitationRepository,
      ) => new RevokeWarehouseInvitation(access, transaction, invitations),
    },
    {
      provide: ChangeWarehouseMemberRole,
      inject: [WarehouseAccess, Transaction, PrismaWarehouseMemberRepository],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        members: PrismaWarehouseMemberRepository,
      ) => new ChangeWarehouseMemberRole(access, transaction, members),
    },
    {
      provide: RemoveWarehouseMember,
      inject: [WarehouseAccess, Transaction, PrismaWarehouseMemberRepository],
      useFactory: (
        access: WarehouseAccess,
        transaction: Transaction,
        members: PrismaWarehouseMemberRepository,
      ) => new RemoveWarehouseMember(access, transaction, members),
    },
    SocketIoWarehouseNotifier,
    WarehouseGateway,
  ],
})
export class WarehouseModule {}
