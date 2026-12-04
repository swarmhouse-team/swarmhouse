# Spec Delta

## MODIFIED Requirements

### Requirement: Create a warehouse

The system SHALL create a warehouse from a trimmed name of 1 to 100 characters and SHALL create an empty map at version 0 with it. The system SHALL make the user who creates the warehouse its `OWNER` in the same transaction. The response SHALL include the warehouse id, the stored name, the map id, and version 0.

#### Scenario: Valid name

- **WHEN** a client creates a warehouse with the name `North dock`
- **THEN** the warehouse is stored as `North dock` and the response contains a new warehouse id, a new map id, and version 0

#### Scenario: Creator becomes the owner

- **WHEN** a signed-in user creates a warehouse
- **THEN** that user is stored as the warehouse's `OWNER` and can rename and delete it

#### Scenario: Empty or oversized name

- **WHEN** a client creates a warehouse with a name that is empty after trim or longer than 100 characters
- **THEN** the system rejects the request and does not create a warehouse

#### Scenario: Unknown field

- **WHEN** a client creates a warehouse with a field other than `name`
- **THEN** the system rejects the request and does not create a warehouse

### Requirement: List warehouses

The system SHALL return only the warehouses where the current user is a member, as owner or observer, without map content and without pagination. `total` SHALL equal the number of returned items. A missing timestamp SHALL be `null`.

#### Scenario: Several warehouses

- **WHEN** a user lists warehouses and is a member of two stored warehouses
- **THEN** the response contains both records, no map cells, and `total` 2

#### Scenario: Warehouse of another user

- **WHEN** a user lists warehouses and another stored warehouse has no membership for that user
- **THEN** that warehouse is not in the response

## REMOVED Requirements

### Requirement: Open access at this stage

**Reason**: SWARMHOUSE-20 added warehouse roles. Warehouse commands now require a signed-in user with the right role.

**Migration**: Send an access JWT with every warehouse request. See the `warehouse-access` capability for the roles each command requires.
