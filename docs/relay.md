# 转发

这一版把同群消息交给已有 CloudBase 环境 `yishengstudio-001-d7d9opfc0d2452`。网页轮询，不用实时广播。云函数同时代调千问。发消息和翻译是两次请求。

这次没有把云函数或数据库部署上去，也没有部署 GitHub Pages。下面是部署时要做的事。

## 网页

`next build` 会静态导出到 `out/`。资源路径带项目页前缀 `/web-translate-chat/`。Pages 站点域名是 `https://passwordis42.github.io`。本地开发打开 `http://127.0.0.1:43123/web-translate-chat/`。

## 云函数

目录：`cloudfunctions/web-translate-chat/`。

- 类型：HTTP 云函数，监听 `9000`。`scf_bootstrap` 使用 Node.js 18。
- 建议运行时：`Nodejs18.15`。超时设到 60 秒，翻译可能超过默认的几秒。
- 网关路径：`/web-translate-chat`。路径不透传，函数自己处理 `/messages`、`/translate`、`/cursor`、`/health`。函数也接受带此前缀的路径。
- 访问鉴权保持关闭。
- 默认 HTTP 域名：`yishengstudio-001-d7d9opfc0d2452-1511649837.ap-shanghai.app.tcloudbase.com`。
- 函数经过网关时不要自己写 `Access-Control-Allow-Origin`。网关会按安全域名白名单填写；再写一次会变成两个值，浏览器会全部拦住。
- 把 `https://passwordis42.github.io` 加进这个环境的跨域 / 安全域名白名单。
- 额度和默认域名的频率限制等部署时再核。这次没有核。

环境变量只在云函数配置里填写，不要写进仓库：

- `QWEN_API_KEY`：百炼密钥。模型固定 `qwen3.8-flash`。
- `CLOUDBASE_APIKEY`：可选。没有它时，云函数用运行时注入的凭证连接 PostgreSQL。

## 数据库

在该环境的 PostgreSQL 执行 `cloudfunctions/web-translate-chat/migrations/001_messages.sql`。

- `chat_messages` 保存原文和发送者名称。客户端消息 ID 唯一，重复提交同一 ID 且正文相同则返回原记录。名称列在 `migrations/002_sender_name.sql`，线上还没执行时，别人的设备看不到名称。
- `chat_translations` 按消息 ID 和译文语言各存一条。失败也留下记录，原文不删。
- 云函数在收发时删除超过约 24 小时的行。没有已读标记，有人看过也不因此删除。
- 两张表打开了行级安全，没有给匿名或登录用户策略。浏览器不要直接访问表。云函数需要表所有者或具备 BYPASSRLS 的连接。如果函数自己被行级安全挡住，只给函数使用的角色授权。

## 手机上的行为

- 每部手机把本群最后收到的序号记在这个浏览器里。
- 聊天页在前台时每 2 秒拉一次。回到前台或网络恢复时马上再拉。
- 这台浏览器第一次进这个群时，只记下当时的序号，不把云端已有消息拉下来。
- 已经记过序号的浏览器重连时，补这个序号之后的消息。
- 聊天记录仍留在当前浏览器，不跨设备同步。
- 发出去的气泡要等数据库确认写入后才显示「已发送」。发送失败用同一个 ID 重试。
- 对方先看到原文。译文是另一次请求。失败时原文还在，可以重试翻译。
