# 转发

这一版把同群消息交给已有 CloudBase 环境 `yishengstudio-001-d7d9opfc0d2452`。网页轮询，不用实时广播。云函数同时代调千问。发消息和翻译是两次请求。

公开测试页已经用 `feat/web-first` 的静态导出更新到 `gh-pages`，地址仍是 `https://passwordis42.github.io/web-translate-chat/`。`main` 没有改。

`chat_messages.sender_name` 已在线上（迁移版本 `20261205013000`，只加了可空文本列，没有执行 002 里的长度约束）。线上函数已经返回发送者名称。

## 进群提示和成员昵称（待上线）

仓库里的函数代码比线上多了 `POST /join` 和成员列表，要先改库、再更新函数：

1. 在该环境的 PostgreSQL 执行 `cloudfunctions/web-translate-chat/migrations/003_members.sql`。它给 `chat_messages` 加 `kind` 列（`text` 或 `join`，默认 `text`，旧行不受影响），新建 `chat_members` 表（群组码、成员 ID、昵称、进群时间、最后轮询时间）并打开行级安全。不删数据。
2. 用 SCF `UpdateFunctionCode` 内联 `ZipFile` 更新已有的 `web-translate-chat-http`，不带 `Handler`。压缩包按上次更新的方式打 `cloudfunctions/web-translate-chat/`，这次改的只有 `index.js` 和 `logic.js`，依赖没变。不新建函数，不改环境变量里的密钥。

顺序不能反：新函数查询 `kind` 列和 `chat_members` 表，没执行迁移就更新函数，轮询会报错。

页面对旧函数兼容：`/join` 返回 404 时不再重试，轮询没有 `members` 时不显示成员条，聊天照常。

### 协议

- `POST /join`，正文 `{ groupCode, memberId, name, id }`。`memberId` 是这台浏览器生成并记住的随机 ID，`id` 是进群提示消息的 ID。第一次进群或换了名字时，函数在 `chat_messages` 写一行 `kind = 'join'`、正文和 `sender_name` 都是名字，返回 `{ ok, notice, members }`。同一成员用同一名字再进，`notice` 为空，不重复提示。
- `GET /messages` 多收一个 `memberId` 参数。函数顺手刷新这名成员的最后轮询时间（一分钟最多写一次），返回值多一个 `members: [{ name, joinedAt, you }]`，按进群时间排序，最多 50 人。
- 进群提示和普通消息共用序号，别的设备照常按序号轮询拿到。它不翻译：`/translate` 对这种行返回 400，轮询也不查它的译文。
- 成员超过约 24 小时没有轮询就被删掉，和消息的保留时间一致。

## 网页

`next build` 会静态导出到 `out/`。资源路径带项目页前缀 `/web-translate-chat/`。Pages 站点域名是 `https://passwordis42.github.io`。本地开发打开 `http://127.0.0.1:43123/web-translate-chat/`。

## 云函数

目录：`cloudfunctions/web-translate-chat/`。

- 类型：HTTP 云函数，监听 `9000`。`scf_bootstrap` 使用 Node.js 18。
- 建议运行时：`Nodejs18.15`。超时设到 60 秒，翻译可能超过默认的几秒。
- 网关路径：`/web-translate-chat`。路径不透传，函数自己处理 `/messages`、`/translate`、`/join`、`/cursor`、`/health`。函数也接受带此前缀的路径。
- 访问鉴权保持关闭。
- 默认 HTTP 域名：`yishengstudio-001-d7d9opfc0d2452-1511649837.ap-shanghai.app.tcloudbase.com`。
- 函数对 `https://passwordis42.github.io` 返回 `Access-Control-Allow-Origin`，以及 GET、POST、OPTIONS 和 `Content-Type`。公开测试页靠这组头。更新函数时保留它们。
- 额度和默认域名的频率限制等部署时再核。这次没有核。

环境变量只在云函数配置里填写，不要写进仓库：

- `QWEN_API_KEY`：百炼密钥。模型固定 `qwen3.8-flash`。
- `CLOUDBASE_APIKEY`：可选。没有它时，云函数用运行时注入的凭证连接 PostgreSQL。

## 数据库

在该环境的 PostgreSQL 依次执行 `cloudfunctions/web-translate-chat/migrations/` 下的迁移。001 和 `sender_name` 列已在线上，003 还没有执行。

- `chat_messages` 保存原文和发送者名称。客户端消息 ID 唯一，重复提交同一 ID 且正文相同则返回原记录。线上已有可空的 `sender_name` 列。仓库里的 `migrations/002_sender_name.sql` 还写了 1 到 40 字的约束，这条约束没有在线上执行。
- `chat_translations` 按消息 ID 和译文语言各存一条。失败也留下记录，原文不删。
- 云函数在收发时删除超过约 24 小时的行。没有已读标记，有人看过也不因此删除。
- `chat_members` 记每个群里进过的成员和昵称，供成员条显示。
- 这些表都打开了行级安全，没有给匿名或登录用户策略。浏览器不要直接访问表。云函数需要表所有者或具备 BYPASSRLS 的连接。如果函数自己被行级安全挡住，只给函数使用的角色授权。

## 手机上的行为

- 每部手机把本群最后收到的序号记在这个浏览器里。
- 聊天页在前台时每 2 秒拉一次。回到前台或网络恢复时马上再拉。
- 这台浏览器第一次进这个群时，只记下当时的序号，不把云端已有消息拉下来。
- 已经记过序号的浏览器重连时，补这个序号之后的消息。
- 聊天记录仍留在当前浏览器，不跨设备同步。第一次进群的浏览器看不到自己进来之前的进群提示，但成员条会列出已经在群里的人。
- 发出去的气泡要等数据库确认写入后才显示「已发送」。发送失败用同一个 ID 重试。
- 对方先看到原文。译文是另一次请求。失败时原文还在，可以重试翻译。
