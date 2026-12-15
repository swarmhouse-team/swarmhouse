# user-profile Specification

## Purpose

Signed-in users can see which account they are using, view its read-only details and end the session on the current device.

## Requirements

### Requirement: Profile access

The web client SHALL expose the profile under the current locale and SHALL display its content only after confirming that the user is authenticated.

#### Scenario: Signed-in user opens the profile

- **WHEN** a signed-in user selects Profile in the account menu or navigates directly to `/[locale]/profile`
- **THEN** the profile opens in the active locale

#### Scenario: Guest opens the profile

- **WHEN** a visitor opens the profile and no valid session can be restored
- **THEN** the visitor is redirected to the sign-in page for the active locale and personal details are not displayed

### Requirement: Read-only personal details

The profile SHALL display an avatar with initials, the current user's name and email, and the account creation date when known. Name and email SHALL be read-only. The authenticated profile API SHALL return the current user's creation date as an ISO timestamp or `null` when it is unknown.

#### Scenario: The creation date is known

- **WHEN** the current user's profile loads with a creation timestamp
- **THEN** the personal details card displays their initials, name, and email, and the card footer shows the date formatted in the active locale

#### Scenario: An existing account has no creation date

- **WHEN** the current user's profile loads with a `null` creation timestamp
- **THEN** the card shows a localized message that the creation date is unknown

### Requirement: Profile loading and recovery

The profile SHALL show a skeleton and an accessible loading status while its initial data is loading. If that request fails, the page SHALL show a localized error and a Retry action.

#### Scenario: Profile data is pending

- **WHEN** the signed-in user opens the profile and their details are still loading
- **THEN** the personal details area shows a skeleton and exposes a loading message to assistive technology

#### Scenario: A failed request is retried

- **WHEN** the initial profile request fails
- **THEN** the page shows an error message and a Retry button
- **AND** selecting Retry requests the profile again and displays the details when the request succeeds

### Requirement: Sign out from the profile

The account card SHALL provide a sign-out action for the current browser session. Successful sign-out SHALL clear the locally held session and cached account data and redirect the user to the sign-in page.

#### Scenario: The user signs out

- **WHEN** the user selects Sign out and the server successfully ends the current session
- **THEN** the user is redirected to sign-in and reopening the profile requires authentication
- **AND** sessions on other devices remain active
