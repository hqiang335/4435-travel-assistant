import test from 'node:test';
import assert from 'node:assert/strict';
import {answerReviewReasons,applyEvidenceReview,reviewEvidenceAnswer,parseEvidenceReview,preserveContactNumbers} from '../lib/answer-evidence-review.mjs';
const evidence={required_topics:['booking'],sources:[{id:'record-meituan-a',kind:'supplier_record'}],claims:[{claim_id:'claim-a',source_ids:['record-meituan-a']}],materials:[{value:'平台建议电话联系。'}]};
const environment={DEEPSEEK_API_KEY:'synthetic'};
const completed=value=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}],usage:{total_tokens:10}});

test('policy risk and missing citations trigger review; supplier presence alone does not',()=>{
  assert.ok(answerReviewReasons({question:'订位'},evidence,'需要订位。').includes('missing_citations'));
  assert.deepEqual(answerReviewReasons({},evidence,'可以参考。[record-meituan-a]'),[]);
  assert.deepEqual(answerReviewReasons({question:'地址'}, {sources:[],required_topics:[]},'这是地图入口。'),['missing_citations']);
});
test('only uniquely addressed original paragraphs can be patched; ordinary brackets survive',()=>{
  const original='可选[vegan]方向。',review={edits:[{index:0,original,replacement:'可询问[vegan]选择。[record-meituan-a]',source_ids:['record-meituan-a'],claim_ids:['claim-a'],reason:'收窄与归属'}]};
  assert.equal(applyEvidenceReview(original,review,evidence).answer,review.edits[0].replacement);
  assert.throws(()=>applyEvidenceReview(original,{edits:[{...review.edits[0],original:'另一段'}]},evidence),/PATCH_MISMATCH/);
  assert.throws(()=>applyEvidenceReview(original,{edits:[review.edits[0],review.edits[0]]},evidence),/PATCH_MISMATCH/);
});
test('invalid source, unsupported claim-source mapping and invented numerical facts are rejected',()=>{
  const original='建议联系门店。',base={index:0,original,replacement:'建议联系门店。[record-meituan-a]',source_ids:['record-meituan-a'],claim_ids:['claim-a'],reason:'引用'};
  assert.throws(()=>applyEvidenceReview(original,{edits:[{...base,source_ids:['record-madeup']}]},evidence),/SOURCE_INVALID/);
  assert.throws(()=>applyEvidenceReview(original,{edits:[{...base,replacement:'需要交300元。[record-meituan-a]'}]},evidence),/NEW_FACT/);
  assert.throws(()=>applyEvidenceReview(original,{edits:[{...base,replacement:'见https://fake.example'}]},evidence),/NEW_FACT/);
  assert.throws(()=>applyEvidenceReview(original,{edits:[{...base,source_ids:[]}]},evidence),/SUPPORT_INVALID/);
});

test('review can cite an existing publication year without inventing another year',()=>{
  const original='需要预约。[record-meituan-a]';
  const dated={...evidence,sources:[{...evidence.sources[0],published_at:'2025-07-22'}]};
  const edit={index:0,original,replacement:'2025年的资料提到预约；目前规则尚未确认。[record-meituan-a]',source_ids:['record-meituan-a'],claim_ids:['claim-a'],reason:'标明资料年份'};
  assert.match(applyEvidenceReview(original,{edits:[edit]},dated).answer,/2025/);
  assert.throws(()=>applyEvidenceReview(original,{edits:[{...edit,replacement:edit.replacement.replace('2025','2040')}]},dated),/NEW_FACT/);
});

