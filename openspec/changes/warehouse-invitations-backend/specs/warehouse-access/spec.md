# warehouse-access Specification

## ADDED Requirements

### Requirement: Warehouse participant list

The system SHALL let any member of a warehouse list its active members and its pending invitations. Each active member SHALL include its user id, name, email, and role. Each pending invitation SHALL include its id, email, and role, and SHALL be marked as pending. A user who is not a member SHALL get `WAREHOUSE_NOT_FOUND`.

#### Scenario: Observer lists participants

- **WHEN** an observer requests the participant list of the warehouse
- **THEN** the system returns the active members and the pending invitations with their roles

#### Scenario: Non-member lists participants

- **WHEN** a user without membership requests the participant list
- **THEN** the system responds with `WAREHOUSE_NOT_FOUND` (404)

### Requirement: Invite a participant

The system SHALL let an owner invite an email address with the `OWNER` or `OBSERVER` role. The system SHALL normalize the email the same way as user emails. The invitation SHALL stay pending and SHALL NOT create a membership. The system SHALL reject an invitation when the email already belongs to an active member with `MEMBER_ALREADY_EXISTS` (409), or when a pending invitation for that email exists with `INVITATION_ALREADY_EXISTS` (409).

#### Scenario: Owner invites an observer

- **WHEN** an owner invites a new email with the observer role
- **THEN** the system stores a pending invitation with that role and returns it, and no membership is created

#### Scenario: Duplicate invitation

- **WHEN** an owner invites an email that already has a pending invitation
- **THEN** the system responds with `INVITATION_ALREADY_EXISTS` (409) and stores nothing new

#### Scenario: Observer invites

- **WHEN** an observer sends an invitation
- **THEN** the system responds with `FORBIDDEN` (403) and stores nothing

### Requirement: Revoke an invitation

The system SHALL let an owner revoke a pending invitation. A missing invitation or an invitation of another warehouse SHALL respond with `INVITATION_NOT_FOUND` (404).

#### Scenario: Owner revokes

- **WHEN** an owner revokes a pending invitation of the warehouse
- **THEN** the system deletes the invitation and responds with no content

### Requirement: Change and remove participants

The system SHALL let an owner change the role of another active member and remove another active member. An owner SHALL NOT change their own role or remove themselves, and the system SHALL respond with `CANNOT_MODIFY_SELF` (422). The system SHALL NOT leave a warehouse without an owner: changing or removing the last `OWNER` SHALL respond with `LAST_OWNER` (409). A missing member SHALL respond with `MEMBER_NOT_FOUND` (404).

#### Scenario: Owner promotes an observer

- **WHEN** an owner changes an observer's role to `owner`
- **THEN** the member's role is stored as `OWNER`

#### Scenario: Owner changes own role

- **WHEN** an owner changes their own role
- **THEN** the system responds with `CANNOT_MODIFY_SELF` (422) and the role is unchanged

#### Scenario: Last owner is demoted

- **WHEN** an owner changes the role of the only remaining owner
- **THEN** the system responds with `LAST_OWNER` (409) and the role is unchanged

#### Scenario: Owner removes a participant

- **WHEN** an owner removes an observer of the warehouse
- **THEN** the membership is deleted and the warehouse remains readable by the owner

#### Scenario: Observer changes roles

- **WHEN** an observer changes or removes a participant
- **THEN** the system responds with `FORBIDDEN` (403) and nothing changes
