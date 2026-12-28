import { ReorderTasks } from './application/commands/reorder-tasks/reorder-tasks.use-case';
import { TaskNotifier } from './application/ports/system/task-notifier';
import { SocketIoTaskNotifier } from './infrastructure/realtime/socket-io-task-notifier';
import { TasksController } from './presentation/http/tasks.controller';
import { WarehouseRealtimeModule } from '../warehouse-realtime/warehouse-realtime.module';
import {
  CountStationReferencesHandler,
  ReleaseStationReferencesHandler,
} from './infrastructure/prisma/handlers/station-reference.handlers';
import { Module } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { TransactionModule } from '../../common/transaction.module';
import { Transaction } from '../../common/application/transaction';
import { UuidV7IdGenerator } from '../../common/infrastructure/uuid-v7-id-generator';
import { PrismaTransaction } from '../../common/infrastructure/prisma-transaction';
import { WarehouseModule, WarehouseAccess } from '../warehouse/public';
import { CreateTask } from './application/commands/create-task/create-task.use-case';
import { DeleteTask } from './application/commands/delete-task/delete-task.use-case';
import { ListTasks } from './application/queries/list-tasks/list-tasks.use-case';
import { TaskRepository } from './application/ports/repositories/task.repository';
import { PrismaTaskRepository } from './infrastructure/prisma/repositories/prisma-task.repository';

@Module({
  imports: [WarehouseRealtimeModule, WarehouseModule, TransactionModule],
  controllers: [TasksController],
  providers: [
    { provide: TaskNotifier, useClass: SocketIoTaskNotifier },
    CountStationReferencesHandler,
    ReleaseStationReferencesHandler,
    UuidV7IdGenerator,
    {
      provide: TaskRepository,
      inject: [PrismaTransaction],
      useFactory: (tx: PrismaTransaction) => new PrismaTaskRepository(tx),
    },
    {
      provide: CreateTask,
      inject: [
        WarehouseAccess,
        Transaction,
        TaskRepository,
        QueryBus,
        UuidV7IdGenerator,
        TaskNotifier,
      ],
      useFactory: (
        access: WarehouseAccess,
        tx: Transaction,
        tasks: TaskRepository,
        queries: QueryBus,
        ids: UuidV7IdGenerator,
        notifier: TaskNotifier,
      ) => new CreateTask(access, tx, tasks, queries, ids, notifier),
    },
    {
      provide: ReorderTasks,
      inject: [WarehouseAccess, Transaction, TaskRepository, TaskNotifier],
      useFactory: (
        access: WarehouseAccess,
        tx: Transaction,
        tasks: TaskRepository,
        notifier: TaskNotifier,
      ) => new ReorderTasks(access, tx, tasks, notifier),
    },
    {
      provide: DeleteTask,
      inject: [WarehouseAccess, Transaction, TaskRepository, TaskNotifier],
      useFactory: (
        access: WarehouseAccess,
        tx: Transaction,
        tasks: TaskRepository,
        notifier: TaskNotifier,
      ) => new DeleteTask(access, tx, tasks, notifier),
    },
    {
      provide: ListTasks,
      inject: [WarehouseAccess, TaskRepository],
      useFactory: (access: WarehouseAccess, tasks: TaskRepository) => new ListTasks(access, tasks),
    },
  ],
})
export class TasksModule {}
