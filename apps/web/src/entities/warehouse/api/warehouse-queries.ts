import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ChangeWarehouseMemberRoleRequest,
  InviteWarehouseMember,
  RenameWarehouseRequest,
} from '@robots/shared';

import {
  changeWarehouseMemberRole,
  createWarehouse,
  deleteWarehouse,
  getWarehouse,
  getWarehouseMembers,
  getWarehouses,
  inviteWarehouseMember,
  removeWarehouseMember,
  renameWarehouse,
  revokeWarehouseInvitation,
} from './warehouse-api';

const listKey = ['warehouses', 'list'] as const;
const detailKey = (id: string) => ['warehouses', 'detail', id] as const;
const membersKey = (id: string) => ['warehouses', 'members', id] as const;

export function useWarehouses() {
  return useQuery({
    queryKey: listKey,
    queryFn: ({ signal }) => getWarehouses(signal),
  });
}

export function useWarehouse(id: string) {
  return useQuery({
    queryKey: detailKey(id),
    queryFn: ({ signal }) => getWarehouse(id, signal),
    enabled: Boolean(id),
  });
}

export function useWarehouseMembers(id: string) {
  return useQuery({
    queryKey: membersKey(id),
    queryFn: ({ signal }) => getWarehouseMembers(id, signal),
    enabled: Boolean(id),
  });
}

export function useCreateWarehouse() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createWarehouse,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: listKey }),
  });
}

export function useRenameWarehouse() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: RenameWarehouseRequest }) =>
      renameWarehouse(id, body),
    onSuccess: async (_, { id }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: listKey }),
        queryClient.invalidateQueries({ queryKey: detailKey(id) }),
      ]);
    },
  });
}

export function useDeleteWarehouse() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: deleteWarehouse,
    onSuccess: async (_, id) => {
      queryClient.removeQueries({ queryKey: detailKey(id), exact: true });
      queryClient.removeQueries({ queryKey: membersKey(id), exact: true });
      await queryClient.invalidateQueries({ queryKey: listKey });
    },
  });
}

/** Любая мутация состава меняет и список участников, и приглашения, поэтому обновляем оба. */
function useInvalidateWarehouseMembers(warehouseId: string) {
  const queryClient = useQueryClient();

  return () => queryClient.invalidateQueries({ queryKey: membersKey(warehouseId) });
}

export function useInviteWarehouseMember(warehouseId: string) {
  const invalidate = useInvalidateWarehouseMembers(warehouseId);

  return useMutation({
    mutationFn: (body: InviteWarehouseMember) => inviteWarehouseMember(warehouseId, body),
    onSuccess: invalidate,
    // Ошибку показывает форма вкладки: поле для дубля/незарегистрированного, тост для остального.
    meta: { silent: true },
  });
}

export function useRevokeWarehouseInvitation(warehouseId: string) {
  const invalidate = useInvalidateWarehouseMembers(warehouseId);

  return useMutation({
    mutationFn: (invitationId: string) => revokeWarehouseInvitation(warehouseId, invitationId),
    onSuccess: invalidate,
  });
}

export function useChangeWarehouseMemberRole(warehouseId: string) {
  const invalidate = useInvalidateWarehouseMembers(warehouseId);

  return useMutation({
    mutationFn: ({ userId, body }: { userId: string; body: ChangeWarehouseMemberRoleRequest }) =>
      changeWarehouseMemberRole(warehouseId, userId, body),
    onSuccess: invalidate,
  });
}

export function useRemoveWarehouseMember(warehouseId: string) {
  const invalidate = useInvalidateWarehouseMembers(warehouseId);

  return useMutation({
    mutationFn: (userId: string) => removeWarehouseMember(warehouseId, userId),
    onSuccess: invalidate,
  });
}
