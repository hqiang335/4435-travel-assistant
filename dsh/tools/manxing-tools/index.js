// 慢行结构化工具插件（迁移第①层）。
// 把现有 LangGraph 运行时的票务/攻略研究封装成 DSH 类型化工具：
// 语义以枚举参数传递（票种/含项），不再依赖自由文本子句。
import { defineTool } from '@deepseek-ai/dsh-tools';
import { pathToFileURL } from 'node:url';

const LIB = '/Users/q/.codex/worktrees/jchen-main-integration/prototype-v1';

async function travelResearch(exec, taskFields) {
  process.loadEnvFile(LIB + '/.env.local');
  const { createRuntime } = await import(pathToFileURL(LIB + '/lib/agent-runtime.mjs').href);
  const { answerEvidenceTask } = await import(pathToFileURL(LIB + '/lib/assistant-research.mjs').href);
  const env = process.env;
  const run = createRuntime(env, { signal: exec.signal });
  try {
    return await answerEvidenceTask(taskFields, env, { run });
  } finally {
    run.dispose();
  }
}

const common = (venue, city, date) => ({
  place: { name: venue, city },
  entity: { name: venue, city },
  city,
  visit_date: date || null,
  as_of_date: new Date().toISOString().slice(0, 10),
  kinds: ['visit'],
  history: [],
  preferences: [],
});

