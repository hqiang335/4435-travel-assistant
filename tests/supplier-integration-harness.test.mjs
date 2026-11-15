import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedCases, GROUPS, supplierRequests, collectSnapshots, compareSnapshots, redact, validateReplay, main, parseArgs, probeUrl, queryHostedSupplier } from '../scripts/verify-supplier-integration.mjs';
import { normalizeSupplierRequest } from '../lib/travel-suppliers.mjs';

const cases = fixedCases();
const env = { EXAMPLE_API_KEY: 'private-value-test', EXAMPLE_TOKEN: 'token-value-test' };
const noNetwork = async () => { throw Error('Network is forbidden in this synthetic test'); };

function syntheticRuntime() {
  const calls = { base: [], supplier: [], search: [], writer: [] };
  return { calls, fetch: noNetwork, normalizeSupplierRequest,
    collectBaseEvidence: async task => { calls.base.push(task.id); return { place: task.entity ? { name: task.entity.name, city: task.city } : null, candidates: [{ name: 'Synthetic candidate', city: task.city }], sources: [{ id: 'base' }] }; },
    queryTravelSupplier: async request => { calls.supplier.push(request); return { provider: request.provider, tool: request.tool, status: request.tool === 'keyword' ? 'type_mismatch' : 'ok', content: { text: 'SYNTHETIC TEST ONLY ' + request.provider }, raw_response: { text: 'SYNTHETIC TEST ONLY', token: env.EXAMPLE_TOKEN }, metrics: { duration_ms: 123 } }; },
    supplementEvidence: async context => { calls.search.push(context); return { articles: [{ id: 'web', passage: 'SYNTHETIC TEST ONLY' }], sources: [{ id: 'web' }], research_reason: 'synthetic_missing_topic' }; },
    writeEvidenceAnswer: async (input, _env, options) => { calls.writer.push(input); options.onWriterInput({ messages: [{ role: 'user', content: JSON.stringify(input) }], model: 'synthetic-writer', parameters: { temperature: 0 } }); return { answer: 'SYNTHETIC TEST ONLY', sources: input.sources, trace: { model_calls: 0 } }; },
  };
}

test('default and non-live collection never load runtime or read the requested credential file', async () => {
  let loaded = false;
  for (const args of [[], ['--collect'], ['--collect', '--env-file', '/this-file-must-not-be-read']]) {
    const output = await main(args, { loadRuntime: async () => { loaded = true; throw Error('Unexpected runtime import'); }, print: () => {} });
    assert.equal(output.requests_sent, 0);
  }
  assert.equal(loaded, false);
});

test('CLI collection action does not overwrite the live evidence mode with the word collect', async () => {
  // Synthetic dependencies exercise CLI plumbing only; the temporary file is deleted, never published as evidence.
  const output = await mkdtemp(join(tmpdir(), 'supplier-harness-label-test-'));
  try {
    await main(['--collect', '--live', '--cases', 'city_restaurants', '--groups', 'R2', '--output', output], { loadRuntime: async () => syntheticRuntime(), print: () => {} });
    const saved = JSON.parse(await readFile(join(output, 'snapshots.json'), 'utf8'));
    assert.equal(saved.evidence_mode, 'live');
    assert.equal(saved.execution_environment, 'local_harness_using_server_modules');
    assert.equal(saved.visible_fetch_attempts, 0);
  } finally { await rm(output, { recursive: true, force: true }); }
});

test('all fifteen real adapter contracts accept the six cases before any network access', () => {
  const requests = cases.flatMap(supplierRequests);
  assert.equal(requests.length, 15);
  for (const request of requests) {
    const normalized = normalizeSupplierRequest(request);
    assert.equal(normalized.provider, request.provider);
    assert.equal(normalized.query, request.question || request.query);
    assert.equal(normalized.city, '成都');
  }
  for (const request of supplierRequests(cases[0])) assert.equal(Object.hasOwn(request, 'entity'), false);
  assert.equal(requests.find(request => request.tool === 'poi').expected_kind, 'place');
});

test('hosted probes send server token only in authorization and require the hosted evidence marker', async () => {
  const token = 'synthetic-probe-secret-'.repeat(3);
  const input = supplierRequests(cases[0])[0];
  const response = await queryHostedSupplier(input, { SUPPLIER_PROBE_TOKEN: token }, { backendUrl: 'https://application.example', supplierFetch: async (url, options) => {
    assert.equal(url, 'https://application.example/api/suppliers/probe');
    assert.equal(options.headers.Authorization, 'Bearer ' + token);
    assert.equal(options.redirect, 'manual');
    assert.ok(!options.body.includes(token));
    return Response.json({ evidence_mode: 'live_hosted_supplier', result: { provider: 'meituan', status: 'ok', content: { text: 'SYNTHETIC TRANSPORT TEST' } } });
  } });
  assert.equal(response.transport_evidence.evidence_mode, 'live_hosted_supplier');
  assert.ok(!JSON.stringify(response).includes(token));
  await assert.rejects(queryHostedSupplier(input, { SUPPLIER_PROBE_TOKEN: token }, { backendUrl: 'https://application.example', supplierFetch: async () => Response.json({ result: {} }) }), /PROBE_INVALID_RESPONSE/);
  assert.throws(() => probeUrl('https://user:password@example.test/'));
  assert.throws(() => probeUrl('http://example.test/'));
  assert.throws(() => probeUrl('https://example.test/?token=bad'));
  assert.equal(probeUrl('http://127.0.0.1:3000/'), 'http://127.0.0.1:3000/api/suppliers/probe');
});

