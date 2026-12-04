-- 进群提示和群成员昵称。只给云函数用，不给浏览器开放。
-- 进群提示也是 chat_messages 里的一行，kind = 'join'，正文是进入者填的名称。
-- 这样它和普通消息走同一个序号和轮询，不用实时广播。

ALTER TABLE chat_messages
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'join'));

-- 每台设备在每个群里一行。member_id 是浏览器自己生成的随机 ID，不是账号。
-- seen_at 在轮询时更新。超过约 24 小时没出现的成员和消息一起删掉。
CREATE TABLE IF NOT EXISTS chat_members (
  group_code TEXT NOT NULL CHECK (group_code IN ('11', '22', '33', '44', '55')),
  member_id TEXT NOT NULL CHECK (char_length(member_id) BETWEEN 8 AND 80),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_code, member_id)
);

CREATE INDEX IF NOT EXISTS chat_members_seen_at ON chat_members (seen_at);

ALTER TABLE chat_members ENABLE ROW LEVEL SECURITY;
