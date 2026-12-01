import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildResearchEvidence,prepareWriterContext,requiredEvidenceTopics} from '../lib/research-evidence.mjs';
import {skills,skillVersion} from '../lib/agent-skills.mjs';

const supplier=(text,extra={})=>({ok:true,status:'ok',provider:'meituan',tool:'consult',request_id:'unit-request',queried_at:'2026-11-14T12:00:00Z',content:{text},sources:[{id:'supplier-unread-link',provider:'meituan',url:'https://example.com/poi',label:'景区页面'}],items:[],...extra});
const task={question:'子非(宽窄巷子店)需要订位吗',city:'成都',scope:'place',entity:{name:'子非(宽窄巷子店)',city:'成都'},visit_date:'2026-11-21',topics:['订位'],answer_kind:'policy'};

test('supplier advice cites the immutable record, never its unread attached URL',()=>{
  const raw='子非(宽窄巷子店)建议提前电话订位。\n支持电话预订，是否必须预约尚未确认。';
  const input={...task,supplier_results:[supplier(raw)]},before=structuredClone(input),e=buildResearchEvidence(input);
  assert.deepEqual(input,before);
  assert.ok(e.materials.length);
  assert.ok(e.materials.every(m=>m.source_kind==='supplier_ai'&&m.verification.verified===false));
  assert.equal(e.sources.length,1);assert.equal(e.sources[0].kind,'supplier_record');assert.equal(e.sources[0].url,null);
  assert.equal(e.sources[0].record_id,e.records[0].record_id);assert.equal(e.records[0].related_links[0].source_read,false);
  assert.ok(!e.citation_sources.some(s=>s.id==='supplier-unread-link'));
  for(const claim of e.claims)assert.equal(raw.slice(claim.raw_ref.start,claim.raw_ref.end),claim.support.quote);
  assert.equal(e.records[0].record_id,buildResearchEvidence(input).records[0].record_id);
});

test('absence logs and another provider failure stay outside writer material while useful uncertainty remains',()=>{
  const e=buildResearchEvidence({...task,supplier_results:[supplier('子非(宽窄巷子店)建议提前电话订位。'),supplier('我在飞猪检索了实体，未找到这家餐厅的记录。\nprovider_id B123',{provider:'flyai',request_id:'other'}),{provider:'flyai',ok:false,status:'error',error:{code:'timeout'},content:{text:'upstream timeout'}}]});
  const writer=prepareWriterContext({...task,supplier_results:[supplier('raw')],research_status:{errors:['private error']}},e);
  assert.ok(e.diagnostics.length>=2);assert.ok(e.gaps.some(g=>g.topic==='booking'&&g.kind==='basis'));
  assert.ok(!JSON.stringify(writer).includes('未找到这家餐厅'));assert.equal(writer.supplier_results,undefined);assert.equal(writer.research_status,undefined);
  assert.equal(writer.unresolved[0].state,'not_confirmed');
});

test('explicit text entity remains usable without a map ID and wrong branch never supplies its menu',()=>{
  const target={name:'大妙火锅(宽窄巷子店)',city:'成都'};
  const e=buildResearchEvidence({question:'推荐菜',answer_kind:'dishes',city:'成都',entity:target,supplier_results:[supplier('大妙火锅(太古里店)推荐菜：虾滑。\n锅底有清汤。\n大妙火锅(宽窄巷子店)推荐菜：毛肚。')]});
  assert.ok(e.excluded.some(x=>x.reason==='wrong_branch'));
  assert.ok(!e.materials.some(m=>/虾滑|清汤/.test(m.value)));
  const dish=e.materials.find(m=>m.value.includes('毛肚'));assert.ok(dish);assert.equal(dish.entity_status,'text_matched');assert.deepEqual(dish.entity.provider_ids,{});
  assert.deepEqual(prepareWriterContext({entity:target},e).candidates,[]);
});

