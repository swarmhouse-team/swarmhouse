# Design

## Context

SWARMHOUSE-36 adds a localized, read-only view of the current user's account and a way to end the session on the current device. The profile builds on the existing session guard, account menu, and authentication API.

## Decisions

### Route protection and profile data

The localized Next.js route delegates rendering to `pages/profile` and wraps it in `RequireSession`. The guard waits for session restoration and sends guests to the localized sign-in page. The profile and account menu use the same TanStack Query key for `GET /api/auth/me`, so both can reuse cached account data.

### Account creation date

PostgreSQL supplies a creation timestamp for new users. The migration adds the nullable column before setting its default so existing accounts retain `null`. The shared profile response exposes an ISO timestamp or `null`. The page formats known dates in UTC using the active locale and shows a localized message when the date is unknown.

### Loading, errors, and shared skeletons

The profile displays `Skeleton` and `SkeletonText` from `@robots/ui` while the initial query is pending. The skeletons are decorative. The page supplies the localized loading status and the Retry action. The UI kit owns the visual variants and motion-safe animation, while each consumer controls layout and dimensions.

Both components accept a typed `as` prop and default to `div`. `SkeletonText` renders its decorative lines as `span` elements so it can also use a `p` wrapper. The warehouses list and account menu reuse these primitives and keep their own loading announcements and layouts. The account menu shows a placeholder while restoring the session or loading profile data and uses the fallback avatar if the profile request fails.

### Sign-out flow

The profile and account menu share `features/auth/logout`. It calls `POST /api/auth/logout` to end the current browser session. On success the client clears the local session and removes cached queries. The profile's guard then redirects to sign-in. Profile editing, password changes, and Telegram linking remain outside the scope of this change.
