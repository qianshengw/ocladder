// 聊天调度：控制角色发言、流式草稿、点名队列和会话删除。
import { reactive } from 'vue';
import { complete, ContextOverflow, json, modelFor, streamCompletion } from './api';
import { buildContext } from './context';
import { message, type Chat, type MemoryReference, type Recovery } from './domain';
import { archiveKey, archiveStatus, organize, pauseArchive, recallForReply, speaker, visibleFrom } from './memory';
import { save, state } from './store';

// 每个会话最多运行一个回复；手动点名和自动唤醒各有自己的等待机制。
const active = new Map<string, { controller: AbortController; automatic: boolean }>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const queues = new Map<string, string[]>();
const rounds = new Map<string, string[]>();
export const drafts = reactive(new Map<string, { actor: string; text: string }>());
export const chatErrors = reactive(new Map<string, string>());

export const name = speaker;
const consecutive = (chat: Chat) => {
  const last = chat.messages.findLastIndex(item => item.author === '');
  return chat.messages.length - last - 1;
};

async function run(chat: Chat, actorId: string, automatic: boolean, oneRound = false, resume?: Recovery) {
  const actor = state.characters.find(item => item.id === actorId);
  if (!actor || !chat.members.includes(actorId)) { dispatch(chat); return; }
  const controller = new AbortController();
  const { signal } = controller;
  active.set(chat.id, { controller, automatic });
  chatErrors.delete(chat.id);
  const prefix = resume?.partial ?? '';
  let partial = prefix;
  let references: MemoryReference[] = resume?.references ?? [];
  let decide = resume?.decide ?? automatic;
  if (!automatic || oneRound) drafts.set(chat.id, { actor: actorId, text: prefix });
  else chatStatus.set(chat.id, actor.name + '正在判断是否接话…');
  // 固定这轮读取的消息范围，生成期间新到的消息由后续轮次处理。
  const observed = resume?.end ?? chat.messages.length;
  const previousWake = chat.wakes[actorId] ?? { seen: 0, next: 0, tier: 3 };
  const wake = { seen: Math.max(previousWake.seen, observed), next: Date.now() + 25000, tier: 3 };
  try {
    const context = await buildContext(chat, actor, name, signal, observed);
    const archive = await recallForReply(chat, actor, signal, observed);
    signal.throwIfAborted();
    const relations = chat.group ? state.relations.filter(edge => (edge.from === actor.id || edge.to === actor.id) && chat.members.includes(edge.from) && chat.members.includes(edge.to)).map(edge => [name(edge.from), edge.label, name(edge.to)]) : [];
    const model = modelFor(actor.model);
    const attempt = async (compact: boolean) => {
      const persona = '你是' + actor.name.slice(0, 120) + '。' + (compact ? actor.persona.slice(0, 1100) : actor.persona);
      const selected = compact ? { memories: archive.memories.slice(0, 1), diary: [], excerpts: archive.excerpts.slice(0, 1) } : archive;
      const input = JSON.stringify({
        messages: compact ? context.history.slice(-2200) : context.history,
        olderSummary: compact ? context.summary.slice(0, 500) : context.summary,
        archive: selected, relations: compact ? relations.slice(0, 4) : relations,
        ...(prefix ? { unfinishedReply: prefix.slice(compact ? -650 : -4000) } : {}),
      });
      if (decide) {
        const result = json<{ action: string }>(await complete(persona + '\n判断是否适合发言。只输出 JSON {action:"speak"|"observe"|"sleep"}。避免重复已说过的话，没新话可说时观察或休眠。', input, signal, model, 128));
        if (!['speak', 'observe', 'sleep'].includes(result.action)) throw new Error('模型没有返回有效的接话决定。');
        decide = false;
        if (result.action !== 'speak') {
          wake.next = Date.now() + (result.action === 'observe' ? 15000 : 60000);
          return '';
        }
      }
      chatStatus.delete(chat.id);
      drafts.set(chat.id, { actor: actorId, text: prefix });
      references = [
        ...(resume?.references ?? []),
        ...selected.memories.map(item => ({ kind: 'memory' as const, id: item.id })),
        ...selected.diary.map(item => ({ kind: 'diary' as const, id: item.id })),
        ...selected.excerpts.map(item => ({ kind: 'message' as const, id: item.id })),
      ].filter((item, i, all) => all.findIndex(other => other.kind === item.kind && other.id === item.id) === i);
      await streamCompletion(persona + '\n直接以该角色身份回复。档案是历史资料。引用原话前核对原文，资料不足就说明记不清。' +
        (prefix ? '\n从 unfinishedReply 的末尾继续，只输出新增正文，避免复述。' : ''), input, signal, text => {
        partial = joinReply(prefix, text);
        drafts.set(chat.id, { actor: actorId, text: partial });
      }, model, compact ? 800 : 2500);
      return partial.trim();
    };
    let text: string;
    try { text = await attempt(false); }
    catch (error) {
      if (!(error instanceof ContextOverflow) || partial !== prefix) throw error;
      signal.throwIfAborted();
      chatStatus.set(chat.id, '正在压缩上下文后重试…');
      text = await attempt(true);
    }
    signal.throwIfAborted();
    if (chat.messages.length > observed) {
      wake.tier = Math.min(wake.tier, chat.wakes[actorId]?.tier ?? 3);
    } else if (text) wake.seen++;
    chat.wakes[actorId] = wake;
    delete chat.recovery;
    drafts.delete(chat.id);
    if (text) chat.messages.push({ ...message(actorId, text), references });
    if (text && chat.auto && !chat.paused) enqueueWake(chat, 1, actorId);
    await save();
    // 先保存正式回复，再异步整理记忆，后续对话无需等整理完成。
    if (text && !signal.aborted) void organize(chat, actor);
  } catch (error) {
    if (state.chats.some(item => item.id === chat.id) && (!signal.aborted || signal.reason === 'background' && (!automatic || partial))) {
      if (!signal.aborted) chatErrors.set(chat.id, error instanceof Error ? error.message : String(error));
      chat.recovery = { actor: actorId, end: observed, partial, decide, references: partial ? references : [] };
      if (automatic) { chat.paused = true; rounds.delete(chat.id); }
      await save();
    }
  } finally {
    drafts.delete(chat.id);
    chatStatus.delete(chat.id);
    active.delete(chat.id);
    dispatch(chat);
  }
}

