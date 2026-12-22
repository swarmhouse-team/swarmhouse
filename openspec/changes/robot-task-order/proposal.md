## Why

SWARMHOUSE-69 lets warehouse owners set the delivery queue order and rearrange a loaded page without fetching the entire queue.

## What Changes

- Migrate existing plans in their previous display order and append new tasks at the end.
- Add an owner-only endpoint for ordering a queue or a page and publish committed changes to the warehouse room.
- Preserve positions of surviving tasks on deletion.

## Capabilities

### Modified Capabilities

- `robot-tasks`: Replace newest-first listing with persistent queue order and support reordering.

## Impact

The change affects the tasks API, PostgreSQL migration, shared contracts, Swagger, realtime events and integration tests.
