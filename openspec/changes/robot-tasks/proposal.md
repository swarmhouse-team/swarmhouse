## Why

SWARMHOUSE-38 needs a warehouse-level plan of robot deliveries before a simulation starts. A planned task records a route between two stations. Execution status and robot assignment belong to simulation.

## What Changes

- Add a task API, persistence and warehouse-room events.
- SWARMHOUSE-69 replaces newest-first listing with a persistent queue. Owners can reorder the whole queue or just a loaded page. Deletions preserve other tasks' positions.
- Require confirmation before removing stations with planned tasks.
- Limit the change to backend behavior and shared API contracts.

## Capabilities

### New Capabilities

- `robot-tasks`: Manage planned deliveries and their references to warehouse stations.

## Impact

- API Tasks and Warehouse modules, Prisma migrations, shared contracts and PostgreSQL integration tests.
