// The explicit off mode preserves the product default even when the API defaults to thinking.
export function deepseekReasoning(env) {
  const effort = env.DEEPSEEK_REASONING_EFFORT?.trim() || 'off';
  if (effort === 'off') return { thinking: { type: 'disabled' } };
  if (!['low', 'high', 'max'].includes(effort)) throw Error('MODEL_CONFIG');
  return { thinking: { type: 'enabled' }, reasoning_effort: effort };
}

// Server-owned model configuration shared by role calls and the place tool loop.
export function modelConfig(env) {
  const provider = env.LLM_PROVIDER || 'deepseek';
  if (!['deepseek', 'qwen'].includes(provider)) throw Error('MODEL_CONFIG');
  const prefix = provider === 'deepseek' ? 'DEEPSEEK' : 'QWEN';
  const apiKey = env[`${prefix}_API_KEY`]?.trim();
  const model = env[`${prefix}_MODEL`]?.trim() || (provider === 'deepseek' ? 'deepseek-flash' : 'qwen3.7-plus');
  const baseURL = env[`${prefix}_BASE_URL`]?.trim() || (provider === 'deepseek' ? 'https://api.deepseek.com' : 'https://dashscope.aliyuncs.com/compatible-mode/v1');
  const url = new URL(baseURL);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !/^[a-zA-Z0-9._:/-]{1,150}$/.test(model)) throw Error('MODEL_CONFIG');
  const reasoning = provider === 'deepseek' ? deepseekReasoning(env) : { enable_thinking: false };
  return { provider, apiKey, model, baseURL: baseURL.replace(/\/$/, ''), reasoning };
}
