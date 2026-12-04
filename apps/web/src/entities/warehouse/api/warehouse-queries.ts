import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RenameWarehouseRequest } from '@robots/shared';

import {
  createWarehouse,
  deleteWarehouse,
  getWarehouse,
  getWarehouses,
  renameWarehouse,
} from './warehouse-api';

const listKey = ['warehouses', 'list'] as const;
const detailKey = (id: string) => ['warehouses', 'detail', id] as const;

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
      await queryClient.invalidateQueries({ queryKey: listKey });
    },
  });
}
