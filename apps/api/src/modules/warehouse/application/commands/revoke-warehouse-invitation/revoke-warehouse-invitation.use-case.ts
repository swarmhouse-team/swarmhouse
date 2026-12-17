import type { WarehouseAccess } from '../../warehouse-access';
import type { Transaction } from '../../../../../common/application/transaction';
import { InvitationNotFoundError } from '../../errors/application.errors';
import type { WarehouseInvitationRepository } from '../../ports/repositories/warehouse-invitation.repository';
import type { RevokeWarehouseInvitationInput } from './revoke-warehouse-invitation.types';

export class RevokeWarehouseInvitation {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly transaction: Transaction,
    private readonly invitations: WarehouseInvitationRepository,
  ) {}

  async execute(input: RevokeWarehouseInvitationInput): Promise<void> {
    return this.transaction.run(async () => {
      await this.access.requireOwner(input.warehouseId, input.actorUserId);

      const result = await this.invitations.delete(input.warehouseId, input.invitationId);
      if (result.status === 'not_found') {
        throw new InvitationNotFoundError({
          warehouseId: input.warehouseId,
          invitationId: input.invitationId,
        });
      }
    });
  }
}
