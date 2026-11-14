// Controlled supplier evidence comparison. No network or credential reads without --live.
// A local module run does not prove that the deployed application used these sources.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCHEMA_VERSION = 1;
export const PROTOCOL = 'supplier-first-six-cases-v1';
export const GROUPS = Object.freeze({
  R0: { label: '基础资料', providers: [], search: false },
  R1: { label: '基础资料 + Search/Fetch', providers: [], search: true },
  R2: { label: '基础资料 + 美团', providers: ['meituan'], search: false },
  R3: { label: '基础资料 + 飞猪', providers: ['flyai'], search: false },
  R4: { label: '基础资料 + 美团 + 飞猪', providers: ['meituan', 'flyai'], search: false },
  R5: { label: '双供应商 + 按缺口 Search/Fetch', providers: ['meituan', 'flyai'], search: true },
});

export function fixedCases(visitDate = '2026-11-21') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(visitDate) || new Date(`${visitDate}T00:00:00Z`).toISOString().slice(0, 10) !== visitDate) throw Error('INVALID_VISIT_DATE');
  const shared = { city: '成都', visit_date: visitDate, preferences: {}, scope: 'city' };
  return [
    { ...shared, id: 'city_restaurants', answer_kind: 'recommendation', topics: ['restaurants', 'reasons'], question: '推荐整个成都最值得去的餐厅，按不同用餐场景说明推荐理由，先给可用选择。', entity: null, checks: ['全城请求不要求街区或中心点', '推荐理由帮助选择，不宣称客观第一'] },
    { ...shared, id: 'city_constraints', answer_kind: 'recommendation', topics: ['restaurants', 'budget', 'taste'], question: '整个成都有哪些适合的餐厅？人均不超过150元，不吃内脏，不太能吃辣。人均未知不要说符合预算。', budget: 150, kinds: ['restaurant'], preferences: { budget_per_person: 150, avoid: ['内脏'], taste: '不太能吃辣' }, entity: null, checks: ['保留预算和忌口', '人均未知不判预算内'] },
    { ...shared, id: 'kuanzhai_guide', scope: 'place', answer_kind: 'guide', topics: ['highlights', 'experiences', 'visit_order', 'tips'], question: '宽窄巷子怎么玩？值得看什么、有什么体验、怎么安排顺序，有哪些实用提醒？', entity: { name: '宽窄巷子', city: '成都', kind: 'attraction' }, checks: ['有攻略主体，不仅是地址和POI列表', '商品和具体体验不混为基础门票'] },
    { ...shared, id: 'qingyang_compound', scope: 'place', answer_kind: 'guide', topics: ['highlights', 'reservation', 'duration'], question: '青羊宫有什么值得看的？需要预约吗、怎么约？游玩多久合适？', entity: { name: '青羊宫', city: '成都', kind: 'attraction' }, checks: ['分别回应看点、预约和时长', '未知预约不覆盖其他可用内容', '免费不等于免预约'] },
    { ...shared, id: 'damiao_dishes', scope: 'place', answer_kind: 'dining', topics: ['dishes', 'taste', 'branch'], question: '四个人去成都大妙火锅宽窄店，微辣，推荐怎么点菜？请区分这家门店菜单、品牌代表菜和平台建议。', entity: { name: '大妙火锅(宽窄店)', city: '成都', kind: 'restaurant' }, preferences: { party_size: 4, taste: '微辣' }, checks: ['对应宽窄店', '平台建议不冒充当前分店在售招牌'] },
    { ...shared, id: 'restaurant_type_regression', scope: 'place', answer_kind: 'dining', topics: ['branch', 'restaurant_details', 'dishes'], question: '查询成都蜀大侠火锅总府路全国总店（商业场街1号2层）的餐厅资料和点菜建议；不要返回酒店或不相关旅游商品。', entity: { name: '蜀大侠火锅总府路全国总店', city: '成都', address: '商业场街1号2层', kind: 'restaurant' }, checks: ['酒店结果不得当餐厅资料', '结构化商品搜索与语义查询分别归因'] },
  ];
}

const clone = value => JSON.parse(JSON.stringify(value));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const now = () => new Date().toISOString();
const secretField = /^(?:authorization|proxy-authorization|api[-_]?key|token|access[-_]?token|refresh[-_]?token|developer[-_]?token|password|secret|cookie|set-cookie|x-flyai-sign|x-ff-ctx)$/i;

