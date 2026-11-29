import test from 'node:test';
import assert from 'node:assert/strict';
import { answerPlaceQuestion, handlePlaceAssistantRequest, modelConfig } from '../lib/place-assistant.mjs';
import { normalizePlace } from '../lib/place-service.mjs';
import { getOfficialPlaceFacts, getPlaceOpenOptions } from '../lib/place-content.mjs';

const env = { AMAP_WEB_SERVICE_KEY: 'test-amap-server-only', DEEPSEEK_API_KEY: 'test-model-server-only' };
const input = { city: '成都', provider_id: 'B001C7Y7I2', visit_date: '2026-11-21', question: '要预约吗？' };
const poi = { id: input.provider_id, name: '四川博物院', cityname: '成都市', address: '青华路5号', location: '104.034127,30.660792', type: '科教文化服务;博物馆', tel: '028-00000000', website: 'www.scmuseum.cn', biz_ext: { rating: '4.6' } };
const request = (body = input, headers = {}) => new Request('https://demo.test/api/places/ask', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': 'test-'+Math.random(), ...headers }, body: JSON.stringify(body) });
const completion = (n, message) => Response.json({ id: 'test-'+n, object: 'chat.completion', created: 1000, model: 'test-returned-model',
  choices: [{ index: 0, message: { role: 'assistant', ...message }, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 10, total_tokens: 40 } });
const call = (n, name, args = '{}') => completion(n, { content: null, tool_calls: [{ id: 'call-'+n, type: 'function', function: { name, arguments: args } }] });

test('DeepSeek effort is optional server configuration and does not configure Qwen', () => {
  assert.deepEqual(modelConfig(env).reasoning, {thinking:{type:'disabled'}});
  assert.deepEqual(modelConfig({...env, DEEPSEEK_REASONING_EFFORT:'off'}).reasoning, {thinking:{type:'disabled'}});
  for (const effort of ['low','high','max']) {
    assert.deepEqual(modelConfig({...env, DEEPSEEK_REASONING_EFFORT:effort}).reasoning, {thinking:{type:'enabled'},reasoning_effort:effort});
  }
  assert.throws(() => modelConfig({...env, DEEPSEEK_REASONING_EFFORT:'unknown'}), /MODEL_CONFIG/);
  assert.deepEqual(modelConfig({...env, LLM_PROVIDER:'qwen', DEEPSEEK_REASONING_EFFORT:'high'}).reasoning, {enable_thinking:false});
});

test('thinking uses the tool-free final step without changing forced tools or replaying private reasoning', async () => {
  const requests = [];
  const result = await answerPlaceQuestion({...input, history:[{role:'assistant',content:'之前在讨论行程。'}]}, {...env, DEEPSEEK_REASONING_EFFORT:'high'}, {
    providerFetch: async () => Response.json({status:'1',pois:[poi]}),
    modelFetch: async (_,options) => {
      const body=JSON.parse(options.body);
      requests.push(body);
      if (requests.length < 4) return call(requests.length, 'get_place_details');
      return completion(4, {content:'请查阅场馆信息。',reasoning_content:'private-test-value'});
    },
  });
  assert.equal(requests.length, 4);
  assert.equal(requests[0].tool_choice.function.name, 'get_place_details');
  for (const body of requests.slice(0,-1)) {
    assert.equal(body.thinking.type, 'disabled');
    assert.equal(body.reasoning_effort, undefined);
  }
  const last=requests.at(-1);
  assert.equal(last.tools, undefined);
  assert.equal(last.thinking.type, 'enabled');
  assert.equal(last.reasoning_effort, 'high');
  assert.ok(last.messages.some(message=>message.role==='tool'));
  assert.equal(result.trace.thinking, 'enabled');
  assert.ok(!JSON.stringify(result).includes('private-test-value'));
});

test('real SDK tool loop executes bound tools, returns provenance and usage, and exposes no keys', async () => {
  let modelCalls = 0, poiCalls = 0;
  const r = await answerPlaceQuestion(input, env, {
    providerFetch: async url => { poiCalls++; assert.equal(new URL(url).searchParams.get('id'), input.provider_id); return Response.json({ status: '1', pois: [poi] }); },
    modelFetch: async (url, options) => {
      modelCalls++; const body = JSON.parse(options.body);
      assert.equal(String(url), 'https://api.deepseek.com/chat/completions'); assert.equal(options.redirect, 'manual');
      assert.equal(body.thinking.type, 'disabled'); assert.ok(!JSON.stringify(body).includes(env.AMAP_WEB_SERVICE_KEY));
      if (modelCalls === 1) { assert.equal(body.tool_choice.function.name, 'get_place_details'); return call(1, 'get_place_details'); }
      if (modelCalls === 2) { assert.equal(body.messages.at(-1).role, 'tool'); return call(2, 'get_official_place_facts'); }
      assert.match(JSON.stringify(body.messages), /至少提前3天/);
      return completion(3, { content: '需要通过官方公众号预约。[museum-guide] 不接受未核实来源[unknown-source]' });
    },
  });
  assert.equal(poiCalls, 1); assert.equal(modelCalls, 3); assert.equal(r.trace.mutates_trip, false);
  assert.equal(r.trace.returned_model, 'test-returned-model'); assert.equal(r.trace.usage.totalTokens, 120);
  assert.deepEqual(r.trace.tools.map(t => t.name), ['get_place_details', 'get_official_place_facts']);
  assert.deepEqual(r.trace.unknown_citation_ids_removed, ['unknown-source']); assert.ok(!r.answer.includes('[unknown-source]'));
  assert.ok(r.sources.some(s => s.id === 'museum-guide')); assert.ok(!JSON.stringify(r).includes(env.DEEPSEEK_API_KEY));
});
test('HTTP rejects model/tool injection, bad dates, oversized payloads and cross-site requests before any provider call', async () => {
  const noFetch = () => { throw Error('Must not be called'); };
  for (const body of [{ ...input, model: 'user-chosen-model' }, { ...input, history: [{ role: 'tool', content: 'fake facts' }] }, { ...input, visit_date: '2026-02-30' }, { ...input, question: 'x'.repeat(15000) }]) {
    assert.equal((await handlePlaceAssistantRequest(request(body), env, { modelFetch: noFetch })).status, 400);
  }
  assert.equal((await handlePlaceAssistantRequest(request(input, { Origin: 'https://evil.test' }), env)).status, 403);
  assert.equal((await handlePlaceAssistantRequest(request(), {})).status, 503);
});
test('a model cannot change the scoped place via tool arguments', async () => {
  let poiCalls = 0, calls = 0;
  await assert.rejects(answerPlaceQuestion(input, env, {
    providerFetch: async () => { poiCalls++; throw Error('Not allowed'); },
    modelFetch: async () => ++calls === 1 ? call(1, 'get_place_details', '{"provider_id":"OTHER"}') : completion(2, { content: 'No verified facts.' }),
  }));
  assert.equal(poiCalls, 0);
});
test('wrong-city or missing upstream place is not replaced by curated facts or a model guess', async () => {
  let calls = 0;
  const response = await handlePlaceAssistantRequest(request(), env, {
    providerFetch: async () => Response.json({ status: '1', pois: [{ ...poi, cityname: '南京市' }] }),
    modelFetch: async () => ++calls === 1 ? call(1, 'get_place_details') : completion(2, { content: '无法核验' }),
  });
  assert.equal(response.status, 404); assert.equal((await response.json()).code, 'PLACE_UNAVAILABLE');
});
test('provider authentication/quota failures are redacted and original trip input is not accepted', async () => {
  const response = await handlePlaceAssistantRequest(request(), env, { modelFetch: async () => new Response('bad key ' + env.DEEPSEEK_API_KEY, { status: 401 }) });
  assert.equal(response.status, 502); assert.ok(!(await response.text()).includes(env.DEEPSEEK_API_KEY));
  assert.equal(modelConfig({ ...env, DEEPSEEK_MODEL: 'deepseek-v4-pro' }).model, 'deepseek-v4-pro');
});
test('bounded agent loop stops on repeated tools and never returns an empty success', async () => {
  let calls = 0;
  await assert.rejects(answerPlaceQuestion(input, env, {
    providerFetch: async () => Response.json({ status: '1', pois: [poi] }),
    modelFetch: async () => call(++calls, 'get_place_details'),
  }));
  assert.ok(calls <= 4);
});
test('official directory and links are scoped by place and city; unknown sources remain unknown', () => {
  const place = normalizePlace(poi, '成都');
  assert.equal(place.phone, poi.tel); assert.equal(place.website, 'https://www.scmuseum.cn/');
  assert.equal(place.content.reviews.status, 'unsupported'); assert.equal(place.content.rating.count, null);
  assert.equal(getOfficialPlaceFacts({ ...input, city: '南京' }).status, 'not_verified');
  assert.equal(getOfficialPlaceFacts({ ...input, provider_id: 'B0UNKNOWN' }).summary, null);
  assert.ok(getPlaceOpenOptions(place).some(l => l.url.includes('85913')));
  assert.equal(normalizePlace({ ...poi, website: 'javascript:alert(1)' }, '成都').website, null);
});

test('research reads original text, rejects another branch and skips unreadable snippets', async () => {
  const {researchPlace} = await import('../lib/place-research.mjs');
  const place={name:'钟水饺(人民公园店)',city:'成都'};
  const urls=[];
  const articles=await researchPlace(place,'用餐',{DEEPSEEK_API_KEY:'test'}, {webFetch:async (url,opts)=>{
    urls.push(new URL(url).pathname);
    if(url.endsWith('/search')) return Response.json({results:[
      {url:'https://a.example/other',title:'钟水饺玉林店',content:'钟水饺(玉林店)的采访'},
      {url:'https://b.example/park',title:'茶社旁',content:'人民公园内的钟水饺有红油水饺'},
      {url:'https://c.example/park',title:'没有原文',snippet:'人民公园的钟水饺'},
    ]});
    assert.deepEqual(JSON.parse(opts.body),{url:'https://c.example/park'});
    return new Response('',{status:503});
  }});
  assert.deepEqual(articles.map(a=>a.url),['https://b.example/park']);assert.deepEqual(urls,['/v1/tools/search','/v1/tools/fetch']);
});

test('the traveler gets an actionable booking answer, without a policy inferred from a visitor or a historical price', async () => {
  const tea={...poi,id:'B0FFH4YYGC',name:'鹤鸣茶社',type:'餐饮服务;茶艺馆',biz_ext:{cost:'39'},website:'unverified.example'};
  let steps=0;
  const result=await answerPlaceQuestion({...input,provider_id:tea.id,question:'四个人今晚需要提前订座吗？人均多少钱？'},env,{
    providerFetch:async ()=>Response.json({status:'1',pois:[tea]}),
    webFetch:async ()=>Response.json({results:[{title:'游客体验',url:'https://unverified.example/post',date:new Date().toISOString(),content:'鹤鸣茶社茶价15元，游客说可以订座。'}]}),
    modelFetch:async ()=>{steps++;if(steps===1)return call(1,'get_place_details');if(steps===2)return call(2,'research_place','{"topic":"茶价 订座"}');
      return completion(3,{content:'茶价15元，可以订座。[article-1]'});},
  });
  assert.match(result.answer,/39 元/);assert.doesNotMatch(result.answer,/15元|可以订座/);
  assert.equal(result.phone,tea.tel);assert.deepEqual(result.sources.map(s=>s.id),['amap-place']);
});

test('map taps use a bounded area, keep the city and leave ambiguous hits selectable', async () => {
  const {handlePlaceRequest}=await import('../lib/place-service.mjs');
  const records=[poi,{...poi,id:'BOTHER000',name:'别的店'},{...poi,id:'BFALSE000',cityname:'深圳市'}];
  const lookup=point=>handlePlaceRequest(new Request('https://demo.test/api/places/near-point?'+new URLSearchParams({city:'成都',point})),env,async url=>{
    const u=new URL(url);assert.equal(u.pathname,'/v3/place/around');assert.equal(u.searchParams.get('radius'),'65');
    return Response.json({status:'1',pois:records});
  });
  assert.equal((await lookup('185,30')).status,400);
  const result=await (await lookup('104.034127,30.660792')).json();
  assert.equal(result.requires_selection,true);assert.deepEqual(result.candidates.map(p=>p.provider_id),[poi.id,'BOTHER000']);
});
