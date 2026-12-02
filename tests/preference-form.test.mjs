import test from 'node:test';
import assert from 'node:assert/strict';
import {preferenceChoices,normalizePreferenceForm,projectPreferenceForm,applyPreferenceForm,preferenceSnapshot} from '../public/demo/preference-form.js';
import {writePreference} from '../public/demo/preference-records.js';
const fresh=()=>({revision:0,items:[],tombstones:[]});
const scope={type:'trip',trip_id:'trip-a'};
const rows=m=>m.items.filter(p=>p.active&&p.scope.type==='trip'&&p.scope.trip_id==='trip-a');
const apply=(m,raw,base=preferenceSnapshot(rows(m)))=>applyPreferenceForm(m,{rows:rows(m),raw,scope,base});
test('jchen catalogue is available together, with optional unset fields',()=>{
  assert.equal(preferenceChoices.interests.length,7);assert.equal(preferenceChoices.tastes.length,6);assert.equal(preferenceChoices.avoids.length,6);
  assert.equal(normalizePreferenceForm().pace,'未设置');assert.equal(normalizePreferenceForm().dining_budget,null);
});
test('batch fields preserve complete custom text and produce current typed model records',()=>{
  const m=fresh(),long='地方特色'.repeat(125);
  const raw={interests:['历史文化','建筑','特色街区'],tastes:['喜欢辣','本地风味'],avoids:['花生'],custom_avoids:long,
    spending:'适中',dining_budget:'120',pace:'轻松',notes:long};
  assert.equal(apply(m,raw),true);
  assert.deepEqual(rows(m).find(p=>p.key==='interest').value,raw.interests);
  assert.equal(rows(m).find(p=>p.key==='pace').value,'relaxed');
  assert.equal(rows(m).find(p=>p.key==='dining_budget').amount_scope,'per_person');
  assert.equal(rows(m).find(p=>p.form_field==='notes').value.length,500);
  assert.ok(rows(m).every(p=>p.text.length<=240));
  assert.equal(projectPreferenceForm(rows(m)).values.custom_avoids,long);
  const before=structuredClone(m);
  assert.equal(apply(m,projectPreferenceForm(rows(m)).values),false);assert.deepEqual(m,before);
});
test('clearing the form retires managed rows but retains other scopes and unstructured requirements',()=>{
  const m=fresh();apply(m,{interests:['建筑'],pace:'轻松'});
  for(const entry of [
    {scope:{type:'global'},key:'taste',value:'清淡'},
    {scope:{type:'trip',trip_id:'other'},key:'interest',value:'自然风光'},
    {scope:{type:'day',trip_id:'trip-a',day:1},key:'interest',value:'博物馆'},
    {scope,key:'preference',value:'下午要休息'}
  ])writePreference(m,{...entry,text:String(entry.value),source:crypto.randomUUID(),origin:'chat'});
  const original=m.items.filter(p=>!p.form_field).map(p=>p.id);
  apply(m,{});
  assert.deepEqual(m.items.filter(p=>p.active).map(p=>p.id),original);
  assert.equal(m.tombstones.length,2);
});
test('legacy typed category values read into checkboxes while ambiguous records stay editable separately',()=>{
  const m=fresh();writePreference(m,{scope,key:'interest',value:'人文历史',text:'兴趣：人文历史',origin:'manual',source:'manual-1'});
  writePreference(m,{scope,key:'preference',value:'下午休息',text:'下午休息',origin:'chat',source:'chat-1'});
  const projected=projectPreferenceForm(rows(m));
  assert.deepEqual(projected.values.interests,['历史文化']);assert.equal(projected.extra[0].text,'下午休息');
  const before=structuredClone(m);apply(m,projected.values);assert.deepEqual(m,before);
});
test('same-scope concurrency and invalid inputs fail before any partial mutation',()=>{
  for(const raw of [{interests:['建筑'],dining_budget:-2},{interests:['unknown']},{notes:'长'.repeat(501)}]){
    const m=fresh(),before=structuredClone(m);assert.throws(()=>apply(m,raw));assert.deepEqual(m,before);
  }
  const m=fresh(),base=preferenceSnapshot(rows(m));apply(m,{tastes:['清淡']});const before=structuredClone(m);
  assert.throws(()=>apply(m,{interests:['建筑']},base),/另一处修改/);assert.deepEqual(m,before);
});
test('unrelated trip changes do not cause a selected-scope conflict',()=>{
  const m=fresh(),base=preferenceSnapshot(rows(m));
  writePreference(m,{scope:{type:'trip',trip_id:'other'},key:'interest',value:'博物馆',text:'博物馆',source:'another',origin:'manual'});
  apply(m,{interests:['建筑']},base);assert.ok(rows(m).some(p=>p.key==='interest'));
});
