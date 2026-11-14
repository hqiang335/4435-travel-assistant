// Offline design checks. This file is not connected to a production API.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isTrip } from '../../public/demo/trip.js';

const require = createRequire(import.meta.url);
const Ajv = require('ajv'); // Pinned in this isolated design tool's package.json.
const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const schema = read('message.schema.json');
const examples = read('examples.json');
const ajv = new Ajv({ allErrors: true, strict: true });
const shape = ajv.compile(schema);
const authorizationShape = ajv.compile({ $ref: schema.$id + '#/definitions/authorization' });
const clone = value => JSON.parse(JSON.stringify(value));

function issues(message, scenario) {
  const out = [];
  if (!shape(message)) return ['INVALID_MESSAGE_SHAPE'];
  const snapshot = scenario.snapshot;
  if (message.trip_id !== snapshot.trip_id || message.snapshot_id !== snapshot.snapshot_id ||
      message.base_version !== snapshot.base_version || snapshot.trip.version !== snapshot.base_version)
    out.push('SNAPSHOT_MISMATCH');
  if (!(message.message_type === 'goal' && message.authorization_ref === null) &&
      message.authorization_ref !== scenario.server_authorization.grant_ref)
    out.push('AUTHORIZATION_REFERENCE_MISMATCH');
  if (message.context_ref !== (scenario.context?.context_ref ?? null)) out.push('UNKNOWN_CONTEXT');
  const evidence = new Set(scenario.evidence_ids);
  if (message.message_type === 'goal' && message.payload.location_required && !scenario.context)
    out.push('CONTEXT_UNAVAILABLE');
  if (message.message_type === 'recommendations') {
    for (const c of message.payload.candidates) {
      const p = snapshot.trip.place_refs[c.place_ref_id] || scenario.run_place_refs[c.place_ref_id]?.place_ref;
      if (!p || c.entity.provider !== p.provider || c.entity.provider_id !== p.providerId ||
          c.entity.city !== snapshot.trip.city) out.push('UNKNOWN_PLACE');
      if (c.evidence_refs.some(id => !evidence.has(id))) out.push('UNKNOWN_EVIDENCE');
    }
  }
  if (message.message_type === 'proposal_draft') {
    const grant = scenario.server_authorization;
    const introduced = new Set();
    const removed = new Set(message.payload.operations.filter(x => x.op === 'remove_activity').map(x => x.activity_id));
    for (const op of message.payload.operations) {
      if (!grant.allowed_operations.includes(op.op)) out.push('UNAUTHORIZED_OPERATION');
      const a = snapshot.trip.activities.find(x => x.id === op.activity_id);
      if (op.op === 'insert_activity') {
        if (a || introduced.has(op.activity_id)) out.push('DUPLICATE_ACTIVITY');
        introduced.add(op.activity_id);
        const staged = scenario.run_place_refs[op.place_ref_id];
        const p = snapshot.trip.place_refs[op.place_ref_id] || staged?.place_ref;
        if (a || !p || p.city !== snapshot.trip.city) out.push('UNKNOWN_PLACE');
        if (!snapshot.trip.place_refs[op.place_ref_id] && staged?.selection_status !== 'confirmed')
          out.push('UNCONFIRMED_PLACE');
      } else {
        if (!a) out.push('UNKNOWN_ACTIVITY');
        if (!grant.activity_ids.includes(op.activity_id)) out.push('UNAUTHORIZED_ACTIVITY');
        if (a?.locked || a?.done) out.push('FROZEN_ACTIVITY');
        if (a && !grant.day_numbers.includes(a.day)) out.push('UNAUTHORIZED_DAY');
      }
      if ('day' in op && !grant.day_numbers.includes(op.day)) out.push('UNAUTHORIZED_DAY');
      if ('after_activity_id' in op && op.after_activity_id !== null) {
        const anchor = snapshot.trip.activities.find(x => x.id === op.after_activity_id);
        const anchorMove = message.payload.operations.find(x => x.op === 'move_activity' && x.activity_id === op.after_activity_id);
        if (!anchor || anchor.id === op.activity_id || anchor.day !== op.day || removed.has(anchor.id) ||
            (anchorMove && anchorMove.day !== op.day)) out.push('INVALID_ANCHOR');
      }
      if (op.op === 'set_mode' && !grant.allowed_modes.includes(op.mode)) out.push('UNAUTHORIZED_MODE');
    }
    if (message.payload.evidence_refs.some(id => !evidence.has(id))) out.push('UNKNOWN_EVIDENCE');
  }
  if (message.message_type === 'validation_report') {
    const required = message.payload.checks.filter(c => c.required_for_acceptance);
    const policy = scenario.server_acceptance_policy;
    if (policy.required_categories.some(category => !required.some(c => c.category === category)))
      out.push('MISSING_REQUIRED_CHECKS');
    if (required.some(c => c.status === 'not_applicable' && !policy.not_applicable_categories.includes(c.category)))
      out.push('INVALID_APPLICABILITY');
    if (!required.length) out.push('NO_REQUIRED_CHECKS');
    const expected = required.some(c => c.status === 'fail') ? 'blocked' :
      required.some(c => c.status === 'unknown') ? 'needs_data' : 'ready';
    if (message.payload.acceptance !== expected) out.push('INVALID_CHECK_SUMMARY');
  }
  return [...new Set(out)];
}

