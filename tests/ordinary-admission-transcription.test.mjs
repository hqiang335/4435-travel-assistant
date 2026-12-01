import test from 'node:test';
import assert from 'node:assert/strict';
import {readOfficialImage} from '../lib/official-vision.mjs';
import {buildTicketCatalog,renderTicketCatalog} from '../lib/ticket-presentation.mjs';

const profile={name:'青岩生态园',roots:['https://park.example/']};
const group={label:'成人票',price_cny:26,conditions:'10人起订',unreadable:false};
const adult={label:'单人全价票',price_cny:39,conditions:'普通日间入园',unreadable:false};
function makeTransport(reads){
  let count=0;
  return {calls:()=>count,fetch:async(url,options)=>{
    if(url.startsWith(profile.roots[0]))return new Response(Uint8Array.of(255,216,255,7));
    assert.ok(JSON.parse(options.body).messages[1].content.some(c=>c.type==='image_url'));
    const rows=reads[count++]||[];
    return Response.json({choices:[{message:{content:JSON.stringify({rows,unreadable:[]})}}]});
  }};
}
function ordinary(blocks) {
  const article={id:'list',entity_name:profile.name,entity_bound:true,publisher_verified:true,publisher_type:'official',url:'https://park.example/tickets',read_checks:{image_attempted:true},evidence_blocks:blocks};
  const input={place:{name:profile.name},required_topics:['ticket'],single_adult_admission:true,admission_count:2,articles:[article]};
  return renderTicketCatalog(buildTicketCatalog(input),input);
}
test('regular admission rechecks an incomplete transcription against the original before caching it',async()=>{
  const tr=makeTransport([[group],[adult]]),image={url:'https://park.example/retry.jpg'},events=[];
  const options={webFetch:tr.fetch,ordinaryAdmission:true,onOfficialEvent:e=>events.push(e.status)};
  const value=await readOfficialImage(image,profile,{DEEPSEEK_API_KEY:'fixture'},options);
  assert.match(ordinary(value.blocks),/78 元/);
  assert.ok(events.includes('retry_missing_requested_price'));
  await readOfficialImage(image,profile,{DEEPSEEK_API_KEY:'fixture'},options);
  assert.equal(tr.calls(),2);
});
test('group-only image evidence stays available but cannot supply a retail budget or suppress another read',async()=>{
  const tr=makeTransport([[group],[group],[adult]]),image={url:'https://park.example/incomplete.jpg'};
  const options={webFetch:tr.fetch,ordinaryAdmission:true};
  const first=await readOfficialImage(image,profile,{DEEPSEEK_API_KEY:'fixture'},options);
  assert.ok(first.blocks.length);
  assert.match(ordinary(first.blocks),/暂时没核实.*\[list\]/);
  assert.doesNotMatch(ordinary(first.blocks),/26|52/);
  const next=await readOfficialImage(image,profile,{DEEPSEEK_API_KEY:'fixture'},options);
  assert.match(ordinary(next.blocks),/78 元/);
  assert.equal(tr.calls(),3);
});
