// 慢行 → DSH 运行时适配器（第④层：headless 流式 + trip 注入 + proposal 回传）。
// 用 headless --json 的 NDJSON 事件流实现流式输出；工具事件里提取
// consult_travel 的签名 proposal，回传给产品的 accept 流程。
import {spawn} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const DSH_EXECUTABLE = process.env.DSH_NODE_EXECUTABLE || '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness';
const DSH_CLI = process.env.DSH_INSTALL_DIR
  ? resolve(process.env.DSH_INSTALL_DIR, 'lib/bin.js')
  : '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js';

async function loadLocalEnv() {
  try {
    const text = await readFile(resolve(root, '.env.local'), 'utf8');
    const env = {};
    for (const line of text.split('\n')) {
      const m = /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(line.trim());
      if (m) env[m[1]] = m[2].trim();
    }
    return env;
  } catch { return {}; }
}

// 从工具结果事件里提取签名 proposal（consult_travel 的输出）。
function extractProposals(events) {
  const out = [];
  const visit = value => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if (value.proposal?.payload?.signature) out.push(value.proposal.payload);
      for (const key of Object.keys(value)) visit(value[key]);
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item);
    }
  };
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    if (event.type === 'tool' || event.type === 'tool_result' || event.type === 'tool_call') {
      let parsed = null;
      for (const value of [event.result, event.output, event.content]) {
        if (typeof value === 'string') { try { parsed = JSON.parse(value); } catch { /* not json */ } }
        visit(value); visit(parsed);
      }
    }
  }
  // 同一 proposal 可能在多次工具事件中重复出现，按 id 去重。
  return out.filter((p, index) => out.findIndex(q => q?.id === p?.id) === index);
}

// 一问一答（流式）：起一个 headless DSH（慢行 preset + 类型化工具），
// 逐事件回调 onEvent，返回最终回答与 proposal。
export async function askDsh(question, { signal, timeoutMs = 600000, trip, onEvent = () => {} } = {}) {
  const env = { ...process.env, ...await loadLocalEnv(), ELECTRON_RUN_AS_NODE: '1' };
  const prompt = trip
    ? question + '\n\n【当前行程 JSON，与产品内 trip 一致；涉及改程时把这份 JSON 原样作为 consult_travel 的 trip 参数】\n' + trip
    : question;
  const child = spawn(DSH_EXECUTABLE, [DSH_CLI, '--profile', 'headless', '--permission-mode', 'danger-full-access', '--json', prompt], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  const events = [];
  const feed = chunk => {
    stdout += chunk;
    let at;
    while ((at = stdout.indexOf('\n')) >= 0) {
      const line = stdout.slice(0, at); stdout = stdout.slice(at + 1);
      if (!line.trim()) continue;
      try { const event = JSON.parse(line); events.push(event); onEvent(event); } catch { /* 非 JSON 行 */ }
    }
  };
  child.stdout.on('data', feed);
  child.stderr.on('data', chunk => { stderr += chunk; });
  const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
  const onAbort = () => { try { child.kill('SIGTERM'); } catch { /* already gone */ } };
  signal?.addEventListener?.('abort', onAbort, { once: true });
  const code = await new Promise(resolve => child.on('close', resolve));
  clearTimeout(timer);
  signal?.removeEventListener?.('abort', onAbort);
  if (signal?.aborted) throw Object.assign(Error('DSH_ABORTED'), { code: 'DSH_ABORTED' });
  const final = events.findLast(e => e.type === 'final');
  const text = events.filter(e => e.type === 'text').map(e => e.text).join('\n');
  return {
    code,
    answer: (final?.text ?? text).trim(),
    stderr,
    events,
    proposals: extractProposals(events),
  };
}