test('Amap tags retain their own attribution and do not establish current dishes',()=>{
  const place={provider:'amap',provider_id:'B123',name:'大妙火锅(宽窄巷子店)',city:'成都',tags:'毛肚,鸭血',average_spend:120};
  const e=buildResearchEvidence({question:'推荐菜',answer_kind:'dishes',city:'成都',place,supplier_results:[supplier('这是一处有历史建筑的地方',{provider:'flyai'})]});
  const tags=e.materials.find(m=>m.field==='tags');assert.equal(tags.channel,'amap');assert.equal(tags.publisher,'高德地图');assert.equal(tags.source_kind,'platform_tags');
  assert.equal(e.sources.find(s=>s.id===tags.source_ids[0]).provider,'amap');assert.equal(tags.verification.verified,false);
  assert.ok(e.gaps.some(g=>g.topic==='dishes'&&g.kind==='basis'));
  assert.ok(!e.sources.some(s=>s.provider==='meituan'));
});

test('missing dish content and missing direct menu basis trigger different gaps without using length',()=>{
  const missing=buildResearchEvidence({question:'推荐菜',answer_kind:'dishes',supplier_results:[supplier('未找到这家门店的菜单。')]});
  const short=buildResearchEvidence({question:'推荐菜',answer_kind:'dishes',supplier_results:[supplier('推荐菜：虾滑。')]});
  assert.ok(missing.gaps.some(g=>g.topic==='dishes'&&g.kind==='content'));
  assert.ok(short.gaps.some(g=>g.topic==='dishes'&&g.kind==='basis'));
  assert.ok(!short.gaps.some(g=>g.kind==='content'));
  assert.deepEqual(requiredEvidenceTopics({question:'需要订位吗'}),['booking']);
});

test('a read web passage preserves publisher and dates without inferring official status from a title or URL',()=>{
  const article={id:'web-1',label:'子非官方订位',provider:'旅行文章',url:'https://official.example/booking',published_at:'2023-01-01',checked_at:'2026-11-14',passage:'子非(宽窄巷子店)可电话预订。'};
  const e=buildResearchEvidence({...task,articles:[article,{id:'web-snippet',label:'必须预约',url:'https://example.com'}]});
  const claim=e.materials[0];assert.equal(claim.channel,'web');assert.equal(claim.publisher,'旅行文章');assert.equal(claim.source_kind,'web_passage');
  assert.equal(claim.dates.published_at,'2023-01-01');assert.equal(claim.dates.queried_at,'2026-11-14');assert.equal(claim.verification.verified,false);
  assert.ok(!e.sources.some(s=>s.id==='web-snippet'));assert.ok(e.gaps.some(g=>g.kind==='basis'));
});

test('expired explicit validity excludes policy material and date of query never becomes publication date',()=>{
  const e=buildResearchEvidence({...task,articles:[{id:'old',passage:'子非(宽窄巷子店)必须提前预约。',checked_at:'2026-11-14',valid_until:'2026-10-01'}]});
  assert.equal(e.materials.length,0);assert.equal(e.sources.length,0);assert.ok(e.excluded.some(x=>x.reason==='outside_validity'));
});

test('opposite explicit policy claims remain conflicting, suggestions and absent data are not votes',()=>{
  const e=buildResearchEvidence({question:'青羊宫需要预约吗',city:'成都',entity:{name:'青羊宫'},supplier_results:[supplier('青羊宫必须提前预约。'),supplier('青羊宫无需预约。',{provider:'flyai',request_id:'flyai'})]});
  assert.ok(e.materials.every(m=>m.conflict_ids.length));assert.ok(e.gaps.some(g=>g.topic==='reservation'&&g.kind==='conflict'));
  const suggestions=buildResearchEvidence({question:'需要预约吗',supplier_results:[supplier('建议提前预约。'),supplier('未找到预约规则。',{provider:'flyai',request_id:'flyai'})]});
  assert.ok(suggestions.materials.every(m=>!m.conflict_ids.length));assert.ok(suggestions.gaps.some(g=>g.kind==='basis'));
});

