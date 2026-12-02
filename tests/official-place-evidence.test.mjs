import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {officialProfile,inOfficialScope,matchesOfficialDocument,publicHttpsUrl,officialTopics} from '../lib/official-sources.mjs';
import {parseOfficialHtml,officialTextBlocks,selectOfficialBlocks} from '../lib/official-document.mjs';
import {dateApplicability,dateRanges} from '../lib/place-fact-validation.mjs';
import {readOfficialEvidence} from '../lib/official-research.mjs';
import {needsOfficialImage,readPublic,readOfficialImage} from '../lib/official-vision.mjs';
import {researchPlace} from '../lib/place-research.mjs';
import {buildResearchEvidence,prepareWriterContext} from '../lib/research-evidence.mjs';
import {answerEvidenceTask} from '../lib/assistant-research.mjs';
import {planSupplierRoute} from '../lib/supplier-routing.mjs';
import {enforceOfficialAnswerBounds} from '../lib/official-answer-check.mjs';

const fixture=name=>readFileSync(new URL('./fixtures/official-place-evidence/'+name,import.meta.url),'utf8');
const panda={name:'成都大熊猫繁育研究基地',city:'成都',provider_id:'B001C7WE5S'};
const museum={name:'四川博物院',city:'成都',provider_id:'B001C7Y7I2'};
const happy={name:'成都欢乐谷',city:'成都',provider_id:'B001C80821'};
const env={DEEPSEEK_API_KEY:'test-key'},visit_date='2026-11-18';

test('an official summer night event retains its date scope and never becomes ordinary winter admission',async()=>{
  const content=fixture('suzhou-night.txt'),blocks=officialTextBlocks(content,['ticket','opening','reservation'],'2026-12-03',{reference:'2026-12-02'});
  const price=blocks.find(b=>b.ticket_facts.some(f=>f.amount===348));assert.ok(price);assert.equal(price.date_check.status,'outside');
  const place={name:'苏州博物馆本馆',city:'苏州'},url='https://wglj.suzhou.gov.cn/szwhgdhlyj/yebo/202609/8dee494a6a564f64bfaef77cc1f84f17.shtml';
  const directory=[{...place,aliases:[],roots:['https://wglj.suzhou.gov.cn/'],columns:[{url,topics:['ticket'],label:'夜间活动'}]}];
  const run=day=>readOfficialEvidence(place,'普通门票多少钱',env,{officialDirectory:directory,visit_date:day,as_of_date:'2026-12-02',webFetch:async()=>Response.json({title:place.name,content})});
  for(const day of ['2026-08-01','2026-12-03'])assert.ok(!(await run(day)).articles.some(a=>a.evidence_blocks.some(b=>b.ticket_facts.some(f=>f.amount===348))));
  const summer=officialTextBlocks(content,['ticket'],'2026-08-01',{reference:'2026-12-02'}).find(b=>b.ticket_facts.some(f=>f.amount===348));assert.equal(summer.date_check.status,'applicable');
});

test('official directory binds city, identity, URL prefix and other venue independently of footer',()=>{
  const p=officialProfile(panda);
  assert.equal(officialProfile({...happy,city:'深圳'}),null);
  assert.equal(officialProfile({...panda,provider_id:'B00000'}),null);
  assert.equal(officialProfile({...museum,name:'成都博物馆'}),null);
  assert.equal(inOfficialScope('https://m.panda.org.cn/yd/pandavalley/tickets/',p),false);
  assert.equal(inOfficialScope('https://www.panda.org.cn/cn/pandavalley/tickets/',p),false);
  assert.equal(matchesOfficialDocument({url:p.columns[0].url,title:'都江堰熊猫谷票价',content:'熊猫谷门票\n'+'.'.repeat(500)+'成都大熊猫繁育研究基地'},p),false);
  assert.equal(matchesOfficialDocument({url:p.columns[0].url,content:'环境异常，请完成验证'},p),false);
});

