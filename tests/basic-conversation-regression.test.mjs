import test from 'node:test';
import assert from 'node:assert/strict';
import {qunarGroupDocument} from '../lib/qunar-ticket-page.mjs';
import {marketplaceTicketBlocks} from '../lib/attraction-ticket-scope.mjs';
import {buildTicketCatalog,renderTicketCatalog} from '../lib/ticket-presentation.mjs';
import {reviewEvidenceAnswer} from '../lib/answer-evidence-review.mjs';
import {skills} from '../lib/agent-skills.mjs';
import {answerTravelQuestion} from '../lib/travel-assistant.mjs';
import {createTrip} from '../public/demo/trip.js';

const response=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]});
const env={DEEPSEEK_API_KEY:'test-only'};
const visitDate='2026-12-01';

test('grouped adult prices retain the full SKU across HTML, evidence and the admission answer',()=>{
  const place={name:'云岭乐园',city:'云城'};
  const shelf=(section,sku,amount)=>`<div class="mp-ticket-shelf-container"><h3 class="mp-ticket-type-new">${section}</h3><div class="mp-ticket-list">
    <span class="mp-ticket-type-name">成人票</span><span class="mp-ticket-type-price">¥${amount}起</span><div class="mp-ticket-item">
    <span class="mp-ticket-title">${sku}-标准价</span><span class="mp-ticket-sale">¥${amount}</span></div></div></div>`;
  const html='<title>云岭乐园门票-去哪儿</title><main class="mp-ticket-shelf">'+shelf('门票','云岭乐园普通入园成人票',120)+shelf('服务','云岭乐园陶艺体验成人票',55)+'</main>';
  const page=qunarGroupDocument(html);
  const blocks=marketplaceTicketBlocks(page.content,place,visitDate);
  assert.equal(blocks.length,2);
  assert.match(blocks[1].source_quote,/陶艺体验成人票-标准价/);
  assert.equal(blocks[1].marketplace_section,'服务');
  const input={entity:place,question:'想白天进园，一个大人买什么价位？',required_topics:['ticket'],single_adult_admission:true,visit_date:visitDate,
    articles:[{id:'qunar',entity_name:place.name,entity_bound:true,publisher_type:'travel_platform',provider:'去哪儿',url:'https://touch.piao.qunar.com/touch/detail.htm?id=1',evidence_blocks:blocks}]};
  const catalog=buildTicketCatalog(input);
  assert.deepEqual(catalog.entries.map(row=>row.amount),[120]);
  assert.match(catalog.entries[0].quote,/普通入园成人票-标准价/);
  assert.ok(catalog.audit.some(row=>row.reason==='different_admission_product'&&row.product.includes('陶艺')));
  assert.doesNotMatch(renderTicketCatalog(catalog,input),/55|陶艺/);
});

test('city recommendations review the conflicting branch notice even when the draft cited only a supplier',async()=>{
  const first='海城博物馆南馆可看古陶常设展。[supplier-a]';
  const fixed='古陶常设展在北馆。[notice]';
  const evidence={sources:[{id:'supplier-a'},{id:'notice'}],claims:[],materials:[{value:fixed}],gaps:[]};
  const context={evidence_groups:[{source_kind:'supplier_ai',source_ids:['supplier-a']},{source_kind:'official_document',source_ids:['notice'],value:'南馆举办临展，古陶常设展在北馆。'}]};
  const result=await reviewEvidenceAnswer(first,{intent:'discover',scope:'city',kinds:['visit'],question:'雨天看古陶去哪？'},evidence,context,env,{reviewFetch:async(_url,request)=>{
    const data=JSON.parse(JSON.parse(request.body).messages[1].content);
    assert.deepEqual(data.evidence_groups.flatMap(group=>group.source_ids),['supplier-a','notice']);
    return response({edits:[{index:0,original:first,replacement:fixed,source_ids:['notice'],claim_ids:[],reason:'馆方说明指向北馆'}]});
  }});
  assert.equal(result.answer,fixed);
  assert.ok(result.trace.reasons.includes('venue_attribution'));
});

test('the evidence editor prompt satisfies the JSON-mode transport contract',()=>{
  assert.match(skills.research_editor,/json/i);
});