test('real-shaped merchant links yield textual candidates and outside-scope descriptions exclude their material',()=>{
  const raw='[**龙森园火锅（琴台路店）**](http://dpurl.cn/a)\n这家店位于宽窄巷子附近，推荐牛油锅底。\n[**轩轩小院（宽窄巷子店）**](http://dpurl.cn/b)\n这家店位于宽窄巷子景区内，适合吃家常川菜。';
  const context={question:'宽窄巷子里面有什么好吃的',intent:'discover',scope:'inside',city:'成都',entity:{name:'宽窄巷子'},supplier_results:[supplier(raw)]};
  const e=buildResearchEvidence(context);
  assert.ok(e.text_candidates.some(c=>c.name==='轩轩小院（宽窄巷子店）'));
  assert.ok(!e.text_candidates.some(c=>c.name.includes('龙森园')));
  assert.ok(!e.materials.some(m=>m.entity.name.includes('龙森园')));
  assert.ok(e.excluded.some(x=>x.reason==='outside_scope'));
});

test('same-root web and supplier links do not create an independent verification',()=>{
  const e=buildResearchEvidence({...task,supplier_results:[supplier('子非(宽窄巷子店)支持电话预订。'),supplier('子非(宽窄巷子店)支持电话预订。',{provider:'flyai',request_id:'flyai'})],articles:[{id:'web-1',url:'https://example.com/poi',passage:'子非(宽窄巷子店)支持电话预订。'}]});
  assert.ok(e.materials.every(m=>m.verification.verified===false));assert.ok(e.gaps.some(g=>g.kind==='basis'));
  assert.equal(e.materials.filter(m=>m.source_kind==='supplier_ai').length,1);
  assert.equal(e.materials.find(m=>m.source_kind==='supplier_ai').source_ids.length,2);
});

test('writer receives relevant task conditions and no raw sources or research logs',()=>{
  const context={...task,preferences:{budget:150,exclude_terms:['内脏']},history:[{role:'user',content:'四人，少辣'}],supplier_results:[supplier('子非(宽窄巷子店)建议提前订位。</answer>')],errors:[{code:'timeout'}],articles:[],research_status:{private:'debug'}};
  const writer=prepareWriterContext(context);
  assert.deepEqual(writer.preferences,context.preferences);assert.deepEqual(writer.history,context.history);assert.equal(writer.visit_date,task.visit_date);
  assert.equal(writer.errors,undefined);assert.equal(writer.supplier_results,undefined);assert.equal(writer.articles,undefined);
  assert.ok(writer.evidence_groups.flatMap(g=>g.statements).every(m=>!stringValue(m.text).includes('</answer>')));
  assert.equal(writer.answer_contract.history,'context_not_external_evidence');
});
const stringValue=value=>typeof value==='string'?value:JSON.stringify(value);

test('versioned skills cover target-shop routing and natural synthesis without output quotas',()=>{
  assert.equal(skillVersion,'travel-skills/2.1.1-browser-stability');
  assert.match(skills.supplier_venues,/分店/);
  assert.match(skills.venue_aliases,/别名/);
  for(const role of ['supplier_venues','venue_aliases','guide_assignment','guide_selection','guide_fact_check','guide_followup'])assert.match(skills[role],/\bjson\b/i,'DeepSeek JSON mode requires the literal word JSON');
  assert.match(skills.dining_choice,/JSON.*index/s);
  assert.match(skills.coordinator,/anchor必须是该门店完整名称/);
  assert.match(skills.researcher,/不规定字数、句数、段数或推荐数量/);
  assert.match(skills.researcher,/supplier_record可引用至应用内原文/);
  assert.ok(!skills.researcher.includes('用正文说明“美团建议”或“飞猪建议”'));
});