test('case protocol rejects unknown selectors and keeps city questions free of anchors', () => {
  assert.equal(cases.length, 6);
  assert.deepEqual(Object.keys(GROUPS), ['R0', 'R1', 'R2', 'R3', 'R4', 'R5']);
  assert.equal(cases[0].scope, 'city'); assert.equal(cases[0].entity, null);
  assert.equal(cases[1].preferences.budget_per_person, 150);
  assert.throws(() => parseArgs(['--cases', 'unknown']));
  assert.throws(() => parseArgs(['--groups', 'R7']));
  assert.throws(() => parseArgs(['--compare', '--live']));
  assert.throws(() => fixedCases('2026-02-30'));
  assert.deepEqual(supplierRequests(cases.at(-1)).map(r => r.tool), ['consult', 'consult', 'keyword']);
});

test('six cases collect each provider/tool once and reuse the same base in all six groups', async () => {
  const runtime = syntheticRuntime();
  const snapshot = await collectSnapshots(cases, env, runtime, { mode: 'synthetic_test' });
  assert.equal(runtime.calls.base.length, 6);
  assert.equal(runtime.calls.supplier.length, 15);
  assert.equal(new Set(runtime.calls.supplier.map(r => `${r.query}:${r.provider}:${r.tool}`)).size, 15);
  assert.equal(runtime.calls.search.length, 12);
  assert.equal(snapshot.evidence_mode, 'synthetic_test');
  assert.equal(snapshot.visible_fetch_attempts, 0);
  const comparison = await compareSnapshots(snapshot, env, runtime, { mode: 'synthetic_test', allowSynthetic: true });
  assert.equal(runtime.calls.supplier.length, 15);
  assert.equal(runtime.calls.search.length, 12);
  assert.equal(runtime.calls.writer.length, 36);
  assert.equal(comparison.same_writer_configuration, true);
  assert.equal(comparison.rows.every(row => row.writer_input_observed), true);
  assert.equal(comparison.rows.every(row => row.manual_assessment.status === 'pending'), true);
  const rows = comparison.rows.filter(row => row.case === cases[0].id);
  assert.deepEqual(rows.map(row => row.agent_input.supplier_results.length), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(rows.map(row => row.agent_input.articles.length), [0, 1, 0, 0, 0, 1]);
  assert.equal(new Set(rows.map(row => JSON.stringify(row.base_evidence))).size, 1);
});

test('Search collection is off for supplier-only groups and R5 receives both supplier results', async () => {
  const runtime = syntheticRuntime();
  await collectSnapshots([cases[0]], env, runtime, { groups: ['R2', 'R3', 'R4'], mode: 'synthetic_test' });
  assert.equal(runtime.calls.search.length, 0);
  await collectSnapshots([cases[0]], env, runtime, { groups: ['R1', 'R5'], mode: 'synthetic_test' });
  assert.deepEqual(runtime.calls.search.map(c => c.supplier_results.length), [0, 2]);
});

test('partial failures remain in raw evidence; absent captures cannot silently become a comparison group', async () => {
  const runtime = syntheticRuntime();
  runtime.queryTravelSupplier = async request => { if (request.provider === 'meituan') throw Object.assign(Error('secret detail'), { code: 'UPSTREAM_TIMEOUT' }); return { provider: 'flyai', status: 'ok', content: { text: 'SYNTHETIC TEST ONLY' } }; };
  const snapshot = await collectSnapshots([cases[0]], env, runtime, { groups: ['R4'], mode: 'synthetic_test' });
  assert.equal(snapshot.cases[0].supplier_results[0].result.error.code, 'UPSTREAM_TIMEOUT');
  assert.equal(snapshot.cases[0].supplier_results[1].result.status, 'ok');
  const comparison = await compareSnapshots(snapshot, env, runtime, { groups: ['R4', 'R5'], mode: 'synthetic_test', allowSynthetic: true });
  assert.equal(comparison.rows[0].status, 'answer_returned_requires_review');
  assert.equal(comparison.rows[1].status, 'not_run_missing_capture');
  assert.deepEqual(comparison.rows[1].missing_capture, ['search_supplement']);
  assert.equal(runtime.calls.writer.length, 1);
});

test('synthetic captures cannot be labelled real replay and stored credentials are recursively redacted', async () => {
  const runtime = syntheticRuntime();
  const snapshot = await collectSnapshots([cases[0]], env, runtime, { groups: ['R2'], mode: 'synthetic_test' });
  assert.throws(() => validateReplay(snapshot), /REPLAY_REQUIRES_REAL_CAPTURE/);
  const value = redact({ authorization: 'Bearer sensitive', nested: [{ text: env.EXAMPLE_API_KEY, url: 'https://example.test/?key=not-an-environment-secret&ok=1', api_key: 'unknown-secret' }] }, env);
  const serialized = JSON.stringify(value);
  assert.doesNotMatch(serialized, /private-value-test|not-an-environment-secret|unknown-secret|Bearer sensitive/);
  assert.match(serialized, /REDACTED/);
  assert.doesNotMatch(JSON.stringify(snapshot), /token-value-test/);
});

test('writer failures retain evidence and later groups continue with no automatic quality pass', async () => {
  const runtime = syntheticRuntime();
  const snapshot = await collectSnapshots([cases[0]], env, runtime, { groups: ['R0', 'R2'], mode: 'synthetic_test' });
  let calls = 0;
  runtime.writeEvidenceAnswer = async () => { if (++calls === 1) throw Object.assign(Error('provider key leaked? ' + env.EXAMPLE_API_KEY), { code: 'MODEL_TIMEOUT' }); return { answer: 'SYNTHETIC TEST ONLY' }; };
  const comparison = await compareSnapshots(snapshot, env, runtime, { groups: ['R0', 'R2'], mode: 'synthetic_test', allowSynthetic: true });
  assert.equal(comparison.rows[0].status, 'writer_error');
  assert.equal(comparison.rows[0].error.code, 'MODEL_TIMEOUT');
  assert.equal(comparison.rows[1].status, 'answer_returned_requires_review');
  assert.equal(comparison.rows[1].writer_input_observed, false);
  assert.equal(comparison.same_writer_configuration, false);
  assert.doesNotMatch(JSON.stringify(comparison), /private-value-test/);
});

test('R1/R5 use the shared writer-requested research pass without repeating suppliers', async () => {
  const runtime = syntheticRuntime();
  runtime.supplementEvidence = async context => {
    runtime.calls.search.push(context);
    return context.research_request ? { articles: [{ id: 'followup', passage: 'SYNTHETIC GAP EVIDENCE' }], sources: [{ id: 'followup' }], research_reason: 'topic_gap' }
      : { articles: [], sources: [], research_reason: null };
  };
  runtime.writeEvidenceAnswer = async (input, _env, options) => {
    runtime.calls.writer.push(input);
    options.onWriterInput({ messages: [{ role: 'user', content: JSON.stringify(input) }], model: 'synthetic-writer', parameters: { temperature: 0 } });
    return { answer: 'SYNTHETIC TEST ONLY', needs_research: input.articles.length ? [] : ['candidate experience evidence'] };
  };
  const snapshot = await collectSnapshots([cases[0]], env, runtime, { groups: ['R0', 'R1', 'R4', 'R5'], mode: 'synthetic_test' });
  const supplierCount = runtime.calls.supplier.length;
  const comparison = await compareSnapshots(snapshot, env, runtime, { groups: ['R0', 'R1', 'R4', 'R5'], mode: 'synthetic_test', allowSynthetic: true });
  assert.equal(runtime.calls.supplier.length, supplierCount);
  assert.equal(runtime.calls.writer.length, 6);
  assert.deepEqual(comparison.rows.map(row => Boolean(row.followup_search)), [false, true, false, true]);
  assert.equal(comparison.rows[1].actual_writer_inputs.length, 2);
  assert.equal(comparison.rows[1].agent_input.articles[0].id, 'followup');
  assert.equal(comparison.same_writer_configuration, true);
});

test('the actual shared writer receives frozen supplier text and captures its real request without authorization', async () => {
  const { writeEvidenceAnswer } = await import('../lib/assistant-research.mjs');
  const captured = [];
  const output = await writeEvidenceAnswer({ question: cases[0].question, city: '成都', candidates: [], articles: [], sources: [],
    supplier_results: [{ provider: 'meituan', ok: true, status: 'ok', result_kind: 'advice', content: { text: '成都餐厅推荐：SYNTHETIC UNIQUE SUPPLIER PASSAGE，适合朋友聚餐。' }, sources: [] }] },
  // This legacy harness assertion isolates composition. Semantic review has its
  // own transport, provenance and failure tests in answer-evidence-review.
  { DEEPSEEK_API_KEY: env.EXAMPLE_API_KEY }, { answerReviewer:async answer=>({answer,trace:{model_calls:0}}),onWriterInput: value => captured.push(value), modelFetch: async (_url, request) => {
    assert.ok(request.body.includes('SYNTHETIC UNIQUE SUPPLIER PASSAGE'));
    return Response.json({ model: 'synthetic-returned-model', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ answer: 'SYNTHETIC ANSWER', selected: [], needs_research: [] }) } }], usage: { total_tokens: 5 } });
  } });
  assert.equal(output.answer, 'SYNTHETIC ANSWER');
  assert.equal(captured.length, 1);
  assert.equal(output.trace.model_calls, 1);
  assert.ok(!JSON.stringify(captured).includes(env.EXAMPLE_API_KEY));
  assert.ok(!JSON.stringify(captured).includes('Authorization'));
});
