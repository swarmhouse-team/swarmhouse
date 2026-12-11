# Tasks

This checklist records the profile behavior implemented in SWARMHOUSE-36.

## 1. Profile data

- [x] 1.1 Store a creation timestamp for new users and preserve unknown dates for existing accounts.
- [x] 1.2 Return the authenticated user's creation timestamp through the shared profile response contract.

## 2. Profile page

- [x] 2.1 Add the localized profile route, protect it with the existing session guard, and link to it from the account menu.
- [x] 2.2 Show read-only personal details and handle an unknown creation date.
- [x] 2.3 Add the accessible loading state with shared UI-kit skeletons and the retry action for load failures.
- [x] 2.4 Reuse the sign-out action in the profile and the account menu.

## 3. Verification

- [x] 3.1 Cover profile rendering, loading recovery, and sign-out with frontend tests.
- [x] 3.2 Cover the authentication guard and the profile API response with existing test suites.
