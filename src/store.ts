// 本机存储：处理状态加载、历史数据兼容、串行保存和模型凭据。
import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import { reactive, toRaw } from 'vue';
import { initial, type State } from './domain';

export const state = reactive<State>(structuredClone(initial));
const native = Capacitor.isNativePlatform();
let db: SQLiteDBConnection | undefined;
let pending: Promise<unknown> = Promise.resolve();
// 浏览器调试只在当前页面进程内保存密钥。
const volatileKeys = new Map<string, string>();

export async function load() {
  let data: string | undefined | null;
  if (native) {
    const sqlite = new SQLiteConnection(CapacitorSQLite);
    db = await sqlite.createConnection('loaceda', false, 'no-encryption', 1, false);
    await db.open();
    await db.execute('CREATE TABLE IF NOT EXISTS app_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL);');
    // 旧版本的状态只有一行，新版本也能按序拼接大档案的分段。
    data = (await db.query('SELECT data FROM app_state ORDER BY id')).values?.map(row => row.data).join('');
  } else {
    data = localStorage.getItem('loaceda');
  }
  // 只恢复当前版本识别的字段，新字段沿用默认值。
  if (data) {
    const parsed = JSON.parse(data) as Partial<State>;
    for (const key of Object.keys(initial) as (keyof State)[]) {
      if (parsed[key] !== undefined) Object.assign(state, { [key]: parsed[key] });
    }
    state.characters = state.characters.map(({id, name, persona, model, avatar}) => ({id, name, persona, model, avatar}));
    if (parsed.summaries) state.summaries = parsed.summaries;
  }
  // 重启后暂停自主闲聊，等用户重新开启。
  for (const chat of state.chats) if (chat.auto) chat.paused = true;
  await save();
}

// 提前截取这一次状态的快照，再排队写入，确保较旧的写入不会最后覆盖。
export function save() {
  const snapshot = JSON.stringify(toRaw(state));
  const write = pending.catch(() => undefined).then(async () => {
    if (!db) {
      localStorage.setItem('loaceda', snapshot);
      return;
    }
    // 控制每行的尺寸，避免大档案超过 Android 游标的单行容量。
    const rows: { statement: string; values: (number | string)[] }[] = [];
    for (let start = 0; start < snapshot.length;) {
      let end = Math.min(start + 200000, snapshot.length);
      const last = snapshot.charCodeAt(end - 1);
      if (end < snapshot.length && last >= 0xd800 && last <= 0xdbff) end--;
      rows.push({ statement: 'INSERT OR REPLACE INTO app_state(id, data) VALUES (?, ?)', values: [rows.length + 1, snapshot.slice(start, end)] });
      start = end;
    }
    rows.push({ statement: 'DELETE FROM app_state WHERE id > ?', values: [rows.length] });
    await db.executeSet(rows, true);
  });
  pending = write;
  return write;
}

export async function getKey(id: string) {
  if (!native) return volatileKeys.get(id) ?? '';
  if (!(await SecureStoragePlugin.keys()).value.includes(id)) return '';
  return (await SecureStoragePlugin.get({ key: id })).value;
}

export async function setKey(id: string, value: string) {
  if (native) await SecureStoragePlugin.set({ key: id, value });
  else volatileKeys.set(id, value);
}


