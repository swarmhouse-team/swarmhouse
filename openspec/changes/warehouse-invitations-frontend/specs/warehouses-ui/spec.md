# warehouses-ui Specification

## MODIFIED Requirements

### Requirement: Warehouse participants

The Users tab SHALL display the dialog description, an invite form with an email field and a role select, the participant list with identity, email or invitation state, role, and the removal action, a counter of active and pending participants, and a hint that role changes apply immediately. Invitations SHALL create pending participants with the selected role without sending real email.

#### Scenario: Invite form

- **WHEN** the owner opens the Users tab
- **THEN** the invite form shows an email field, a role select with the observer role selected by default, and the invite action

#### Scenario: Invite a new email

- **WHEN** the owner submits a valid email that is not already in the participant list
- **THEN** a pending participant with the selected role is added immediately, its row shows the status «Invitation sent» with the role, and no real email is sent

#### Scenario: Participant counter

- **WHEN** the participant list changes
- **THEN** the counter shows the number of active participants and the number of pending participants

#### Scenario: Duplicate invitation

- **WHEN** the submitted email already belongs to an active or pending participant
- **THEN** a localized form error is displayed and another participant is not added

#### Scenario: Pending participant role

- **WHEN** a participant has a pending invitation
- **THEN** its role select is disabled and its status badge shows the localized pending state

#### Scenario: Current user

- **WHEN** the participant row represents the current user
- **THEN** its role cannot be changed and its removal action is not displayed

#### Scenario: Other participant

- **WHEN** the owner changes another active participant's role or removes that participant
- **THEN** the change is applied immediately to local warehouse state

#### Scenario: Footer hint

- **WHEN** the Users tab is displayed
- **THEN** the footer shows the localized hint that role changes apply immediately, next to the Done action
