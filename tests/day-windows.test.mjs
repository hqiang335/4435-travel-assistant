import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, clone, schedule, validate, updateDayWindows, isTrip } from '../public/demo/core.js';
import { makeArrangement } from '../public/demo/arrangements.js';

function trip() {
  const s = initial(true);
  s.days = s.days.slice(0, 1);
  s.days[0].end = 1080;
  s.activities = [{ id: 'a', place: 'tea', day: 1, duration: 120 }];
  return s;
}
test('clearing an old daily window retains the existing first-stop time and permits evening activities', () => {
  const s = trip();
  s.activities.push({ id: 'train', place: 'hotel', day: 1, ...makeArrangement('station_departure', 1170, undefined, 30, '已购车票') });
  const before = clone(s);
  assert.ok(validate(s, s).includes('活动超出当日可用时段'));
  const next = updateDayWindows(s, [{ start: null, end: null }]);
  assert.deepEqual(s, before);
  assert.equal(next.activities[0].planned_start, 540);
  assert.deepEqual(next.activities[1], s.activities[1]);
  assert.equal(schedule(next, 1).at(-1).end, 1170);
  assert.deepEqual(validate(next, s), []);
  assert.equal(isTrip(JSON.parse(JSON.stringify(next))), true);
});
test('daily window edits respect explicit stop times and reject restrictive or malformed windows', () => {
  const s = trip();
  s.activities[0].planned_start = 660;
  const next = updateDayWindows(s, [{ start: null, end: null }]);
  assert.equal(next.activities[0].planned_start, 660);
  assert.ok(validate(updateDayWindows(s, [{ start: 720, end: null }]), s).includes('活动早于当日可用时段'));
  assert.ok(validate(updateDayWindows(s, [{ start: null, end: 720 }]), s).includes('活动超出当日可用时段'));
  assert.throws(() => updateDayWindows(s, [{ start: 800, end: 700 }]), /时段无效/);
  assert.throws(() => updateDayWindows(s, []), /逐日/);
});
test('clearing boundaries leaves fixed first stops and existing unbounded days unchanged', () => {
  const s = trip();
  Object.assign(s.activities[0], makeArrangement('station_arrival', 600, undefined, 0, '已购到达车票'));
  const next = updateDayWindows(s, [{ start: null, end: null }]);
  assert.deepEqual(next.activities, s.activities);
  next.activities = [{ id: 'a', place: 'tea', day: 1, duration: 60 }];
  const clearedAgain = updateDayWindows(next, [{ start: null, end: null }]);
  assert.equal(schedule(clearedAgain, 1)[0].start, null);
});
