import {answerEvidenceTask, hasSupplierResearch} from './assistant-research.mjs';
import {modelConfig} from './assistant-model.mjs';
import {amapFetch} from './amap-fetch.mjs';
import { createAgent, createMiddleware, tool } from 'langchain';
import { chatMessages, TravelChatModel } from './langchain-chat.mjs';
import { readModelResponse } from './model-stream.mjs';
import { z } from 'zod';
import {evidenceFreshness} from './assistant-evidence-cache.mjs';
import { get_place_details, placeFromReceipt } from './place-service.mjs';
import { getOfficialPlaceFacts, getPlaceOpenOptions, amapPlaceUrl } from './place-content.mjs';

import { nearbyPlaces, researchPlace, researchInstructions } from './place-research.mjs';

const limits = new Map();
const responseHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const articleMetadata = a => ({id:a.id,label:a.label,provider:a.provider,url:a.url,published_at:a.published_at,checked_at:a.checked_at});
const fail = (status, code, message) => Response.json({ ok: false, code, message }, { status, headers: responseHeaders });
export const assistantInput = z.object({
  city: z.string().trim().min(1).max(30).regex(/^[^<>\u0000-\u001f]+$/),
  provider_id: z.string().regex(/^[A-Z0-9]{5,32}$/i),
  visit_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s).nullable().optional(),
  question: z.string().trim().min(1).max(1000),
  history: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(2500) }).strict()).max(6).optional(),
}).strict();

export { modelConfig } from './assistant-model.mjs';


