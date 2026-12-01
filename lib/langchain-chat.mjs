import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, ChatMessage, HumanMessage, SystemMessage, ToolMessage } from '@langchain/core/messages';
import { convertToOpenAITool } from '@langchain/core/utils/function_calling';
import { readModelResponse } from './model-stream.mjs';

function assistantMessage(raw, metadata = {}) {
  const { content, tool_calls: wireCalls, ...extra } = raw;
  delete extra.role;
  const calls = [], invalid = [];
  for (const call of wireCalls || []) {
    const name = call.function?.name, args = call.function?.arguments;
    try {
      calls.push({ type: 'tool_call', id: call.id, name, args: JSON.parse(args || '{}') });
    } catch {
      invalid.push({ type: 'invalid_tool_call', id: call.id, name, args, error: 'Invalid tool arguments' });
    }
  }
  return new AIMessage({
    content: content ?? '', tool_calls: calls, invalid_tool_calls: invalid,
    additional_kwargs: extra, response_metadata: metadata,
  });
}

export function chatMessages(messages) {
  return messages.map(({ role, content, ...fields }) => {
    if (role === 'assistant') return assistantMessage({ role, content, ...fields });
    if (role === 'tool') return new ToolMessage({ content, tool_call_id: fields.tool_call_id });
    if (role === 'system') return new SystemMessage(content);
    if (role === 'user') return new HumanMessage(content);
    return new ChatMessage({ role, content, additional_kwargs: fields });
  });
}

function wireMessage(message) {
  const type = message.getType();
  if (type === 'tool') return { role: 'tool', tool_call_id: message.tool_call_id, content: message.content };
  if (type === 'ai') {
    const calls = [
      ...(message.tool_calls || []).map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })),
      ...(message.invalid_tool_calls || []).map(c => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } })),
    ];
    return { role: 'assistant', content: message.content || (calls.length ? null : ''),
      ...message.additional_kwargs, ...(calls.length ? { tool_calls: calls } : {}) };
  }
  return { role: type === 'human' ? 'user' : message.role || type, content: message.content, ...message.additional_kwargs };
}

// One LangChain chat model serves both provider configurations. The application
// owns the provider-specific thinking fields and verifies the SSE end marker.
export class TravelChatModel extends BaseChatModel {
  #send;
  constructor(send) {
    super({ maxRetries: 0, cache: false });
    this.#send = send;
  }
  _llmType() { return 'manxing-chat-completions'; }
  bindTools(tools, options = {}) {
    return this.withConfig({ ...options, tools: tools.map(t => convertToOpenAITool(t)) });
  }
  async _generate(messages, options) {
    options.signal?.throwIfAborted();
    const body = await this.#send(messages.map(wireMessage), options);
    const choice = body.choices?.[0];
    const message = assistantMessage(choice?.message || {}, { model: body.model, finish_reason: choice?.finish_reason, usage: body.usage });
    return { generations: [{ text: typeof message.content === 'string' ? message.content : '', message }] };
  }
}

export async function modelResponse(fetcher, url, request, { onDelta, decode, role = 'travel_model' } = {}) {
  const { messages, ...parameters } = JSON.parse(request.body);
  let completion, upstream;
  const model = new TravelChatModel(async wire => {
    upstream = await fetcher(url, { ...request, body: JSON.stringify({ ...parameters, messages: wire }) });
    if (!upstream.ok) throw Object.assign(Error('Model request failed'), { response: upstream });
    completion = decode ? await decode(upstream) : await readModelResponse(upstream, { onDelta, signal: request.signal });
    return completion;
  });
  try {
    await model.invoke(chatMessages(messages), { runName: role, signal: request.signal });
  } catch (error) {
    request.signal?.throwIfAborted();
    if (upstream && !upstream.ok) return upstream;
    throw error;
  }
  return Response.json(completion);
}