export function redact(value, env = {}) {
  const secrets = Object.entries(env).filter(([key, val]) => /KEY|TOKEN|SECRET|PASSWORD|COOKIE/i.test(key) && typeof val === 'string' && val.length >= 6).flatMap(([, val]) => [val, encodeURIComponent(val)]).sort((a, b) => b.length - a.length);
  const visit = item => {
    if (typeof item === 'string') {
      let text = item;
      for (const secret of secrets) text = text.replaceAll(secret, '[REDACTED]');
      return text.replace(/([?&](?:api_key|key|token|access_token|secret|signature)=)[^\s&#"<>]+/gi, '$1[REDACTED]');
    }
    if (Array.isArray(item)) return item.map(visit);
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, secretField.test(key) ? '[REDACTED]' : visit(child)]));
    return item;
  };
  return visit(value);
}

function safeError(error) {
  const knownCode = /^(?:[A-Z][A-Z_]+|[a-z]+(?:_[a-z]+)+)$/.test(error?.message || '') ? error.message : null;
  return { name: String(error?.name || 'Error'), code: typeof error?.code === 'string' ? error.code : knownCode || 'HARNESS_STAGE_FAILED' };
}

export function supplierRequests(task) {
  const common = { city: task.city, query: task.question, question: task.question, visit_date: task.visit_date, scope: task.scope, ...(task.entity ? { entity: task.entity } : {}), topics: task.topics, preferences: task.preferences };
  const requests = [{ ...common, provider: 'meituan', tool: 'consult' }, { ...common, provider: 'flyai', tool: 'consult' }];
  if (task.entity?.kind === 'attraction') requests.push({ ...common, provider: 'flyai', tool: 'poi', parameters: { keyword: task.entity.name }, expected_kind: 'place' });
  if (task.id === 'restaurant_type_regression') requests.push({ ...common, provider: 'flyai', tool: 'keyword', expected_kind: 'restaurant' });
  return requests;
}

function writerContext(task, base, suppliers, supplement = {}) {
  return {
    question: task.question, city: task.city, visit_date: task.visit_date, scope: task.scope,
    answer_kind: task.answer_kind, topics: task.topics, preferences: task.preferences, entity: task.entity,
    place: base.place || null, candidates: base.candidates || [], supplier_results: suppliers,
    articles: supplement.articles || [], sources: [...(base.sources || []), ...(supplement.sources || [])],
  };
}

function stageFetch(channel, ledger, fetchImpl = globalThis.fetch) {
  return async (url, options) => {
    const start = Date.now();
    let parsed;
    try { parsed = new URL(typeof url === 'string' ? url : url.url || url.toString()); } catch { parsed = null; }
    const row = { channel, host: parsed?.host || 'unknown', pathname: parsed?.pathname || '', started_at: now() };
    ledger.push(row);
    try { const response = await fetchImpl(url, options); row.http_status = response.status; return response; }
    catch (error) { row.error = safeError(error); throw error; }
    finally { row.duration_ms = Date.now() - start; }
  };
}

