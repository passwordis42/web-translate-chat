# 转发

这一版把同群消息交给已有 CloudBase 环境 `yishengstudio-001-d7d9opfc0d2452`。网页用 SSE 推送收原文，推送不可用时退回轮询，不用 CloudBase 实时广播。云函数同时代调千问。发消息和翻译是两次请求。

公开测试页已经用 `feat/web-first` 的静态导出更新到 `gh-pages`，地址仍是 `https://passwordis42.github.io/web-translate-chat/`。`main` 没有改。

`chat_messages.sender_name` 已在线上（迁移版本 `20261205013000`，只加了可空文本列，没有执行 002 里的长度约束）。线上函数已经返回发送者名称。

## 管理员清空和退出群（待上线）

进群提示和成员昵称已在线上（迁移版本 `20261205014000`）。仓库里的函数又多了 `POST /admin/clear`、清空次数和 `POST /leave`，要先改库、再更新函数（`/leave` 只用已有的 `chat_members`，不需要新迁移）：

1. 在该环境的 PostgreSQL 执行 `cloudfunctions/web-translate-chat/migrations/20261205020000_chat_clears.sql`。它只新建 `chat_clears` 表（`id` 自增、`cleared_at` 时间）并打开行级安全，不加策略，不动现有表和数据。
2. 用 SCF `UpdateFunctionCode` 内联 `ZipFile` 更新已有的 `web-translate-chat-http`，不带 `Handler`。压缩包仍打 `cloudfunctions/web-translate-chat/`，这次改的只有 `index.js` 和 `logic.js`，依赖没变。不新建函数，不改环境变量里的密钥。

顺序最好不反。万一函数先上了：收发和轮询照常，只是不带清空次数；`/admin/clear` 会在删任何数据之前因为找不到 `chat_clears` 报 500，网页提示清空失败。

页面对旧函数兼容：`/leave` 返回 404 时照常退出，只是成员条要等这名成员 24 小时没轮询才消失；`/admin/clear` 返回 404 时管理页提示「清空失败：云函数还没有清空功能」，不报成功；轮询没有 `clearEpoch` 时什么都不重置。

### 清空协议

- `POST /admin/clear`，正文 `{ code: "888" }`。码不对返回 403。码和群码一样写在公开页面里，只防手滑，不当密码。
- 函数先读一次 `chat_clears`（表不在就报错，什么都不删），再依次删除全部 `chat_translations`、五个群的 `chat_reactions`（这张表还不在就跳过）、`chat_messages`（含进群提示）和 `chat_members`，最后在 `chat_clears` 插一行，返回 `{ ok: true, clearEpoch, clearedAt }`。
- 清空次数 `clearEpoch` 是 `chat_clears` 里最大的 `id`，一次都没清过是 `0`。最近清空时间 `clearedAt` 是这一行的 `cleared_at`（ISO 时间），没清过是 `null`。`GET /cursor` 和 `GET /messages` 都多返回这两项。
- 序号不重置。清空用的是删除，`chat_messages.seq` 接着往上走。
- `POST /join` 多收一个可选的 `rejoin: true`：只恢复成员，不写进群提示。网页在清空后重新报到时用它。

### 退出群

- `POST /leave`，正文 `{ groupCode, memberId }`（也接受 `group_code`、`member_id`）。函数只删 `chat_members` 里这一行，返回 `{ ok: true }`。别的设备下次轮询时成员条里就没有这个人。
- 不写「某某已退出」，不动 `chat_messages`，也不删 `chat_reactions`。别人已经看见的反应留着。
- 网页点「退出 / 退出する / Leave」后回到五个群的选群页，并清掉记住的群码 cookie。昵称（`wtc_display_name`，只存在这个标签页的 sessionStorage）、本地聊天记录、接收位置和成员 ID（`wtc_member_id`，所有群共用，不跟某个群绑定）都留着。下次要重新输码，但不用重新填名字；重新进群算新成员，会有一条新的进群提示。

## 表情和反应（待上线）

先执行 `cloudfunctions/web-translate-chat/migrations/20261205031800_chat_reactions.sql`（只新建 `chat_reactions`，主键 `(message_id, member_id, emoji)`，打开行级安全，不加策略），再更新云函数。表还没有时，收消息、发消息、推送都不 500，消息上的 `reactions` 是空数组。

