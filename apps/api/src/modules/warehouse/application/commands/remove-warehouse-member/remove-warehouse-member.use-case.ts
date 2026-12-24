import type { WarehouseAccess } from '../../warehouse-access';
import type { Transaction } from '../../../../../common/application/transaction';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';
import {
  CannotModifySelfError,
  LastOwnerError,
  MemberNotFoundError,
} from '../../errors/application.errors';
import type { WarehouseMemberRepository } from '../../ports/repositories/warehouse-member.repository';
import type { RemoveWarehouseMemberInput } from './remove-warehouse-member.types';

export class RemoveWarehouseMember {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly transaction: Transaction,
    private readonly members: WarehouseMemberRepository,
  ) {}

  async execute(input: RemoveWarehouseMemberInput): Promise<void> {
    return this.transaction.run(async () => {
      await this.access.requireOwner(input.warehouseId, input.actorUserId);
      if (input.userId === input.actorUserId) {
        throw new CannotModifySelfError({ warehouseId: input.warehouseId });
      }

      await this.members.lockWarehouseForOwnerChange(input.warehouseId);
      const target = (await this.members.listActive(input.warehouseId)).find(
        (member) => member.userId === input.userId,
      );
      if (!target) {
        throw new MemberNotFoundError({ warehouseId: input.warehouseId });
      }

      if (
        target.role === WarehouseRole.OWNER &&
        (await this.members.countOwners(input.warehouseId)) <= 1
      ) {
        throw new LastOwnerError({ warehouseId: input.warehouseId });
      }

      const result = await this.members.delete(input.warehouseId, input.userId);
      if (result.status === 'not_found') {
        throw new MemberNotFoundError({ warehouseId: input.warehouseId });
      }
    });
  }
}
