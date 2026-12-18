import {
  changeWarehouseMemberRoleRequestSchema,
  createWarehouseRequestSchema,
  editWarehouseMapRequestSchema,
  inviteWarehouseMemberSchema,
  renameWarehouseRequestSchema,
  warehouseInvitationPathParamsSchema,
  warehouseMapPathParamsSchema,
  warehouseMemberPathParamsSchema,
  warehousePathParamsSchema,
} from '@robots/shared';
import { createZodDto } from 'nestjs-zod';

/** DTOs from shared schemas. The global pipe validates them; the API has no separate schema. */
export class CreateWarehouseDto extends createZodDto(createWarehouseRequestSchema) {}

export class RenameWarehouseDto extends createZodDto(renameWarehouseRequestSchema) {}

export class WarehousePathParamsDto extends createZodDto(warehousePathParamsSchema) {}

export class WarehouseMapPathParamsDto extends createZodDto(warehouseMapPathParamsSchema) {}

export class EditWarehouseMapDto extends createZodDto(editWarehouseMapRequestSchema) {}

export class InviteWarehouseMemberDto extends createZodDto(inviteWarehouseMemberSchema) {}

export class ChangeWarehouseMemberRoleDto extends createZodDto(
  changeWarehouseMemberRoleRequestSchema,
) {}

export class WarehouseMemberPathParamsDto extends createZodDto(warehouseMemberPathParamsSchema) {}

export class WarehouseInvitationPathParamsDto extends createZodDto(
  warehouseInvitationPathParamsSchema,
) {}
