import { http } from '@/shared/api';
import {
  changeWarehouseMemberRoleResponseSchema,
  createWarehouseResponseSchema,
  getWarehouseResponseSchema,
  inviteWarehouseMemberResponseSchema,
  listWarehouseMembersResponseSchema,
  listWarehousesResponseSchema,
  renameWarehouseResponseSchema,
  type ChangeWarehouseMemberRoleRequest,
  type CreateWarehouseRequest,
  type InviteWarehouseMember,
  type RenameWarehouseRequest,
} from '@robots/shared';

const warehousesPath = '/warehouses';

const warehousePath = (id: string) => `${warehousesPath}/${encodeURIComponent(id)}`;

const membersPath = (id: string) => `${warehousePath(id)}/members`;

const memberPath = (id: string, userId: string) =>
  `${membersPath(id)}/${encodeURIComponent(userId)}`;

const invitationsPath = (id: string) => `${warehousePath(id)}/invitations`;

const invitationPath = (id: string, invitationId: string) =>
  `${invitationsPath(id)}/${encodeURIComponent(invitationId)}`;

export function getWarehouses(signal?: AbortSignal) {
  return http(warehousesPath, { schema: listWarehousesResponseSchema, signal });
}

export function getWarehouse(id: string, signal?: AbortSignal) {
  return http(warehousePath(id), { schema: getWarehouseResponseSchema, signal });
}

export function createWarehouse(body: CreateWarehouseRequest) {
  return http(warehousesPath, { method: 'POST', body, schema: createWarehouseResponseSchema });
}

export function renameWarehouse(id: string, body: RenameWarehouseRequest) {
  return http(warehousePath(id), { method: 'PATCH', body, schema: renameWarehouseResponseSchema });
}

export function deleteWarehouse(id: string) {
  return http<void>(warehousePath(id), { method: 'DELETE' });
}

export function getWarehouseMembers(id: string, signal?: AbortSignal) {
  return http(membersPath(id), { schema: listWarehouseMembersResponseSchema, signal });
}

export function inviteWarehouseMember(id: string, body: InviteWarehouseMember) {
  return http(invitationsPath(id), {
    method: 'POST',
    body,
    schema: inviteWarehouseMemberResponseSchema,
  });
}

export function revokeWarehouseInvitation(id: string, invitationId: string) {
  return http<void>(invitationPath(id, invitationId), { method: 'DELETE' });
}

export function changeWarehouseMemberRole(
  id: string,
  userId: string,
  body: ChangeWarehouseMemberRoleRequest,
) {
  return http(memberPath(id, userId), {
    method: 'PATCH',
    body,
    schema: changeWarehouseMemberRoleResponseSchema,
  });
}

export function removeWarehouseMember(id: string, userId: string) {
  return http<void>(memberPath(id, userId), { method: 'DELETE' });
}