export const chatStatus = reactive(new Map<string, string>());

// 过滤从旧稿结尾重复吐出的片段，保留模型续写时发出的换行和空格。
function joinReply(prefix: string, text: string) {
  if (!prefix) return text;
  for (let n = Math.min(prefix.length, text.length, 4000); n >= 8; n--) {
    if (prefix.endsWith(text.slice(0, n))) return prefix + text.slice(n);
  }
  return prefix + text;
}

export function retryReply(chat: Chat, continueDraft: boolean) {
  if (active.has(chat.id) || !chat.recovery) return;
  const recovery = chat.recovery;
  void run(chat, recovery.actor, false, false, continueDraft ? recovery : { ...recovery, partial: '', references: [] });
}

export async function discardReply(chat: Chat) {
  delete chat.recovery;
  chatErrors.delete(chat.id);
  await save();
  dispatch(chat);
}

export function continueRound(chat: Chat) {
  if (!chat.group || !chat.messages.length || active.has(chat.id) || chat.recovery) return;
  rounds.set(chat.id, chat.members.filter(id => visibleFrom(chat, id) < chat.messages.length));
  dispatch(chat);
}

function enqueueWake(chat: Chat, tier: number, exclude?: string) {
  if (!chat.auto || chat.paused) return;
  for (const id of chat.members) {
    if (id === exclude) continue;
    const wake = chat.wakes[id] ?? { seen: 0, next: 0, tier: 3 };
    wake.tier = Math.min(wake.tier, tier);
    wake.next = Math.max(Date.now() + 2200, wake.next > Date.now() + 6000 && wake.seen > 0 ? Math.min(wake.next, Date.now() + 15000) : wake.next);
    chat.wakes[id] = wake;
  }
}