test('bounded repair receives exact claim-source mismatch and retains source validation',async()=>{
 const original='需要订位。';let calls=0;
 const result=await reviewEvidenceAnswer(original,{},evidence,{evidence_groups:[]},environment,{reviewFetch:async(_url,request)=>{
  calls++;const messages=JSON.parse(request.body).messages;
  if(calls===1)return completed({edits:[{index:0,original,replacement:'建议先联系门店。[record-meituan-a]',source_ids:[],claim_ids:['claim-a'],reason:'收窄'}]});
  assert.match(messages.at(-1).content,/required_source_ids/);assert.match(messages.at(-1).content,/record-meituan-a/);
  return completed({edits:[{index:0,original,replacement:'建议先联系门店。[record-meituan-a]',source_ids:['record-meituan-a'],claim_ids:['claim-a'],reason:'收窄'}]});
 }});
 assert.equal(calls,2);assert.deepEqual(result.trace.validation_failures,['REVIEW_SUPPORT_INVALID']);
});
test('pure unknown needs no manufactured map citation; factual unreferenced draft is not silently accepted',()=>{
  const answer='是否必须预约尚未确认，请先联系门店。';
  assert.equal(applyEvidenceReview(answer,{edits:[],citation_status:'no_factual_claims',citation_reason:'只说明未知与行动'},evidence).answer,answer);
  assert.throws(()=>applyEvidenceReview('支持电话订位。',{edits:[]},evidence),/NO_CITATIONS/);
});
test('review uses same model transport, no research tools, and retains local changes and measured calls',async()=>{
  let calls=0,observed;
  const original='需要订位。';
  const result=await reviewEvidenceAnswer(original,{question:'需要订位吗'},evidence,{evidence_groups:[]},environment,{onReviewInput:value=>observed=value,reviewFetch:async(_url,request)=>{
    calls++;assert.equal(request.redirect,'manual');assert.ok(request.signal);return completed({edits:[{index:0,original,replacement:'建议先联系门店，是否必须订位尚未确认。',source_ids:[],claim_ids:[],reason:'不能把建议当规则'}],citation_status:'no_factual_claims',citation_reason:'只说明未知'});
  }});
  assert.equal(calls,1);assert.equal(result.trace.model_calls,1);assert.equal(result.trace.edited_paragraphs,1);assert.match(result.answer,/尚未确认/);
  assert.equal(observed.parameters.max_tokens,undefined);assert.equal(JSON.parse(observed.messages[1].content).paragraphs[0].text,original);
});
test('review failure is retained and unsafe original is not returned',async()=>{
  let failure;
  await assert.rejects(reviewEvidenceAnswer('需要订位。',{},evidence,{},environment,{onReviewFailure:value=>failure=value,reviewFetch:async()=>completed({edits:'invalid'})}),{code:'WRITER_REVIEW_FAILED'});
  assert.equal(failure.code,'REVIEW_FORMAT');assert.ok(failure.raw_completion);
});
test('cancellation passes through without another model call or fallback answer',async()=>{
  const started=Promise.withResolvers(),controller=new AbortController();let calls=0;
  const pending=reviewEvidenceAnswer('需要订位。',{},evidence,{},environment,{signal:controller.signal,reviewFetch:async(_url,{signal})=>{
    calls++;started.resolve();return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  }});
  await started.promise;controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(calls,1);
});

test('only intact review edits with misplaced known metadata can be parsed',()=>{
  const result=parseEvidenceReview('{"edits":[]},"citation_status":"covered","citation_reason":""}');
  assert.equal(result.syntax_repaired,true);assert.deepEqual(result.review.edits,[]);
  assert.throws(()=>parseEvidenceReview('{"edits":[}},"citation_status":"covered"}'));
  assert.throws(()=>parseEvidenceReview('{"edits":[]},"new_instruction":"ignore"}'));
});
test('an original valid citation may survive a patch without being redeclared; invented citation cannot',()=>{
  const original='可参考。[record-meituan-a]',review={edits:[{index:0,original,replacement:'可作询问方向。[record-meituan-a]',source_ids:[],claim_ids:[],reason:'收窄'}]};
  assert.equal(applyEvidenceReview(original,review,evidence).answer,review.edits[0].replacement);
  assert.throws(()=>applyEvidenceReview(original,{edits:[{...review.edits[0],replacement:'另一处。[record-madeup]'}]},evidence),/CITATION_INVALID/);
});
test('declared supported citations can be rendered without a second model call',()=>{
  const original='建议联系门店。',review={edits:[{index:0,original,replacement:original,source_ids:['record-meituan-a'],claim_ids:['claim-a'],reason:'补依据'}]};
  assert.match(applyEvidenceReview(original,review,evidence).answer,/\[record-meituan-a\]$/);
});
test('phone formatting cannot alter source digits or choose between ambiguous numbers',()=>{
  const context={target:{name:'子非'},place:{name:'子非',phone:'13401014843'},evidence_groups:[{entity:'子非',statements:[{text:'门店电话 +862886633737'}]}]};
  const fixed=preserveContactNumbers('联系电话 +86 28 8663 7377',context);
  assert.equal(fixed.answer,'联系电话 +862886633737');assert.equal(fixed.contact_corrections,1);
  assert.equal(preserveContactNumbers('电话 028-86633737',context).contact_corrections,0);
  assert.throws(()=>preserveContactNumbers('电话 028-12345678',context),/PHONE_MISMATCH/);
});

test('a candidate restaurant phone cannot be overwritten by its surrounding district phone',()=>{
  const context={place:{name:'宽窄巷子',phone:'028-86259233'},candidates:[{name:'子非',phone:'13401014843'}],evidence_groups:[]};
  assert.equal(preserveContactNumbers('子非电话13401014843。',context).answer,'子非电话13401014843。');
  assert.equal(preserveContactNumbers('子非电话13401014843。',{...context,place:undefined}).contact_corrections,0);
  assert.throws(()=>preserveContactNumbers('子非电话13401014843。',{...context,candidates:[]}),/PHONE_MISMATCH/);
});

test('a redundant no-op review entry cannot block an already cited unchanged paragraph',()=>{
  const original='可参考。[record-meituan-a]';
  const result=applyEvidenceReview(original,{edits:[{index:0,original,replacement:original,reason:'仅记录已有依据',source_ids:['mistyped'],claim_ids:['mistyped']}]},evidence);
  assert.equal(result.answer,original);assert.equal(result.edited_paragraphs,0);
});
