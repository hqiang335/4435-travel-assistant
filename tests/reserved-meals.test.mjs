import test from 'node:test';
import assert from 'node:assert/strict';
import {updateReservedMeal} from '../public/demo/reserved-meals.js';
import {conversationTrip} from './fixtures/conversation-trip.mjs';
import {isTrip} from '../public/demo/trip.js';
import {reservedMealCards,cardHTML} from '../public/demo/mobile-ui.js';
import {visitTiming} from '../public/demo/meal-breaks.js';

function withMeals(){const t=conversationTrip();t.activities[0].meal_breaks=[{meal:'lunch',minutes:60,earliest:690,budget_per_person:120}];t.activities[2].meal_breaks=[{meal:'dinner',minutes:60,earliest:1050}];return t;}
test('moving and editing a reserved meal preserves all visits, the other meal, budgets and source state',()=>{
  const trip=withMeals(),old=structuredClone(trip);
  const next=updateReservedMeal(trip,'park','lunch',{afterId:'lanes',minutes:75,earliest:720});
  assert.ok(isTrip(next));assert.deepEqual(trip,old);
  assert.equal(next.activities[0].meal_breaks,undefined);
  assert.deepEqual(next.activities[1].meal_breaks,[{meal:'lunch',minutes:75,earliest:720,budget_per_person:120}]);
  assert.deepEqual(next.activities[2],old.activities[2]);
  assert.deepEqual(next.activities.map(a=>[a.id,a.place,a.duration]),old.activities.map(a=>[a.id,a.place,a.duration]));
  assert.deepEqual(next.expenses,old.expenses);
  const deleted=updateReservedMeal(next,'lanes','lunch',{remove:true});
  assert.ok(isTrip(deleted));assert.deepEqual(deleted.activities[2].meal_breaks,old.activities[2].meal_breaks);
});
test('reserved meal editing refuses stale anchors, cross-day targets, inverted meals and fixed activities',()=>{
  const trip=withMeals();trip.activities.push({...trip.activities[1],id:'other-day',day:2});
  for(const afterId of ['missing','other-day'])assert.throws(()=>updateReservedMeal(trip,'park','lunch',{afterId,minutes:60,earliest:720}),/同一天/);
  assert.throws(()=>updateReservedMeal(trip,'museum','dinner',{afterId:'park',minutes:60,earliest:600}),/晚餐不能/);
  trip.activities[0].locked=true;trip.activities[0].fixed=540;
  assert.throws(()=>updateReservedMeal(trip,'park','lunch',{remove:true}),/固定/);
  assert.throws(()=>updateReservedMeal(trip,'park','rest',{remove:true}),/午餐或晚餐/);
});
test('the reserved meal is an independent card with its own controls and is outside the attraction card',()=>{
  const trip=withMeals(),row={...trip.activities[0],...visitTiming(trip.activities[0],540)};
  const ctx={state:trip,place:id=>trip.place_refs[id],rows:[row],readonly:false};
  const visit=cardHTML(row,0,ctx),meal=reservedMealCards(row,ctx);
  assert.ok(!visit.includes('午餐空档'));assert.match(meal,/data-reserved-meal="lunch"/);assert.match(meal,/data-action="edit-meal"/);
  assert.ok(!meal.includes('stop-number'));assert.match(meal,/11:30–12:30/);
  assert.ok(!reservedMealCards(row,{...ctx,readonly:true}).includes('edit-meal'));
});