test('long multiline price rows keep audience, admission conditions and advance days through the writer',async()=>{
  let requests=0;
  const directory=[{...officialProfile(panda),columns:officialProfile(panda).columns.map(c=>({...c,html:false}))}];
  const articles=await researchPlace(panda,'门票票价、优惠票种及预约规则',env,{visit_date,officialDirectory:directory,webFetch:async(url)=>{
    if(url.endsWith('/search'))return Response.json({results:[]});
    requests++;assert.match(url,/\/tools\/fetch$/);return Response.json({title:'票务服务',content:fixture('panda-ticket.txt')});
  }});
  assert.equal(requests,1);assert.equal(articles.length,1);
  const adult=articles[0].evidence_blocks.find(b=>b.ticket_facts.some(f=>f.amount===55));
  assert.match(adult.text,/限18岁.*59岁/);assert.match(adult.text,/证件原件/);assert.doesNotMatch(adult.text,/27元/);
  const context={place:panda,question:'普通成人单次票价与优惠票种及预约提前天数',visit_date,articles};
  const writer=prepareWriterContext(context,buildResearchEvidence(context));
  const retained=writer.evidence_groups.flatMap(g=>g.statements).map(s=>s.text).join('\n');
  assert.match(retained,/55元/);assert.match(retained,/27元/);assert.match(retained,/不含成人教育/);assert.match(retained,/提前14日/);
  assert.match(retained,/8:00-12:00/);assert.doesNotMatch(retained,/每年3月至10月——上午票/);
  assert.equal(writer.fact_constraints.weekday,'周三');
});

test('merged schedule selects the visit column, rejects Wednesday stops, honors dated exception and ignores promotional footer',()=>{
  const parsed=parseOfficialHtml(fixture('happy-schedule.html'),'https://cd.happyvalley.cn/operation.aspx',['activities'],visit_date);
  const blocks=selectOfficialBlocks(parsed.blocks),rows=blocks.filter(b=>b.format==='table_row');
  assert.equal(rows.length,7);
  const text=rows.map(b=>b.text).join('\n');
  assert.match(text,/澜洲乐舞.*11.18日不停演/);assert.match(text,/星光舞台.*星光偶像派/);
  assert.doesNotMatch(text,/冰糖雪梨|国潮芙蓉韵|抓壮丁|音乐舞台|11.21-11.25/);
});

test('dotted, Chinese, ISO, cross-year and future ranges do not collapse into current events',()=>{
  assert.deepEqual(dateRanges('展期2026.10.16 - 2027.03.31')[0],{start:'2026-10-16',end:'2027-03-31',explicit_year:true,quote:'2026.10.16 - 2027.03.31'});
  for(const value of ['2026年1月28日至5月31日','2026-01-28至2026-05-31','2026.12.01-2027.01.01'])assert.equal(dateApplicability(value,visit_date).status,'outside');
  assert.equal(dateApplicability('12月20日至1月10日','2027-01-01',{reference:'2026-12-01'}).status,'applicable');
  assert.equal(dateApplicability('停演/备注：周三（11.18日不停演）',visit_date).status,'applicable');
  assert.equal(dateApplicability('停演/备注：周二/周三',visit_date).status,'outside');
  assert.equal(dateApplicability('周一闭馆，国家法定节假日除外','2026-11-16').status,'unknown');
  assert.equal(dateApplicability('日期待定','2026-02-30').status,'unknown');
  assert.equal(dateApplicability('活动时间：2026年11月13日、21日',visit_date).status,'outside');
  assert.equal(dateApplicability('活动时间：2026年11月13日、21日','2026-11-21').status,'applicable');
  assert.equal(dateApplicability('持续至2026年12月6日',visit_date,{reference:'2026-10-31'}).status,'applicable');
});

