import assert from 'node:assert/strict';
import test from 'node:test';
import { initial, rescheduleTrip } from '../public/demo/trip.js';
import { createExpense } from '../public/demo/expenses.js';
import { HISTORY_LIMIT, LEGACY_KEY, LIBRARY_KEY, moveTripHistory, openLibrary, readHistoryStatus, readSavedTrip, writeSavedTrip } from '../public/demo/trip-store.js';

function memoryStorage() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
const save = (store, previous, fields) => {
  const next = { ...previous, ...fields, version: previous.version + 1 };
  writeSavedTrip(store, next, previous.version);
  return next;
};
const visible = trip => { const copy = { ...trip }; delete copy.version; return copy; };

test('reverse and reapply mixed edits, with increasing revisions and the correct active proposals at every step', async () => {
  const store = memoryStorage(), base = initial(true);
  writeSavedTrip(store, base, null);
  const dated = save(store, base, rescheduleTrip(base, '2027-01-01', '2027-01-02'));
  const booked = save(store, dated, { expenses: [createExpense(dated, { name: '午饭', amount: '25', date: dated.days[0].date, category: '餐饮' })] });
  const accepted = save(store, booked, { activities: [{ id: 'new-stop', place: 'tea', day: 1, duration: 45 }], accepted_proposals: ['proposal-1'] });
  let current = accepted;
  for (const [direction, expected] of [['undo', booked], ['undo', dated], ['undo', base], ['redo', dated], ['redo', booked], ['redo', accepted]]) {
    const result = await moveTripHistory(store, base.id, direction, current.version);
    assert.equal(result.state.version, current.version + 1);
    current = result.state;
    assert.deepEqual(visible(openLibrary(store).state), visible(expected));
    assert.deepEqual(current.accepted_proposals, expected.accepted_proposals);
    assert.deepEqual(readHistoryStatus(store, base.id), result.history);
  }
  assert.equal(await moveTripHistory(store, base.id, 'redo', current.version), null);
  assert.deepEqual(readSavedTrip(store, base.id), current);
});

test('switching trips, no-op saves and rejected writes preserve redo; a divergent edit discards it', async () => {
  const store = memoryStorage(), base = initial(true), other = { ...base, id: 'second-trip' };
  writeSavedTrip(store, base, null);
  const first = save(store, base, { budget: 650 });
  await moveTripHistory(store, base.id, 'undo', first.version);
  let restored = openLibrary(store).state;
  writeSavedTrip(store, other, null);
  save(store, other, { budget: 970 });
  writeSavedTrip(store, restored, restored.version);
  const same = save(store, restored, {});
  assert.deepEqual(readHistoryStatus(store, base.id), { canUndo: false, canRedo: true });
  await assert.rejects(moveTripHistory(store, base.id, 'redo', restored.version), /VERSION_CONFLICT/);
  const raw = store.getItem(LIBRARY_KEY), failed = { ...store, setItem() { throw Error('QuotaExceededError'); } };
  await assert.rejects(moveTripHistory(failed, base.id, 'redo', same.version), /QuotaExceededError/);
  assert.throws(() => save(failed, same, { budget: 550 }), /QuotaExceededError/);
  assert.equal(store.getItem(LIBRARY_KEY), raw);
  save(store, same, { budget: 551 });
  assert.deepEqual(readHistoryStatus(store, base.id), { canUndo: true, canRedo: false });
  assert.deepEqual(readHistoryStatus(store, other.id), { canUndo: true, canRedo: false });
  assert.equal(readSavedTrip(store, other.id).budget, 970);
  await moveTripHistory(store, other.id, 'undo', readSavedTrip(store, other.id).version);
  assert.equal(openLibrary(store).state.id, base.id);
});

test('valid single-step saves from both older formats can immediately undo and redo', async () => {
  for (const oldest of [false, true]) {
    const store = memoryStorage(), base = initial(true), edited = { ...base, version: base.version + 1, budget: 1300 };
    const undo = { state: base, expected: edited.version };
    if (oldest) {
      store.setItem(LEGACY_KEY, JSON.stringify(edited));
      store.setItem(LEGACY_KEY + '-undo', JSON.stringify(undo));
    } else {
      store.setItem(LIBRARY_KEY, JSON.stringify({ schema: 1, active_id: base.id, trips: { [base.id]: edited }, undos: { [base.id]: undo } }));
    }
    assert.deepEqual(openLibrary(store).undo, undo);
    const undone = await moveTripHistory(store, base.id, 'undo', edited.version);
    assert.equal(undone.state.budget, base.budget);
    const redone = await moveTripHistory(store, base.id, 'redo', undone.state.version);
    assert.equal(redone.state.budget, edited.budget);
  }
});

test('the most recent fifty changes can all be undone and redone; other trip fields are not duplicated', async () => {
  const store = memoryStorage();
  let cur = initial(true);
  writeSavedTrip(store, cur, null);
  for (let i = 1; i <= HISTORY_LIMIT + 2; i++) cur = save(store, cur, { budget: i });
  const entry = JSON.parse(store.getItem(LIBRARY_KEY)).histories[cur.id];
  assert.equal(entry.past.length, HISTORY_LIMIT);
  assert.deepEqual(Object.keys(entry.past[0].fields), ['budget']);
  for (let i = 0; i < HISTORY_LIMIT; i++) cur = (await moveTripHistory(store, cur.id, 'undo', cur.version)).state;
  assert.equal(cur.budget, 2);
  assert.equal(await moveTripHistory(store, cur.id, 'undo', cur.version), null);
  for (let i = 0; i < HISTORY_LIMIT; i++) cur = (await moveTripHistory(store, cur.id, 'redo', cur.version)).state;
  assert.equal(cur.budget, HISTORY_LIMIT + 2);
});
