# Proposal

## Why

SWARMHOUSE-20 (PR #18) added warehouse roles and access checks without an OpenSpec change. The archived `warehouse-editing` change still says that warehouse commands are open to any client. This change records the accepted access behavior so the main specs match the code.

## What Changes

- Require a valid access JWT for warehouse HTTP endpoints and for the `/warehouse` socket.
- Add warehouse roles: `OWNER` and `OBSERVER`. The creator of a warehouse becomes its owner.
- List only the warehouses where the current user is a member.
- Let owners and observers read a warehouse and its map. Rename, delete, and map edits require the owner role.
- Report a warehouse or map that the user cannot see the same way as a missing one.
- Allow socket subscriptions only for members and socket map edits only for owners. Disconnect a socket when its access token expires.
- Remove the "Open access at this stage" requirement.

## Capabilities

### New Capabilities

- `warehouse-access`: who may read and change a warehouse over HTTP and the socket

### Modified Capabilities

- `warehouse`: creation assigns the owner, listing is limited to the user's warehouses, open access is removed

## Impact

- Prisma: `WarehouseMember` model and `WarehouseRole` enum, migration `20261129000000_warehouse_roles`.
- Global `AuthGuard`, `ActorUserId` decorator, `WarehouseAccess` in `apps/api/src/modules/warehouse`.
- `WarehouseGateway`: JWT handshake and token-expiry disconnect.
- No new runtime behavior in this change: the code is already on `main`.
- Out of scope: an API to invite or remove members. `inviteWarehouseMemberSchema` exists in `@robots/shared`, but the API has no endpoint for it yet.
