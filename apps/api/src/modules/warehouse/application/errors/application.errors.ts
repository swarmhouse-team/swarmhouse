import { WarehouseApplicationError } from './warehouse-application.error';

export type CorruptedMapReason =
  'GRID_SIZE_MISMATCH' | 'DENORMALIZED_NAME' | 'DOMAIN_INVARIANT' | 'INVALID_STORED_FORMAT';

const MAP_VERSION_CONFLICT_CLIENT_MESSAGE =
  'The map version is stale. Read the map again and repeat the command.';

/** The requested warehouse does not exist. */
export class WarehouseNotFoundError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super('WAREHOUSE_NOT_FOUND', 'Warehouse was not found', details, undefined, {
      clientStatus: 404,
    });
  }
}

/** The requested map does not exist, looked up by map id or warehouse id. */
export class WarehouseMapNotFoundError extends WarehouseApplicationError {
  constructor(lookup: { mapId: string } | { warehouseId: string }) {
    super('MAP_NOT_FOUND', 'Warehouse map was not found', lookup, undefined, {
      clientStatus: 404,
    });
  }
}

/** The map changed between the client's expected version and the stored one. */
export class MapVersionConflictError extends WarehouseApplicationError {
  constructor(details: { mapId: string; expectedVersion: number; actualVersion: number }) {
    super('MAP_VERSION_CONFLICT', 'Warehouse map version conflict', details, undefined, {
      clientStatus: 409,
      clientMessage: MAP_VERSION_CONFLICT_CLIENT_MESSAGE,
    });
  }
}

/**
 * Stored map data cannot be restored.
 * `INVALID_STORED_FORMAT` means the stored representation cannot be parsed into a snapshot.
 * A cause is kept when one is given, whether it is a domain error or a parse error.
 */
export class CorruptedMapStateError extends WarehouseApplicationError {
  readonly mapId: string;
  readonly reason: CorruptedMapReason;

  constructor(mapId: string, reason: CorruptedMapReason, cause?: Error) {
    super('CORRUPTED_MAP_STATE', 'Stored warehouse map is corrupted', { mapId, reason }, cause, {
      logFields: { mapId, reason },
    });
    this.mapId = mapId;
    this.reason = reason;
  }
}

export class WarehouseForbiddenError extends WarehouseApplicationError {
  constructor() {
    super('FORBIDDEN', 'Warehouse owner role required', {}, undefined, { clientStatus: 403 });
  }
}

export class MemberAlreadyExistsError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super('MEMBER_ALREADY_EXISTS', 'Warehouse member already exists', details, undefined, {
      clientStatus: 409,
    });
  }
}

export class InvitationAlreadyExistsError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super('INVITATION_ALREADY_EXISTS', 'Warehouse invitation already exists', details, undefined, {
      clientStatus: 409,
    });
  }
}

/** Приглашать можно только зарегистрированный email. */
export class UserNotRegisteredError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super('USER_NOT_REGISTERED', 'User with this email is not registered', details, undefined, {
      clientStatus: 422,
    });
  }
}

export class InvitationNotFoundError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string; invitationId: string }) {
    super('INVITATION_NOT_FOUND', 'Warehouse invitation was not found', details, undefined, {
      clientStatus: 404,
    });
  }
}

export class MemberNotFoundError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super('MEMBER_NOT_FOUND', 'Warehouse member was not found', details, undefined, {
      clientStatus: 404,
    });
  }
}

export class CannotModifySelfError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super('CANNOT_MODIFY_SELF', 'Owner cannot modify their own membership', details, undefined, {
      clientStatus: 422,
    });
  }
}

export class LastOwnerError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super('LAST_OWNER', 'Warehouse must keep at least one owner', details, undefined, {
      clientStatus: 409,
    });
  }
}

export class WarehouseSimulationActiveError extends WarehouseApplicationError {
  constructor(details: { warehouseId: string }) {
    super(
      'WAREHOUSE_SIMULATION_ACTIVE',
      'Stop the simulation before deleting the warehouse',
      details,
      undefined,
      {
        clientStatus: 409,
      },
    );
  }
}