- 常用 20 枚：😀😂🥰😍😊🤔😅😢😮👍👎👏🙏❤️💕🎉✨🔥👋🌸。快捷 6 枚：👍❤️😂😮😢🎉。只收 Unicode，没有贴纸图。
- `POST /reactions`，正文 `{ groupCode, messageId, emoji, memberId }`（也接受 `group_code`、`message_id`、`member_id`）。表情不在这 20 枚里、或消息是进群提示，返回 400。消息不在这个群，返回 404。这名成员已经用同一枚表情反应过，就删掉那一行；否则插入。返回 `{ ok: true, reactions: [{ emoji, count, me }] }`。
- `GET /messages` 和推送里的每条消息都带同样的 `reactions`。`me` 对应当次请求的 `memberId`。
- 反应变了之后推 `reactions` 事件，见上面的推送协议。
- `POST /admin/clear` 在删消息之前删五个群的 `chat_reactions`。表不在就跳过这一步，其余清空照常。
- 纯表情消息不调用千问。混有表情的消息先把表情换成 `⟦0⟧` 这种占位再送去翻译，译文里再换回来；模型若丢掉占位，表情补在末尾。

### 清空后网页怎么做

- 每台浏览器按群记下自己看到的清空次数（`localStorage` 的 `wtc_clear_<群>`）。第一次进群时跟着接收位置一起从 `/cursor` 记下。
- 轮询返回的清空次数和记下的不同，就清掉这个群的本地聊天记录，把接收位置改成 `0`，记下新的清空次数，然后马上从 `0` 重拉。
- 没记过清空次数的浏览器（清空功能上线前打开过），看到清空次数大于 `0` 时，按 `clearedAt` 只删掉早于清空时间的本地记录（拿不到时间就全删），同样把接收位置改成 `0` 再重拉，留下的记录按消息 ID 合并不重复。没有接收位置、却有本地记录的群，在第一次记位置时也按 `clearedAt` 去掉旧记录。因为清空后云端只剩清空之后写入的行，从 `0` 拉到的就是清空后的新消息；就算以后有人重置了序号，从 `0` 拉也不会卡在旧位置。
- 正在聊天的人清空后用 `rejoin` 重新报到，成员条恢复，不出现新的进群提示。
- 清空时不在这个群页面的浏览器，下次打开这个群的第一次轮询就会重置。
- 「新设备从现在开始收」不变：第一次进群的浏览器仍按 `/cursor` 当时的序号开始。

## 进群提示和成员昵称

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
- 网关路径：`/web-translate-chat`。路径不透传，函数自己处理 `/messages`、`/translate`、`/join`、`/leave`、`/reactions`、`/admin/clear`、`/cursor`、`/events`、`/health`。函数也接受带此前缀的路径。
- 访问鉴权保持关闭。
- 默认 HTTP 域名：`yishengstudio-001-d7d9opfc0d2452-1511649837.ap-shanghai.app.tcloudbase.com`。
- 函数对 `https://passwordis42.github.io` 返回 `Access-Control-Allow-Origin`，以及 GET、POST、OPTIONS 和 `Content-Type`。公开测试页靠这组头。更新函数时保留它们。
- 额度和默认域名的频率限制等部署时再核。这次没有核。

环境变量只在云函数配置里填写，不要写进仓库：

- `QWEN_API_KEY`：百炼密钥。模型固定 `qwen3.8-flash`。
- `CLOUDBASE_APIKEY`：可选。没有它时，云函数用运行时注入的凭证连接 PostgreSQL。

## 数据库

在该环境的 PostgreSQL 依次执行 `cloudfunctions/web-translate-chat/migrations/` 下的迁移。001、`sender_name` 列和 003 已在线上，`20261205020000_chat_clears.sql` 还没有执行。`20261205031800_chat_reactions.sql` 也还没有执行：表不在时收发和推送照常，只是消息上的 `reactions` 为空；`POST /reactions` 会失败。

- `chat_messages` 保存原文和发送者名称。客户端消息 ID 唯一，重复提交同一 ID 且正文相同则返回原记录。线上已有可空的 `sender_name` 列。仓库里的 `migrations/002_sender_name.sql` 还写了 1 到 40 字的约束，这条约束没有在线上执行。
- `chat_translations` 按消息 ID 和译文语言各存一条。失败也留下记录，原文不删。
- 云函数在收发时删除超过约 24 小时的行。没有已读标记，有人看过也不因此删除。
- `chat_members` 记每个群里进过的成员和昵称，供成员条显示。
- `chat_clears` 每次管理员清空插一行，最大 `id` 就是清空次数。它不随 24 小时保留期删除。
- `chat_reactions` 记一条消息上的表情反应。主键是 `(message_id, member_id, emoji)`。退出群不删这些行。管理员清空和管理员以外的 24 小时清理会连消息一起删。
- 这些表都打开了行级安全，没有给匿名或登录用户策略。浏览器不要直接访问表。云函数需要表所有者或具备 BYPASSRLS 的连接。如果函数自己被行级安全挡住，只给函数使用的角色授权。