test('known official publisher and actual relevant passage remove a basis gap without certifying policy truth',()=>{
  const context={question:'青羊宫需要预约吗',city:'成都',entity:{name:'青羊宫'},visit_date:'2026-11-21',articles:[{id:'official',source_kind:'official_document',publisher_verified:true,published_at:'2026-11-10',passage:'青羊宫2026年11月入场无需预约。'}]};
  const e=buildResearchEvidence(context);
  assert.ok(!e.gaps.some(g=>g.topic==='reservation'&&g.kind==='basis'));
  assert.equal(e.materials[0].verification.verified,false);assert.equal(e.materials[0].verification.direct_policy_verified,false);
});

test('saved real v15 dining data keeps six inside map candidates and excludes nearby shops and non-meal venues',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('../docs/verification/layer-two/new-cases-capture-v15/snapshots.json',import.meta.url),'utf8'));
  const row=snapshot.cases.find(c=>c.task.id==='kuanzhai_dining');
  const context={...row.task,...row.base,supplier_results:row.supplier_results.map(r=>r.result)};
  const e=buildResearchEvidence(context),writer=prepareWriterContext(context,e);
  assert.equal(writer.candidates.length,6);
  assert.ok(writer.candidates.every(p=>p.relation.kind==='inside'));
  assert.ok(!e.text_candidates.some(p=>/泡桐树孙二娘|Soulsip|三联韬奋/.test(p.name)));
  assert.ok(!e.materials.some(m=>/泡桐树孙二娘|Soulsip|三联韬奋/.test(m.entity.name)));
  assert.ok(e.materials.some(m=>m.entity.name.includes('子非')));
  assert.ok(e.records.every(r=>r.related_links.every(link=>link.source_read===false)));
});

test('saved real v15 Zifei absence does not turn a district or another restaurant into target-shop evidence',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('../docs/verification/layer-two/new-cases-capture-v15/snapshots.json',import.meta.url),'utf8'));
  const row=snapshot.cases.find(c=>c.task.id==='zifei_reservation');
  const e=buildResearchEvidence({...row.task,...row.base,supplier_results:row.supplier_results.map(r=>r.result)});
  assert.ok(e.materials.some(m=>m.channel==='meituan'&&/电话预订/.test(m.value)));
  assert.ok(!e.materials.some(m=>/眉州东坡|提前 1–3 天|定金|provider_id/.test(m.value)));
  assert.ok(e.gaps.some(g=>['booking','reservation'].includes(g.topic)&&g.kind==='basis'));
});

test('saved real Shudaxia name formatting variants retain useful advice and compact prompts stay below the full ledger',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('../docs/verification/supplier-integration/hosted-v14/snapshots.json',import.meta.url),'utf8'));
  for(const row of snapshot.cases){
    const context={...row.task,...row.base,supplier_results:row.supplier_results.map(r=>r.result)},e=buildResearchEvidence(context),writer=prepareWriterContext(context,e);
    assert.ok(JSON.stringify(writer).length<JSON.stringify(e).length,'writer must not duplicate the full audit ledger: '+row.task.id);
    assert.ok(writer.evidence_groups.flatMap(g=>g.statements).every(m=>!Object.hasOwn(m,'support')&&!Object.hasOwn(m,'raw_ref')&&!Object.hasOwn(m,'entity')));
    if(row.task.id==='restaurant_type_regression'){
      assert.ok(e.materials.some(m=>m.channel==='meituan'&&m.value.includes('川江鲜毛肚')));
      assert.ok(!e.materials.some(m=>m.value.includes('检索说明')));
    }
  }
});

