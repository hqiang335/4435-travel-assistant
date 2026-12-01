## ADDED Requirements

### Requirement: Authenticated ownership
The system SHALL determine the owner on the server and keep guest storage and each account separate.

#### Scenario: A new device signs in
- **WHEN** the traveler signs in to the same service from another browser
- **THEN** their saved trips, private conversation history and deliberately saved preferences become available.

#### Scenario: Another traveler uses the same browser
- **WHEN** the previous traveler signs out and a different account signs in
- **THEN** the new traveler sees only data owned by that account.

### Requirement: Durable automatic synchronization
The system SHALL automatically upload saved changes and fetch remote changes, preserve offline writes, and resolve diverging revisions without silent data loss.

#### Scenario: A delayed edit races another device
- **WHEN** two devices submit changes against the same version
- **THEN** storage accepts a consistent version and the client reconciles or preserves conflicting work before marking it synchronized.

#### Scenario: Connection is restored
- **WHEN** an account has pending local changes when it reconnects
- **THEN** the client retries synchronization and indicates its outcome.

### Requirement: Guest import
The system SHALL let a signed-in user explicitly bring guest data into their account while preserving the source and avoiding duplicate imports.

#### Scenario: Existing browser data
- **WHEN** a user chooses to import previously saved guest trips and conversations
- **THEN** those records become available to that account on another device and the original guest workspace remains readable.