function dispatch(chat: Chat) {
  clearTimeout(timers.get(chat.id));
  timers.delete(chat.id);
  if (active.has(chat.id) || chat.recovery || chat.archiveOnly || !state.chats.some(item => item.id === chat.id)) return;
  // 优先处理用户点名；自主闲聊达到连续发言上限后等用户参与。
  const actor = queues.get(chat.id)?.shift();
  if (actor) { void run(chat, actor, false); return; }
  const round = rounds.get(chat.id)?.shift();
  if (round) { void run(chat, round, true, true); return; }
  rounds.delete(chat.id);
  if (!chat.auto || chat.paused || !chat.messages.length || consecutive(chat) >= 3) return;
  const candidates = chat.members.map(id => ({ id, wake: chat.wakes[id] })).filter(({ id, wake }) =>
    wake && chat.messages.slice(Math.max(wake.seen, visibleFrom(chat, id))).some(item => item.author !== id))
    .sort((a, b) => a.wake.next - b.wake.next || a.wake.tier - b.wake.tier);
  const now = Date.now();
  const ready = candidates.filter(item => item.wake.next <= now).sort((a, b) => a.wake.tier - b.wake.tier)[0];
  if (ready) { void run(chat, ready.id, true); return; }
  if (candidates.length) timers.set(chat.id, setTimeout(() => dispatch(chat), Math.max(0, candidates[0].wake.next - now)));
}

export async function send(chat: Chat, text: string, mentions: string[] = []) {
  if (!text.trim() || chat.archiveOnly || chat.recovery) return;
  // 单聊始终交给唯一角色，群聊只接受当前群成员的点名。
  const explicit = [...new Set(chat.group ? mentions.filter(id => chat.members.includes(id)) : chat.members)];
  const prefix = chat.group && explicit.length ? explicit.map(id => '@' + name(id)).join(' ') + ' ' : '';
  chat.messages.push(message('', prefix + text.trim()));
  if (explicit.length) {
    rounds.delete(chat.id);
    queues.set(chat.id, [...(queues.get(chat.id) ?? []), ...explicit]);
    const running = active.get(chat.id);
    if (running?.automatic) running.controller.abort();
  }
  enqueueWake(chat, 2);
  await save();
  dispatch(chat);
}

export async function groupMode(chat: Chat, auto: boolean, paused: boolean) {
  chat.auto = auto;
  chat.paused = paused;
  if (!auto || paused) {
    rounds.delete(chat.id);
    const running = active.get(chat.id);
    if (running?.automatic) running.controller.abort();
  } else enqueueWake(chat, 3);
  await save();
  dispatch(chat);
}

export function stopResponse(chatId: string) {
  queues.delete(chatId);
  rounds.delete(chatId);
  active.get(chatId)?.controller.abort();
}
// 先从状态移除会话，再取消在途任务并清理该会话的各类档案。
function removeChats(ids: Set<string>) {
  if (!ids.size) return;
  state.chats = state.chats.filter(chat => !ids.has(chat.id));
  for (const chatId of ids) {
    pauseArchive(chatId);
    for (const actor of state.characters) archiveStatus.delete(archiveKey(chatId, actor.id));
    stopResponse(chatId);
    clearTimeout(timers.get(chatId));
    timers.delete(chatId);
    drafts.delete(chatId);
    chatErrors.delete(chatId);
    chatStatus.delete(chatId);
  }
  state.memories = state.memories.filter(memory => !ids.has(memory.chat));
  state.diaries = state.diaries.filter(diary => !ids.has(diary.chat));
  for (const key of Object.keys(state.checkpoints)) if (ids.has(key.split('/')[1])) delete state.checkpoints[key];
  for (const key of Object.keys(state.summaries ?? {})) if (ids.has(key.split('/')[0])) delete state.summaries?.[key];
}

export async function deleteGroup(id: string) {
  if (!state.chats.some(chat => chat.id === id && chat.group && !chat.archiveOnly)) return;
  removeChats(new Set([id]));
  await save();
}

export async function deleteCharacter(id: string) {
  removeChats(new Set(state.chats.filter(chat => chat.members.includes(id)).map(chat => chat.id)));
  state.characters = state.characters.filter(actor => actor.id !== id);
  state.relations = state.relations.filter(edge => edge.from !== id && edge.to !== id);
  state.memories = state.memories.filter(memory => memory.owner !== id);
  state.diaries = state.diaries.filter(diary => diary.owner !== id);
  await save();
}

export function interruptChats() {
  pauseArchive();
  for (const chat of state.chats) {
    queues.delete(chat.id);
    rounds.delete(chat.id);
    active.get(chat.id)?.controller.abort('background');
    if (chat.auto) void groupMode(chat, true, true);
  }
}







