// 数据结构：集中定义界面、会话逻辑与本机存储共用的类型。
export type Model = { id: string; label: string; url: string; model: string };
export type Character = { id: string; name: string; persona: string; model: string; avatar?: string };
export type Relation = { id: string; from: string; to: string; label: string };
export type MemoryReference = { kind: 'memory' | 'diary' | 'message'; id: string };
export type Message = { id: string; author: string; text: string; at: number; speaker?: string; references?: MemoryReference[] };
export type Recovery = { actor: string; end: number; partial: string; decide: boolean; references: MemoryReference[] };
// seen 是角色已观察的消息位置，next 是下次自动唤醒时间，tier 是触发优先级。
export type Wake = { seen: number; next: number; tier: number };
// joined 保存后加入成员的消息起点。创建时已有的成员从头开始读取。
export type Chat = { id: string; name: string; group: boolean; members: string[]; joined?: Record<string, number>; auto: boolean; paused: boolean; messages: Message[]; wakes: Record<string, Wake>; recovery?: Recovery; archiveOnly?: boolean; importedFrom?: string[] };
// 记忆卡和日记以角色、会话为范围，用 sources 指向原消息。
export type Memory = { id: string; owner: string; chat: string; title: string; text: string; sources: string[]; at: number; tags?: string[]; kind?: string };
export type Diary = { id: string; owner: string; chat: string; day: string; text: string; sources: string[]; at: number };
// 会话摘要的 end 是已压缩内容之后的消息索引，first 和 last 用于定位来源。
export type Summary = { end: number; text: string; first: string; last: string };
export type Appearance = 'system' | 'light' | 'dark';
// 这是本机保存的应用状态。API 密钥由安全存储单独管理。
export type State = { appearance: Appearance; models: Model[]; defaultModel: string; characters: Character[]; relations: Relation[]; chats: Chat[]; memories: Memory[]; diaries: Diary[]; checkpoints: Record<string, number>; summaries?: Record<string, Summary>; usage: { calls: number; tokens: number } };
export const uid = () => crypto.randomUUID();
export const initial: State = { appearance: 'system', models: [], defaultModel: '', characters: [], relations: [], chats: [], memories: [], diaries: [], checkpoints: {}, usage: { calls: 0, tokens: 0 } };
// 空 author 表示用户消息，其余值是发言角色的 ID。
export const message = (author: string, text: string): Message => ({ id: uid(), author, text, at: Date.now() });







