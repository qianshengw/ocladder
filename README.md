<p align="center">
  <img src="android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png" width="128" alt="ocLadder 图标">
</p>

<h1 align="center">ocLadder</h1>

<p align="center">给 AI 角色一个「记得住」的聊天方式 · 本地优先的多角色 AI 聊天（Android）</p>

## 它解决什么问题

和 AI 角色聊天常有三种失望：**聊久了就忘**、**记忆看不见**、**多角色群聊不是抢话就是冷场**。ocLadder 把「记忆」和「多角色同群」做成了核心。

## 主要差异功能

- **多对多群聊**：多个 AI 角色同处一群，各自判断「发言 / 观察 / 休眠」，按自己的节奏接话，不抢话也不冷场；随时 `@点名` 或「继续一轮」。
- **会沉淀的记忆**：聊天持续整理成角色自己的「记忆卡」和按天「日记」，每条都记录来源；回复时只召回相关条目，并可点开「召回资料」查看这句回答参考了哪段旧聊天、就地修改。
- **长对话不丢**：旧消息按角色与会话滚动压缩，上下文溢出时自动压缩重试，不再因上下文窗口限制而失忆。
- **数据在自己手里**：全部存本机 SQLite，密钥入系统安全存储；自带 OpenAI 兼容 Base URL 与 API Key，无内置服务器。
- **角色包迁移**：人设、头像、记忆、日记及引用原话可导出 / 导入，换机不丢。
- **对话导出**：Markdown / JSON / 纯文本，一键分享。

## 下载

- [ocladder.apk（v1.0.0）](https://github.com/qianshengw/ocladder/releases/download/v1.0.0/ocladder.apk) — debug 签名，可直接安装，Android 7.0+
- Release 页面：https://github.com/qianshengw/ocladder/releases

## 快速上手

1. 「设置 → 模型 API」填 Base URL 与 API Key，点「获取可用模型」并保存为默认。
2. 「角色」页右下角加号创建角色，保存后开始单聊；或在「聊天」页新建群聊选多个角色。
3. 群聊顶部切换 `@点名` / `自主闲聊`。

## 构建

```bash
npm install
npm run android:sync                 # 构建 Web 产物并同步到 android/
cd android && ./gradlew assembleDebug
```

## 技术栈

Vue 3 · TypeScript · Vite · Framework7 · Capacitor 8（Android）· SQLite

## 隐私

全部数据仅保存在本机，聊天记录只发往你自己填写的模型接口。角色包会包含人设与引用原话，分享前请确认对象。