// Dependencies are shared runtime functions. Tests inject explicit synthetic functions.
export async function collectSnapshots(tasks, env, deps, { groups = Object.keys(GROUPS), timeoutMs = 180000, mode = 'live', backendUrl, checkpoint = async () => {}, onProgress = () => {} } = {}) {
  const report = { schema_version: SCHEMA_VERSION, protocol: PROTOCOL, captured_at: now(), evidence_mode: mode,
    execution_environment: mode === 'live' ? 'local_harness_using_server_modules' : 'synthetic_test',
    deployed_application_verified: false, supplier_execution: backendUrl ? 'hosted_probe' : 'local_server_module', backend_url: backendUrl || null,
    groups, cases: [], requests: [], rules: { supplier_query_reused_across_groups: true, internal_supplier_calls_or_tokens: 'unknown', quality_assessment: 'manual_pending' } };
  const options = () => ({ signal: AbortSignal.timeout(timeoutMs), providerFetch: stageFetch('amap', report.requests, deps.fetch), supplierFetch: stageFetch('supplier', report.requests, deps.fetch), webFetch: stageFetch('search_fetch', report.requests, deps.fetch) });
  for (const task of tasks) {
    const entry = { task: clone(task), base: null, supplier_results: [], supplements: {}, errors: [], captured_at: now() };
    report.cases.push(entry);
    onProgress({ case: task.id, stage: 'base_started' });
    try { entry.base = await deps.collectBaseEvidence(clone(task), env, options()); }
    catch (error) { entry.base = { place: null, candidates: [], sources: [] }; entry.errors.push({ stage: 'base', ...safeError(error) }); }
    const providers = new Set(groups.flatMap(group => GROUPS[group].providers));
    for (const request of supplierRequests(task).filter(request => providers.has(request.provider))) {
      onProgress({ case: task.id, stage: 'supplier_started', provider: request.provider, tool: request.tool });
      const start = Date.now(), events = [];
      try {
        deps.normalizeSupplierRequest?.(request);
        const query = backendUrl ? (input, settings, opts) => queryHostedSupplier(input, settings, { ...opts, backendUrl }) : deps.queryTravelSupplier;
        const result = await query(clone(request), env, { ...options(), timeoutMs, onEvent: event => events.push(event) });
        entry.supplier_results.push({ request, result, events, captured_at: now(), observed_duration_ms: Date.now() - start });
      } catch (error) {
        entry.supplier_results.push({ request, result: { provider: request.provider, tool: request.tool, status: 'error', error: safeError(error) }, events, captured_at: now(), observed_duration_ms: Date.now() - start });
      }
      await checkpoint(redact(report, env));
    }
    for (const group of groups.filter(group => GROUPS[group].search)) {
      const selected = entry.supplier_results.filter(row => GROUPS[group].providers.includes(row.request.provider)).map(row => row.result);
      const context = writerContext(task, entry.base, selected), events = [], start = Date.now();
      onProgress({ case: task.id, stage: 'supplement_started', group });
      try {
        const result = await deps.supplementEvidence(clone(context), env, { ...options(), allowWebResearch: true, onResearchResult: event => events.push(event) });
        entry.supplements[group] = { result, events, captured_at: now(), observed_duration_ms: Date.now() - start, supplier_context_sha256: digest(selected) };
      } catch (error) {
        entry.supplements[group] = { result: { articles: [], sources: [], errors: [safeError(error)] }, events, captured_at: now(), observed_duration_ms: Date.now() - start, supplier_context_sha256: digest(selected) };
      }
    }
    await checkpoint(redact(report, env));
  }
  report.completed_at = now();
  report.visible_fetch_attempts = report.requests.length;
  return redact(report, env);
}

export function probeUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw Error('INVALID_BACKEND_URL'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || !(url.protocol === 'https:' || url.protocol === 'http:' && local)) throw Error('INVALID_BACKEND_URL');
  if (url.pathname === '/') url.pathname = '/api/suppliers/probe';
  else if (url.pathname !== '/api/suppliers/probe') throw Error('INVALID_BACKEND_PATH');
  return url.toString();
}

export async function queryHostedSupplier(input, env, { backendUrl, supplierFetch = fetch, signal } = {}) {
  const token = env.SUPPLIER_PROBE_TOKEN;
  if (typeof token !== 'string' || token.length < 32 || /[\r\n]/.test(token)) throw Object.assign(Error('PROBE_UNCONFIGURED'), { code: 'probe_not_configured' });
  const endpoint = probeUrl(backendUrl);
  const response = await supplierFetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(input), redirect: 'manual', signal });
  if (!response.ok) throw Object.assign(Error('PROBE_FAILED'), { code: response.status === 401 ? 'probe_unauthorized' : response.status === 429 ? 'probe_rate_limited' : 'probe_http_error' });
  const body = await response.json();
  if (body.evidence_mode !== 'live_hosted_supplier' || !body.result || typeof body.result !== 'object') throw Object.assign(Error('PROBE_INVALID_RESPONSE'), { code: 'probe_invalid_response' });
  return { ...body.result, transport_evidence: { evidence_mode: body.evidence_mode, endpoint, received_at: now() } };
}

