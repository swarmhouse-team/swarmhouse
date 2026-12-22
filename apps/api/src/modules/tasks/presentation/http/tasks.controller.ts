import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import {
  ApiTags,
  ApiServiceUnavailableResponse,
  ApiBearerAuth,
  ApiUnauthorizedResponse,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOperation,
  ApiBody,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { createZodDto } from 'nestjs-zod';
import {
  reorderTasksRequestSchema,
  apiErrorSchema,
  createTaskRequestSchema,
  taskSchema,
  listTasksQuerySchema,
  listTasksResponseSchema,
  taskCollectionParamsSchema,
  taskPathParamsSchema,
  type Task,
  type ListTasksResponse,
} from '@robots/shared';
import { ActorUserId } from '../../../../common/auth/actor-user-id.decorator';
import { ReorderTasks } from '../../application/commands/reorder-tasks/reorder-tasks.use-case';
import { CreateTask } from '../../application/commands/create-task/create-task.use-case';
import { DeleteTask } from '../../application/commands/delete-task/delete-task.use-case';
import { ListTasks } from '../../application/queries/list-tasks/list-tasks.use-case';

class ReorderTasksDto extends createZodDto(reorderTasksRequestSchema) {}
class TaskCollectionParamsDto extends createZodDto(taskCollectionParamsSchema) {}
class TaskPathParamsDto extends createZodDto(taskPathParamsSchema) {}
class CreateTaskDto extends createZodDto(createTaskRequestSchema) {}
class ListTasksQueryDto extends createZodDto(listTasksQuerySchema) {}
class TaskDto extends createZodDto(taskSchema) {}
class TaskListDto extends createZodDto(listTasksResponseSchema) {}
class TaskApiErrorDto extends createZodDto(apiErrorSchema) {}

@ApiTags('tasks')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: TaskApiErrorDto, description: 'A valid access JWT is required' })
@Controller('warehouses/:id/tasks')
export class TasksController {
  constructor(
    private readonly reorderTasks: ReorderTasks,
    private readonly createTask: CreateTask,
    private readonly deleteTask: DeleteTask,
    private readonly listTasks: ListTasks,
  ) {}
  @Post()
  @ApiOperation({
    summary: 'Plan a task between two stations',
    description:
      'Owner only. Reuse the same idempotencyKey and route for the same owner within a warehouse to retrieve the existing task. Deleting the task releases its key.',
  })
  @ApiBody({ type: CreateTaskDto })
  @ApiCreatedResponse({ type: TaskDto, description: 'Task created' })
  @ApiOkResponse({ type: TaskDto, description: 'Idempotent replay' })
  @ApiBadRequestResponse({
    type: TaskApiErrorDto,
    description: 'Invalid path or body, including TASK_SAME_STATIONS',
  })
  @ApiForbiddenResponse({ type: TaskApiErrorDto, description: 'Owner role required' })
  @ApiNotFoundResponse({
    type: TaskApiErrorDto,
    description: 'Warehouse not found or STATION_NOT_FOUND',
  })
  @ApiConflictResponse({
    type: TaskApiErrorDto,
    description: 'IDEMPOTENCY_KEY_CONFLICT: the key is in use for a different route',
  })
  @ApiServiceUnavailableResponse({
    type: TaskApiErrorDto,
    description: 'Concurrent changes prevented task creation. Retry with the same key.',
  })
  async create(
    @ActorUserId() actorUserId: string,
    @Param() params: TaskCollectionParamsDto,
    @Body() body: CreateTaskDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Task> {
    const { task, created } = await this.createTask.execute({
      ...body,
      actorUserId,
      warehouseId: params.id,
    });
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return task;
  }

  @Put('order')
  @ApiOperation({
    summary: 'Reorder the complete task queue or a page',
    description:
      'Omit offset for the full queue. For a page, supply its zero-based GET offset and 1–100 IDs in desired order. The IDs must match that window. Positions may have gaps.',
  })
  @ApiBody({ type: ReorderTasksDto })
  @ApiOkResponse({
    type: TaskListDto,
    description: 'Reordered items and total warehouse task count',
  })
  @ApiBadRequestResponse({ type: TaskApiErrorDto, description: 'Invalid or duplicate task IDs' })
  @ApiForbiddenResponse({ type: TaskApiErrorDto, description: 'Owner role required' })
  @ApiNotFoundResponse({ type: TaskApiErrorDto, description: 'Warehouse not found' })
  @ApiConflictResponse({
    type: TaskApiErrorDto,
    description: 'TASK_ORDER_CONFLICT: reload the queue and retry',
  })
  reorder(
    @ActorUserId() actorUserId: string,
    @Param() params: TaskCollectionParamsDto,
    @Body() body: ReorderTasksDto,
  ): Promise<ListTasksResponse> {
    return this.reorderTasks.execute({
      actorUserId,
      warehouseId: params.id,
      taskIds: body.taskIds,
      offset: body.offset,
    });
  }
  @Get()
  @ApiOperation({
    summary: 'List planned tasks',
    description: 'Owners and observers. Queue order, ascending by position (gaps allowed).',
  })
  @ApiOkResponse({ type: TaskListDto, description: 'One page and the total number of tasks' })
  @ApiBadRequestResponse({
    type: TaskApiErrorDto,
    description: 'Invalid warehouse UUID or pagination',
  })
  @ApiNotFoundResponse({ type: TaskApiErrorDto, description: 'Warehouse not found' })
  list(
    @ActorUserId() actorUserId: string,
    @Param() params: TaskCollectionParamsDto,
    @Query() query: ListTasksQueryDto,
  ): Promise<ListTasksResponse> {
    return this.listTasks.execute({
      actorUserId,
      warehouseId: params.id,
      limit: query.limit,
      offset: query.offset,
    });
  }

  @Delete(':taskId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a planned task' })
  @ApiNoContentResponse({ description: 'Task deleted' })
  @ApiBadRequestResponse({ type: TaskApiErrorDto, description: 'Invalid warehouse or task UUID' })
  @ApiForbiddenResponse({ type: TaskApiErrorDto, description: 'Owner role required' })
  @ApiNotFoundResponse({
    type: TaskApiErrorDto,
    description: 'Warehouse not found or TASK_NOT_FOUND',
  })
  delete(@ActorUserId() actorUserId: string, @Param() params: TaskPathParamsDto): Promise<void> {
    return this.deleteTask.execute({ actorUserId, warehouseId: params.id, taskId: params.taskId });
  }
}
