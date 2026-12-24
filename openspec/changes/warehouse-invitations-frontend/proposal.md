# Proposal

## Why

SWARMHOUSE-64. The «Users» tab of the warehouse settings dialog does not match the approved design. The invite form shows a static observer label instead of a role select, the current user's role is not shown as text, pending invitations lack the role line, the participant counter and the role-change hint are missing, and the dialog description differs. The tab keeps participants only in local state with mock data. The server has no members or invitations API yet, so this change covers the frontend only.

## What Changes

- Align the «Users» tab with the approved design: the invite form with a role select, the participant list with role labels and pending status, the counter «N active · M pending», the hint «Role changes apply immediately», and the dialog description.
- Keep the data source behind a frontend port in `entities/warehouse`, so that the mock implementation can be replaced by the API later without changing the UI.
- Keep the behaviour from the current `warehouses-frontend` spec: a pending observer is added locally, duplicates are rejected, the current user has no role select and no remove action, and no email is sent.
- Add Russian and English texts for the new labels.
- Add component tests for the tab.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `warehouses-ui`: the «Warehouse participants» requirement changes to match the approved design.

## Impact

- Web: `apps/web/src/features/warehouse-settings/ui/warehouse-users-tab.tsx`, its dialog, `apps/web/locales/ru.json` and `en.json`, and tests next to the component.
- Shared contracts and the API are not changed.
- Out of scope:
  - API for members, invitations, and member search.
  - Database changes.
  - Accepting an invitation, and sending an email.
  - Role changes and removal being saved on the server. They stay local, as in the current frontend stage.
