# Design

## Context

`WarehouseUsersTab` in `apps/web/src/features/warehouse-settings/ui/warehouse-users-tab.tsx` receives `members` and `onMembersChange` from `WarehouseSettingsDialog`. The dialog reads `warehouse.members`, which the API does not return, so in practice the list is mock data. The `warehouses-frontend` change set this up on purpose. The API is not ready, so the tab does not call it yet.

## Decisions

- **Visual alignment only for the layout.** The structure of the tab stays the same. The changes are: the role select in the invite row, the role line for pending invitations, the counter, the footer hint, and new texts.
- **Role select in the invite form.** The invite row gets a `Select` with the values `observer` and `owner`, with `observer` as the default. The selected role is stored with the new pending participant. The invite schema stays `{ email }` as in `@robots/shared`, so the role is handled in the component state only and is not sent anywhere in this change.
- **Pending participants.** A pending row shows the badge «Pending» and the line «Invitation sent · observer» (or «· owner»). It keeps the role select disabled, because a pending role cannot be changed before the invitation is accepted. Its remove action stays available.
- **Counter.** «N active · M pending» is built from the existing `activeCount` and `pendingCount`. The text key changes from `participantsCount` with `active` and `pending` to the new wording.
- **Footer hint.** The footer gets the muted text «Role changes apply immediately». It sits to the left of the «Done» button, as in the design.
- **Dialog description.** The text of `warehouses.settings.users.description` becomes «Access to the warehouse and roles», as in the design.
- **Data port.** The tab does not import mock data directly. The dialog passes `members` and `onMembersChange` as today. This keeps the tab independent from the API, so the later change only replaces the data source in the dialog.
- **Duplicate check.** It stays on the client and compares normalized emails with the existing list, as now.

## Risks

- The role of a pending invitation is only visible in the UI. It is lost on reload, because the state is local, as before.
- Texts for the new states are added to both locales, so both must be updated together.
