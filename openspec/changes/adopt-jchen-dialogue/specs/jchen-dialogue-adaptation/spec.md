## ADDED Requirements

### Requirement: Model owns the conversation
The assistant MUST use the PR #50 dialogue instructions as its default decision loop and expose current specialist abilities as tools, without a preceding intent classifier. Program checks SHALL continue to protect saves, fixed arrangements and authorization.

#### Scenario: Unknown preferences
- **WHEN** a blank Chengdu day has no preferences and the traveler asks for an itinerary
- **THEN** the model asks one or two meaningful questions linked to interests, pace or companions and offers relevant choices
- **AND** it does not demand two existing dates or invent saved preferences

#### Scenario: Known preferences and delegation
- **WHEN** the traveler has answered the questions or delegates choices
- **THEN** it uses that context to research and create a discussion draft with proposed stops, sequence, durations and explicit assumptions
- **AND** it asks only decision-relevant follow-ups, does not expose an accept/save button, and preserves the official trip and existing preview
- **AND** it generates a formal preview only when explicitly asked to preview, arrange into the trip or modify the trip

#### Scenario: Discussion draft becomes a formal preview
- **WHEN** the traveler revises the discussion draft and then asks to arrange it into the day
- **THEN** the model retains the agreed stops and meal slots, resolves real map identities, and computes a formal preview
- **AND** writing still requires explicit acceptance of that preview

#### Scenario: New abilities and controlled save
- **WHEN** the traveler requests weather, multi-day allocation, meal slots or changes the departure time
- **THEN** the main dialogue model can call the corresponding adapted tools
- **AND** no tool saves the proposed itinerary without explicit acceptance; refresh and undo remain consistent

### Requirement: Complete preference form
The editor MUST show the original groups of seven interests, six tastes, six exclusions, spending, pace, per-meal budget and custom text, with separate trip and long-term scopes. Saving SHALL be atomic and retain unrelated scoped records.

#### Scenario: Save and reload
- **WHEN** multiple options and custom text are saved, the page is refreshed, and the panel is reopened
- **THEN** the selections and text are restored and available in the model context

#### Scenario: Concurrent update or invalid field
- **WHEN** a field is invalid or the selected scope changed in another tab
- **THEN** saving fails without partially applying other fields

### Requirement: Recommendations precede map resolution
The assistant MUST first research recommendations and then locate their names on AMap for general nearby requests. Geographic search SHALL be an explicit fallback after unavailable recommendations or an explicit user request.

#### Scenario: Name variants
- **WHEN** a supplier name has no literal map match
- **THEN** the resolver tries normalized names, brand and branch variants, using city, category, quoted address and landmark evidence
- **AND** it preserves the supplier name and maps only a supported identity

#### Scenario: Ambiguity or unresolved recommendation
- **WHEN** multiple branches remain plausible or no reliable pin is found
- **THEN** the recommendation remains visible with the matching issue and concrete alternatives; a different branch is not silently substituted

### Requirement: Grounded multi-turn delivery
The main model MUST own the delivered discussion plan. Every answer and supplier request SHALL distinguish the saved Trip, unaccepted proposals and historical suggestions. Selected recommendations SHALL be the only map cards delivered. Source markers SHALL reference real sources and source panels SHALL identify excerpts versus complete platform responses.

#### Scenario: Current schedule differs from a previous draft
- **WHEN** two saved morning visits differ from an earlier afternoon suggestion and the traveler asks about the selected place
- **THEN** the current saved times and durations are used by the assistant and research tools
- **AND** a request for food nearby uses that place as the anchor without claiming it is the traveler's GPS position

#### Scenario: Alternative groups and meal coverage
- **WHEN** a traveler asks to arrange one of two alternative afternoon groups after a panda visit, with an evening stop
- **THEN** the model selects a group under delegation or asks for the unresolved choice, and never schedules both by default
- **AND** the full-day plan includes lunch and dinner slots or explains the agreed exception before offering acceptance

#### Scenario: Complete source viewing
- **WHEN** the user expands a platform source
- **THEN** the full returned text retains its structure, is distinguished from the admitted excerpt, and no internal citation placeholders appear in the answer
