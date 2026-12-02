import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip, initial, isTrip, migrateTrip, sharedTripSnapshot} from '../public/demo/trip.js';
import {personalBudget, updateBudgets, budgetContext} from '../public/demo/budget.js';
import {clone, proposal, applyProposal, costs} from '../public/demo/core.js';
import {createExpense} from '../public/demo/expenses.js';
import {writeSavedTrip, readSavedTrip, moveTripHistory} from '../public/demo/trip-store.js';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';

const fresh = () => createTrip({city:'杭州', startDate:'2026-12-02', endDate:'2026-12-04', party:2});
const storage = () => {const data = new Map(); return {getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v)};};

test('new budgets are unset, explicit zero is confirmed, and clearing preserves the independent meal cap', () => {
  const trip = fresh();
  assert.equal(isTrip(trip), true);
  assert.deepEqual(personalBudget(trip), {status:'unset', amount:null});
  const zero = updateBudgets(trip, {budget:'0', mealBudget:'100.50'});
  assert.deepEqual(personalBudget(zero), {status:'confirmed', amount:0});
  assert.equal(isTrip(zero), true);
  const cleared = updateBudgets(zero, {budget:' ', mealBudget:'100.50'});
  assert.equal(cleared.budget, null); assert.equal(cleared.budget_source, undefined);
  assert.equal(cleared.meal_budget_per_person, 100.5); assert.equal(trip.meal_budget_per_person, undefined);
  assert.equal(updateBudgets(zero, {budget:'1200.05', mealBudget:''}).meal_budget_per_person, undefined);
});

test('invalid monetary inputs never replace valid budgets or introduce invalid confirmation metadata', () => {
  const trip = fresh(), before = clone(trip);
  for (const budget of ['-1', 'NaN', 'Infinity', '1e2', '1.001', '100000.01'])
    assert.throws(()=>updateBudgets(trip, {budget, mealBudget:'80'}));
  for (const mealBudget of ['0', '-1', '1.001', '100000.01'])
    assert.throws(()=>updateBudgets(trip, {budget:'1000', mealBudget}));
  assert.deepEqual(trip, before);
  for (const patch of [{budget:-1}, {budget:NaN}, {budget:undefined}, {budget:null,budget_source:'user'},
    {budget:1.001,budget_source:'user'}, {budget:20,budget_source:'auto'},
    {budget:20,budget_source:'user',budget_scope:'per_person_excluding_intercity'}])
    assert.equal(isTrip({...trip,...patch}), false);
});

test('legacy amounts are retained for confirmation, including deliberately edited values', () => {
  for (const amount of [600, 0, 1234.56]) {
    const old = {...initial(),budget:amount}, before = clone(old);
    const restored = migrateTrip(old);
    assert.deepEqual(restored, before);
    assert.deepEqual(personalBudget(restored), {status:'legacy_unconfirmed',amount});
    assert.equal(budgetContext(restored).budget, null);
    const confirmed = updateBudgets(restored, {budget:String(amount), mealBudget:''});
    assert.equal(personalBudget(confirmed).status, 'confirmed');
    assert.equal(budgetContext(confirmed).budget, amount);
    assert.deepEqual(old, before);
  }
});

test('budget save, clear, readback, undo and stale writes preserve records and itinerary', async () => {
  const store = storage(), trip = initial(), before = clone(trip);
  writeSavedTrip(store, trip, null);
  const confirmed = {...updateBudgets(trip, {budget:'1000.01',mealBudget:'100'}), version:2};
  writeSavedTrip(store, confirmed, 1);
  assert.deepEqual(readSavedTrip(store,trip.id), confirmed);
  const cleared = {...updateBudgets(confirmed, {budget:'',mealBudget:'100'}), version:3};
  writeSavedTrip(store, cleared, 2);
  assert.equal(readSavedTrip(store,trip.id).budget, null);
  assert.throws(()=>writeSavedTrip(store, {...confirmed,version:4}, 2), /VERSION_CONFLICT/);
  const undoClear = (await moveTripHistory(store,trip.id,'undo',3)).state;
  assert.equal(undoClear.budget, 1000.01); assert.equal(undoClear.meal_budget_per_person, 100);
  const undoConfirm = (await moveTripHistory(store,trip.id,'undo',4)).state;
  assert.deepEqual({...undoConfirm,version:before.version}, before);
});

