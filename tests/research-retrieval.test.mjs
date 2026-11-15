import test from 'node:test';
import assert from 'node:assert/strict';
import {researchPlace} from '../lib/place-research.mjs';
import {focusedPlaceExcerpt} from '../lib/research-excerpts.mjs';
const env={DEEPSEEK_API_KEY:'synthetic'};

test('multi-venue headings and flattened tables cannot donate another museum policy',()=>{
 const raw='热门场馆汇总\n景区 | 预约时间 | 门票\n四川科技馆 | 每天17:00放未来3天 | 免费 成都博物馆 | 提前14天 | 免费需预约 四川博物院 | 提前7天 | 免费\n二、四川科技馆\n每日17:00开放未来3天名额。\n三、成都博物馆\n普通门票免费需预约。\n四、四川博物院\n特展50元。';
 const selected=focusedPlaceExcerpt(raw,'成都博物馆');assert.match(selected,/提前14天/);assert.match(selected,/普通门票免费/);assert.doesNotMatch(selected,/17:00|未来3天|50元|四川博物院|四川科技馆/);
});

test('retrieval preserves table/section boundaries and keeps only the requested museum',async()=>{
 const content='一、四川科技馆\n每天17:00开放未来3天预约。\n二、成都博物馆\n门票免费，需预约。\n三、四川博物院\n讲解费50元。';
 const r=await researchPlace({name:'成都博物馆',city:'成都'},'门票',env,{webFetch:async()=>Response.json({results:[{title:'成都场馆汇总',url:'https://example.com/list',content}]})});
 assert.match(r[0].passage,/成都博物馆/);assert.doesNotMatch(r[0].passage,/17:00|50元/);
});

test('same-host rules and notices survive while identical URLs deduplicate',async()=>{
  const pages=[{title:'参观指南',url:'https://museum.example/guide',content:'测试博物馆 预约指南：凭预约记录入馆。'},
    {title:'临时公告',url:'https://museum.example/notice',content:'测试博物馆 临时公告：周五停止入场。'},
    {title:'同一公告',url:'https://museum.example/notice#body',content:'测试博物馆 临时公告：周五停止入场。'}];
  const r=await researchPlace({name:'测试博物馆',city:'成都'},'预约',env,{webFetch:async()=>Response.json({results:pages})});
  assert.equal(r.length,2);assert.ok(r.every(a=>a.retrieval_kind==='read_content'&&a.verification_status==='unverified'));
});

test('rule separated from identity overview is retained without using a search snippet',async()=>{
  const content='测试博物馆介绍。'+'建筑介绍。'.repeat(400)+'\n测试博物馆预约：周二至周日预约入馆；团体需单独申请。';
  const r=await researchPlace({name:'测试博物馆',city:'成都'},'预约',env,{webFetch:async()=>Response.json({results:[{title:'完整指南',url:'https://museum.example/guide',content}]})});
  assert.match(r[0].passage,/测试博物馆/);assert.match(r[0].passage,/团体需单独申请/);
});

test('unverified multi-place article cannot lend a distant rule to an unbranched restaurant',async()=>{
  const content='子非餐厅店面介绍。'+'装潢。'.repeat(400)+'另一餐厅必须提前三天订位并交定金。';
  const r=await researchPlace({name:'子非餐厅',city:'成都'},'订位',env,{webFetch:async()=>Response.json({results:[{title:'成都餐厅合集',url:'https://food.example/list',content}]})});
  assert.equal(r.length,1);assert.doesNotMatch(r[0].passage,/交定金/);
});

test('branch-specific content cannot borrow a distant different branch menu',async()=>{
  const content='测试餐厅(宽窄巷子店) 店面介绍。'+'装潢。'.repeat(400)+'测试餐厅(玉林店)的招牌菜是示例牛排。';
  const r=await researchPlace({name:'测试餐厅(宽窄巷子店)',city:'成都'},'招牌菜单',env,{webFetch:async()=>Response.json({results:[{title:'分店介绍',url:'https://food.example/stores',content}]})});
  assert.equal(r.length,1);assert.doesNotMatch(r[0].passage,/示例牛排/);
});

test('known official directory is read through existing Fetch even when Search fails',async()=>{
  const calls=[];
  const r=await researchPlace({name:'四川博物院',city:'成都',provider_id:'B001C7Y7I2'},'预约',env,{webFetch:async(url,opts)=>{
    calls.push({url,body:JSON.parse(opts.body)});
    if(url.endsWith('/search'))return new Response('',{status:503});
    return Response.json({content:'四川博物院参观指南。'+'建筑介绍。'.repeat(400)+'预约规则：按预约时段入馆。'});
  }});
  assert.ok(r.length>0);assert.equal(r[0].publisher_type,'official');assert.equal(r[0].verification_status,'unverified');
  assert.match(r[0].passage,/按预约时段入馆/);
  assert.ok(calls.every(c=>c.url.startsWith('https://api.deepseek.com/v1/tools/')));
  assert.ok(calls.some(c=>c.body.url==='https://www.scmuseum.cn/Visit/Guide'));
});
