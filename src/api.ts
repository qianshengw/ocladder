// 模型访问层：列表发现、连接检查、普通请求和 OpenAI 兼容的流式回复。
import { Capacitor, CapacitorHttp, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { getKey, save, state } from './store';

// 对应 Android 注册的原生流式桥接，事件用请求 ID 区分。
const bridge = registerPlugin<{
  start(options: { id: string; url: string; key: string; body: string }): Promise<void>;
  stop(options: { id: string }): Promise<void>;
  addListener(event: 'chunk', callback: (event: { id: string; text: string }) => void): Promise<PluginListenerHandle>;
}>('LoacedaStream');

export class ContextOverflow extends Error {
  constructor() { super('模型上下文已满。'); }
}

function overflow(body: unknown) {
  const detail = typeof body === 'string' ? body : JSON.stringify(body) ?? '';
  return /context_length_exceeded|prompt_too_long|maximum context length|context (window|length).{0,30}(exceed|limit|too long)|too many input tokens|上下文.{0,16}(超出|超过|过长)/i.test(detail.slice(0, 12000));
}

export function modelFor(id?: string) {
  const model = state.models.find(item => item.id === (id || state.defaultModel));
  if (!model) throw new Error('请先在设置中配置模型。');
  return model;
}

export function baseUrl(value: string, key = '') {
  const url = new URL(value.trim());
  // 携带密钥时要求 HTTPS。浏览器模拟接口可使用无密钥的本机 HTTP。
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && (key || url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)))) {
    throw new Error('请输入有效的 HTTPS Base URL，例如 https://example.com/v1。');
  }
  return url.href.replace(/\/+$/, '');
}

async function request(url: string, key: string, body?: object) {
  const headers = { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) };
  const result = await CapacitorHttp.request({ url, method: body ? 'POST' : 'GET', headers, data: body, connectTimeout: 15000, readTimeout: 60000, disableRedirects: true });
  if (result.status < 200 || result.status >= 300) {
    if ([400, 413, 422].includes(result.status) && overflow(result.data)) throw new ContextOverflow();
    throw new Error('请求失败（HTTP ' + result.status + '）。');
  }
  return typeof result.data === 'string' ? JSON.parse(result.data) : result.data;
}

export async function discoverModels(url: string, key: string) {
  const response = await request(baseUrl(url, key) + '/models', key);
  if (!Array.isArray(response?.data)) throw new Error('接口未返回 OpenAI 格式的模型列表。');
  const ids: string[] = response.data.flatMap((item: { id?: unknown }) => typeof item?.id === 'string' && item.id ? [item.id] : []);
  return [...new Set(ids)].sort();
}

function completionBody(system: string, input: string, model: string, max_tokens = 2500) {
  return { model, messages: [{ role: 'system', content: system }, { role: 'user', content: input }], max_tokens };
}

export async function testCompletion(url: string, key: string, model: string) {
  const result = await request(baseUrl(url, key) + '/chat/completions', key, completionBody('只回答 OK。', '连接测试', model, 64));
  if (!Array.isArray(result?.choices) || !result.choices.length) throw new Error('接口未返回 OpenAI 格式的聊天结果。');
}

async function record(tokens: unknown) {
  state.usage.calls++;
  state.usage.tokens += Number(tokens) || 0;
  await save();
}

export async function complete(system: string, input: string, signal: AbortSignal, model = modelFor(), maxTokens = 2500) {
  const key = await getKey(model.id);
  signal.throwIfAborted();
  let abort: () => void = () => {};
  // 取消后让本轮立即退出，普通原生 HTTP 可能仍在底层完成。
  const canceled = new Promise<never>((_, reject) => { abort = () => reject(signal.reason); signal.addEventListener('abort', abort, { once: true }); });
  try {
    const data = await Promise.race([request(baseUrl(model.url, key) + '/chat/completions', key, completionBody(system, input, model.model, maxTokens)), canceled]);
    const content = data.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('模型返回了空回复。');
    await record(data.usage?.total_tokens);
    signal.throwIfAborted();
    return content.trim();
  } finally { signal.removeEventListener('abort', abort); }
}

export async function streamCompletion(system: string, input: string, signal: AbortSignal, onText: (text: string) => void, model = modelFor(), maxTokens = 2500) {
  const key = await getKey(model.id);
  const url = baseUrl(model.url, key) + '/chat/completions';
  const body = JSON.stringify({ ...completionBody(system, input, model.model, maxTokens), stream: true });
  let current = '', pending = '', tokens: unknown, failure: Error | undefined;
  let finished = false;
  // 网络分块可能拆开一行 SSE，保留未读完的部分，下一块继续解析。
  const ingest = (text: string, end = false) => {
    if (signal.aborted || failure) return;
    pending += text;
    const lines = pending.split('\n');
    pending = end ? '' : lines.pop() ?? '';
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      if (trimmed.slice(5).trim() === '[DONE]') { finished = true; continue; }
      try {
        const event = JSON.parse(trimmed.slice(5));
        if (event.error) { failure = overflow(event.error) ? new ContextOverflow() : new Error('模型服务返回了流式错误。'); return; }
        tokens = event.usage?.total_tokens ?? tokens;
        const choice = event.choices?.[0];
        const delta = choice?.delta?.content;
        if (typeof delta === 'string') { current += delta; onText(current); }
        if (choice?.finish_reason) {
          finished = true;
          if (choice.finish_reason === 'length') failure = new Error('模型达到输出上限，可以续写。');
        }
      } catch { failure = new Error('无法解析模型的流式响应。'); return; }
    }
  };
  signal.throwIfAborted();
  // Android 通过原生桥接接收分块，浏览器直接读取 fetch 响应流。
  if (Capacitor.getPlatform() === 'android') {
    const id = crypto.randomUUID();
    const listener = await bridge.addListener('chunk', event => { if (event.id === id) ingest(event.text); });
    let abort = () => {};
    try {
      signal.throwIfAborted();
      const canceled = new Promise<never>((_, reject) => {
        abort = () => { void bridge.stop({ id }).catch(() => undefined); reject(signal.reason); };
        signal.addEventListener('abort', abort, { once: true });
      });
      await Promise.race([bridge.start({ id, url, key, body }), canceled]);
    } catch (error) {
      if ((error as { code?: string })?.code === 'CONTEXT_LENGTH_EXCEEDED') throw new ContextOverflow();
      throw error;
    } finally {
      signal.removeEventListener('abort', abort);
      await listener.remove();
    }
  } else {
    const response = await fetch(url, { method: 'POST', redirect: 'error', body, signal, headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) } });
    if (!response.ok || !response.body) {
      if ([400, 413, 422].includes(response.status) && overflow(await response.text())) throw new ContextOverflow();
      throw new Error('流式请求失败（HTTP ' + response.status + '）。');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        ingest(decoder.decode(value, { stream: true }));
        if (failure) throw failure;
      }
      ingest(decoder.decode());
    } finally { await reader.cancel().catch(() => undefined); }
  }
  ingest('', true);
  signal.throwIfAborted();
  if (failure) throw failure;
  if (!current.trim()) throw new Error('模型没有返回流式文本，请检查该模型是否支持流式聊天。');
  if (!finished) throw new Error('连接在回复结束前断开，可以续写。');
  await record(tokens);
  signal.throwIfAborted();
  return current.trim();
}

// 兼容模型把 JSON 包在 Markdown 代码块里的回复。
export function json<T>(text: string): T {
  return JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
}
