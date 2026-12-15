# robot-tasks Specification

## Purpose

Warehouse owners plan robot deliveries as tasks that link two stations of a warehouse map, before the simulation runs; observers can view the plan.

## Requirements

### Requirement: Manage planned tasks

The API SHALL let warehouse owners create and delete planned tasks. Owners and observers SHALL be able to list tasks with pagination ordered by creation time and ID descending. A task SHALL have a UUID and store source and destination station IDs and their names at creation. Deleting a warehouse SHALL remove its tasks.

#### Scenario: Write and read permissions

- **WHEN** an observer lists tasks and then attempts to create or delete a task
- **THEN** listing succeeds and both write requests return HTTP 403

#### Scenario: Invalid route

- **WHEN** an owner creates a task with matching stations or a station absent from the warehouse map
- **THEN** the API returns HTTP 400 `TASK_SAME_STATIONS` or HTTP 404 `STATION_NOT_FOUND`, respectively

### Requirement: Scope idempotency to the creating owner

The API SHALL require an idempotency key and enforce uniqueness per warehouse and creator. A first successful request SHALL return HTTP 201. A same-route replay SHALL return HTTP 200 with the existing task. Reusing the key for a different route in the same scope SHALL return HTTP 409 `IDEMPOTENCY_KEY_CONFLICT`.

#### Scenario: Two owners use the same key

- **WHEN** two owners of the same warehouse create tasks using the same key
- **THEN** each request creates its own task and each owner can replay their own request

#### Scenario: Concurrent replays

- **WHEN** the same owner submits two matching requests concurrently
- **THEN** the API creates one task and both responses identify it

#### Scenario: Concurrent changes prevent creation

- **WHEN** three insert attempts lose to competing writes and each winning task is already gone when read back
- **THEN** the API returns HTTP 503 `SERVICE_UNAVAILABLE` and the caller can retry with the same key

### Requirement: Protect station references

The system SHALL serialize task creation and removal of the referenced station. If a station has tasks, removal SHALL require `confirm: true` and a confirmation token for the current set of tasks. Station and task deletion SHALL commit in one transaction.

#### Scenario: Confirmation required or stale

- **WHEN** an owner removes a referenced station without confirmation or with a stale token
- **THEN** the API returns HTTP 409 `STATION_IN_USE` with `stationId`, `count` and a current `confirmationToken` in the relevant `details[].params` entry, and preserves the station and tasks

#### Scenario: Valid confirmation

- **WHEN** an owner confirms removal with a current map version and token
- **THEN** the station and all tasks referencing it are removed, while unrelated tasks remain

#### Scenario: Stale map version or rollback

- **WHEN** map version validation or saving fails
- **THEN** the station and its tasks remain and no task deletion events are emitted

### Requirement: Publish committed task changes

The system SHALL publish `task.created` and `task.deleted` to the corresponding warehouse room after commit. A confirmed station removal SHALL publish one deletion event per removed task. Replays and rolled-back operations SHALL produce no task events.

#### Scenario: Warehouse room isolation

- **WHEN** a task is created or deleted in one warehouse
- **THEN** subscribers to its room receive the corresponding event and subscribers only to other rooms receive nothing
