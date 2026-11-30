# Model-led travel assistant verification — 2026-11-26

The production HTTP path now uses `lib/conversation-agent.mjs`: the model chooses validated tools and reads the current Trip, selected discussion scope, recent venue IDs, ordered candidates, manual preferences and pending operation state. The old Coordinator/keyword pipeline is reachable only through an internal compatibility option for historical fixtures; HTTP input cannot enable it. Trip changes remain previews until the user's accept button and signed version/memory checks succeed.

## Evidence

- `live-api.json`: real DeepSeek + AMap, separate from mocked regressions. Includes three cafe candidates, third selection, introduction before accepting, second selection after the question, focused introduction, signed acceptance, saved introduction, cancellation and Hangzhou replacement using the user's original wording.
- Mixed saved-preference recommendation returned both a church/architecture card and dining cards (reference spends63/80 within the explicit80 ceiling).
- Real reorder tested walking, cycling, transit and driving. Walking90→56, cycling44→40 and driving35→31 minutes in these samples. The initial transit sample incorrectly proposed54→57; final recheck preserves the original and returns `unchanged`. This is candidate comparison, not a claim of a global optimal route.
- Initial Nanjing prose confused the departure clock; final recheck explicitly distinguishes13:30 departure,13:00 arrival deadline and30-minute buffer. Time labels are now formatted in the trusted Trip context.
- `browser.json` and PNGs: actual UI, IndexedDB/local storage save/readback, current trip map/list, refresh and single-step undo. Discussion selector retained scrollTop2637 exactly. Preferences survive a new chat and reload, clear survives reload.
- Automatic regressions distinguish the historical compatibility fixtures from new tool-protocol tests. New tests exercise the actual AI SDK tool-call exchange, immutable original rows, preview entity identity, second/third candidate order, pre/post acceptance reads, pending cancellation, invalid IDs/same-point route, mixed cards, budget override, exact train clocks, large registries, API router isolation, slower repaired-order rejection and all four transport modes.

## Known boundaries

Current single-day planner supports at most8 activities and one actual change calculation per turn. Accept requires a current signed preview; route previews retain their existing five-minute lifetime. Unknown provider facts remain unknown; semantic recommendation quality still merits human review. No rain/indoor feature or next project phase was started. No GitHub push or PR was made. Existing external supplier credentials were not added or changed. The Notion E03 page remained inaccessible (404), so progress is recorded in this repository rather than claimed synced.

## Short human acceptance path

1. With the three-stop Chengdu trip, ask for three cafes after the hotel and before the park,20 minutes, preview only. Ask about the third before accepting, then choose the second. Check the choice preserves position and duration. Open its card and return to the preview; accept only when satisfied.
2. Save architecture/history, spicy taste and an80-yuan dining ceiling in Preferences. Start a new chat and ask for a characteristic venue plus a restaurant. Judge whether reasons fit your preferences and both categories have usable cards. Clear and refresh to verify it stops applying.
3. Use the Hangzhou replacement and Nanjing conflict requests unchanged. Judge whether the answer is specific and natural. For reorder, a slower candidate must not be presented as an improvement.

Release:398 tests,396 passed,0 failed,2 optional supplier CLI checks skipped; TypeScript and Worker build passed. v11 published successfully; production assets, real add preview, introduction before acceptance, signed acceptance and saved-state followup passed. See checks.json,production-api.json and publication.json. The production browser handoff timed out; the real browser interaction proof is from localhost and is not presented as production UI evidence.
