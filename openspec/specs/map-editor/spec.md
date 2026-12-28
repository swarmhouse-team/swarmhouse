# map-editor Specification

## Purpose

The warehouse editor lets a dispatcher place and move objects on a warehouse map. The page includes a header, toolbar, map canvas, side panel, summary, and zoom controls. The `warehouse-map` widget renders objects at their `x` and `y` coordinates using data from a `WarehouseMapBody` fixture.

## Requirements

### Requirement: Page layout

The editor SHALL display a header, a toolbar on the left, a central map canvas, and a tabbed panel on the right. The summary and zoom controls SHALL appear over the canvas.

#### Scenario: Open the editor

- **WHEN** the user opens `/[locale]/warehouses/[roomId]`
- **THEN** the header, toolbar, map, side panel, summary, and zoom controls are visible

### Requirement: Header

The header SHALL display a back button, the warehouse name, the save status, undo and redo buttons, and a Save map button. Switching between the editor and dispatch views is outside the scope of this change.

#### Scenario: Initial save button state

- **WHEN** the editor opens
- **THEN** the Save map button is disabled

### Requirement: Active tool

The toolbar SHALL offer five tools: Select, Obstacle, Station, Robot, and Eraser. Exactly one tool SHALL be active at a time, with Eraser active initially. Clicking a tool SHALL activate it. A hint over the map SHALL describe the active tool.

#### Scenario: Switch tools

- **WHEN** the user clicks Station
- **THEN** Station becomes the only active tool

### Requirement: Place an object by clicking

With Obstacle, Station, or Robot active, the editor SHALL place an object of that type when the user left-clicks an empty cell. The editor SHALL determine the cell using the canvas position, zoom level, and pan offset. The selected tool SHALL remain active after placement.

#### Scenario: Place two stations in succession

- **WHEN** the user selects Station, zooms and pans the map, then clicks two different empty cells
- **THEN** each cell contains a station with its own ID and default name, the station count increases by two, and the header displays “Unsaved changes”

#### Scenario: Click an invalid location

- **WHEN** the user clicks an occupied cell or outside the grid with a placement tool active
- **THEN** the editor explains why placement failed and preserves the objects, counts, and save status

#### Scenario: Pan with a placement tool active

- **WHEN** the user drags with the right mouse button while Robot is active
- **THEN** the map pans and the robot count stays the same

### Requirement: Map viewport

The map viewport SHALL fill the available space below the header beside the side panel and resize with the browser window without a page reload. The editor SHALL load the map dynamically on the client and SHALL NOT render it on the server.

#### Scenario: Resize the window

- **WHEN** the user resizes the browser window
- **THEN** the viewport resizes while the editor retains its layout

### Requirement: Side panel

The side panel SHALL provide Add, Object, List, and Check tabs. The Add tab SHALL display draggable cards for obstacles, stations, and robots. Each card SHALL show the icon used on the map and the current count for that object type.

#### Scenario: Place an object using the keyboard

- **WHEN** the user presses Enter on a focused card and the map has an empty cell
- **THEN** the editor places the object in an empty cell nearest the center of the map

#### Scenario: Switch tabs

- **WHEN** the user clicks List
- **THEN** the List tab becomes active

### Requirement: Map summary and zoom controls

The summary SHALL display the map dimensions and the count of each object type from the current Zustand editor draft. The zoom controls SHALL show the current percentage and provide zoom out, zoom in, and center actions. Zoom SHALL start at 100%. Zoom in and zoom out SHALL multiply and divide the scale by 1.25, respectively. Zoom SHALL stay within 25–300%, with the corresponding control disabled at each limit. Center SHALL restore 100% zoom and center the map in the viewport.

#### Scenario: Initial fixture summary

- **WHEN** the editor displays the `warehouseMapMock` fixture
- **THEN** the summary shows a 20 × 20 map, 3 stations, 3 robots, and 48 obstacles

#### Scenario: Zoom in

- **WHEN** the user clicks zoom in at 100%
- **THEN** the zoom level becomes 125%

#### Scenario: Reach minimum zoom

- **WHEN** the zoom level is 25%
- **THEN** zoom out is disabled

#### Scenario: Center the map

- **WHEN** the user clicks Center at any zoom level
- **THEN** the editor restores 100% zoom and centers the map in the viewport

### Requirement: Drag and drop

When the user drags a card or an existing map object, the editor SHALL display a translucent copy in the cell under the pointer. The preview SHALL use blue for an available cell and red for an occupied cell or a location outside the grid. The editor SHALL mark the moving object's original cell with a dashed outline and treat it as a valid destination for that object.

#### Scenario: Add an object from the panel

- **WHEN** the user drops a card on an empty cell
- **THEN** the editor adds the object to the draft, updates the summary, and marks the map as having unsaved changes
- **AND** a new station or robot receives a new ID and an unused default name in the form `Станция N` or `RN`, respectively, where `N` is a number

#### Scenario: Move an existing object

- **WHEN** the user drops an existing object on a different empty cell
- **THEN** the object's coordinates change, the object counts stay the same, and a station or robot keeps its name and ID

#### Scenario: Cancel, return to the original cell, or drop at an invalid location

- **WHEN** the user cancels the drag, returns the object to its original cell, or drops it at an invalid location
- **THEN** the editor preserves the map, object counts, and save status

### Requirement: Fixture data

The editor SHALL initialize the map from the `warehouseMapMock` fixture in `@robots/shared`, using the `WarehouseMapBody` contract. The editor SHALL use the contract's `x` and `y` fields for coordinates and SHALL NOT introduce a separate format such as `col/row`.

#### Scenario: Validate the fixture

- **WHEN** the fixture is validated against `warehouseMapBodySchema`
- **THEN** validation succeeds

### Requirement: Server-side rendering

The editor route SHALL load without server-side rendering errors.

#### Scenario: Request the editor route

- **WHEN** the user opens `/[locale]/warehouses/[roomId]`
- **THEN** the server returns HTTP 200 without a server-side rendering error
