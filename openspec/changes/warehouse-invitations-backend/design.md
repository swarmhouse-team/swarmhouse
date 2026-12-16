# Design

## Context

`WarehouseMember` (`apps/api/prisma/models/warehouse-member.prisma`) stores active memberships with the roles `OWNER` and `OBSERVER`. `WarehouseAccess` (`apps/api/src/modules/warehouse/application/warehouse-access.ts`) already provides `requireMember` and `requireOwner`. `WarehouseMemberRepository` supports only `insert` and `find`. The users tab on the frontend expects the member shape `{ id, name, email, role, status: 'active' | 'pending', isCurrentUser }`.

Email addresses are stored in lower case with trimmed whitespace (`20261211000000_normalize_user_email`), so invitations must use the same normalization.

## Decisions

- **Separate invitation table.** `warehouse_invitations` keeps pending invitations apart from `warehouse_members`. Columns: `id` (UUID v7 from the application), `warehouse_id` (FK, cascade delete), `email` (normalized), `role` (`WarehouseRole` enum), `invited_by` (user id), `created_at`. A unique index on `(warehouse_id, email)` prevents two pending invitations for the same address. Member rows are not created for pending invitations.
- **Invitations stay pending.** An invitation does not create a `WarehouseMember` row. Accepting an invitation is out of scope, so no user gains access by invitation yet. This matches the «Pending» state in the UI.
- **Duplicate rules.** Inviting an email that already belongs to an active member returns `MEMBER_ALREADY_EXISTS` (409). Inviting an email that already has a pending invitation returns `INVITATION_ALREADY_EXISTS` (409). Both checks run in the use case inside a transaction, and the unique index is the final guard against races.
- **Access rules.** Listing requires membership. Every write requires the `OWNER` role through `WarehouseAccess.requireOwner`. A non-member gets `WAREHOUSE_NOT_FOUND`, as in the existing warehouse endpoints. A member without the owner role gets `FORBIDDEN`.
- **Self-protection.** An owner cannot change their own role or remove themselves through these endpoints. The response is `CANNOT_MODIFY_SELF` (422).
- **Last owner.** Changing the role of the last `OWNER` to `OBSERVER`, or removing the last `OWNER`, is rejected with `LAST_OWNER` (409). Self-changes are already blocked, so this rule applies when several owners exist and one owner changes another owner. The owner count is checked inside the transaction.
- **Error codes.** Public codes, all added to `WAREHOUSE_HTTP_ERROR_CODES`:

  | Code                                | Status    | When                                                          |
  | ----------------------------------- | --------- | ------------------------------------------------------------- |
  | `MEMBER_ALREADY_EXISTS`             | 409       | invite of an email that is an active member                   |
  | `INVITATION_ALREADY_EXISTS`         | 409       | invite of an email with a pending invitation                  |
  | `INVITATION_NOT_FOUND`              | 404       | revoke of an unknown invitation or one from another warehouse |
  | `MEMBER_NOT_FOUND`                  | 404       | role change or removal of a user who is not a member          |
  | `CANNOT_MODIFY_SELF`                | 422       | owner changes or removes their own membership                 |
  | `LAST_OWNER`                        | 409       | change or removal would leave the warehouse without an owner  |
  | `WAREHOUSE_NOT_FOUND` / `FORBIDDEN` | 404 / 403 | as in the existing warehouse endpoints                        |

- **Routes.** `GET /warehouses/:warehouseId/members`, `PATCH /warehouses/:warehouseId/members/:userId`, `DELETE /warehouses/:warehouseId/members/:userId`, `GET /warehouses/:warehouseId/invitations`, `POST /warehouses/:warehouseId/invitations`, `DELETE /warehouses/:warehouseId/invitations/:invitationId`. Member lists return both active members and pending invitations in one response, so the frontend makes one request.
- **Contracts.** `inviteWarehouseMemberSchema` becomes `{ email, role }`, where `role` is `owner` or `observer` in the public API, the same values as `myRole` in the warehouse list. The mapping to `WarehouseRole` stays in the presentation layer.
- **Error mapping.** New application errors extend `WarehouseApplicationError` with `clientStatus` set. Public codes are added to `WAREHOUSE_HTTP_ERROR_CODES`. A spec in `warehouse-error-mapping.spec.ts` checks the mapping.

## Risks

- The invitation cannot be accepted yet, so a registered user invited by email gets no access. The frontend must not present the invitation as accepted.
- Changing `inviteWarehouseMemberSchema` breaks any caller that sends only `email`. The frontend does not call the API yet, so no caller is affected today.
- A migration that adds a table with a foreign key to `warehouses` needs a deploy order check: the migration must run before the new API version starts.
- Shared package changes require a rebuild of `packages/shared/dist`. The `dist` folder is git-ignored, so each environment must run the build.

## Open Questions

- When an invited email belongs to a registered user, should the invitation be shown as the same person in the list (matched by user id), or only by email?
- Should the owner be allowed to invite another owner directly, or only observers? The current design allows both, as the frontend does.