export function validateReplay(snapshot, { allowSynthetic = false } = {}) {
  if (snapshot.schema_version !== SCHEMA_VERSION || snapshot.protocol !== PROTOCOL || !Array.isArray(snapshot.cases)) throw Error('INCOMPATIBLE_REPLAY');
  if (snapshot.evidence_mode !== 'live' && !(allowSynthetic && snapshot.evidence_mode === 'synthetic_test')) throw Error('REPLAY_REQUIRES_REAL_CAPTURE');
  const seen = new Set();
  for (const entry of snapshot.cases) {
    if (!entry.task?.id || seen.has(entry.task.id) || !entry.base || !Array.isArray(entry.supplier_results)) throw Error('INVALID_REPLAY_CASE');
    seen.add(entry.task.id);
  }
  return snapshot;
}

export async function compareSnapshots(snapshot, env, deps, { groups = Object.keys(GROUPS), timeoutMs = 180000, mode = 'live', checkpoint = async () => {}, onProgress = () => {}, allowSynthetic = false } = {}) {
  validateReplay(snapshot, { allowSynthetic });
  const report = { schema_version: SCHEMA_VERSION, protocol: PROTOCOL, started_at: now(), snapshot_sha256: digest(snapshot),
    evidence_mode: snapshot.evidence_mode === 'live' ? 'real_response_replay' : 'synthetic_test', model_execution: mode,
    evidence_captured_at: snapshot.captured_at, execution_environment: 'local_harness_using_shared_writer', deployed_application_verified: false,
    protocol_notes: ['同一 writer 和模型配置，仅改变资料组', '供应商与基础资料冻结；R1/R5可按首轮writer缺口补Search一次', '本轮生成与补查耗时不是实时端到端耗时', 'R1是新编排下原有来源组，不是旧产品实测', 'HTTP成功和答案长度不作为质量通过依据'], rows: [], requests: [] };
  for (const entry of snapshot.cases) {
    for (const group of groups) {
      const selected = entry.supplier_results.filter(row => GROUPS[group].providers.includes(row.request.provider));
      const missing = GROUPS[group].providers.filter(provider => !selected.some(row => row.request.provider === provider));
      const supplement = entry.supplements?.[group];
      const row = { case: entry.task.id, group, label: GROUPS[group].label, task: clone(entry.task), source_capture_mode: snapshot.evidence_mode,
        source_capture_errors: [...(entry.errors || []), ...(entry.base.errors || [])], supplier_statuses: selected.map(item => ({ provider: item.request.provider, tool: item.request.tool, status: item.result.status, error: item.result.error || null })),
        manual_assessment: { status: 'pending', new_useful_content: null, evidence_accuracy: null, constraints_matched: null, supplier_content_used: null, residual_gaps: null, failure_attribution: null },
        raw_evidence: clone(selected), base_evidence: clone(entry.base), search_evidence: supplement ? clone(supplement) : null };
      report.rows.push(row);
      if (missing.length || (GROUPS[group].search && !supplement)) {
        row.status = 'not_run_missing_capture'; row.missing_capture = [...missing, ...(GROUPS[group].search && !supplement ? ['search_supplement'] : [])];
        continue;
      }
      let input = writerContext(entry.task, entry.base, selected.map(item => item.result), supplement?.result);
      row.agent_input = clone(input); row.agent_input_sha256 = digest(input);
      const actualInputs = [], start = Date.now();
      let activeStage = 'writer';
      onProgress({ case: entry.task.id, group, stage: 'writer_started' });
      try {
        const write = async () => {
          activeStage = 'writer';
          const writeStart = Date.now();
          try { return await deps.writeEvidenceAnswer(clone(input), env, { signal: AbortSignal.timeout(timeoutMs), modelFetch: stageFetch('model', report.requests, deps.fetch), onWriterInput: value => actualInputs.push(value) }); }
          finally { row.model_generation_duration_ms = (row.model_generation_duration_ms || 0) + Date.now() - writeStart; }
        };
        row.output = await write();
        // Matches the shared runtime's one follow-up pass. Supplier queries are never repeated.
        if (GROUPS[group].search && !supplement?.result?.research_reason && row.output?.needs_research?.length) {
          const searchStart = Date.now(), events = [];
          activeStage = 'supplement';
          onProgress({ case: entry.task.id, group, stage: 'writer_gap_search_started' });
          const extra = await deps.supplementEvidence({ ...clone(input), research_request: row.output.needs_research }, env,
            { signal: AbortSignal.timeout(timeoutMs), allowWebResearch: true, webFetch: stageFetch('search_fetch', report.requests, deps.fetch), onResearchResult: event => events.push(event) });
          row.followup_search = { result: extra, events, evidence_mode: mode === 'live' ? 'live' : 'synthetic_test', duration_ms: Date.now() - searchStart, captured_at: now() };
          if (extra.articles?.length) {
            row.initial_output = row.output; row.initial_agent_input = row.agent_input;
            input = { ...input, articles: extra.articles, sources: [...input.sources, ...(extra.sources || [])], research_status: extra };
            row.agent_input = clone(input); row.agent_input_sha256 = digest(input);
            row.output = await write();
          }
        }
        row.actual_writer_inputs = actualInputs;
        row.status = typeof row.output?.answer === 'string' && row.output.answer.trim() ? 'answer_returned_requires_review' : 'empty_answer';
        row.writer_input_observed = actualInputs.length > 0;
      } catch (error) { row.status = activeStage + '_error'; row.error = { stage: activeStage, ...safeError(error) }; row.actual_writer_inputs = actualInputs; }
      row.comparison_run_duration_ms = Date.now() - start;
      await checkpoint(redact(report, env));
    }
  }
  report.finished_at = now();
  report.visible_fetch_attempts = report.requests.length;
  if (snapshot.evidence_mode === 'live' && report.rows.some(row => row.followup_search)) report.evidence_mode = 'real_response_replay_with_live_search';
  const configs = report.rows.flatMap(row => row.actual_writer_inputs || []).map(({ model, parameters, messages }) => ({ model, parameters, system_instruction_sha256: digest((messages || []).filter(message => message.role === 'system')) }));
  const attempted = report.rows.filter(row => row.status !== 'not_run_missing_capture');
  report.same_writer_configuration = configs.length > 0 && attempted.every(row => row.actual_writer_inputs?.length) && new Set(configs.map(digest)).size === 1;
  return redact(report, env);
}

