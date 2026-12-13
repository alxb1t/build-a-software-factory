## ADDED Requirements

### Requirement: Subtotal counts quantity
The cart's subtotal SHALL be the sum, over the cart's lines, of each dish's price in cents times its quantity, and SHALL count a dish with its price on request as 0.

#### Scenario: Two of a dish count twice
- **WHEN** the cart holds two Gyros pita at 390 cents each
- **THEN** the subtotal is 780 cents

#### Scenario: Mixed lines add up by quantity
- **WHEN** the cart holds two Koulouri at 120 cents and one Frappé at 250 cents
- **THEN** the subtotal is 490 cents

#### Scenario: A dish with its price on request adds nothing
- **WHEN** the cart holds two Tsipouro, whose price is on request, and one Koulouri at 120 cents
- **THEN** the subtotal is 120 cents

### Requirement: Distance to free delivery
The system SHALL give delivery free from a subtotal of 1500 cents. For a subtotal below 1500 cents it SHALL report that free delivery is not reached, the cents still missing (1500 less the subtotal), and the percent reached (the subtotal times 100 divided by 1500, rounded down). For a subtotal of 1500 cents or more it SHALL report that free delivery is reached.

#### Scenario: Below the threshold
- **WHEN** the subtotal is 1270 cents
- **THEN** free delivery is not reached, 230 cents are missing, and the percent reached is 84

#### Scenario: Exactly at the threshold
- **WHEN** the subtotal is 1500 cents
- **THEN** free delivery is reached

#### Scenario: Above the threshold
- **WHEN** the subtotal is 1800 cents
- **THEN** free delivery is reached

#### Scenario: Nothing priced yet
- **WHEN** the subtotal is 0 cents
- **THEN** free delivery is not reached, 1500 cents are missing, and the percent reached is 0

#### Scenario: Dishes with their price on request do not count toward it
- **WHEN** the cart holds three Tsipouro, whose price is on request, and three Bougatsa with cream at 320 cents each
- **THEN** the distance is worked out from a subtotal of 960 cents: 540 cents are missing and the percent reached is 64

### Requirement: The cart shows the free delivery note
The open cart with at least one line SHALL show, in its footer above the subtotal, the free delivery note: below the threshold the text "Add <missing amount> more for free delivery", the amount written by `formatPrice`, with a progress bar whose value is the percent reached out of 100; at or above the threshold the text "Free delivery" and no progress bar.

#### Scenario: Below the threshold the note names the amount and shows the bar
- **WHEN** the note is drawn for a subtotal of 1270 cents
- **THEN** it reads "Add 2,30 € more for free delivery", the amount as `formatPrice(230)` writes it, and holds a progress bar with value 84 out of 100

#### Scenario: At the threshold the note says free delivery
- **WHEN** the note is drawn for a subtotal of 1500 cents
- **THEN** it reads "Free delivery" and holds no progress bar

#### Scenario: Above the threshold the note says free delivery
- **WHEN** the note is drawn for a subtotal of 2000 cents
- **THEN** it reads "Free delivery" and holds no progress bar

#### Scenario: Only dishes with their price on request
- **WHEN** the note is drawn for a cart whose only lines are Tsipouro, whose price is on request
- **THEN** it reads "Add 15,00 € more for free delivery" and holds a progress bar with value 0
