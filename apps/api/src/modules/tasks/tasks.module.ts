import { TasksController } from './presentation/http/tasks.controller';
import { WarehouseRealtimeModule } from '../warehouse-realtime/warehouse-realtime.module';
import {
  CountStationReferencesHandler,
  ReleaseStationReferencesHandler,
} from './infrastructure/station-reference.handlers';
import { Module } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { TransactionModule } from '../../common/transaction.module';
import { Transaction } from '../../common/application/transaction';
import { UuidV7IdGenerator } from '../../common/infrastructure/uuid-v7-id-generator';
import { PrismaTransaction } from '../../common/infrastructure/prisma-transaction';
import { WarehouseModule, WarehouseAccess } from '../warehouse/public';
import { CreateTask } from './application/create-task';
import { DeleteTask } from './application/delete-task';
import { ListTasks } from './application/list-tasks';
import { TaskRepository } from './application/task.repository';
import { PrismaTaskRepository } from './infrastructure/prisma-task.repository';

@Module({
  imports: [WarehouseRealtimeModule, WarehouseModule, TransactionModule],
  controllers: [TasksController],
  providers: [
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
      inject: [WarehouseAccess, Transaction, TaskRepository, QueryBus, UuidV7IdGenerator],
      useFactory: (
        access: WarehouseAccess,
        tx: Transaction,
        tasks: TaskRepository,
        queries: QueryBus,
        ids: UuidV7IdGenerator,
      ) => new CreateTask(access, tx, tasks, queries, ids),
    },
    {
      provide: DeleteTask,
      inject: [WarehouseAccess, Transaction, TaskRepository],
      useFactory: (access: WarehouseAccess, tx: Transaction, tasks: TaskRepository) =>
        new DeleteTask(access, tx, tasks),
    },
    {
      provide: ListTasks,
      inject: [WarehouseAccess, TaskRepository],
      useFactory: (access: WarehouseAccess, tasks: TaskRepository) => new ListTasks(access, tasks),
    },
  ],
})
export class TasksModule {}