test('a semantic draft with a stale edit operation uses history and keeps the saved trip intact',async()=>{
  const trip=createTrip({city:'苏州',startDate:visitDate,endDate:visitDate});
  const existing={id:'kept',place:'original',day:1,dwell:40};
  trip.activities.push(existing);
  const before=structuredClone(trip);
  const history=[{role:'user',content:'我们上午想轻松地逛，不想赶路。'}];
  const input={question:'那就从头给我排一天吧。',trip,day:1,scope:{type:'trip'},memory:{revision:0,items:[],summary:[],history},recent_places:[],exclude_ids:[]};
  let sawWriter=false;
  const result=await answerTravelQuestion(input,env,{baseEvidence:{place:null,candidates:[],sources:[],errors:[]},supplierResults:[],allowWebResearch:false,
    modelFetch:async(_url,{body})=>{
      const {messages}=JSON.parse(body),data=JSON.parse(messages[1].content);
      if(data.trip){
        assert.equal(data.question,input.question);assert.deepEqual(data.memory.history,history);
        return response({intent:'draft',city:'苏州',scope:'city',day:1,kinds:['visit'],operation:'replace'});
      }
      sawWriter=true;assert.equal(data.deliverable,'itinerary_draft');assert.deepEqual(data.history,history);assert.equal(data.trip_context.activities[0].id,'kept');
      return response({answer:'建议上午留给一处散步点，中午休息，下午就近安排。',selected:[]});
    },answerReviewer:async answer=>({answer,trace:{needed:false}})});
  assert.ok(sawWriter);assert.equal(result.task.intent,'draft');assert.deepEqual(trip,before);
  assert.ok(!result.proposal);
});


test('a shorthand branch in the original question or a branch named in a read guide can start its own lookup',async()=>{
  const {referencedVenueProfiles}=await import('../lib/official-sources.mjs');
  const directory=['南馆','湖滨馆'].map(branch=>({name:'海城工艺馆'+branch,organization:'海城工艺馆',branch,city:'海城'}));
  const query='海城工艺馆南馆有木雕吗，还是要去湖滨馆？';
  assert.equal(referencedVenueProfiles('海城',query,'',directory).length,2);
  assert.equal(referencedVenueProfiles('海城','海城工艺馆南馆开放吗','',directory).length,1);
  assert.equal(referencedVenueProfiles('海城','那里呢','海城工艺馆湖滨馆展示木雕。',directory)[0].branch,'湖滨馆');
  assert.deepEqual(referencedVenueProfiles('另一座城',query,'',directory),[]);
});

test('one open venue for the day and one closed branch that actually houses an exhibit lead to different advice',async()=>{
  const {venueDecisionRows,composeVenueDecision}=await import('../lib/venue-choice.mjs');
  const article=(name,id,lines)=>({id,entity_name:name,entity_bound:true,research_subject:name,publisher_verified:true,source_kind:'official_document',evidence_blocks:lines.map(text=>({text}))});
  const input={visit_date:visitDate,question:'想去看这一处展览',articles:[
    article('湖滨馆','west',['周一闭馆，开放时间09:00-17:00。','湖滨馆只展出海洋标本。']),
    article('南山馆','south',['周二休馆，国定假日另行公告。','古船常设展在南山馆一层。'])]};
  const rows=venueDecisionRows(input);
  const choose=name=>({model:async(_role,{evidence})=>({sufficient:true,venue:name,evidence_index:evidence.find(r=>r.text.includes(name)).index,reason:'可看古船常设展'})});
  assert.equal(await composeVenueDecision(input,rows,choose('南山馆')),null);
  const result=await composeVenueDecision({...input,compared_venues:['湖滨馆','南山馆']},rows,choose('南山馆'));
  assert.match(result.answer,/换一个开放日/);assert.match(result.answer,/周二.*闭馆/);assert.deepEqual(result.sources,['south']);
});

