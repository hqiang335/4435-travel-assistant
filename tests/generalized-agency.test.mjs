import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveDeparture} from '../lib/preference-start-time.mjs';
import {mergeLocalDraft,constructLocalTrip} from '../lib/local-adjustment.mjs';
import {conversationTrip} from './fixtures/conversation-trip.mjs';
import {visitTiming} from '../public/demo/meal-breaks.js';
import {isTrip} from '../public/demo/trip.js';
test('a preserved first-day departure and unrelated first-day stop never select the departure scope',()=>{
  const question='把第一天第二站停留改成90分钟，其他景点和顺序照旧；第二天改成上午十点出发，第一天出发时间不变。帮我一起改好。';
  const input={question,trip:conversationTrip(),memory:{history:[]}},clauses=question.split(/[，,。；;！？!?\n]+/u);
  assert.deepEqual(resolveDeparture(undefined,input,1,clauses),{days:[2],minutes:600,only:false});
  assert.deepEqual(resolveDeparture({days:[1],quote:'上午十点',minutes:600},input,1,clauses),{days:[2],minutes:600,only:false});
});
test('earliest visit time can be expressed without padding visits or locking the activity',()=>{
  const trip=conversationTrip(),activity=trip.activities.find(a=>a.day===1&&!a.locked&&!a.done);
  assert.ok(activity);const draft=mergeLocalDraft(null,{day:1,changes:[{action:'update',activity_id:activity.id,not_before:'16:30'}]},trip);
  const next=constructLocalTrip(trip,draft),row=next.activities.find(a=>a.id===activity.id);
  assert.equal(row.earliest_start,990);assert.equal(row.duration,activity.duration);assert.equal(row.locked,activity.locked);
  assert.equal(visitTiming(row,900).start,990);assert.equal(visitTiming(row,1030).start,1030);assert.ok(isTrip(next));
  const continued=mergeLocalDraft(draft,{day:1,changes:[{action:'update',activity_id:activity.id,minutes:75}]},trip);
  assert.equal(constructLocalTrip(trip,continued).activities.find(a=>a.id===activity.id).earliest_start,990);
});
