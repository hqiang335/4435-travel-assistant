## ADDED Requirements

### Requirement: Authenticated ownership
The system SHALL determine the owner on the server and keep guest storage and each account separate.

#### Scenario: A new device signs in
- **WHEN** the traveler signs in to the same service from another browser
- **THEN** their saved trips, private conversation history and deliberately saved preferences become available.

#### Scenario: Another traveler uses the same browser
- **WHEN** the previous traveler signs out and a different account signs in
- **THEN** the new traveler sees only data owned by that account.

### Requirement: Independent email login
The standalone workspace SHALL accept an email address and password without redirecting to an external identity provider or requiring an email on ordinary sign-in.

#### Scenario: A classmate visits the free demo
- **WHEN** a visitor creates an email account and signs in from another browser on the same HTTPS origin
- **THEN** both sessions access the same durable workspace using that email and password, including after a service restart.

#### Scenario: The public Studio opens the workspace in a frame
- **WHEN** a signed-out visitor opens the official ModelScope full-screen share page and chooses to sign in
- **THEN** the workspace accepts the email and password inside that page and confirms the server session before showing the account as signed in.

#### Scenario: Existing accounts and email normalization
- **WHEN** an email differs only by case, a traveler signs in with an existing local username, or an external identity has the same email
- **THEN** the system recognizes the original standalone login without creating duplicates and maintains ownership boundaries between deployments and identity providers.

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
