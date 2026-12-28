# Proposal

## Why

Signed-in users need a place to confirm which account they are using and end the session on their current device. This change records the behavior of the profile page introduced by SWARMHOUSE-36.

## What Changes

- Add a protected profile page reachable from the account menu.
- Show the current user's initials, name, email, and account creation date in a read-only card.
- Show a loading skeleton and offer a retry when the profile cannot be loaded.
- Provide a sign-out action that ends the current session and redirects to sign-in.

## Capabilities

### New Capabilities

- `user-profile`: viewing personal account details and signing out from the profile page.

### Modified Capabilities

## Impact

- Localized web route `/[locale]/profile` and the existing account menu.
- Shared `GET /api/auth/me` response and the user creation timestamp in PostgreSQL.
- Existing `POST /api/auth/logout` endpoint and reusable UI-kit skeletons.
- Profile editing, password changes, and Telegram linking are out of scope.
