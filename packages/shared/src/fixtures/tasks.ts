import type { Task } from '../contracts';

export const validTasks = [
  {
    position: 0,
    id: '11111111-1111-4111-8111-111111111111',
    warehouseId: '22222222-2222-4222-8222-222222222222',
    fromStationId: '33333333-3333-4333-8333-333333333333',
    toStationId: '44444444-4444-4444-8444-444444444444',
    fromStationName: 'Reception',
    toStationName: 'Shipping',
    createdBy: 'user-1',
    createdAt: '2026-11-12T10:00:00.000Z',
  },
] satisfies Task[];
