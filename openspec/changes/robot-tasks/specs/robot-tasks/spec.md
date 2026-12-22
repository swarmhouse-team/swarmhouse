## ADDED Requirements

### Requirement: Manage planned tasks

The API SHALL let warehouse owners create and delete planned tasks. Owners and observers SHALL be able to list tasks with pagination ordered by ascending position. A task SHALL have a UUID and store source and destination station IDs and their names at creation. Deleting a warehouse SHALL remove its tasks.

#### Scenario: Write and read permissions

- **WHEN** an observer lists tasks and then attempts to create or delete a task
- **THEN** listing succeeds and both write requests return HTTP 403

#### Scenario: Invalid route

- **WHEN** an owner creates a task with matching stations or a station absent from the warehouse map
- **THEN** the API returns HTTP 400 `TASK_SAME_STATIONS` or HTTP 404 `STATION_NOT_FOUND`, respectively

### Requirement: Maintain stable task positions

The system SHALL assign unique nonnegative positions within each warehouse. Migration SHALL preserve the previous descending creation time and ID order. New tasks SHALL append after the highest remaining position, starting at zero for an empty queue. Direct and station-triggered removals SHALL leave surviving positions unchanged.

#### Scenario: Delete and append

- **WHEN** an owner removes position 1 from a queue at positions 0, 1, 2 and adds a task
- **THEN** the positions are 0, 2, 3 and a GET with offset 1 returns position 2 first

#### Scenario: Confirmed station removal

- **WHEN** removing a station deletes several tasks
- **THEN** unrelated tasks retain their positions and only the removed tasks generate task deletion events

### Requirement: Reorder a queue or a page

PUT /api/warehouses/:id/tasks/order SHALL allow only owners to permute the supplied taskIds. Without offset, the IDs SHALL match the entire queue. With a nonnegative offset, the IDs SHALL match the next 1 to 100 rows starting at that row offset, using the number of submitted IDs as the window length. The system SHALL validate membership and update positions atomically. The response SHALL contain the reordered items and the warehouse-wide total.

#### Scenario: Reorder the first page

- **WHEN** an owner swaps two IDs in a list of the first 100 tasks out of 101 and submits offset 0
- **THEN** the API returns the 100 ordered items and total 101, retaining the last task and its position

#### Scenario: Reorder across a position gap

- **WHEN** a page at offset 1 contains positions 1 and 3 and the owner reverses its IDs
- **THEN** the tasks exchange positions 1 and 3 and all rows outside the window remain unchanged

#### Scenario: Invalid request or insufficient permissions

- **WHEN** an owner submits duplicate IDs, an invalid UUID, a negative offset or an invalid page size
- **THEN** the API returns HTTP 400 without changes

#### Scenario: Observer attempts to reorder

- **WHEN** an observer submits a valid permutation
- **THEN** the API returns HTTP 403 without changes

#### Scenario: Membership changed

- **WHEN** a submitted ID belongs to another warehouse or the supplied set differs from the current queue or selected window after concurrent changes
- **THEN** the API returns HTTP 409 TASK_ORDER_CONFLICT without changing any positions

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

#### Scenario: Reorder notifications

- **WHEN** a changed permutation commits
- **THEN** the warehouse room SHALL receive one task.reordered event with warehouseId, ordered taskIds, matching positions and the submitted offset if present

#### Scenario: No change

- **WHEN** a permutation is unchanged, rejected or rolled back
- **THEN** no task.reordered event SHALL be emitted

#### Scenario: Warehouse room isolation

- **WHEN** a task is created or deleted in one warehouse
- **THEN** subscribers to its room receive the corresponding event and subscribers only to other rooms receive nothing
