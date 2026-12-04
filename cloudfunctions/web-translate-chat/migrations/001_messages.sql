-- 网页翻译聊天的消息表。只给云函数用，不给浏览器的数据接口。
-- 云端保留约 24 小时，由云函数按时间删除。同群有人读过也不删，表里没有已读标记。
-- 不创建实时广播。

CREATE TABLE IF NOT EXISTS chat_messages (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  group_code TEXT NOT NULL CHECK (group_code IN ('11', '22', '33', '44', '55')),
  body TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 4000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS chat_messages_group_seq ON chat_messages (group_code, seq);

CREATE TABLE IF NOT EXISTS chat_translations (
  message_id TEXT NOT NULL REFERENCES chat_messages (id) ON DELETE CASCADE,
  target_lang TEXT NOT NULL CHECK (target_lang IN ('zh', 'ja', 'en')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'failed')),
  translation TEXT,
  source_lang TEXT,
  same_language BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, target_lang)
);

ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_translations ENABLE ROW LEVEL SECURITY;

-- 不给匿名或登录用户加策略。浏览器不能直接读这两张表。
-- 云函数要用表所有者或具备 BYPASSRLS 的连接。如果函数自己也被 RLS 挡住，
-- 只给函数使用的角色授权，不要对 public / anon 开放。