test('exhibition name, range and hall stay together and expired/overseas rows disappear',()=>{
  const blocks=selectOfficialBlocks(officialTextBlocks(fixture('museum-exhibitions.txt'),['activities'],visit_date));
  assert.equal(blocks.length,2);assert.match(blocks[0].text,/万水千山.*\n.*2027.03.31.*\n.*临展五厅/);
  assert.match(blocks[1].text,/永乐宫.*\n.*2026.12.06.*\n.*二、三、四厅/);
  assert.doesNotMatch(blocks.map(b=>b.text).join('\n'),/孔龙村|柏林/);
});

test('conditional images prioritize price-table alt text and do not run for complete text prices',()=>{
  const page=parseOfficialHtml(fixture('happy-ticket.html'),'https://cd.happyvalley.cn/ticket.aspx?t=75',['ticket'],visit_date);
  assert.match(page.images[0].label,/门票价格/);
  assert.ok(page.blocks.some(b=>/207/.test(b.text)));
  assert.doesNotMatch(page.content,/汉服青少年学生日场特惠票|长者夜场票/);
  assert.equal(needsOfficialImage(page.blocks,['ticket'],page.images),true);
  const blocks=officialTextBlocks(fixture('panda-ticket.txt'),['ticket'],visit_date);
  assert.equal(needsOfficialImage(blocks,['ticket'],page.images),false);
});

test('scoped exhibition rows retain place and date while discrete event dates are excluded',()=>{
  const scoped='四川博物院\n\n主题特展\n\n时间：2026年10月16日—2027年3月31日\n\n皮影戏体验活动\n\n时间：2026年11月13日、21日\n\n| 永乐宫的建筑艺术 | 持续至2026年12月6日 | 四川博物院一层临展二、三、四厅 |';
  const blocks=selectOfficialBlocks(officialTextBlocks(scoped,['activities'],visit_date,{reference:'2026-11-13'}));
  assert.equal(blocks.length,2);assert.ok(blocks.every(b=>b.date_check.status==='applicable'));
  assert.match(blocks.map(b=>b.text).join('\n'),/临展二、三、四厅/);
  assert.doesNotMatch(blocks.map(b=>b.text).join('\n'),/皮影戏/);
  assert.deepEqual(officialTopics('预约购票渠道、提前天数及实名要求'),['reservation']);
});

test('final answer preserves a price exception and cannot infer free shows or a permanent weekday override',()=>{
  const materials=[{source_kind:'official_document',complete_block:true,claim_id:'price',source_ids:['article-1'],ticket_facts:[{amount:168}],value:'下午场票168元；周六、周日（活动期间另含每周五），16:00入场。'},
    {source_kind:'official_document',complete_block:true,claim_id:'show',source_ids:['article-1'],value:'表演节目：澜洲乐舞；停演/备注：周三（11.18日不停演）'}];
  const result=enforceOfficialAnswerBounds('下午场168元，周六、周日使用。[article-1]\n\n澜洲乐舞，周三不停演。[article-1]\n\n演出属于包含在门票内的免费观看项目；时间表11月16日至25日有效。[article-1]',{question:'票价和演出',visit_date},{materials});
  assert.match(result.answer,/每周五/);assert.match(result.answer,/2026-11-18（周三）不停演/);
  assert.doesNotMatch(result.answer,/免费观看/);assert.match(result.answer,/时间表11月16日至25日有效/);
  assert.equal(result.checks.length,3);
  assert.equal(enforceOfficialAnswerBounds(result.answer,{question:'票价和演出',visit_date},{materials}).answer,result.answer);
  const image={...materials[0],value:'下午场票168元（错读节庆期间另含每周五）',limitations:['image_transcription_not_independently_verified']};
  const qualified=enforceOfficialAnswerBounds('168元，错读节庆期间另含每周五。[article-1]',{question:'票价'},{materials:[image]});
  assert.doesNotMatch(qualified.answer,/错读节庆/);assert.match(qualified.answer,/具体名称请对照官网原图/);assert.match(qualified.answer,/每周五/);
});

