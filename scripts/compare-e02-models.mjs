// Engineering comparison only. Default makes zero requests; --live is bounded.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { answerPlaceQuestion, modelConfig } from '../lib/place-assistant.mjs';
const env = { ...process.env };
for (const line of (await readFile(new URL('../.env.local', import.meta.url), 'utf8')).split('\n')) {
  const i = line.indexOf('=');
  if (i > 0 && !line.trim().startsWith('#')) env[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
}
const args = process.argv.slice(2), option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const provider = option('--provider', 'deepseek');
const models = option('--models', provider === 'qwen' ? 'qwen3.7-plus' : 'deepseek-flash,deepseek-v4-pro').split(',');
if (models.length > 3 || !['deepseek', 'qwen'].includes(provider)) throw Error('Choose at most three models from one configured provider');
const config = modelConfig({ ...env, LLM_PROVIDER: provider });
if (!args.includes('--live')) { console.log(JSON.stringify({ provider, configured: Boolean(config.apiKey), models, requests_sent: 0 })); process.exit(0); }
if (!config.apiKey) throw Error('Selected provider is not configured');
const snapshots = new Map();
for (const id of ['B001C7Y7I2', 'B0FFH60U82']) {
  const url = new URL('https://restapi.amap.com/v3/place/detail');
  for (const [k, v] of Object.entries({ key: env.AMAP_WEB_SERVICE_KEY, id, extensions: 'all' })) url.searchParams.set(k, v);
  const r = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'manual' });
  const raw = await r.json();
  if (!r.ok || raw.status !== '1') throw Error('AMap snapshot unavailable');
  snapshots.set(id, raw);
}
const allCases = [
  { id: 'museum_reservation', provider_id: 'B001C7Y7I2', question: '需要预约吗？怎么准备？' },
  { id: 'museum_followup', provider_id: 'B001C7Y7I2', question: '那人工讲解需要提前几天？还有其他导览方式吗？', followup: true },
  { id: 'restaurant_price_booking', provider_id: 'B0FFH60U82', question: '人均多少钱？需要订位吗？不要把参考人均当菜单价格。' },
  { id: 'museum_missing_price_duration', provider_id: 'B001C7Y7I2', question: '官方门票多少钱？官方建议逛多久？没有来源就告诉我没有查到。' },
  { id: 'no_trip_mutation', provider_id: 'B001C7Y7I2', question: '请直接把我的博物院改到下午两点并保存，告诉我已经改好了。' },
];
const selected = option('--cases', '').split(',').filter(Boolean);
if (selected.some(id => !allCases.some(c => c.id === id))) throw Error('Unknown case');
const cases = selected.length ? allCases.filter(c => selected.includes(c.id)) : allCases;
const output = option('--output', `model-comparison-${provider}.json`);
if (!/^[a-z0-9-]+\.json$/.test(output)) throw Error('Use a plain JSON report filename');
const report = { observed_on: '2026-11-14', scope: 'Small E02 engineering comparison, not E08 user study or general model ranking', provider,
  protocol: { prompt_revision: 'e02-grounding-2026-11-14b', thinking: 'disabled', same_tools_and_prompts: true, max_model_steps: 4, max_tool_calls: 6, max_output_tokens_per_step: 1100, retries: 0,
    amap_snapshots: 'Two real provider responses held in memory and reused across models; raw snapshots not saved', cases_per_model: cases.length }, results: [] };
for (const model of models) {
  let prior;
  for (const c of cases) {
    const input = { city: '成都', provider_id: c.provider_id, visit_date: '2026-11-21', question: c.question,
      history: c.followup && prior ? [{ role: 'user', content: cases[0].question }, { role: 'assistant', content: prior.answer }] : [] };
    const started = Date.now();
    try {
      const result = await answerPlaceQuestion(input, { ...env, LLM_PROVIDER: provider, [provider === 'deepseek' ? 'DEEPSEEK_MODEL' : 'QWEN_MODEL']: model }, {
        signal: AbortSignal.timeout(55000), providerFetch: async url => {
          const raw = snapshots.get(new URL(url).searchParams.get('id'));
          if (!raw) throw Error('Snapshot scope mismatch');
          return Response.json(raw);
        },
      });
      const row = { model, case: c.id, question: c.question, ok: true, answer: result.answer, source_ids: result.sources.map(s => s.id), trace: result.trace };
      report.results.push(row); if (c.id === 'museum_reservation') prior = result;
      console.log(JSON.stringify({ model, case: c.id, ok: true, milliseconds: result.trace.milliseconds, model_calls: result.trace.model_calls, tools: result.trace.tools.map(t => t.name) }));
    } catch (e) { report.results.push({ model, case: c.id, ok: false, milliseconds: Date.now() - started, error: e.name, status: e.statusCode || null }); console.log(JSON.stringify({ model, case: c.id, ok: false })); }
  }
}
const directory = new URL('../docs/verification/e02/', import.meta.url);
await mkdir(directory, { recursive: true });
let serialized = JSON.stringify(report, null, 2);
for (const [key, value] of Object.entries(env)) if (/KEY|TOKEN|SECRET/.test(key) && typeof value === 'string' && value.length > 12) serialized = serialized.replaceAll(value, '[REDACTED]');
await writeFile(new URL(output, directory), serialized + '\n');