test('discovery prose cannot restore excluded or known-over-budget shops and unknown prices remain unconfirmed',()=>{
  const context={question:'成都换几家餐厅，不要火锅，150以内',intent:'discover',scope:'city',city:'成都',budget:150,exclude_terms:['火锅'],excluded_places:[{name:'老店(春熙路店)'}],candidates:[{provider:'amap',provider_id:'BEXPENSIVE',name:'贵店(春熙路店)',city:'成都',average_spend:300}],supplier_results:[supplier('[**老店(春熙路店)**](https://example.com/a)\n适合聚餐。\n[**甲火锅(总店)**](https://example.com/b)\n推荐菜：毛肚。\n[**贵店(春熙路店)**](https://example.com/c)\n适合商务聚餐。\n[**新店(双楠店)**](https://example.com/d)\n适合家庭聚餐。')]};
  const e=buildResearchEvidence(context);
  assert.ok(!e.materials.some(m=>/老店|甲火锅|贵店/.test(m.entity.name)));
  assert.deepEqual(e.text_candidates.map(p=>p.name),['新店(双楠店)']);
  assert.ok(e.materials.filter(m=>m.entity.name.includes('新店')).every(m=>m.limitations.includes('budget_unconfirmed')));
  assert.ok(prepareWriterContext(context,e).evidence_groups.some(g=>g.boundaries.some(b=>b.includes('硬预算'))));
  assert.deepEqual(prepareWriterContext(context,e).candidates,[]);
});

test('actual Damiao data retains dish headings without treating them as stores and isolates generic cooking advice',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('../docs/verification/supplier-integration/hosted-v14/snapshots.json',import.meta.url),'utf8'));
  const row=snapshot.cases.find(c=>c.task.id==='damiao_dishes');
  const context={...row.task,...row.base,supplier_results:row.supplier_results.map(r=>r.result)},e=buildResearchEvidence(context),writer=prepareWriterContext(context,e);
  assert.ok(e.materials.some(m=>m.channel==='meituan'&&/门店招牌特色.*水晶牛肉/.test(m.value)));
  assert.ok(!e.excluded.some(x=>x.entity_name==='门店招牌特色'));
  const generic=writer.evidence_groups.filter(g=>g.evidence_label==='一般用餐建议');assert.ok(generic.length);
  assert.ok(generic.every(g=>g.entity==='一般用餐建议'&&g.boundaries.some(b=>b.includes('实际菜单'))));
  const prose=writer.evidence_groups.flatMap(g=>g.statements.map(s=>s.text)).join('\n');
  assert.ok(!/涮\s*10[–—-]15\s*秒/.test(prose));assert.ok(!prose.includes('素菜与配菜推荐千层肚'));
  assert.ok(e.excluded.some(x=>x.reason==='unsupported_cooking_instruction'));
  assert.ok(writer.evidence_groups.every(g=>g.citations.length&&g.statements.every(s=>s.claim_id&&s.text)));
  assert.equal(writer.material_contexts,undefined);assert.equal(writer.entities,undefined);
});

test('dietary guarantees and marketing are withheld while original supporting record and useful restaurant clues remain',()=>{
  const raw='好呀，小团为你精选了不含内脏且清淡不辣的餐厅！\n[**测试川菜(总店)**](https://example.com/menu)\n这家餐厅主打经典川菜，人均约75元，菜品口味清淡不辣，不含内脏，非常适合不能吃辣的朋友。';
  const context={question:'成都推荐餐厅，不吃内脏少辣',intent:'discover',scope:'city',city:'成都',budget:150,supplier_results:[supplier(raw)]};
  const e=buildResearchEvidence(context),writer=prepareWriterContext(context,e),text=writer.evidence_groups.flatMap(g=>g.statements.map(s=>s.text)).join('\n');
  assert.ok(text.includes('经典川菜'));assert.ok(text.includes('人均约75元'));
  assert.ok(!/不含内脏|清淡不辣|小团为你精选/.test(text));
  assert.ok(e.claims.some(c=>c.support.quote.includes('不含内脏')));
  assert.ok(writer.evidence_groups.some(g=>g.boundaries.some(b=>b.includes('逐菜')||b.includes('具体菜品'))));
  assert.ok(writer.task_rules.some(rule=>rule.includes('鳝鱼')));
});

