# Proposal

## Why

SWARMHOUSE-64. The «Users» tab of the warehouse settings is ready on the frontend, but it keeps participants in local state with mock data. The API has no endpoints for warehouse members and invitations, and the database has no invitation model. The owner cannot invite, revoke, change a role, or remove a participant on the server.

## What Changes

- Add a `WarehouseInvitation` persistence model and a migration. An invitation stores the warehouse, the normalized email, the role (`OWNER` or `OBSERVER`), and the user who invited.
- Add the members and invitations HTTP API under `warehouses/:warehouseId`:
  - list members and pending invitations (any member);
  - create an invitation with a role (owner only);
  - revoke a pending invitation (owner only);
  - change the role of an active member (owner only);
  - remove an active member (owner only).
- Extend the shared contracts: `inviteWarehouseMemberSchema` gets a required `role`, and new request and response schemas are added for the members and invitations endpoints.
- Add error codes for duplicates, missing members or invitations, and the last-owner rule.
- Cover the use cases with unit specs and the HTTP routes with integration specs.

## Capabilities

### New Capabilities

None. The new endpoints extend the existing `warehouse-access` capability.

### Modified Capabilities

- `warehouse-access`: adds requirements for listing, inviting, changing roles, and removing warehouse participants.

## Impact

- API: new `WarehouseInvitation` model in `apps/api/prisma/models/`, a migration in `apps/api/prisma/migrations/`, new use cases, repository port and Prisma implementation, a members controller, DTOs, and error codes in `apps/api/src/modules/warehouse`.
- Shared: `packages/shared/src/contracts/warehouse.ts` and its spec. The package must be rebuilt for the API and the web app to see the changes.
- Web: no change in this change. The frontend switches from local state to these endpoints in a separate change, after the API is merged.
- Out of scope:
  - accepting an invitation and linking it to a registered user (the invitation stays pending);
  - sending any email;
  - realtime notifications about membership changes;
  - member search by name or email.
