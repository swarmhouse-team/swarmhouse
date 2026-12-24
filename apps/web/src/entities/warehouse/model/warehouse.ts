import type {
  ListWarehouseMembersResponse,
  WarehouseDetails,
  WarehouseListItem,
} from '@robots/shared';

export type WarehouseRole = WarehouseListItem['myRole'];
export type SimulationStatus = 'running' | 'paused' | 'not_started';
export type WarehouseMapSize = { width: number; height: number };
export type WarehouseMemberRole = WarehouseRole;
export type WarehouseMemberStatus = 'active' | 'pending';

/**
 * Строка вкладки «Пользователи». Активные участники и ожидающие приглашения
 * приходят из API раздельно, здесь объединены в один список для UI.
 */
export type WarehouseMember = {
  /** Для активного участника — `userId`, для приглашения — `invitationId`. */
  id: string;
  /** Для приглашения пусто: у приглашения в API нет имени. */
  name: string;
  email: string;
  role: WarehouseMemberRole;
  status: WarehouseMemberStatus;
  isCurrentUser: boolean;
};

export type Warehouse = WarehouseDetails & {
  role: WarehouseRole;
  mapSize?: WarehouseMapSize;
  robotsCount?: number;
  stationsCount?: number;
  simulationStatus?: SimulationStatus;
};

export function toWarehouse({ myRole, ...details }: WarehouseListItem): Warehouse {
  return { ...details, role: myRole };
}

/**
 * Объединяет ответ API в строки вкладки. Признак «вы» задаёт `currentUserId`,
 * а не роль: у других участников роль тоже может быть `owner`.
 */
export function toWarehouseMembers(
  response: ListWarehouseMembersResponse,
  currentUserId: string | undefined,
): WarehouseMember[] {
  const active: WarehouseMember[] = response.members.map((member) => ({
    id: member.userId,
    name: member.name || member.email,
    email: member.email,
    role: member.role,
    status: 'active',
    isCurrentUser: member.userId === currentUserId,
  }));

  const pending: WarehouseMember[] = response.invitations.map((invitation) => ({
    id: invitation.invitationId,
    name: '',
    email: invitation.email,
    role: invitation.role,
    status: 'pending',
    isCurrentUser: false,
  }));

  return [...active, ...pending];
}