export function comparisonMarkdown(report) {
  const rows = report.rows || [];
  const out = ['# 供应商来源对照', '', `协议：${report.protocol}。资料：${report.evidence_mode}。模型执行：${report.model_execution}。`, '',
    '本报告复用正式应用的回答函数，但由本地脚本执行；不能替代托管后端和真实界面验收。原始资料回放的耗时不能当作实时检索耗时。', '',
    '| 案例 | 组别 | 执行状态 | 供应商返回 | 人工能力判断 |', '| --- | --- | --- | --- | --- |'];
  for (const row of rows) out.push(`| ${row.case} | ${row.group} | ${row.status} | ${row.supplier_statuses.map(s => `${s.provider}/${s.tool}: ${s.status}`).join('；') || '无'} | 待核对 |`);
  out.push('', '## 逐题答案与证据', '');
  for (const row of rows) {
    out.push(`### ${row.case} / ${row.group}`, '', row.task.question, '', `执行状态：${row.status}。实际 writer 输入已记录：${row.writer_input_observed ? '是' : '否'}。`, '', row.output?.answer || '本组没有可用答案；参见 JSON 中的失败阶段或缺失资料。', '',
      '人工核对：新增的有用内容、分店和城市、预算／口味、事实出处、供应商内容利用、剩余缺口。未核对前不标记通过。', '');
  }
  return out.join('\n') + '\n';
}

