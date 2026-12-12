# warehouse-access Specification

## Purpose

Defines who may read and change a warehouse, its map, and its live events, over HTTP and the warehouse socket.

## Requirements

### Requirement: Signed-in user

The system SHALL require a valid access JWT in `Authorization: Bearer` for every warehouse and map HTTP endpoint. A missing or invalid token SHALL respond with 401.

#### Scenario: No token

- **WHEN** a client calls `GET /api/warehouses` without an access token
- **THEN** the system responds with 401 and returns no warehouses

### Requirement: Warehouse roles

A warehouse member SHALL have exactly one role: `OWNER` or `OBSERVER`. An owner and an observer SHALL be able to read the warehouse metadata and its map. Renaming a warehouse, deleting it, and editing its map SHALL require the `OWNER` role.

#### Scenario: Observer reads the map

- **WHEN** an observer reads the map of the warehouse
- **THEN** the system returns the map

#### Scenario: Observer edits the map

- **WHEN** an observer sends a map operation for the warehouse
- **THEN** the system responds with `FORBIDDEN` (403) and the map is unchanged

#### Scenario: Observer renames or deletes

- **WHEN** an observer renames or deletes the warehouse
- **THEN** the system responds with `FORBIDDEN` (403) and the warehouse is unchanged

### Requirement: Hidden warehouses

The system SHALL answer a user who is not a member of a warehouse the same way as for a warehouse that does not exist: `WAREHOUSE_NOT_FOUND` for the warehouse, and `MAP_NOT_FOUND` for a map edit addressed by map id.

#### Scenario: Read another user's warehouse

- **WHEN** a user reads a warehouse where they have no membership
- **THEN** the system responds with `WAREHOUSE_NOT_FOUND` (404)

#### Scenario: Edit another user's map

- **WHEN** a user sends a map operation for a map whose warehouse has no membership for that user
- **THEN** the system responds with `MAP_NOT_FOUND` (404) and the map is unchanged

### Requirement: Socket authentication

The `/warehouse` socket SHALL accept a connection only with a valid access JWT in `handshake.auth.token`. A missing or invalid token SHALL fail the connection. The system SHALL disconnect the socket when the token expires.

#### Scenario: No token on connect

- **WHEN** a client connects to `/warehouse` without `auth.token`
- **THEN** the connection fails with `connect_error` and the socket cannot subscribe

#### Scenario: Token expires

- **WHEN** the access token of a connected socket expires
- **THEN** the server disconnects that socket

### Requirement: Socket access by role

The system SHALL let a socket subscribe only to a warehouse where its user is a member. A non-member SHALL get `WAREHOUSE_NOT_FOUND`. A map edit over the socket SHALL require the `OWNER` role, as the HTTP map edit does.

#### Scenario: Non-member subscribes

- **WHEN** a socket subscribes to a warehouse where its user has no membership
- **THEN** the acknowledgement fails with `WAREHOUSE_NOT_FOUND` and the socket is not subscribed

#### Scenario: Observer edits over the socket

- **WHEN** an observer's socket sends `warehouse.map.edit`
- **THEN** the acknowledgement fails with `FORBIDDEN` and the map is unchanged