test('brief factual answers retain the cited wording and fall back on invalid or uncited selections',async()=>{
  const {conciseFacts}=await import('../lib/concise-facts.mjs');
  const answer='**淡季06:30开园。**[park]\n\n本馆的开放时间另有安排。[hall]\n\n餐饮详见园内指南。\n\n请合理游玩。\n\n大厅另设服务台。';
  const input={question:'园门什么时候开？',required_topics:['opening']};
  const run=index=>({model:async(role,ctx)=>{assert.equal(role,'brief_facts');assert.equal(ctx.question,input.question);return {indices:[index]};}});
  assert.equal(await conciseFacts(answer,input,run(0)),'淡季06:30开园。[park]');
  assert.equal(await conciseFacts(answer,input,run(99)),answer);
  assert.equal(await conciseFacts(answer,input,run(3)),answer);
});

test('a failed reservation review can only quote the authority for the named venue and an in-date passage',async()=>{
  const {reservationSourceExcerpt}=await import('../lib/visit-fact-recovery.mjs');
  const page={id:'rules',source_kind:'official_document',publisher_verified:true,entity_bound:true,entity_name:'湖城博物馆本馆',
    evidence_blocks:[{text:'湖城博物馆本馆面向普通观众实行实名制分时全预约参观。'}]};
  const q={entity:{name:'湖城博物馆(本馆)'},required_topics:['reservation'],articles:[page]};
  assert.equal(reservationSourceExcerpt(q).answer,'湖城博物馆本馆面向普通观众实行实名制分时全预约参观。[rules]');
  assert.equal(reservationSourceExcerpt({...q,articles:[{...page,publisher_verified:false}]}),null);
  assert.equal(reservationSourceExcerpt({...q,entity:{name:'湖城博物馆西馆'}}),null);
  assert.equal(reservationSourceExcerpt({...q,articles:[{...page,evidence_blocks:[{...page.evidence_blocks[0],date_check:{status:'outside'}}]}]}),null);
});

test('a trip draft keeps an attested weekly closure and drops an unverified closure used to rule out other venues',async()=>{
  const {removeUnsupportedDraftClosures}=await import('../lib/visit-fact-recovery.mjs');
  const q={deliverable:'itinerary_draft',articles:[{id:'venue',publisher_verified:true,source_kind:'official_document',passage:'织造馆周一闭馆。'}]};
  const answer='上午散步，中午休息。织造馆和工艺馆通常周二闭馆，不适合这天。[supplier]\n\n织造馆周一闭馆。[venue]';
  assert.equal(removeUnsupportedDraftClosures(answer,q),'上午散步，中午休息。\n\n织造馆周一闭馆。[venue]');
});

test('one nearby restaurant uses the same choice for its name, quote, address and card',async()=>{
  const {chooseDiningPlace}=await import('../lib/dining-choice.mjs');
  const candidates=[{provider_id:'p1',source_id:'map1',name:'东巷小馆',address:'枫林路5号',category:'本帮菜'},{provider_id:'p2',source_id:'map2',name:'木棉川菜',address:'杉林街12号',category:'川菜'}];
  const evidence={sources:[{id:'map1'},{id:'map2'},{id:'vendor'}],text_candidates:[],materials:[{field:'statement',entity:{name:'木棉川菜'},source_ids:['vendor'],value:'这家主打家常川菜。'}]};
  const ask={question:'到了那儿就选一家。',history:[{role:'user',content:'中午想吃川菜。'}],candidates};
  const run=quote=>({model:async(role,ctx)=>{
    assert.equal(role,'dining_choice');assert.equal(ctx.question,ask.question);assert.deepEqual(ctx.history,ask.history);
    return {sufficient:true,index:1,note_index:1,quote};
  }});
  const ctx={candidates,history:ask.history};
  const first=await chooseDiningPlace(ask,ctx,evidence,run('主打家常川菜'));
  assert.deepEqual(first.selected,[{id:'p2'}]);assert.match(first.answer,/木棉川菜.*\[map2\]/s);assert.match(first.answer,/主打家常川菜。\[vendor\]/);
  assert.match(first.answer,/杉林街12号/);assert.doesNotMatch(first.answer,/东巷小馆|map1/);
  const altered=await chooseDiningPlace(ask,ctx,evidence,run('东巷小馆也不错'));
  assert.doesNotMatch(altered.answer,/东巷小馆/);
  const unsupported=await chooseDiningPlace(ask,ctx,evidence,{model:async()=>({sufficient:false,index:0})});
  assert.equal(unsupported,null);
});
