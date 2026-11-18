import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, createTrip, schedule, proposal, clone, place } from '../public/demo/core.js';
import { createExpense, removeExpense, expenseShares } from '../public/demo/expenses.js';
import { openLibrary, writeSavedTrip, readSavedTrip, listSavedTrips, removeSavedTrip, LEGACY_KEY } from '../public/demo/trip-store.js';
import { shareSnapshot, restoreSharedTrip, encodeShare, decodeShare, editableCopy } from '../public/demo/sharing.js';
import { shellHTML } from '../public/demo/mobile-ui.js';
import { withoutLocks } from '../public/demo/activity-policy.js';

const storage = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k,v) => m.set(k,v) }; };
test('expense deletion preserves the activity, updates shares, persists, and supports the existing undo snapshot', () => {
  const store = storage(), s = initial();
  const record = createExpense(s, { name: '午餐', date: s.days[0].date, category: '餐饮', amount: '100', placeId: 'park', splitMode: 'all' });
  s.expenses = [record]; writeSavedTrip(store, s, null, null);
  assert.equal(expenseShares(record)[0].amount_fen, 5000);
  const removedStop = clone(s); removedStop.activities = removedStop.activities.filter(a => a.place !== 'park');
  assert.deepEqual(removedStop.expenses, s.expenses);
  const next = { ...removeExpense(s, record.id), version: s.version + 1 };
  writeSavedTrip(store, next, { state: s, expected: next.version }, s.version);
  const loaded = openLibrary(store);
  assert.deepEqual(loaded.state.expenses, []); assert.deepEqual(loaded.state.activities, withoutLocks(s).activities);
  assert.deepEqual(loaded.undo.state.expenses, [record]); assert.deepEqual(s.expenses, [record]);
  assert.throws(() => removeExpense(next, record.id), /不存在/);
  assert.equal(removeExpense(s, '0', 'legacy').paid.length, s.paid.length - 1);
});
test('deleting the last trip removes its ledger without resurrecting legacy backups on reload', () => {
  const store = storage(), s = initial(); writeSavedTrip(store,s,null,null);
  store.setItem(LEGACY_KEY, JSON.stringify({ shouldNotReappear: true }));
  assert.throws(() => removeSavedTrip(store, s.id, s.version + 1), /VERSION_CONFLICT/);
  removeSavedTrip(store, s.id, s.version);
  assert.equal(readSavedTrip(store, s.id), null); assert.deepEqual(listSavedTrips(store), []);
  const empty = openLibrary(store); assert.equal(empty.state, null);
  assert.deepEqual(listSavedTrips(store), []);
  writeSavedTrip(store, createTrip({city:'成都',startDate:'2026-11-18',endDate:'2026-11-18'}), null, null);
  assert.equal(listSavedTrips(store).length, 1);
});
test('deleting another trip preserves the active plan and ledger', () => {
  const store = storage(), s = initial(); writeSavedTrip(store,s,null,null);
  const other = createTrip({ city: '苏州', startDate: '2026-11-13', endDate: '2026-11-13' });
  writeSavedTrip(store, other, null, null);
  removeSavedTrip(store, s.id, s.version);
  assert.equal(openLibrary(store).state.id, other.id);
});
test('both share modes exclude all ledger, personal budget and user fare values from the payload', async () => {
  const s = initial(); s.budget = 12345.67;
  s.expenses = [createExpense(s, { name: '私人账单', date: s.days[0].date, category: '餐饮', amount: '99.99', note: '私人备注' })];
  s.paid[0].name = '私有已付记录'; s.activities[1].travel_mode = 'cycling'; s.activities[1].bike_fare = 88.88;
  s.place_refs.park.private_cost = '内部价格';
  for (const mode of ['view', 'copy']) {
    const snapshot = shareSnapshot(s, mode), text = JSON.stringify(snapshot);
    for (const marker of ['私人账单', '私人备注', '私有已付记录', '12345.67', '88.88', '内部价格', 'budget', 'expenses', 'paid', 'split']) assert.ok(!text.includes(marker), marker);
    const restored = await decodeShare(await encodeShare(s, mode));
    assert.equal(restored.mode, mode); assert.deepEqual(restored.state.expenses, []); assert.deepEqual(restored.state.paid, []);
    assert.equal(restored.state.budget, 600); assert.equal(restored.state.activities.length, s.activities.length);
    assert.notEqual(restored.state.id, s.id);
    restored.state.activities[1].duration += 15; assert.notEqual(restored.state.activities[1].duration, s.activities[1].duration);
    snapshot.trip.expenses = s.expenses; snapshot.trip.budget = s.budget;
    assert.deepEqual(restoreSharedTrip(snapshot).state.expenses, []);
  }
});
test('read-only sharing has no expense navigation or editable-copy button; copy mode offers explicit save', () => {
  const state = restoreSharedTrip(shareSnapshot(initial(), 'view')).state;
  const ctx = { state, rows: schedule(state, 1), day: 1, selected: state.activities[0].id, tab: 'plan', readonly: true, shareMode: 'view', place: id => place(id, state), online: true };
  const html = shellHTML(ctx);
  assert.ok(!html.includes('data-action="copy"')); assert.ok(!html.includes('data-id="cost"')); assert.ok(!html.includes('记一笔'));
  assert.ok(shellHTML({ ...ctx, shareMode: 'copy' }).includes('保存为我的行程并编辑'));
});
test('independent copies reset completed history while preserving the original planned times', () => {
  const original = initial(), copied = editableCopy(original);
  assert.equal(copied.activities[0].done, undefined);
  assert.equal(schedule(copied, 1)[0].start, original.activities[0].start);
  assert.equal(original.activities[0].done, true);
});
test('budget and provider estimates do not veto a time-feasible itinerary proposal', () => {
  const s = initial(); s.budget = 0;
  assert.deepEqual(proposal(s, 'a2', 45).errors, []);
});