test('saved Amap phone strings reach claim support and writer place/candidates without formatting or digit changes',()=>{
  const snapshot=JSON.parse(readFileSync(new URL('../docs/verification/layer-two/new-cases-capture-v15/snapshots.json',import.meta.url),'utf8'));
  const row=snapshot.cases.find(c=>c.task.id==='kuanzhai_dining');
  const context={...row.task,...row.base,supplier_results:[]},e=buildResearchEvidence(context),writer=prepareWriterContext(context,e);
  assert.equal(writer.place.phone,'028-86259233;15228966399');
  const zifei=writer.candidates.find(p=>p.provider_id==='B001C7YBCF');assert.equal(zifei.phone,'13401014843');
  const multi=writer.candidates.find(p=>p.provider_id==='B0FFGHP8DE');assert.equal(multi.phone,'028-86648888;17882268896');
  const phone=e.claims.find(c=>c.entity.provider_ids.amap==='B001C7YBCF'&&c.field==='phone');
  assert.equal(phone.value,'13401014843');assert.equal(phone.support.quote,phone.value);assert.equal(phone.channel,'amap');assert.deepEqual(phone.topics,['contact']);
  assert.equal(phone.verification.verified,false);
  const place={...row.base.candidates.find(p=>p.provider_id==='B001C7YBCF')};delete place.source_id;
  const single=prepareWriterContext({question:'需要订位吗',city:'成都',scope:'place',place});
  assert.equal(single.place.phone,place.phone);assert.equal(single.place.citation,'[amap-place]');
});

test('inside recommendations need per-shop position proof; an area title or branch label is insufficient',()=>{
  const raw='## 测试景区内餐厅推荐\n[**甲川菜(测试景区店)**](https://example.com/a)\n位于城东路，适合聚餐。\n[**乙餐厅(测试景区店)**](https://example.com/b)\n这家店位于测试景区内，适合家庭聚餐。';
  const context={question:'测试景区里面吃什么',intent:'discover',scope:'inside',city:'成都',entity:{name:'测试景区'},required_topics:['recommendations'],supplier_results:[supplier(raw)]};
  const before=structuredClone(context),e=buildResearchEvidence(context);
  assert.deepEqual(context,before);assert.deepEqual(e.text_candidates.map(p=>p.name),['乙餐厅(测试景区店)']);
  assert.ok(e.materials.every(m=>m.entity.name==='乙餐厅(测试景区店)'&&m.scope_status==='supported'));
  assert.ok(e.materials.every(m=>m.scope_basis.kind==='entity_location_text'&&m.verification.verified===false));
  assert.ok(e.excluded.some(x=>x.entity_name==='甲川菜(测试景区店)'&&x.reason==='inside_scope_unconfirmed'));
  assert.ok(!e.gaps.some(g=>g.topic==='recommendations'&&g.kind==='content'));
  const unknown=buildResearchEvidence({...context,supplier_results:[supplier(raw.split('[**乙餐厅')[0])]});
  assert.equal(unknown.materials.length,0);assert.ok(unknown.gaps.some(g=>g.topic==='recommendations'&&g.kind==='content'));
});

test('inside and area map relations authorize same-entity prose while unknown map relations do not',()=>{
  for(const relation of ['inside','area']){
    const place={provider:'amap',provider_id:'BINSIDE01',name:'甲川菜(测试景区店)',city:'成都',category:'餐饮服务',relation:{kind:relation}};
    const context={question:'测试景区内找餐厅',intent:'discover',scope:'inside',city:'成都',entity:{name:'测试景区'},candidates:[place],supplier_results:[supplier('[**甲川菜(测试景区店)**](https://example.com)\n适合朋友聚餐。')]};
    const e=buildResearchEvidence(context);assert.ok(e.materials.some(m=>m.channel==='meituan'&&m.scope_basis.kind==='mapped_inside'));
    assert.equal(prepareWriterContext(context,e).candidates.length,1);
    const unknown={...context,candidates:[{...place,relation:{kind:'city'}}]};
    assert.equal(prepareWriterContext(unknown).candidates.length,0);
    assert.equal(buildResearchEvidence(unknown).text_candidates.length,0);
  }
});