## 手机上的行为

- 每部手机把本群最后收到的序号记在这个浏览器里。
- 聊天页在前台时用推送流（见下面「推送」）收原文。推送流断了、或者函数还没有 `/events`，就退回每 500 毫秒拉一次，上一次拉完才排下一次。标签页藏到后台就断流、停拉；回到前台或网络恢复时马上补拉，再重新接推送。
- 这台浏览器第一次进这个群时，只记下当时的序号，不把云端已有消息拉下来。
- 已经记过序号的浏览器重连时，补这个序号之后的消息。
- 聊天记录仍留在当前浏览器，不跨设备同步。第一次进群的浏览器看不到自己进来之前的进群提示，但成员条会列出已经在群里的人。
- 发出去的气泡要等数据库确认写入后才显示「已发送」。发送失败用同一个 ID 重试。
- 对方先看到原文。译文是另一次请求。失败时原文还在，可以重试翻译。

## 推送

对方发出后，原文要在 1～2 秒内明显更快地出现，译文可以晚到。所以收消息改成推送，不是把 500 毫秒再缩短。

### 为什么用 SSE，不用 WebSocket

- CloudBase HTTP 云函数默认支持 SSE，不用在控制台开任何东西。WebSocket 也支持，但同样是一条连接占一个实例、受函数超时限制，没有更多好处。
- 收原文只需要服务端往页面推，SSE 就够。发消息仍是普通的 `POST /send`。
- 函数的多个实例之间不共享内存，又不能开 CloudBase 实时数据库，所以「通知同群在线页面」只能经过数据库：每条推送流每 250 毫秒查一次这个群有没有新序号，有就立刻推下去。同一个实例里写入后还会直接唤醒等待中的流（`notifyGroup`），以后若打开实例并发就是零等待。
- 线上函数超时 20 秒，所以每条流 15 秒后由函数发 `bye` 主动收尾，页面带着最新序号马上重连。这样连接永远不会被平台超时掐断。

### 协议

`GET /events?groupCode=&after=&targetLang=&memberId=`，返回 `text/event-stream`：

- `retry: 1000`，然后 `ready`。
- `messages`：`{ messages: [...] }`，和 `GET /messages` 的消息格式一样，每条带 `reactions`，`id` 是这批最大序号。连上时先补 `after` 之后漏掉的，再推新的。
- `reactions`：`{ messageId, reactions }`。某一条已经在列表里的消息，反应变了。这不是一条新聊天消息。连上时先推最近消息的当前反应（含空数组，用来清掉离线时撤掉的），之后只推有变化的。`POST /reactions` 写完会 `notifyGroup`，同一实例上的流马上查到；别的实例下一拍（约 250 毫秒）查到。不靠 10 秒补拉。
- `state`：`{ members, clearEpoch, clearedAt }`，连上时发一次，以后只在变化时发（每 2 秒查一次）。
- `ping`：空闲时每 5 秒一次，带 `queryMs`。
- `bye`：`{ after }`，15 秒到时发，页面用它重连。

带 `memberId` 时顺手刷新成员的最后在线时间，和轮询一样。

### 页面怎么兜底

- 先 `GET /messages` 补拉一次，再用记下的序号开推送流。推送流在线时只每 10 秒补拉一次，作保险。
- 推送流出错：马上补拉，然后按 0.5、1、2、4、5 秒退避重连；重连期间回到 500 毫秒轮询。连续 3 次一次都没连上（比如函数还是旧版、没有 `/events`），这一页就不再试，只轮询。
- 推送流里的清空次数变了，和轮询一样清掉本地记录、从 `0` 重拉。
- 译文仍走 `/translate`，原文到了先显示，不等模型。

### 费用

前台每开着一页，就有一个函数实例一直在跑（每 15 秒一次调用，持续计时），每秒查 4 次数据库。比 500 毫秒轮询的调用次数少，但计费时长更长。页面藏到后台就断开。