test('shares have no personal budget, source, meal cap or bills, including older zero-budget snapshots', () => {
  const trip = updateBudgets(initial(), {budget:'600',mealBudget:'80'});
  trip.expenses = [createExpense(trip,{name:'午餐',date:trip.days[0].date,category:'餐饮',amount:'100',splitMode:'all'})];
  const before = clone(trip), shared = sharedTripSnapshot(trip);
  assert.equal(isTrip(shared), true); assert.equal(shared.budget, null);
  assert.equal(shared.budget_source, undefined); assert.equal(shared.meal_budget_per_person, undefined);
  assert.equal(shared.expenses, undefined); assert.deepEqual(shared.paid, []);
  assert.deepEqual(shared.activities, trip.activities); assert.deepEqual(trip,before);
  assert.equal(sharedTripSnapshot({...trip,budget:0,budget_source:undefined}).budget, null);
});

test('known projected overrun cannot veto a valid adjustment, while real conflicts and stale acceptance still fail', () => {
  const trip = updateBudgets(initial(), {budget:'0',mealBudget:''});
  assert.ok(costs(trip).known > trip.budget);
  const draft = proposal(trip,'a2',45);
  assert.deepEqual(draft.errors, []);
  const saved = applyProposal(trip,draft);
  assert.equal(saved.budget,0); assert.equal(saved.activities.find(a=>a.id==='a2').duration,120);
  assert.deepEqual(saved.paid,trip.paid);
  for (const fixed of trip.activities.filter(a=>a.locked||a.done))
    assert.deepEqual(saved.activities.find(a=>a.id===fixed.id),fixed);
  assert.throws(()=>applyProposal(saved,draft), /过期/);
  assert.throws(()=>applyProposal(trip,proposal(trip,'a2',120)), /固定时间/);
});

test('real assistant entry sends only confirmed personal caps to its model and keeps meal units independent', async () => {
  const trip = fresh();
  for (const [inputTrip, amount, status] of [[trip,null,'unset'],[{...trip,budget:600},null,'legacy_unconfirmed'],
    [updateBudgets(trip,{budget:'1000',mealBudget:'100'}),1000,'confirmed'],[updateBudgets(trip,{budget:'0',mealBudget:''}),0,'confirmed']]) {
    let calls = 0;
    const before = clone(inputTrip);
    const result = await answerTravelQuestion({trip:inputTrip,day:1,scope:{type:'day',day:1},question:'我设置预算了吗？先不改行程。',
      memory:{revision:0,items:[],history:[],summary:[]},conversation_protocol:1},
    {DEEPSEEK_API_KEY:'fixture-only',AMAP_WEB_SERVICE_KEY:'fixture-only'}, {modelFetch:async(_url,{body})=>{
      calls++;
      const data = JSON.parse(body), context = JSON.parse(data.messages[1].content);
      assert.equal(context.trip.budget,amount); assert.equal(context.trip.budget_status,status);
      assert.equal(context.trip.budget_scope,'per_person_trip'); assert.equal(context.trip.budget_source,undefined);
      assert.equal(context.trip.meal_budget_per_person,inputTrip.meal_budget_per_person);
      assert.deepEqual(context.trip.expenses,undefined);
      return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'预算可以在费用页中查看和编辑。'}}]});
    }});
    assert.ok(calls > 0); assert.equal(result.ok,true); assert.deepEqual(inputTrip,before);
  }
});