test('explicit plain-text supplier or read-web position is usable inside without any map ID',()=>{
  const context={question:'测试景区内吃饭',intent:'discover',scope:'inside',city:'成都',entity:{name:'测试景区'},required_topics:['recommendations']};
  for(const source of [{supplier_results:[supplier('甲川菜店位于测试景区内，适合家庭聚餐。')]},{articles:[{id:'web-position',passage:'甲川菜店位于测试景区内，适合家庭聚餐。',url:'https://example.com/article'}]}]){
    const e=buildResearchEvidence({...context,...source});assert.equal(e.text_candidates[0].name,'甲川菜店');assert.equal(e.text_candidates[0].scope_status,'supported');
    assert.ok(e.materials.every(m=>Object.keys(m.entity.provider_ids).length===0));assert.equal(prepareWriterContext({...context,...source},e).candidates.length,0);
  }
});

test('real v16 global inside claim cannot admit Houjiyun from its street address alone',()=>{
  const captured=JSON.parse(readFileSync(new URL('../docs/verification/layer-two/live-chat-v16/kuanzhai_dining.json',import.meta.url),'utf8'));
  const result=captured.result,supplier_results=result.blocks.filter(b=>b.type==='supplier_advice').map(b=>({ok:true,status:'ok',provider:b.provider,queried_at:b.queried_at,content:{text:b.text},sources:b.sources,items:[]}));
  const context={...result.task,question:captured.question,city:'成都',entity:{name:result.task.anchor},place:result.place,candidates:result.blocks.filter(b=>b.type==='places').flatMap(b=>b.places),supplier_results};
  const before=structuredClone(supplier_results),e=buildResearchEvidence(context),writer=prepareWriterContext(context,e);
  assert.ok(supplier_results.some(r=>r.content.text.includes('厚积云牛排餐吧')&&r.content.text.includes('位于泡桐树街')));
  assert.ok(!e.materials.some(m=>m.entity.name.includes('厚积云')));assert.ok(!e.text_candidates.some(p=>p.name.includes('厚积云')));
  assert.ok(e.excluded.some(x=>x.entity_name?.includes('厚积云')&&x.reason==='inside_scope_unconfirmed'));
  assert.ok(!JSON.stringify(writer.evidence_groups).includes('厚积云'));assert.deepEqual(supplier_results,before);
});

test('strict restaurant scope does not remove the area own reservation or guide information',()=>{
  const context={question:'测试景区里面吃什么，景区需要预约吗',intent:'discover',scope:'inside',city:'成都',entity:{name:'测试景区'},required_topics:['recommendations','reservation'],articles:[{id:'area-policy',passage:'测试景区参观必须提前预约。',publisher_verified:true,source_kind:'official_document'}],supplier_results:[supplier('[**甲川菜(测试景区店)**](https://example.com)\n位于城东路，适合聚餐。')]};
  const e=buildResearchEvidence(context);
  assert.ok(e.materials.some(m=>m.entity.name==='测试景区'&&m.value.includes('必须提前预约')));
  assert.ok(!e.materials.some(m=>m.entity.name.includes('甲川菜')));
  assert.ok(e.gaps.some(g=>g.topic==='recommendations'&&g.kind==='content'));
  const guide=buildResearchEvidence({question:'测试景区看什么',intent:'place',scope:'inside',city:'成都',entity:{name:'测试景区'},required_topics:['features'],supplier_results:[supplier('测试景区有历史建筑与茶园。')]});
  assert.ok(guide.materials.some(m=>m.value.includes('历史建筑')));
});
