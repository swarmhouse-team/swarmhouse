import { Prisma } from '../../../../../generated/prisma/client';
import type { PrismaTransaction } from '../../../../../common/infrastructure/prisma-transaction';
import type {
  DeleteInvitationResult,
  StoredWarehouseInvitation,
  WarehouseInvitationRepository,
} from '../../../application/ports/repositories/warehouse-invitation.repository';
import { WarehouseRole } from '../../../domain/enums/warehouse-role';

const INVITATION_INDEX = 'warehouse_invitations_warehouse_id_email_key';

function isInvitationConflict(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
    return false;
  }

  const target = error.meta?.target;
  if (target !== undefined) {
    return target === INVITATION_INDEX || isWarehouseEmailFields(target);
  }

  const adapterError = error.meta?.driverAdapterError as
    { cause?: { constraint?: { index?: unknown; fields?: unknown } } } | undefined;
  const constraint = adapterError?.cause?.constraint;
  return constraint?.index === INVITATION_INDEX || isWarehouseEmailFields(constraint?.fields);
}

function isWarehouseEmailFields(fields: unknown): boolean {
  return (
    Array.isArray(fields) &&
    fields.length === 2 &&
    fields[0] === 'warehouse_id' &&
    fields[1] === 'email'
  );
}

export class PrismaWarehouseInvitationRepository implements WarehouseInvitationRepository {
  constructor(private readonly transaction: PrismaTransaction) {}

  async insert(invitation: StoredWarehouseInvitation): Promise<boolean> {
    try {
      await this.transaction.db.warehouseInvitation.create({
        data: {
          id: invitation.id,
          warehouseId: invitation.warehouseId,
          email: invitation.email,
          role: invitation.role,
          invitedBy: invitation.invitedBy,
          createdAt: invitation.createdAt,
        },
      });
      return true;
    } catch (error) {
      if (isInvitationConflict(error)) {
        return false;
      }
      throw error;
    }
  }

  async findByEmail(warehouseId: string, email: string): Promise<StoredWarehouseInvitation | null> {
    const row = await this.transaction.db.warehouseInvitation.findUnique({
      where: { warehouseId_email: { warehouseId, email } },
    });
    return row ? this.toStored(row) : null;
  }

  async findById(
    warehouseId: string,
    invitationId: string,
  ): Promise<StoredWarehouseInvitation | null> {
    const row = await this.transaction.db.warehouseInvitation.findFirst({
      where: { id: invitationId, warehouseId },
    });
    return row ? this.toStored(row) : null;
  }

  async listForWarehouse(warehouseId: string): Promise<StoredWarehouseInvitation[]> {
    const rows = await this.transaction.db.warehouseInvitation.findMany({
      where: { warehouseId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => this.toStored(row));
  }

  async delete(warehouseId: string, invitationId: string): Promise<DeleteInvitationResult> {
    const result = await this.transaction.db.warehouseInvitation.deleteMany({
      where: { id: invitationId, warehouseId },
    });
    return result.count === 1 ? { status: 'deleted' } : { status: 'not_found' };
  }

  private toStored(row: {
    id: string;
    warehouseId: string;
    email: string;
    role: keyof typeof WarehouseRole;
    invitedBy: string;
    createdAt: Date;
  }): StoredWarehouseInvitation {
    return {
      id: row.id,
      warehouseId: row.warehouseId,
      email: row.email,
      role: WarehouseRole[row.role],
      invitedBy: row.invitedBy,
      createdAt: row.createdAt,
    };
  }
}