// One logical, read-only place assistant. E03 adds delegation and trip proposals.
// Browser input cannot select models, change tools, supply tool results or write a trip.
export async function answerPlaceQuestion(input, env, options = {}) {
  const {providerFetch=amapFetch,modelFetch=fetch,webFetch=fetch,signal,report=()=>{}}=options;
  const verified=placeFromReceipt(options.placeReceipt,input.city,input.provider_id,evidenceFreshness(input));
  if(hasSupplierResearch(env,options))return answerEvidenceTask({place:verified,question:input.question,city:input.city,visit_date:input.visit_date,scope:'place',intent:'place',entity:{provider_id:input.provider_id},topics:input.topics||[],preferences:input.preferences||[],history:input.history||[]},env,{...options,providerFetch,modelFetch,webFetch,signal,report});
  const config = modelConfig(env);
  if (!config.apiKey) throw Error('MODEL_UNCONFIGURED');
  const start = Date.now(), trace = [], consulted = new Map();
  let recommendations = [], nearbyRequest, searchRequest, articles = [];
  const nearbyCache=new Map(), searchCache=new Map();
  const roundTrip = /往返|回来|回到|来回|返回|回程/.test(input.question);
  let place = null, detailPromise, toolCount = 0, detailFailure = null;
  const ensurePlace = async () => {
    detailPromise ??= verified?{ok:true,place:verified}:get_place_details(input, env, providerFetch);
    const result = await detailPromise;
    if (!result.ok) { detailFailure = result; throw Error('PLACE_UNAVAILABLE'); }
    place = result.place;
    if (!consulted.has('amap-place')) report('已查地点详情');
    consulted.set('amap-place', { id: 'amap-place', label: '高德地图 · 地点资料', url: amapPlaceUrl(place.provider_id), checked_at: place.source.fetched_at, provider: '高德地图' });
    return place;
  };
  const execute = (name, fn) => async () => {
    if (++toolCount > 6) return { ok: false, code: 'TOOL_BUDGET', message: '工具预算已用完，请根据已有证据回答' };
    signal?.throwIfAborted();
    const at = Date.now(), entry = { name, status: 'started', milliseconds: 0 };
    trace.push(entry);
    try { const result = await fn(); entry.status = result?.ok === false ? 'unavailable' : 'ok'; return result; }
    catch { entry.status = 'unavailable'; return { ok: false, message: '地点资料未能核对；不能补造答案' }; }
    finally { entry.milliseconds = Date.now() - at; }
  };
  const toolDefinitions = {
    get_place_details: {
      description: '读取当前选中地点的真实高德地址、电话、评分、开放时间和参考人均。当前地点由服务端绑定，不接受更换地点。',
      schema: z.object({}).strict(), execute: execute('get_place_details', async () => {
        const p = await ensurePlace();
        return { name: p.name, city: p.city, provider_id: p.provider_id, address: p.address, phone: p.phone, category: p.category,
          tags:p.tags,parent_id:p.parent_id,children:p.children,rating: p.content.rating, opening_hours: p.opening_hours, average_spend: p.average_spend, average_spend_unit: /餐饮|餐厅|火锅/.test(p.category || '') ? '元/人，仅参考消费，不是门票或实付' : '参考消费，业务与单位需原站确认，不是门票或实付',
          ticket_price: p.ticket_price, source_id: 'amap-place', missing_fields: p.missing_fields };
      }),
    },
    get_official_place_facts: {
      description: '查当前地点经核验的官方简介、预约、入场和导览规则及缺项。回答预约、政策、导览、门票或停留问题必须查此工具；未知如实说明。',
      schema: z.object({}).strict(), execute: execute('get_official_place_facts', async () => {
        await ensurePlace();
        const facts = getOfficialPlaceFacts(input);
        facts.sources.forEach(s => consulted.set(s.id, s));
        if(facts.sources.length) report('已查阅地点资料');
        return facts;
      }),
    },
    research_place: {
      description: '搜索当前城市和门店的网页原文，查特色、预约、当期政策和菜单。只传要核实的主题，不传电话、用户身份等。一次检索多篇。',
      schema: z.object({ topic: z.string().trim().min(1).max(65) }).strict(),
      execute: async ({ topic }) => execute('research_place', async () => {
        const current = await ensurePlace();
        if(!searchCache.has(topic)) searchCache.set(topic,researchPlace(current, topic, env, { webFetch, signal, report,visit_date:input.visit_date }));
        searchRequest=searchCache.get(topic);
        articles = await searchRequest;
        articles.forEach(a => consulted.set(a.id, articleMetadata(a)));
        return articles.map(a => ({ source_id: a.id, title: a.label, site: a.provider, published_at: a.published_at, passage: a.passage }));
      })(),
    },
    find_nearby: {
      description: '从当前地点搜索可步行前往的真实地点并查路线。兴趣类型为游览、文化或餐饮；关键词只用于明确的类别或店名。用户要求回来时查询返程。',
      schema: z.object({ kind: z.enum(['visit','culture','food']), keyword:z.string().max(30).optional(), round_trip:z.boolean() }).strict(),
      execute: async ({kind, keyword, round_trip}) => execute('find_nearby', async () => {
        const current = await ensurePlace();
        const key=JSON.stringify([current.provider_id,kind,keyword,roundTrip||round_trip]);
        if(!nearbyCache.has(key)) nearbyCache.set(key,nearbyPlaces(current, kind, keyword, roundTrip || round_trip, env, { providerFetch, signal, report }));
        nearbyRequest=nearbyCache.get(key);
        recommendations = await nearbyRequest;
        for (const p of recommendations) consulted.set(p.source_id,{id:p.source_id,label:p.name,provider:'高德地图',url:p.url});
        return recommendations;
      })(),
    },
    get_place_open_options: {
      description: '取得当前地点已核验的平台具体页面、官方入口和高德App/网页后备。不能预订，不能改变行程，不能保证免登录。',
      schema: z.object({}).strict(), execute: execute('get_place_open_options', async () => ({ links: getPlaceOpenOptions(await ensurePlace()) })),
    },
  };
  const question = input.question.replace(/[？?。！! ]+$/g,'');
  const feature = /^(有什么特色|这里有什么特色|为什么值得去)$/.test(question);
  const nearby = /附近|周边|往返/.test(question) && !/酒店价格|预订/.test(question);
  const bookingQuestion = /订位|订座|订桌|预约|预[订定]|要排队/.test(question) && !/已预[订定]|预[订定]了/.test(question);
  const thinkingEnabled = config.reasoning.thinking?.type === 'enabled';
  const tools = Object.entries(toolDefinitions).map(([name, { execute, schema, description }]) =>
    tool(execute, { name, schema, description }));
  let calls = 0, returnedModel = null, lastReasoning = config.reasoning;
  const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
  const model = new TravelChatModel(async (messages, settings) => {
    if (++calls > 4) throw Error('MODEL_INVALID_OUTPUT');
    const active = settings.tools || [];
    lastReasoning = thinkingEnabled && active.length ? { thinking: { type: 'disabled' } } : config.reasoning;
    const response = await modelFetch(config.baseURL + '/chat/completions', {
      method: 'POST', redirect: 'manual', signal: settings.signal || signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.apiKey },
      body: JSON.stringify({ model: config.model, messages, ...lastReasoning,
        ...(active.length ? { tools: active, parallel_tool_calls: false } : {}),
        ...(settings.tool_choice ? { tool_choice: settings.tool_choice } : {}) }),
    });
    if (!response.ok) throw Error('MODEL_HTTP_' + response.status);
    const body = await readModelResponse(response, { signal });
    const choice = body.choices?.[0];
    if (!choice?.message || choice.finish_reason === 'length') throw Error('MODEL_INVALID_OUTPUT');
    // Reasoning from a provider is never part of public history or a subsequent place query.
    delete choice.message.reasoning_content;
    if (choice.message.tool_calls?.some(c => !active.some(t => t.function.name === c.function?.name)))
      throw Error('MODEL_INVALID_TOOL');
    returnedModel = body.model || null;
    usage.inputTokens += body.usage?.prompt_tokens || 0;
    usage.outputTokens += body.usage?.completion_tokens || 0;
    usage.totalTokens += body.usage?.total_tokens ?? ((body.usage?.prompt_tokens || 0) + (body.usage?.completion_tokens || 0));
    return body;
  });
  function selectTool() {
    if (!calls) return 'get_place_details';
    if (calls !== 1 || !place) return null;
    if (nearby) return 'find_nearby';
    if (/写一句地点简介|这里适合看什么/.test(question)) return 'research_place';
    if (feature && place.content?.summary) return 'get_official_place_facts';
    if (bookingQuestion && !place.content?.facts?.some(f => /预约|订位/.test(f.topic))) return 'research_place';
    return null;
  }
  const scope = createMiddleware({
    name: 'place_scope',
    wrapModelCall(request, handler) {
      if (detailFailure) throw Object.assign(Error('PLACE_UNAVAILABLE'), { detailFailure });
      if (calls >= 4) throw Error('MODEL_INVALID_OUTPUT');
      if (calls === 3) return handler({ ...request, tools: [], toolChoice: thinkingEnabled ? undefined : 'none' });
      const name = selectTool();
      if (!name) return handler(request);
      return handler({ ...request, tools: calls ? request.tools : tools.filter(t => t.name === name),
        toolChoice: { type: 'function', function: { name } } });
    },
  });
  const systemPrompt = researchInstructions + '\n城市：' + input.city + '。访问日期：' + (input.visit_date || '未指定') +
    '。今天（中国时区）：' + new Intl.DateTimeFormat('sv-SE', {timeZone:'Asia/Shanghai'}).format(new Date());
  const agent = createAgent({ model, tools, middleware: [scope], systemPrompt });
  const history = (input.history || []).map(m => ({ role: m.role, content: m.content }));
  if(input.preferences?.length)history.unshift({role:'user',content:'我已保存的旅行要求与偏好（本次优先） '+JSON.stringify(input.preferences.map(({text,scope})=>({text,scope:scope?.type})))});
  const result = await agent.invoke({ messages: chatMessages([...history, { role:'user', content:input.question }]) },
    { signal, recursionLimit: 16, maxConcurrency: 1 }).catch(error => {
      if (detailFailure) throw Object.assign(Error('PLACE_UNAVAILABLE'), { detailFailure });
      throw error;
    });
  if (!place) throw Object.assign(Error('PLACE_UNAVAILABLE'), { detailFailure });
  let answer = result.messages.at(-1)?.text?.trim();
  if (!answer) throw Error('MODEL_INVALID_OUTPUT');
  const content = place.content;
  let callPlace = false;
  if (/^(营业到几点|营业时间|几点关门|几点开门|什么时候关门)$/.test(question) && place.opening_hours) {
    answer = place.name+'登记的营业时间是 '+place.opening_hours+'。[amap-place]';
  }
  const food = /餐饮|茶馆|茶艺馆|餐厅|火锅/.test(place.category || '');
  const merchantSite = getPlaceOpenOptions(place).find(link => link.kind==='official');
  const officialDomain = merchantSite && new URL(merchantSite.url).hostname.replace(/^www[.]/,'');
  const recentMerchantEvidence = criterion => articles.some(a => {
    const age = Date.now()-Date.parse(a.published_at);
    const host = new URL(a.url).hostname.replace(/^www[.]/,'');
    return officialDomain && host === officialDomain && age >= 0 && age < 90*86400000 &&
      criterion.test(a.passage) && answer.includes('['+a.id+']');
  });
  const priceQuestion = /价格范围|价位|茶价|人均|预算|多少钱|怎么收费|什么价格/.test(question);
  const askNearby = !!nearbyRequest || nearby;
  const basicPrice = food && !askNearby && !recentMerchantEvidence(/菜单|价目|每[杯份位]/) && priceQuestion && place.average_spend != null;
  if (basicPrice) {
    answer = '做预算可以按人均约 '+place.average_spend+' 元估算。[amap-place] 具体点单价格以店内菜单为准。';
  }
  if (food && !askNearby && !recentMerchantEvidence(/预[约订]|订位|订座/) && !content.facts.some(f => /预约|订位/.test(f.topic)) && bookingQuestion) {
    const price = basicPrice ? answer + ' ' : '';
    answer = place.phone ? '店家是否接受提前订位，还没有查到确切说明。如果这次一定要有座，出发前可以打给门店确认人数和到店时间。[amap-place]' : '还没有查到这家店的订位规则。时间紧的话，可以先留一个附近的备选。';
    answer = price + answer;
    callPlace = !!place.phone;
  }
  const hasReturn = roundTrip || recommendations.some(p => p.back);
  if (nearbyRequest && hasReturn && recommendations.length) {
    const minutes = question.match(/(\d{1,3})\s*分钟/)?.[1];
    const budget = /半个?小时/.test(question) ? 30 : minutes ? Number(minutes) : null;
    const ordered = recommendations.filter(p => p.outward && p.back).sort((a,b) => (a.outward.minutes+a.back.minutes)-(b.outward.minutes+b.back.minutes));
    const best = ordered.find(p => budget===null || p.outward.minutes+p.back.minutes<budget);
    if (best) {
      const total = best.outward.minutes+best.back.minutes;
      const visit = /游船|码头|人工湖/.test(best.name) ? '在湖边走走、看看游船' : /园|花|林/.test(best.name) ? '散步看看园景' : /遗址|纪念/.test(best.name) ? '看看当地的历史遗迹' : '就近逛一站';
      answer = '可以选'+best.name+'，'+visit+'。从'+place.name+'步行过去约 '+best.outward.minutes+' 分钟，回来约 '+best.back.minutes+' 分钟。['+best.source_id+']';
      if (budget!==null) answer += ' 这样约有 '+(budget-total)+' 分钟可用，包含停留和路上的余量。';
      recommendations=[best,...recommendations.filter(p=>p!==best && (!budget || (p.outward && p.back && p.outward.minutes+p.back.minutes<budget)))];
    } else {
      answer = ordered.length ? '查到的步行往返时间都占满了这段空档，建议留在'+place.name+'附近。' : '找到了附近的地点，但还缺完整的返程步行时间。若必须准时回来，先留在'+place.name+'附近更稳妥。';
      recommendations = budget ? [] : recommendations;
    }
  }
  if (askNearby && !recommendations.length && !(nearbyRequest && hasReturn && /空档|返程/.test(answer))) {
    answer = '这次没有找到能在地图上定位的合适去处。可以换一个方向找，例如附近的餐馆或公园。';
  }
  answer = answer.replace(/\[(?:citation|source|bracket)[:：]\s*([^\]]+)\]/gi, (_,id) => consulted.has(id) ? '['+id+']' : '');
  const unknownCitations = [];
  answer = answer.replace(/\[([a-z][a-z0-9-]+)\]/g, (token, id) => {
    if (consulted.has(id)) return token;
    unknownCitations.push(id); return '';
  });
  return { ok: true, answer, place: { provider_id: place.provider_id, name: place.name, city: place.city }, visit_date: input.visit_date || null,
    sources: [...consulted.values()].filter(s => answer.includes('['+s.id+']')), recommendations, articles: articles.map(articleMetadata), phone: callPlace ? place.phone : null, links: getPlaceOpenOptions(place),
    trace: { role: 'place_assistant', provider: config.provider, requested_model: config.model, returned_model: returnedModel,
      thinking: lastReasoning.thinking?.type || 'disabled', ...(lastReasoning.reasoning_effort ? {reasoning_effort:lastReasoning.reasoning_effort} : {}),
      tools: trace, unknown_citation_ids_removed: unknownCitations, model_calls: calls, usage, milliseconds: Date.now() - start, mutates_trip: false },
  };
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error('INVALID_INPUT');
  const chunks = []; let size = 0;
  try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.byteLength; if (size > 12000) { await reader.cancel(); throw Error('BODY_TOO_LARGE'); } chunks.push(value); } }
  finally { reader.releaseLock(); }
  const buffer = new Uint8Array(size); let at = 0;
  for (const c of chunks) { buffer.set(c, at); at += c.length; }
  return JSON.parse(new TextDecoder().decode(buffer));
}
export async function handlePlaceAssistantRequest(request, env, dependencies = {}) {
  const url = new URL(request.url);
  if (url.pathname !== '/api/places/ask') return null;
  if (request.method !== 'POST') return fail(405, 'METHOD_NOT_ALLOWED', '地点问答需要POST请求');
  if (request.headers.get('Sec-Fetch-Site') === 'cross-site' || request.headers.get('Origin') && request.headers.get('Origin') !== url.origin) return fail(403, 'CROSS_SITE_REQUEST', '请从旅行助手发起问答');
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return fail(415, 'INVALID_CONTENT_TYPE', '请使用JSON提交问题');
  let input;
  try { input = assistantInput.parse(await readBody(request)); } catch { return fail(400, 'INVALID_INPUT', '请指定城市、所选地点、有效日期和1000字以内的问题'); }
  let config;
  try { config = modelConfig(env); } catch { return fail(503, 'MODEL_CONFIG', '模型服务端配置需要检查'); }
  if (!config.apiKey) return fail(503, 'MODEL_UNCONFIGURED', '地点问答模型尚未配置；地点资料和已保存行程仍可使用');
  const ip = request.headers.get('CF-Connecting-IP') || 'local', now = Date.now(), bucket = limits.get(ip);
  if (!bucket || now - bucket.start > 60000) { if (limits.size >= 2000) limits.delete(limits.keys().next().value); limits.set(ip, { start: now, count: 1 }); }
  else if (++bucket.count > 8) return fail(429, 'ASSISTANT_RATE_LIMIT', '问题较密集，请稍后再试；原计划保持不变');
  dependencies={...dependencies,placeReceipt:request.headers.get("X-Place-Receipt")};
  const cancel = new AbortController();
  const signal = AbortSignal.any([request.signal, cancel.signal, AbortSignal.timeout(hasSupplierResearch(env,dependencies)?180000:55000)]);
  if (request.headers.get('Accept')?.includes('application/x-ndjson')) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        const send = event => { if (!cancel.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event)+'\n')); };
        const report = label => send({ type:'progress', label });
        void answerPlaceQuestion(input, env, { ...dependencies, signal, report })
          .then(result => send({ type:'result', result }))
          .catch(() => send({ type:'error', message:'这次查询未完成，可以重试。' }))
          .finally(() => { if (!cancel.signal.aborted) controller.close(); });
      },
      cancel() { cancel.abort(); },
    });
    return new Response(stream, {headers:{...responseHeaders,'Content-Type':'application/x-ndjson; charset=utf-8'}});
  }
  try {
    const result = await answerPlaceQuestion(input, env, { ...dependencies, signal });
    return Response.json(result, { headers: responseHeaders });
  } catch (error) {
    if (error.detailFailure) return fail(error.detailFailure.http_status || 502, 'PLACE_UNAVAILABLE', error.detailFailure.message || '地点未能核对，请重试');
    return fail(error.statusCode === 429 ? 429 : 502, 'ASSISTANT_UNAVAILABLE', '模型或工具暂时不可用、额度不足或回答不完整，请重试；原计划保持不变');
  }
}
