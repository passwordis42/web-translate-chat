-- 消息反应。同一成员对同一条消息的同一枚表情只有一行；再点一次由云函数删掉这一行。
-- 只给云函数用。管理员清空时连消息一起删。退出群不删，别人已经看见的反应留着。
-- 不随某一次阅读删除。超过约 24 小时的消息被清掉时，云函数按 message_id 把反应一并删掉。

CREATE TABLE IF NOT EXISTS chat_reactions (
  message_id TEXT NOT NULL,
  group_code TEXT NOT NULL CHECK (group_code IN ('11', '22', '33', '44', '55')),
  emoji TEXT NOT NULL,
  member_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, member_id, emoji)
);

CREATE INDEX IF NOT EXISTS chat_reactions_group_message ON chat_reactions (group_code, message_id);

ALTER TABLE chat_reactions ENABLE ROW LEVEL SECURITY;

-- 不给匿名或登录用户加策略。浏览器不能直接读这张表。
-- 云函数要用表所有者或具备 BYPASSRLS 的连接。