export function apply(ctx) {
  ctx.tools.register(defineTool({
    name: 'query_ticket_price',
    description: '查询景区票价与购票入口：返回分票种价格并标注类型（起价/公示价/选日价/库存），附可核对真实价格的购票入口链接。票种与含项用枚举参数传递，语义不会丢。',
    parameters: {
      venue: { type: 'string', required: true, description: '景区/场馆名称' },
      city: { type: 'string', required: true, description: '所在城市' },
      date: { type: 'string', description: '游玩日期 YYYY-MM-DD' },
      categories: { type: 'array', items: { type: 'string' }, description: '需要的票种：成人/学生/儿童/老人/家庭/普通席/贵宾席' },
      includes: { type: 'array', items: { type: 'string' }, description: '需要确认的含项：演出/联票/含船/夜游/特展/含交通' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      const question = [
        args.venue, args.date || '', '门票多少钱',
        (args.categories || []).length ? '票种：' + args.categories.join('、') : '',
        (args.includes || []).length ? '是否含' + args.includes.join('、') : '',
      ].filter(Boolean).join('，');
      const result = await travelResearch(exec, {
        ...common(args.venue, args.city, args.date),
        intent: 'place', scope: 'place',
        question,
        required_topics: ['ticket'],
        live_lookup: true,
      });
      const ls = result.live_status || {};
      return {
        venue: args.venue, city: args.city, date: args.date || null,
        status: ls.status || 'none',
        prices: (ls.price_observations || []).map(o => ({
          product: o.product,
          price_kinds: o.price_kinds || [],
          amounts: (o.prices || []).map(p => p.amount),
          conditions: o.conditions || null,
        })),
        missing: ls.missing || [],
        booking_entries: (ls.booking_entries || []).map(b => ({ label: b.label, url: b.url })),
        answer: result.answer || '',
      };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'query_guide',
    description: '查询景区游玩攻略：返回看点、路线顺序、真实项目/展馆名、开放信息与建议，附来源。主动搜索，不给通用模板。',
    parameters: {
      venue: { type: 'string', required: true, description: '景区/场馆名称' },
      city: { type: 'string', required: true, description: '所在城市' },
      date: { type: 'string', description: '游玩日期 YYYY-MM-DD' },
      preferences: { type: 'string', description: '游客偏好与限制：节奏/兴趣/体力（如带老人、半天、刺激项目）' },
      party_size: { type: 'integer', description: '同行人数' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      const question = [
        args.venue, args.date || '', '怎么玩 有哪些看点 游览路线',
        args.preferences || '',
        args.party_size ? args.party_size + '人' : '',
      ].filter(Boolean).join('，');
      const result = await travelResearch(exec, {
        ...common(args.venue, args.city, args.date),
        intent: 'place', scope: 'place',
        question,
        required_topics: ['itinerary', 'features', 'activities'],
        live_lookup: false,
      });
      return {
        venue: args.venue, city: args.city, date: args.date || null,
        answer: result.answer || '',
        sources: (result.sources || []).map(s => ({ label: s.label, url: s.url })),
        live_status: result.live_status?.status || 'none',
      };
    },
  }));

  // ④ 子代理混合：改程子代理的细粒度工具。
  // 改程的 planner→reviewer→修复循环由 preview_change 内部完成，主模型只拿到
  // 已通过校验的签名 proposal；找地点与读行程是改程前的独立步骤。

  ctx.tools.register(defineTool({
    name: 'read_trip',
    description: '读取并校验当前行程：返回城市、天数与出发时间、各天活动（ID、地点名、时长、天）。',
    parameters: {
      trip: { type: 'string', required: true, description: '当前行程 JSON 字符串' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, _exec) {
      const { isTrip } = await import(pathToFileURL(LIB + '/public/demo/trip.js').href);
      let trip;
      try { trip = JSON.parse(args.trip); } catch { return { ok: false, reason: 'trip 不是合法 JSON' }; }
      if (!isTrip(trip)) return { ok: false, reason: 'trip 校验失败' };
      return {
        ok: true, city: trip.city, version: trip.version,
        days: trip.days.map(d => ({ day: d.day, date: d.date, start: d.start, end: d.end })),
        activities: trip.activities.map(a => ({ id: a.id, place: a.place, day: a.day, duration: a.duration, name: trip.place_refs[a.place]?.name || null })),
      };
    },
  }));

  ctx.tools.register(defineTool({
    name: 'find_place',
    description: '按名称搜索真实地点（高德）：返回候选的地点 ID、名称、地址、类别、评分、人均、电话、营业时段。改程需要地点 ID 时先用它查。',
    parameters: {
      name: { type: 'string', required: true, description: '地点名称（含分店）' },
      city: { type: 'string', required: true, description: '所在城市' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      process.loadEnvFile(LIB + '/.env.local');
      const { resolve_places, get_place_details } = await import(pathToFileURL(LIB + '/lib/place-service.mjs').href);
      const env = process.env;
      try {
        const found = await resolve_places({ city: args.city, text: args.name }, env, fetch);
        const candidates = (found.candidates || []).slice(0, 5);
        const rows = await Promise.all(candidates.map(async c => {
          const d = await get_place_details({ city: args.city, provider_id: c.provider_id }, env, fetch);
          const p = d.ok ? d.place : null;
          return { provider_id: c.provider_id, name: c.name, address: c.address, category: c.category, rating: p?.rating ?? null, average_spend: p?.average_spend ?? null, phone: p?.phone ?? null, opening: p?.opening_today || p?.opening_week || null };
        }));
        return { ok: true, candidates: rows };
      } catch (error) {
        return { ok: false, reason: String(error?.message || error).slice(0, 160) };
      }
    },
  }));

  ctx.tools.register(defineTool({
    name: 'preview_change',
    description: '改程子代理：按旅客的改程请求生成带签名的行程预览。planner→reviewer→修复循环由本工具内部完成，返回预览时间表、变化说明与签名 proposal；旅客点"接受并更新行程"才保存，本工具不写正式行程。',
    parameters: {
      question: { type: 'string', required: true, description: '旅客的改程原话' },
      trip: { type: 'string', required: true, description: '当前行程 JSON 字符串（与产品内 trip 一致）' },
      day: { type: 'integer', description: '讨论的天，从 1 起' },
    },
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    },
    async execute(args, exec) {
      process.loadEnvFile(LIB + '/.env.local');
      const { answerTravelQuestion } = await import(pathToFileURL(LIB + '/lib/travel-assistant.mjs').href);
      const env = process.env;
      let trip;
      try { trip = JSON.parse(args.trip); } catch { return { ok: false, answer: 'trip 不是合法 JSON' }; }
      const day = Number.isInteger(args.day) && args.day >= 1 ? args.day : 1;
      const input = {
        trip, question: args.question, day,
        scope: { type: 'day', day },
        conversation_protocol: 0,
        memory: { revision: 0, items: [], history: [], summary: [] },
      };
      try {
        const result = await answerTravelQuestion(input, env, { signal: exec.signal });
        const proposal = (result.blocks || []).find(b => b.type === 'proposal')?.proposal || null;
        // 工具输出必须是可无损序列化的 JSON：proposal 的 before/after 里带有
        // undefined 字段（如 hotel_boundary、locked），直接返回会被运行时拒绝。
        return JSON.parse(JSON.stringify({
          ok: !!result.ok,
          answer: result.answer || '',
          proposal: proposal ? { id: proposal.id, operation: proposal.operation, day: proposal.day, summary: proposal.summary, comparison: proposal.comparison, expires_at: proposal.expires_at, payload: proposal } : null,
          sources: (result.sources || []).map(s => ({ label: s.label, url: s.url })),
        }));
      } catch (error) {
        return { ok: false, answer: '改程运行时错误：' + String(error?.message || error).slice(0, 200) };
      }
    },
  }));
}