test('another city uses the same table and official column flow without hardcoded facts',async()=>{
  const place={name:'海港艺术馆',city:'青岛'},url='https://gallery.example.org/';
  const officialDirectory=[{...place,roots:[url],columns:[{url,label:'参观',topics:[]}]}];
  const calls=[];
  const articles=await researchPlace(place,'门票票价',env,{visit_date,officialDirectory,webFetch:async(u,opts)=>{
    if(u.endsWith('/search'))return Response.json({results:[]});
    const request=JSON.parse(opts.body);calls.push(request.url);
    assert.match(u,/\/fetch$/);
    return Response.json({title:place.name,content:request.url===url?'[票价信息]('+url+'prices)':'海港艺术馆\n\n门票种类 | 价格 | 条件\n成人票 | 42元 | 含常设展，不含特别展\n学生票 | 21元 | 凭有效学生证'});
  }});
  assert.deepEqual(calls,[url,url+'prices']);assert.match(articles[0].passage,/42元/);assert.match(articles[0].passage,/不含特别展/);
});

test('unknown website is not upgraded to official and unrelated multi-place facts stay out',async()=>{
  const articles=await researchPlace({name:'海港艺术馆',city:'青岛'},'门票票价',env,{webFetch:async()=>Response.json({results:[{
    url:'https://blog.example.org/guide',title:'海港艺术馆官网票价',content:'一、海港艺术馆\n门票42元。\n二、另一博物馆\n门票99元。',
  }]})});
  assert.equal(articles[0].publisher_verified,false);assert.doesNotMatch(articles[0].passage,/99元/);
});

test('direct reads reject private hosts, credentials, ports, redirects and excess bytes without leaking auth',async()=>{
  for(const url of ['https://127.0.0.1/x','https://[::1]/x','https://local.internal/x','https://u:p@museum.org/x','https://museum.org:8080/x'])assert.equal(publicHttpsUrl(url),null);
  const url='https://gallery.example.org/photo.png',allowedOrigins=['https://gallery.example.org'];
  await assert.rejects(readPublic(url,{allowedOrigins,webFetch:async(_,opts)=>{assert.equal(opts.headers.Authorization,undefined);assert.equal(opts.redirect,'manual');return new Response('',{status:302,headers:{location:'https://127.0.0.1/'}});}}),/PUBLIC_READ/);
  await assert.rejects(readPublic(url,{allowedOrigins,maxBytes:4,webFetch:async()=>new Response('12345')}),/BODY_TOO_LARGE/);
});

test('actual image bytes are passed once, cache keys include content, and failed OCR is not cached',async()=>{
  const image={url:'https://gallery.example.org/prices.jpg'},profile={name:'海港艺术馆',roots:['https://gallery.example.org/']};
  let calls=0,lastPayload;let suffix=1;
  const webFetch=async(url,opts)=>{
    if(url===image.url)return new Response(Uint8Array.of(255,216,255,suffix),{headers:{'content-type':'image/jpeg'}});
    calls++;lastPayload=JSON.parse(opts.body);
    return Response.json({choices:[{message:{content:JSON.stringify({rows:[{label:'成人票',price_cny:42,conditions:'16:00入场，周末适用',unit:'元/人',quote:'成人票42元，16:00入场，周末适用',unreadable:false}],notes:[],unreadable:[]})}}]});
  };
  const first=await readOfficialImage(image,profile,env,{webFetch});
  assert.match(lastPayload.messages[1].content[1].image_url.url,/^data:image\/jpeg;base64,/);
  assert.match(first.blocks[0].text,/16:00/);assert.equal(first.blocks[0].extraction,'vision_transcription');
  await readOfficialImage(image,profile,env,{webFetch});assert.equal(calls,1);
  suffix=2;await readOfficialImage(image,profile,env,{webFetch});assert.equal(calls,2);
  suffix=3;let failures=0;
  const broken=async(u,o)=>u===image.url?webFetch(u,o):(failures++,new Response('',{status:503}));
  await assert.rejects(readOfficialImage(image,profile,env,{webFetch:broken}));
  await assert.rejects(readOfficialImage(image,profile,env,{webFetch:broken}));assert.equal(failures,2);
  suffix=2;
  await readOfficialImage(image,profile,{...env,DEEPSEEK_REASONING_EFFORT:'high'},{webFetch});
  assert.equal(calls,3);assert.equal(lastPayload.reasoning_effort,'high');assert.equal(lastPayload.thinking.type,'enabled');
  await readOfficialImage(image,profile,{...env,DEEPSEEK_REASONING_EFFORT:'high'},{webFetch});assert.equal(calls,3);
});

