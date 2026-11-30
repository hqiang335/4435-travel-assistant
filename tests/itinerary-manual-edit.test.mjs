import test from 'node:test';
import assert from 'node:assert/strict';
import { createTrip, initial, isTrip, rescheduleTrip, tripEndDate } from '../public/demo/trip.js';
import { schedule, validate } from '../public/demo/core.js';
import { createExpense } from '../public/demo/expenses.js';
import { reorderActivity, hierarchyErrors } from '../public/demo/trip-groups.js';
import { openLibrary, writeSavedTrip } from '../public/demo/trip-store.js';

const ids = trip => trip.activities.map(row => row.id);
function grouped() {
  const trip = initial(true);
  const row = (id, place, day = 1, parent) => ({ id, place, day, duration: 20, ...(parent && { parent_activity_id: parent }) });
  trip.activities = [row('A','book'),row('P','park'),row('x','tea',1,'P'),row('y','coffee',1,'P'),
    row('other','hotel',2),row('z','lunch',1,'P'),row('B','museum'),row('C','kuan')];
  return trip;
}

test('protect fixed calendar dates and move a flexible trip over a year boundary with expenses and identity', () => {
  const before = initial(), [one, two] = before.days;
  before.days[1].end = null;
  before.expenses = [one, two].map(d => createExpense(before, { name:'午餐', date:d.date, category:'餐饮', amount:'37.50' }));
  assert.throws(()=>rescheduleTrip(before,'2026-12-31','2027-01-01'),/固定日期|完成记录/);
  before.activities=before.activities.filter(a=>!a.done).map(a=>{const row={...a};delete row.locked;delete row.fixed;return row;});
  const original = structuredClone(before), next = rescheduleTrip(before, '2026-12-31', '2027-01-01');
  assert.deepEqual(before, original);
  assert.deepEqual(next.activities, before.activities);
  assert.deepEqual(next.paid, before.paid);
  assert.deepEqual(next.days, [{...one, date:'2026-12-31'}, {...two,date:'2027-01-01'}]);
  assert.deepEqual(next.expenses, before.expenses);
  assert.deepEqual(next.expense_dates, before.days.map(d=>d.date));
  assert.equal(next.id, before.id);
  assert.equal(next.title, before.title);
  assert.equal(next.date_source, 'user_confirmed');
  assert.deepEqual(validate(next, before), []);
});
test('overlapping changes keep original expense dates and the original range is an identity operation', () => {
  const trip = initial(true);
  trip.expenses = trip.days.map(d => createExpense(trip, { name:'饮品', date:d.date, category:'餐饮', amount:'8' }));
  assert.equal(rescheduleTrip(trip, trip.days[0].date, trip.days[1].date), trip);
  assert.deepEqual(rescheduleTrip(trip,'2026-10-31','2026-11-01').expenses, trip.expenses);
});
test('extend and shorten only empty tail days, respect leap dates and keep a custom title', () => {
  const trip = createTrip({ city:'北京', startDate:'2028-02-28', endDate:'2028-02-29', firstDayStart:630, lastDayEnd:1010 });
  const longer = rescheduleTrip(trip,'2028-02-28','2028-03-02');
  assert.equal(longer.title,'北京 · 4天行程');
  assert.deepEqual(longer.days[2],{day:3,date:'2028-03-01',start:540,end:null});
  assert.equal(tripEndDate('2028-02-28',3),'2028-03-01');
  longer.day = 4; longer.title = '家人的周末';
  const short = rescheduleTrip(longer,'2028-02-28','2028-02-29');
  assert.deepEqual(short.days, trip.days);
  assert.equal(short.day,2); assert.equal(short.title,'家人的周末');
  assert.ok(isTrip(short));
  for (const [start,end] of [['2026-02-29','2026-03-01'],['2026-12-02','2026-12-01'],['2026-12-01','2026-12-15']]) {
    assert.throws(() => rescheduleTrip(trip,start,end));
  }
});
test('protect activities when truncating days and retain expenses on removed dates', () => {
  const t = grouped();
  assert.throws(() => rescheduleTrip(t,'2026-10-30','2026-10-30'), /第 2 天/);
  t.activities = [];
  t.expenses = [createExpense(t,{ name:'停车', date:t.days[1].date, category:'交通', amount:'5' })];
  const shorter=rescheduleTrip(t,'2026-10-30','2026-10-30');
  assert.deepEqual(shorter.expenses,t.expenses);
  assert.equal(isTrip(shorter),true);
});
test('insert root blocks intact at either end, leaving other days in their original slots', () => {
  const t = grouped();
  const next = reorderActivity(t,'P','C','after');
  assert.deepEqual(ids(next),['A','B','C','P','other','x','y','z']);
  assert.equal(next.activities[4],t.activities[4]);
  assert.deepEqual(hierarchyErrors(next),[]);
  assert.ok(isTrip(next));
  assert.deepEqual(ids(reorderActivity(next,'P','A','before')),['P','x','y','z','other','A','B','C']);
  assert.deepEqual(ids(t),['A','P','x','y','other','z','B','C']);
});
test('child drag only reorders its own siblings; invalid, protected and no-op moves are distinct', () => {
  const t = grouped();
  const next = reorderActivity(t,'z','x','before');
  assert.deepEqual(ids(next),['A','P','z','x','other','y','B','C']);
  assert.deepEqual(hierarchyErrors(next),[]);
  assert.equal(reorderActivity(t,'x','y','before'),t);
  assert.equal(reorderActivity(t,'P','P','after'),t);
  for (const [source,target] of [['x','B'],['P','z'],['x','other']]) assert.throws(()=>reorderActivity(t,source,target,'after'));
  t.activities.find(a=>a.id==='y').locked = true;
  assert.throws(()=>reorderActivity(t,'P','C','after'),/固定/);
  assert.throws(()=>reorderActivity(t,'y','x','before'),/固定/);
});
test('validate conflicting moves against actual recomputed times and completed prefix', () => {
  const trip = initial(true);
  trip.activities = [{id:'fixed',place:'museum',day:1,duration:30,fixed:555,locked:true},{id:'next',place:'tea',day:1,duration:60}];
  const invalid = reorderActivity(trip,'next','fixed','before');
  assert.ok(validate(invalid,trip).some(message=>message.includes('晚于')));
  trip.activities[0] = {id:'done',place:'park',day:1,duration:30,start:540,done:true};
  assert.ok(validate(reorderActivity(trip,'next','done','before'),trip).some(message=>message.includes('已完成')));
  assert.deepEqual(schedule(trip,1).map(a=>a.id),['done','next']);
});
test('a reschedule followed by a reorder round-trips through versioned storage and supports undo', () => {
  const mem = new Map(), storage = { getItem:key=>mem.get(key) ?? null, setItem:(key,value)=>mem.set(key,value) };
  const base = grouped();
  writeSavedTrip(storage,base,null,null);
  const moved = {...rescheduleTrip(base,'2026-12-06','2026-12-07'),version:2};
  writeSavedTrip(storage,moved,{state:base,expected:2},1);
  const ordered = {...reorderActivity(moved,'z','x','before'),version:3};
  writeSavedTrip(storage,ordered,{state:moved,expected:3},2);
  assert.throws(()=>writeSavedTrip(storage,moved,null,1),/VERSION_CONFLICT/);
  const {state,undo} = openLibrary(storage);
  assert.deepEqual(state,ordered); assert.deepEqual(undo.state,moved);
  writeSavedTrip(storage,{...undo.state,version:4},null,3);
  assert.deepEqual(ids(openLibrary(storage).state),ids(base));
});
