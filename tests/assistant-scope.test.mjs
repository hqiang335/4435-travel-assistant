import test from 'node:test';
import assert from 'node:assert/strict';
import {discussionChoices,resolveDiscussion,sameDiscussion} from '../public/demo/assistant-scope.js';
import {conversationTrip} from './fixtures/conversation-trip.mjs';

test('lists days including empty dates, local stops, and a child at its itinerary position',()=>{
  const trip=conversationTrip();
  trip.place_refs.local={id:'local',name:'休息片刻',providerId:null};
  trip.activities.splice(1,0,{id:'pause',day:1,place:'local',parent_activity_id:'park'});
  const choices=discussionChoices(trip);
  assert.deepEqual(choices.map(c=>c.value),['trip','day-1','activity-park','activity-pause','activity-lanes','activity-museum','day-2']);
  assert.equal(choices[3].depth,2);
  assert.deepEqual(choices[3].scope,{type:'place',day:1,activity_id:'pause',name:'休息片刻'});
});

test('legacy POI, repeated visits, a moved stop and a replacement resolve to the right discussion',()=>{
  const trip=conversationTrip();
  const legacy={type:'place',name:'人民公园',place_id:trip.place_refs[trip.activities[0].place].providerId};
  const original=resolveDiscussion(legacy,discussionChoices(trip));
  assert.equal(original.activity_id,'park');
  trip.activities.push({...trip.activities[0],id:'again',day:2});
  let choices=discussionChoices(trip);
  assert.equal(resolveDiscussion(legacy,choices),legacy);
  assert.equal(resolveDiscussion({...legacy,day:2},choices).activity_id,'again');
  assert.equal(sameDiscussion(original,choices.at(-1).scope),false);
  trip.activities[0].day=2;
  choices=discussionChoices(trip);
  assert.equal(resolveDiscussion(original,choices).day,2);
  assert.match(choices.at(-1).label,/第 2 站/);
  trip.activities[0].place=trip.activities[1].place;
  assert.equal(resolveDiscussion(original,discussionChoices(trip)),original);
});