test('image failure retains actual group rates without pretending they are adult retail; cancel propagates',async()=>{
  const events=[];
  const result=await readOfficialEvidence(happy,'门票票价',env,{visit_date,onOfficialEvent:event=>events.push(event),webFetch:async(url)=>{
    if(url.includes('ticket.aspx'))return new Response(fixture('happy-ticket.html'),{headers:{'content-type':'text/html'}});
    return new Response('',{status:503});
  }});
  assert.match(result.articles[0].passage,/207/);assert.match(result.articles[0].passage,/成人团/);assert.equal(result.covered.includes('ticket'),false);
  assert.ok(events.some(e=>e.phase==='vision'));
  const controller=new AbortController();controller.abort();
  await assert.rejects(readOfficialEvidence(panda,'门票',env,{signal:controller.signal,webFetch:async()=>{controller.signal.throwIfAborted();}}),/abort/i);
});

test('official facts bypass suppliers but ordinary guides and restaurants keep domain routing',()=>{
  const configuredProviders=['meituan','flyai'];
  for(const question of ['门票票价是多少','需要预约吗','11月18日有什么展览','几点闭园']){
    const route=planSupplierRoute({intent:'place',place:museum,question},{configuredProviders});
    assert.equal(route.official_facts,true);assert.deepEqual(route.initial_providers,[]);assert.equal(route.secondary_provider,null);
  }
  assert.deepEqual(planSupplierRoute({question:'这个景点怎么玩',intent:'place'},{configuredProviders}).initial_providers,['flyai']);
  assert.deepEqual(planSupplierRoute({question:'需要订位吗',intent:'place',place:{typecode:'050100'}},{configuredProviders}).initial_providers,['meituan']);
});

test('shared answer pipeline actually feeds retained official rows into writer with no supplier call',async()=>{
  let supplierCalls=0,writerInput;
  const result=await answerEvidenceTask({place:panda,city:'成都',intent:'place',scope:'place',question:'门票票价及优惠票种',visit_date},env,{
    supplierProviders:['meituan','flyai'],supplierQuery:async()=>{supplierCalls++;throw Error('must not run');},
    baseEvidence:{place:panda,candidates:[],sources:[],errors:[]},
    webFetch:async()=>Response.json({title:'票务服务',content:fixture('panda-ticket.txt')}),
    modelFetch:async(_url,opts)=>{
      const req=JSON.parse(opts.body);writerInput=JSON.parse(req.messages.at(-1).content);
      const source=writerInput.evidence_groups[0].source_ids[0];
      return Response.json({choices:[{message:{content:JSON.stringify({answer:`官网成人票55元；学生票27元，限本科及以下在读学生，不含成人教育。[${source}]`,selected:[]})}}]});
    },answerReviewer:async answer=>({answer,trace:{model_calls:0}}),
  });
  assert.equal(supplierCalls,0);assert.match(JSON.stringify(writerInput.evidence_groups),/27元/);assert.match(result.answer,/55元/);
  assert.equal(result.routing.official_facts,true);assert.ok(result.phase_timings.some(p=>p.phase==='web_supplement'));
});
