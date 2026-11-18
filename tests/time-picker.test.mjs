import test from 'node:test';
import assert from 'node:assert/strict';
import { pickerClock, pickerContext } from '../public/demo/time-picker.js';
const state = {
  timezone:'Asia/Shanghai',
  days:[{day:1,date:'2026-11-15'},{day:2,date:'2026-11-16'},{day:3,date:'2026-11-17'}],
  activities:[{id:'station',day:2},{id:'normal',day:3}],
};

test('blank time starts at the current itinerary-zone clock, while existing time is preserved',()=>{
  const now = new Date('2026-11-13T14:27:00Z');
  assert.equal(pickerClock('',now,state.timezone),'22:27');
  assert.equal(pickerClock('00:00',now,state.timezone),'00:00');
  assert.equal(pickerClock('14:05',now,state.timezone),'14:05');
  assert.equal(pickerClock('',new Date('2026-11-13T16:03:00Z')),'00:03');
});

test('all arrangement time fields use the selected day, including after switching days',()=>{
  for (const formId of ['add-form','edit-form']) {
    for (const name of ['event_time','latest_arrival','planned_start','fixed_time']) {
      const options={formId,name,day:'1'};
      assert.equal(pickerContext(state,options).date,'2026-11-15');
      assert.match(pickerContext(state,options).label,/11月15日星期日/);
      assert.equal(pickerContext(state,{...options,day:'3'}).date,'2026-11-17');
    }
  }
});

test('start/end editor uses the activity own day rather than another selected or current day',()=>{
  for(const name of ['start_time','end_time']) {
    assert.equal(pickerContext(state,{formId:'time-form',name,activityId:'station',day:1}).date,'2026-11-16');
    assert.equal(pickerContext(state,{formId:'time-form',name,activityId:'normal',day:1}).date,'2026-11-17');
  }
});

test('each saved daily window has its own date, not the active itinerary tab',()=>{
  assert.equal(pickerContext(state,{formId:'day-windows-form',inputDay:'2',day:1}).date,'2026-11-16');
  assert.equal(pickerContext(state,{formId:'day-windows-form',inputDay:'3',day:1}).date,'2026-11-17');
});

test('new trip first/last times follow form dates and recurring windows show the date range',()=>{
  const form={formId:'new-trip-form',startDate:'2026-12-30',endDate:'2027-01-02'};
  assert.equal(pickerContext(state,{...form,name:'firstDayStart'}).date,'2026-12-30');
  assert.equal(pickerContext(state,{...form,name:'lastDayEnd'}).date,'2027-01-02');
  assert.equal(pickerContext(state,{...form,name:'dayStart'}).label,'2026-12-30 至 2027-01-02 · 每天');
  assert.match(pickerContext(state,{...form,name:'dayEnd',startDate:'2027-01-02'}).label,/1月2日/);
});

test('unknown or missing context never silently substitutes today',()=>{
  for(const options of [{},{formId:'edit-form',day:99},{formId:'time-form',activityId:'missing'},
    {formId:'new-trip-form',name:'firstDayStart',startDate:''}]) {
    assert.equal(pickerContext(state,options).date,null);
    assert.match(pickerContext(state,options).label,/请先选择/);
  }
});
