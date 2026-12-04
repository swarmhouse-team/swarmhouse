# Tasks

The behavior below is already implemented in SWARMHOUSE-20. The boxes record that this change specifies it rather than asking for new code.

## 1. Authentication

- [x] 1.1 Require a valid access JWT on warehouse HTTP endpoints through the global `AuthGuard`, and verify the HTTP integration tests for 401
- [x] 1.2 Authenticate the `/warehouse` socket with `handshake.auth.token` and disconnect it on token expiry, and verify the gateway tests

## 2. Roles

- [x] 2.1 Store memberships in `warehouse_members` and make the creator the owner, and verify the create use-case tests
- [x] 2.2 List only the current user's warehouses, and verify the list use-case and repository tests
- [x] 2.3 Let members read a warehouse and its map, and require the owner for rename, delete, and map edits, and verify the use-case tests for observers and non-members
- [x] 2.4 Answer a non-member the same as a missing resource, and verify the HTTP integration tests

## 3. Realtime

- [x] 3.1 Subscribe only members and edit the map over the socket only as the owner, and verify the gateway tests

## Workflow follow-up

- Archive this change right after it is merged, since the code is already on `main`.
