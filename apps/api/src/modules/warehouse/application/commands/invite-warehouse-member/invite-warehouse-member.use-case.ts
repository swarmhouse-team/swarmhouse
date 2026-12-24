import type { WarehouseAccess } from '../../warehouse-access';
import type { Clock } from '../../../../../common/application/clock';
import type { IdGenerator } from '../../../../../common/application/id-generator';
import type { Transaction } from '../../../../../common/application/transaction';
import {
  InvitationAlreadyExistsError,
  MemberAlreadyExistsError,
  UserNotRegisteredError,
} from '../../errors/application.errors';
import type { WarehouseUserRepository } from '../../ports/repositories/warehouse-user.repository';
import type {
  StoredWarehouseInvitation,
  WarehouseInvitationRepository,
} from '../../ports/repositories/warehouse-invitation.repository';
import type { WarehouseMemberRepository } from '../../ports/repositories/warehouse-member.repository';
import type { InviteWarehouseMemberInput } from './invite-warehouse-member.types';

export class InviteWarehouseMember {
  constructor(
    private readonly access: WarehouseAccess,
    private readonly transaction: Transaction,
    private readonly members: WarehouseMemberRepository,
    private readonly invitations: WarehouseInvitationRepository,
    private readonly users: WarehouseUserRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(input: InviteWarehouseMemberInput): Promise<StoredWarehouseInvitation> {
    const email = input.email.trim().toLowerCase();

    return this.transaction.run(async () => {
      await this.access.requireOwner(input.warehouseId, input.actorUserId);

      if (!(await this.users.existsByEmail(email))) {
        throw new UserNotRegisteredError({ warehouseId: input.warehouseId });
      }

      const activeMembers = await this.members.listActive(input.warehouseId);
      if (activeMembers.some((member) => member.email === email)) {
        throw new MemberAlreadyExistsError({ warehouseId: input.warehouseId });
      }

      const pending = await this.invitations.findByEmail(input.warehouseId, email);
      if (pending) {
        throw new InvitationAlreadyExistsError({ warehouseId: input.warehouseId });
      }

      const invitation: StoredWarehouseInvitation = {
        id: this.ids.next(),
        warehouseId: input.warehouseId,
        email,
        role: input.role,
        invitedBy: input.actorUserId,
        createdAt: this.clock.now(),
      };
      const inserted = await this.invitations.insert(invitation);
      if (!inserted) {
        throw new InvitationAlreadyExistsError({ warehouseId: input.warehouseId });
      }
      return invitation;
    });
  }
}
