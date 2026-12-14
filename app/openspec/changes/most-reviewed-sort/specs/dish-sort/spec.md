## ADDED Requirements

### Requirement: Most reviewed order
The system SHALL order dishes under the sort key `reviews` by their number of reviews, the most first; on a tie in reviews, by rating, the higher first; on a tie in both, by `rank`, the lower first. Sorting SHALL NOT change the list it is given.

#### Scenario: The most reviewed dish comes first
- **WHEN** the dishes are sorted by `reviews`
- **THEN** each dish has at least as many reviews as the one after it, and Koulouri, with 640 reviews, is first

#### Scenario: A tie in reviews goes to the higher rating
- **WHEN** two dishes with the same number of reviews and ratings 4.2 and 4.8 are sorted by `reviews`
- **THEN** the dish rated 4.8 comes first

#### Scenario: A tie in reviews and rating keeps the Recommended order
- **WHEN** two dishes with the same number of reviews and the same rating, of ranks 7 and 3, are sorted by `reviews` in either input order
- **THEN** the dish of rank 3 comes first

#### Scenario: The given list is not changed
- **WHEN** a list of dishes is sorted by `reviews`
- **THEN** the list given keeps its order

### Requirement: Most reviewed as a sort option
The system SHALL offer the sort key `reviews` with the label "Most reviewed" among the sort options, and the menu and the API SHALL accept it.

#### Scenario: The dropdown offers Most reviewed
- **WHEN** the sort options are listed
- **THEN** they include the value `reviews` with the label "Most reviewed"

#### Scenario: The menu sorts by most reviewed
- **WHEN** a menu page is asked for with sort `reviews`
- **THEN** its first dish is Koulouri

#### Scenario: The API sorts by most reviewed
- **WHEN** a client calls `GET /api/dishes?sort=reviews`
- **THEN** the JSON's first dish is Koulouri, the dish with the most reviews
