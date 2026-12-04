# Design

## Context

This change documents code that is already merged (`9de94c7`, PR #18). It does not ask for new code.

## Decisions

- **Membership table.** `warehouse_members` stores `(warehouse_id, user_id, role)` with a composite primary key. Deleting a warehouse cascades to its members; deleting a user who is a member is restricted.
- **Hidden resources.** A user who is not a member gets the same `WAREHOUSE_NOT_FOUND` or `MAP_NOT_FOUND` as for a missing resource, so the API does not reveal that a warehouse exists. An observer who tries an owner command gets `FORBIDDEN` (403), because the observer already knows the warehouse exists.
- **Check inside the transaction.** Rename, delete, and map edit check the owner role inside the same transaction as the write.
- **Socket auth at handshake.** The token is read from `handshake.auth.token`. The socket is disconnected when the token's `exp` passes. The client must reconnect with a fresh token and subscribe again.

## Risks

- Warehouses created before the migration have no members and are hidden from everyone until their memberships are filled in.
- There is no API to add an observer yet, so the observer role can only be granted directly in the database.
