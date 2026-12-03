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

  // 全换第①块：改程工具封装。把生产流程整体包装成类型化工具——
  // 票价/攻略/改程预览/多日调整全部走与产品内一致的 answerTravelQuestion，
  // 预览（proposal）带签名回传，由产品内的 accept 端点校验并保存（确定性校验保留在应用侧）。
  ctx.tools.register(defineTool({
    name: 'consult_travel',
    description: '慢行完整旅行助手：处理票价、攻略、行程改程（预览）等任意旅行问题，与产品内助手一致。trip 为当前行程 JSON 字符串；返回回答、来源与（若有改程时）带签名的预览 proposal——旅客点"接受并更新行程"时把 proposal 原样交给产品保存。',
    parameters: {
      question: { type: 'string', required: true, description: '旅客的完整问题（原话）' },
      trip: { type: 'string', required: true, description: '当前行程 JSON 字符串（与产品内 trip 对象一致）' },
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
        // 不绑定产品内会话：proposal 只靠签名+基线哈希+5分钟有效期校验（accept 端点）。
        conversation_protocol: 0,
        memory: { revision: 0, items: [], history: [], summary: [] },
      };
      try {
        const result = await answerTravelQuestion(input, env, { signal: exec.signal });
        const proposal = (result.blocks || []).find(b => b.type === 'proposal')?.proposal || null;
        return {
          ok: !!result.ok,
          answer: result.answer || '',
          proposal: proposal ? {
            id: proposal.id, operation: proposal.operation, day: proposal.day,
            summary: proposal.summary, comparison: proposal.comparison,
            expires_at: proposal.expires_at,
            payload: proposal,
          } : null,
          sources: (result.sources || []).map(s => ({ label: s.label, url: s.url })),
          blocks: (result.blocks || []).map(b => b.type),
        };
      } catch (error) {
        return { ok: false, answer: '慢行运行时错误：' + String(error?.message || error).slice(0, 200) };
      }
    },
  }));
}
