// 慢行 → DSH 运行时适配器（第④层 PoC：headless one-shot）。
// 生产化方向：改用 dsh SDK 的 stdio JSON-RPC 以获得流式与多轮；当前实现为
// 每问起一个 headless 进程，适合先跑通 A/B 与评测。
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

// 一问一答：起一个 headless DSH（慢行 preset + 类型化工具），返回最终回答。
export async function askDsh(question, { signal, timeoutMs = 300000, onLog = () => {} } = {}) {
  const env = { ...process.env, ...await loadLocalEnv(), ELECTRON_RUN_AS_NODE: '1' };
  const child = spawn(DSH_EXECUTABLE, [DSH_CLI, '--profile', 'headless', '--permission-mode', 'danger-full-access', question], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; onLog(String(chunk)); });
  const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs);
  const code = await new Promise(resolve => child.on('close', resolve));
  clearTimeout(timer);
  if (signal?.aborted) throw Object.assign(Error('DSH_ABORTED'), { code: 'DSH_ABORTED' });
  return { code, answer: stdout.trim(), stderr };
}
