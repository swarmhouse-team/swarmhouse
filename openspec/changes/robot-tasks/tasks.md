## Implementation

- [x] Add shared contracts, task persistence, Swagger and warehouse-room events.
- [x] Serialize task creation and station removal and require confirmation for linked tasks.
- [x] Scope keys to the creating owner and bound concurrent retries.
- [x] Cover permissions, independent owner keys, concurrent writes, rollback and event delivery in tests.

## SWARMHOUSE-69

- [x] Migrate existing plans and list by persistent position.
- [x] Validate and apply full and paginated permutations under the warehouse lock.
- [x] Keep surviving positions stable on direct and station-triggered deletion.
- [x] Document contracts and cover pagination, permissions, conflicts, rollback and events.