let messages = 0;
for (const scenario of examples.cases) {
  const before = JSON.stringify(scenario.snapshot);
  assert(isTrip(scenario.snapshot.trip), scenario.case_id + ': incompatible schema 2 trip');
  assert(scenario.snapshot.trip.id === scenario.snapshot.trip_id);
  assert(authorizationShape(scenario.server_authorization), JSON.stringify(authorizationShape.errors));
  assert.equal(scenario.server_authorization.budget.state, 'unset');
  assert.equal(scenario.server_authorization.budget.limit_fen, null);
  for (const message of scenario.messages) {
    assert.deepEqual(issues(message, scenario), [], scenario.case_id + '/' + message.message_type);
    messages++;
  }
  assert.equal(JSON.stringify(scenario.snapshot), before, 'Design validation mutated snapshot');
}

const extend = examples.cases[0];
const draft = extend.messages.find(m => m.message_type === 'proposal_draft');
const report = extend.messages.find(m => m.message_type === 'validation_report');
let rejected = 0;
function rejects(name, message, expected) {
  assert(issues(message, extend).includes(expected), name);
  rejected++;
}
let bad = clone(draft);
bad.base_version++;
rejects('stale snapshot binding', bad, 'SNAPSHOT_MISMATCH');
bad = clone(draft);
bad.payload.operations[0] = { op: 'set_duration', activity_id: 'activity_reservation', duration_minutes: 120 };
rejects('frozen appointment modification', bad, 'FROZEN_ACTIVITY');
bad = clone(draft);
bad.payload.operations[0] = { op: 'replace', path: '/paid', value: [] };
rejects('arbitrary paid overwrite', bad, 'INVALID_MESSAGE_SHAPE');
bad = clone(draft);
bad.payload.operations[0].duration_minutes = 0;
rejects('invalid activity duration', bad, 'INVALID_MESSAGE_SHAPE');
bad = clone(draft);
bad.payload.operations[0] = { op: 'set_mode', activity_id: 'activity_museum', mode: 'driving' };
rejects('ungranted mode operation', bad, 'UNAUTHORIZED_OPERATION');
bad = clone(report);
bad.payload.acceptance = 'ready';
rejects('unknown required timing presented as ready', bad, 'INVALID_CHECK_SUMMARY');
bad = clone(draft);
bad.message_type = 'accept_request';
bad.actor = 'recommendation_agent';
bad.payload = { proposal_id: 'proposal_extend', expected_version: 12, idempotency_key: 'retry_1' };
rejects('agent cannot declare an accept request', bad, 'INVALID_MESSAGE_SHAPE');
bad = clone(draft);
bad.authorization_ref = 'invented_grant';
rejects('unknown authorization reference', bad, 'AUTHORIZATION_REFERENCE_MISMATCH');
const badBudget = clone(extend.server_authorization);
badBudget.budget.limit_fen = 60000;
assert(!authorizationShape(badBudget), 'An unset budget cannot contain an asserted hard cap');
rejected++;
const meal = examples.cases[1];
const noRegistry = clone(meal);
noRegistry.run_place_refs = {};
assert(issues(meal.messages.find(m => m.message_type === 'recommendations'), noRegistry).includes('UNKNOWN_PLACE'));
rejected++;
const unconfirmedInsert = clone(draft);
Object.assign(unconfirmedInsert, {
  trip_id: meal.snapshot.trip_id, snapshot_id: meal.snapshot.snapshot_id,
  authorization_ref: meal.server_authorization.grant_ref, context_ref: meal.context.context_ref
});
unconfirmedInsert.payload.operations = [{
  op: 'insert_activity', activity_id: 'activity_new_meal', place_ref_id: 'restaurant_b',
  day: 1, after_activity_id: 'activity_museum', duration_minutes: 30
}];
unconfirmedInsert.payload.evidence_refs = [];
assert(issues(unconfirmedInsert, meal).includes('UNCONFIRMED_PLACE'));
rejected++;
const acrossDay = clone(extend);
acrossDay.snapshot.trip.days.push({ day: 2, date: '2026-11-21', start: 540, end: 1080 });
acrossDay.snapshot.trip.activities[0].day = 2;
assert(issues(draft, acrossDay).includes('UNAUTHORIZED_DAY'));
rejected++;
const invalidAnchor = clone(draft);
invalidAnchor.payload.operations = [{
  op: 'move_activity', activity_id: 'activity_museum', day: 1, after_activity_id: 'missing_anchor'
}];
const canMove = clone(extend);
canMove.server_authorization.allowed_operations.push('move_activity');
assert(issues(invalidAnchor, canMove).includes('INVALID_ANCHOR'));
rejected++;
const selectedMeal = clone(meal);
selectedMeal.run_place_refs.restaurant_b.selection_status = 'confirmed';
const duplicateInsert = clone(unconfirmedInsert);
duplicateInsert.payload.operations.push(clone(duplicateInsert.payload.operations[0]));
assert(issues(duplicateInsert, selectedMeal).includes('DUPLICATE_ACTIVITY'));
rejected++;
const incompleteReport = clone(report);
incompleteReport.payload.checks = incompleteReport.payload.checks.filter(c => c.category === 'frozen');
incompleteReport.payload.acceptance = 'ready';
assert(issues(incompleteReport, extend).includes('MISSING_REQUIRED_CHECKS'));
rejected++;
console.log(JSON.stringify({
  contract_version: '0.1.0', scenarios: examples.cases.length,
  valid_messages: messages, rejected_invalid_cases: rejected,
  checks: 'schema shape, schema 2 compatibility, read-only snapshots, references, operation scope and required-check summary',
  scope: 'offline design examples only; no model, provider, database or device integration tested'
}, null, 2));
