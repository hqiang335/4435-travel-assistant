// 慢行结构化工具插件（迁移第①层）。
// 把现有 LangGraph 运行时的票务研究封装成 DSH 类型化工具：
// 语义以枚举参数传递（票种/含项），不再依赖自由文本子句。
import { defineTool } from '@deepseek-ai/dsh-tools';
import { pathToFileURL } from 'node:url';

const LIB = '/Users/q/.codex/worktrees/jchen-main-integration/prototype-v1';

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
      process.loadEnvFile(LIB + '/.env.local');
      const { createRuntime } = await import(pathToFileURL(LIB + '/lib/agent-runtime.mjs').href);
      const { answerEvidenceTask } = await import(pathToFileURL(LIB + '/lib/assistant-research.mjs').href);
      const env = process.env;
      const run = createRuntime(env, { signal: exec.signal });
      try {
        const question = [
          args.venue, args.date || '', '门票多少钱',
          (args.categories || []).length ? '票种：' + args.categories.join('、') : '',
          (args.includes || []).length ? '是否含' + args.includes.join('、') : '',
        ].filter(Boolean).join('，');
        const result = await answerEvidenceTask({
          intent: 'place', scope: 'place',
          place: { name: args.venue, city: args.city },
          entity: { name: args.venue, city: args.city },
          city: args.city, question,
          required_topics: ['ticket'],
          visit_date: args.date || null,
          as_of_date: new Date().toISOString().slice(0, 10),
          live_lookup: true, kinds: ['visit'], history: [], preferences: [],
        }, env, { run });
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
      } finally {
        run.dispose();
      }
    },
  }));
}
