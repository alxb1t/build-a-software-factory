## ADDED Requirements

### Requirement: Sort by most reviewed

The system SHALL offer a sort key `reviews`, labelled "Most reviewed", that orders dishes by their number of reviews, the most first; on a tie in reviews, by rating, the higher first; on a tie in both, by `rank`, the lower first. Sorting SHALL NOT change the list it is given.

#### Scenario: Most reviewed first

- **WHEN** the dishes are sorted by `reviews`
- **THEN** every dish has at least as many reviews as the dish after it, and Koulouri (640 reviews) is first, then Gyros pita (534)

#### Scenario: A tie in reviews goes to the higher rating

- **WHEN** two dishes with the same number of reviews and ratings 4.5 and 4.8 are sorted by `reviews`
- **THEN** the dish rated 4.8 comes first

#### Scenario: A tie in reviews and rating keeps the recommended order

- **WHEN** two dishes with the same number of reviews and the same rating, of ranks 7 and 2, are sorted by `reviews`
- **THEN** the dish of rank 2 comes first

#### Scenario: The given list is left as it was

- **WHEN** a list of dishes is sorted by `reviews`
- **THEN** the list given keeps its order

### Requirement: Most reviewed in the sort options

The system SHALL list "Most reviewed", with the value `reviews`, as the last entry of the sort options, after "Rating".

#### Scenario: The option is last

- **WHEN** the sort options are read
- **THEN** the last entry is `{ value: "reviews", label: "Most reviewed" }` and the one before it is Rating

### Requirement: Most reviewed through the API

The system SHALL sort a menu page by most reviewed when `GET /api/dishes` is given `sort=reviews`.

#### Scenario: The API sorts by most reviewed

- **WHEN** a menu page is asked for with `sort=reviews`
- **THEN** its first dish is Koulouri and its second Gyros pita

#### Scenario: An unknown sort still falls back

- **WHEN** a menu page is asked for with `sort=cheapest`
- **THEN** its first dish is the one of rank 1
