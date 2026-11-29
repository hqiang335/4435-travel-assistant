import test from 'node:test';
import assert from 'node:assert/strict';
import {answerEvidenceTask} from '../lib/assistant-research.mjs';

test('an itinerary writer error can still return two verified stops and a lunch break',async()=>{
 const candidates=['河滨公园','艺术广场'].map((name,index)=>({name,city:'溪城',city_match:true,kind:'visit',typecode:'110000',category:'风景名胜',provider_id:'TEST'+index,source_id:'poi-TEST'+index,location:{latitude:31.2+index/1000,longitude:121.3}}));
 const result=await answerEvidenceTask({city:'溪城',question:'第一次来帮我安排轻松的一天',intent:'discover',scope:'city',kinds:['visit'],topics:['itinerary'],deliverable:'itinerary_draft'},
 {DEEPSEEK_API_KEY:'fixture'},{baseEvidence:{place:null,candidates,sources:[],errors:[]},supplierResults:[],allowWebResearch:false,modelFetch:async()=>new Response('',{status:503})});
 assert.match(result.answer,/河滨公园/);assert.match(result.answer,/艺术广场/);assert.match(result.answer,/午间/);
 assert.deepEqual(result.sources.map(s=>s.id),['poi-TEST0','poi-TEST1']);
 assert.equal(result.writer_trace.presentation,'verified_place_draft');
});
