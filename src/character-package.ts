// 角色包携带人设、头像与按原会话分开的档案。导入时重新分配本机 ID。
import { shareDocument } from './conversation-export';
import { uid, type Character, type Chat, type Diary, type Memory, type Message } from './domain';
import { sourceName, visibleFrom } from './memory';
import { save, state } from './store';

const format = 'ocladder.character';
const maxBytes = 12 * 1024 * 1024;
type Entry = Pick<Memory, 'title' | 'text' | 'at' | 'sources' | 'tags' | 'kind'>;
type Journal = Pick<Diary, 'day' | 'text' | 'at' | 'sources'>;
type Source = Pick<Message, 'id' | 'text' | 'at'> & { speaker: string; author: 'self' | 'user' | 'other' };
type Archive = { title: string; group: boolean; memories: Entry[]; diaries: Journal[]; messages: Source[] };

export async function exportCharacter(actor: Character) {
  const archives = state.chats.filter(chat => chat.members.includes(actor.id)).flatMap(chat => {
    const memories = state.memories.filter(item => item.owner === actor.id && item.chat === chat.id);
    const diaries = state.diaries.filter(item => item.owner === actor.id && item.chat === chat.id);
    if (!memories.length && !diaries.length) return [];
    const visible = chat.messages.slice(visibleFrom(chat, actor.id));
    const ids = new Set(visible.map(item => item.id));
    const referenced = new Set([...memories, ...diaries].flatMap(item => item.sources).filter(id => ids.has(id)));
    return [{
      title: chat.name, group: chat.group,
      memories: memories.map(({ title, text, at, sources, tags, kind }) => ({ title, text, at, sources: sources.filter(id => referenced.has(id)), tags, kind })),
      diaries: diaries.map(({ day, text, at, sources }) => ({ day, text, at, sources: sources.filter(id => referenced.has(id)) })),
      messages: visible.filter(item => referenced.has(item.id)).map(({ id, text, at, author, speaker }) => ({
        id, text, at, author: author === actor.id ? 'self' : author ? 'other' : 'user',
        speaker: sourceName({ id, text, at, author, speaker }),
      })),
    } satisfies Archive];
  });
  const text = JSON.stringify({ format, version: 1, character: { name: actor.name, persona: actor.persona, avatar: actor.avatar }, archives }, null, 2);
  if (new Blob([text]).size > maxBytes) throw new Error('角色包超过 12 MB，无法导出。');
  const filename = actor.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 40);
  await shareDocument('ocLadder-' + (filename || '角色') + '.character.json', text, 'application/json', '导出角色包');
}

// 在写入任何状态前检查结构、来源索引和媒体格式。
export async function importCharacter(file: File) {
  if (file.size > maxBytes) throw new Error('角色包不能超过 12 MB。');
  let data: unknown;
  try { data = JSON.parse(await file.text()); }
  catch { throw new Error('无法读取角色包，请选择 ocLadder 导出的 JSON 文件。'); }
  const invalid = () => new Error('角色包的数据或记忆来源索引无效。');
  const object = (value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
    return value as Record<string, unknown>;
  };
  const string = (value: unknown, max: number) => {
    if (typeof value !== 'string' || value.length > max) throw invalid();
    return value;
  };
  const array = (value: unknown, max: number): unknown[] => {
    if (!Array.isArray(value) || value.length > max) throw invalid();
    return value;
  };
  const time = (value: unknown) => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > 8640000000000000) throw invalid();
    return value;
  };
  const pack = object(data);
  if (pack.format !== format || pack.version !== 1) throw new Error('这个文件不是受支持的 ocLadder 角色包。');
  const profile = object(pack.character);
  const name = string(profile.name, maxBytes).trim();
  if (!name) throw invalid();
  const avatar = profile.avatar === undefined ? undefined : string(profile.avatar, 256 * 1024);
  if (avatar && !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(avatar)) throw invalid();
  const actor: Character = { id: uid(), name, persona: string(profile.persona, maxBytes), model: '', avatar };
  const memories: Memory[] = [];
  const diaries: Diary[] = [];
  const archives = array(pack.archives, 20000).map(value => {
    const scope = object(value);
    if (typeof scope.group !== 'boolean') throw invalid();
    const chat: Chat = { id: uid(), name: string(scope.title, maxBytes), group: scope.group, members: [actor.id], auto: false, paused: true, archiveOnly: true, wakes: {}, messages: [] };
    const ids = new Map<string, string>();
    chat.messages = array(scope.messages, 100000).map(value => {
      const item = object(value);
      const oldId = string(item.id, 128);
      if (!oldId || ids.has(oldId) || typeof item.author !== 'string' || !['user', 'self', 'other'].includes(item.author)) throw invalid();
      const id = uid();
      ids.set(oldId, id);
      return { id, text: string(item.text, maxBytes), at: time(item.at), author: item.author === 'self' ? actor.id : item.author === 'other' ? 'archive' : '', speaker: string(item.speaker, maxBytes) };
    });
    const entry = (value: unknown) => {
      const item = object(value);
      const sources = [...new Set(array(item.sources, 100000).map(original => {
        const id = ids.get(string(original, 128));
        if (!id) throw invalid();
        return id;
      }))];
      return { item, base: { id: uid(), owner: actor.id, chat: chat.id, text: string(item.text, maxBytes), at: time(item.at), sources } };
    };
    for (const value of array(scope.memories, 100000)) {
      const { item, base } = entry(value);
      memories.push({ ...base, title: string(item.title, maxBytes), kind: item.kind === undefined ? undefined : string(item.kind, 80), tags: item.tags === undefined ? undefined : array(item.tags, 30).map(tag => string(tag, 80)) });
    }
    for (const value of array(scope.diaries, 100000)) {
      const { item, base } = entry(value);
      const day = string(item.day, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw invalid();
      diaries.push({ ...base, day });
    }
    return chat;
  });
  const direct: Chat = { id: uid(), name, group: false, members: [actor.id], auto: false, paused: false, wakes: {}, messages: [], importedFrom: archives.filter(chat => !chat.group).map(chat => chat.id) };
  state.characters.push(actor);
  state.chats.push(direct, ...archives);
  state.memories = state.memories.concat(memories);
  state.diaries = state.diaries.concat(diaries);
  try { await save(); }
  catch (error) {
    state.characters = state.characters.filter(item => item.id !== actor.id);
    state.chats = state.chats.filter(item => !item.members.includes(actor.id));
    state.memories = state.memories.filter(item => item.owner !== actor.id);
    state.diaries = state.diaries.filter(item => item.owner !== actor.id);
    throw error;
  }
  return actor;
}