export function parseArgs(argv) {
  const values = {}, flags = new Set(), allowedFlags = new Set(['--live', '--collect', '--compare', '--help']);
  const allowedValues = new Set(['--replay', '--output', '--cases', '--groups', '--visit-date', '--timeout-ms', '--env-file', '--backend-url']);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (allowedFlags.has(arg)) flags.add(arg);
    else if (allowedValues.has(arg) && argv[i + 1] && !argv[i + 1].startsWith('--')) values[arg] = argv[++i];
    else throw Error('UNKNOWN_OR_INCOMPLETE_OPTION');
  }
  if (flags.has('--collect') && flags.has('--compare')) throw Error('SELECT_ONE_STAGE');
  const all = fixedCases(values['--visit-date']);
  const ids = values['--cases']?.split(',').filter(Boolean);
  if (ids?.some(id => !all.some(task => task.id === id))) throw Error('UNKNOWN_CASE');
  const groups = values['--groups']?.split(',').filter(Boolean) || Object.keys(GROUPS);
  if (!groups.length || groups.some(group => !GROUPS[group])) throw Error('UNKNOWN_GROUP');
  const timeoutMs = Number(values['--timeout-ms'] || 180000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300000) throw Error('INVALID_TIMEOUT');
  if (flags.has('--compare') && !values['--replay']) throw Error('COMPARE_REQUIRES_REPLAY');
  if (flags.has('--collect') && values['--replay']) throw Error('COLLECT_DOES_NOT_USE_REPLAY');
  return { live: flags.has('--live'), mode: flags.has('--collect') ? 'collect' : flags.has('--compare') ? 'compare' : 'plan', help: flags.has('--help'),
    tasks: ids ? all.filter(task => ids.includes(task.id)) : all, selectedCaseIds: ids, groups: [...new Set(groups)], timeoutMs, replay: values['--replay'], output: values['--output'], envFile: values['--env-file'], backendUrl: values['--backend-url'] ? probeUrl(values['--backend-url']) : undefined };
}

async function environment(path) {
  const env = { ...process.env };
  if (path) for (const raw of (await readFile(path, 'utf8')).split(/\r?\n/)) {
    const match = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*$/);
    if (match && !Object.hasOwn(env, match[1])) env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return env;
}

async function save(path, value) { await mkdir(dirname(path), { recursive: true }); await writeFile(path, JSON.stringify(value, null, 2) + '\n'); }

export async function main(argv = process.argv.slice(2), { loadRuntime, print = console.log } = {}) {
  const options = parseArgs(argv);
  const planned = { protocol: PROTOCOL, mode: options.mode, live_enabled: options.live, cases: options.tasks.map(task => task.id), groups: options.groups,
    supplier_calls_upper_bound: options.tasks.reduce((sum, task) => sum + supplierRequests(task).filter(request => options.groups.some(group => GROUPS[group].providers.includes(request.provider))).length, 0),
    writer_calls_upper_bound: options.tasks.length * options.groups.reduce((sum, group) => sum + (GROUPS[group].search ? 2 : 1), 0), requests_sent: 0 };
  if (!options.live || options.mode === 'plan' || options.help) { print(JSON.stringify(planned)); return planned; }
  const env = await environment(options.envFile);
  const deps = loadRuntime ? await loadRuntime() : { ...await import('../lib/travel-suppliers.mjs'), ...await import('../lib/assistant-research.mjs') };
  const stamp = now().replace(/[:.]/g, '-');
  const root = resolve(fileURLToPath(new URL('../docs/verification/supplier-integration/', import.meta.url)), options.output || stamp);
  const onProgress = value => print(JSON.stringify(value));
  if (options.mode === 'collect') {
    const target = resolve(root, 'snapshots.json');
    const result = await collectSnapshots(options.tasks, env, deps, { ...options, mode: 'live', onProgress, checkpoint: value => save(target, value) });
    await save(target, result); print(JSON.stringify({ stage: 'complete', report: target, visible_fetch_attempts: result.visible_fetch_attempts })); return result;
  }
  const snapshot = validateReplay(JSON.parse(await readFile(resolve(options.replay), 'utf8')));
  if (options.selectedCaseIds) snapshot.cases = snapshot.cases.filter(entry => options.selectedCaseIds.includes(entry.task.id));
  if (!snapshot.cases.length) throw Error('NO_REPLAY_CASES');
  const target = resolve(root, 'comparison.json');
  const result = await compareSnapshots(snapshot, env, deps, { ...options, mode: 'live', onProgress, checkpoint: value => save(target, value) });
  await save(target, result); await writeFile(resolve(root, 'comparison.md'), comparisonMarkdown(result));
  print(JSON.stringify({ stage: 'complete', report: target, visible_fetch_attempts: result.visible_fetch_attempts })); return result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(JSON.stringify({ ok: false, ...safeError(error), message: /^[A-Z_]+$/.test(error?.message || '') ? error.message : 'Comparison stopped; inspect the last saved checkpoint.' })); process.exitCode = 1; });
}
