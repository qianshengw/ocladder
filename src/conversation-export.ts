// 导出已保存的对话正文。Android 交给系统分享，浏览器直接下载。
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { uid, type Chat } from './domain';

const dateTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export type ExportFormat = 'md' | 'json' | 'txt';

export const exportFormats: { id: ExportFormat; label: string; mime: string }[] = [
  { id: 'md', label: 'Markdown（.md）', mime: 'text/markdown' },
  { id: 'json', label: '结构化 JSON（.json）', mime: 'application/json' },
  { id: 'txt', label: '纯文本（.txt）', mime: 'text/plain' },
];

function makeDocument(chat: Chat, title: string, authorName: (id: string) => string, format: ExportFormat) {
  const type = chat.group ? 'group' : 'direct';
  const messages = chat.messages.map(item => ({
    role: item.author ? 'assistant' : 'user',
    speaker: item.author ? authorName(item.author) : '我',
    timestamp: new Date(item.at).toISOString(),
    content: item.text,
  }));

  if (format === 'json') {
    // 保留常见的 role 与 content 字段，同时明确群聊发言人和时间。
    return JSON.stringify({ schemaVersion: 1, title, type, messages }, null, 2) + '\n';
  }

  const singleLine = (text: string) => text.replace(/[\r\n]+/g, ' ');
  const heading = (text: string) => singleLine(text).replace(/[\\`*_#[\]<>]/g, '\\$&');
  const label = chat.group ? '群聊 · ocLadder' : '单聊 · ocLadder';
  const blocks = messages.map(item => {
    const date = dateTime.format(new Date(item.timestamp));
    const note = format === 'md' ? '## ' + heading(item.speaker) + ' · ' + date : '[' + date + '] ' + singleLine(item.speaker);
    return note + (format === 'md' ? '\n\n' : '\n') + item.content;
  });
  return [format === 'md' ? '# ' + heading(title) : singleLine(title), label, ...blocks].join('\n\n') + '\n';
}

export async function exportConversation(chat: Chat, title: string, authorName: (id: string) => string, format: ExportFormat) {
  if (!chat.messages.length) throw new Error('这段会话还没有可导出的消息。');

  // 文件名经过清理，正文始终保留原有换行和字符。
  const safeTitle = Array.from(title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim()).slice(0, 40).join('').replace(/[. ]+$/, '');
  return shareDocument('ocLadder-' + (safeTitle || '对话') + '.' + format, makeDocument(chat, title, authorName, format), exportFormats.find(item => item.id === format)!.mime, '导出对话');
}

// 共用本机分享和浏览器下载，文件名由各导出入口生成。
export async function shareDocument(filename: string, text: string, mime: string, dialogTitle: string) {
  if (Capacitor.isNativePlatform()) {
    // 为每次分享保留独立文件，避免覆盖其他应用尚未读取的导出。
    const { uri } = await Filesystem.writeFile({
      path: 'conversation-exports/' + uid() + '/' + filename,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
      data: text,
    });
    try {
      await Share.share({ files: [uri], dialogTitle });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'Share canceled') throw error;
    }
    return;
  }

  const url = URL.createObjectURL(new Blob([text], { type: mime + ';charset=utf-8' }));
  const link = document.createElement('a');
  // 让浏览器处理下载链接，跳过 Framework7 的页面路由。
  link.className = 'external';
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
