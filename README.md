# ocLadder

本地优先的 AI 角色扮演聊天应用（Vue 3 + Framework7 + Capacitor，Android 打包）。

多个 AI 角色可以单聊，也可以在群聊里按各自的唤醒节奏自主接话。所有数据只保存在本机，模型调用使用你自己配置的 OpenAI 兼容接口与 API Key。

## 功能

- **角色**：名字、人设、头像、可单独指定模型；支持导出 / 导入角色包（含人设、记忆与引用原话）
- **会话**：单聊与群聊；群聊支持 `@点名`、`继续一轮`、`自主闲聊`（模型自判发言 / 观察 / 休眠）与暂停
- **记忆**：模型把聊天记录整理成记忆卡和按天日记；回复时按关键词召回旧资料，可查看每条回复实际引用了哪些资料；长按消息可手动存为记忆卡；记忆星图可视化
- **长上下文**：旧消息按角色与会话滚动压缩，上下文溢出时自动压缩重试
- **模型**：任意 HTTPS 的 OpenAI 兼容接口（`/models` 发现模型），API Key 存入系统安全存储
- **导出**：对话导出为 Markdown / JSON / 纯文本，Android 走系统分享
- **关系**：自定义角色关系，关系图展示
- **Android**：原生流式 HTTP 桥接、返回键 / 键盘适配、切后台自动暂停会话、前台服务后台诊断

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite |
| UI | Framework7（Material 主题） |
| 原生 | Capacitor 8（Android） |
| 存储 | `@capacitor-community/sqlite`、`capacitor-secure-storage-plugin` |
| 原生插件 | `LoacedaStream`（SSE 流式）、前台服务（后台诊断） |

## 环境要求

- Node.js（建议 20+）
- Android Studio（构建 / 运行 Android 应用时需要）

## 快速开始

```bash
npm install
npm run dev        # 浏览器调试（密钥仅保存在当前页面进程内）
```

构建 Web 产物并同步到 Android 工程：

```bash
npm run android:sync   # 等价于 build + cap sync android
npm run android:open   # 用 Android Studio 打开 android/ 工程
```

在 Android Studio 中运行应用。浏览器调试与真机使用两套存储，数据不互通。

## 使用提示

1. 先在「设置 → 模型 API」填入 Base URL 与 API Key，点击「获取可用模型」并保存，设为默认模型。
2. 在「角色」页创建角色（右下角加号），保存后点「开始单聊」，或在「聊天」页新建群聊选多个角色。
3. 群聊顶部可切换 `@点名` 与 `自主闲聊`；自主闲聊会在连续发言若干轮后停下等你参与。
4. 长按消息可把该条消息存为某个角色的记忆卡；角色页「记忆星图」可查看、搜索和继续整理档案。

## 隐私与数据

- 全部状态以 JSON 形式存在本机：Android 使用 SQLite（密钥在系统安全存储），浏览器调试使用 localStorage。
- 聊天记录只会发往你在设置中填写的模型接口；不内置任何服务端。
- 导出与导入的角色包会包含人设、头像、记忆、日记及其引用的聊天原话，分享前请确认对象。

## 项目结构

```
src/
  domain.ts              数据结构类型
  store.ts               本机存储、序列化保存、密钥管理
  api.ts                 OpenAI 兼容请求与流式回复
  chat.ts                会话调度：点名、唤醒、草稿、恢复
  context.ts             滚动压缩旧消息
  memory.ts              记忆卡 / 日记整理与召回
  character-package.ts   角色包导出与导入
  conversation-export.ts 对话导出与分享
  avatar.ts              头像裁剪
  background.ts          Android 后台诊断
  HomePage.vue           全部界面交互
  NetworkGraph.vue       关系图 / 记忆星图
android/app/src/main/java/.../LoacedaStream.java   原生流式桥接
```

## 说明

应用界面与文案为中文。构建产物目录 `dist/` 为 Capacitor 的 `webDir`，由 `npm run build` 生成。
