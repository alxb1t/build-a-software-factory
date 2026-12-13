## ADDED Requirements

### Requirement: Saved cart format
The system SHALL turn a cart into a saved string that lists, in the cart's order, each line with a quantity above zero as its dish id and quantity, and SHALL turn a saved string back into a cart by looking each id up in the given menu.

#### Scenario: Dishes and quantities round-trip
- **WHEN** a cart holding 2 koulouri then 1 frappe is saved and the saved string is restored against `DISHES`
- **THEN** the restored cart holds koulouri with quantity 2 then frappe with quantity 1, in that order, each line's dish equal to the menu's dish of that id

#### Scenario: An empty cart round-trips as empty
- **WHEN** an empty cart is saved and the saved string is restored against `DISHES`
- **THEN** the restored cart is empty

#### Scenario: A dish no longer on the menu is dropped
- **WHEN** a saved string lists koulouri with quantity 2 and an id that no dish in the menu has
- **THEN** the restored cart holds only koulouri with quantity 2

#### Scenario: A line with a bad quantity is dropped
- **WHEN** a saved string lists koulouri with quantity 0, frappe with quantity -1, gyros-pita with quantity 1.5, tyropita with quantity "2" and baklava with quantity 3
- **THEN** the restored cart holds only baklava with quantity 3

#### Scenario: Nothing saved restores an empty cart
- **WHEN** the saved value is null
- **THEN** the restored cart is empty

#### Scenario: An unreadable saved value restores an empty cart
- **WHEN** the saved value is not valid JSON, or is valid JSON that is not an array, such as `{"koulouri":2}`
- **THEN** the restored cart is empty and nothing is thrown

### Requirement: Cart kept in browser storage
The system SHALL write the saved cart to a storage under the key `thessaloniki-bites:cart` and SHALL read it back from that key, and SHALL never throw when the storage is absent or fails.

#### Scenario: A stored cart is loaded back
- **WHEN** a cart holding 2 koulouri is stored in a storage and then loaded from the same storage against `DISHES`
- **THEN** the storage holds a value under `thessaloniki-bites:cart` and the loaded cart holds koulouri with quantity 2

#### Scenario: An emptied cart is stored as empty
- **WHEN** a cart holding 2 koulouri is stored, then an empty cart is stored, then the cart is loaded from the same storage
- **THEN** the loaded cart is empty

#### Scenario: A storage that throws is ignored
- **WHEN** the storage's `getItem` and `setItem` both throw
- **THEN** storing the cart throws nothing and loading the cart returns an empty cart

#### Scenario: No storage at all
- **WHEN** the storage is undefined, as on the server
- **THEN** storing the cart throws nothing and loading the cart returns an empty cart

### Requirement: The menu page keeps its cart across a reload
The menu page SHALL load the stored cart from `window.localStorage` once after it mounts and SHALL store the cart each time it changes after that load, so that a reload shows the same dishes and quantities.

#### Scenario: The page restores the cart after a reload
- **WHEN** the customer has 2 koulouri in the cart and reloads the page
- **THEN** the cart badge and the cart panel show 2 koulouri again

#### Scenario: The first render does not wipe the stored cart
- **WHEN** the page mounts with a stored cart and its state still holds the initial empty cart
- **THEN** the stored cart is not overwritten with the empty cart before it has been loaded
