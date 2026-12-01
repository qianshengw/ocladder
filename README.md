# ocLadder

给 AI 角色一个「记得住」的聊天方式。本地优先的多角色 AI 聊天应用（Android）。

## 它解决什么问题

和 AI 角色聊天时，最常见的三种失望：

1. **聊久了就忘** —— 对话一长就超出模型上下文窗口，角色开始失忆、前后矛盾，旧设定和约定被截断丢弃。
2. **记不住，也看不见** —— 角色「记住」了什么全凭模型心情，你无法查看、纠正或删除，也不知道某句回复参考了哪段旧聊天。
3. **多角色群聊很尴尬** —— 几个角色要么抢着说话，要么冷场，你也拿不准该 `@` 谁。

ocLadder 把「记忆」做成了应用的一等公民：聊天会被持续整理成角色自己的记忆卡和日记，回复时只召回真正相关的那几条，并且每句话都标注它参考了哪些资料。

## 核心能力

### 会沉淀的记忆
- 模型按天把聊天记录整理成「日记」和可长期保留的「记忆卡」（事件、约定、关系、偏好），每条都记录来源消息，可回溯原话。
- 回复时按关键词（中文二字分词）加模型提炼的检索词，只召回少量相关资料，而不是把整段历史塞进上下文。
- 每条角色回复都能点开「召回资料」，看到这句回答到底参考了哪些记忆、日记或原话，并可就地修改。
- 长按任意消息即可手动存为某角色的记忆卡；「记忆星图」把同一会话的记忆连成网，直观看到关联。

### 不中断的长对话
- 旧消息按「角色 × 会话」滚动压缩成摘要，新消息始终完整；上下文溢出时自动压缩重试。
- 不再因为上下文窗口限制而丢失人物关系和之前的约定。

### 像朋友一样的群聊
- 「自主闲聊」让每个角色自己判断发言 / 观察 / 休眠，按各自的唤醒节奏接话，不抢话也不冷场。
- 连续发言若干轮后自动停下等你参与；随时可以 `@点名` 或「继续一轮」。
- 角色之间可定义关系，关系图展示。

### 数据在你手里
- 全部数据只存本机（Android 用 SQLite，密钥在系统安全存储），不内置任何服务器。
- 自带 OpenAI 兼容接口与 API Key，接哪个模型你说了算。
- 角色包（人设 + 记忆 + 引用原话）可导出 / 导入，换机不丢。

## 快速开始

环境要求：Node.js（建议 20+）、Android Studio（构建 Android 时需要）。

```bash
npm install
npm run dev          # 浏览器调试（密钥仅保存在当前页面进程内）
```

构建并同步到 Android 工程：

```bash
npm run android:sync   # build + cap sync android
npm run android:open   # 用 Android Studio 打开 android/ 工程
```

浏览器调试与真机使用两套存储，数据不互通。

## 使用流程

1. 「设置 → 模型 API」填入 Base URL 与 API Key，点「获取可用模型」并保存，设为默认模型。
2. 「角色」页右下角加号创建角色，保存后点「开始单聊」；或在「聊天」页新建群聊选多个角色。
3. 群聊顶部切换 `@点名` / `自主闲聊`；自主闲聊会在连续发言若干轮后停下等你参与。
4. 长按消息可存为记忆卡；角色页「记忆星图」可查看、搜索和继续整理档案。

## 构建安装包

```bash
npm run android:sync                       # 先产出并同步 Web 产物
cd android && ./gradlew assembleDebug      # 生成可安装的 app-debug.apk
```

产物位于 `android/app/build/outputs/apk/debug/app-debug.apk`。需要正式发布签名时，可在 `android/app/build.gradle` 配置签名后构建 `assembleRelease`。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite |
| UI | Framework7（Material 主题） |
| 原生 | Capacitor 8（Android） |
| 存储 | `@capacitor-community/sqlite`、`capacitor-secure-storage-plugin` |
| 原生插件 | `LoacedaStream`（SSE 流式）、前台服务（后台诊断） |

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

## 隐私

- 全部状态以 JSON 存在本机：Android 使用 SQLite，密钥在系统安全存储；浏览器调试使用 localStorage。
- 聊天记录只会发往你在设置中填写的模型接口，不内置服务端。
- 导出 / 导入的角色包会包含人设、头像、记忆、日记及其引用的聊天原话，分享前请确认对象。

应用界面与文案为中文。`dist/` 是 Capacitor 的 `webDir`，由 `npm run build` 生成。
